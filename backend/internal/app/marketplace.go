package app

// Fase 2 marketplace: translator + editor jobs, bids, contracts, escrow,
// retainers, ratings, earnings.
//
// Money rules (same bar as Fase 1):
//   - Clients propose TERMS (price per 1,000 words, percents, retainer)
//     in job/bid creation; every actual coin movement is computed
//     server-side from the accepted contract snapshot.
//   - Escrow hold/release/refund, retainer and split credits are ledger
//     rows (internal/coins) written in the SAME database transaction as
//     the contract state change — never one without the other.
//   - Platform fee: 30% (Maulana, 2026-12-14; was 10%) on escrow
//     releases and retainers, credited to the platform system user.
//     The fee is SNAPSHOTTED per contract at accept time
//     (contracts.terms.platform_fee_percent; cover contracts have a
//     column, 000022) so existing contracts keep the fee they were
//     agreed under. Unlock splits live in internal/coins.
//   - Only contract parties (or admin) can see contract details/earnings.
//   - Translation is an ADAPTATION (Rizieq 2026-12-24): the author
//     takes at most 50% of gross, the platform 30%, the translator
//     (adaptation creator) keeps the remainder, agreed before the
//     contract. revenue_share_percent here is the WORKER's percent
//     of gross (see internal/coins split: the author is the
//     remainder after platform + worker shares), so author <= 50%
//     means translator >= 100 - platformFee - 50 (= 20% at the 30%
//     fee), and author >= 0 means translator <= 100 - platformFee
//     (= 70%). The cap gates NEW translation revenue-share jobs,
//     bids and acceptances only; running contracts keep their
//     snapshot. A translated edition surfaces on the home of its
//     own language only, not the source language's home/detail/read
//     surfaces (reader-surface rule, enforced there). EDITOR is not
//     an adaptation: it stays a work contract for as long as the
//     novel is published, with its existing 1..80 percent rule
//     untouched.

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"novelovia/backend/internal/coins"
)

// --- Shared shapes --------------------------------------------------------

type partyRef struct {
	ID          string `json:"id"`
	DisplayName string `json:"display_name"`
}

type ratingSummary struct {
	Average float64 `json:"average"`
	Count   int64   `json:"count"`
}

type novelRef struct {
	ID       string `json:"id"`
	Slug     string `json:"slug"`
	Title    string `json:"title"`
	Language string `json:"language"`
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

// defaultPlatformFeePercent is the fallback CURRENT platform fee
// for NEW contracts (Maulana, 2026-12-14: 30%, superseding the old
// 10% assumption). The live rate is console-managed in
// platform_settings (000045, currentPlatformFeePercent); this is
// only the fallback when that row cannot be read. Releases/
// retainers on existing contracts use the snapshot taken at accept
// time (contracts.platform_fee_percent, 000021), never the current
// rate, so a fee change never rewrites a running deal.
const defaultPlatformFeePercent = 30

// legacyPlatformFeePercent is the fee contracts created before the
// snapshot existed were agreed under.
const legacyPlatformFeePercent = 10

// splitFee divides amount into worker share and platform fee at the
// given percent; the two always sum to amount.
func splitFee(amount int64, feePercent int) (workerAmt, feeAmt int64) {
	workerAmt = amount * int64(100-feePercent) / 100
	return workerAmt, amount - workerAmt
}

// --- Capabilities & profile ----------------------------------------------

type capabilityBody struct {
	Capability string `json:"capability"`
	Bio        string `json:"bio"`
}

func (s *server) setCapability(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body capabilityBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	body.Capability = strings.ToLower(strings.TrimSpace(body.Capability))
	body.Bio = strings.TrimSpace(body.Bio)
	// 9-role model: reader/author/admin/super_admin are users.role;
	// translator/editor/voice_over/illustrator are additive
	// capabilities anyone may take. partner (publisher/animator/
	// short-drama) is staff-verified and NEVER self-assignable:
	// it can only be granted by staff, so this endpoint refuses it
	// for everyone, staff included (granting is an admin action on
	// another user, not a self-service toggle).
	if body.Capability == "partner" {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if (body.Capability != "translator" && body.Capability != "editor" &&
		body.Capability != "voice_over" && body.Capability != "illustrator") ||
		utf8.RuneCountInString(body.Bio) > 1000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	_, err := s.pool.Exec(r.Context(),
		`INSERT INTO user_capabilities (user_id, capability, bio)
		 VALUES ($1, $2, $3)
		 ON CONFLICT (user_id, capability) DO UPDATE SET bio = EXCLUDED.bio`,
		u.ID, body.Capability, body.Bio)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"capability": map[string]any{"capability": body.Capability, "bio": body.Bio},
	})
}

func (s *server) hasCapability(ctx context.Context, userID, capability string) (bool, error) {
	var ok bool
	err := s.pool.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM user_capabilities
		                 WHERE user_id = $1 AND capability = $2)`,
		userID, capability).Scan(&ok)
	return ok, err
}

// --- Jobs -----------------------------------------------------------------

type job struct {
	ID                    string   `json:"id"`
	Writer                partyRef `json:"writer"`
	Novel                 novelRef `json:"novel"`
	Type                  string   `json:"type"`
	Scheme                string   `json:"scheme"`
	SourceLanguage        string   `json:"source_language"`
	TargetLanguage        *string  `json:"target_language"`
	PricePer1000Words     *int     `json:"price_per_1000_words"`
	RevenueSharePercent   *int     `json:"revenue_share_percent"`
	RetainerCoinsPerMonth int      `json:"retainer_coins_per_month"`
	ChaptersCount         int      `json:"chapters_count"`
	DeadlineDays          *int     `json:"deadline_days"`
	RevisionsIncluded     int      `json:"revisions_included"`
	Description           string   `json:"description"`
	Status                string   `json:"status"`
	// BidCount here is pending-only (unlike cover bid_count);
	// PendingBidCount mirrors it so badge code can read the same
	// pending field on every job kind.
	BidCount        int64     `json:"bid_count"`
	PendingBidCount int64     `json:"pending_bid_count"`
	CreatedAt       time.Time `json:"created_at"`
	UpdatedAt       time.Time `json:"updated_at"`
}

const jobSelect = `
SELECT j.id::text, j.writer_id::text, w.display_name,
       n.id::text, n.slug, n.title, n.language,
       j.type, j.scheme, j.source_language, j.target_language,
       j.price_per_1000_words, j.revenue_share_percent,
       j.retainer_coins_per_month, j.chapters_count, j.deadline_days,
       j.revisions_included, j.description,
       j.status,
       (SELECT COUNT(*) FROM job_bids b
         WHERE b.job_id = j.id AND b.status = 'pending'),
       (SELECT COUNT(*) FROM job_bids b
         WHERE b.job_id = j.id AND b.status = 'pending'),
       j.created_at, j.updated_at
  FROM marketplace_jobs j
  JOIN users w ON w.id = j.writer_id
  JOIN novels n ON n.id = j.novel_id`

func scanJob(row pgx.Row) (job, error) {
	var j job
	err := row.Scan(&j.ID, &j.Writer.ID, &j.Writer.DisplayName,
		&j.Novel.ID, &j.Novel.Slug, &j.Novel.Title, &j.Novel.Language,
		&j.Type, &j.Scheme, &j.SourceLanguage, &j.TargetLanguage,
		&j.PricePer1000Words, &j.RevenueSharePercent,
		&j.RetainerCoinsPerMonth, &j.ChaptersCount, &j.DeadlineDays,
		&j.RevisionsIncluded, &j.Description,
		&j.Status, &j.BidCount, &j.PendingBidCount, &j.CreatedAt, &j.UpdatedAt)
	return j, err
}

type createJobBody struct {
	NovelSlug             string  `json:"novel_slug"`
	Type                  string  `json:"type"`
	Scheme                string  `json:"scheme"`
	TargetLanguage        *string `json:"target_language"`
	PricePer1000Words     *int    `json:"price_per_1000_words"`
	RevenueSharePercent   *int    `json:"revenue_share_percent"`
	RetainerCoinsPerMonth *int    `json:"retainer_coins_per_month"`
	ChaptersCount         int     `json:"chapters_count"`
	DeadlineDays          *int    `json:"deadline_days"`
	RevisionsIncluded     *int    `json:"revisions_included"`
	Description           string  `json:"description"`
	// Rekrut langsung dari tab Talenta (?talent=): talenta ini
	// dinotifikasi undangan ke lowongan yang baru dipasang.
	InvitedTalentID string `json:"invited_talent_id"`
}

func validPrice(p *int) bool { return p != nil && *p >= 1 && *p <= 100000 }

// validPercent is the EDITOR work-contract percent rule (1..80).
// Editor is not an adaptation, so the adaptation caps below never
// apply to it.
func validPercent(p *int) bool {
	return p != nil && *p >= 1 && *p <= 80
}

// translationAuthorShareCapPercent is the adaptation cap for
// translation (Rizieq 2026-12-24): the author takes at most 50% of
// gross. revenue_share_percent is the TRANSLATOR's percent, and the
// author is the remainder after the platform fee, so the cap
// translates to a translator floor, not a ceiling:
// translator >= 100 - platformFee - 50 (20% at the 30% fee). The
// author share may be smaller, down to 0, which bounds the
// translator at 100 - platformFee (70% at the 30% fee).
const translationAuthorShareCapPercent = 50

// validTranslationSharePercent reports whether a NEW translation
// revenue-share percent (the translator's cut) keeps the author's
// remainder within 0..50% at the given platform fee.
func validTranslationSharePercent(p *int, platformFeePercent int) bool {
	if p == nil {
		return false
	}
	minTranslator := int(translationShareFloor(platformFeePercent))
	maxTranslator := 100 - platformFeePercent
	return *p >= minTranslator && *p <= maxTranslator
}

func (s *server) createJob(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body createJobBody
	if !decodeStrict(w, r, &body, 16384, false) {
		return
	}
	body.Type = strings.ToLower(strings.TrimSpace(body.Type))
	body.Scheme = strings.ToLower(strings.TrimSpace(body.Scheme))
	body.Description = strings.TrimSpace(body.Description)
	if body.ChaptersCount == 0 {
		body.ChaptersCount = 1
	}
	retainer := 0
	if body.RetainerCoinsPerMonth != nil {
		retainer = *body.RetainerCoinsPerMonth
	}
	invalid := func() { writeError(w, http.StatusBadRequest, "invalid_body") }
	if (body.Type != "translation" && body.Type != "editor") ||
		body.ChaptersCount < 1 || body.ChaptersCount > 10000 ||
		(body.DeadlineDays != nil &&
			(*body.DeadlineDays < 1 || *body.DeadlineDays > 365)) ||
		(body.RevisionsIncluded != nil &&
			(*body.RevisionsIncluded < 0 || *body.RevisionsIncluded > 20)) ||
		retainer < 0 || retainer > 100000 ||
		utf8.RuneCountInString(body.Description) > 5000 {
		invalid()
		return
	}
	switch body.Type {
	case "editor":
		// Editor: revenue share, optionally + monthly retainer. Always.
		if body.Scheme != "revenue_share" || !validPercent(body.RevenueSharePercent) ||
			body.TargetLanguage != nil || body.PricePer1000Words != nil {
			invalid()
			return
		}
	case "translation":
		if body.TargetLanguage == nil ||
			!languageRe.MatchString(strings.ToLower(*body.TargetLanguage)) ||
			retainer != 0 {
			invalid()
			return
		}
		lang := strings.ToLower(*body.TargetLanguage)
		body.TargetLanguage = &lang
		switch body.Scheme {
		case "direct":
			if !validPrice(body.PricePer1000Words) || body.RevenueSharePercent != nil {
				invalid()
				return
			}
		case "bidding":
			if body.PricePer1000Words != nil && !validPrice(body.PricePer1000Words) {
				invalid()
				return
			}
			if body.RevenueSharePercent != nil {
				invalid()
				return
			}
		case "revenue_share":
			// Adaptation cap: author remainder <= 50% (translator
			// percent floor at the current platform fee).
			if !validTranslationSharePercent(body.RevenueSharePercent,
				s.currentPlatformFeePercent(r.Context())) ||
				body.PricePer1000Words != nil {
				invalid()
				return
			}
		default:
			invalid()
			return
		}
	}
	// Novel must exist and belong to the writer (admins may post for any).
	var novelID, authorID, novelLanguage string
	err := s.pool.QueryRow(r.Context(),
		`SELECT id::text, author_id::text, language FROM novels WHERE slug = $1`,
		body.NovelSlug).Scan(&novelID, &authorID, &novelLanguage)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if authorID != u.ID && !isAdmin(u) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if body.Type == "translation" && *body.TargetLanguage == novelLanguage {
		invalid()
		return
	}
	var jobID string
	err = s.pool.QueryRow(r.Context(),
		`INSERT INTO marketplace_jobs
		   (writer_id, novel_id, type, scheme, source_language, target_language,
		    price_per_1000_words, revenue_share_percent, retainer_coins_per_month,
		    chapters_count, deadline_days, revisions_included, description)
		 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,COALESCE($12,2),$13)
		 RETURNING id::text`,
		authorID, novelID, body.Type, body.Scheme, novelLanguage, body.TargetLanguage,
		body.PricePer1000Words, body.RevenueSharePercent, retainer,
		body.ChaptersCount, body.DeadlineDays, body.RevisionsIncluded,
		body.Description).Scan(&jobID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	j, err := scanJob(s.pool.QueryRow(r.Context(), jobSelect+" WHERE j.id = $1", jobID))
	if err != nil {
		s.serverError(w, err)
		return
	}
	s.alertSavedSearches(r, j)
	if talentID := strings.TrimSpace(body.InvitedTalentID); talentID != "" && talentID != u.ID {
		// Undangan rekrut hanya ke akun yang masih ada (staff
		// yang berkarya ikut seperti member); id ngawur diam-diam
		// diabaikan, lowongannya tetap terpasang.
		var exists bool
		err = s.pool.QueryRow(r.Context(), `
			SELECT EXISTS (SELECT 1 FROM users
			 WHERE id::text = $1 AND deleted_at IS NULL
)`, talentID).Scan(&exists)
		if err == nil && exists {
			s.notify(r.Context(), talentID, u.ID, "talent_invited",
				"marketplace", "/marketplace/jobs/"+j.ID,
				map[string]any{"actor_name": u.DisplayName, "novel_title": j.Novel.Title})
		}
	}
	writeJSON(w, http.StatusCreated, map[string]any{"job": j})
}

func (s *server) listJobs(w http.ResponseWriter, r *http.Request) {
	// Katalog publik read-only: tamu hanya melihat lowongan terbuka,
	// apa pun status yang diminta di query.
	_, signedIn := userFromContext(r.Context())
	q := r.URL.Query()
	typ := strings.ToLower(q.Get("type"))
	scheme := strings.ToLower(q.Get("scheme"))
	src := strings.ToLower(q.Get("source_language"))
	dst := strings.ToLower(q.Get("target_language"))
	status := strings.ToLower(q.Get("status"))
	if status == "" || !signedIn {
		status = "open"
	}
	// Pagination jujur (audit Area B 2026-12-24): dulu LIMIT 100
	// diam-diam memotong daftar; klien Penawaran sekarang bisa
	// mengambil halaman berikutnya. Default tetap 100.
	limit, offset := 100, 0
	if raw := q.Get("limit"); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil || parsed < 1 || parsed > 100 {
			writeError(w, http.StatusBadRequest, "invalid_query")
			return
		}
		limit = parsed
	}
	if raw := q.Get("offset"); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil || parsed < 0 || parsed > 100000 {
			writeError(w, http.StatusBadRequest, "invalid_query")
			return
		}
		offset = parsed
	}
	if (typ != "" && typ != "translation" && typ != "editor") ||
		(scheme != "" && scheme != "direct" && scheme != "revenue_share" && scheme != "bidding") ||
		(src != "" && !languageRe.MatchString(src)) ||
		(dst != "" && !languageRe.MatchString(dst)) ||
		(status != "open" && status != "filled" && status != "cancelled" && status != "all") {
		writeError(w, http.StatusBadRequest, "invalid_query")
		return
	}
	var where []string
	var args []any
	add := func(cond string, val any) {
		args = append(args, val)
		where = append(where, fmt.Sprintf(cond, len(args)))
	}
	if status != "all" {
		add("j.status = $%d", status)
	}
	if typ != "" {
		add("j.type = $%d", typ)
	}
	if scheme != "" {
		add("j.scheme = $%d", scheme)
	}
	if src != "" {
		add("j.source_language = $%d", src)
	}
	if dst != "" {
		add("j.target_language = $%d", dst)
	}
	query := jobSelect
	if len(where) > 0 {
		query += " WHERE " + strings.Join(where, " AND ")
	}
	query += fmt.Sprintf(" ORDER BY j.created_at DESC, j.id DESC LIMIT %d OFFSET %d", limit, offset)
	rows, err := s.pool.Query(r.Context(), query, args...)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	jobs := []job{}
	for rows.Next() {
		j, err := scanJob(rows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		jobs = append(jobs, j)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"jobs": jobs})
}

// --- Bids -----------------------------------------------------------------

type bid struct {
	ID                    string    `json:"id"`
	JobID                 string    `json:"job_id"`
	Bidder                bidParty  `json:"bidder"`
	PricePer1000Words     *int      `json:"price_per_1000_words"`
	RevenueSharePercent   *int      `json:"revenue_share_percent"`
	RetainerCoinsPerMonth *int      `json:"retainer_coins_per_month"`
	Message               string    `json:"message"`
	Status                string    `json:"status"`
	CreatedAt             time.Time `json:"created_at"`
}

type bidParty struct {
	ID          string        `json:"id"`
	DisplayName string        `json:"display_name"`
	Rating      ratingSummary `json:"rating"`
}

const bidSelect = `
SELECT b.id::text, b.job_id::text, b.bidder_id::text, u.display_name,
       COALESCE((SELECT AVG(stars) FROM contract_ratings WHERE ratee_id = b.bidder_id),0)::float8,
       (SELECT COUNT(*) FROM contract_ratings WHERE ratee_id = b.bidder_id),
       b.price_per_1000_words, b.revenue_share_percent,
       b.retainer_coins_per_month, b.message, b.status, b.created_at
  FROM job_bids b JOIN users u ON u.id = b.bidder_id`

func scanBid(row pgx.Row) (bid, error) {
	var b bid
	err := row.Scan(&b.ID, &b.JobID, &b.Bidder.ID, &b.Bidder.DisplayName,
		&b.Bidder.Rating.Average, &b.Bidder.Rating.Count,
		&b.PricePer1000Words, &b.RevenueSharePercent,
		&b.RetainerCoinsPerMonth, &b.Message, &b.Status, &b.CreatedAt)
	return b, err
}

func (s *server) getJob(w http.ResponseWriter, r *http.Request) {
	u, signedIn := userFromContext(r.Context())
	j, err := scanJob(s.pool.QueryRow(r.Context(),
		jobSelect+" WHERE j.id = $1", chi.URLParam(r, "id")))
	if err != nil || (!signedIn && j.Status != "open") {
		// Tamu (katalog publik read-only) hanya membuka lowongan
		// terbuka; yang sudah terisi/dibatalkan tidak tampil.
		writeError(w, http.StatusNotFound, "job_not_found")
		return
	}
	// Bids are private: the writer sees all, a bidder sees only their
	// own, and guests (public read-only catalogue) see none at all.
	bids := []bid{}
	if !signedIn {
		writeJSON(w, http.StatusOK, map[string]any{"job": j, "bids": bids})
		return
	}
	rows, err := s.pool.Query(r.Context(),
		bidSelect+` WHERE b.job_id = $1 AND ($2 OR b.bidder_id = $3)
		            ORDER BY b.created_at ASC`,
		j.ID, j.Writer.ID == u.ID || isAdmin(u), u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	for rows.Next() {
		b, err := scanBid(rows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		bids = append(bids, b)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"job": j, "bids": bids})
}

type createBidBody struct {
	PricePer1000Words     *int   `json:"price_per_1000_words"`
	RevenueSharePercent   *int   `json:"revenue_share_percent"`
	RetainerCoinsPerMonth *int   `json:"retainer_coins_per_month"`
	Message               string `json:"message"`
}

func (s *server) createBid(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body createBidBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	body.Message = strings.TrimSpace(body.Message)
	if utf8.RuneCountInString(body.Message) > 2000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	j, err := scanJob(s.pool.QueryRow(r.Context(),
		jobSelect+" WHERE j.id = $1", chi.URLParam(r, "id")))
	if err != nil {
		writeError(w, http.StatusNotFound, "job_not_found")
		return
	}
	if j.Status != "open" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	if j.Writer.ID == u.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	capability := "translator"
	if j.Type == "editor" {
		capability = "editor"
	}
	// No activation step: bidding auto-grants the role capability.
	if err := s.ensureCapability(r.Context(), u.ID, capability); err != nil {
		s.serverError(w, err)
		return
	}
	invalid := func() { writeError(w, http.StatusBadRequest, "invalid_body") }
	switch {
	case j.Scheme == "bidding":
		if !validPrice(body.PricePer1000Words) {
			invalid()
			return
		}
		body.RevenueSharePercent, body.RetainerCoinsPerMonth = nil, nil
	case j.Scheme == "revenue_share":
		// Translation bids carry the adaptation cap (author
		// remainder <= 50%); editor bids keep the work-contract
		// percent rule.
		if j.Type == "translation" {
			if !validTranslationSharePercent(body.RevenueSharePercent,
				s.currentPlatformFeePercent(r.Context())) {
				invalid()
				return
			}
		} else if !validPercent(body.RevenueSharePercent) {
			invalid()
			return
		}
		if body.RetainerCoinsPerMonth != nil &&
			(*body.RetainerCoinsPerMonth < 0 || *body.RetainerCoinsPerMonth > 100000) {
			invalid()
			return
		}
		if j.Type == "translation" {
			body.RetainerCoinsPerMonth = nil
		}
		body.PricePer1000Words = nil
	case j.Scheme == "direct":
		// Application only; price is fixed by the job.
		body.PricePer1000Words, body.RevenueSharePercent = nil, nil
		body.RetainerCoinsPerMonth = nil
	}
	{
		var coins, percent int64
		if body.PricePer1000Words != nil {
			coins = int64(*body.PricePer1000Words)
		}
		if body.RetainerCoinsPerMonth != nil && int64(*body.RetainerCoinsPerMonth) > coins {
			coins = int64(*body.RetainerCoinsPerMonth)
		}
		if body.RevenueSharePercent != nil {
			percent = int64(*body.RevenueSharePercent)
		}
		if !s.enforceCreatorRate(w, r, u.ID, capability, coins, percent) {
			return
		}
	}
	var bidID string
	err = s.pool.QueryRow(r.Context(),
		`INSERT INTO job_bids (job_id, bidder_id, price_per_1000_words,
		   revenue_share_percent, retainer_coins_per_month, message)
		 SELECT $1,$2,$3,$4,$5,$6
		  WHERE EXISTS (SELECT 1 FROM marketplace_jobs
		                 WHERE id = $1 AND status = 'open')
		 RETURNING id::text`,
		j.ID, u.ID, body.PricePer1000Words, body.RevenueSharePercent,
		body.RetainerCoinsPerMonth, body.Message).Scan(&bidID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	if isUniqueViolation(err) {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	b, err := scanBid(s.pool.QueryRow(r.Context(), bidSelect+" WHERE b.id = $1", bidID))
	if err != nil {
		s.serverError(w, err)
		return
	}
	s.notify(r.Context(), j.Writer.ID, u.ID, "bid_new", "marketplace", "/marketplace/jobs/"+j.ID, map[string]any{"actor_name": u.DisplayName, "novel_title": j.Novel.Title})
	writeJSON(w, http.StatusCreated, map[string]any{"bid": b})
}

func (s *server) cancelJob(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body struct{}
	if !decodeStrict(w, r, &body, 1024, true) {
		return
	}
	j, err := scanJob(s.pool.QueryRow(r.Context(),
		jobSelect+" WHERE j.id = $1", chi.URLParam(r, "id")))
	if err != nil {
		writeError(w, http.StatusNotFound, "job_not_found")
		return
	}
	if j.Writer.ID != u.ID && !isAdmin(u) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if j.Status != "open" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	// Bid pending ikut ditutup dalam transaksi yang sama (sama
	// seperti cancel cover/audiobook): job batal tidak boleh
	// meninggalkan bid "menunggu keputusan" selamanya di badge
	// Penawaran editor/translator. Belum ada escrow di job open
	// (escrow baru lahir saat bid diterima), jadi tidak ada
	// refund yang perlu dijaga di sini.
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	tag, err := tx.Exec(r.Context(),
		`UPDATE marketplace_jobs SET status='cancelled', updated_at=now()
		  WHERE id=$1 AND status='open'`, j.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	if _, err := tx.Exec(r.Context(),
		`UPDATE job_bids SET status='rejected', updated_at=now()
		  WHERE job_id=$1 AND status='pending'`, j.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	j.Status = "cancelled"
	writeJSON(w, http.StatusOK, map[string]any{"job": j})
}

// --- Contracts --------------------------------------------------------------

type milestone struct {
	ID             string     `json:"id"`
	ChapterNumber  int        `json:"chapter_number"`
	WordCount      int        `json:"word_count"`
	AmountCoins    int64      `json:"amount_coins"`
	Status         string     `json:"status"`
	DeliveredAt    time.Time  `json:"delivered_at"`
	AcceptedAt     *time.Time `json:"accepted_at"`
	RejectReason   string     `json:"reject_reason"`
	RejectCategory string     `json:"reject_category"`
	RejectedAt     *time.Time `json:"rejected_at"`
}

type escrowView struct {
	Total    int64 `json:"total"`
	Released int64 `json:"released"`
	Refunded int64 `json:"refunded"`
	Held     int64 `json:"held"`
}

type contract struct {
	ID                    string    `json:"id"`
	JobID                 *string   `json:"job_id"`
	Type                  string    `json:"type"`
	Scheme                string    `json:"scheme"`
	Writer                partyRef  `json:"writer"`
	Worker                partyRef  `json:"worker"`
	Novel                 novelRef  `json:"novel"`
	TranslatedNovel       *novelRef `json:"translated_novel"`
	SourceLanguage        string    `json:"source_language"`
	TargetLanguage        *string   `json:"target_language"`
	PricePer1000Words     *int      `json:"price_per_1000_words"`
	RevenueSharePercent   *int      `json:"revenue_share_percent"`
	RetainerCoinsPerMonth int       `json:"retainer_coins_per_month"`
	// Current-period (WIB month) retainer state so the writer UI can
	// show "sudah terbayar" persistently instead of offering a second
	// charge click that the server silently idempotently rejects.
	RetainerCurrentPeriodPaid bool   `json:"retainer_current_period_paid"`
	RetainerPeriodStart       string `json:"retainer_period_start"`
	ChaptersCount             int    `json:"chapters_count"`
	// ChapterNumbers are the contracted source chapter numbers
	// (translation only, filled by loadContract): the acceptance
	// snapshot keys for direct/bidding, else the first
	// chapters_count published chapters. Novels are not always
	// numbered from 1, and the workbench queue must offer the
	// real numbers instead of assuming 1..chapters_count.
	ChapterNumbers     []int                 `json:"chapter_numbers"`
	DeadlineAt         *time.Time            `json:"deadline_at"`
	RevisionsIncluded  int                   `json:"revisions_included"`
	RevisionsUsed      int                   `json:"revisions_used"`
	Escrow             escrowView            `json:"escrow"`
	PlatformFeePercent int                   `json:"platform_fee_percent"`
	Status             string                `json:"status"`
	Milestones         []milestone           `json:"milestones"`
	EditorReviews      []editorChapterReview `json:"editor_reviews"`
	MyRating           *myRating             `json:"my_rating"`
	CreatedAt          time.Time             `json:"created_at"`
	EndedAt            *time.Time            `json:"ended_at"`
}

type myRating struct {
	Stars   int    `json:"stars"`
	Comment string `json:"comment"`
}

const contractSelect = `
SELECT c.id::text, c.job_id::text, c.type, c.scheme,
       c.writer_id::text, w.display_name, c.worker_id::text, k.display_name,
       n.id::text, n.slug, n.title, n.language,
       tn.id::text, tn.slug, tn.title, tn.language,
       c.source_language, c.target_language, c.price_per_1000_words,
       c.revenue_share_percent, c.retainer_coins_per_month, c.chapters_count,
       c.deadline_at, c.revisions_included,
       (SELECT COUNT(*) FROM contract_milestones m
         WHERE m.contract_id = c.id AND m.status = 'rejected'),
       c.escrow_total, c.escrow_released, c.escrow_refunded,
       c.status, c.created_at, c.ended_at,
       c.platform_fee_percent,
       EXISTS (SELECT 1 FROM retainer_charges rc
                WHERE rc.contract_id = c.id AND rc.status = 'paid'
                  AND rc.period_start = date_trunc('month', now() AT TIME ZONE 'Asia/Jakarta')::date),
       date_trunc('month', now() AT TIME ZONE 'Asia/Jakarta')::date::text
  FROM contracts c
  JOIN users w ON w.id = c.writer_id
  JOIN users k ON k.id = c.worker_id
  JOIN novels n ON n.id = c.novel_id
  LEFT JOIN novels tn ON tn.id = c.translated_novel_id`

func scanContract(row pgx.Row) (contract, error) {
	var c contract
	var tnID, tnSlug, tnTitle, tnLang *string
	var feePercent *int
	err := row.Scan(&c.ID, &c.JobID, &c.Type, &c.Scheme,
		&c.Writer.ID, &c.Writer.DisplayName, &c.Worker.ID, &c.Worker.DisplayName,
		&c.Novel.ID, &c.Novel.Slug, &c.Novel.Title, &c.Novel.Language,
		&tnID, &tnSlug, &tnTitle, &tnLang,
		&c.SourceLanguage, &c.TargetLanguage, &c.PricePer1000Words,
		&c.RevenueSharePercent, &c.RetainerCoinsPerMonth, &c.ChaptersCount,
		&c.DeadlineAt, &c.RevisionsIncluded, &c.RevisionsUsed,
		&c.Escrow.Total, &c.Escrow.Released, &c.Escrow.Refunded,
		&c.Status, &c.CreatedAt, &c.EndedAt, &feePercent,
		&c.RetainerCurrentPeriodPaid, &c.RetainerPeriodStart)
	if err != nil {
		return c, err
	}
	if tnID != nil {
		c.TranslatedNovel = &novelRef{ID: *tnID, Slug: *tnSlug, Title: *tnTitle, Language: *tnLang}
	}
	c.Escrow.Held = c.Escrow.Total - c.Escrow.Released - c.Escrow.Refunded
	c.PlatformFeePercent = legacyPlatformFeePercent
	if feePercent != nil && *feePercent >= 0 && *feePercent <= 100 {
		c.PlatformFeePercent = *feePercent
	}
	c.ChapterNumbers = []int{}
	c.Milestones = []milestone{}
	c.EditorReviews = []editorChapterReview{}
	return c, nil
}

// loadContract fetches a contract with milestones + caller's rating.
// Returns false after writing the error response.
func (s *server) loadContract(w http.ResponseWriter, r *http.Request, id string) (contract, bool) {
	u, _ := userFromContext(r.Context())
	c, err := scanContract(s.pool.QueryRow(r.Context(),
		contractSelect+" WHERE c.id = $1", id))
	if err != nil {
		writeError(w, http.StatusNotFound, "contract_not_found")
		return c, false
	}
	if c.Writer.ID != u.ID && c.Worker.ID != u.ID && !isAdmin(u) {
		// Contract details and earnings are party-private.
		writeError(w, http.StatusForbidden, "forbidden")
		return c, false
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT id::text, chapter_number, word_count, amount_coins, status,
		        delivered_at, accepted_at, reject_reason, reject_category,
		        rejected_at
		   FROM contract_milestones WHERE contract_id = $1
		  ORDER BY chapter_number ASC`, c.ID)
	if err != nil {
		s.serverError(w, err)
		return c, false
	}
	defer rows.Close()
	for rows.Next() {
		var m milestone
		if err := rows.Scan(&m.ID, &m.ChapterNumber, &m.WordCount,
			&m.AmountCoins, &m.Status, &m.DeliveredAt, &m.AcceptedAt,
			&m.RejectReason, &m.RejectCategory, &m.RejectedAt); err != nil {
			s.serverError(w, err)
			return c, false
		}
		c.Milestones = append(c.Milestones, m)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return c, false
	}
	if c.Type == "translation" {
		c.ChapterNumbers = s.contractedChapterNumbers(r, c)
	}
	if c.Type == "editor" {
		reviews, err := s.listEditorReviews(r, c.ID)
		if err != nil {
			s.serverError(w, err)
			return c, false
		}
		c.EditorReviews = reviews
	}
	var mr myRating
	err = s.pool.QueryRow(r.Context(),
		`SELECT stars, comment FROM contract_ratings
		  WHERE contract_id = $1 AND rater_id = $2`, c.ID, u.ID).
		Scan(&mr.Stars, &mr.Comment)
	if err == nil {
		c.MyRating = &mr
	} else if !errors.Is(err, pgx.ErrNoRows) {
		s.serverError(w, err)
		return c, false
	}
	return c, true
}

// contractedChapterNumbers resolves the source chapter numbers a
// translation contract covers (see ChapterNumbers). Best-effort:
// an empty result makes the client fall back to 1..chapters_count.
func (s *server) contractedChapterNumbers(r *http.Request, c contract) []int {
	if c.Scheme == "direct" || c.Scheme == "bidding" {
		var termsRaw []byte
		if err := s.pool.QueryRow(r.Context(),
			`SELECT terms FROM contracts WHERE id = $1`, c.ID).
			Scan(&termsRaw); err == nil {
			var terms struct {
				ChapterAmounts map[string]int64 `json:"chapter_amounts"`
			}
			_ = json.Unmarshal(termsRaw, &terms)
			if len(terms.ChapterAmounts) > 0 {
				numbers := make([]int, 0, len(terms.ChapterAmounts))
				for key := range terms.ChapterAmounts {
					if n, err := strconv.Atoi(key); err == nil {
						numbers = append(numbers, n)
					}
				}
				sort.Ints(numbers)
				return numbers
			}
		}
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT number FROM chapters
		  WHERE novel_id = $1 AND is_published
		    AND (scheduled_at IS NULL OR scheduled_at <= now())
		  ORDER BY number ASC LIMIT $2`, c.Novel.ID, c.ChaptersCount)
	if err != nil {
		return nil
	}
	defer rows.Close()
	numbers := []int{}
	for rows.Next() {
		var n int
		if err := rows.Scan(&n); err == nil {
			numbers = append(numbers, n)
		}
	}
	return numbers
}

func (s *server) myContracts(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	rows, err := s.pool.Query(r.Context(),
		contractSelect+` WHERE c.writer_id = $1 OR c.worker_id = $1
		                  ORDER BY c.created_at DESC LIMIT 100`, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	contracts := []contract{}
	for rows.Next() {
		c, err := scanContract(rows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		contracts = append(contracts, c)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"contracts": contracts})
}

func (s *server) getContract(w http.ResponseWriter, r *http.Request) {
	c, ok := s.loadContract(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"contract": c})
}

// chapterUnits is the billable unit count for a chapter: ceil(words/1000),
// minimum 1. Amounts are always derived server-side from this.
func chapterUnits(wordCount int) int64 {
	if wordCount < 1 {
		wordCount = 1
	}
	return int64((wordCount + 999) / 1000)
}

// fanficSharePercent returns the agreed original-author share of a
// licensed fanfic novel (0 for non-fanfic), for split-capacity checks:
// translator/editor percents negotiated without it would silently
// scale down at unlock time instead of being rejected up front.
func fanficSharePercent(ctx context.Context, tx *sql.Tx, novelID any) (int, error) {
	var share sql.NullInt64
	err := tx.QueryRowContext(ctx,
		`SELECT fanfic_author_share_percent FROM novels
		  WHERE id = $1 AND fanfic_status = 'accepted'`, novelID).Scan(&share)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, nil
	}
	if err != nil {
		return 0, err
	}
	if share.Valid {
		return int(share.Int64), nil
	}
	return 0, nil
}

// acceptBid turns a pending bid into a contract. For direct/bidding
// translation the full escrow is held from the writer's balance in the
// same transaction that creates the contract — if the writer cannot
// cover it, no contract exists. The translated novel row is created (or
// reused) here so deliveries have somewhere to land.
func (s *server) acceptBid(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body struct{}
	if !decodeStrict(w, r, &body, 1024, true) {
		return
	}
	ctx := r.Context()
	j, err := scanJob(s.pool.QueryRow(ctx, jobSelect+" WHERE j.id = $1", chi.URLParam(r, "id")))
	if err != nil {
		writeError(w, http.StatusNotFound, "job_not_found")
		return
	}
	if j.Writer.ID != u.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if j.Status != "open" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	b, err := scanBid(s.pool.QueryRow(ctx, bidSelect+" WHERE b.id = $1", chi.URLParam(r, "bidId")))
	if err != nil || b.JobID != j.ID {
		writeError(w, http.StatusNotFound, "bid_not_found")
		return
	}
	if b.Status != "pending" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}

	// Resolve final terms from job + bid (bid wins where it proposes).
	price, percent := j.PricePer1000Words, j.RevenueSharePercent
	retainer := j.RetainerCoinsPerMonth
	if j.Scheme == "bidding" {
		price = b.PricePer1000Words
	}
	if j.Scheme == "revenue_share" && b.RevenueSharePercent != nil {
		percent = b.RevenueSharePercent
	}
	if j.Type == "editor" && b.RetainerCoinsPerMonth != nil {
		retainer = *b.RetainerCoinsPerMonth
	}

	// Escrow total for direct/bidding: sum over the first chapters_count
	// published chapters of the original, ceil(words/1000) * price each.
	var escrowTotal int64
	// Snapshot the per-chapter amount at acceptance: the milestone
	// amount must come from this snapshot, never from the chapter's
	// word_count at delivery time (the author could edit the chapter
	// longer after escrow was held and mint coins beyond the hold,
	// or shorter and short-change the translator). Keyed by chapter
	// NUMBER, so non-1-based numbering (5,6,7) contracts those exact
	// chapters instead of impossible 1..N deliveries.
	chapterAmounts := map[string]int64{}
	if j.Type == "translation" && (j.Scheme == "direct" || j.Scheme == "bidding") {
		rows, err := s.pool.Query(ctx,
			`SELECT number, word_count FROM chapters
			  WHERE novel_id = $1 AND is_published
			    AND (scheduled_at IS NULL OR scheduled_at <= now())
			  ORDER BY number ASC LIMIT $2`, j.Novel.ID, j.ChaptersCount)
		if err != nil {
			s.serverError(w, err)
			return
		}
		count := 0
		for rows.Next() {
			var number, words int
			if err := rows.Scan(&number, &words); err != nil {
				rows.Close()
				s.serverError(w, err)
				return
			}
			amount := chapterUnits(words) * int64(*price)
			chapterAmounts[strconv.Itoa(number)] = amount
			escrowTotal += amount
			count++
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			s.serverError(w, err)
			return
		}
		if count < j.ChaptersCount {
			writeError(w, http.StatusBadRequest, "not_enough_chapters")
			return
		}
	}

	// Snapshot the console-managed fee rate for this contract.
	platformFeePercent := s.currentPlatformFeePercent(ctx)

	terms, _ := json.Marshal(map[string]any{
		"job_id": j.ID, "bid_id": b.ID, "type": j.Type, "scheme": j.Scheme,
		"price_per_1000_words": price, "revenue_share_percent": percent,
		"retainer_coins_per_month": retainer, "chapters_count": j.ChaptersCount,
		"escrow_total": escrowTotal, "platform_fee_percent": platformFeePercent,
		"chapter_amounts": chapterAmounts,
	})

	tx, err := s.sqlDB.BeginTx(ctx, nil)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback() }()

	// Lock job + bid + novel and re-verify state inside the
	// transaction: two concurrent accepts (or accept vs cancel)
	// must not both create contracts / hold escrow twice. The novel
	// lock also serialises the one-editor / one-translator checks
	// below against concurrent accepts on the same book.
	var jobStatus, bidStatus string
	if err := tx.QueryRowContext(ctx,
		`SELECT status FROM marketplace_jobs WHERE id = $1 FOR UPDATE`,
		j.ID).Scan(&jobStatus); err != nil {
		s.serverError(w, err)
		return
	}
	if jobStatus != "open" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	if err := tx.QueryRowContext(ctx,
		`SELECT status FROM job_bids WHERE id = $1 AND job_id = $2 FOR UPDATE`,
		b.ID, j.ID).Scan(&bidStatus); err != nil {
		s.serverError(w, err)
		return
	}
	if bidStatus != "pending" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	if _, err := tx.ExecContext(ctx,
		`SELECT id FROM novels WHERE id = $1 FOR UPDATE`, j.Novel.ID); err != nil {
		s.serverError(w, err)
		return
	}

	// Split capacity: translator% + editor% + platform fee must stay
	// <= 100 on the novel whose unlocks will be split. Editor contracts
	// split the edited novel; translator contracts split the translated
	// novel (checked again below once its id is known, via the same sum
	// of editor percents registered against that novel).
	if percent != nil && *percent+platformFeePercent > 100 {
		writeError(w, http.StatusBadRequest, "split_exceeds_100")
		return
	}
	// Adaptation cap at contract creation: a translation job/bid
	// opened before the cap (translator percent below the floor,
	// author remainder above 50%) must not become a NEW contract
	// over the cap. Running contracts are snapshots and untouched;
	// editor contracts are work contracts, never capped here.
	if j.Type == "translation" && j.Scheme == "revenue_share" &&
		!validTranslationSharePercent(percent, platformFeePercent) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}

	// Create or reuse the translated novel row.
	var translatedNovelID any
	if j.Type == "translation" {
		var existingID string
		err := tx.QueryRowContext(ctx,
			`SELECT id::text FROM novels
			  WHERE original_novel_id = $1 AND language = $2`,
			j.Novel.ID, *j.TargetLanguage).Scan(&existingID)
		// The translation inherits the source's fanfic linkage: a
		// translated accepted fanfic keeps paying the original
		// author their agreed share, and a translated UNaccepted
		// fanfic stays publish-blocked like its source. Status/share
		// changes on the source sync to translations in
		// respondFanficOffer.
		var srcFanficOf sql.NullString
		var srcFanficStatus string
		var srcFanficShare sql.NullInt64
		if err := tx.QueryRowContext(ctx,
			`SELECT fanfic_of_novel_id::text, fanfic_status,
			        fanfic_author_share_percent
			   FROM novels WHERE id = $1`, j.Novel.ID).
			Scan(&srcFanficOf, &srcFanficStatus, &srcFanficShare); err != nil {
			s.serverError(w, err)
			return
		}
		switch {
		case err == nil:
			translatedNovelID = existingID
			if srcFanficOf.Valid {
				if _, err := tx.ExecContext(ctx,
					`UPDATE novels
					    SET fanfic_of_novel_id = $2,
					        fanfic_status = $3,
					        fanfic_author_share_percent = $4
					  WHERE id = $1 AND fanfic_of_novel_id IS NULL`,
					existingID, srcFanficOf.String, srcFanficStatus,
					srcFanficShare); err != nil {
					s.serverError(w, err)
					return
				}
			}
		case errors.Is(err, sql.ErrNoRows):
			slug := j.Novel.Slug + "-" + *j.TargetLanguage
			var genre, synopsis, country string
			var coverURL sql.NullString
			if err := tx.QueryRowContext(ctx,
				`SELECT genre, synopsis, cover_url, country FROM novels WHERE id = $1`,
				j.Novel.ID).Scan(&genre, &synopsis, &coverURL, &country); err != nil {
				s.serverError(w, err)
				return
			}
			for attempt := 0; ; attempt++ {
				candidate := slug
				if attempt > 0 {
					candidate = fmt.Sprintf("%s-%d", slug, attempt+1)
				}
				// A slug collision aborts the whole transaction in
				// Postgres unless the attempt runs under a
				// savepoint: without it every retry died with
				// 25P02 and the accept 500'd after 21 attempts.
				if _, err := tx.ExecContext(ctx,
					`SAVEPOINT translated_slug`); err != nil {
					s.serverError(w, err)
					return
				}
				var id string
				err = tx.QueryRowContext(ctx,
					`INSERT INTO novels (slug, title, author_id, genre, language, country,
					   synopsis, cover_url, status, original_novel_id,
					   fanfic_of_novel_id, fanfic_status,
					   fanfic_author_share_percent)
					 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'ongoing',$9,$10,$11,$12)
					 RETURNING id::text`,
					candidate, j.Novel.Title, j.Writer.ID, genre,
					*j.TargetLanguage, country, synopsis, coverURL, j.Novel.ID,
					srcFanficOf, srcFanficStatus, srcFanficShare).Scan(&id)
				if err != nil {
					if _, rbErr := tx.ExecContext(ctx,
						`ROLLBACK TO SAVEPOINT translated_slug`); rbErr != nil {
						s.serverError(w, rbErr)
						return
					}
					if !isUniqueViolation(err) || attempt > 20 {
						s.serverError(w, err)
						return
					}
					continue
				}
				if _, err := tx.ExecContext(ctx,
					`RELEASE SAVEPOINT translated_slug`); err != nil {
					s.serverError(w, err)
					return
				}
				translatedNovelID = id
				// Classification carries over to the translation.
				if _, err := tx.ExecContext(ctx,
					`INSERT INTO novel_tags (novel_id, tag_id)
					 SELECT $1, tag_id FROM novel_tags WHERE novel_id = $2
					 ON CONFLICT (novel_id, tag_id) DO NOTHING`,
					id, j.Novel.ID); err != nil {
					s.serverError(w, err)
					return
				}
				break
			}
		default:
			s.serverError(w, err)
			return
		}
		// One live translator per translated novel: a second contract
		// would deliver into the same chapters and fight over splits.
		var liveTranslators int
		if err := tx.QueryRowContext(ctx,
			`SELECT COUNT(*) FROM contracts
			  WHERE translated_novel_id = $1 AND type = 'translation'
			    AND status IN ('active','payment_failed','disputed')`,
			translatedNovelID).Scan(&liveTranslators); err != nil {
			s.serverError(w, err)
			return
		}
		if liveTranslators > 0 {
			writeError(w, http.StatusConflict, "invalid_state")
			return
		}
		// An active editor on the translated novel already takes a cut;
		// the translator's percent must still fit.
		if percent != nil {
			var editorPercent int
			err := tx.QueryRowContext(ctx,
				`SELECT COALESCE(MAX(revenue_share_percent),0) FROM contracts
				  WHERE novel_id = $1 AND type='editor'
				    AND status IN ('active','payment_failed')`,
				translatedNovelID).Scan(&editorPercent)
			if err != nil {
				s.serverError(w, err)
				return
			}
			fanficShare, err := fanficSharePercent(ctx, tx, translatedNovelID)
			if err != nil {
				s.serverError(w, err)
				return
			}
			if *percent+editorPercent+fanficShare+platformFeePercent > 100 {
				writeError(w, http.StatusBadRequest, "split_exceeds_100")
				return
			}
		}
	}
	if j.Type == "editor" && percent != nil {
		// Symmetric check: active translator share on this novel (when it
		// is itself a translation) plus the new editor percent.
		var translatorPercent int
		err := tx.QueryRowContext(ctx,
			`SELECT COALESCE(MAX(revenue_share_percent),0) FROM contracts
			  WHERE translated_novel_id = $1 AND type='translation'
			    AND scheme='revenue_share' AND status='active'`,
			j.Novel.ID).Scan(&translatorPercent)
		if err != nil {
			s.serverError(w, err)
			return
		}
		fanficShare, err := fanficSharePercent(ctx, tx, j.Novel.ID)
		if err != nil {
			s.serverError(w, err)
			return
		}
		if *percent+translatorPercent+fanficShare+platformFeePercent > 100 {
			writeError(w, http.StatusBadRequest, "split_exceeds_100")
			return
		}
		// One responsible editor per book at a time.
		var existing int
		if err := tx.QueryRowContext(ctx,
			`SELECT COUNT(*) FROM contracts
			  WHERE novel_id = $1 AND type='editor'
			    AND status IN ('active','payment_failed','disputed')`,
			j.Novel.ID).Scan(&existing); err != nil {
			s.serverError(w, err)
			return
		}
		if existing > 0 {
			writeError(w, http.StatusConflict, "invalid_state")
			return
		}
	}

	var contractID string
	err = tx.QueryRowContext(ctx,
		`INSERT INTO contracts (job_id, type, scheme, writer_id, worker_id,
		   novel_id, translated_novel_id, source_language, target_language,
		   price_per_1000_words, revenue_share_percent,
		   retainer_coins_per_month, chapters_count, escrow_total, terms,
		   platform_fee_percent, deadline_at, revisions_included)
		 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,$16,
		         CASE WHEN $17::int IS NULL THEN NULL
		              ELSE now() + ($17::int || ' days')::interval END, $18)
		 RETURNING id::text`,
		j.ID, j.Type, j.Scheme, j.Writer.ID, b.Bidder.ID, j.Novel.ID,
		translatedNovelID, j.SourceLanguage, j.TargetLanguage, price, percent,
		retainer, j.ChaptersCount, escrowTotal, string(terms),
		platformFeePercent, j.DeadlineDays, j.RevisionsIncluded).Scan(&contractID)
	if err != nil {
		s.serverError(w, err)
		return
	}

	if escrowTotal > 0 {
		_, _, err := coins.GrantCoinsTx(ctx, tx, coins.Grant{
			UserID:         j.Writer.ID,
			Amount:         -escrowTotal,
			Kind:           coins.KindEscrowHold,
			IdempotencyKey: "escrow-hold:" + contractID,
			RefType:        "contract",
			RefID:          contractID,
		})
		if errors.Is(err, coins.ErrInsufficientBalance) {
			writeError(w, http.StatusConflict, "insufficient_balance")
			return
		}
		if err != nil {
			s.serverError(w, err)
			return
		}
	}

	if _, err := tx.ExecContext(ctx,
		`UPDATE job_bids SET status='accepted', updated_at=now() WHERE id=$1`, b.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.ExecContext(ctx,
		`UPDATE job_bids SET status='rejected', updated_at=now()
		  WHERE job_id=$1 AND status='pending'`, j.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.ExecContext(ctx,
		`UPDATE marketplace_jobs SET status='filled', updated_at=now() WHERE id=$1`, j.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(); err != nil {
		s.serverError(w, err)
		return
	}
	c, ok := s.loadContract(w, r, contractID)
	if !ok {
		return
	}
	s.notifyContractCounterparty(r.Context(), contractID, u.ID, u.DisplayName, "contract_started")
	writeJSON(w, http.StatusCreated, map[string]any{"contract": c})
}

// --- Delivery & milestones --------------------------------------------------

type deliverBody struct {
	ChapterNumber int    `json:"chapter_number"`
	Title         string `json:"title"`
	Body          string `json:"body"`
}

func (s *server) deliverChapter(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body deliverBody
	if !decodeStrict(w, r, &body, 512*1024, false) {
		return
	}
	body.Title = stripChapterTitlePrefix(body.Title)
	body.Body = sanitizeChapterBody(body.Body)
	if body.ChapterNumber < 1 || utf8.RuneCountInString(body.Title) < 1 ||
		utf8.RuneCountInString(body.Title) > 200 ||
		body.Body == "" ||
		utf8.RuneCountInString(body.Body) > 200000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	c, ok := s.loadContract(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	if c.Worker.ID != u.ID || c.Type != "translation" {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if c.Status != "active" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	// Direct/bidding contracts snapshot their chapter numbers at
	// acceptance (terms.chapter_amounts, checked in the tx below).
	// Revenue-share contracts cap the number of DISTINCT delivered
	// chapters at chapters_count (checked in the tx), not the
	// chapter number itself: a novel numbered 5,6,7 must be
	// deliverable exactly like 1,2,3.
	ctx := r.Context()
	// Original chapter: word count is recorded on the milestone; the
	// chapter label is inherited by the translation.
	var origWords int
	var origLabel string
	err := s.pool.QueryRow(ctx,
		`SELECT word_count, chapter_label FROM chapters
		  WHERE novel_id = $1 AND number = $2 AND is_published
		    AND (scheduled_at IS NULL OR scheduled_at <= now())`,
		c.Novel.ID, body.ChapterNumber).Scan(&origWords, &origLabel)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusBadRequest, "not_enough_chapters")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	words := countChapterWords(body.Body)

	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()

	// Lock the contract and re-verify it is still active, so a
	// delivery cannot land on a contract cancelled/completed in the
	// meantime. Terms + escrow totals come from the locked row.
	var contractStatus string
	var termsRaw []byte
	var escrowTotal, escrowReleased, escrowRefunded int64
	if err := tx.QueryRow(ctx,
		`SELECT status, terms, escrow_total, escrow_released, escrow_refunded
		   FROM contracts WHERE id = $1 FOR UPDATE`, c.ID).
		Scan(&contractStatus, &termsRaw, &escrowTotal, &escrowReleased, &escrowRefunded); err != nil {
		s.serverError(w, err)
		return
	}
	if contractStatus != "active" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	// Milestone amount: the acceptance-time snapshot when present
	// (the contracted chapter numbers are exactly its keys). Legacy
	// contracts without a snapshot compute from the original chapter
	// but are capped at the escrow still held, so a release can
	// never exceed the hold.
	var amount int64
	capDistinct := c.Scheme == "revenue_share"
	if c.Scheme == "direct" || c.Scheme == "bidding" {
		var terms struct {
			ChapterAmounts map[string]int64 `json:"chapter_amounts"`
		}
		_ = json.Unmarshal(termsRaw, &terms)
		if len(terms.ChapterAmounts) > 0 {
			snap, ok := terms.ChapterAmounts[strconv.Itoa(body.ChapterNumber)]
			if !ok {
				writeError(w, http.StatusConflict, "invalid_state")
				return
			}
			amount = snap
		} else {
			capDistinct = true
			if c.PricePer1000Words != nil {
				amount = chapterUnits(origWords) * int64(*c.PricePer1000Words)
			}
			if held := escrowTotal - escrowReleased - escrowRefunded; amount > held {
				amount = held
			}
			if amount < 0 {
				amount = 0
			}
		}
	}

	// An accepted milestone is final; a rejected/delivered one can be
	// redelivered with new text.
	var existingStatus string
	err = tx.QueryRow(ctx,
		`SELECT status FROM contract_milestones
		  WHERE contract_id = $1 AND chapter_number = $2 FOR UPDATE`,
		c.ID, body.ChapterNumber).Scan(&existingStatus)
	if err == nil && existingStatus == "accepted" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		s.serverError(w, err)
		return
	}
	if capDistinct && errors.Is(err, pgx.ErrNoRows) {
		// New chapter beyond the contracted count: refuse. A
		// redelivery of an existing milestone stays open.
		var delivered int
		if err := tx.QueryRow(ctx,
			`SELECT COUNT(*) FROM contract_milestones WHERE contract_id = $1`,
			c.ID).Scan(&delivered); err != nil {
			s.serverError(w, err)
			return
		}
		if delivered >= c.ChaptersCount {
			writeError(w, http.StatusConflict, "invalid_state")
			return
		}
	}

	// Never overwrite a live translated chapter. This applies to
	// REDELIVERY too: a delivered/rejected milestone whose chapter
	// the author has since published (or scheduled) is live text —
	// the upsert below would otherwise silently replace what
	// readers see before the writer accepts anything. Lock the
	// chapter row so a concurrent publish cannot slip between the
	// check and the upsert.
	{
		var livePublished bool
		err := tx.QueryRow(ctx,
			`SELECT is_published FROM chapters
			  WHERE novel_id = $1 AND number = $2 FOR UPDATE`,
			c.TranslatedNovel.ID, body.ChapterNumber).Scan(&livePublished)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			s.serverError(w, err)
			return
		}
		if err == nil && livePublished {
			writeError(w, http.StatusConflict, "invalid_state")
			return
		}
	}

	// Upsert the translated chapter as a QUARANTINED draft:
	// publishing happens only on writer acceptance (acceptMilestone
	// clears the flag). Until then the writer cannot publish the
	// delivered text manually and take the translation unpaid, and
	// a reject/cancel leaves it quarantined (000022).
	var chapterID string
	err = tx.QueryRow(ctx,
		`INSERT INTO chapters (novel_id, number, title, body, is_locked,
		   unlock_cost_coins, is_published, word_count, chapter_label, sort_order,
		   is_quarantined)
		 VALUES ($1,$2,$3,$4,false,0,false,$5,$6,
		         (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM chapters WHERE novel_id = $1),
		         true)
		 ON CONFLICT (novel_id, number) DO UPDATE
		   SET title = EXCLUDED.title, body = EXCLUDED.body,
		       word_count = EXCLUDED.word_count,
		       chapter_label = EXCLUDED.chapter_label,
		       is_quarantined = true, updated_at = now()
		 RETURNING id::text`,
		c.TranslatedNovel.ID, body.ChapterNumber, body.Title, body.Body, words,
		origLabel).
		Scan(&chapterID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	var m milestone
	err = tx.QueryRow(ctx,
		`INSERT INTO contract_milestones (contract_id, chapter_number,
		   translated_chapter_id, word_count, amount_coins, status)
		 VALUES ($1,$2,$3,$4,$5,'delivered')
		 ON CONFLICT (contract_id, chapter_number) DO UPDATE
		   SET translated_chapter_id = EXCLUDED.translated_chapter_id,
		       word_count = EXCLUDED.word_count,
		       amount_coins = EXCLUDED.amount_coins,
		       status = 'delivered', delivered_at = now(),
		       accepted_at = NULL, updated_at = now()
		 RETURNING id::text, chapter_number, word_count, amount_coins,
		           status, delivered_at, accepted_at`,
		c.ID, body.ChapterNumber, chapterID, origWords, amount).
		Scan(&m.ID, &m.ChapterNumber, &m.WordCount, &m.AmountCoins,
			&m.Status, &m.DeliveredAt, &m.AcceptedAt)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	s.notifyContractCounterparty(r.Context(), c.ID, u.ID, u.DisplayName, "milestone_delivered")
	writeJSON(w, http.StatusCreated, map[string]any{"milestone": m})
}

// acceptMilestone publishes the translated chapter and, for
// direct/bidding, releases that chapter's escrow (worker gets
// 100-fee%, platform the fee) — all in one transaction.
// TODO(Fase 2 assumption): auto-accept after 7 days is out of scope.
func (s *server) acceptMilestone(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body struct{}
	if !decodeStrict(w, r, &body, 1024, true) {
		return
	}
	c, ok := s.loadContract(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	if c.Writer.ID != u.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if c.Status != "active" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	ctx := r.Context()
	tx, err := s.sqlDB.BeginTx(ctx, nil)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback() }()
	if status, err := lockContractStatus(ctx, tx, c.ID); err != nil {
		s.serverError(w, err)
		return
	} else if status != "active" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	// Fee snapshot from accept time (existing contracts keep their
	// agreed fee even after the platform fee changes).
	var feePercent int
	if err := tx.QueryRowContext(ctx,
		`SELECT platform_fee_percent FROM contracts WHERE id = $1`, c.ID).
		Scan(&feePercent); err != nil {
		s.serverError(w, err)
		return
	}
	// Publishing the translation must respect the fanfic gate when
	// the translated novel is itself a fanfic: rechecked atomically
	// inside this tx (license accepted + original still at 20
	// published chapters), not on a stale unlocked read.
	if c.TranslatedNovel != nil {
		gate, err := fanficPublishGateSQLTx(ctx, tx, c.TranslatedNovel.ID)
		if err != nil {
			s.serverError(w, err)
			return
		}
		if gate != fanficGateOK {
			writeFanficGateError(w, gate)
			return
		}
	}

	var (
		milestoneID, chapterID, mStatus string
		chapterNumber                   int
		amount                          int64
	)
	err = tx.QueryRowContext(ctx,
		`SELECT id::text, translated_chapter_id::text, chapter_number,
		        amount_coins, status
		   FROM contract_milestones WHERE id = $1 AND contract_id = $2
		   FOR UPDATE`, chi.URLParam(r, "milestoneId"), c.ID).
		Scan(&milestoneID, &chapterID, &chapterNumber, &amount, &mStatus)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "milestone_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if mStatus != "delivered" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}

	// Publish word floor (700 words) applies to translations
	// too: accepting publishes the chapter, so a short delivery
	// must be revised first instead of going live under the floor
	// (escrow stays held; nothing is released on this path).
	var translatedBody string
	if err := tx.QueryRowContext(ctx,
		`SELECT body FROM chapters WHERE id = $1`, chapterID).
		Scan(&translatedBody); err != nil {
		s.serverError(w, err)
		return
	}
	if words, ok := chapterPublishWordsOK(translatedBody,
		s.minChapterPublishWords()); !ok {
		writeChapterTooShort(w, words, s.minChapterPublishWords())
		return
	}

	// Mirror the original chapter's lock/price on the translation
	// and publish it NOW: clear any schedule (a leftover future
	// scheduled_at would keep the accepted chapter hidden) and the
	// delivery quarantine. If the update touches no row (original
	// chapter deleted/renumbered, translated row gone) the whole
	// accept fails and rolls back — escrow must never release for
	// a chapter that did not actually go live.
	res, err := tx.ExecContext(ctx,
		`UPDATE chapters t SET is_published = true, published_at = now(),
		        scheduled_at = NULL, is_quarantined = false,
		        is_locked = o.is_locked, unlock_cost_coins = o.unlock_cost_coins,
		        updated_at = now()
		   FROM chapters o
		  WHERE t.id = $1 AND o.novel_id = $2 AND o.number = $3`,
		chapterID, c.Novel.ID, chapterNumber)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if n, err := res.RowsAffected(); err != nil || n != 1 {
		s.serverError(w, errors.New("accept milestone: chapter publish updated 0 rows"))
		return
	}
	if _, err := tx.ExecContext(ctx,
		`UPDATE novels SET is_public = true, updated_at = now() WHERE id = $1 AND takedown_at IS NULL`,
		c.TranslatedNovel.ID); err != nil {
		s.serverError(w, err)
		return
	}

	if amount > 0 {
		// Never release more than the escrow still held.
		var eTotal, eReleased, eRefunded int64
		if err := tx.QueryRowContext(ctx,
			`SELECT escrow_total, escrow_released, escrow_refunded
			   FROM contracts WHERE id = $1`, c.ID).
			Scan(&eTotal, &eReleased, &eRefunded); err != nil {
			s.serverError(w, err)
			return
		}
		if held := eTotal - eReleased - eRefunded; amount > held {
			amount = held
		}
	}
	if amount > 0 {
		workerAmt, feeAmt := splitFee(amount, feePercent)
		// Source-traced release: only paid-funded part is earned.
		if err := coins.EscrowReleaseTx(ctx, tx, coins.EscrowRelease{
			RefType: "contract", RefID: c.ID, Gross: amount,
			WorkerID: c.Worker.ID, WorkerAmt: workerAmt, FeeAmt: feeAmt,
			WorkerKey: "escrow-release:" + milestoneID,
			FeeKey:    "escrow-fee:" + milestoneID,
		}); err != nil {
			s.serverError(w, err)
			return
		}
		if _, err := tx.ExecContext(ctx,
			`UPDATE contracts SET escrow_released = escrow_released + $2,
			        updated_at = now() WHERE id = $1`, c.ID, amount); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if _, err := tx.ExecContext(ctx,
		`UPDATE contract_milestones SET status='accepted', accepted_at=now(),
		        updated_at=now() WHERE id=$1`, milestoneID); err != nil {
		s.serverError(w, err)
		return
	}
	// Auto-complete when every contracted chapter is accepted; refund any
	// escrow left over (e.g. rounding) to the writer. Revenue-share
	// contracts stay ACTIVE after delivery: the share is ongoing income,
	// ended only by explicit complete/cancel from either party.
	var accepted int
	if err := tx.QueryRowContext(ctx,
		`SELECT COUNT(*) FROM contract_milestones
		  WHERE contract_id=$1 AND status='accepted'`, c.ID).Scan(&accepted); err != nil {
		s.serverError(w, err)
		return
	}
	if accepted >= c.ChaptersCount && c.Scheme != "revenue_share" {
		if err := refundHeldEscrow(ctx, tx, c); err != nil {
			s.serverError(w, err)
			return
		}
		if _, err := tx.ExecContext(ctx,
			`UPDATE contracts SET status='completed', ended_at=now(),
			        updated_at=now() WHERE id=$1`, c.ID); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if err := tx.Commit(); err != nil {
		s.serverError(w, err)
		return
	}
	updated, ok := s.loadContract(w, r, c.ID)
	if !ok {
		return
	}
	var m milestone
	for _, mm := range updated.Milestones {
		if mm.ID == milestoneID {
			m = mm
		}
	}
	s.notifyContractCounterparty(r.Context(), c.ID, u.ID, u.DisplayName, "milestone_accepted")
	// Acceptance just published the translated chapter: library
	// readers of that novel get the chapter_new notification.
	s.notifyChapterPublished(r.Context(), chapterID, u.ID, u.DisplayName)
	writeJSON(w, http.StatusOK, map[string]any{"milestone": m, "contract": updated})
}

func (s *server) rejectMilestone(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body struct {
		Reason   string `json:"reason"`
		Category string `json:"category"`
	}
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	body.Reason = strings.TrimSpace(body.Reason)
	switch body.Category {
	case "accuracy", "terminology", "fluency", "format", "other":
	default:
		writeError(w, http.StatusBadRequest, "invalid_reject_category")
		return
	}
	if n := utf8.RuneCountInString(body.Reason); n < 3 || n > 1000 {
		writeError(w, http.StatusBadRequest, "reject_reason_required")
		return
	}
	c, ok := s.loadContract(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	if c.Writer.ID != u.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	var m milestone
	// Rejecting keeps the delivered draft quarantined: the writer
	// cannot publish the rejected translation unpaid (000022).
	err := s.pool.QueryRow(r.Context(),
		`WITH rej AS (
		   UPDATE contract_milestones
		      SET status='rejected', updated_at=now(),
		          reject_reason=$3, reject_category=$4, rejected_at=now()
		    WHERE id=$1 AND contract_id=$2 AND status='delivered'
		    RETURNING id, chapter_number, word_count, amount_coins,
		              status, delivered_at, accepted_at,
		              translated_chapter_id),
		 quar AS (
		   UPDATE chapters SET is_quarantined = true, updated_at = now()
		    WHERE id = (SELECT translated_chapter_id FROM rej)
		      AND NOT is_published
		    RETURNING id)
		 SELECT id::text, chapter_number, word_count, amount_coins,
		        status, delivered_at, accepted_at FROM rej`,
		chi.URLParam(r, "milestoneId"), c.ID, body.Reason, body.Category).
		Scan(&m.ID, &m.ChapterNumber, &m.WordCount, &m.AmountCoins,
			&m.Status, &m.DeliveredAt, &m.AcceptedAt)
	m.RejectReason, m.RejectCategory = body.Reason, body.Category
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	s.notifyContractCounterparty(r.Context(), c.ID, u.ID, u.DisplayName, "milestone_rejected")
	writeJSON(w, http.StatusOK, map[string]any{"milestone": m})
}

// lockContractStatus locks the contract row inside tx and returns its
// current status. Every lifecycle transition (accept milestone,
// complete, cancel, dispute, retainer) takes this lock first so
// concurrent transitions serialise instead of both acting on a stale
// status read before the transaction (e.g. cancel refunding escrow
// while accept releases it).
func lockContractStatus(ctx context.Context, tx *sql.Tx, contractID string) (string, error) {
	var status string
	err := tx.QueryRowContext(ctx,
		`SELECT status FROM contracts WHERE id = $1 FOR UPDATE`, contractID).Scan(&status)
	return status, err
}

// refundHeldEscrow returns unreleased escrow to the writer inside tx.
// Idempotent per contract via the ledger key.
func refundHeldEscrow(ctx context.Context, tx *sql.Tx, c contract) error {
	var total, released, refunded int64
	if err := tx.QueryRowContext(ctx,
		`SELECT escrow_total, escrow_released, escrow_refunded
		   FROM contracts WHERE id=$1 FOR UPDATE`, c.ID).
		Scan(&total, &released, &refunded); err != nil {
		return err
	}
	held := total - released - refunded
	if held <= 0 {
		return nil
	}
	if err := coins.EscrowRefundTx(ctx, tx, coins.EscrowRefund{
		RefType: "contract", RefID: c.ID, EmployerID: c.Writer.ID,
		Amount: held, Key: "escrow-refund:" + c.ID,
	}); err != nil {
		return err
	}
	_, err := tx.ExecContext(ctx,
		`UPDATE contracts SET escrow_refunded = escrow_refunded + $2,
		        updated_at = now() WHERE id = $1`, c.ID, held)
	return err
}

// quarantineContractDrafts flags every not-yet-accepted translated
// draft of a contract as quarantined (000022): after a cancel the
// writer must not publish delivered/rejected translation text
// without paying. Accepted (published) chapters are untouched.
func quarantineContractDrafts(ctx context.Context, tx *sql.Tx, contractID string) error {
	_, err := tx.ExecContext(ctx,
		`UPDATE chapters SET is_quarantined = true, updated_at = now()
		  WHERE NOT is_published
		    AND id IN (SELECT translated_chapter_id
		                 FROM contract_milestones
		                WHERE contract_id = $1 AND status <> 'accepted'
		                  AND translated_chapter_id IS NOT NULL)`,
		contractID)
	return err
}

// --- Contract lifecycle -----------------------------------------------------

func (s *server) completeContract(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body struct{}
	if !decodeStrict(w, r, &body, 1024, true) {
		return
	}
	c, ok := s.loadContract(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	if c.Writer.ID != u.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if c.Status != "active" && c.Status != "payment_failed" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	if c.Type == "translation" {
		accepted := 0
		for _, m := range c.Milestones {
			if m.Status == "accepted" {
				accepted++
			}
		}
		if accepted < c.ChaptersCount {
			writeError(w, http.StatusConflict, "invalid_state")
			return
		}
	}
	ctx := r.Context()
	tx, err := s.sqlDB.BeginTx(ctx, nil)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback() }()
	if status, err := lockContractStatus(ctx, tx, c.ID); err != nil {
		s.serverError(w, err)
		return
	} else if status != "active" && status != "payment_failed" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	if err := refundHeldEscrow(ctx, tx, c); err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.ExecContext(ctx,
		`UPDATE contracts SET status='completed', ended_at=now(), updated_at=now()
		  WHERE id=$1`, c.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(); err != nil {
		s.serverError(w, err)
		return
	}
	updated, ok := s.loadContract(w, r, c.ID)
	if !ok {
		return
	}
	s.notifyContractCounterparty(r.Context(), c.ID, u.ID, u.DisplayName, "contract_completed")
	writeJSON(w, http.StatusOK, map[string]any{"contract": updated})
}

// cancelContract ends a contract from either side. Undelivered escrow is
// refunded to the writer; revenue share stops for future unlocks (past
// splits already in the ledger stay).
func (s *server) cancelContract(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body struct{}
	if !decodeStrict(w, r, &body, 1024, true) {
		return
	}
	c, ok := s.loadContract(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	if c.Status != "active" && c.Status != "payment_failed" {
		// Disputed contracts wait for admin resolution
		// (POST /marketplace/contracts/{id}/resolve).
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	ctx := r.Context()
	tx, err := s.sqlDB.BeginTx(ctx, nil)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback() }()
	if status, err := lockContractStatus(ctx, tx, c.ID); err != nil {
		s.serverError(w, err)
		return
	} else if status != "active" && status != "payment_failed" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	// The writer may not cancel out from under a delivered,
	// unreviewed milestone and take the escrow back: accept or
	// reject the delivery first. The worker (or staff) may cancel.
	if u.ID == c.Writer.ID && !isAdmin(u) {
		var delivered int
		if err := tx.QueryRowContext(ctx,
			`SELECT COUNT(*) FROM contract_milestones
			  WHERE contract_id = $1 AND status = 'delivered'`, c.ID).Scan(&delivered); err != nil {
			s.serverError(w, err)
			return
		}
		if delivered > 0 {
			writeError(w, http.StatusConflict, "invalid_state")
			return
		}
	}
	if err := refundHeldEscrow(ctx, tx, c); err != nil {
		s.serverError(w, err)
		return
	}
	if err := quarantineContractDrafts(ctx, tx, c.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.ExecContext(ctx,
		`UPDATE contracts SET status='cancelled', ended_at=now(), updated_at=now()
		  WHERE id=$1`, c.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(); err != nil {
		s.serverError(w, err)
		return
	}
	updated, ok := s.loadContract(w, r, c.ID)
	if !ok {
		return
	}
	s.notifyContractCounterparty(r.Context(), c.ID, u.ID, u.DisplayName, "contract_cancelled")
	writeJSON(w, http.StatusOK, map[string]any{"contract": updated})
}

// disputeContract flags a contract for admin review. Escrow stays
// held and revenue shares pause (split lookups only pay active /
// payment_failed contracts) until an admin resolves it via
// POST /marketplace/contracts/{id}/resolve.
func (s *server) disputeContract(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body struct{}
	if !decodeStrict(w, r, &body, 1024, true) {
		return
	}
	c, ok := s.loadContract(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	if c.Status != "active" && c.Status != "payment_failed" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	tag, err := s.pool.Exec(r.Context(),
		`UPDATE contracts SET status='disputed', updated_at=now()
		  WHERE id=$1 AND status IN ('active','payment_failed')`, c.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	updated, ok := s.loadContract(w, r, c.ID)
	if !ok {
		return
	}
	s.notifyContractCounterparty(r.Context(), c.ID, u.ID, u.DisplayName, "contract_disputed")
	writeJSON(w, http.StatusOK, map[string]any{"contract": updated})
}

// --- Editor retainer --------------------------------------------------------

var errInvalidContractState = errors.New("contract not in a chargeable state")

func retainerPeriodStart(now time.Time) time.Time {
	loc, err := time.LoadLocation(coins.WIB)
	if err != nil {
		loc = time.UTC
	}
	n := now.In(loc)
	return time.Date(n.Year(), n.Month(), 1, 0, 0, 0, 0, loc)
}

// chargeRetainer charges one month's retainer for an editor contract.
// Idempotent per contract per calendar month (WIB): a second call in the
// same month reports already_paid and moves nothing. Insufficient writer
// balance records a failed charge, flips the contract to
// payment_failed (editor edit permission pauses; revenue share
// continues), and returns ErrInsufficientBalance. A later successful
// charge flips it back to active.
func (s *server) chargeRetainer(ctx context.Context, c contract) (charged, alreadyPaid bool, err error) {
	period := retainerPeriodStart(time.Now())
	periodKey := period.Format("2006-01-02")
	tx, err := s.sqlDB.BeginTx(ctx, nil)
	if err != nil {
		return false, false, err
	}
	defer func() { _ = tx.Rollback() }()

	// Lock the contract row first: concurrent charges for the same
	// month serialise (the loser then sees the paid row instead of
	// dying on the unique index), and a contract cancelled after the
	// caller listed it is never charged.
	var status, typ string
	var retainer, feePercent int
	if err := tx.QueryRowContext(ctx,
		`SELECT status, type, retainer_coins_per_month, platform_fee_percent
		   FROM contracts WHERE id = $1 FOR UPDATE`, c.ID).
		Scan(&status, &typ, &retainer, &feePercent); err != nil {
		return false, false, err
	}
	if typ != "editor" || retainer <= 0 ||
		(status != "active" && status != "payment_failed") {
		return false, false, errInvalidContractState
	}
	c.RetainerCoinsPerMonth = retainer

	var paidCount int
	if err := tx.QueryRowContext(ctx,
		`SELECT COUNT(*) FROM retainer_charges
		  WHERE contract_id=$1 AND period_start=$2 AND status='paid'`,
		c.ID, periodKey).Scan(&paidCount); err != nil {
		return false, false, err
	}
	if paidCount > 0 {
		return false, true, tx.Commit()
	}

	amount := int64(c.RetainerCoinsPerMonth)
	// Lock the writer balance row so the pre-check cannot race a
	// spend, but derive the balance from the LEDGER (the source of
	// truth, same as coins.GrantCoinsTx): the coin_balances cache
	// can diverge, and trusting it here meant an inflated cache
	// passed the pre-check, then GrantCoinsTx failed with
	// ErrInsufficientBalance as a bare 500 — no failed charge
	// recorded, contract never flipped to payment_failed.
	if _, err := tx.ExecContext(ctx,
		`INSERT INTO coin_balances (user_id, balance) VALUES ($1, 0)
		 ON CONFLICT (user_id) DO NOTHING`, c.Writer.ID); err != nil {
		return false, false, err
	}
	if _, err := tx.ExecContext(ctx,
		`SELECT balance FROM coin_balances WHERE user_id=$1 FOR UPDATE`,
		c.Writer.ID); err != nil {
		return false, false, err
	}
	var balance int64
	if err := tx.QueryRowContext(ctx,
		`SELECT COALESCE(SUM(amount), 0) FROM coin_ledger WHERE user_id=$1`,
		c.Writer.ID).Scan(&balance); err != nil {
		return false, false, err
	}
	if balance < amount {
		if _, err := tx.ExecContext(ctx,
			`INSERT INTO retainer_charges (contract_id, period_start, amount_coins, status)
			 VALUES ($1,$2,$3,'failed')`, c.ID, periodKey, amount); err != nil {
			return false, false, err
		}
		flip, err := tx.ExecContext(ctx,
			`UPDATE contracts SET status='payment_failed', updated_at=now()
			  WHERE id=$1 AND status='active'`, c.ID)
		if err != nil {
			return false, false, err
		}
		flipped, _ := flip.RowsAffected()
		if err := tx.Commit(); err != nil {
			return false, false, err
		}
		if flipped == 1 {
			// Notify once, on the active -> payment_failed
			// transition: repeated failed charges (cron retries)
			// must not spam either party. The writer has to top
			// up; the editor's pay is paused.
			writerPayload := map[string]any{
				"actor_name": c.Worker.DisplayName, "novel_title": c.Novel.Title,
			}
			workerPayload := map[string]any{
				"actor_name": c.Writer.DisplayName, "novel_title": c.Novel.Title,
			}
			s.notify(ctx, c.Writer.ID, c.Worker.ID, "retainer_failed",
				"contracts", "/contracts/"+c.ID, writerPayload)
			s.notify(ctx, c.Worker.ID, c.Writer.ID, "retainer_failed",
				"contracts", "/contracts/"+c.ID, workerPayload)
		}
		return false, false, coins.ErrInsufficientBalance
	}

	_, _, spendDelta, err := coins.GrantCoinsTxDelta(ctx, tx, coins.Grant{
		UserID: c.Writer.ID, Amount: -amount, Kind: coins.KindRetainer,
		IdempotencyKey: "retainer:" + c.ID + ":" + periodKey,
		RefType:        "contract", RefID: c.ID,
	})
	if err != nil {
		return false, false, err
	}
	editorAmt, feeAmt := splitFee(amount, feePercent)
	// Source tracing: editor earned = paid-funded part only.
	comps := coins.SplitSourceComposition(
		[]int64{editorAmt, feeAmt}, amount, -spendDelta.Paid)
	if editorAmt > 0 {
		comp := comps[0]
		if coins.SharedDeviceTx(ctx, tx, c.Writer.ID, c.Worker.ID) {
			comp.Earned = 0
		}
		if _, _, err := coins.GrantCoinsTx(ctx, tx, coins.Grant{
			UserID: c.Worker.ID, Amount: editorAmt, Kind: coins.KindRetainer,
			IdempotencyKey: "retainer-pay:" + c.ID + ":" + periodKey,
			RefType:        "contract", RefID: c.ID,
			Bucket: &comp,
		}); err != nil {
			return false, false, err
		}
	}
	if feeAmt > 0 {
		comp := comps[1]
		comp.Earned = 0
		if _, _, err := coins.GrantCoinsTx(ctx, tx, coins.Grant{
			UserID: coins.PlatformUserID, Amount: feeAmt,
			Kind:           coins.KindPlatformFee,
			IdempotencyKey: "retainer-fee:" + c.ID + ":" + periodKey,
			RefType:        "contract", RefID: c.ID,
			Bucket: &comp,
		}); err != nil {
			return false, false, err
		}
	}
	if _, err := tx.ExecContext(ctx,
		`INSERT INTO retainer_charges (contract_id, period_start, amount_coins, status)
		 VALUES ($1,$2,$3,'paid')`, c.ID, periodKey, amount); err != nil {
		return false, false, err
	}
	if _, err := tx.ExecContext(ctx,
		`UPDATE contracts SET status='active', updated_at=now()
		  WHERE id=$1 AND status='payment_failed'`, c.ID); err != nil {
		return false, false, err
	}
	if err := tx.Commit(); err != nil {
		return false, false, err
	}
	return true, false, nil
}

func (s *server) chargeRetainerHandler(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body struct{}
	if !decodeStrict(w, r, &body, 1024, true) {
		return
	}
	c, ok := s.loadContract(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	if c.Writer.ID != u.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if c.Type != "editor" || c.RetainerCoinsPerMonth <= 0 ||
		(c.Status != "active" && c.Status != "payment_failed") {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	charged, alreadyPaid, err := s.chargeRetainer(r.Context(), c)
	if errors.Is(err, errInvalidContractState) {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	if errors.Is(err, coins.ErrInsufficientBalance) {
		updated, ok := s.loadContract(w, r, c.ID)
		if !ok {
			return
		}
		writeJSON(w, http.StatusConflict, map[string]any{
			"error": "insufficient_balance", "message": errorMessagesID["insufficient_balance"], "charged": false,
			"already_paid": false, "contract": updated,
		})
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	updated, ok := s.loadContract(w, r, c.ID)
	if !ok {
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"charged": charged, "already_paid": alreadyPaid, "contract": updated,
	})
}

// processRetainers is the owner/cron entry point (employees: 403): charge every due
// editor retainer for the current month. Safe to run repeatedly.
func (s *server) processRetainers(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionRetainersBatch) {
		return
	}
	var body struct{}
	if !decodeStrict(w, r, &body, 1024, true) {
		return
	}
	rows, err := s.pool.Query(r.Context(),
		contractSelect+` WHERE c.type='editor' AND c.retainer_coins_per_month > 0
		                  AND c.status IN ('active','payment_failed')`)
	if err != nil {
		s.serverError(w, err)
		return
	}
	var due []contract
	for rows.Next() {
		c, err := scanContract(rows)
		if err != nil {
			rows.Close()
			s.serverError(w, err)
			return
		}
		due = append(due, c)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	paid, failed, skipped := 0, 0, 0
	for _, c := range due {
		charged, alreadyPaid, err := s.chargeRetainer(r.Context(), c)
		switch {
		case err == nil && charged:
			paid++
		case err == nil && alreadyPaid:
			skipped++
		case errors.Is(err, coins.ErrInsufficientBalance):
			failed++
		case errors.Is(err, errInvalidContractState):
			skipped++
		default:
			s.serverError(w, err)
			return
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"processed": len(due), "paid": paid, "failed": failed, "skipped": skipped,
	})
}

// --- Ratings & earnings -----------------------------------------------------

type ratingBody struct {
	Stars   int    `json:"stars"`
	Comment string `json:"comment"`
}

func (s *server) rateContract(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body ratingBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	body.Comment = strings.TrimSpace(body.Comment)
	if body.Stars < 1 || body.Stars > 5 ||
		utf8.RuneCountInString(body.Comment) > 2000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	c, ok := s.loadContract(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	// Only the employer rates the worker, once, after a completed
	// PAID contract (editor: ongoing allowed once retainer/revenue
	// actually paid). Cancelled/unpaid = no rating (anti fake).
	if u.ID != c.Writer.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	paid := c.Escrow.Released > 0
	if !paid {
		_ = s.pool.QueryRow(r.Context(), `
			SELECT EXISTS (SELECT 1 FROM coin_ledger
			  WHERE user_id = $1 AND amount > 0
			    AND kind IN ('escrow_release','revenue_share','retainer')
			    AND ref_id = $2)`, c.Worker.ID, c.ID).Scan(&paid)
	}
	rateable := paid && (c.Status == "completed" ||
		(c.Type == "editor" && c.Status == "active"))
	if !rateable {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	ratee := c.Worker.ID
	var id string
	var createdAt time.Time
	err := s.pool.QueryRow(r.Context(),
		`INSERT INTO contract_ratings (contract_id, rater_id, ratee_id, stars, comment)
		 VALUES ($1,$2,$3,$4,$5) RETURNING id::text, created_at`,
		c.ID, u.ID, ratee, body.Stars, body.Comment).Scan(&id, &createdAt)
	if isUniqueViolation(err) {
		writeError(w, http.StatusConflict, "already_rated")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	s.notify(r.Context(), ratee, u.ID, "rating_new", "contracts",
		"/studio/contracts/"+c.ID, map[string]any{
			"actor_name": u.DisplayName, "novel_title": c.Novel.Title,
		})
	writeJSON(w, http.StatusCreated, map[string]any{"rating": map[string]any{
		"id": id, "contract_id": c.ID, "rater_id": u.ID, "ratee_id": ratee,
		"stars": body.Stars, "comment": body.Comment, "created_at": createdAt,
	}})
}

func (s *server) myEarnings(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	const kinds = `('escrow_hold','escrow_release','escrow_refund',
	                'revenue_share','platform_fee','retainer',
	                'unlock_spend')`
	// Canonical earnings (same definition as the breakdown/editor
	// dashboard/stats): earned = escrow_release+revenue_share+
	// retainer credits; spent = escrow_hold+retainer+unlock_spend
	// debits (unlocks included since 2026-12-14 so the total
	// reconciles with the -10 unlock activity listed beside it).
	// Refunds and platform fees are neither.
	var earned, spent int64
	err := s.pool.QueryRow(r.Context(),
		`SELECT COALESCE(SUM(amount) FILTER (
		           WHERE amount > 0 AND kind IN
		             ('escrow_release','revenue_share','retainer')),0),
		        COALESCE(-SUM(amount) FILTER (
		           WHERE amount < 0 AND kind IN
		             ('escrow_hold','retainer','unlock_spend')),0)
		   FROM coin_ledger WHERE user_id=$1 AND kind IN `+kinds, u.ID).
		Scan(&earned, &spent)
	if err != nil {
		s.serverError(w, err)
		return
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT id::text, amount, kind, ref_type, ref_id, created_at
		   FROM coin_ledger WHERE user_id=$1 AND kind IN `+kinds+`
		  ORDER BY created_at DESC LIMIT 50`, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	entries := []map[string]any{}
	for rows.Next() {
		var (
			id, kind       string
			amount         int64
			refType, refID *string
			createdAt      time.Time
		)
		if err := rows.Scan(&id, &amount, &kind, &refType, &refID, &createdAt); err != nil {
			s.serverError(w, err)
			return
		}
		entries = append(entries, map[string]any{
			"id": id, "amount": amount, "kind": kind,
			"ref_type": refType, "ref_id": refID, "created_at": createdAt,
		})
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"earnings": map[string]any{
		"total_earned": earned, "total_spent": spent, "entries": entries,
	}})
}

// --- Editor chapter editing ---------------------------------------------------

type editChapterBody struct {
	Title           *string `json:"title"`
	Body            *string `json:"body"`
	IsLocked        *bool   `json:"is_locked"`
	IsPublished     *bool   `json:"is_published"`
	UnlockCostCoins *int    `json:"unlock_cost_coins"`
	AuthorNote      *string `json:"author_note"`
	WordTarget      *int    `json:"word_target"`
	ChapterLabel    *string `json:"chapter_label"`
	// Renumbering is owner-only and 409s on a (novel, number) clash.
	Number *int `json:"number"`
	// optional[T] distinguishes "absent" (keep) from explicit null
	// (clear the schedule); a value must be RFC3339.
	ScheduledAt optional[time.Time] `json:"scheduled_at"`
	// Autosave conflict guard (000017): the updated_at the editor
	// loaded. When present and no longer current, the save is a 409
	// {error: "conflict", server_updated_at} instead of clobbering a
	// newer save. Omitted = legacy last-write-wins.
	BaseUpdatedAt *time.Time `json:"base_updated_at"`
}

// maxScheduleAhead bounds scheduled_at: a chapter may be scheduled
// at most five years out (fat-finger years like 9999 are rejected;
// stockpiled series can still schedule far ahead).
const maxScheduleAhead = 5 * 366 * 24 * time.Hour

// chapterSchedule is the normalized publish state of a chapter.
// Canonical states (000022): draft (published=false, both times
// nil), scheduled (published=true, scheduled_at future,
// published_at = scheduled_at = go-live), live (published=true,
// scheduled_at nil, published_at = when it went live).
type chapterSchedule struct {
	published   bool
	scheduledAt *time.Time
	publishedAt *time.Time
}

// normalizeChapterSchedule folds the requested is_published /
// scheduled_at change into the canonical state:
//   - explicit is_published=false wins: draft, schedule cleared;
//   - a future scheduled_at implies scheduled-published (the old
//     is_published=false + future scheduled_at combo was invalid);
//   - a past scheduled_at means "go live now": schedule cleared;
//   - published_at always equals the go-live moment.
func normalizeChapterSchedule(cur chapterSchedule, wantPublished *bool,
	schedSet bool, schedVal *time.Time, now time.Time) chapterSchedule {
	published := cur.published
	if wantPublished != nil {
		published = *wantPublished
	}
	scheduled := cur.scheduledAt
	if schedSet {
		scheduled = schedVal
	}
	if wantPublished != nil && !*wantPublished {
		return chapterSchedule{published: false}
	}
	if scheduled != nil && scheduled.After(now) {
		// Scheduled: implies published, go-live = scheduled_at.
		return chapterSchedule{
			published: true, scheduledAt: scheduled, publishedAt: scheduled,
		}
	}
	if !published {
		return chapterSchedule{published: false}
	}
	// Live now. Keep the original go-live moment only if the
	// chapter was already live (not draft, not future-scheduled).
	if cur.published && cur.publishedAt != nil && !cur.publishedAt.After(now) &&
		(cur.scheduledAt == nil || !cur.scheduledAt.After(now)) {
		return chapterSchedule{published: true, publishedAt: cur.publishedAt}
	}
	return chapterSchedule{published: true, publishedAt: &now}
}

// liveVisible reports whether readers can see the chapter now.
func (c chapterSchedule) liveVisible(now time.Time) bool {
	return c.published && (c.scheduledAt == nil || !c.scheduledAt.After(now))
}

// editChapter lets only the author or an admin edit a chapter
// directly. A contracted editor is a GUEST (Rizieq 2026-12-20):
// read + per-sentence suggestion/comment only, so every PATCH from
// an editor contract is refused with editor_suggestion_only —
// autosave can never touch title/body/price/publish state.
// Renumbering onto an existing (novel, number) is a 409. Publishing stamps published_at (when it was
// null) and bumps the novel's updated_at; unpublishing clears
// published_at. Raw HTML is stripped from the body server-side.
func (s *server) editChapter(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body editChapterBody
	if !decodeStrict(w, r, &body, 512*1024, false) {
		return
	}
	// Studio Nulis pribadi: publish/jadwal terbit ditolak
	// server-side; autosave draf tetap jalan seperti biasa.
	var scheduledValue *time.Time
	if body.ScheduledAt.Set {
		scheduledValue = body.ScheduledAt.Value
	}
	if chapterPublishIntent(body.IsPublished, scheduledValue, time.Now()) {
		rejectPrivatePublish(w)
		return
	}
	if body.Title == nil && body.Body == nil && body.IsLocked == nil &&
		body.IsPublished == nil && body.UnlockCostCoins == nil &&
		body.AuthorNote == nil && body.WordTarget == nil &&
		body.ChapterLabel == nil && body.Number == nil &&
		!body.ScheduledAt.Set {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	// Price 0 is resolved after the current lock state is known:
	// on a free/unlocking chapter it means "no price" (autosave
	// must not fail), on a locked chapter it stays invalid.
	if body.UnlockCostCoins != nil &&
		(*body.UnlockCostCoins < 0 || *body.UnlockCostCoins > 1000) {
		writeError(w, http.StatusBadRequest, "invalid_unlock_price")
		return
	}
	if body.WordTarget != nil &&
		(*body.WordTarget < 0 || *body.WordTarget > 100000) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if body.AuthorNote != nil {
		note := strings.TrimSpace(*body.AuthorNote)
		if utf8.RuneCountInString(note) > 2000 {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
		body.AuthorNote = &note
	}
	if body.ChapterLabel != nil {
		label, ok := normalizeChapterLabel(*body.ChapterLabel)
		if !ok {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
		body.ChapterLabel = &label
	}
	if body.Number != nil && (*body.Number < 1 || *body.Number > 100000) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	// Autosave may pass through empty title/body states (author
	// cleared the page mid-edit); only the publish transition
	// below requires real content (P0-1).
	if body.Title != nil {
		t := stripChapterTitlePrefix(*body.Title)
		if utf8.RuneCountInString(t) > 200 {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
		body.Title = &t
	}
	if body.Body != nil {
		cleaned := sanitizeChapterBody(*body.Body)
		if utf8.RuneCountInString(cleaned) > 200000 {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
		if !chapterImagesWithinLimit(cleaned) {
			writeError(w, http.StatusBadRequest, "too_many_chapter_images")
			return
		}
		body.Body = &cleaned
	}
	number, err := strconv.Atoi(chi.URLParam(r, "number"))
	if err != nil || number < 1 {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return
	}
	var novelID, authorID string
	var novelTakedownAt *time.Time
	err = s.pool.QueryRow(r.Context(),
		`SELECT id::text, author_id::text, takedown_at FROM novels
		  WHERE slug=$1 AND deleted_at IS NULL`,
		chi.URLParam(r, "slug")).Scan(&novelID, &authorID, &novelTakedownAt)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	ownerOrAdmin := authorID == u.ID || isAdmin(u)
	if !ownerOrAdmin {
		var isEditor bool
		err := s.pool.QueryRow(r.Context(),
			`SELECT EXISTS (SELECT 1 FROM contracts
			                 WHERE novel_id=$1 AND worker_id=$2
			                   AND type='editor' AND status='active')`,
			novelID, u.ID).Scan(&isEditor)
		if err != nil {
			s.serverError(w, err)
			return
		}
		if !isEditor {
			writeError(w, http.StatusForbidden, "forbidden")
			return
		}
		// Guest mode: suggestions/comments are the only write
		// path for a contracted editor (see suggestions.go).
		writeError(w, http.StatusForbidden, "editor_suggestion_only")
		return
	}
	// Current state drives published_at / novels.updated_at, the
	// autosave conflict check, version snapshots, and word delta.
	var wasPublished, curLocked, curQuarantined, hasUnlocks bool
	var curModerationHidden bool
	var curCost int
	var chapterID, curTitle, curBody, curAuthorNote string
	var curUpdatedAt time.Time
	var curScheduledAt, curPublishedAt *time.Time
	err = s.pool.QueryRow(r.Context(),
		`SELECT id::text, title, body, author_note, is_published, is_locked,
		        unlock_cost_coins, updated_at, scheduled_at, published_at,
		        is_quarantined, moderation_hidden_at IS NOT NULL,
		        EXISTS (SELECT 1 FROM chapter_unlocks cu
		                 WHERE cu.chapter_id = chapters.id)
		   FROM chapters WHERE novel_id=$1 AND number=$2`,
		novelID, number).Scan(&chapterID, &curTitle, &curBody, &curAuthorNote,
		&wasPublished, &curLocked, &curCost, &curUpdatedAt,
		&curScheduledAt, &curPublishedAt, &curQuarantined,
		&curModerationHidden, &hasUnlocks)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	// Draf perubahan (000082): a live chapter may carry an
	// unpublished pending edit. The editor edits THAT copy, so
	// the effective base for conflict detection is the newer of
	// the live row and the pending draft.
	pending, err := loadPendingEdit(r.Context(), s.pool, chapterID, false)
	if err != nil {
		s.serverError(w, err)
		return
	}
	effectiveUpdatedAt := curUpdatedAt
	if pending != nil && pending.UpdatedAt.After(effectiveUpdatedAt) {
		effectiveUpdatedAt = pending.UpdatedAt
	}
	// Autosave conflict: the editor based this save on a stale
	// updated_at, so someone (another tab, the contracted editor)
	// saved in between. Reject before touching anything; the UPDATE
	// below repeats the guard atomically for the race window.
	// Compare at millisecond precision: browsers round-trip
	// timestamps through JS Date (ms), while Postgres stores
	// microseconds — an exact compare made every second autosave
	// a false conflict against the author's own previous save,
	// and the rejected save silently lost the newest text.
	if body.BaseUpdatedAt != nil &&
		!body.BaseUpdatedAt.Truncate(time.Millisecond).
			Equal(effectiveUpdatedAt.Truncate(time.Millisecond)) {
		writeJSON(w, http.StatusConflict, map[string]any{
			"error": "conflict", "message": errorMessagesID["conflict"], "server_updated_at": effectiveUpdatedAt,
		})
		return
	}
	// Schedule validation + normalization (canonical states, see
	// normalizeChapterSchedule). A schedule more than a year out is
	// rejected; past schedules normalize to "live now".
	now := time.Now()
	if body.ScheduledAt.Set && body.ScheduledAt.Value != nil &&
		body.ScheduledAt.Value.After(now.Add(maxScheduleAhead)) {
		writeError(w, http.StatusBadRequest, "invalid_schedule")
		return
	}
	curSched := chapterSchedule{
		published: wasPublished, scheduledAt: curScheduledAt,
		publishedAt: curPublishedAt,
	}
	// Hasil edit selalu draf pribadi: bab lama yang sempat
	// terbit/terjadwal kembali draf pada simpan pertama,
	// isinya tetap tersimpan utuh di akun pemilik.
	resultSched := chapterSchedule{}
	// Editing base: the pending draft when one exists, else live.
	resultTitle, resultBody, resultAuthorNote := curTitle, curBody, curAuthorNote
	if pending != nil {
		resultTitle, resultBody, resultAuthorNote =
			pending.Title, pending.Body, pending.AuthorNote
	}
	if body.Title != nil {
		resultTitle = *body.Title
	}
	if body.Body != nil {
		resultBody = *body.Body
	}
	if body.AuthorNote != nil {
		resultAuthorNote = *body.AuthorNote
	}
	contentTouched := body.Title != nil || body.Body != nil || body.AuthorNote != nil
	contentDiffersFromLive := resultTitle != curTitle ||
		resultBody != curBody || resultAuthorNote != curAuthorNote
	// Pending mode (000082): the chapter is live and stays live,
	// and the content change differs from the live version — it
	// goes to the pending draft, readers keep the live version.
	// Reverting the content back to exactly the live version
	// clears the pending draft instead. Unpublishing/scheduling
	// applies directly (readers no longer see it), as before.
	pendingMode := curSched.liveVisible(now) && resultSched.liveVisible(now) &&
		contentTouched && contentDiffersFromLive
	clearPending := pending != nil && contentTouched && !contentDiffersFromLive &&
		curSched.liveVisible(now) && resultSched.liveVisible(now)
	emptying := strings.TrimSpace(resultTitle) == "" ||
		strings.TrimSpace(resultBody) == "" ||
		chapterBodyEmptied(curBody, resultBody)
	// Purchased-chapter guard (chapter_has_unlocks, same code as
	// delete): once readers have paid, the author may not unpublish
	// (incl. scheduling it back into the future), toggle the lock,
	// change the price, or empty the chapter under them.
	// Fail-closed paywall state: priced = locked, even on a legacy
	// row whose is_locked was lost. Only an explicit is_locked=false
	// from the owner unlocks it; a text-only autosave (editor, or
	// lock fields omitted) can never silently drop the paywall.
	// AKSPEN: edit bab selalu menormalkan ke tidak terkunci,
	// harga 0; is_locked/harga dari klien lama diabaikan.
	curPaywalled := curLocked || curCost > 0
	_ = curPaywalled
	resultLocked := false
	explicitPrice := false
	resultCost := 0
	if !resultLocked {
		// Invariant (000024): free => price 0. The editor retains
		// the author's last price client-side and re-sends it on
		// every autosave; persisting it on a free chapter made
		// "priced but unlocked" rows that the reader served free.
		resultCost = 0
	}
	// Katalog publik sudah tertutup; kembali ke draf pribadi
	// bukan lagi "harm" untuk pembaca berbayar lama.
	purchasedHarm := emptying && resultSched.published && !pendingMode
	if hasUnlocks && purchasedHarm {
		writeError(w, http.StatusConflict, "chapter_has_unlocks")
		return
	}
	// A live (or going-live) chapter may not be emptied: readers
	// would be served a blank chapter. Draft autosaves may be empty.
	if resultSched.published && !pendingMode &&
		(strings.TrimSpace(resultTitle) == "" ||
			strings.TrimSpace(resultBody) == "") {
		if strings.TrimSpace(resultTitle) == "" {
			writeError(w, http.StatusBadRequest, "title_required")
		} else {
			writeError(w, http.StatusBadRequest, "body_required")
		}
		return
	}
	// Publish/schedule/live-edit word floor (700 words): gates
	// the move out of draft, edits to a scheduled chapter, a live
	// chapter pushed back into a future schedule, and any body
	// edit that would shrink a live chapter under the floor.
	// Non-body edits on an already-live chapter and unpublishing
	// to draft stay open (see chapterEditWordsOK). Re-checked
	// against the locked row inside the tx below.
	if !pendingMode {
		if words, min, ok := s.chapterEditWordsOK(curSched, resultSched,
			curBody, resultBody, now); !ok {
			writeChapterTooShort(w, words, min)
			return
		}
	}
	// Quarantined translation drafts publish only via milestone
	// acceptance (which clears the flag); manual publish/schedule
	// here would take the translator's work unpaid.
	if curQuarantined && resultSched.published && !pendingMode {
		writeError(w, http.StatusConflict, "chapter_quarantined")
		return
	}
	// Moderation takedown: only staff restore brings the chapter
	// back. The author may keep editing it as a draft, but any
	// publish/schedule transition is refused (staff exempt).
	if curModerationHidden && resultSched.published && !pendingMode && !isAdmin(u) {
		writeError(w, http.StatusForbidden, "chapter_taken_down")
		return
	}
	// Novel takedown blocks NEW publish transitions (text edits
	// to already-live chapters stay open so the author can fix
	// the content staff flagged).
	if novelTakedownAt != nil && resultSched.published &&
		!wasPublished && !isAdmin(u) {
		writeError(w, http.StatusForbidden, "novel_taken_down")
		return
	}
	// Author-set lock + price: a locked chapter must carry a price in
	// 1..1000 (legacy rows priced 0 must be repriced when re-locked or
	// published locked).
	if resultLocked && (resultCost < 1 || resultCost > 1000) &&
		(body.IsLocked != nil || explicitPrice ||
			(resultSched.published && !wasPublished)) {
		writeError(w, http.StatusBadRequest, "invalid_unlock_price")
		return
	}
	// Persist the normalized pair atomically (also repairs a legacy
	// priced-but-unlocked row on any save): the UPDATE below always
	// writes is_locked + price together, never one without the other.
	body.IsLocked = &resultLocked
	body.UnlockCostCoins = &resultCost
	// Renumber clash pre-check (the UNIQUE(novel_id, number) constraint
	// is the race-proof backstop, mapped to 409 below).
	if body.Number != nil && *body.Number != number {
		var clash bool
		err := s.pool.QueryRow(r.Context(),
			`SELECT EXISTS (SELECT 1 FROM chapters
			                 WHERE novel_id=$1 AND number=$2)`,
			novelID, *body.Number).Scan(&clash)
		if err != nil {
			s.serverError(w, err)
			return
		}
		if clash {
			writeError(w, http.StatusConflict, "chapter_exists")
			return
		}
	}
	var wordCount *int
	if body.Body != nil {
		wc := countChapterWords(*body.Body)
		wordCount = &wc
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	// Lock the chapter row and recheck the guards inside the tx:
	// an unlock landing after the pre-check (coins locks the same
	// row) must still block a harmful change, and the fanfic
	// publish gate is rechecked atomically here (license accepted
	// + original at 20 published chapters).
	var lockPublished, lockLocked, lockQuarantined, lockUnlocks bool
	var lockCost int
	var lockBody, lockTitle, lockAuthorNote string
	var lockUpdatedAt time.Time
	var lockScheduledAt, lockPublishedAt *time.Time
	if err := tx.QueryRow(r.Context(),
		`SELECT body, title, author_note, updated_at, is_published, is_locked, unlock_cost_coins,
		        scheduled_at, published_at, is_quarantined,
		        EXISTS (SELECT 1 FROM chapter_unlocks cu
		                 WHERE cu.chapter_id = chapters.id)
		   FROM chapters WHERE id = $1 FOR UPDATE`, chapterID).
		Scan(&lockBody, &lockTitle, &lockAuthorNote, &lockUpdatedAt, &lockPublished, &lockLocked, &lockCost,
			&lockScheduledAt, &lockPublishedAt, &lockQuarantined,
			&lockUnlocks); err != nil {
		s.serverError(w, err)
		return
	}
	lockSched := chapterSchedule{
		published: lockPublished, scheduledAt: lockScheduledAt,
		publishedAt: lockPublishedAt,
	}
	// Tetap draf pribadi walau baris terkunci sempat terbit.
	resultSched = chapterSchedule{}
	// Lock the pending draft row too and re-check the autosave
	// conflict against the locked effective base (live row vs
	// pending draft, whichever is newer). This replaces the old
	// UPDATE ... WHERE base_updated_at guard, which cannot see
	// the pending draft's timestamp.
	lockPending, err := loadPendingEdit(r.Context(), tx, chapterID, true)
	if err != nil {
		s.serverError(w, err)
		return
	}
	lockEffectiveUpdatedAt := lockUpdatedAt
	if lockPending != nil && lockPending.UpdatedAt.After(lockEffectiveUpdatedAt) {
		lockEffectiveUpdatedAt = lockPending.UpdatedAt
	}
	if body.BaseUpdatedAt != nil &&
		!body.BaseUpdatedAt.Truncate(time.Millisecond).
			Equal(lockEffectiveUpdatedAt.Truncate(time.Millisecond)) {
		writeJSON(w, http.StatusConflict, map[string]any{
			"error": "conflict", "message": errorMessagesID["conflict"], "server_updated_at": lockEffectiveUpdatedAt,
		})
		return
	}
	if pendingMode && !(lockSched.liveVisible(now) && resultSched.liveVisible(now)) {
		// Chapter left live state concurrently; refuse rather
		// than guess whether this edit is pending or direct.
		writeJSON(w, http.StatusConflict, map[string]any{
			"error": "conflict", "message": errorMessagesID["conflict"], "server_updated_at": lockEffectiveUpdatedAt,
		})
		return
	}
	if lockUnlocks && emptying && resultSched.published && !pendingMode {
		writeError(w, http.StatusConflict, "chapter_has_unlocks")
		return
	}
	if lockQuarantined && resultSched.published && !pendingMode {
		writeError(w, http.StatusConflict, "chapter_quarantined")
		return
	}
	// Word floor re-checked against the locked row: a concurrent
	// publish landing after the pre-check must not let this save
	// shrink the now-live chapter under 700 words (and a body
	// omitted from the request keeps the locked body, so the
	// comparison is against what will actually be stored).
	lockResultBody := lockBody
	if body.Body != nil {
		lockResultBody = *body.Body
	}
	if !pendingMode {
		if words, min, ok := s.chapterEditWordsOK(lockSched, resultSched,
			lockBody, lockResultBody, now); !ok {
			writeChapterTooShort(w, words, min)
			return
		}
	}
	if resultSched.published && !lockPublished {
		gate, err := fanficPublishGateTx(r.Context(), tx, novelID)
		if err != nil {
			s.serverError(w, err)
			return
		}
		if gate != fanficGateOK {
			writeFanficGateError(w, gate)
			return
		}
	}
	// In pending mode the live title/body/author_note/word_count
	// stay untouched (nil = COALESCE keeps live); only commercial
	// /settings fields in the same request apply immediately.
	updTitle, updBody, updAuthorNote, updWordCount := body.Title, body.Body, body.AuthorNote, wordCount
	if pendingMode {
		updTitle, updBody, updAuthorNote, updWordCount = nil, nil, nil, nil
	}
	chapter, err := scanChapterMeta(tx.QueryRow(r.Context(),
		`UPDATE chapters SET
		   title = COALESCE($3, title),
		   body = COALESCE($4, body),
		   word_count = COALESCE($5, word_count),
		   is_locked = COALESCE($6, is_locked),
		   is_published = $7,
		   unlock_cost_coins = COALESCE($8, unlock_cost_coins),
		   author_note = COALESCE($9, author_note),
		   word_target = COALESCE($10, word_target),
		   chapter_label = COALESCE($13, chapter_label),
		   number = COALESCE($14, number),
		   scheduled_at = $11::timestamptz,
		   published_at = $12::timestamptz,
		   updated_at = now()
		  WHERE novel_id=$1 AND number=$2
		    AND ($15::timestamptz IS NULL
		         OR date_trunc('milliseconds', updated_at) =
		            date_trunc('milliseconds', $15::timestamptz))
		  RETURNING `+chapterMetaCols,
		novelID, number, updTitle, updBody, updWordCount,
		body.IsLocked, resultSched.published, body.UnlockCostCoins,
		updAuthorNote, body.WordTarget,
		resultSched.scheduledAt, resultSched.publishedAt,
		body.ChapterLabel, body.Number, nil))
	if errors.Is(err, pgx.ErrNoRows) {
		// Either the chapter vanished or the atomic conflict guard
		// lost a race against a save that landed after the pre-check.
		var serverUpdatedAt time.Time
		lookupErr := s.pool.QueryRow(r.Context(),
			`SELECT updated_at FROM chapters WHERE id = $1`,
			chapterID).Scan(&serverUpdatedAt)
		if lookupErr == nil && body.BaseUpdatedAt != nil {
			writeJSON(w, http.StatusConflict, map[string]any{
				"error": "conflict", "message": errorMessagesID["conflict"], "server_updated_at": serverUpdatedAt,
			})
			return
		}
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return
	}
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			writeError(w, http.StatusConflict, "chapter_exists")
			return
		}
		s.serverError(w, err)
		return
	}
	// Persist/clear the pending draft in the same tx (000082).
	var pendingUpdatedAt *time.Time
	switch {
	case pendingMode:
		var ts time.Time
		if err := tx.QueryRow(r.Context(),
			`INSERT INTO chapter_pending_edits
			   (chapter_id, title, body, author_note, updated_by)
			 VALUES ($1, $2, $3, $4, $5)
			 ON CONFLICT (chapter_id) DO UPDATE SET
			   title = EXCLUDED.title, body = EXCLUDED.body,
			   author_note = EXCLUDED.author_note,
			   updated_by = EXCLUDED.updated_by, updated_at = now()
			 RETURNING updated_at`,
			chapterID, resultTitle, resultBody, resultAuthorNote, u.ID).
			Scan(&ts); err != nil {
			s.serverError(w, err)
			return
		}
		pendingUpdatedAt = &ts
	case clearPending || (contentTouched && !resultSched.liveVisible(now)) ||
		(contentTouched && !lockSched.liveVisible(now)):
		// Content applied directly (draft/scheduled/unpublish) or
		// reverted to exactly the live version: any pending draft
		// is superseded.
		if _, err := tx.Exec(r.Context(),
			`DELETE FROM chapter_pending_edits WHERE chapter_id = $1`,
			chapterID); err != nil {
			s.serverError(w, err)
			return
		}
	}
	// Version history (000017): going live snapshots unconditionally;
	// a text/title save snapshots at most every 10 minutes.
	newTitle, newBody := curTitle, curBody
	if body.Title != nil {
		newTitle = *body.Title
	}
	if body.Body != nil {
		newBody = *body.Body
	}
	publishing := resultSched.published && !wasPublished
	switch {
	case pendingMode:
		// Pending draft: no version snapshot until the author
		// publishes the change (publishPendingEdit snapshots).
		_ = newTitle
	case publishing:
		if err := snapshotChapterVersion(r.Context(), tx, chapterID,
			newTitle, newBody, "publish", u.ID); err != nil {
			s.serverError(w, err)
			return
		}
	case newTitle != curTitle || newBody != curBody:
		if err := maybeAutosaveSnapshot(r.Context(), tx, chapterID,
			newTitle, newBody, u.ID); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if body.Body != nil {
		prevBody := curBody
		if pending != nil {
			prevBody = pending.Body
		}
		if err := recordWritingWords(r.Context(), tx, u.ID,
			countChapterWords(newBody)-countChapterWords(prevBody)); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if publishing {
		if _, err := tx.Exec(r.Context(),
			`UPDATE novels SET is_public = true, updated_at = now() WHERE id = $1 AND takedown_at IS NULL`, novelID); err != nil {
			s.serverError(w, err)
			return
		}
	}
	// Karya pribadi: novel lama yang sempat publik kembali privat.
	// Edit bab (termasuk autosave) adalah aktivitas terakhir
	// karya: updated_at naik tanpa syarat.
	if _, err := tx.Exec(r.Context(),
		`UPDATE novels SET is_public = false, updated_at = now()
		  WHERE id = $1`, novelID); err != nil {
		s.serverError(w, err)
		return
	}
	// Mengosongkan bab terbit AKSPEN terakhir menyembunyikannya
	// dari pembaca; novelnya ikut unpublished supaya tidak ada
	// detail published tanpa bab terbaca.
	if err := akspenUnpublishIfNoVisibleChaptersTx(r.Context(), tx, novelID); err != nil {
		s.serverError(w, err)
		return
	}
	// Not-live -> live is the reader-facing publish event: manual
	// publish, or a scheduled chapter made live now (past
	// scheduled_at / schedule cleared). Text edits on an already
	// live chapter do not re-notify.
	wentLive := resultSched.liveVisible(now) && !lockSched.liveVisible(now)
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	if wentLive {
		s.notifyChapterPublished(r.Context(), chapter.ID, u.ID, u.DisplayName)
	}
	if pendingMode && pendingUpdatedAt != nil {
		// Studio response shows the pending copy the author is
		// editing; the live row (and readers) are unchanged.
		chapter.Title = resultTitle
		chapter.AuthorNote = resultAuthorNote
		chapter.WordCount = countChapterWords(resultBody)
		chapter.HasPendingEdit = true
		if pendingUpdatedAt.After(chapter.UpdatedAt) {
			chapter.UpdatedAt = *pendingUpdatedAt
		}
	} else if pending != nil && !clearPending && contentTouched == false &&
		resultSched.liveVisible(now) {
		chapter.HasPendingEdit = true
	}
	writeJSON(w, http.StatusOK, map[string]any{"chapter": chapter})
}

type resolveDisputeBody struct {
	Action string `json:"action"` // resume | cancel
}

// resolveDispute: POST /marketplace/contracts/{id}/resolve (employee
// or owner; an employee may not resolve a dispute involving a staff
// account, and nobody resolves their own dispute as staff).
// A disputed contract used to be a dead end — cancel/complete were
// blocked and no admin path existed, so escrow stayed held forever.
// resume returns it to active (shares flow again); cancel ends it
// and refunds held escrow to the writer. Either way, dispute-held
// revenue shares are released in the same transaction (resume ->
// worker, cancel -> writer; coins.ReleaseDisputeHoldsTx).
func (s *server) resolveDispute(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionDisputesResolve) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	var body resolveDisputeBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	if body.Action != "resume" && body.Action != "cancel" {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	c, ok := s.loadContract(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	if u.ID == c.Writer.ID || u.ID == c.Worker.ID {
		writeError(w, http.StatusForbidden, "resolver_is_party")
		return
	}
	ctx := r.Context()
	tx, err := s.sqlDB.BeginTx(ctx, nil)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback() }()
	var writerRole, workerRole string
	if err := tx.QueryRowContext(ctx,
		`SELECT wu.role, ku.role FROM contracts c
		   JOIN users wu ON wu.id = c.writer_id
		   JOIN users ku ON ku.id = c.worker_id
		  WHERE c.id = $1`, c.ID).Scan(&writerRole, &workerRole); err != nil {
		s.serverError(w, err)
		return
	}
	if !employeeMayTargetAccount(u.Role, writerRole) ||
		!employeeMayTargetAccount(u.Role, workerRole) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	status, err := lockContractStatus(ctx, tx, c.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if status != "disputed" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	outcome := "worker" // resume: held shares go to the worker
	if body.Action == "resume" {
		if _, err := tx.ExecContext(ctx,
			`UPDATE contracts SET status='active', updated_at=now() WHERE id=$1`,
			c.ID); err != nil {
			s.serverError(w, err)
			return
		}
	} else {
		outcome = "writer" // cancel: held shares return to the writer
		if err := refundHeldEscrow(ctx, tx, c); err != nil {
			s.serverError(w, err)
			return
		}
		if err := quarantineContractDrafts(ctx, tx, c.ID); err != nil {
			s.serverError(w, err)
			return
		}
		if _, err := tx.ExecContext(ctx,
			`UPDATE contracts SET status='cancelled', ended_at=now(), updated_at=now()
			  WHERE id=$1`, c.ID); err != nil {
			s.serverError(w, err)
			return
		}
	}
	// Release dispute-held revenue shares in the SAME tx as the
	// state change (cancelled -> writer, resumed -> worker), so a
	// resolved dispute can never leave holds stranded on the
	// platform waiting for the separate admin release endpoint
	// (which stays as an idempotent backstop). Audit-logged too.
	released, releasedTotal, err := coins.ReleaseDisputeHoldsTx(ctx, tx, c.ID, outcome)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminSQLTx(ctx, tx, u.ID, "contract.dispute_resolve",
		"contract", c.ID, map[string]any{
			"action": body.Action, "outcome": outcome,
			"holds_released": released, "holds_total": releasedTotal,
		}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(); err != nil {
		s.serverError(w, err)
		return
	}
	updated, ok := s.loadContract(w, r, c.ID)
	if !ok {
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"contract": updated})
}

// alertSavedSearches notifies users whose saved marketplace search
// (studio_user_tools kind=saved_search) matches a new job.
func (s *server) alertSavedSearches(r *http.Request, j job) {
	rows, err := s.pool.Query(r.Context(), `
		SELECT user_id::text, payload FROM studio_user_tools
		 WHERE kind = 'saved_search' AND scope = 'marketplace'
		   AND user_id <> $1
		 LIMIT 500`, j.Writer.ID)
	if err != nil {
		return
	}
	defer rows.Close()
	type savedSearch struct {
		Type           string `json:"type"`
		Scheme         string `json:"scheme"`
		SourceLanguage string `json:"sourceLanguage"`
		TargetLanguage string `json:"targetLanguage"`
	}
	for rows.Next() {
		var userID string
		var payload []byte
		if err := rows.Scan(&userID, &payload); err != nil {
			continue
		}
		var search savedSearch
		if err := json.Unmarshal(payload, &search); err != nil {
			continue
		}
		if search.Type != "" && search.Type != j.Type {
			continue
		}
		if search.Scheme != "" && search.Scheme != j.Scheme {
			continue
		}
		if search.SourceLanguage != "" &&
			search.SourceLanguage != j.SourceLanguage {
			continue
		}
		if search.TargetLanguage != "" &&
			(j.TargetLanguage == nil ||
				search.TargetLanguage != *j.TargetLanguage) {
			continue
		}
		s.notify(r.Context(), userID, j.Writer.ID, "job_alert",
			"marketplace", "/marketplace/jobs/"+j.ID,
			map[string]any{
				"actor_name":  j.Writer.DisplayName,
				"novel_title": j.Novel.Title,
			})
	}
}
