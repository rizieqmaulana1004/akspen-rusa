package app

// Jalur 2 — audiobook: paket hemat (bab novel + bab audio) dan
// langganan VO. Di atas fondasi adaptasi jalur 1 (000091:
// adaptation_licenses, adaptations, adaptation_chapters,
// adaptation_offers, adaptation_unlocks) + 000092 (file ini:
// adaptation_bundles, vo_subscription_plans, vo_subscriptions).
//
// Konsep (Rizieq): satu buku bisa punya banyak audiobook dari VO
// berbeda, harga per bab ditentukan VO. Pembaca memilih pengisi
// suara di halaman baca (audiobookOptions), lalu membayar bab audio
// penuh lagi ATAU paket hemat: bab novel + bab audio sekaligus
// dengan potongan persen masing-masing pihak atas harga babnya
// sendiri (novel 1000 potong 10% = 900, audio 2000 potong 50% =
// 1000, paket 1900). Sudah punya salah satu -> hanya membayar
// bagian yang belum punya, tetap harga paketnya. Langganan ala
// Spotify ke akun VO: harga + durasi VO yang menentukan, pelanggan
// berhak atas semua bab audio VO itu selama aktif.
//
// Bagi hasil penjualan audio dan langganan VO mengikuti fondasi:
// platform 30%, penulis asli sesuai persen lisensi adaptasi
// audiobook-nya (maks 20%), pembuat (VO) sisanya. Langganan membuka
// seluruh katalog audiobook VO, jadi bagian penulis dibagi
// proporsional menurut jumlah bab audiobook terbit tiap adaptasi
// pada saat pembelian; persen tiap adaptasi adalah snapshot
// lisensinya. Tanpa bab audiobook terbit, tidak ada bagian penulis
// dan VO menerima sisa setelah platform.
//
// Helper jalur 1 yang dipakai file ini (adaptations.go):
//
//	adaptationSplit(price, authorPct int) (author, platform, creator int)
//	creditAdaptationSaleTx(ctx, tx, buyerID, creatorID,
//	    sourceAuthorID string, price, authorPct int,
//	    refID, idempotencyPrefix string) (balanceAfter int64,
//	    granted bool, err error)
//
// creditAdaptationSaleTx men-debit pembeli DAN mengkredit split
// penjualan audio di dalam tx pemanggil (source-traced, kunci
// ledger prefix+":spend|creator|author|platform"); paket hemat
// memakainya dengan prefix yang sama seperti unlock audio satuan
// (adaptation-unlock:<pembeli>:<bab adaptasi>) supaya kedua jalur
// tidak bisa menagih bab yang sama dua kali. File ini tidak
// menduplikasinya; satu-satunya fallback lokal adalah split bagian
// NOVEL paket hemat (creditNovelBundleSplitTx) karena
// distributeUnlockSplit di internal/coins tidak diekspor dan
// terikat *sql.Tx — fallback itu meniru aturan unlock biasa
// (platform fee dinamis, penulis sisa, kunci ledger yang sama)
// tetapi TIDAK membayar share kontrak translator/editor/VO/fanfic
// yang mungkin menempel di novel sumber.
//
// Route didaftarkan integrator (server.go bukan milik jalur ini):
//
//	POST /adaptations/{id}/bundle-config
//	GET  /novels/{slug}/audiobook-options?chapter=N
//	POST /adaptations/{id}/chapters/{number}/bundle-unlock
//	PUT  /me/vo-subscription-plan
//	GET  /users/{username}/vo-subscription-plan
//	POST /users/{username}/vo-subscribe
//	GET  /me/vo-subscriptions
//
// Semua mutasi di belakang requireAuth; getVOSubscriptionPlan aman
// di optionalAuth (tamu melihat rencana, tanpa status langganan).
// Tidak ada endpoint yang menerima amount dari client.

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"novelovia/backend/internal/coins"
)

// --- Logika murni (unit test adaptations_audio_test.go) -------------

// bundleDiscountedPrice memotong harga satu bab sebesar persen
// potongan pemiliknya: potongan di-floor, harga tidak pernah
// negatif. 1000 potong 10% -> 900; 2000 potong 50% -> 1000.
func bundleDiscountedPrice(price int64, discountPercent int) int64 {
	if price <= 0 {
		return 0
	}
	if discountPercent < 0 {
		discountPercent = 0
	}
	if discountPercent > 100 {
		discountPercent = 100
	}
	return price - price*int64(discountPercent)/100
}

// bundlePrices menghitung bagian novel, bagian audio, dan total
// paket hemat. Masing-masing pihak hanya memotong harga babnya
// sendiri: authorDiscount atas bab novel, creatorDiscount atas bab
// audio. Contoh Rizieq: (1000, 2000, 10, 50) -> (900, 1000, 1900).
func bundlePrices(novelPrice, audioPrice int64,
	authorDiscount, creatorDiscount int) (novelPart, audioPart, total int64) {
	novelPart = bundleDiscountedPrice(novelPrice, authorDiscount)
	audioPart = bundleDiscountedPrice(audioPrice, creatorDiscount)
	return novelPart, audioPart, novelPart + audioPart
}

const (
	// Batas rencana langganan: harga/durasi VO yang menentukan,
	// server hanya menjaga dari nilai mustahil/typo raksasa.
	maxVOSubscriptionPriceCoins   = 1000000
	maxVOSubscriptionDurationDays = 3650
)

// voSubscriptionCatalogEntry adalah satu adaptasi audiobook terbit
// di katalog VO saat langganan dibeli. Weight = jumlah bab terbit
// yang dibuka langganan; AuthorSharePercent = snapshot persen
// penulis dari lisensi adaptasi itu.
type voSubscriptionCatalogEntry struct {
	AdaptationID       string
	SourceNovelID      string
	AuthorID           string
	AuthorSharePercent int
	Weight             int64
}

type voSubscriptionAuthorShare struct {
	AuthorID       string
	Amount         int64
	AdaptationIDs  []string
	SourceNovelIDs []string
}

// voSubscriptionSplit membagi harga langganan VO: platform tepat
// floor 30%, tiap penulis asli menerima persen lisensi adaptasinya
// atas porsi katalog adaptasi itu (harga x bobot bab adaptasi /
// total bobot bab katalog x persen lisensi), dan VO menerima sisa
// persisnya termasuk sisa pembulatan. Bila katalog hanya berisi
// satu adaptasi, hasilnya sama dengan penjualan audiobook biasa:
// penulis sesuai lisensi, platform 30%, VO sisanya. Bagian penulis
// yang sama dari beberapa adaptasi digabung menjadi satu kredit.
func voSubscriptionSplit(price int64,
	catalog []voSubscriptionCatalogEntry) (voAmt, platformAmt int64,
	authorShares []voSubscriptionAuthorShare) {
	if price <= 0 {
		return 0, 0, nil
	}
	platformAmt = price * adaptationPlatformPercent / 100
	var totalWeight int64
	for _, entry := range catalog {
		if entry.AuthorID != "" && entry.Weight > 0 {
			totalWeight += entry.Weight
		}
	}
	byAuthor := map[string]int{}
	var authorTotal int64
	if totalWeight > 0 {
		for _, entry := range catalog {
			if entry.AuthorID == "" || entry.Weight <= 0 {
				continue
			}
			pct := entry.AuthorSharePercent
			if pct < 0 {
				pct = 0
			}
			if pct > maxAuthorShare("audiobook") {
				pct = maxAuthorShare("audiobook")
			}
			// Urutan perkalian menjaga presisi integer: harga
			// maksimum 1.000.000 dan bobot bab katalog realistis
			// jauh di bawah batas int64.
			amount := price * entry.Weight * int64(pct) /
				(totalWeight * 100)
			if amount <= 0 {
				continue
			}
			authorTotal += amount
			if idx, ok := byAuthor[entry.AuthorID]; ok {
				authorShares[idx].Amount += amount
				authorShares[idx].AdaptationIDs = append(
					authorShares[idx].AdaptationIDs, entry.AdaptationID)
				authorShares[idx].SourceNovelIDs = append(
					authorShares[idx].SourceNovelIDs, entry.SourceNovelID)
			} else {
				byAuthor[entry.AuthorID] = len(authorShares)
				authorShares = append(authorShares,
					voSubscriptionAuthorShare{
						AuthorID:       entry.AuthorID,
						Amount:         amount,
						AdaptationIDs:  []string{entry.AdaptationID},
						SourceNovelIDs: []string{entry.SourceNovelID},
					})
			}
		}
	}
	// Persen lisensi maks 20, jadi authorTotal tidak pernah melewati
	// sisa setelah platform; clamp ini hanya pengaman invariant.
	if authorTotal > price-platformAmt {
		authorTotal = price - platformAmt
	}
	voAmt = price - platformAmt - authorTotal
	return voAmt, platformAmt, authorShares
}

// loadVOSubscriptionCatalogTx membaca snapshot katalog audiobook
// terbit VO di dalam tx pembelian: adaptasi published beserta
// jumlah bab published-nya, penulis novel sumber, dan snapshot
// persen lisensi adaptasi. Urutan deterministik supaya kredit dan
// metadata ledger stabil.
func loadVOSubscriptionCatalogTx(ctx context.Context, tx pgx.Tx,
	voID string) ([]voSubscriptionCatalogEntry, error) {
	rows, err := tx.Query(ctx,
		`SELECT a.id::text, a.source_novel_id::text,
		        n.author_id::text, a.author_share_percent,
		        COUNT(ac.id) FILTER (WHERE ac.is_published)
		   FROM adaptations a
		   JOIN novels n ON n.id = a.source_novel_id
		   LEFT JOIN adaptation_chapters ac
		     ON ac.adaptation_id = a.id
		  WHERE a.creator_id = $1
		    AND a.kind = 'audiobook'
		    AND a.status = 'published'
		  GROUP BY a.id, a.source_novel_id, n.author_id,
		           a.author_share_percent, a.created_at
		  HAVING COUNT(ac.id) FILTER (WHERE ac.is_published) > 0
		  ORDER BY a.created_at, a.id`, voID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	catalog := []voSubscriptionCatalogEntry{}
	for rows.Next() {
		var entry voSubscriptionCatalogEntry
		if err := rows.Scan(&entry.AdaptationID, &entry.SourceNovelID,
			&entry.AuthorID, &entry.AuthorSharePercent,
			&entry.Weight); err != nil {
			return nil, err
		}
		catalog = append(catalog, entry)
	}
	return catalog, rows.Err()
}

func validDiscountPercent(p int) bool { return p >= 0 && p <= 100 }

func validVOSubscriptionPlan(priceCoins, durationDays int) bool {
	return priceCoins >= 1 && priceCoins <= maxVOSubscriptionPriceCoins &&
		durationDays >= 1 && durationDays <= maxVOSubscriptionDurationDays
}

// --- Entitlement langganan ------------------------------------------

// hasVOSubscription melaporkan apakah userID sedang berlangganan
// aktif ke akun VO voID (starts_at <= now < expires_at). Fail
// closed: error DB = tidak berhak, tidak pernah membuka audio
// berbayar karena query gagal. Jalur 1 memakai ini untuk gate
// putar bab audio selain adaptation_unlocks.
func (s *server) hasVOSubscription(ctx context.Context, userID, voID string) bool {
	ok, err := hasVOSubscriptionTx(ctx, s.pool, userID, voID)
	if err != nil {
		s.logTransient(err)
		return false
	}
	return ok
}

// hasVOSubscriptionTx adalah hasVOSubscription di atas querier apa
// pun (pool atau tx pembelian yang sedang berjalan).
func hasVOSubscriptionTx(ctx context.Context, q querier, userID, voID string) (bool, error) {
	if userID == "" || voID == "" {
		return false, nil
	}
	var ok bool
	err := q.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM vo_subscriptions
		                 WHERE user_id = $1 AND vo_id = $2
		                   AND starts_at <= now() AND expires_at > now())`,
		userID, voID).Scan(&ok)
	return ok, err
}

// staffReaderGate menolak staff di permukaan pembaca/kreator
// (console-only, pola yang sama dengan gift fansart).
func staffReaderGate(w http.ResponseWriter, u user) bool {
	if isAdmin(u) {
		writeError(w, http.StatusForbidden, "staff_console_only")
		return true
	}
	return false
}

// --- Paket hemat: konfigurasi ---------------------------------------

type bundleConfigBody struct {
	AuthorDiscountPercent  *int  `json:"author_discount_percent"`
	CreatorDiscountPercent *int  `json:"creator_discount_percent"`
	Enabled                *bool `json:"enabled"`
}

type bundleConfigView struct {
	AdaptationID           string `json:"adaptation_id"`
	AuthorDiscountPercent  int    `json:"author_discount_percent"`
	CreatorDiscountPercent int    `json:"creator_discount_percent"`
	Enabled                bool   `json:"enabled"`
}

// bundleConfig: POST /adaptations/{id}/bundle-config — atur paket
// hemat satu audiobook. Creator (VO) hanya boleh mengubah
// creator_discount_percent, penulis novel sumber hanya
// author_discount_percent; field pihak lain yang dikirim ditolak
// (bukan diam-diam diabaikan) supaya tidak ada yang mengira sudah
// memotong pendapatan orang lain. enabled boleh diubah kedua
// pihak; potongan default 0 jadi mengaktifkan paket tidak pernah
// memotong siapa pun sebelum pemiliknya mengatur sendiri. Field
// yang tidak dikirim dipertahankan.
func (s *server) bundleConfig(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if staffReaderGate(w, u) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "adaptation_not_found")
		return
	}
	var body bundleConfigBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	if body.AuthorDiscountPercent == nil &&
		body.CreatorDiscountPercent == nil && body.Enabled == nil {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if body.AuthorDiscountPercent != nil &&
		!validDiscountPercent(*body.AuthorDiscountPercent) ||
		body.CreatorDiscountPercent != nil &&
			!validDiscountPercent(*body.CreatorDiscountPercent) {
		writeError(w, http.StatusBadRequest, "invalid_discount_percent")
		return
	}
	if s.rejectIfSuspended(w, r, u) {
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var kind, creatorID, authorID string
	err = tx.QueryRow(ctx,
		`SELECT a.kind, a.creator_id::text, n.author_id::text
		   FROM adaptations a
		   JOIN novels n ON n.id = a.source_novel_id
		  WHERE a.id = $1
		  FOR UPDATE OF a`, id).Scan(&kind, &creatorID, &authorID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "adaptation_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if kind != "audiobook" {
		writeError(w, http.StatusBadRequest, "not_audiobook")
		return
	}
	isCreator := u.ID == creatorID
	isAuthor := u.ID == authorID
	if !isCreator && !isAuthor {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if body.CreatorDiscountPercent != nil && !isCreator ||
		body.AuthorDiscountPercent != nil && !isAuthor {
		writeError(w, http.StatusForbidden, "discount_not_yours")
		return
	}

	// Upsert yang hanya menyentuh kolom milik pengirim; kolom pihak
	// lain dipertahankan dari baris lama (atau default 0/false).
	view := bundleConfigView{AdaptationID: id}
	err = tx.QueryRow(ctx,
		`INSERT INTO adaptation_bundles
		   (adaptation_id, author_discount_percent,
		    creator_discount_percent, enabled)
		 VALUES ($1, COALESCE($2, 0), COALESCE($3, 0), COALESCE($4, false))
		 ON CONFLICT (adaptation_id) DO UPDATE SET
		   author_discount_percent = COALESCE($2,
		     adaptation_bundles.author_discount_percent),
		   creator_discount_percent = COALESCE($3,
		     adaptation_bundles.creator_discount_percent),
		   enabled = COALESCE($4, adaptation_bundles.enabled),
		   updated_at = now()
		 RETURNING author_discount_percent, creator_discount_percent, enabled`,
		id, body.AuthorDiscountPercent, body.CreatorDiscountPercent,
		body.Enabled).Scan(&view.AuthorDiscountPercent,
		&view.CreatorDiscountPercent, &view.Enabled)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"bundle": view})
}

// --- Pilihan pengisi suara di halaman baca --------------------------

type audiobookOption struct {
	AdaptationID           string `json:"adaptation_id"`
	Title                  string `json:"title"`
	Language               string `json:"language"`
	CreatorID              string `json:"creator_id"`
	CreatorName            string `json:"creator_name"`
	CreatorUsername        string `json:"creator_username"`
	IsRecommended          bool   `json:"is_recommended"`
	AdaptationChapterID    string `json:"adaptation_chapter_id"`
	AdaptationChapterNum   int    `json:"adaptation_chapter_number"`
	AudioPrice             int64  `json:"audio_price_coins"`
	Entitled               bool   `json:"entitled"`
	ViaUnlock              bool   `json:"via_unlock"`
	ViaSubscription        bool   `json:"via_subscription"`
	BundleEnabled          bool   `json:"bundle_enabled"`
	AuthorDiscountPercent  *int   `json:"author_discount_percent"`
	CreatorDiscountPercent *int   `json:"creator_discount_percent"`
	BundleNovelPrice       *int64 `json:"bundle_novel_price_coins"`
	BundleAudioPrice       *int64 `json:"bundle_audio_price_coins"`
	BundlePrice            *int64 `json:"bundle_price_coins"`
	// BundlePriceDue: yang benar-benar dibayar pembaca ini sekarang
	// (bagian yang sudah dimiliki tidak ditagih lagi).
	BundlePriceDue *int64 `json:"bundle_price_due_coins"`
}

// audiobookOptions: GET /novels/{slug}/audiobook-options?chapter=N
// — daftar audiobook published yang punya bab audio untuk bab novel
// N, untuk pilihan pengisi suara di halaman baca. Harga bab audio =
// price_coins bab adaptasi, jatuh ke price_per_chapter adaptasi
// bila bab tidak mematok harga sendiri (0/null). entitled mencakup
// unlock per bab, langganan VO aktif, dan creator sendiri.
func (s *server) audiobookOptions(w http.ResponseWriter, r *http.Request) {
	u, ok := userFromContext(r.Context())
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	if staffReaderGate(w, u) {
		return
	}
	chapterNum, err := strconv.Atoi(r.URL.Query().Get("chapter"))
	if err != nil || chapterNum < 1 {
		writeError(w, http.StatusBadRequest, "invalid_chapter")
		return
	}
	slug := chi.URLParam(r, "slug")
	ctx := r.Context()

	var novelID, novelSlug, authorID string
	var isAdult, novelPublic bool
	err = s.pool.QueryRow(ctx,
		`SELECT n.id::text, n.slug, n.author_id::text,
		        `+adultNovelPredicate+`, `+publicNovelPredicate+`
		   FROM novels n
		  WHERE n.slug = $1 OR n.id::text = $1`,
		slug).Scan(&novelID, &novelSlug, &authorID, &isAdult, &novelPublic)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	isAuthor := u.ID == authorID
	if !novelPublic && !isAuthor ||
		adultBlockedFor(isAdult, u.ShowAdultContent, isAuthor, false) {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return
	}

	var chapterID string
	var isLocked, novelEntitled bool
	var unlockCost int64
	err = s.pool.QueryRow(ctx,
		`SELECT c.id::text, c.is_locked, c.unlock_cost_coins,
		        EXISTS (SELECT 1 FROM chapter_unlocks cu
		                 WHERE cu.user_id = $3 AND cu.chapter_id = c.id)
		   FROM chapters c
		  WHERE c.novel_id = $1 AND c.number = $2
		    AND c.is_published AND c.deleted_at IS NULL
		    AND (c.scheduled_at IS NULL OR c.scheduled_at <= now())`,
		novelID, chapterNum, u.ID).
		Scan(&chapterID, &isLocked, &unlockCost, &novelEntitled)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	novelPrice := int64(0)
	if isLocked || unlockCost > 0 {
		novelPrice = unlockCost
	}
	novelEntitled = novelEntitled || isAuthor || novelPrice == 0

	rows, err := s.pool.Query(ctx,
		`SELECT a.id::text, a.title, a.language, a.creator_id::text,
		        cu.display_name, COALESCE(cu.username::text, ''),
		        a.is_recommended, ac.id::text, ac.number,
		        COALESCE(NULLIF(ac.price_coins, 0),
		                 a.price_per_chapter, 0),
		        EXISTS (SELECT 1 FROM adaptation_unlocks au
		                 WHERE au.user_id = $3
		                   AND au.adaptation_chapter_id = ac.id),
		        EXISTS (SELECT 1 FROM vo_subscriptions vs
		                 WHERE vs.user_id = $3 AND vs.vo_id = a.creator_id
		                   AND vs.starts_at <= now()
		                   AND vs.expires_at > now()),
		        COALESCE(b.enabled, false),
		        b.author_discount_percent, b.creator_discount_percent
		   FROM adaptations a
		   JOIN users cu ON cu.id = a.creator_id
		   JOIN adaptation_chapters ac
		     ON ac.adaptation_id = a.id
		    AND ac.source_chapter_number = $2 AND ac.is_published
		   LEFT JOIN adaptation_bundles b ON b.adaptation_id = a.id
		  WHERE a.source_novel_id = $1 AND a.kind = 'audiobook'
		    AND a.status = 'published' AND cu.deleted_at IS NULL
		  ORDER BY a.is_recommended DESC, a.created_at ASC, a.id ASC`,
		novelID, chapterNum, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	options := []audiobookOption{}
	for rows.Next() {
		var o audiobookOption
		if err := rows.Scan(&o.AdaptationID, &o.Title, &o.Language,
			&o.CreatorID, &o.CreatorName, &o.CreatorUsername,
			&o.IsRecommended, &o.AdaptationChapterID,
			&o.AdaptationChapterNum, &o.AudioPrice, &o.ViaUnlock,
			&o.ViaSubscription, &o.BundleEnabled,
			&o.AuthorDiscountPercent, &o.CreatorDiscountPercent); err != nil {
			s.serverError(w, err)
			return
		}
		o.Entitled = o.ViaUnlock || o.ViaSubscription ||
			o.CreatorID == u.ID || o.AudioPrice == 0
		if o.BundleEnabled && o.AuthorDiscountPercent != nil &&
			o.CreatorDiscountPercent != nil {
			novelPart, audioPart, total := bundlePrices(novelPrice,
				o.AudioPrice, *o.AuthorDiscountPercent,
				*o.CreatorDiscountPercent)
			due := int64(0)
			if !novelEntitled {
				due += novelPart
			}
			if !o.Entitled {
				due += audioPart
			}
			o.BundleNovelPrice = &novelPart
			o.BundleAudioPrice = &audioPart
			o.BundlePrice = &total
			o.BundlePriceDue = &due
		}
		options = append(options, o)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"novel_id": novelID, "slug": novelSlug, "chapter": chapterNum,
		"chapter_id": chapterID, "novel_chapter_price_coins": novelPrice,
		"novel_entitled": novelEntitled, "options": options,
	})
}

// --- Paket hemat: pembelian -----------------------------------------

// creditNovelBundleSplitTx adalah fallback kecil jalur 2 untuk
// bagian NOVEL paket hemat (lihat header): platform fee dinamis
// di-floor, penulis menerima sisa, earned bucket source-traced dari
// koin berbayar pembeli (platform tidak pernah earned). Kunci
// ledger sama persis dengan distributeUnlockSplit internal/coins
// (unlock-split:<pembeli>:<bab>:<role>) supaya unlock biasa dan
// paket hemat tidak bisa membayar split bab yang sama dua kali.
func creditNovelBundleSplitTx(ctx context.Context, tx pgx.Tx,
	buyerID, chapterID, authorID string, gross, sourcePaid int64,
	platformFeePercent int) error {
	if gross <= 0 {
		return nil
	}
	if platformFeePercent < 0 {
		platformFeePercent = 0
	}
	if platformFeePercent > 100 {
		platformFeePercent = 100
	}
	platformAmt := gross * int64(platformFeePercent) / 100
	authorAmt := gross - platformAmt
	type share struct {
		userID string
		role   string
		kind   string
		amount int64
	}
	shares := []share{
		{authorID, "writer", coins.KindRevenueShare, authorAmt},
		{coins.PlatformUserID, "platform", coins.KindPlatformFee, platformAmt},
	}
	amounts := []int64{authorAmt, platformAmt}
	compositions := coins.SplitSourceComposition(amounts, gross, sourcePaid)
	for i, sh := range shares {
		if sh.amount <= 0 {
			continue
		}
		comp := compositions[i]
		if sh.role == "platform" ||
			adaptationSharedDeviceTx(ctx, tx, buyerID, sh.userID) {
			comp.Earned = 0
		}
		if _, _, _, err := grantCoinsTxBucket(ctx, tx, sh.userID,
			sh.amount, sh.kind,
			"unlock-split:"+buyerID+":"+chapterID+":"+sh.role,
			"chapter", chapterID,
			map[string]any{"gross": gross, "role": sh.role,
				"bundle": true, "source_paid": sourcePaid,
				"earned": comp.Earned},
			&comp); err != nil {
			return err
		}
	}
	return nil
}

// bundleUnlock: POST /adaptations/{id}/chapters/{number}/bundle-unlock
// — beli bab novel sumber + bab audio sekaligus harga paket hemat.
// {number} adalah nomor bab ADAPTASI; bab novelnya mengikuti
// source_chapter_number bab adaptasi itu. Sudah punya salah satu
// (unlock, bab gratis, penulis/creator sendiri, langganan VO aktif
// untuk sisi audio) -> hanya membayar bagian yang belum punya
// dengan harga paketnya. Idempoten: entitlement yang sudah ada
// tidak ditagih lagi, debit memakai kunci ledger unlock yang sama
// dengan pembelian satuan, dan seluruh pembelian satu tx — saldo
// kurang di bagian mana pun membatalkan semuanya.
func (s *server) bundleUnlock(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if staffReaderGate(w, u) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "adaptation_not_found")
		return
	}
	number, err := strconv.Atoi(chi.URLParam(r, "number"))
	if err != nil || number < 1 {
		writeError(w, http.StatusBadRequest, "invalid_chapter")
		return
	}
	if s.rejectIfSuspended(w, r, u) {
		return
	}
	ctx := r.Context()
	rates := s.loadCoinRates(ctx)
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()

	// Kunci baris adaptasi + bab audio + bab novel: perubahan harga,
	// unpublish, atau pembelian bersamaan menunggu tx ini selesai,
	// lalu membaca keadaan terbaru (pola unlock bab biasa).
	var kind, status, creatorID, authorID, novelID string
	var authorShare int
	var adaptationChapterID, sourceChapterID string
	var sourceChapterNum int
	var audioPrice, novelCost int64
	var audioPublished, novelLocked, novelPublished bool
	var novelPublic, isAdult bool
	var bundleEnabled bool
	var authorDiscount, creatorDiscount int
	err = tx.QueryRow(ctx,
		`SELECT a.kind, a.status, a.creator_id::text, n.author_id::text,
		        n.id::text,
		        COALESCE(a.author_share_percent, 0),
		        ac.id::text, ac.source_chapter_number, ac.is_published,
		        COALESCE(NULLIF(ac.price_coins, 0),
		                 a.price_per_chapter, 0),
		        c.id::text, c.is_locked, c.unlock_cost_coins,
		        c.is_published AND c.deleted_at IS NULL
		          AND (c.scheduled_at IS NULL OR c.scheduled_at <= now()),
		        `+publicNovelPredicate+`, `+adultNovelPredicate+`,
		        COALESCE(b.enabled, false),
		        COALESCE(b.author_discount_percent, 0),
		        COALESCE(b.creator_discount_percent, 0)
		   FROM adaptations a
		   JOIN novels n ON n.id = a.source_novel_id
		   JOIN adaptation_chapters ac
		     ON ac.adaptation_id = a.id AND ac.number = $2
		   JOIN chapters c
		     ON c.novel_id = n.id AND c.number = ac.source_chapter_number
		   LEFT JOIN adaptation_bundles b ON b.adaptation_id = a.id
		  WHERE a.id = $1
		  FOR UPDATE OF a, ac, c`, id, number).Scan(
		&kind, &status, &creatorID, &authorID, &novelID,
		&authorShare,
		&adaptationChapterID, &sourceChapterNum, &audioPublished,
		&audioPrice, &sourceChapterID, &novelLocked, &novelCost,
		&novelPublished, &novelPublic, &isAdult,
		&bundleEnabled, &authorDiscount, &creatorDiscount)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "adaptation_chapter_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if kind != "audiobook" {
		writeError(w, http.StatusBadRequest, "not_audiobook")
		return
	}
	isAuthor := u.ID == authorID
	isCreator := u.ID == creatorID
	if status != "published" || !audioPublished || !novelPublished ||
		!novelPublic && !isAuthor && !isCreator ||
		adultBlockedFor(isAdult, u.ShowAdultContent,
			isAuthor || isCreator, false) {
		writeError(w, http.StatusNotFound, "adaptation_chapter_not_found")
		return
	}
	if !bundleEnabled {
		writeError(w, http.StatusConflict, "bundle_not_enabled")
		return
	}

	novelPrice := int64(0)
	if novelLocked || novelCost > 0 {
		novelPrice = novelCost
	}
	var novelUnlocked, audioUnlocked bool
	if err := tx.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM chapter_unlocks
		                 WHERE user_id = $1 AND chapter_id = $2),
		        EXISTS (SELECT 1 FROM adaptation_unlocks
		                 WHERE user_id = $1
		                   AND adaptation_chapter_id = $3)`,
		u.ID, sourceChapterID, adaptationChapterID).
		Scan(&novelUnlocked, &audioUnlocked); err != nil {
		s.serverError(w, err)
		return
	}
	subscribed, err := hasVOSubscriptionTx(ctx, tx, u.ID, creatorID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	novelOwned := novelUnlocked || isAuthor || novelPrice == 0
	audioOwned := audioUnlocked || isCreator || subscribed || audioPrice == 0

	novelPart, audioPart, _ := bundlePrices(novelPrice, audioPrice,
		authorDiscount, creatorDiscount)
	if novelOwned {
		novelPart = 0
	}
	if audioOwned {
		audioPart = 0
	}
	totalDue := novelPart + audioPart

	// Gerbang akun segar belum verifikasi, sama seperti unlock bab
	// berbayar biasa (internal/coins): belanja menunggu verifikasi
	// email atau umur akun 24 jam.
	if totalDue > 0 {
		var freshUnverified bool
		if err := tx.QueryRow(ctx,
			`SELECT email_verified_at IS NULL
			        AND created_at > now() - interval '24 hours'
			   FROM users WHERE id = $1`, u.ID).
			Scan(&freshUnverified); err != nil {
			s.serverError(w, err)
			return
		}
		if freshUnverified {
			writeError(w, http.StatusForbidden,
				"email_verification_required")
			return
		}
	}

	// Bagian novel: debit + entitlement + split penulis/platform.
	if !novelOwned {
		if novelPart > 0 {
			_, charged, delta, err := grantCoinsTxBucket(ctx, tx, u.ID,
				-novelPart, coins.KindUnlockSpend,
				"unlock:"+u.ID+":"+sourceChapterID,
				"chapter", sourceChapterID,
				map[string]any{"bundle": true, "adaptation_id": id,
					"gross":            novelPrice,
					"discount_percent": authorDiscount}, nil)
			if errors.Is(err, coins.ErrInsufficientBalance) {
				writeErrorFields(w, http.StatusConflict,
					"insufficient_balance",
					map[string]any{"total_due_coins": totalDue,
						"novel_part_coins": novelPart,
						"audio_part_coins": audioPart})
				return
			}
			if errors.Is(err, coins.ErrIdempotencyMismatch) {
				writeError(w, http.StatusConflict, "idempotency_mismatch")
				return
			}
			if err != nil {
				s.serverError(w, err)
				return
			}
			if charged {
				if err := creditNovelBundleSplitTx(ctx, tx, u.ID,
					sourceChapterID, authorID, novelPart, -delta.Paid,
					rates.PlatformFeePercent); err != nil {
					s.serverError(w, err)
					return
				}
			}
		}
		if _, err := tx.Exec(ctx,
			`INSERT INTO chapter_unlocks
			   (user_id, chapter_id, price_paid_coins)
			 VALUES ($1, $2, $3)
			 ON CONFLICT (user_id, chapter_id) DO NOTHING`,
			u.ID, sourceChapterID, novelPart); err != nil {
			s.serverError(w, err)
			return
		}
	}

	// Bagian audio: debit + entitlement + split adaptasi jalur 1
	// (penulis maks 20 / platform 30 / VO sisa dari harga paket).
	// Bab audio gratis (harga 0) tetap dicatat entitlement-nya
	// supaya kenaikan harga nanti tidak mencabut akses pembeli
	// paket; langganan aktif tidak diubah jadi unlock permanen.
	if !audioUnlocked && !isCreator && !subscribed {
		if audioPart > 0 {
			// Debit + split penjualan audio oleh helper jalur 1,
			// prefix kunci sama dengan unlock audio satuan.
			_, _, err := creditAdaptationSaleTx(ctx, tx, u.ID,
				creatorID, authorID, int(audioPart), authorShare,
				adaptationChapterID,
				"adaptation-unlock:"+u.ID+":"+adaptationChapterID)
			if errors.Is(err, coins.ErrInsufficientBalance) {
				writeErrorFields(w, http.StatusConflict,
					"insufficient_balance",
					map[string]any{"total_due_coins": totalDue,
						"novel_part_coins": novelPart,
						"audio_part_coins": audioPart})
				return
			}
			if errors.Is(err, coins.ErrIdempotencyMismatch) {
				writeError(w, http.StatusConflict, "idempotency_mismatch")
				return
			}
			if err != nil {
				s.serverError(w, err)
				return
			}
		}
		if _, err := tx.Exec(ctx,
			`INSERT INTO adaptation_unlocks
			   (user_id, adaptation_chapter_id, coins_paid)
			 VALUES ($1, $2, $3)
			 ON CONFLICT DO NOTHING`,
			u.ID, adaptationChapterID, audioPart); err != nil {
			s.serverError(w, err)
			return
		}
	}

	balance, err := coinBalance(ctx, tx, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"adaptation_id": id, "adaptation_chapter_id": adaptationChapterID,
		"novel_id": novelID, "source_chapter_id": sourceChapterID,
		"source_chapter_number":    sourceChapterNum,
		"novel_price_coins":        novelPrice,
		"audio_price_coins":        audioPrice,
		"novel_part_coins":         novelPart,
		"audio_part_coins":         audioPart,
		"total_paid_coins":         totalDue,
		"balance":                  balance,
		"novel_entitled":           true,
		"audio_entitled":           true,
		"already_owned_novel":      novelOwned,
		"already_owned_audio":      audioOwned,
		"author_discount_percent":  authorDiscount,
		"creator_discount_percent": creatorDiscount,
	})
}

// --- Langganan VO ---------------------------------------------------

type voSubscriptionPlanView struct {
	VOID         string    `json:"vo_id"`
	PriceCoins   int       `json:"price_coins"`
	DurationDays int       `json:"duration_days"`
	Enabled      bool      `json:"enabled"`
	UpdatedAt    time.Time `json:"updated_at"`
}

type voSubscriptionView struct {
	ID         string    `json:"id"`
	UserID     string    `json:"user_id,omitempty"`
	VOID       string    `json:"vo_id"`
	VOName     string    `json:"vo_name,omitempty"`
	VOUsername string    `json:"vo_username,omitempty"`
	PriceCoins int       `json:"price_coins"`
	StartsAt   time.Time `json:"starts_at"`
	ExpiresAt  time.Time `json:"expires_at"`
	Active     bool      `json:"active"`
	CreatedAt  time.Time `json:"created_at"`
}

// putVOSubscriptionPlan: PUT /me/vo-subscription-plan — VO mengatur
// harga + durasi langganan akunnya sendiri. Satu rencana per akun;
// PUT berikutnya menimpa (langganan berjalan tidak berubah, harga
// dan masa berlakunya sudah snapshot di vo_subscriptions).
func (s *server) putVOSubscriptionPlan(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if staffReaderGate(w, u) {
		return
	}
	var body struct {
		PriceCoins   *int  `json:"price_coins"`
		DurationDays *int  `json:"duration_days"`
		Enabled      *bool `json:"enabled"`
	}
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	if body.PriceCoins == nil || body.DurationDays == nil ||
		!validVOSubscriptionPlan(*body.PriceCoins, *body.DurationDays) {
		writeError(w, http.StatusBadRequest, "invalid_subscription_plan")
		return
	}
	if s.rejectIfSuspended(w, r, u) {
		return
	}
	enabled := true
	if body.Enabled != nil {
		enabled = *body.Enabled
	}
	plan := voSubscriptionPlanView{VOID: u.ID}
	err := s.pool.QueryRow(r.Context(),
		`INSERT INTO vo_subscription_plans
		   (vo_id, price_coins, duration_days, enabled)
		 VALUES ($1, $2, $3, $4)
		 ON CONFLICT (vo_id) DO UPDATE SET
		   price_coins = EXCLUDED.price_coins,
		   duration_days = EXCLUDED.duration_days,
		   enabled = EXCLUDED.enabled, updated_at = now()
		 RETURNING price_coins, duration_days, enabled, updated_at`,
		u.ID, *body.PriceCoins, *body.DurationDays, enabled).
		Scan(&plan.PriceCoins, &plan.DurationDays, &plan.Enabled,
			&plan.UpdatedAt)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"plan": plan})
}

// lookupVOUser menyelesaikan {username} ke akun VO (username CITEXT,
// perbandingan lower seperti profil publik). ok=false = 404 sudah
// ditulis.
func (s *server) lookupVOUser(w http.ResponseWriter, r *http.Request) (voID, voName, voUsername string, ok bool) {
	username := strings.TrimSpace(chi.URLParam(r, "username"))
	err := s.pool.QueryRow(r.Context(),
		`SELECT id::text, display_name, COALESCE(username::text, '')
		   FROM users
		  WHERE lower(username::text) = lower($1)
		    AND deleted_at IS NULL
		    AND role NOT IN ('admin', 'super_admin')`,
		username).Scan(&voID, &voName, &voUsername)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "user_not_found")
		return "", "", "", false
	}
	if err != nil {
		s.serverError(w, err)
		return "", "", "", false
	}
	return voID, voName, voUsername, true
}

// getVOSubscriptionPlan: GET /users/{username}/vo-subscription-plan
// — rencana langganan VO itu (plan null bila belum mengatur atau
// dimatikan) plus status langganan pemanggil bila login.
func (s *server) getVOSubscriptionPlan(w http.ResponseWriter, r *http.Request) {
	voID, voName, voUsername, ok := s.lookupVOUser(w, r)
	if !ok {
		return
	}
	ctx := r.Context()
	var plan *voSubscriptionPlanView
	var p voSubscriptionPlanView
	p.VOID = voID
	err := s.pool.QueryRow(ctx,
		`SELECT price_coins, duration_days, enabled, updated_at
		   FROM vo_subscription_plans WHERE vo_id = $1`, voID).
		Scan(&p.PriceCoins, &p.DurationDays, &p.Enabled, &p.UpdatedAt)
	if err == nil && p.Enabled {
		plan = &p
	} else if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		s.serverError(w, err)
		return
	}
	resp := map[string]any{
		"vo_id": voID, "vo_name": voName, "vo_username": voUsername,
		"plan": plan, "is_subscribed": false,
	}
	if u, loggedIn := userFromContext(ctx); loggedIn && u.ID != voID {
		var expiresAt *time.Time
		if err := s.pool.QueryRow(ctx,
			`SELECT MAX(expires_at) FROM vo_subscriptions
			  WHERE user_id = $1 AND vo_id = $2
			    AND starts_at <= now() AND expires_at > now()`,
			u.ID, voID).Scan(&expiresAt); err != nil {
			s.serverError(w, err)
			return
		}
		if expiresAt != nil {
			resp["is_subscribed"] = true
			resp["subscription_expires_at"] = *expiresAt
		}
	}
	writeJSON(w, http.StatusOK, resp)
}

// subscribeVO: POST /users/{username}/vo-subscribe — beli/perpanjang
// langganan ke akun VO. Harga dari rencana VO saat pembelian
// (snapshot), bagi hasil platform 30%, penulis asli sesuai persen
// lisensi adaptasi audiobook di katalog VO, VO sisanya. Masih
// aktif -> periode
// baru ditumpuk mulai expires_at berjalan, tidak ada hari hangus.
// Idempoten per pembelian: body opsional {idempotency_key} — replay
// kunci yang sama mengembalikan langganan yang sama tanpa menagih
// lagi; tanpa kunci setiap POST adalah satu pembelian (perpanjangan
// memang boleh dibeli lagi). Debit, baris langganan, dan kredit
// split satu tx; baris rencana dikunci supaya dua pembelian
// bersamaan menumpuk rapi, bukan tumpang tindih.
func (s *server) subscribeVO(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if staffReaderGate(w, u) {
		return
	}
	var body struct {
		IdempotencyKey string `json:"idempotency_key"`
	}
	if !decodeStrict(w, r, &body, 4096, true) {
		return
	}
	clientKey := strings.TrimSpace(body.IdempotencyKey)
	if len(clientKey) > 128 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	voID, voName, voUsername, ok := s.lookupVOUser(w, r)
	if !ok {
		return
	}
	if voID == u.ID {
		writeError(w, http.StatusBadRequest, "self_subscription")
		return
	}
	if s.rejectIfSuspended(w, r, u) {
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var priceCoins, durationDays int
	var planEnabled bool
	err = tx.QueryRow(ctx,
		`SELECT price_coins, duration_days, enabled
		   FROM vo_subscription_plans WHERE vo_id = $1
		  FOR UPDATE`, voID).Scan(&priceCoins, &durationDays, &planEnabled)
	if errors.Is(err, pgx.ErrNoRows) || err == nil && !planEnabled {
		writeError(w, http.StatusConflict, "subscription_plan_unavailable")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}

	// Replay pembelian yang sama: kembalikan baris aslinya.
	if clientKey != "" {
		var existing voSubscriptionView
		err := tx.QueryRow(ctx,
			`SELECT id::text, vo_id::text, price_coins, starts_at,
			        expires_at, created_at
			   FROM vo_subscriptions
			  WHERE user_id = $1 AND idempotency_key = $2`,
			u.ID, clientKey).Scan(&existing.ID, &existing.VOID,
			&existing.PriceCoins, &existing.StartsAt,
			&existing.ExpiresAt, &existing.CreatedAt)
		if err == nil {
			if existing.VOID != voID {
				writeError(w, http.StatusConflict, "idempotency_mismatch")
				return
			}
			balance, err := coinBalance(ctx, tx, u.ID)
			if err != nil {
				s.serverError(w, err)
				return
			}
			if err := tx.Commit(ctx); err != nil {
				s.serverError(w, err)
				return
			}
			existing.VOName, existing.VOUsername = voName, voUsername
			existing.Active = existing.ExpiresAt.After(time.Now())
			writeJSON(w, http.StatusOK, map[string]any{
				"subscription": existing, "charged": false,
				"balance": balance,
			})
			return
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			s.serverError(w, err)
			return
		}
	}

	catalog, err := loadVOSubscriptionCatalogTx(ctx, tx, voID)
	if err != nil {
		s.serverError(w, err)
		return
	}

	key := clientKey
	if key == "" {
		raw := make([]byte, 16)
		if _, err := rand.Read(raw); err != nil {
			s.serverError(w, err)
			return
		}
		key = "auto-" + hex.EncodeToString(raw)
	}
	debitKey := "vo-subscribe:" + u.ID + ":" + key
	price := int64(priceCoins)
	_, charged, delta, err := grantCoinsTxBucket(ctx, tx, u.ID, -price,
		coins.KindUnlockSpend, debitKey, "vo_subscription", voID,
		map[string]any{"vo_id": voID, "duration_days": durationDays}, nil)
	if errors.Is(err, coins.ErrInsufficientBalance) {
		writeErrorFields(w, http.StatusConflict, "insufficient_balance",
			map[string]any{"price_coins": price})
		return
	}
	if errors.Is(err, coins.ErrIdempotencyMismatch) {
		writeError(w, http.StatusConflict, "idempotency_mismatch")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}

	// Periode baru mulai sekarang, atau tepat saat langganan
	// berjalan berakhir bila masih aktif (tumpuk, tidak hangus).
	var startsAt time.Time
	if err := tx.QueryRow(ctx,
		`SELECT GREATEST(now(), COALESCE(
		   (SELECT MAX(expires_at) FROM vo_subscriptions
		     WHERE user_id = $1 AND vo_id = $2
		       AND expires_at > now()), now()))`,
		u.ID, voID).Scan(&startsAt); err != nil {
		s.serverError(w, err)
		return
	}
	expiresAt := startsAt.AddDate(0, 0, durationDays)
	sub := voSubscriptionView{
		VOID: voID, VOName: voName, VOUsername: voUsername,
		PriceCoins: priceCoins, StartsAt: startsAt,
		ExpiresAt: expiresAt, Active: true,
	}
	var storedKey *string
	if clientKey != "" {
		storedKey = &clientKey
	}
	if err := tx.QueryRow(ctx,
		`INSERT INTO vo_subscriptions
		   (user_id, vo_id, price_coins, starts_at, expires_at,
		    idempotency_key)
		 VALUES ($1, $2, $3, $4, $5, $6)
		 RETURNING id::text, created_at`,
		u.ID, voID, priceCoins, startsAt, expiresAt, storedKey).
		Scan(&sub.ID, &sub.CreatedAt); err != nil {
		s.serverError(w, err)
		return
	}

	// Split hanya saat debit benar-benar terjadi; replay ledger
	// tanpa baris langganan (data lama) tidak membayar dua kali
	// karena kreditnya berkunci turunan debit yang sama.
	if charged {
		voAmt, platformAmt, authorShares := voSubscriptionSplit(price,
			catalog)
		type share struct {
			userID         string
			role           string
			kind           string
			amount         int64
			ledgerSuffix   string
			adaptationIDs  []string
			sourceNovelIDs []string
		}
		shares := []share{
			{userID: voID, role: "voice_over",
				kind: coins.KindRevenueShare, amount: voAmt,
				ledgerSuffix: "voice_over"},
		}
		for _, authorShare := range authorShares {
			shares = append(shares, share{
				userID: authorShare.AuthorID,
				role:   "original_author",
				kind:   coins.KindRevenueShare,
				amount: authorShare.Amount,
				ledgerSuffix: "original_author:" +
					authorShare.AuthorID,
				adaptationIDs:  authorShare.AdaptationIDs,
				sourceNovelIDs: authorShare.SourceNovelIDs,
			})
		}
		shares = append(shares, share{
			userID: coins.PlatformUserID, role: "platform",
			kind: coins.KindPlatformFee, amount: platformAmt,
			ledgerSuffix: "platform",
		})
		amounts := make([]int64, len(shares))
		for i, sh := range shares {
			amounts[i] = sh.amount
		}
		compositions := coins.SplitSourceComposition(amounts, price,
			-delta.Paid)
		for i, sh := range shares {
			if sh.amount <= 0 {
				continue
			}
			comp := compositions[i]
			if sh.role == "platform" || sh.userID == u.ID ||
				adaptationSharedDeviceTx(ctx, tx, u.ID, sh.userID) {
				// Platform tidak pernah earned; langganan dari akun
				// sendiri/alt satu device tidak jadi earned cashable
				// untuk VO maupun penulis asli.
				comp.Earned = 0
			}
			meta := map[string]any{"vo_id": voID, "gross": price,
				"role": sh.role, "duration_days": durationDays,
				"platform_percent": adaptationPlatformPercent,
				"source_paid":      -delta.Paid, "earned": comp.Earned}
			if len(sh.adaptationIDs) > 0 {
				meta["adaptation_ids"] = sh.adaptationIDs
				meta["source_novel_ids"] = sh.sourceNovelIDs
				meta["source_author_id"] = sh.userID
			}
			if _, _, _, err := grantCoinsTxBucket(ctx, tx, sh.userID,
				sh.amount, sh.kind, debitKey+":"+sh.ledgerSuffix,
				"vo_subscription", sub.ID, meta, &comp); err != nil {
				s.serverError(w, err)
				return
			}
		}
	}
	balance, err := coinBalance(ctx, tx, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"subscription": sub, "charged": charged, "balance": balance,
	})
}

// myVOSubscriptions: GET /me/vo-subscriptions — riwayat langganan
// VO pemanggil (aktif dan kedaluwarsa, active menandai yang
// berlaku sekarang), terbaru berakhir duluan.
func (s *server) myVOSubscriptions(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if staffReaderGate(w, u) {
		return
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT vs.id::text, vs.vo_id::text, vo.display_name,
		        COALESCE(vo.username::text, ''), vs.price_coins,
		        vs.starts_at, vs.expires_at,
		        vs.starts_at <= now() AND vs.expires_at > now(),
		        vs.created_at
		   FROM vo_subscriptions vs
		   JOIN users vo ON vo.id = vs.vo_id
		  WHERE vs.user_id = $1
		  ORDER BY vs.expires_at DESC, vs.created_at DESC`, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	subs := []voSubscriptionView{}
	for rows.Next() {
		var sub voSubscriptionView
		if err := rows.Scan(&sub.ID, &sub.VOID, &sub.VOName,
			&sub.VOUsername, &sub.PriceCoins, &sub.StartsAt,
			&sub.ExpiresAt, &sub.Active, &sub.CreatedAt); err != nil {
			s.serverError(w, err)
			return
		}
		subs = append(subs, sub)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"subscriptions": subs})
}
