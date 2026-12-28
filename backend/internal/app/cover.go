package app

// Illustrator role + cover commissions. Roles are now 9: reader,
// author, editor, translator, voice_over, illustrator, partner,
// admin, super_admin (illustrator is an additive capability, like
// translator/editor/voice_over).
//
// Why separate cover_* tables instead of reusing marketplace_jobs /
// contracts: marketplace escrow math is price-per-1,000-words x
// chapters with per-chapter milestones, translated-novel rows and
// revenue-split lookups — all translation/editor semantics. A cover is
// one flat TOTAL price for one delivered image; forcing it through
// price_per_1000_words would corrupt that column's meaning and leak
// cover contracts into marketplace contract lists. So cover jobs/bids/
// contracts mirror the marketplace PATTERNS in their own tables, while
// the money machinery is fully reused: escrow hold/release/refund and
// the platform fee (30% for new contracts, snapshotted per
// contract) are coin_ledger
// rows via coins.GrantCoinsTx in the SAME transaction as the contract
// state change, ref_type='cover_contract' (which is also how the
// earnings breakdown classifies escrow_release as illustrator income
// rather than translator income).
//
// HONEST SCOPE: direct + escrow only. There is no revenue-share scheme
// for covers — a cover earns no per-unlock income to split — and no
// bidding-scheme variant beyond illustrators bidding their total price
// against the writer's stated budget.

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"errors"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"novelovia/backend/internal/coins"
)

// --- Illustrator profile -----------------------------------------------------

type illustratorProfile struct {
	UserID         string          `json:"user_id"`
	PortfolioURLs  []string        `json:"portfolio_urls"`
	Styles         []string        `json:"styles"`
	Bio            string          `json:"bio"`
	RateNote       string          `json:"rate_note"`
	AcceptingJobs  bool            `json:"accepting_jobs"`
	TurnaroundDays *int            `json:"turnaround_days"`
	Packages       []talentPackage `json:"packages"`
	AvailableFrom  *string         `json:"available_from,omitempty"`
	WeeklyHours    *int            `json:"weekly_hours,omitempty"`
	UpdatedAt      time.Time       `json:"updated_at"`
}

const illustratorProfileCols = `user_id::text, portfolio_urls, styles, bio,
	rate_note, accepting_jobs, turnaround_days, packages,
	available_from, weekly_hours, updated_at`

func scanIllustratorProfile(row pgx.Row) (illustratorProfile, error) {
	var p illustratorProfile
	var packagesRaw []byte
	var availableFrom *time.Time
	err := row.Scan(&p.UserID, &p.PortfolioURLs, &p.Styles, &p.Bio,
		&p.RateNote, &p.AcceptingJobs, &p.TurnaroundDays,
		&packagesRaw, &availableFrom, &p.WeeklyHours, &p.UpdatedAt)
	if p.PortfolioURLs == nil {
		p.PortfolioURLs = []string{}
	}
	if p.Styles == nil {
		p.Styles = []string{}
	}
	p.Packages = decodeTalentPackages(packagesRaw)
	if availableFrom != nil {
		day := availableFrom.Format("2006-01-02")
		p.AvailableFrom = &day
	}
	return p, err
}

func (s *server) myIllustratorProfile(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	p, err := scanIllustratorProfile(s.pool.QueryRow(r.Context(),
		`SELECT `+illustratorProfileCols+` FROM illustrator_profiles WHERE user_id = $1`,
		u.ID))
	if errors.Is(err, pgx.ErrNoRows) {
		writeJSON(w, http.StatusOK, map[string]any{"profile": nil})
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"profile": p})
}

// validHTTPSURL accepts only absolute https URLs with a host — portfolio
// links and delivered covers are rendered by the frontend, so plain
// http / javascript: / data: URLs never get stored.
func validHTTPSURL(raw string) bool {
	if len(raw) > 2048 {
		return false
	}
	parsed, err := url.Parse(raw)
	return err == nil && parsed.Scheme == "https" && parsed.Host != ""
}

type illustratorProfileBody struct {
	PortfolioURLs  []string        `json:"portfolio_urls"`
	Styles         []string        `json:"styles"`
	Bio            string          `json:"bio"`
	RateNote       string          `json:"rate_note"`
	AcceptingJobs  *bool           `json:"accepting_jobs"`
	TurnaroundDays *int            `json:"turnaround_days"`
	Packages       []talentPackage `json:"packages"`
	AvailableFrom  *string         `json:"available_from"`
	WeeklyHours    *int            `json:"weekly_hours"`
}

// putIllustratorProfile upserts the caller's illustrator profile and
// ensures the illustrator capability row exists, so saving a profile
// is what makes a user an illustrator who can bid on cover jobs.
func (s *server) putIllustratorProfile(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body illustratorProfileBody
	if !decodeStrict(w, r, &body, 16384, false) {
		return
	}
	body.Bio = strings.TrimSpace(body.Bio)
	invalid := func() { writeError(w, http.StatusBadRequest, "invalid_body") }
	urls := []string{}
	seenURL := map[string]bool{}
	for _, raw := range body.PortfolioURLs {
		link := strings.TrimSpace(raw)
		if !validHTTPSURL(link) {
			invalid()
			return
		}
		if !seenURL[link] {
			seenURL[link] = true
			urls = append(urls, link)
		}
	}
	styles := []string{}
	seenStyle := map[string]bool{}
	for _, raw := range body.Styles {
		style := strings.TrimSpace(raw)
		if utf8.RuneCountInString(style) < 1 || utf8.RuneCountInString(style) > 50 {
			invalid()
			return
		}
		if !seenStyle[style] {
			seenStyle[style] = true
			styles = append(styles, style)
		}
	}
	body.RateNote = strings.TrimSpace(body.RateNote)
	packages, pkgOK := normalizeTalentPackages(body.Packages)
	if !pkgOK || !validAvailability(body.AvailableFrom, body.WeeklyHours) {
		invalid()
		return
	}
	if !s.enforcePackageRates(w, r, u.ID, "ilustrator", packages) {
		return
	}
	packagesRaw, err := json.Marshal(packages)
	if err != nil {
		s.serverError(w, err)
		return
	}
	accepting := true
	if body.AcceptingJobs != nil {
		accepting = *body.AcceptingJobs
	}
	if len(urls) > 12 || len(styles) > 12 ||
		utf8.RuneCountInString(body.Bio) > 1000 ||
		utf8.RuneCountInString(body.RateNote) > 200 ||
		(body.TurnaroundDays != nil &&
			(*body.TurnaroundDays < 1 || *body.TurnaroundDays > 365)) {
		invalid()
		return
	}
	// Profil kosong tidak mengaktifkan capability (audit Area C):
	// save pertama wajib isi nyata; profil yang sudah ada boleh
	// dikosongkan pemiliknya.
	if len(styles) == 0 && body.Bio == "" && body.RateNote == "" &&
		len(packages) == 0 && len(urls) == 0 {
		var exists bool
		if err := s.pool.QueryRow(r.Context(),
			`SELECT EXISTS (SELECT 1 FROM illustrator_profiles WHERE user_id = $1)`,
			u.ID).Scan(&exists); err != nil {
			s.serverError(w, err)
			return
		}
		if !exists {
			writeError(w, http.StatusBadRequest, "empty_profile")
			return
		}
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	p, err := scanIllustratorProfile(tx.QueryRow(r.Context(),
		`INSERT INTO illustrator_profiles
		   (user_id, portfolio_urls, styles, bio, rate_note,
		    accepting_jobs, turnaround_days, packages, available_from,
		    weekly_hours)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
		 ON CONFLICT (user_id) DO UPDATE
		   SET portfolio_urls = EXCLUDED.portfolio_urls,
		       styles = EXCLUDED.styles,
		       bio = EXCLUDED.bio,
		       rate_note = EXCLUDED.rate_note,
		       accepting_jobs = EXCLUDED.accepting_jobs,
		       turnaround_days = EXCLUDED.turnaround_days,
		       packages = EXCLUDED.packages,
		       available_from = EXCLUDED.available_from,
		       weekly_hours = EXCLUDED.weekly_hours,
		       updated_at = now()
		 RETURNING `+illustratorProfileCols,
		u.ID, []string{}, styles, body.Bio, body.RateNote, accepting,
		body.TurnaroundDays, packagesRaw,
		availabilityDate(body.AvailableFrom), body.WeeklyHours))
	if err != nil {
		s.serverError(w, err)
		return
	}
	// URL portofolio lama disatukan ke galeri sebagai pribadi
	// (000088): tidak pernah tampil publik tanpa pilihan pemilik.
	for i, link := range urls {
		if _, err := tx.Exec(r.Context(),
			`INSERT INTO illustrator_portfolio
			   (user_id, title, image_url, description, visibility)
			 SELECT $1, $2, $3, '', 'private'
			  WHERE NOT EXISTS (
			    SELECT 1 FROM illustrator_portfolio
			     WHERE user_id = $1 AND image_url = $3)`,
			u.ID, "Karya "+strconv.Itoa(i+1), link); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if _, err := tx.Exec(r.Context(),
		`INSERT INTO user_capabilities (user_id, capability, bio)
		 VALUES ($1, 'illustrator', $2)
		 ON CONFLICT (user_id, capability) DO NOTHING`,
		u.ID, body.Bio); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"profile": p})
}

// --- Cover jobs & bids --------------------------------------------------------

type coverNovelRef struct {
	novelRef
	CoverURL *string `json:"cover_url"`
}

type coverJob struct {
	ID          string        `json:"id"`
	Writer      partyRef      `json:"writer"`
	Novel       coverNovelRef `json:"novel"`
	Brief       string        `json:"brief"`
	StyleNotes  string        `json:"style_notes"`
	BudgetCoins int           `json:"budget_coins"`
	// DeadlineDays/RevisionsIncluded are the writer's stated terms
	// (000033); deadline_days is copied onto the contract as an
	// absolute deadline_at when a bid is accepted.
	DeadlineDays      *int      `json:"deadline_days"`
	RevisionsIncluded int       `json:"revisions_included"`
	Status            string    `json:"status"`
	BidCount          int64     `json:"bid_count"`
	PendingBidCount   int64     `json:"pending_bid_count"`
	CreatedAt         time.Time `json:"created_at"`
}

// bid_count counts ALL bids ever received (like audiobook
// application_count), so it does not drop when a bid is accepted.
// pending_bid_count is the awaiting-decision subset the writer
// Penawaran badge must sum — summing bid_count kept counting
// accepted/rejected/withdrawn bids forever.
const coverJobSelect = `
SELECT j.id::text, j.writer_id::text, w.display_name,
       n.id::text, n.slug, n.title, n.language, n.cover_url,
       j.brief, j.style_notes, j.budget_coins,
       j.deadline_days, j.revisions_included, j.status,
       (SELECT COUNT(*) FROM cover_bids b WHERE b.job_id = j.id),
       (SELECT COUNT(*) FROM cover_bids b
         WHERE b.job_id = j.id AND b.status = 'pending'),
       j.created_at
  FROM cover_jobs j
  JOIN users w ON w.id = j.writer_id
  JOIN novels n ON n.id = j.novel_id`

func scanCoverJob(row pgx.Row) (coverJob, error) {
	var j coverJob
	err := row.Scan(&j.ID, &j.Writer.ID, &j.Writer.DisplayName,
		&j.Novel.ID, &j.Novel.Slug, &j.Novel.Title, &j.Novel.Language,
		&j.Novel.CoverURL, &j.Brief, &j.StyleNotes, &j.BudgetCoins,
		&j.DeadlineDays, &j.RevisionsIncluded,
		&j.Status, &j.BidCount, &j.PendingBidCount, &j.CreatedAt)
	return j, err
}

func (s *server) loadCoverJob(w http.ResponseWriter, r *http.Request, id string) (coverJob, bool) {
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "job_not_found")
		return coverJob{}, false
	}
	j, err := scanCoverJob(s.pool.QueryRow(r.Context(),
		coverJobSelect+" WHERE j.id = $1", id))
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "job_not_found")
		return coverJob{}, false
	}
	if err != nil {
		s.serverError(w, err)
		return coverJob{}, false
	}
	return j, true
}

type createCoverJobBody struct {
	NovelSlug         string `json:"novel_slug"`
	Brief             string `json:"brief"`
	StyleNotes        string `json:"style_notes"`
	BudgetCoins       int    `json:"budget_coins"`
	DeadlineDays      *int   `json:"deadline_days"`
	RevisionsIncluded *int   `json:"revisions_included"`
}

// createCoverJob posts a cover commission for the writer's own novel
// (staff may post for any). No coins move yet: escrow is held when a
// bid is accepted, at the bid's price.
func (s *server) createCoverJob(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body createCoverJobBody
	if !decodeStrict(w, r, &body, 16384, false) {
		return
	}
	body.Brief = strings.TrimSpace(body.Brief)
	body.StyleNotes = strings.TrimSpace(body.StyleNotes)
	if (body.DeadlineDays != nil &&
		(*body.DeadlineDays < 1 || *body.DeadlineDays > 365)) ||
		(body.RevisionsIncluded != nil &&
			(*body.RevisionsIncluded < 0 || *body.RevisionsIncluded > 20)) ||
		body.BudgetCoins < 1 || body.BudgetCoins > 1000000 ||
		utf8.RuneCountInString(body.Brief) > 5000 ||
		utf8.RuneCountInString(body.StyleNotes) > 2000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	var novelID, authorID string
	err := s.pool.QueryRow(r.Context(),
		`SELECT id::text, author_id::text FROM novels WHERE slug = $1`,
		body.NovelSlug).Scan(&novelID, &authorID)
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
	var jobID string
	revisions := 2
	if body.RevisionsIncluded != nil {
		revisions = *body.RevisionsIncluded
	}
	err = s.pool.QueryRow(r.Context(),
		`INSERT INTO cover_jobs (writer_id, novel_id, brief, style_notes, budget_coins,
		                         deadline_days, revisions_included)
		 VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id::text`,
		authorID, novelID, body.Brief, body.StyleNotes, body.BudgetCoins,
		body.DeadlineDays, revisions).Scan(&jobID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	j, ok := s.loadCoverJob(w, r, jobID)
	if !ok {
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"job": j})
}

// listCoverJobs returns open cover jobs, or with ?mine=1 the caller's
// own jobs in any status.
func (s *server) listCoverJobs(w http.ResponseWriter, r *http.Request) {
	u, signedIn := userFromContext(r.Context())
	limit, offset, ok := parseLimitOffset(w, r, 100, 100)
	if !ok {
		return
	}
	where := ""
	var args []any
	switch r.URL.Query().Get("mine") {
	case "", "0", "false":
		where += " WHERE j.status = 'open'"
	case "1", "true":
		if !signedIn {
			writeError(w, http.StatusUnauthorized, "unauthorized")
			return
		}
		where += " WHERE j.writer_id = $1"
		args = append(args, u.ID)
	default:
		writeError(w, http.StatusBadRequest, "invalid_query")
		return
	}
	if language := r.URL.Query().Get("language"); language != "" {
		args = append(args, language)
		where += " AND n.language = $" + strconv.Itoa(len(args))
	}
	var total int64
	if err := s.pool.QueryRow(r.Context(),
		"SELECT COUNT(*) FROM cover_jobs j JOIN novels n ON n.id = j.novel_id"+where,
		args...).Scan(&total); err != nil {
		s.serverError(w, err)
		return
	}
	query := coverJobSelect + where +
		" ORDER BY j.created_at DESC LIMIT $" + strconv.Itoa(len(args)+1) +
		" OFFSET $" + strconv.Itoa(len(args)+2)
	args = append(args, limit, offset)
	rows, err := s.pool.Query(r.Context(), query, args...)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	jobs := []coverJob{}
	for rows.Next() {
		j, err := scanCoverJob(rows)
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
	writeJSON(w, http.StatusOK, map[string]any{
		"jobs": jobs, "total": total, "limit": limit, "offset": offset,
	})
}

type coverBid struct {
	ID         string    `json:"id"`
	Bidder     partyRef  `json:"bidder"`
	PriceCoins int       `json:"price_coins"`
	Message    string    `json:"message"`
	Status     string    `json:"status"`
	CreatedAt  time.Time `json:"created_at"`
}

const coverBidSelect = `
SELECT b.id::text, b.bidder_id::text, u.display_name,
       b.price_coins, b.message, b.status, b.created_at
  FROM cover_bids b
  JOIN users u ON u.id = b.bidder_id`

func scanCoverBid(row pgx.Row) (coverBid, error) {
	var b coverBid
	err := row.Scan(&b.ID, &b.Bidder.ID, &b.Bidder.DisplayName,
		&b.PriceCoins, &b.Message, &b.Status, &b.CreatedAt)
	return b, err
}

// myCoverBids: illustrator's own offers for Statistik Tawaran &
// Penerimaan Job (status + novel + decision time).
func (s *server) myCoverBids(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	limit, offset, ok := parseLimitOffset(w, r, 100, 500)
	if !ok {
		return
	}
	var total int64
	var pendingTotal int64
	if err := s.pool.QueryRow(r.Context(), `
		SELECT COUNT(*), COUNT(*) FILTER (WHERE status = 'pending')
		  FROM cover_bids WHERE bidder_id = $1`, u.ID).
		Scan(&total, &pendingTotal); err != nil {
		s.serverError(w, err)
		return
	}
	rows, err := s.pool.Query(r.Context(), `
		SELECT b.id::text, b.job_id::text, b.price_coins, b.status,
		       b.created_at, b.updated_at,
		       n.id::text, n.slug, n.title, n.language, n.cover_url
		  FROM cover_bids b
		  JOIN cover_jobs j ON j.id = b.job_id
		  JOIN novels n ON n.id = j.novel_id
		 WHERE b.bidder_id = $1
		 ORDER BY b.created_at DESC LIMIT $2 OFFSET $3`, u.ID, limit, offset)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	type offer struct {
		ID         string        `json:"id"`
		JobID      string        `json:"job_id"`
		PriceCoins int           `json:"price_coins"`
		Status     string        `json:"status"`
		CreatedAt  time.Time     `json:"created_at"`
		UpdatedAt  time.Time     `json:"updated_at"`
		Novel      coverNovelRef `json:"novel"`
	}
	offers := []offer{}
	for rows.Next() {
		var o offer
		if err := rows.Scan(&o.ID, &o.JobID, &o.PriceCoins, &o.Status, &o.CreatedAt, &o.UpdatedAt, &o.Novel.ID, &o.Novel.Slug, &o.Novel.Title, &o.Novel.Language, &o.Novel.CoverURL); err != nil {
			s.serverError(w, err)
			return
		}
		offers = append(offers, o)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"offers": offers, "total": total, "pending_total": pendingTotal,
		"limit": limit, "offset": offset,
	})
}

// getCoverJob: any authenticated user may view the job; bids are
// private (writer sees all, a bidder only their own, everyone else an
// empty list).
func (s *server) getCoverJob(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	j, ok := s.loadCoverJob(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	rows, err := s.pool.Query(r.Context(),
		coverBidSelect+`
		 WHERE b.job_id = $1 AND ($2 OR b.bidder_id = $3)
		 ORDER BY b.created_at ASC`,
		j.ID, j.Writer.ID == u.ID, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	bids := []coverBid{}
	for rows.Next() {
		b, err := scanCoverBid(rows)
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

type createCoverBidBody struct {
	PriceCoins int    `json:"price_coins"`
	Message    string `json:"message"`
}

// createCoverBid: illustrator capability required (saving an
// illustrator profile grants it), one pending bid per illustrator.
// price_coins is the TOTAL price for the finished cover; it may differ
// from the writer's budget — the writer picks.
func (s *server) createCoverBid(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body createCoverBidBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	body.Message = strings.TrimSpace(body.Message)
	if body.PriceCoins < 1 || body.PriceCoins > 1000000 ||
		utf8.RuneCountInString(body.Message) > 2000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	j, ok := s.loadCoverJob(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	if j.Writer.ID == u.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if err := s.ensureCapability(r.Context(), u.ID, "illustrator"); err != nil {
		s.serverError(w, err)
		return
	}
	if j.Status != "open" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	if !s.enforceCreatorRate(w, r, u.ID, "ilustrator", int64(body.PriceCoins), 0) {
		return
	}
	var bidID string
	err := s.pool.QueryRow(r.Context(),
		`INSERT INTO cover_bids (job_id, bidder_id, price_coins, message)
		 SELECT $1, $2, $3, $4
		  WHERE EXISTS (SELECT 1 FROM cover_jobs
		                 WHERE id = $1 AND status = 'open')
		 RETURNING id::text`,
		j.ID, u.ID, body.PriceCoins, body.Message).Scan(&bidID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	if isUniqueViolation(err) {
		writeError(w, http.StatusConflict, "already_applied")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	b, err := scanCoverBid(s.pool.QueryRow(r.Context(),
		coverBidSelect+" WHERE b.id = $1", bidID))
	if err != nil {
		s.serverError(w, err)
		return
	}
	s.notify(r.Context(), j.Writer.ID, u.ID, "bid_new", "cover",
		"/studio/writer?tab=offers&part=cover&job="+j.ID, map[string]any{
			"actor_name": u.DisplayName, "novel_title": j.Novel.Title,
		})
	writeJSON(w, http.StatusCreated, map[string]any{"bid": b})
}

// --- Cover contracts -----------------------------------------------------------

type coverContract struct {
	ID          string        `json:"id"`
	JobID       string        `json:"job_id"`
	Writer      partyRef      `json:"writer"`
	Illustrator partyRef      `json:"illustrator"`
	Novel       coverNovelRef `json:"novel"`
	PriceCoins  int           `json:"price_coins"`
	Escrow      escrowView    `json:"escrow"`
	// PlatformFeePercent is snapshotted at bid-accept time
	// (000022): existing contracts keep their agreed fee.
	PlatformFeePercent int    `json:"platform_fee_percent"`
	Status             string `json:"status"`
	// Brief/StyleNotes come from the originating job so the
	// illustrator workroom shows what was asked without a second
	// fetch. DeadlineAt/RevisionsIncluded/RevisionCount/RejectReason
	// are the contract terms + latest revision state (000033).
	Brief             string     `json:"brief"`
	StyleNotes        string     `json:"style_notes"`
	DeadlineAt        *time.Time `json:"deadline_at"`
	RevisionsIncluded int        `json:"revisions_included"`
	RevisionCount     int        `json:"revision_count"`
	RejectReason      string     `json:"reject_reason"`
	// DeliveredCoverURL is the FINAL cover URL. It is hidden from
	// the writer until the delivery is accepted (status completed)
	// so an unpaid cover cannot simply be taken and used; before
	// acceptance the writer gets DeliveredCoverPreviewURL, a
	// watermarked/downscaled preview endpoint (auth required —
	// frontend must fetch it with the Authorization header and
	// render via blob URL, a bare <img src> will 401).
	DeliveredCoverURL        *string   `json:"delivered_cover_url"`
	DeliveredCoverPreviewURL *string   `json:"delivered_cover_preview_url"`
	CoverPreviewWatermarked  bool      `json:"cover_preview_watermarked"`
	CreatedAt                time.Time `json:"created_at"`
	// Sketch is the sketch-stage delivery (000055), nil until the
	// illustrator submits one. Sketch approval releases 30% escrow.
	Sketch *coverSketch `json:"sketch,omitempty"`
}

// redactCoverForViewer hides the final delivered URL from the
// writer until acceptance and points them at the preview endpoint.
// The illustrator always sees their own delivery.
func redactCoverForViewer(c *coverContract, viewerID string) {
	if c.DeliveredCoverURL == nil || c.Status == "completed" {
		return
	}
	preview := "/api/v1/cover-contracts/" + c.ID + "/preview"
	c.DeliveredCoverPreviewURL = &preview
	c.CoverPreviewWatermarked = true
	if viewerID == c.Writer.ID && viewerID != c.Illustrator.ID {
		c.DeliveredCoverURL = nil
	}
}

const coverContractSelect = `
SELECT c.id::text, c.job_id::text,
       c.writer_id::text, w.display_name,
       c.illustrator_id::text, i.display_name,
       n.id::text, n.slug, n.title, n.language, n.cover_url,
       c.price_coins, c.escrow_total, c.escrow_released, c.escrow_refunded,
       c.platform_fee_percent,
       c.status, c.delivered_cover_url, c.created_at,
       j.brief, j.style_notes, c.deadline_at,
       c.revisions_included, c.revision_count, c.reject_reason
  FROM cover_contracts c
  JOIN users w ON w.id = c.writer_id
  JOIN users i ON i.id = c.illustrator_id
  JOIN novels n ON n.id = c.novel_id
  JOIN cover_jobs j ON j.id = c.job_id`

func scanCoverContract(row pgx.Row) (coverContract, error) {
	var c coverContract
	err := row.Scan(&c.ID, &c.JobID,
		&c.Writer.ID, &c.Writer.DisplayName,
		&c.Illustrator.ID, &c.Illustrator.DisplayName,
		&c.Novel.ID, &c.Novel.Slug, &c.Novel.Title, &c.Novel.Language,
		&c.Novel.CoverURL, &c.PriceCoins,
		&c.Escrow.Total, &c.Escrow.Released, &c.Escrow.Refunded,
		&c.PlatformFeePercent,
		&c.Status, &c.DeliveredCoverURL, &c.CreatedAt,
		&c.Brief, &c.StyleNotes, &c.DeadlineAt,
		&c.RevisionsIncluded, &c.RevisionCount, &c.RejectReason)
	if err == nil {
		c.Escrow.Held = c.Escrow.Total - c.Escrow.Released - c.Escrow.Refunded
	}
	return c, err
}

// loadCoverContract fetches a contract and enforces party privacy:
// only the writer or the illustrator may see/act on it.
func (s *server) loadCoverContract(w http.ResponseWriter, r *http.Request, id string) (coverContract, bool) {
	u, _ := userFromContext(r.Context())
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "contract_not_found")
		return coverContract{}, false
	}
	c, err := scanCoverContract(s.pool.QueryRow(r.Context(),
		coverContractSelect+" WHERE c.id = $1", id))
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "contract_not_found")
		return coverContract{}, false
	}
	if err != nil {
		s.serverError(w, err)
		return coverContract{}, false
	}
	if c.Writer.ID != u.ID && c.Illustrator.ID != u.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return coverContract{}, false
	}
	redactCoverForViewer(&c, u.ID)
	c.Sketch = s.loadCoverSketch(r, c, u.ID)
	return c, true
}

// acceptCoverBid hires one illustrator: in ONE transaction the bid is
// accepted, other pending bids are rejected, the job is filled, the
// contract is created, and the full bid price is held in escrow from
// the writer's balance. If the writer cannot cover the escrow, the
// whole thing rolls back — no contract, job still open, bid pending.
func (s *server) acceptCoverBid(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body struct{}
	if !decodeStrict(w, r, &body, 1024, true) {
		return
	}
	jobID, bidID := chi.URLParam(r, "id"), chi.URLParam(r, "bidId")
	if !uuidRe.MatchString(jobID) {
		writeError(w, http.StatusNotFound, "job_not_found")
		return
	}
	if !uuidRe.MatchString(bidID) {
		writeError(w, http.StatusNotFound, "bid_not_found")
		return
	}
	ctx := r.Context()
	tx, err := s.sqlDB.BeginTx(ctx, nil)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback() }()

	// Lock the job row: concurrent accepts serialise, the loser sees a
	// filled job instead of double-holding escrow.
	var writerID, novelID, jobStatus string
	var deadlineDays *int
	var revisionsIncluded int
	err = tx.QueryRowContext(ctx,
		`SELECT writer_id::text, novel_id::text, status,
		        deadline_days, revisions_included
		   FROM cover_jobs WHERE id = $1 FOR UPDATE`, jobID).
		Scan(&writerID, &novelID, &jobStatus, &deadlineDays, &revisionsIncluded)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "job_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if writerID != u.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if jobStatus != "open" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	var bidderID, bidStatus string
	var priceCoins int
	err = tx.QueryRowContext(ctx,
		`SELECT bidder_id::text, price_coins, status FROM cover_bids
		  WHERE id = $1 AND job_id = $2 FOR UPDATE`, bidID, jobID).
		Scan(&bidderID, &priceCoins, &bidStatus)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "bid_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if bidStatus != "pending" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	var contractID string
	err = tx.QueryRowContext(ctx,
		`INSERT INTO cover_contracts
		   (job_id, writer_id, illustrator_id, novel_id, price_coins, escrow_total,
		    platform_fee_percent, revisions_included, deadline_at)
		 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,
		         CASE WHEN $9::int IS NULL THEN NULL
		              ELSE now() + make_interval(days => $9::int) END)
		 RETURNING id::text`,
		jobID, writerID, bidderID, novelID, priceCoins,
		int64(priceCoins), feePercentTx(r.Context(), tx), revisionsIncluded,
		deadlineDays).Scan(&contractID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if _, _, err := coins.GrantCoinsTx(ctx, tx, coins.Grant{
		UserID:         writerID,
		Amount:         -int64(priceCoins),
		Kind:           coins.KindEscrowHold,
		IdempotencyKey: "cover-escrow-hold:" + contractID,
		RefType:        "cover_contract",
		RefID:          contractID,
	}); err != nil {
		if errors.Is(err, coins.ErrInsufficientBalance) {
			writeError(w, http.StatusConflict, "insufficient_balance")
			return
		}
		s.serverError(w, err)
		return
	}
	if _, err := tx.ExecContext(ctx,
		`UPDATE cover_bids SET status='accepted', updated_at=now() WHERE id=$1`,
		bidID); err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.ExecContext(ctx,
		`UPDATE cover_bids SET status='rejected', updated_at=now()
		  WHERE job_id=$1 AND status='pending'`, jobID); err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.ExecContext(ctx,
		`UPDATE cover_jobs SET status='filled', updated_at=now() WHERE id=$1`,
		jobID); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(); err != nil {
		s.serverError(w, err)
		return
	}
	c, ok := s.loadCoverContract(w, r, contractID)
	if !ok {
		return
	}
	s.notify(r.Context(), bidderID, u.ID, "contract_started",
		"cover", "/studio/illustrator", map[string]any{
			"actor_name": u.DisplayName, "novel_title": c.Novel.Title,
		})
	writeJSON(w, http.StatusCreated, map[string]any{"contract": c})
}

// myCoverContracts lists cover contracts where the caller is the
// writer or the illustrator.
func (s *server) myCoverContracts(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	rows, err := s.pool.Query(r.Context(),
		coverContractSelect+`
		 WHERE c.writer_id = $1 OR c.illustrator_id = $1
		 ORDER BY c.created_at DESC LIMIT 100`, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	contracts := []coverContract{}
	for rows.Next() {
		c, err := scanCoverContract(rows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		redactCoverForViewer(&c, u.ID)
		c.Sketch = s.loadCoverSketch(r, c, u.ID)
		contracts = append(contracts, c)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"contracts": contracts})
}

type deliverCoverBody struct {
	CoverURL string `json:"cover_url"`
}

// deliverCover: the illustrator uploads/submits the cover image for
// writer review. Allowed from active, and again from delivered to
// replace a delivery the writer has not reviewed yet (a revision
// redelivery after reject also lands here, from active). The final
// URL stays hidden from the writer until acceptance
// (redactCoverForViewer + watermarked preview).
func (s *server) deliverCover(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body deliverCoverBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	body.CoverURL = strings.TrimSpace(body.CoverURL)
	if !validHTTPSURL(body.CoverURL) && !validCoverURL(body.CoverURL) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	c, ok := s.loadCoverContract(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	if c.Illustrator.ID != u.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if c.Status != "active" && c.Status != "delivered" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	// A submitted sketch must be approved before the final goes in;
	// illustrators who skip the sketch stage deliver directly.
	if c.Sketch != nil && c.Sketch.Status != "approved" {
		writeError(w, http.StatusConflict, "sketch_not_approved")
		return
	}
	tag, err := s.pool.Exec(r.Context(),
		`UPDATE cover_contracts
		    SET delivered_cover_url = $2, status = 'delivered',
		        updated_at = now()
		  WHERE id = $1 AND status IN ('active', 'delivered')`,
		c.ID, body.CoverURL)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	c.DeliveredCoverURL = &body.CoverURL
	c.Status = "delivered"
	s.notify(r.Context(), c.Writer.ID, u.ID, "cover_delivered", "cover",
		"/studio/writer?tab=offers&part=cover&contract="+c.ID, map[string]any{
			"actor_name": u.DisplayName, "novel_title": c.Novel.Title,
		})
	redactCoverForViewer(&c, u.ID)
	writeJSON(w, http.StatusOK, map[string]any{"contract": c})
}

// acceptCoverDelivery: the writer accepts the delivered cover — in one
// transaction the novel's cover_url becomes the delivered URL, escrow
// is released to the illustrator minus the platform fee (fee credited
// to the platform system user, same split math as milestone release:
// illustrator gets floor(total x (100-fee)%), platform the remainder),
// and the contract completes. The fee is the contract's snapshot.
func (s *server) acceptCoverDelivery(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body struct{}
	if !decodeStrict(w, r, &body, 1024, true) {
		return
	}
	c, ok := s.loadCoverContract(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	if c.Writer.ID != u.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	ctx := r.Context()
	tx, err := s.sqlDB.BeginTx(ctx, nil)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback() }()

	// Re-read under lock: status/escrow must be current, and a second
	// accept (double-click / concurrent) sees 'completed', not a
	// second release. Ledger idempotency keys are the second belt.
	var status string
	var deliveredURL sql.NullString
	var escrowTotal, escrowReleased, escrowRefunded int64
	var feePercent int
	err = tx.QueryRowContext(ctx,
		`SELECT status, delivered_cover_url, escrow_total,
		        escrow_released, escrow_refunded, platform_fee_percent
		   FROM cover_contracts WHERE id = $1 FOR UPDATE`, c.ID).
		Scan(&status, &deliveredURL, &escrowTotal, &escrowReleased,
			&escrowRefunded, &feePercent)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if status != "delivered" || !deliveredURL.Valid {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	held := escrowTotal - escrowReleased - escrowRefunded
	if _, err := tx.ExecContext(ctx,
		`UPDATE novels SET cover_url = $2, updated_at = now() WHERE id = $1`,
		c.Novel.ID, deliveredURL.String); err != nil {
		s.serverError(w, err)
		return
	}
	if held > 0 {
		illustratorAmt, feeAmt := splitFee(held, feePercent)
		if err := coins.EscrowReleaseTx(ctx, tx, coins.EscrowRelease{
			RefType: "cover_contract", RefID: c.ID, Gross: held,
			WorkerID: c.Illustrator.ID, WorkerAmt: illustratorAmt,
			FeeAmt:    feeAmt,
			WorkerKey: "cover-escrow-release:" + c.ID,
			FeeKey:    "cover-escrow-fee:" + c.ID,
		}); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if _, err := tx.ExecContext(ctx,
		`UPDATE cover_contracts
		    SET escrow_released = escrow_released + $2,
		        status = 'completed', updated_at = now()
		  WHERE id = $1`, c.ID, held); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(); err != nil {
		s.serverError(w, err)
		return
	}
	updated, ok := s.loadCoverContract(w, r, c.ID)
	if !ok {
		return
	}
	s.notify(r.Context(), c.Illustrator.ID, u.ID, "cover_accepted",
		"cover", "/studio/illustrator", map[string]any{
			"actor_name": u.DisplayName, "novel_title": c.Novel.Title,
			"amount": held,
		})
	writeJSON(w, http.StatusOK, map[string]any{"contract": updated})
}

// rejectCoverDelivery: the writer sends the cover back — contract
// returns to active, delivered URL cleared, escrow stays held for the
// redelivery.
func (s *server) rejectCoverDelivery(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body struct {
		Reason string `json:"reason"`
	}
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	body.Reason = strings.TrimSpace(body.Reason)
	if n := utf8.RuneCountInString(body.Reason); n < 3 || n > 1000 {
		writeError(w, http.StatusBadRequest, "reject_reason_required")
		return
	}
	c, ok := s.loadCoverContract(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	if c.Writer.ID != u.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	tag, err := s.pool.Exec(r.Context(),
		`UPDATE cover_contracts
		    SET status = 'active', delivered_cover_url = NULL,
		        reject_reason = $2, revision_count = revision_count + 1,
		        updated_at = now()
		  WHERE id = $1 AND status = 'delivered'
		    AND revision_count < revisions_included`, c.ID, body.Reason)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	c.Status = "active"
	c.DeliveredCoverURL = nil
	c.RejectReason = body.Reason
	c.RevisionCount++
	s.notify(r.Context(), c.Illustrator.ID, u.ID,
		"cover_revision_requested", "cover", "/studio/illustrator",
		map[string]any{
			"actor_name": u.DisplayName, "novel_title": c.Novel.Title,
		})
	writeJSON(w, http.StatusOK, map[string]any{"contract": c})
}

// cancelCoverContract: either party may cancel before the delivery is
// accepted (active or delivered); held escrow is refunded to the
// writer in the same transaction.
func (s *server) cancelCoverContract(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body struct{}
	if !decodeStrict(w, r, &body, 1024, true) {
		return
	}
	c, ok := s.loadCoverContract(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	ctx := r.Context()
	tx, err := s.sqlDB.BeginTx(ctx, nil)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback() }()
	var status string
	var escrowTotal, escrowReleased, escrowRefunded int64
	err = tx.QueryRowContext(ctx,
		`SELECT status, escrow_total, escrow_released, escrow_refunded
		   FROM cover_contracts WHERE id = $1 FOR UPDATE`, c.ID).
		Scan(&status, &escrowTotal, &escrowReleased, &escrowRefunded)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if status != "active" && status != "delivered" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	// The writer may not cancel after delivery and reclaim escrow
	// while keeping the delivered cover: accept or reject first.
	// The illustrator may still walk away.
	if status == "delivered" && u.ID == c.Writer.ID {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	held := escrowTotal - escrowReleased - escrowRefunded
	if held > 0 {
		if err := coins.EscrowRefundTx(ctx, tx, coins.EscrowRefund{
			RefType: "cover_contract", RefID: c.ID,
			EmployerID: c.Writer.ID, Amount: held,
			Key: "cover-escrow-refund:" + c.ID,
		}); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if _, err := tx.ExecContext(ctx,
		`UPDATE cover_contracts
		    SET escrow_refunded = escrow_refunded + $2,
		        status = 'cancelled', updated_at = now()
		  WHERE id = $1`, c.ID, held); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(); err != nil {
		s.serverError(w, err)
		return
	}
	updated, ok := s.loadCoverContract(w, r, c.ID)
	if !ok {
		return
	}
	other := c.Illustrator.ID
	href := "/studio/illustrator"
	if u.ID == c.Illustrator.ID {
		other = c.Writer.ID
		href = "/studio/writer?tab=offers&part=cover&contract=" + c.ID
	}
	s.notify(r.Context(), other, u.ID, "contract_cancelled",
		"cover", href, map[string]any{
			"actor_name": u.DisplayName, "novel_title": c.Novel.Title,
		})
	writeJSON(w, http.StatusOK, map[string]any{"contract": updated})
}

// cancelCoverJob: the writer withdraws an open cover job (no escrow
// exists until a bid is accepted). Pending bids are rejected with it.
func (s *server) cancelCoverJob(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body struct{}
	if !decodeStrict(w, r, &body, 1024, true) {
		return
	}
	j, ok := s.loadCoverJob(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	if j.Writer.ID != u.ID && !isAdmin(u) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	tag, err := tx.Exec(r.Context(),
		`UPDATE cover_jobs SET status='cancelled', updated_at=now()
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
		`UPDATE cover_bids SET status='rejected', updated_at=now()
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

// --- Delivered-cover preview (unpaid protection) ----------------------------
//
// Before acceptance the writer never receives the final cover URL
// (see redactCoverForViewer). This endpoint serves a downscaled,
// diagonally banded (watermarked) rendering instead, party-only and
// no-store, so the writer can judge the work without being able to
// lift a usable final file. Only locally uploaded deliveries
// (/uploads/covers/<random>.jpg|png, via POST /author/cover-upload)
// can be processed with the stdlib image codecs; external-URL or
// webp deliveries answer 403 cover_preview_unavailable and the
// illustrator should redeliver via upload. After acceptance the
// endpoint serves/redirects to the final cover.
func (s *server) coverPreview(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "contract_not_found")
		return
	}
	var writerID, illustratorID, status string
	var deliveredURL *string
	sketchStage := r.URL.Query().Get("stage") == "sketch"
	err := s.pool.QueryRow(r.Context(),
		`SELECT writer_id::text, illustrator_id::text, status,
		        delivered_cover_url
		   FROM cover_contracts WHERE id = $1`, id).
		Scan(&writerID, &illustratorID, &status, &deliveredURL)
	if err == nil && sketchStage {
		// Sketch preview: same watermark rules, sketch file instead.
		var sketchURL string
		serr := s.pool.QueryRow(r.Context(),
			`SELECT cover_url FROM cover_sketch_deliveries
			  WHERE contract_id = $1`, id).Scan(&sketchURL)
		if serr != nil {
			writeError(w, http.StatusNotFound, "sketch_not_found")
			return
		}
		deliveredURL = &sketchURL
		if status == "completed" {
			status = "active" // sketch stays watermarked for the writer
		}
	}
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "contract_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if u.ID != writerID && u.ID != illustratorID && !isAdmin(u) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if deliveredURL == nil || *deliveredURL == "" {
		writeError(w, http.StatusNotFound, "cover_not_delivered")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if status == "completed" {
		// Paid: the final cover is the writer's to use.
		if name, isLocal := localCoverName(*deliveredURL); isLocal {
			data, err := os.ReadFile(filepath.Join(s.coversDir(), name))
			if err != nil {
				writeError(w, http.StatusNotFound, "not_found")
				return
			}
			w.Header().Set("Content-Type", http.DetectContentType(data))
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write(data)
			return
		}
		http.Redirect(w, r, *deliveredURL, http.StatusFound)
		return
	}
	// Pratinjau watermark hanya bisa dari berkas lokal;
	// cover URL media R2 / eksternal sama seperti webp lama:
	// tidak tersedia untuk di-watermark server.
	name, isLocal := localCoverName(*deliveredURL)
	if !isLocal {
		writeError(w, http.StatusForbidden, "cover_preview_unavailable")
		return
	}
	f, err := os.Open(filepath.Join(s.coversDir(), name))
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found")
		return
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, maxCoverBytes+1))
	if err != nil || len(data) > maxCoverBytes {
		writeError(w, http.StatusForbidden, "cover_preview_unavailable")
		return
	}
	var src image.Image
	switch filepath.Ext(name) {
	case ".jpg":
		src, err = jpeg.Decode(bytes.NewReader(data))
	case ".png":
		src, err = png.Decode(bytes.NewReader(data))
	default:
		err = errors.New("unsupported preview format")
	}
	if err != nil {
		writeError(w, http.StatusForbidden, "cover_preview_unavailable")
		return
	}
	b := src.Bounds()
	if b.Dx()*b.Dy() > 25_000_000 {
		writeError(w, http.StatusForbidden, "cover_preview_unavailable")
		return
	}
	preview := watermarkPreview(src, 240)
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, preview, &jpeg.Options{Quality: 55}); err != nil {
		s.serverError(w, err)
		return
	}
	w.Header().Set("Content-Type", "image/jpeg")
	w.Header().Set("X-Cover-Preview", "watermarked")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(buf.Bytes())
}

// watermarkPreview downscales src to maxWidth (box-averaged, so the
// result is genuinely low-resolution) and overlays translucent
// diagonal bands. The output is recognizable for review but not
// usable as a final cover.
func watermarkPreview(src image.Image, maxWidth int) image.Image {
	b := src.Bounds()
	w, h := b.Dx(), b.Dy()
	if w > maxWidth {
		h = h * maxWidth / w
		if h < 1 {
			h = 1
		}
		w = maxWidth
	}
	out := image.NewRGBA(image.Rect(0, 0, w, h))
	// Box-average downscale (also the blur).
	for y := 0; y < h; y++ {
		y0 := b.Min.Y + y*b.Dy()/h
		y1 := b.Min.Y + (y+1)*b.Dy()/h
		if y1 <= y0 {
			y1 = y0 + 1
		}
		for x := 0; x < w; x++ {
			x0 := b.Min.X + x*b.Dx()/w
			x1 := b.Min.X + (x+1)*b.Dx()/w
			if x1 <= x0 {
				x1 = x0 + 1
			}
			var rSum, gSum, bSum, n uint64
			for yy := y0; yy < y1; yy++ {
				for xx := x0; xx < x1; xx++ {
					r, g, bl, _ := src.At(xx, yy).RGBA()
					rSum += uint64(r >> 8)
					gSum += uint64(g >> 8)
					bSum += uint64(bl >> 8)
					n++
				}
			}
			out.SetRGBA(x, y, color.RGBA{
				R: uint8(rSum / n), G: uint8(gSum / n),
				B: uint8(bSum / n), A: 255,
			})
		}
	}
	// Diagonal watermark bands: alternating dark/light translucent
	// stripes across the whole preview.
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			band := (x + y) % 64
			if band >= 20 {
				continue
			}
			c := out.RGBAAt(x, y)
			if band < 10 {
				// Darken toward black by 45%.
				c.R = uint8(int(c.R) * 55 / 100)
				c.G = uint8(int(c.G) * 55 / 100)
				c.B = uint8(int(c.B) * 55 / 100)
			} else {
				// Lighten toward white by 45%.
				c.R = uint8(int(c.R) + (255-int(c.R))*45/100)
				c.G = uint8(int(c.G) + (255-int(c.G))*45/100)
				c.B = uint8(int(c.B) + (255-int(c.B))*45/100)
			}
			out.SetRGBA(x, y, c)
		}
	}
	return out
}
