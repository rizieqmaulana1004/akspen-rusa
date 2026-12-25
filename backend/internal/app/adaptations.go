package app

// Fondasi lisensi adaptasi (Rizieq 2026-12-24, Jalur 1; migration
// 000091). Penulis membuka izin adaptasi per buku per kind
// (audiobook/comic/fanfic/translation); selama izin menyala siapa
// pun selain penulis bukunya sendiri langsung boleh membuat
// adaptasi, dan mematikan izin tidak menghentikan adaptasi lama.
// Bagi hasil penjualan bab: penulis asli maks 20% (translation
// maks 50%), platform 30%, pembuat adaptasi sisanya. Pembuat boleh
// menawar persen penulis lebih kecil (boleh 0 = lisensi publik);
// penawaran harus disetujui dulu (adaptation_offers, state machine
// sama seperti fanfic) sebelum adaptasi/babnya bisa terbit. Persen
// disepakati di-snapshot ke adaptations.author_share_percent.
// Penulis asli merekomendasikan maks 1 adaptasi per kind (fanfic
// tidak ikut rekomendasi). Editor tidak berubah: tetap kontrak
// kerja marketplace.
//
// Helper bersama untuk jalur lain (audio/bundle/langganan VO di
// adaptations_audio.go, katalog di adaptations_catalog.go):
// adaptationSplit, maxAuthorShare, validAdaptationKind,
// loadAdaptationLicense, requireAdaptationLicenseTx, dan
// creditAdaptationSaleTx (debit pembeli + split earned
// source-traced dalam tx pgx pemanggil).

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"novelovia/backend/internal/coins"
)

// adaptationPlatformPercent is the platform cut of every adaptation
// sale (Rizieq 2026-12-24). Snapshotted onto adaptations at creation
// (platform_percent) so a future rate change never rewrites deals;
// adaptationSplit always splits at this rate.
const adaptationPlatformPercent = 30

// maxAdaptationPriceCoins caps a chapter price (same ceiling the
// marketplace uses for coin prices); prices are server-validated,
// never trusted from the client beyond this bound.
const maxAdaptationPriceCoins = 100000

// adaptationKinds is the canonical kind order for license listings.
var adaptationKinds = []string{"audiobook", "comic", "fanfic", "translation"}

func validAdaptationKind(kind string) bool {
	switch kind {
	case "audiobook", "comic", "fanfic", "translation":
		return true
	}
	return false
}

// maxAuthorShare is the highest author_share_percent a license (or
// offer) for kind may carry: translation 50, everything else 20.
func maxAuthorShare(kind string) int {
	if kind == "translation" {
		return 50
	}
	return 20
}

// adaptationSplit divides one sale price: platform 30% floored,
// original author authorPct% floored, creator keeps the exact
// remainder (rounding residue goes to the creator, shares always
// sum to price). authorPct is clamped so the creator never goes
// negative even for a legacy snapshot above the current cap.
func adaptationSplit(price, authorPct int) (author, platform, creator int) {
	if price <= 0 {
		return 0, 0, 0
	}
	if authorPct < 0 {
		authorPct = 0
	}
	platform = price * adaptationPlatformPercent / 100
	author = price * authorPct / 100
	if author > price-platform {
		author = price - platform
	}
	creator = price - platform - author
	return author, platform, creator
}

// errAdaptationLicenseClosed: no license row, or enabled=false.
// Creating an adaptation requires the license ON at creation time;
// turning it off later never stops existing adaptations.
var errAdaptationLicenseClosed = errors.New("app: adaptation license closed")

type adaptationLicense struct {
	ID                    string     `json:"id,omitempty"`
	NovelID               string     `json:"novel_id"`
	Kind                  string     `json:"kind"`
	Enabled               bool       `json:"enabled"`
	AuthorSharePercent    int        `json:"author_share_percent"`
	Terms                 string     `json:"terms"`
	MaxAuthorSharePercent int        `json:"max_author_share_percent"`
	CreatedAt             *time.Time `json:"created_at,omitempty"`
	UpdatedAt             *time.Time `json:"updated_at,omitempty"`
}

// defaultAdaptationLicense is the unset state for a kind: closed,
// listed at the kind's max author share (the creator may counter
// lower; accepting takes the listed split).
func defaultAdaptationLicense(novelID, kind string) adaptationLicense {
	return adaptationLicense{
		NovelID: novelID, Kind: kind, Enabled: false,
		AuthorSharePercent:    maxAuthorShare(kind),
		MaxAuthorSharePercent: maxAuthorShare(kind),
	}
}

// loadAdaptationLicense reads one (novel, kind) license through q
// (pool or tx). found=false means no row yet; the returned license
// is then the default (closed) state, so callers never special-case
// a missing row.
func loadAdaptationLicense(ctx context.Context, q querier, novelID, kind string) (adaptationLicense, bool, error) {
	lic := defaultAdaptationLicense(novelID, kind)
	err := q.QueryRow(ctx,
		`SELECT id::text, enabled, author_share_percent, terms,
		        created_at, updated_at
		   FROM adaptation_licenses
		  WHERE novel_id = $1 AND kind = $2`, novelID, kind).
		Scan(&lic.ID, &lic.Enabled, &lic.AuthorSharePercent, &lic.Terms,
			&lic.CreatedAt, &lic.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return lic, false, nil
	}
	if err != nil {
		return lic, false, err
	}
	return lic, true, nil
}

// requireAdaptationLicenseTx locks the license row inside tx and
// returns it only when enabled; otherwise errAdaptationLicenseClosed.
// Callers creating an adaptation must ALSO lock the source novel row
// first (same order as putAdaptationLicense: novel, then license) so
// a license toggle cannot race the creation.
func requireAdaptationLicenseTx(ctx context.Context, tx pgx.Tx, novelID, kind string) (adaptationLicense, error) {
	lic := defaultAdaptationLicense(novelID, kind)
	err := tx.QueryRow(ctx,
		`SELECT id::text, enabled, author_share_percent, terms,
		        created_at, updated_at
		   FROM adaptation_licenses
		  WHERE novel_id = $1 AND kind = $2
		  FOR UPDATE`, novelID, kind).
		Scan(&lic.ID, &lic.Enabled, &lic.AuthorSharePercent, &lic.Terms,
			&lic.CreatedAt, &lic.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return lic, errAdaptationLicenseClosed
	}
	if err != nil {
		return lic, err
	}
	if !lic.Enabled {
		return lic, errAdaptationLicenseClosed
	}
	return lic, nil
}

// adaptationSharedDeviceTx mirrors coins.SharedDeviceTx (which takes
// a *sql.Tx) for pgx transactions: same device signal between buyer
// and recipient strips earned to non-cashable, so bought coins
// cannot be laundered into withdrawable earned through an alt
// account. IP alone never counts; a missing user_signals table
// (minimal test schemas) counts as not shared.
func adaptationSharedDeviceTx(ctx context.Context, tx pgx.Tx, a, b string) bool {
	if a == "" || b == "" || a == b {
		return a == b && a != ""
	}
	var exists bool
	if err := tx.QueryRow(ctx,
		`SELECT to_regclass('user_signals') IS NOT NULL`).Scan(&exists); err != nil || !exists {
		return false
	}
	var n int
	err := tx.QueryRow(ctx, `
		SELECT COUNT(*) FROM user_signals x
		  JOIN user_signals y
		    ON x.signal_type = y.signal_type
		   AND x.signal_hash = y.signal_hash
		 WHERE x.user_id = $1 AND y.user_id = $2
		   AND x.signal_type IN ('device', 'device_id')`, a, b).Scan(&n)
	return err == nil && n > 0
}

// creditAdaptationSaleTx settles one adaptation sale inside tx:
// debit buyer price coins (unlock_spend), then credit creator,
// original author, and platform per adaptationSplit(price,
// authorPct) as revenue_share / platform_fee. Earned is
// source-traced exactly like a chapter unlock / fansart gift
// (coins.SplitSourceComposition over the buyer's spend composition):
// only the part funded by the buyer's PAID coins becomes cashable
// earned; platform earned is always 0, and a recipient who IS the
// buyer (self-buy) or shares a device with the buyer earns nothing
// cashable. Creator == original author merges into one credit.
//
// idempotencyPrefix must uniquely identify the sale (e.g.
// "adaptation-unlock:<buyerID>:<chapterID>"); ledger keys are
// prefix+":spend|creator|author|platform". granted=false means the
// spend was an idempotent replay and nothing moved (balanceAfter is
// the original spend's balance_after). price <= 0 moves nothing.
// The caller owns tx and MUST roll back on error; insufficient
// balance surfaces as coins.ErrInsufficientBalance.
func creditAdaptationSaleTx(ctx context.Context, tx pgx.Tx,
	buyerID, creatorID, sourceAuthorID string,
	price, authorPct int, refID, idempotencyPrefix string) (balanceAfter int64, granted bool, err error) {
	if price <= 0 {
		return 0, false, nil
	}
	if idempotencyPrefix == "" {
		return 0, false, coins.ErrInvalidIdempotencyKey
	}
	authorAmt, platformAmt, creatorAmt := adaptationSplit(price, authorPct)
	meta := map[string]any{
		"buyer_id": buyerID, "creator_id": creatorID,
		"source_author_id": sourceAuthorID, "gross": price,
		"author_share_percent": authorPct,
		"platform_percent":     adaptationPlatformPercent,
	}
	balanceAfter, granted, spendDelta, err := grantCoinsTxBucket(ctx, tx,
		buyerID, -int64(price), coins.KindUnlockSpend,
		idempotencyPrefix+":spend", "adaptation", refID, meta, nil)
	if err != nil || !granted {
		return balanceAfter, granted, err
	}
	type share struct {
		userID string
		role   string
		amount int
		kind   string
	}
	shares := []share{}
	if creatorID == sourceAuthorID {
		if creatorAmt+authorAmt > 0 {
			shares = append(shares, share{creatorID, "creator",
				creatorAmt + authorAmt, coins.KindRevenueShare})
		}
	} else {
		if creatorAmt > 0 {
			shares = append(shares, share{creatorID, "creator",
				creatorAmt, coins.KindRevenueShare})
		}
		if authorAmt > 0 {
			shares = append(shares, share{sourceAuthorID, "original_author",
				authorAmt, coins.KindRevenueShare})
		}
	}
	if platformAmt > 0 {
		shares = append(shares, share{coins.PlatformUserID, "platform",
			platformAmt, coins.KindPlatformFee})
	}
	amounts := make([]int64, len(shares))
	for i, sh := range shares {
		amounts[i] = int64(sh.amount)
	}
	compositions := coins.SplitSourceComposition(amounts, int64(price), -spendDelta.Paid)
	for i, sh := range shares {
		comp := compositions[i]
		if sh.role == "platform" || sh.userID == buyerID ||
			adaptationSharedDeviceTx(ctx, tx, buyerID, sh.userID) {
			comp.Earned = 0
		}
		shareMeta := map[string]any{
			"buyer_id": buyerID, "creator_id": creatorID,
			"source_author_id": sourceAuthorID, "gross": price,
			"role": sh.role, "author_share_percent": authorPct,
			"platform_percent": adaptationPlatformPercent,
			"earned":           comp.Earned,
		}
		if _, _, _, err := grantCoinsTxBucket(ctx, tx, sh.userID,
			int64(sh.amount), sh.kind,
			idempotencyPrefix+":"+sh.role, "adaptation", refID,
			shareMeta, &comp); err != nil {
			return 0, false, err
		}
	}
	return balanceAfter, true, nil
}

// adaptationOfferTransition is the negotiation state machine, the
// same shape as fanfic (respondFanficOffer):
//
//	pending   --source author accept-->  accepted (agreed = proposed)
//	pending   --source author reject-->  rejected
//	pending   --source author counter->  countered (counter = percent)
//	countered --creator accept-------->  accepted (agreed = counter)
//	countered --creator counter------->  pending   (proposed = percent)
//	countered --creator reject-------->  rejected
//	rejected  --creator counter------->  pending   (re-offer)
//
// Percent range (cap per kind) is validated by the caller; ok=false
// is an invalid transition for this actor/state/action.
func adaptationOfferTransition(status string, isSourceAuthor, isCreator bool,
	action string, proposed int, counter, percent *int) (
	newStatus string, newProposed int, newCounter, agreed *int, ok bool) {
	newProposed, newCounter = proposed, counter
	switch {
	case status == "pending" && isSourceAuthor && action == "accept":
		p := proposed
		return "accepted", proposed, counter, &p, true
	case status == "pending" && isSourceAuthor && action == "reject":
		return "rejected", proposed, counter, nil, true
	case status == "pending" && isSourceAuthor && action == "counter" && percent != nil:
		return "countered", proposed, percent, nil, true
	case status == "countered" && isCreator && action == "accept" && counter != nil:
		return "accepted", proposed, counter, counter, true
	case status == "countered" && isCreator && action == "counter" && percent != nil:
		return "pending", *percent, nil, nil, true
	case status == "countered" && isCreator && action == "reject":
		return "rejected", proposed, counter, nil, true
	case status == "rejected" && isCreator && action == "counter" && percent != nil:
		return "pending", *percent, nil, nil, true
	}
	return status, proposed, counter, nil, false
}

// adaptationPublishBlocked: an adaptation whose offer exists but is
// not accepted may hold drafts only. No offer row (legacy/manual
// rows) does not block.
func adaptationPublishBlocked(hasOffer bool, offerStatus string) bool {
	return hasOffer && offerStatus != "accepted"
}

// --- Shared row shapes -------------------------------------------------------

type adaptation struct {
	ID                 string    `json:"id"`
	SourceNovelID      string    `json:"source_novel_id"`
	SourceNovelSlug    string    `json:"source_novel_slug"`
	SourceNovelTitle   string    `json:"source_novel_title"`
	SourceAuthorID     string    `json:"source_author_id"`
	SourceAuthorName   string    `json:"source_author_name"`
	CreatorID          string    `json:"creator_id"`
	CreatorName        string    `json:"creator_name"`
	CreatorUsername    string    `json:"creator_username"`
	Kind               string    `json:"kind"`
	Title              string    `json:"title"`
	Synopsis           string    `json:"synopsis"`
	CoverURL           *string   `json:"cover_url"`
	Language           string    `json:"language"`
	Status             string    `json:"status"`
	AuthorSharePercent int       `json:"author_share_percent"`
	PlatformPercent    int       `json:"platform_percent"`
	PricePerChapter    int       `json:"price_per_chapter"`
	IsRecommended      bool      `json:"is_recommended"`
	ChapterCount       int64     `json:"chapter_count"`
	OfferStatus        *string   `json:"offer_status"`
	CreatedAt          time.Time `json:"created_at"`
	UpdatedAt          time.Time `json:"updated_at"`
}

// adaptationCols: alias a = adaptations, n = source novel. Fanfic
// never surfaces as recommended (Rizieq: rekomendasi bukan untuk
// fanfic), whatever a legacy/manual row says.
const adaptationCols = `
SELECT a.id::text, a.source_novel_id::text, n.slug, n.title,
       n.author_id::text, au.display_name,
       a.creator_id::text, cu.display_name,
       COALESCE(cu.username::text, ''),
       a.kind, a.title, a.synopsis, a.cover_url, a.language, a.status,
       a.author_share_percent, a.platform_percent, a.price_per_chapter,
       (a.is_recommended AND a.kind <> 'fanfic'),
       (SELECT COUNT(*) FROM adaptation_chapters ac
         WHERE ac.adaptation_id = a.id AND ac.is_published),
       (SELECT o.status FROM adaptation_offers o
         WHERE o.adaptation_id = a.id),
       a.created_at, a.updated_at
  FROM adaptations a
  JOIN novels n ON n.id = a.source_novel_id
  JOIN users au ON au.id = n.author_id
  JOIN users cu ON cu.id = a.creator_id`

func scanAdaptation(row pgx.Row) (adaptation, error) {
	var a adaptation
	err := row.Scan(&a.ID, &a.SourceNovelID, &a.SourceNovelSlug,
		&a.SourceNovelTitle, &a.SourceAuthorID, &a.SourceAuthorName,
		&a.CreatorID, &a.CreatorName, &a.CreatorUsername,
		&a.Kind, &a.Title, &a.Synopsis, &a.CoverURL, &a.Language,
		&a.Status, &a.AuthorSharePercent, &a.PlatformPercent,
		&a.PricePerChapter, &a.IsRecommended, &a.ChapterCount,
		&a.OfferStatus, &a.CreatedAt, &a.UpdatedAt)
	return a, err
}

func (s *server) adaptationByID(ctx context.Context, id string) (adaptation, error) {
	return scanAdaptation(s.pool.QueryRow(ctx, adaptationCols+" WHERE a.id = $1", id))
}

// sourceNovel is the source-novel facts adaptation handlers gate on.
type sourceNovel struct {
	ID       string
	Slug     string
	Title    string
	AuthorID string
	IsPublic bool
	Deleted  bool // deleted or taken down
	IsFanfic bool
	IsAdult  bool
}

// loadSourceNovel resolves a novel by slug (alias n for the adult
// predicate). pgx.ErrNoRows when the slug is unknown.
func loadSourceNovel(ctx context.Context, q querier, slug string) (sourceNovel, error) {
	var n sourceNovel
	err := q.QueryRow(ctx,
		`SELECT n.id::text, n.slug, n.title, n.author_id::text,
		        n.is_public,
		        (n.deleted_at IS NOT NULL OR n.takedown_at IS NOT NULL),
		        n.fanfic_of_novel_id IS NOT NULL,
		        `+adultNovelPredicate+`
		   FROM novels n WHERE n.slug = $1`, slug).
		Scan(&n.ID, &n.Slug, &n.Title, &n.AuthorID, &n.IsPublic,
			&n.Deleted, &n.IsFanfic, &n.IsAdult)
	return n, err
}

// publicSourceVisible: a source novel is publicly visible when it is
// public, not deleted/taken down, and not adult-gated for this
// viewer (its own author always sees it).
func publicSourceVisible(n sourceNovel, viewerID string, showAdult bool) bool {
	if n.Deleted || !n.IsPublic {
		return false
	}
	if n.IsAdult && !showAdult && viewerID != n.AuthorID {
		return false
	}
	return true
}

// ownSourceNovel resolves slug + ownership for license/recommend
// endpoints, answering 404/403 itself.
func (s *server) ownSourceNovel(w http.ResponseWriter, r *http.Request, u user) (sourceNovel, bool) {
	n, err := loadSourceNovel(r.Context(), s.pool, chi.URLParam(r, "slug"))
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return n, false
	}
	if err != nil {
		s.serverError(w, err)
		return n, false
	}
	if n.AuthorID != u.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return n, false
	}
	return n, true
}

// validAdaptationCover normalizes an optional cover: nil/empty stays
// nil, otherwise the same rule novel/fanfic creation applies.
func validAdaptationCover(cover *string) (*string, bool) {
	if cover == nil {
		return nil, true
	}
	c := strings.TrimSpace(*cover)
	if c == "" {
		return nil, true
	}
	if validCoverURL(c) || validExternalCoverURL(c) {
		return &c, true
	}
	return nil, false
}

// --- Licenses ----------------------------------------------------------------

// getMyAdaptationLicenses: GET /author/novels/{slug}/adaptation-licenses
// (owner) — all four kinds, defaults for kinds never configured.
func (s *server) getMyAdaptationLicenses(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	n, ok := s.ownSourceNovel(w, r, u)
	if !ok {
		return
	}
	licenses := make([]adaptationLicense, 0, len(adaptationKinds))
	for _, kind := range adaptationKinds {
		lic, _, err := loadAdaptationLicense(r.Context(), s.pool, n.ID, kind)
		if err != nil {
			s.serverError(w, err)
			return
		}
		licenses = append(licenses, lic)
	}
	writeJSON(w, http.StatusOK, map[string]any{"licenses": licenses})
}

type putAdaptationLicenseBody struct {
	// Pointers: omitted keeps the current value, so toggling
	// enabled alone never resets the split/terms.
	Enabled            *bool   `json:"enabled"`
	AuthorSharePercent *int    `json:"author_share_percent"`
	Terms              *string `json:"terms"`
}

// putAdaptationLicense: PUT /author/novels/{slug}/adaptation-licenses/{kind}
// (owner). Share is capped per kind (20, translation 50). Kind
// fanfic syncs the legacy fanfic_licenses row in the same tx so the
// existing fanfic flow sees the same switch; enabling fanfic keeps
// the existing 20-published-chapters eligibility, and no kind may be
// opened on a fanfic novel (rights chain stays one level deep, same
// as fanfic-of-fanfic). Disabling never stops existing adaptations.
func (s *server) putAdaptationLicense(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	kind := strings.ToLower(strings.TrimSpace(chi.URLParam(r, "kind")))
	if !validAdaptationKind(kind) {
		writeError(w, http.StatusBadRequest, "invalid_kind")
		return
	}
	n, ok := s.ownSourceNovel(w, r, u)
	if !ok {
		return
	}
	var body putAdaptationLicenseBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	if body.AuthorSharePercent != nil &&
		(*body.AuthorSharePercent < 0 || *body.AuthorSharePercent > maxAuthorShare(kind)) {
		writeErrorFields(w, http.StatusBadRequest, "invalid_license_share",
			map[string]any{"max_author_share_percent": maxAuthorShare(kind)})
		return
	}
	if body.Terms != nil && utf8.RuneCountInString(strings.TrimSpace(*body.Terms)) > 2000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}

	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	// Lock order novel -> license, same as createAdaptation.
	var isFanfic bool
	var published int64
	if err := tx.QueryRow(r.Context(),
		`SELECT n.fanfic_of_novel_id IS NOT NULL,
		        (SELECT COUNT(*) FROM chapters c
		          WHERE c.novel_id = n.id AND c.is_published
		            AND (c.scheduled_at IS NULL OR c.scheduled_at <= now()))
		   FROM novels n WHERE n.id = $1 FOR UPDATE OF n`, n.ID).
		Scan(&isFanfic, &published); err != nil {
		s.serverError(w, err)
		return
	}
	current, _, err := loadAdaptationLicense(r.Context(), tx, n.ID, kind)
	if err != nil {
		s.serverError(w, err)
		return
	}
	enabled := current.Enabled
	if body.Enabled != nil {
		enabled = *body.Enabled
	}
	share := current.AuthorSharePercent
	if body.AuthorSharePercent != nil {
		share = *body.AuthorSharePercent
	}
	terms := current.Terms
	if body.Terms != nil {
		terms = strings.TrimSpace(*body.Terms)
	}
	if enabled && isFanfic {
		writeError(w, http.StatusForbidden, "adaptation_of_fanfic")
		return
	}
	if enabled && kind == "fanfic" && published < fanficLicenseMinChapters {
		writeErrorFields(w, http.StatusForbidden, "fanfic_not_eligible",
			map[string]any{
				"published_chapters": published,
				"min_chapters":       fanficLicenseMinChapters,
			})
		return
	}
	if _, err := tx.Exec(r.Context(),
		`INSERT INTO adaptation_licenses
		   (novel_id, kind, enabled, author_share_percent, terms)
		 VALUES ($1, $2, $3, $4, $5)
		 ON CONFLICT (novel_id, kind) DO UPDATE
		   SET enabled = EXCLUDED.enabled,
		       author_share_percent = EXCLUDED.author_share_percent,
		       terms = EXCLUDED.terms, updated_at = now()`,
		n.ID, kind, enabled, share, terms); err != nil {
		s.serverError(w, err)
		return
	}
	if kind == "fanfic" {
		if _, err := tx.Exec(r.Context(),
			`INSERT INTO fanfic_licenses
			   (novel_id, enabled, author_share_percent, terms)
			 VALUES ($1, $2, $3, $4)
			 ON CONFLICT (novel_id) DO UPDATE
			   SET enabled = EXCLUDED.enabled,
			       author_share_percent = EXCLUDED.author_share_percent,
			       terms = EXCLUDED.terms, updated_at = now()`,
			n.ID, enabled, share, terms); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	lic, _, err := loadAdaptationLicense(r.Context(), s.pool, n.ID, kind)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"license": lic})
}

// getPublicAdaptationLicenses: GET /novels/{slug}/adaptation-licenses
// — enabled kinds only, for a publicly visible novel.
func (s *server) getPublicAdaptationLicenses(w http.ResponseWriter, r *http.Request) {
	n, err := loadSourceNovel(r.Context(), s.pool, chi.URLParam(r, "slug"))
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	viewerID := ""
	if u, ok := userFromContext(r.Context()); ok {
		viewerID = u.ID
	}
	if !publicSourceVisible(n, viewerID, viewerShowsAdult(r)) {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return
	}
	licenses := []adaptationLicense{}
	for _, kind := range adaptationKinds {
		lic, found, err := loadAdaptationLicense(r.Context(), s.pool, n.ID, kind)
		if err != nil {
			s.serverError(w, err)
			return
		}
		if found && lic.Enabled {
			licenses = append(licenses, lic)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"licenses": licenses})
}

// --- Creation + negotiation --------------------------------------------------

type createAdaptationBody struct {
	Kind            string  `json:"kind"`
	Title           string  `json:"title"`
	Synopsis        string  `json:"synopsis"`
	CoverURL        *string `json:"cover_url"`
	Language        string  `json:"language"`
	PricePerChapter int     `json:"price_per_chapter"`
	// Mode "accept" (default) takes the listed split and the
	// adaptation may publish immediately; "counter" proposes a
	// SMALLER author share and waits for the source author —
	// draft-only until accepted.
	Mode                       string `json:"mode"`
	ProposedAuthorSharePercent *int   `json:"proposed_author_share_percent"`
	Message                    string `json:"message"`
}

// createAdaptation: POST /novels/{slug}/adaptations. Any logged-in
// user except the source author, while the kind's license is on.
// The license is rechecked under lock inside the creation tx, so a
// license switched off (or repriced) concurrently cannot produce an
// adaptation on stale terms.
func (s *server) createAdaptation(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body createAdaptationBody
	if !decodeStrict(w, r, &body, 16384, false) {
		return
	}
	body.Kind = strings.ToLower(strings.TrimSpace(body.Kind))
	body.Title = strings.TrimSpace(body.Title)
	body.Synopsis = strings.TrimSpace(body.Synopsis)
	body.Language = strings.ToLower(strings.TrimSpace(body.Language))
	if body.Language == "" {
		body.Language = "id"
	}
	body.Mode = strings.ToLower(strings.TrimSpace(body.Mode))
	if body.Mode == "" {
		body.Mode = "accept"
	}
	body.Message = strings.TrimSpace(body.Message)
	if !validAdaptationKind(body.Kind) {
		writeError(w, http.StatusBadRequest, "invalid_kind")
		return
	}
	if body.Mode != "accept" && body.Mode != "counter" {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if body.Mode == "counter" && (body.ProposedAuthorSharePercent == nil ||
		*body.ProposedAuthorSharePercent < 0 ||
		*body.ProposedAuthorSharePercent > maxAuthorShare(body.Kind)) {
		writeErrorFields(w, http.StatusBadRequest, "invalid_offer_percent",
			map[string]any{"max_author_share_percent": maxAuthorShare(body.Kind)})
		return
	}
	if rejectTitleTooLong(w, body.Title) {
		return
	}
	if rejectSynopsisTooLong(w, body.Synopsis) {
		return
	}
	cover, coverOK := validAdaptationCover(body.CoverURL)
	if utf8.RuneCountInString(body.Title) < 1 ||
		!languageRe.MatchString(body.Language) ||
		body.PricePerChapter < 0 || body.PricePerChapter > maxAdaptationPriceCoins ||
		utf8.RuneCountInString(body.Message) > 2000 || !coverOK {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	body.CoverURL = cover

	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	// Lock order novel -> license (see putAdaptationLicense).
	var n sourceNovel
	err = tx.QueryRow(r.Context(),
		`SELECT n.id::text, n.slug, n.title, n.author_id::text,
		        n.is_public,
		        (n.deleted_at IS NOT NULL OR n.takedown_at IS NOT NULL),
		        n.fanfic_of_novel_id IS NOT NULL,
		        `+adultNovelPredicate+`
		   FROM novels n WHERE n.slug = $1 FOR UPDATE OF n`,
		chi.URLParam(r, "slug")).
		Scan(&n.ID, &n.Slug, &n.Title, &n.AuthorID, &n.IsPublic,
			&n.Deleted, &n.IsFanfic, &n.IsAdult)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if n.Deleted || !n.IsPublic {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return
	}
	if n.AuthorID == u.ID {
		writeError(w, http.StatusBadRequest, "own_novel")
		return
	}
	if n.IsAdult && !u.ShowAdultContent {
		writeError(w, http.StatusForbidden, "adult_content_hidden")
		return
	}
	if n.IsFanfic {
		writeError(w, http.StatusForbidden, "adaptation_of_fanfic")
		return
	}
	lic, err := requireAdaptationLicenseTx(r.Context(), tx, n.ID, body.Kind)
	if errors.Is(err, errAdaptationLicenseClosed) {
		writeError(w, http.StatusForbidden, "adaptation_license_closed")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	proposed := lic.AuthorSharePercent
	status := "accepted"
	shareSnapshot := lic.AuthorSharePercent
	var agreed *int
	if body.Mode == "counter" {
		// A counter-offer is by definition SMALLER than listed
		// (0 allowed = lisensi publik); offering the listed split
		// or more is just accept mode.
		if *body.ProposedAuthorSharePercent >= lic.AuthorSharePercent {
			writeErrorFields(w, http.StatusBadRequest, "invalid_offer_percent",
				map[string]any{"listed_author_share_percent": lic.AuthorSharePercent})
			return
		}
		proposed = *body.ProposedAuthorSharePercent
		shareSnapshot = proposed
		status = "pending"
	} else {
		agreed = &lic.AuthorSharePercent
	}

	var adaptationID string
	if err := tx.QueryRow(r.Context(),
		`INSERT INTO adaptations
		   (source_novel_id, creator_id, kind, title, synopsis,
		    cover_url, language, status, author_share_percent,
		    platform_percent, price_per_chapter)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, 'draft', $8, $9, $10)
		 RETURNING id::text`,
		n.ID, u.ID, body.Kind, body.Title, body.Synopsis, body.CoverURL,
		body.Language, shareSnapshot, adaptationPlatformPercent,
		body.PricePerChapter).Scan(&adaptationID); err != nil {
		s.serverError(w, err)
		return
	}
	var offerID string
	if err := tx.QueryRow(r.Context(),
		`INSERT INTO adaptation_offers
		   (source_novel_id, adaptation_id, creator_id, kind,
		    proposed_author_share_percent, agreed_author_share_percent,
		    status, message)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
		 RETURNING id::text`,
		n.ID, adaptationID, u.ID, body.Kind, proposed, agreed,
		status, body.Message).Scan(&offerID); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	kind := "adaptation_offer_new"
	if status == "accepted" {
		kind = "adaptation_offer_accepted"
	}
	s.notify(r.Context(), n.AuthorID, u.ID, kind, "system", "",
		map[string]any{
			"actor_name": u.DisplayName, "novel_title": n.Title,
			"novel_id": n.ID, "adaptation_id": adaptationID,
			"adaptation_title": body.Title, "adaptation_kind": body.Kind,
			"offer_id": offerID,
		})
	a, err := s.adaptationByID(r.Context(), adaptationID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"adaptation": a, "offer_id": offerID, "offer_status": status,
	})
}

type adaptationOffer struct {
	ID                         string    `json:"id"`
	SourceNovelID              string    `json:"source_novel_id"`
	SourceNovelSlug            string    `json:"source_novel_slug"`
	SourceNovelTitle           string    `json:"source_novel_title"`
	SourceAuthorID             string    `json:"source_author_id"`
	SourceAuthorName           string    `json:"source_author_name"`
	AdaptationID               *string   `json:"adaptation_id"`
	AdaptationTitle            string    `json:"adaptation_title"`
	CreatorID                  string    `json:"creator_id"`
	CreatorName                string    `json:"creator_name"`
	Kind                       string    `json:"kind"`
	ProposedAuthorSharePercent int       `json:"proposed_author_share_percent"`
	CounterAuthorSharePercent  *int      `json:"counter_author_share_percent"`
	AgreedAuthorSharePercent   *int      `json:"agreed_author_share_percent"`
	ListedAuthorSharePercent   int       `json:"listed_author_share_percent"`
	MaxAuthorSharePercent      int       `json:"max_author_share_percent"`
	Message                    string    `json:"message"`
	Status                     string    `json:"status"`
	Direction                  string    `json:"direction"` // incoming | outgoing
	CreatedAt                  time.Time `json:"created_at"`
	UpdatedAt                  time.Time `json:"updated_at"`
}

const adaptationOfferCols = `
SELECT o.id::text, o.source_novel_id::text, n.slug, n.title,
       n.author_id::text, au.display_name,
       o.adaptation_id::text, COALESCE(a.title, ''),
       o.creator_id::text, cu.display_name, o.kind,
       o.proposed_author_share_percent, o.counter_author_share_percent,
       o.agreed_author_share_percent,
       COALESCE(al.author_share_percent, 0),
       o.message, o.status, o.created_at, o.updated_at
  FROM adaptation_offers o
  JOIN novels n ON n.id = o.source_novel_id
  JOIN users au ON au.id = n.author_id
  JOIN users cu ON cu.id = o.creator_id
  LEFT JOIN adaptations a ON a.id = o.adaptation_id
  LEFT JOIN adaptation_licenses al
    ON al.novel_id = o.source_novel_id AND al.kind = o.kind`

func scanAdaptationOffer(row pgx.Row, viewerID string) (adaptationOffer, error) {
	var o adaptationOffer
	err := row.Scan(&o.ID, &o.SourceNovelID, &o.SourceNovelSlug,
		&o.SourceNovelTitle, &o.SourceAuthorID, &o.SourceAuthorName,
		&o.AdaptationID, &o.AdaptationTitle,
		&o.CreatorID, &o.CreatorName, &o.Kind,
		&o.ProposedAuthorSharePercent, &o.CounterAuthorSharePercent,
		&o.AgreedAuthorSharePercent, &o.ListedAuthorSharePercent,
		&o.Message, &o.Status, &o.CreatedAt, &o.UpdatedAt)
	if err != nil {
		return o, err
	}
	o.MaxAuthorSharePercent = maxAuthorShare(o.Kind)
	o.Direction = "outgoing"
	if o.SourceAuthorID == viewerID {
		o.Direction = "incoming"
	}
	return o, nil
}

// myAdaptationOffers: GET /me/adaptation-offers — negotiation inbox
// for both sides (source author incoming, creator outgoing).
func (s *server) myAdaptationOffers(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	rows, err := s.pool.Query(r.Context(),
		adaptationOfferCols+`
		 WHERE o.creator_id = $1 OR n.author_id = $1
		 ORDER BY (o.status IN ('pending', 'countered')) DESC,
		          o.updated_at DESC
		 LIMIT 100`, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	offers := []adaptationOffer{}
	for rows.Next() {
		o, err := scanAdaptationOffer(rows, u.ID)
		if err != nil {
			s.serverError(w, err)
			return
		}
		offers = append(offers, o)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"offers": offers})
}

type respondAdaptationOfferBody struct {
	Action  string `json:"action"` // accept | reject | counter
	Percent *int   `json:"percent"`
	Message string `json:"message"`
}

// respondAdaptationOffer: POST /adaptation-offers/{id}/respond.
// Accepting snapshots the agreed percent onto the adaptation and
// unlocks publishing; any non-accepted state keeps it draft (and
// un-recommends it, defensively).
func (s *server) respondAdaptationOffer(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	offerID := chi.URLParam(r, "id")
	if !uuidRe.MatchString(offerID) {
		writeError(w, http.StatusNotFound, "offer_not_found")
		return
	}
	var body respondAdaptationOfferBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	body.Action = strings.ToLower(strings.TrimSpace(body.Action))
	body.Message = strings.TrimSpace(body.Message)
	if body.Action != "accept" && body.Action != "reject" && body.Action != "counter" {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if body.Action == "counter" && body.Percent == nil {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if utf8.RuneCountInString(body.Message) > 2000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}

	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	var sourceAuthorID, creatorID, kind, status string
	var adaptationID *string
	var proposed int
	var counter *int
	err = tx.QueryRow(r.Context(),
		`SELECT n.author_id::text, o.creator_id::text, o.kind, o.status,
		        o.adaptation_id::text,
		        o.proposed_author_share_percent,
		        o.counter_author_share_percent
		   FROM adaptation_offers o
		   JOIN novels n ON n.id = o.source_novel_id
		  WHERE o.id = $1
		  FOR UPDATE OF o`, offerID).
		Scan(&sourceAuthorID, &creatorID, &kind, &status,
			&adaptationID, &proposed, &counter)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "offer_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	isSourceAuthor := sourceAuthorID == u.ID
	isCreator := creatorID == u.ID
	if !isSourceAuthor && !isCreator {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if body.Percent != nil &&
		(*body.Percent < 0 || *body.Percent > maxAuthorShare(kind)) {
		writeErrorFields(w, http.StatusBadRequest, "invalid_offer_percent",
			map[string]any{"max_author_share_percent": maxAuthorShare(kind)})
		return
	}
	newStatus, newProposed, newCounter, agreed, ok :=
		adaptationOfferTransition(status, isSourceAuthor, isCreator,
			body.Action, proposed, counter, body.Percent)
	if !ok {
		writeError(w, http.StatusConflict, "invalid_transition")
		return
	}
	if _, err := tx.Exec(r.Context(),
		`UPDATE adaptation_offers
		    SET status = $2,
		        proposed_author_share_percent = $3,
		        counter_author_share_percent = $4,
		        agreed_author_share_percent = $5,
		        message = CASE WHEN $6 <> '' THEN $6 ELSE message END,
		        updated_at = now()
		  WHERE id = $1`,
		offerID, newStatus, newProposed, newCounter, agreed,
		body.Message); err != nil {
		s.serverError(w, err)
		return
	}
	if adaptationID != nil {
		if newStatus == "accepted" && agreed != nil {
			if _, err := tx.Exec(r.Context(),
				`UPDATE adaptations
				    SET author_share_percent = $2, updated_at = now()
				  WHERE id = $1`, *adaptationID, *agreed); err != nil {
				s.serverError(w, err)
				return
			}
		} else if newStatus != "accepted" {
			if _, err := tx.Exec(r.Context(),
				`UPDATE adaptations
				    SET status = 'draft', is_recommended = false,
				        updated_at = now()
				  WHERE id = $1`, *adaptationID); err != nil {
				s.serverError(w, err)
				return
			}
		}
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	notifyKind := "adaptation_offer_countered"
	switch newStatus {
	case "accepted":
		notifyKind = "adaptation_offer_accepted"
	case "rejected":
		notifyKind = "adaptation_offer_rejected"
	}
	payload := map[string]any{
		"actor_name": u.DisplayName, "offer_id": offerID,
		"adaptation_kind": kind,
	}
	if adaptationID != nil {
		payload["adaptation_id"] = *adaptationID
	}
	s.notify(r.Context(), sourceAuthorID, u.ID, notifyKind, "system", "", payload)
	s.notify(r.Context(), creatorID, u.ID, notifyKind, "system", "", payload)
	offer, err := scanAdaptationOffer(s.pool.QueryRow(r.Context(),
		adaptationOfferCols+" WHERE o.id = $1", offerID), u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"offer": offer})
}

// --- Adaptation reads / edits ------------------------------------------------

// adaptationVisibleTo: published adaptations of a publicly visible
// source are public; drafts (and adaptations of a hidden source)
// only for creator + source author. Everyone else gets 404, never
// an existence oracle.
func (s *server) adaptationVisibleTo(ctx context.Context, a adaptation,
	viewerID string, showAdult bool) (bool, error) {
	if viewerID != "" && (viewerID == a.CreatorID || viewerID == a.SourceAuthorID) {
		return true, nil
	}
	if a.Status != "published" {
		return false, nil
	}
	n, err := loadSourceNovel(ctx, s.pool, a.SourceNovelSlug)
	if err != nil {
		return false, err
	}
	return publicSourceVisible(n, viewerID, showAdult), nil
}

// getAdaptation: GET /adaptations/{id} (optionalAuth).
func (s *server) getAdaptation(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "adaptation_not_found")
		return
	}
	a, err := s.adaptationByID(r.Context(), id)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "adaptation_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	viewerID := ""
	if u, ok := userFromContext(r.Context()); ok {
		viewerID = u.ID
	}
	visible, err := s.adaptationVisibleTo(r.Context(), a, viewerID, viewerShowsAdult(r))
	if err != nil {
		s.serverError(w, err)
		return
	}
	if !visible {
		writeError(w, http.StatusNotFound, "adaptation_not_found")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"adaptation": a})
}

// myAdaptations: GET /me/adaptations[?kind=] — own adaptations, all
// statuses, newest first.
func (s *server) myAdaptations(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	kind := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("kind")))
	if kind != "" && !validAdaptationKind(kind) {
		writeError(w, http.StatusBadRequest, "invalid_kind")
		return
	}
	rows, err := s.pool.Query(r.Context(),
		adaptationCols+`
		 WHERE a.creator_id = $1 AND ($2 = '' OR a.kind = $2)
		 ORDER BY a.updated_at DESC
		 LIMIT 200`, u.ID, kind)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	items := []adaptation{}
	for rows.Next() {
		a, err := scanAdaptation(rows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		items = append(items, a)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"adaptations": items})
}

// listNovelAdaptations: GET /novels/{slug}/adaptations[?kind=] —
// published adaptations of a publicly visible novel, recommended
// first. Fanfic adaptations list too, never as recommended.
func (s *server) listNovelAdaptations(w http.ResponseWriter, r *http.Request) {
	kind := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("kind")))
	if kind != "" && !validAdaptationKind(kind) {
		writeError(w, http.StatusBadRequest, "invalid_kind")
		return
	}
	n, err := loadSourceNovel(r.Context(), s.pool, chi.URLParam(r, "slug"))
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	viewerID := ""
	if u, ok := userFromContext(r.Context()); ok {
		viewerID = u.ID
	}
	if !publicSourceVisible(n, viewerID, viewerShowsAdult(r)) {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return
	}
	rows, err := s.pool.Query(r.Context(),
		adaptationCols+`
		 WHERE a.source_novel_id = $1 AND a.status = 'published'
		   AND ($2 = '' OR a.kind = $2)
		 ORDER BY (a.is_recommended AND a.kind <> 'fanfic') DESC,
		          a.created_at DESC
		 LIMIT 200`, n.ID, kind)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	items := []adaptation{}
	for rows.Next() {
		a, err := scanAdaptation(rows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		items = append(items, a)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"adaptations": items})
}

type patchAdaptationBody struct {
	Title           *string         `json:"title"`
	Synopsis        *string         `json:"synopsis"`
	CoverURL        json.RawMessage `json:"cover_url"` // null clears
	Language        *string         `json:"language"`
	PricePerChapter *int            `json:"price_per_chapter"`
	Status          *string         `json:"status"` // draft | published
}

// patchAdaptation: PATCH /adaptations/{id} (creator only).
// Publishing is gated on the offer being accepted when one exists;
// unpublishing clears any recommendation.
func (s *server) patchAdaptation(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "adaptation_not_found")
		return
	}
	var body patchAdaptationBody
	if !decodeStrict(w, r, &body, 16384, false) {
		return
	}
	if body.Title != nil {
		t := strings.TrimSpace(*body.Title)
		body.Title = &t
		if rejectTitleTooLong(w, t) {
			return
		}
		if utf8.RuneCountInString(t) < 1 {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
	}
	if body.Synopsis != nil {
		syn := strings.TrimSpace(*body.Synopsis)
		body.Synopsis = &syn
		if rejectSynopsisTooLong(w, syn) {
			return
		}
	}
	var cover *string
	coverSet := len(body.CoverURL) > 0
	if coverSet && string(body.CoverURL) != "null" {
		var raw string
		if err := json.Unmarshal(body.CoverURL, &raw); err != nil {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
		c, ok := validAdaptationCover(&raw)
		if !ok {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
		cover = c
	}
	if body.Language != nil {
		lang := strings.ToLower(strings.TrimSpace(*body.Language))
		if !languageRe.MatchString(lang) {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
		body.Language = &lang
	}
	if body.PricePerChapter != nil &&
		(*body.PricePerChapter < 0 || *body.PricePerChapter > maxAdaptationPriceCoins) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if body.Status != nil && *body.Status != "draft" && *body.Status != "published" {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}

	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	var creatorID, status string
	err = tx.QueryRow(r.Context(),
		`SELECT creator_id::text, status FROM adaptations
		  WHERE id = $1 FOR UPDATE`, id).Scan(&creatorID, &status)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "adaptation_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if creatorID != u.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	newStatus := status
	if body.Status != nil {
		newStatus = *body.Status
	}
	if newStatus == "published" && status != "published" {
		var offerStatus *string
		if err := tx.QueryRow(r.Context(),
			`SELECT (SELECT o.status FROM adaptation_offers o
			          WHERE o.adaptation_id = $1)`, id).
			Scan(&offerStatus); err != nil {
			s.serverError(w, err)
			return
		}
		if adaptationPublishBlocked(offerStatus != nil,
			func() string {
				if offerStatus == nil {
					return ""
				}
				return *offerStatus
			}()) {
			writeError(w, http.StatusForbidden, "adaptation_license_pending")
			return
		}
	}
	if _, err := tx.Exec(r.Context(),
		`UPDATE adaptations SET
		   title = COALESCE($2, title),
		   synopsis = COALESCE($3, synopsis),
		   cover_url = CASE WHEN $4 THEN $5 ELSE cover_url END,
		   language = COALESCE($6, language),
		   price_per_chapter = COALESCE($7, price_per_chapter),
		   status = $8,
		   is_recommended = CASE WHEN $8 = 'draft'
		                         THEN false ELSE is_recommended END,
		   updated_at = now()
		 WHERE id = $1`,
		id, body.Title, body.Synopsis, coverSet, cover,
		body.Language, body.PricePerChapter, newStatus); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	a, err := s.adaptationByID(r.Context(), id)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"adaptation": a})
}

// recommendAdaptation: POST
// /author/novels/{slug}/adaptations/{id}/recommend (source owner).
// One recommended per (source, kind) — recommending another moves
// the badge; recommending the same one toggles it off. Fanfic is
// never recommendable; only published adaptations can carry it.
func (s *server) recommendAdaptation(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	n, ok := s.ownSourceNovel(w, r, u)
	if !ok {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "adaptation_not_found")
		return
	}
	var empty struct{}
	if !decodeStrict(w, r, &empty, 1024, true) {
		return
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	// Serialize recommend toggles per source novel.
	if _, err := tx.Exec(r.Context(),
		`SELECT 1 FROM novels WHERE id = $1 FOR UPDATE`, n.ID); err != nil {
		s.serverError(w, err)
		return
	}
	var kind, status string
	var recommended bool
	err = tx.QueryRow(r.Context(),
		`SELECT kind, status, is_recommended FROM adaptations
		  WHERE id = $1 AND source_novel_id = $2 FOR UPDATE`,
		id, n.ID).Scan(&kind, &status, &recommended)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "adaptation_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if kind == "fanfic" {
		writeError(w, http.StatusBadRequest, "fanfic_not_recommendable")
		return
	}
	if status != "published" && !recommended {
		writeError(w, http.StatusConflict, "adaptation_not_published")
		return
	}
	if recommended {
		if _, err := tx.Exec(r.Context(),
			`UPDATE adaptations SET is_recommended = false,
			        updated_at = now() WHERE id = $1`, id); err != nil {
			s.serverError(w, err)
			return
		}
	} else {
		if _, err := tx.Exec(r.Context(),
			`UPDATE adaptations SET is_recommended = false,
			        updated_at = now()
			  WHERE source_novel_id = $1 AND kind = $2
			    AND is_recommended`, n.ID, kind); err != nil {
			s.serverError(w, err)
			return
		}
		if _, err := tx.Exec(r.Context(),
			`UPDATE adaptations SET is_recommended = true,
			        updated_at = now() WHERE id = $1`, id); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	a, err := s.adaptationByID(r.Context(), id)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"adaptation": a, "is_recommended": a.IsRecommended,
	})
}

// --- Adaptation chapters -----------------------------------------------------

type adaptationChapter struct {
	ID                  string           `json:"id"`
	AdaptationID        string           `json:"adaptation_id"`
	Number              int              `json:"number"`
	SourceChapterNumber *int             `json:"source_chapter_number"`
	Title               string           `json:"title"`
	Body                *string          `json:"body,omitempty"`
	Pages               *json.RawMessage `json:"pages,omitempty"`
	AudioURL            *string          `json:"audio_url,omitempty"`
	PriceCoins          int              `json:"price_coins"`
	IsPublished         bool             `json:"is_published"`
	Entitled            bool             `json:"entitled"`
	CreatedAt           time.Time        `json:"created_at"`
	UpdatedAt           time.Time        `json:"updated_at"`
}

// validAdaptationAudioURL: https/http external or our own upload
// path (jalur audio may attach uploaded files by path). data:,
// javascript: and traversal never pass.
func validAdaptationAudioURL(raw string) bool {
	if len(raw) > 2048 || strings.Contains(raw, "..") ||
		strings.ContainsAny(raw, " \t\r\n") {
		return false
	}
	if strings.HasPrefix(raw, "/uploads/") {
		return len(raw) > len("/uploads/")
	}
	return validExternalCoverURL(raw)
}

// validAdaptationPages: absent/empty array is fine (draft, or a
// kind without pages); a non-empty list must pass the shared comic
// page validation (adaptations_catalog.go).
func validAdaptationPages(raw json.RawMessage) (json.RawMessage, bool) {
	if len(raw) == 0 || string(raw) == "null" {
		return json.RawMessage("[]"), true
	}
	var pages []string
	if err := json.Unmarshal(raw, &pages); err != nil {
		return nil, false
	}
	if len(pages) == 0 {
		return json.RawMessage("[]"), true
	}
	if !validComicPagesJSON(raw) {
		return nil, false
	}
	return raw, true
}

type adaptationChapterBody struct {
	Number              *int            `json:"number"`
	SourceChapterNumber json.RawMessage `json:"source_chapter_number"`
	Title               *string         `json:"title"`
	Body                *string         `json:"body"`
	Pages               json.RawMessage `json:"pages"`
	AudioURL            json.RawMessage `json:"audio_url"` // null clears
	PriceCoins          *int            `json:"price_coins"`
	IsPublished         *bool           `json:"is_published"`
}

// parseNullableInt decodes a present-or-null JSON int field.
// present=false when the field was omitted entirely.
func parseNullableInt(raw json.RawMessage) (val *int, present, ok bool) {
	if len(raw) == 0 {
		return nil, false, true
	}
	if string(raw) == "null" {
		return nil, true, true
	}
	var n int
	if err := json.Unmarshal(raw, &n); err != nil {
		return nil, true, false
	}
	return &n, true, true
}

func parseNullableString(raw json.RawMessage) (val *string, present, ok bool) {
	if len(raw) == 0 {
		return nil, false, true
	}
	if string(raw) == "null" {
		return nil, true, true
	}
	var str string
	if err := json.Unmarshal(raw, &str); err != nil {
		return nil, true, false
	}
	return &str, true, true
}

// validateAdaptationChapterBody checks the fields a create/patch
// carries; create=true additionally requires nothing extra (number
// auto-assigns when omitted, price defaults to price_per_chapter).
func validateAdaptationChapterBody(w http.ResponseWriter, body *adaptationChapterBody) bool {
	if body.Number != nil && *body.Number < 1 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return false
	}
	if src, _, ok := parseNullableInt(body.SourceChapterNumber); !ok ||
		(src != nil && *src < 1) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return false
	}
	if body.Title != nil && utf8.RuneCountInString(strings.TrimSpace(*body.Title)) > 200 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return false
	}
	if body.Body != nil && utf8.RuneCountInString(*body.Body) > 200000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return false
	}
	if _, ok := validAdaptationPages(body.Pages); !ok {
		writeError(w, http.StatusBadRequest, "invalid_pages")
		return false
	}
	if audio, _, ok := parseNullableString(body.AudioURL); !ok ||
		(audio != nil && strings.TrimSpace(*audio) != "" &&
			!validAdaptationAudioURL(strings.TrimSpace(*audio))) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return false
	}
	if body.PriceCoins != nil &&
		(*body.PriceCoins < 0 || *body.PriceCoins > maxAdaptationPriceCoins) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return false
	}
	return true
}

// adaptationForCreator locks the adaptation row inside tx and checks
// creator ownership, answering 404/403 itself.
func (s *server) adaptationForCreator(w http.ResponseWriter, r *http.Request,
	tx pgx.Tx, id, userID string) (pricePerChapter int, offerStatus *string, ok bool) {
	var creatorID string
	err := tx.QueryRow(r.Context(),
		`SELECT creator_id::text, price_per_chapter,
		        (SELECT o.status FROM adaptation_offers o
		          WHERE o.adaptation_id = adaptations.id)
		   FROM adaptations WHERE id = $1 FOR UPDATE`, id).
		Scan(&creatorID, &pricePerChapter, &offerStatus)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "adaptation_not_found")
		return 0, nil, false
	}
	if err != nil {
		s.serverError(w, err)
		return 0, nil, false
	}
	if creatorID != userID {
		writeError(w, http.StatusForbidden, "forbidden")
		return 0, nil, false
	}
	return pricePerChapter, offerStatus, true
}

// chapterPublishGate: a chapter may go live only once the offer is
// accepted (same rule as fanfic chapters).
func chapterPublishGate(w http.ResponseWriter, offerStatus *string, publishing bool) bool {
	if publishing && adaptationPublishBlocked(offerStatus != nil,
		func() string {
			if offerStatus == nil {
				return ""
			}
			return *offerStatus
		}()) {
		writeError(w, http.StatusForbidden, "adaptation_license_pending")
		return false
	}
	return true
}

const adaptationChapterCols = `
SELECT id::text, adaptation_id::text, number, source_chapter_number,
       title, body, pages, audio_url, price_coins, is_published,
       created_at, updated_at
  FROM adaptation_chapters`

// scanAdaptationChapter reads one chapter; content fields are only
// attached when entitled (locked chapters leak no body/pages/audio).
func scanAdaptationChapter(row pgx.Row, entitled bool) (adaptationChapter, error) {
	var c adaptationChapter
	var body string
	var pages json.RawMessage
	var audio *string
	err := row.Scan(&c.ID, &c.AdaptationID, &c.Number,
		&c.SourceChapterNumber, &c.Title, &body, &pages, &audio,
		&c.PriceCoins, &c.IsPublished, &c.CreatedAt, &c.UpdatedAt)
	if err != nil {
		return c, err
	}
	c.Entitled = entitled
	if entitled {
		c.Body = &body
		if len(pages) == 0 {
			pages = json.RawMessage("[]")
		}
		c.Pages = &pages
		c.AudioURL = audio
	}
	return c, nil
}

// createAdaptationChapter: POST /adaptations/{id}/chapters (creator).
// Omitted number auto-assigns max+1; omitted/0 price_coins means
// "inherit the adaptation's price_per_chapter" (effective price =
// chapter price when > 0, else price_per_chapter — same rule the
// audio bundle path uses).
func (s *server) createAdaptationChapter(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "adaptation_not_found")
		return
	}
	var body adaptationChapterBody
	if !decodeStrict(w, r, &body, 512*1024, false) {
		return
	}
	if !validateAdaptationChapterBody(w, &body) {
		return
	}
	pages, _ := validAdaptationPages(body.Pages)
	srcNumber, _, _ := parseNullableInt(body.SourceChapterNumber)
	audio, _, _ := parseNullableString(body.AudioURL)
	if audio != nil {
		trimmed := strings.TrimSpace(*audio)
		if trimmed == "" {
			audio = nil
		} else {
			audio = &trimmed
		}
	}
	title := ""
	if body.Title != nil {
		title = strings.TrimSpace(*body.Title)
	}
	text := ""
	if body.Body != nil {
		text = *body.Body
	}
	published := body.IsPublished != nil && *body.IsPublished

	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	_, offerStatus, ok := s.adaptationForCreator(w, r, tx, id, u.ID)
	if !ok {
		return
	}
	if !chapterPublishGate(w, offerStatus, published) {
		return
	}
	number := 0
	if body.Number != nil {
		number = *body.Number
	} else {
		if err := tx.QueryRow(r.Context(),
			`SELECT COALESCE(MAX(number), 0) + 1 FROM adaptation_chapters
			  WHERE adaptation_id = $1`, id).Scan(&number); err != nil {
			s.serverError(w, err)
			return
		}
	}
	price := 0
	if body.PriceCoins != nil {
		price = *body.PriceCoins
	}
	var chapterID string
	err = tx.QueryRow(r.Context(),
		`INSERT INTO adaptation_chapters
		   (adaptation_id, number, source_chapter_number, title, body,
		    pages, audio_url, price_coins, is_published)
		 VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9)
		 RETURNING id::text`,
		id, number, srcNumber, title, text, string(pages), audio,
		price, published).Scan(&chapterID)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			writeError(w, http.StatusConflict, "chapter_number_taken")
			return
		}
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	chapter, err := scanAdaptationChapter(s.pool.QueryRow(r.Context(),
		adaptationChapterCols+" WHERE id = $1", chapterID), true)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"chapter": chapter})
}

// patchAdaptationChapter: PATCH /adaptations/{id}/chapters/{number}
// (creator). Omitted fields keep their values; null clears
// source_chapter_number/audio_url.
func (s *server) patchAdaptationChapter(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	id := chi.URLParam(r, "id")
	number, convErr := strconv.Atoi(chi.URLParam(r, "number"))
	if !uuidRe.MatchString(id) || convErr != nil || number < 1 {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return
	}
	var body adaptationChapterBody
	if !decodeStrict(w, r, &body, 512*1024, false) {
		return
	}
	if body.Number != nil && *body.Number != number {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if !validateAdaptationChapterBody(w, &body) {
		return
	}
	srcNumber, srcSet, _ := parseNullableInt(body.SourceChapterNumber)
	audio, audioSet, _ := parseNullableString(body.AudioURL)
	if audio != nil {
		trimmed := strings.TrimSpace(*audio)
		if trimmed == "" {
			audio = nil
		} else {
			audio = &trimmed
		}
	}
	var pagesArg any
	if len(body.Pages) > 0 {
		pages, _ := validAdaptationPages(body.Pages)
		pagesArg = string(pages)
	}
	var titleArg any
	if body.Title != nil {
		titleArg = strings.TrimSpace(*body.Title)
	}

	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	_, offerStatus, ok := s.adaptationForCreator(w, r, tx, id, u.ID)
	if !ok {
		return
	}
	publishing := body.IsPublished != nil && *body.IsPublished
	if !chapterPublishGate(w, offerStatus, publishing) {
		return
	}
	tag, err := tx.Exec(r.Context(),
		`UPDATE adaptation_chapters SET
		   source_chapter_number = CASE WHEN $3 THEN $4
		                                ELSE source_chapter_number END,
		   title = COALESCE($5, title),
		   body = COALESCE($6, body),
		   pages = COALESCE($7::jsonb, pages),
		   audio_url = CASE WHEN $8 THEN $9 ELSE audio_url END,
		   price_coins = COALESCE($10, price_coins),
		   is_published = COALESCE($11, is_published),
		   updated_at = now()
		 WHERE adaptation_id = $1 AND number = $2`,
		id, number, srcSet, srcNumber, titleArg, body.Body, pagesArg,
		audioSet, audio, body.PriceCoins, body.IsPublished)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	chapter, err := scanAdaptationChapter(s.pool.QueryRow(r.Context(),
		adaptationChapterCols+" WHERE adaptation_id = $1 AND number = $2",
		id, number), true)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"chapter": chapter})
}

// listAdaptationChapters: GET /adaptations/{id}/chapters
// (optionalAuth). Public sees published chapters of a published
// adaptation as metadata + entitled flag; body/pages/audio_url only
// for entitled viewers (unlock row, free chapter, creator, source
// author, or — audiobook — an active VO subscription to the
// creator, adaptations_audio.go) and reading still requires login,
// same as novels — a guest never receives content, free or not.
// Creator/source author also see draft chapters.
func (s *server) listAdaptationChapters(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "adaptation_not_found")
		return
	}
	a, err := s.adaptationByID(r.Context(), id)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "adaptation_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	viewerID := ""
	if u, ok := userFromContext(r.Context()); ok {
		viewerID = u.ID
	}
	visible, err := s.adaptationVisibleTo(r.Context(), a, viewerID, viewerShowsAdult(r))
	if err != nil {
		s.serverError(w, err)
		return
	}
	if !visible {
		writeError(w, http.StatusNotFound, "adaptation_not_found")
		return
	}
	privileged := viewerID != "" &&
		(viewerID == a.CreatorID || viewerID == a.SourceAuthorID)
	// Langganan VO aktif membuka semua bab audiobook kreator itu,
	// sama seperti audiobook-options (fail closed di helper).
	subscribed := viewerID != "" && !privileged && a.Kind == "audiobook" &&
		s.hasVOSubscription(r.Context(), viewerID, a.CreatorID)
	unlocked := map[string]bool{}
	if viewerID != "" && !privileged {
		rows, err := s.pool.Query(r.Context(),
			`SELECT au.adaptation_chapter_id::text
			   FROM adaptation_unlocks au
			   JOIN adaptation_chapters ac
			     ON ac.id = au.adaptation_chapter_id
			  WHERE au.user_id = $1 AND ac.adaptation_id = $2`,
			viewerID, id)
		if err != nil {
			s.serverError(w, err)
			return
		}
		for rows.Next() {
			var chapterID string
			if err := rows.Scan(&chapterID); err != nil {
				rows.Close()
				s.serverError(w, err)
				return
			}
			unlocked[chapterID] = true
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			s.serverError(w, err)
			return
		}
	}
	rows, err := s.pool.Query(r.Context(),
		adaptationChapterCols+`
		 WHERE adaptation_id = $1 AND ($2 OR is_published)
		 ORDER BY number ASC
		 LIMIT 1000`, id, privileged)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	chapters := []adaptationChapter{}
	for rows.Next() {
		// Entitlement needs price + id, both inside the row: scan
		// entitled=true into a scratch shape is wasteful; instead
		// scan metadata-first via a two-pass on the same values.
		var c adaptationChapter
		var text string
		var pages json.RawMessage
		var audio *string
		if err := rows.Scan(&c.ID, &c.AdaptationID, &c.Number,
			&c.SourceChapterNumber, &c.Title, &text, &pages, &audio,
			&c.PriceCoins, &c.IsPublished, &c.CreatedAt, &c.UpdatedAt); err != nil {
			s.serverError(w, err)
			return
		}
		if c.PriceCoins == 0 {
			c.PriceCoins = a.PricePerChapter
		}
		c.Entitled = privileged || subscribed ||
			(viewerID != "" && (c.PriceCoins == 0 || unlocked[c.ID]))
		if c.Entitled {
			c.Body = &text
			if len(pages) == 0 {
				pages = json.RawMessage("[]")
			}
			c.Pages = &pages
			c.AudioURL = audio
		}
		chapters = append(chapters, c)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"chapters": chapters})
}

// unlockAdaptationChapter: POST
// /adaptations/{id}/chapters/{number}/unlock. Debit + split +
// entitlement row in one tx, idempotent per buyer+chapter (same
// pattern as the novel chapter unlock, incl. expected_price guard
// and the fresh-unverified sybil gate). Creator/source author and
// free chapters charge nothing.
func (s *server) unlockAdaptationChapter(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	id := chi.URLParam(r, "id")
	number, convErr := strconv.Atoi(chi.URLParam(r, "number"))
	if !uuidRe.MatchString(id) || convErr != nil || number < 1 {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return
	}
	var body struct {
		ExpectedPrice *int `json:"expected_price"`
	}
	if !decodeStrict(w, r, &body, 1024, true) {
		return
	}
	if body.ExpectedPrice != nil && *body.ExpectedPrice < 0 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}

	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	var chapterID, creatorID, sourceAuthorID, kind string
	var price, authorPct int
	var chapterPublished, adaptationPublished, sourcePublic, sourceDeleted, sourceAdult bool
	var alreadyUnlocked, freshUnverified bool
	err = tx.QueryRow(r.Context(),
		`SELECT ac.id::text, a.creator_id::text, n.author_id::text, a.kind,
		        COALESCE(NULLIF(ac.price_coins, 0), a.price_per_chapter),
		        a.author_share_percent,
		        ac.is_published, a.status = 'published',
		        n.is_public,
		        (n.deleted_at IS NOT NULL OR n.takedown_at IS NOT NULL),
		        `+adultNovelPredicate+`,
		        EXISTS (SELECT 1 FROM adaptation_unlocks au
		                 WHERE au.user_id = $3
		                   AND au.adaptation_chapter_id = ac.id),
		        EXISTS (SELECT 1 FROM users bu
		                 WHERE bu.id = $3
		                   AND bu.email_verified_at IS NULL
		                   AND bu.created_at > now() - interval '24 hours')
		   FROM adaptation_chapters ac
		   JOIN adaptations a ON a.id = ac.adaptation_id
		   JOIN novels n ON n.id = a.source_novel_id
		  WHERE ac.adaptation_id = $1 AND ac.number = $2
		  FOR UPDATE OF ac, a`, id, number, u.ID).
		Scan(&chapterID, &creatorID, &sourceAuthorID, &kind, &price, &authorPct,
			&chapterPublished, &adaptationPublished, &sourcePublic,
			&sourceDeleted, &sourceAdult, &alreadyUnlocked, &freshUnverified)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	privileged := u.ID == creatorID || u.ID == sourceAuthorID
	if !privileged && (!chapterPublished || !adaptationPublished ||
		sourceDeleted || !sourcePublic) {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return
	}
	if sourceAdult && !u.ShowAdultContent && !privileged {
		writeError(w, http.StatusForbidden, "adult_content_hidden")
		return
	}
	authorAmt, platformAmt, creatorAmt := adaptationSplit(price, authorPct)
	respond := func(balance int64, charged, already bool, paid int) {
		writeJSON(w, http.StatusOK, map[string]any{
			"ok": true, "unlocked": true,
			"already_unlocked": already, "charged": charged,
			"coins_paid": paid, "cost": price, "balance": balance,
			"split": map[string]any{
				"author": authorAmt, "platform": platformAmt,
				"creator": creatorAmt,
			},
		})
	}
	balanceNow := func() (int64, error) {
		return coinBalance(r.Context(), tx, u.ID)
	}
	// Subscriber VO aktif sudah entitled (listAdaptationChapters):
	// unlock tidak boleh menagihnya lagi. Cek di tx yang sama,
	// fail closed = lanjut jalur berbayar biasa.
	subscribed := false
	if !privileged && !alreadyUnlocked && kind == "audiobook" {
		ok, serr := hasVOSubscriptionTx(r.Context(), tx, u.ID, creatorID)
		if serr != nil {
			s.serverError(w, serr)
			return
		}
		subscribed = ok
	}
	if privileged || alreadyUnlocked || subscribed {
		balance, err := balanceNow()
		if err != nil {
			s.serverError(w, err)
			return
		}
		respond(balance, false, true, 0)
		return
	}
	if price <= 0 {
		if _, err := tx.Exec(r.Context(),
			`INSERT INTO adaptation_unlocks
			   (user_id, adaptation_chapter_id, coins_paid)
			 VALUES ($1, $2, 0)
			 ON CONFLICT (user_id, adaptation_chapter_id) DO NOTHING`,
			u.ID, chapterID); err != nil {
			s.serverError(w, err)
			return
		}
		if err := tx.Commit(r.Context()); err != nil {
			s.serverError(w, err)
			return
		}
		balance, err := coinBalance(r.Context(), s.pool, u.ID)
		if err != nil {
			s.serverError(w, err)
			return
		}
		respond(balance, false, false, 0)
		return
	}
	if body.ExpectedPrice != nil && *body.ExpectedPrice != price {
		balance, _ := balanceNow()
		writeJSON(w, http.StatusConflict, map[string]any{
			"error": "price_changed", "cost": price, "balance": balance,
		})
		return
	}
	if freshUnverified {
		balance, _ := balanceNow()
		writeJSON(w, http.StatusForbidden, map[string]any{
			"error": "email_verification_required",
			"cost":  price, "balance": balance,
		})
		return
	}
	balance, charged, err := creditAdaptationSaleTx(r.Context(), tx,
		u.ID, creatorID, sourceAuthorID, price, authorPct, chapterID,
		"adaptation-unlock:"+u.ID+":"+chapterID)
	if errors.Is(err, coins.ErrInsufficientBalance) {
		current, _ := balanceNow()
		writeJSON(w, http.StatusPaymentRequired, map[string]any{
			"error": "insufficient_balance", "cost": price,
			"balance": current, "shortfall": int64(price) - current,
		})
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
	if _, err := tx.Exec(r.Context(),
		`INSERT INTO adaptation_unlocks
		   (user_id, adaptation_chapter_id, coins_paid)
		 VALUES ($1, $2, $3)
		 ON CONFLICT (user_id, adaptation_chapter_id) DO NOTHING`,
		u.ID, chapterID, price); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	paid := 0
	if charged {
		paid = price
	}
	respond(balance, charged, !charged, paid)
}
