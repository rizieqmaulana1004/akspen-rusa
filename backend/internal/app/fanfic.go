package app

// Fanfic licensing (Fase 3 start, Maulana 2026-12-13; adaptation
// concept Rizieq 2026-12-24):
//
//   - Fanfic is an ADAPTATION like any other (comic, audio, film,
//     translation...): the original author takes AT MOST 20% of each
//     fanfic chapter-unlock gross, the platform takes 30%, and the
//     fanfic writer (the adaptation creator) keeps the remainder.
//     The listed author share may be smaller, down to 0 (public
//     license), and whatever split is used must be agreed BEFORE the
//     deal is accepted. The only fanfic-specific difference from
//     other adaptations is discovery: a fanfic is NOT recommended on
//     the original novel's page (enforced in the reader surfaces,
//     not here).
//   - At 20 published chapters the author is offered to open fanfic
//     licensing and sets author_share_percent within 0..20.
//   - A fanfic creator either accepts the listed split immediately
//     or counter-offers a different author share. The original author
//     may accept, reject, or counter; the fanfic author may accept
//     the counter or re-offer. The agreed split is snapshotted onto
//     the fanfic novel, so later license edits never rewrite deals.
//   - A fanfic without an accepted agreement may hold drafts but
//     cannot publish chapters (fanficPublishGateTx, enforced
//     atomically in createChapter/editChapter/bulk).
//   - Fanfic-of-fanfic is not allowed: licensing is granted by the
//     original author only, keeping the rights chain one level deep.
//
// There is no notification backend yet (the bell is an honest empty
// state), so negotiation surfaces as studio lists/badges:
// GET /me/fanfic-offers is the inbox for both sides.

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type fanficLicense struct {
	NovelID            string     `json:"novel_id"`
	Enabled            bool       `json:"enabled"`
	AuthorSharePercent int        `json:"author_share_percent"`
	Terms              string     `json:"terms"`
	PublishedChapters  int64      `json:"published_chapters"`
	Eligible           bool       `json:"eligible"`
	MinChapters        int        `json:"min_chapters"`
	UpdatedAt          *time.Time `json:"updated_at"`
}

// fanficAuthorShareCapPercent is the adaptation cap for fanfic
// (Rizieq 2026-12-24): the original author may take at most 20% of
// gross, the platform takes 30%, the fanfic writer keeps the rest.
// A smaller author share, including 0 (public license), is allowed
// when agreed before acceptance. Deals already ACCEPTED under the
// old cap keep their snapshot (novels.fanfic_author_share_percent /
// fanfic_offers.agreed_author_share_percent) untouched; the cap only
// gates licenses and negotiations from now on.
const fanficAuthorShareCapPercent = 20

// fanficAuthorShareDefaultPercent is the listed split when the
// author never set one: the cap itself.
const fanficAuthorShareDefaultPercent = fanficAuthorShareCapPercent

// validFanficAuthorShare reports whether a proposed original-author
// share fits the adaptation cap: 0..20 (0 = public license).
func validFanficAuthorShare(p *int) bool {
	return p != nil && *p >= 0 && *p <= fanficAuthorShareCapPercent
}

// clampFanficAuthorShare caps a legacy listed share (>20, written
// before the adaptation cap / migration 000094) for NEW deals. It is
// never applied to an already-accepted snapshot.
func clampFanficAuthorShare(percent int) int {
	if percent > fanficAuthorShareCapPercent {
		return fanficAuthorShareCapPercent
	}
	if percent < 0 {
		return 0
	}
	return percent
}

// fanficGateCode is the publish-gate verdict: "" when publishing may
// proceed, otherwise the API error code to answer with.
type fanficGateCode string

const (
	fanficGateOK            fanficGateCode = ""
	fanficGatePending       fanficGateCode = "fanfic_license_pending"
	fanficGateNotEligible   fanficGateCode = "fanfic_not_eligible"
	fanficGateOriginalCount                = `SELECT COUNT(*) FROM chapters c
		          WHERE c.novel_id = n.fanfic_of_novel_id AND c.is_published
		            AND (c.scheduled_at IS NULL OR c.scheduled_at <= now())`
)

// fanficPublishGateTx is the atomic publish gate: inside the caller's
// transaction it locks the novel row and rechecks BOTH the license
// state (fanfic_status must be 'accepted') and the original's
// 20-published-chapter eligibility, so a license revoked / chapters
// unpublished between an earlier unlocked check and the publish
// commit cannot slip a chapter live. Non-fanfic novels always pass.
// Callers must run it in the same tx that flips is_published.
func fanficPublishGateTx(ctx context.Context, tx pgx.Tx, novelID string) (fanficGateCode, error) {
	var isFanfic bool
	var status string
	var origPublished int64
	err := tx.QueryRow(ctx,
		`SELECT n.fanfic_of_novel_id IS NOT NULL, n.fanfic_status,
		        (`+fanficGateOriginalCount+`)
		   FROM novels n WHERE n.id = $1 FOR UPDATE OF n`, novelID).
		Scan(&isFanfic, &status, &origPublished)
	if errors.Is(err, pgx.ErrNoRows) {
		return fanficGateOK, nil
	}
	if err != nil {
		return fanficGateOK, err
	}
	return fanficGateVerdict(isFanfic, status, origPublished), nil
}

// fanficPublishGateSQLTx is fanficPublishGateTx for database/sql
// transactions (marketplace money paths run on sqlDB).
func fanficPublishGateSQLTx(ctx context.Context, tx *sql.Tx, novelID string) (fanficGateCode, error) {
	var isFanfic bool
	var status string
	var origPublished int64
	err := tx.QueryRowContext(ctx,
		`SELECT n.fanfic_of_novel_id IS NOT NULL, n.fanfic_status,
		        (`+fanficGateOriginalCount+`)
		   FROM novels n WHERE n.id = $1 FOR UPDATE OF n`, novelID).
		Scan(&isFanfic, &status, &origPublished)
	if errors.Is(err, sql.ErrNoRows) {
		return fanficGateOK, nil
	}
	if err != nil {
		return fanficGateOK, err
	}
	return fanficGateVerdict(isFanfic, status, origPublished), nil
}

func fanficGateVerdict(isFanfic bool, status string, origPublished int64) fanficGateCode {
	if !isFanfic {
		return fanficGateOK
	}
	if status != "accepted" {
		return fanficGatePending
	}
	if origPublished < fanficLicenseMinChapters {
		return fanficGateNotEligible
	}
	return fanficGateOK
}

// writeFanficGateError answers a blocked publish gate.
func writeFanficGateError(w http.ResponseWriter, code fanficGateCode) {
	writeError(w, http.StatusForbidden, string(code))
}

// fanficEarningGuard wraps the coin endpoints that can pay a fanfic
// author or a reader (chapter unlock, reading heartbeat/complete).
// internal/coins already hides unaccepted fanfics from the public,
// but it exempts the ORIGINAL author (they may preview the fanfic) —
// and that exemption let the original author unlock a locked chapter
// of an unapproved fanfic and pay its writer, or farm read rewards
// on it. An unapproved fanfic earns nothing from anyone: only its
// own author (no-charge self access) and staff pass this guard.
func (s *server) fanficEarningGuard(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u, ok := userFromContext(r.Context())
		if !ok || isAdmin(u) {
			next.ServeHTTP(w, r)
			return
		}
		chapterID := chi.URLParam(r, "id")
		if chapterID == "" && r.Body != nil {
			// heartbeat carries chapter_id, complete carries
			// session_id; peek without consuming the body.
			raw, err := io.ReadAll(io.LimitReader(r.Body, 8192))
			if err != nil {
				writeError(w, http.StatusBadRequest, "invalid_body")
				return
			}
			r.Body = io.NopCloser(bytes.NewReader(raw))
			var peek struct {
				ChapterID string `json:"chapter_id"`
				SessionID string `json:"session_id"`
			}
			_ = json.Unmarshal(raw, &peek)
			chapterID = peek.ChapterID
			if chapterID == "" && peek.SessionID != "" {
				_ = s.pool.QueryRow(r.Context(),
					`SELECT chapter_id::text FROM reading_sessions
					  WHERE id = $1 AND user_id = $2`,
					peek.SessionID, u.ID).Scan(&chapterID)
			}
		}
		if chapterID == "" {
			// Nothing identifiable: the coin handler itself will
			// reject the malformed request.
			next.ServeHTTP(w, r)
			return
		}
		var blocked, adultBlocked bool
		err := s.pool.QueryRow(r.Context(),
			`SELECT n.fanfic_of_novel_id IS NOT NULL
			        AND n.fanfic_status <> 'accepted'
			        AND n.author_id <> $2,
		        n.author_id <> $2 AND `+adultNovelPredicate+`
			   FROM chapters c JOIN novels n ON n.id = c.novel_id
			  WHERE c.id = $1`, chapterID, u.ID).Scan(&blocked, &adultBlocked)
		if err != nil {
			// Unknown/malformed chapter: let the coin handler
			// answer its usual 404 (no existence oracle here).
			next.ServeHTTP(w, r)
			return
		}
		if blocked {
			writeError(w, http.StatusForbidden, "fanfic_license_pending")
			return
		}
		if adultBlocked && !u.ShowAdultContent {
			writeError(w, http.StatusForbidden, "adult_content_hidden")
			return
		}
		next.ServeHTTP(w, r)
	})
}

// ownNovelForFanfic resolves slug + ownership for license settings.
func (s *server) ownNovelForFanfic(w http.ResponseWriter, r *http.Request, u user, slug string) (novelID string, ok bool) {
	var authorID string
	err := s.pool.QueryRow(r.Context(),
		`SELECT id::text, author_id::text FROM novels WHERE slug = $1`, slug).
		Scan(&novelID, &authorID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return "", false
	}
	if err != nil {
		s.serverError(w, err)
		return "", false
	}
	if authorID != u.ID && !isAdmin(u) {
		writeError(w, http.StatusForbidden, "forbidden")
		return "", false
	}
	return novelID, true
}

func (s *server) loadFanficLicense(ctx context.Context, novelID string) (fanficLicense, error) {
	lic := fanficLicense{
		NovelID: novelID, AuthorSharePercent: 20,
		MinChapters: fanficLicenseMinChapters,
	}
	err := s.pool.QueryRow(ctx,
		`SELECT COALESCE(fl.enabled, false),
		        COALESCE(fl.author_share_percent, 20),
		        COALESCE(fl.terms, ''), fl.updated_at,
		        (SELECT COUNT(*) FROM chapters c
		          WHERE c.novel_id = n.id AND c.is_published
		            AND (c.scheduled_at IS NULL OR c.scheduled_at <= now()))
		   FROM novels n
		   LEFT JOIN fanfic_licenses fl ON fl.novel_id = n.id
		  WHERE n.id = $1`, novelID).
		Scan(&lic.Enabled, &lic.AuthorSharePercent, &lic.Terms,
			&lic.UpdatedAt, &lic.PublishedChapters)
	if err != nil {
		return lic, err
	}
	lic.Eligible = lic.PublishedChapters >= fanficLicenseMinChapters
	return lic, nil
}

func (s *server) getFanficLicense(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	novelID, ok := s.ownNovelForFanfic(w, r, u, chi.URLParam(r, "slug"))
	if !ok {
		return
	}
	lic, err := s.loadFanficLicense(r.Context(), novelID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"license": lic})
}

type putFanficLicenseBody struct {
	Enabled bool `json:"enabled"`
	// Pointer: omitted means "keep the current split" (or the 20%
	// default), so toggling enabled alone never resets it to 0.
	AuthorSharePercent *int   `json:"author_share_percent"`
	Terms              string `json:"terms"`
}

// putFanficLicense sets the license. Enabling requires >= 20
// published chapters (Maulana's threshold); disabling or editing the
// split is always allowed and never rewrites existing fanfic deals.
func (s *server) putFanficLicense(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	novelID, ok := s.ownNovelForFanfic(w, r, u, chi.URLParam(r, "slug"))
	if !ok {
		return
	}
	var body putFanficLicenseBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	body.Terms = strings.TrimSpace(body.Terms)
	if utf8.RuneCountInString(body.Terms) > 2000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if body.AuthorSharePercent != nil &&
		!validFanficAuthorShare(body.AuthorSharePercent) {
		writeError(w, http.StatusBadRequest, "invalid_license_share")
		return
	}
	// Atomic: lock the novel row and recheck eligibility inside the
	// transaction, so chapters unpublished concurrently cannot race
	// the 20-chapter gate, and the kept split is read under the lock.
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	var published int64
	var isFanfic bool
	var currentShare int
	err = tx.QueryRow(r.Context(),
		`SELECT (SELECT COUNT(*) FROM chapters
		          WHERE novel_id = n.id AND is_published
		            AND (scheduled_at IS NULL OR scheduled_at <= now())),
		        n.fanfic_of_novel_id IS NOT NULL,
		        COALESCE(fl.author_share_percent, 20)
		   FROM novels n
		   LEFT JOIN fanfic_licenses fl ON fl.novel_id = n.id
		  WHERE n.id = $1 FOR UPDATE OF n`, novelID).
		Scan(&published, &isFanfic, &currentShare)
	if err != nil {
		s.serverError(w, err)
		return
	}
	sharePercent := currentShare
	if body.AuthorSharePercent != nil {
		sharePercent = *body.AuthorSharePercent
	}
	// A legacy listed share above the cap (pre-000094 row) must not
	// survive a toggle/edit that omits the percent: the license is
	// an offer for NEW deals, so it is capped at 20 here. Accepted
	// deals keep their own snapshot and are never touched.
	sharePercent = clampFanficAuthorShare(sharePercent)
	if body.Enabled {
		if isFanfic {
			writeError(w, http.StatusForbidden, "fanfic_of_fanfic")
			return
		}
		if published < fanficLicenseMinChapters {
			writeErrorFields(w, http.StatusForbidden,
				"fanfic_not_eligible", map[string]any{
					"published_chapters": published,
					"min_chapters":       fanficLicenseMinChapters,
				})
			return
		}
	}
	if _, err := tx.Exec(r.Context(),
		`INSERT INTO fanfic_licenses (novel_id, enabled, author_share_percent, terms)
		 VALUES ($1, $2, $3, $4)
		 ON CONFLICT (novel_id) DO UPDATE
		   SET enabled = EXCLUDED.enabled,
		       author_share_percent = EXCLUDED.author_share_percent,
		       terms = EXCLUDED.terms,
		       updated_at = now()`,
		novelID, body.Enabled, sharePercent, body.Terms); err != nil {
		s.serverError(w, err)
		return
	}
	// Keep the adaptation foundation table in sync (kind 'fanfic',
	// same cap) in the same transaction, so the generic adaptation
	// surfaces and this legacy fanfic surface never disagree.
	if err := syncFanficAdaptationLicenseTx(r.Context(), tx, novelID,
		body.Enabled, sharePercent, body.Terms); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	lic, err := s.loadFanficLicense(r.Context(), novelID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"license": lic})
}

// syncFanficAdaptationLicenseTx mirrors a fanfic license into the
// adaptation foundation table (adaptation_licenses, migration
// 000091, kind 'fanfic') inside the caller's transaction, with the
// same 0..20 author-share cap, so fanfic stays one adaptation kind
// among the others instead of a parallel rights system.
//
// The table check is a separate to_regclass query: on a runtime
// that has not applied 000091 yet the sync is a no-op (the fanfic
// license itself still saves), while once the table exists the
// upsert must succeed or the whole license write fails closed
// rather than leaving the two tables disagreeing. Expected shape
// mirrors fanfic_licenses plus kind, unique on (novel_id, kind):
// (novel_id, kind, enabled, author_share_percent, terms,
// updated_at).
func syncFanficAdaptationLicenseTx(ctx context.Context, tx pgx.Tx,
	novelID string, enabled bool, sharePercent int, terms string) error {
	var exists bool
	if err := tx.QueryRow(ctx,
		`SELECT to_regclass('adaptation_licenses') IS NOT NULL`).Scan(&exists); err != nil {
		return err
	}
	if !exists {
		return nil
	}
	_, err := tx.Exec(ctx,
		`INSERT INTO adaptation_licenses
		   (novel_id, kind, enabled, author_share_percent, terms)
		 VALUES ($1, 'fanfic', $2, $3, $4)
		 ON CONFLICT (novel_id, kind) DO UPDATE
		   SET enabled = EXCLUDED.enabled,
		       author_share_percent = EXCLUDED.author_share_percent,
		       terms = EXCLUDED.terms,
		       updated_at = now()`,
		novelID, enabled, clampFanficAuthorShare(sharePercent), terms)
	return err
}

// --- Fanfic creation ---------------------------------------------------------

type createFanficBody struct {
	Title    string   `json:"title"`
	Slug     string   `json:"slug"`
	Genre    string   `json:"genre"`
	Language string   `json:"language"`
	Country  string   `json:"country"`
	Synopsis string   `json:"synopsis"`
	CoverURL *string  `json:"cover_url"`
	Tags     []string `json:"tags"`
	// Mode "accept" takes the listed split; "counter" proposes
	// ProposedAuthorSharePercent instead and waits for negotiation.
	Mode                       string `json:"mode"`
	ProposedAuthorSharePercent *int   `json:"proposed_author_share_percent"`
	Message                    string `json:"message"`
}

// createFanfic creates a fanfic novel linked to the licensed original
// in the path. Accepting activates it immediately with the listed
// split snapshot; countering creates it as a draft-only novel until
// the original author agrees.
func (s *server) createFanfic(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	origSlug := chi.URLParam(r, "slug")
	var body createFanficBody
	if !decodeStrict(w, r, &body, 16384, false) {
		return
	}
	body.Title = strings.TrimSpace(body.Title)
	body.Genre = strings.ToLower(strings.TrimSpace(body.Genre))
	body.Language = strings.ToLower(strings.TrimSpace(body.Language))
	body.Country = strings.ToUpper(strings.TrimSpace(body.Country))
	if body.Country == "" {
		body.Country = "ID"
	}
	body.Synopsis = strings.TrimSpace(body.Synopsis)
	body.Message = strings.TrimSpace(body.Message)
	if body.Slug == "" {
		body.Slug = slugify(body.Title)
	}
	if body.Mode != "accept" && body.Mode != "counter" {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if body.Mode == "counter" && !validFanficAuthorShare(body.ProposedAuthorSharePercent) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	// A fanfic is a novel too: same 15-word title and 200-word
	// synopsis caps.
	if rejectTitleTooLong(w, body.Title) {
		return
	}
	if rejectSynopsisTooLong(w, body.Synopsis) {
		return
	}
	if utf8.RuneCountInString(body.Title) < 1 || utf8.RuneCountInString(body.Title) > 200 ||
		!slugRe.MatchString(body.Slug) || len(body.Slug) > 100 ||
		!s.genreExists(r.Context(), body.Genre) || !languageRe.MatchString(body.Language) ||
		!countryRe.MatchString(body.Country) ||
		utf8.RuneCountInString(body.Message) > 2000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if body.CoverURL != nil {
		cover := strings.TrimSpace(*body.CoverURL)
		if cover == "" {
			body.CoverURL = nil
		} else if validCoverURL(cover) || validExternalCoverURL(cover) {
			body.CoverURL = &cover
		} else {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
	}
	tagSlugs, ok := normalizeTagSlugs(body.Tags)
	if !ok {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	unknown, err := validateTagSlugs(r.Context(), s.pool, tagSlugs)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if len(unknown) > 0 {
		invalidTagsError(w, unknown)
		return
	}

	// Atomic license recheck: lock the original novel (and its
	// license row when present) inside the creation transaction and
	// re-verify enabled + 20 published chapters + the listed split /
	// terms there. A license disabled or repriced after any earlier
	// read must not produce an accepted fanfic on stale terms; the
	// agreed share AND terms text are snapshotted onto the offer.
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	var origID, origAuthorID, licTerms string
	var origIsFanfic, licEnabled bool
	var licShare int
	var origPublished int64
	err = tx.QueryRow(r.Context(),
		`SELECT n.id::text, n.author_id::text,
		        n.fanfic_of_novel_id IS NOT NULL,
		        COALESCE(fl.enabled, false),
		        COALESCE(fl.author_share_percent, 20),
		        COALESCE(fl.terms, ''),
		        (SELECT COUNT(*) FROM chapters c
		          WHERE c.novel_id = n.id AND c.is_published
		            AND (c.scheduled_at IS NULL OR c.scheduled_at <= now()))
		   FROM novels n
		   LEFT JOIN fanfic_licenses fl ON fl.novel_id = n.id
		  WHERE n.slug = $1 AND n.deleted_at IS NULL
		    AND n.takedown_at IS NULL
		  FOR UPDATE OF n`, origSlug).
		Scan(&origID, &origAuthorID, &origIsFanfic, &licEnabled,
			&licShare, &licTerms, &origPublished)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if origIsFanfic {
		writeError(w, http.StatusForbidden, "fanfic_of_fanfic")
		return
	}
	if origAuthorID == u.ID {
		writeError(w, http.StatusBadRequest, "own_novel")
		return
	}
	if !licEnabled {
		writeError(w, http.StatusForbidden, "fanfic_license_closed")
		return
	}
	if origPublished < fanficLicenseMinChapters {
		writeErrorFields(w, http.StatusForbidden,
			"fanfic_not_eligible", map[string]any{
				"published_chapters": origPublished,
				"min_chapters":       fanficLicenseMinChapters,
			})
		return
	}

	// Accepting the listed split creates a NEW deal, so a legacy
	// listed share above the cap is capped at 20 (migration 000094
	// already caps the license row; this covers a pre-migration
	// runtime). Already-accepted deals are snapshots, never capped.
	licShare = clampFanficAuthorShare(licShare)
	proposed := licShare
	status := "accepted"
	if body.Mode == "counter" {
		proposed = *body.ProposedAuthorSharePercent
		status = "pending"
	}
	var agreed *int
	agreedTerms := ""
	if status == "accepted" {
		agreed = &licShare
		agreedTerms = licTerms
	}

	var fanficID string
	err = tx.QueryRow(r.Context(),
		`INSERT INTO novels (slug, title, author_id, genre, language, country,
		                     synopsis, cover_url, status,
		                     fanfic_of_novel_id, fanfic_status,
		                     fanfic_author_share_percent)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'ongoing', $9, $10, $11)
		 RETURNING id::text`,
		body.Slug, body.Title, u.ID, body.Genre, body.Language, body.Country,
		body.Synopsis, body.CoverURL, origID, status, agreed).Scan(&fanficID)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			writeError(w, http.StatusConflict, "slug_taken")
			return
		}
		s.serverError(w, err)
		return
	}
	var offerID string
	err = tx.QueryRow(r.Context(),
		`INSERT INTO fanfic_offers (original_novel_id, fanfic_novel_id,
		                            fanfic_author_id, proposed_author_share_percent,
		                            agreed_author_share_percent, agreed_terms,
		                            message, status)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
		 RETURNING id::text`,
		origID, fanficID, u.ID, proposed, agreed, agreedTerms,
		body.Message, status).Scan(&offerID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.Exec(r.Context(),
		`UPDATE novels SET fanfic_license_offer_id = $2 WHERE id = $1`,
		fanficID, offerID); err != nil {
		s.serverError(w, err)
		return
	}
	if err := setNovelTags(r.Context(), tx, fanficID, tagSlugs); err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.Exec(r.Context(),
		`UPDATE users SET role = 'author', updated_at = now()
		  WHERE id = $1 AND role = 'reader'`, u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	// The original author hears about the offer either way: a
	// counter-offer waiting on them, or an auto-accepted license.
	kind := "fanfic_offer_new"
	if status == "accepted" {
		kind = "fanfic_offer_accepted"
	}
	s.notifyFanficOffer(r.Context(), offerID, u.ID, u.DisplayName, kind, origAuthorID)
	n, err := s.novelBySlug(r, body.Slug)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"novel": n, "offer_id": offerID, "fanfic_status": status,
	})
}

// --- Negotiation inbox -------------------------------------------------------

type fanficOffer struct {
	ID                         string `json:"id"`
	OriginalNovelID            string `json:"original_novel_id"`
	OriginalSlug               string `json:"original_slug"`
	OriginalTitle              string `json:"original_title"`
	OriginalAuthorID           string `json:"original_author_id"`
	OriginalAuthorName         string `json:"original_author_name"`
	FanficNovelID              string `json:"fanfic_novel_id"`
	FanficSlug                 string `json:"fanfic_slug"`
	FanficTitle                string `json:"fanfic_title"`
	FanficAuthorID             string `json:"fanfic_author_id"`
	FanficAuthorName           string `json:"fanfic_author_name"`
	ProposedAuthorSharePercent int    `json:"proposed_author_share_percent"`
	CounterAuthorSharePercent  *int   `json:"counter_author_share_percent"`
	AgreedAuthorSharePercent   *int   `json:"agreed_author_share_percent"`
	ListedAuthorSharePercent   int    `json:"listed_author_share_percent"`
	// LicenseTerms is the original's CURRENT listed terms (what a
	// new acceptance would agree to); AgreedTerms is the snapshot
	// frozen at accept time and never changes afterwards.
	LicenseTerms string    `json:"license_terms"`
	AgreedTerms  string    `json:"agreed_terms"`
	Message      string    `json:"message"`
	Status       string    `json:"status"`
	Direction    string    `json:"direction"` // incoming | outgoing
	CreatedAt    time.Time `json:"created_at"`
	UpdatedAt    time.Time `json:"updated_at"`
}

const fanficOfferCols = `
SELECT o.id::text, o.original_novel_id::text, orig.slug, orig.title,
       orig.author_id::text, oa.display_name,
       o.fanfic_novel_id::text, fn.slug, fn.title,
       o.fanfic_author_id::text, fa.display_name,
       o.proposed_author_share_percent, o.counter_author_share_percent,
       o.agreed_author_share_percent,
       COALESCE(fl.author_share_percent, 20),
       COALESCE(fl.terms, ''), o.agreed_terms,
       o.message, o.status, o.created_at, o.updated_at
  FROM fanfic_offers o
  JOIN novels orig ON orig.id = o.original_novel_id
  JOIN users oa ON oa.id = orig.author_id
  JOIN novels fn ON fn.id = o.fanfic_novel_id
  JOIN users fa ON fa.id = o.fanfic_author_id
  LEFT JOIN fanfic_licenses fl ON fl.novel_id = o.original_novel_id`

func scanFanficOffer(row pgx.Row, viewerID string) (fanficOffer, error) {
	var o fanficOffer
	err := row.Scan(&o.ID, &o.OriginalNovelID, &o.OriginalSlug, &o.OriginalTitle,
		&o.OriginalAuthorID, &o.OriginalAuthorName,
		&o.FanficNovelID, &o.FanficSlug, &o.FanficTitle,
		&o.FanficAuthorID, &o.FanficAuthorName,
		&o.ProposedAuthorSharePercent, &o.CounterAuthorSharePercent,
		&o.AgreedAuthorSharePercent, &o.ListedAuthorSharePercent,
		&o.LicenseTerms, &o.AgreedTerms,
		&o.Message, &o.Status, &o.CreatedAt, &o.UpdatedAt)
	if err != nil {
		return o, err
	}
	o.Direction = "outgoing"
	if o.OriginalAuthorID == viewerID {
		o.Direction = "incoming"
	}
	return o, nil
}

// myFanficOffers is the negotiation inbox for both sides (no
// notification backend yet — studio badges read this).
func (s *server) myFanficOffers(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	rows, err := s.pool.Query(r.Context(),
		fanficOfferCols+`
		 WHERE o.fanfic_author_id = $1 OR orig.author_id = $1
		 ORDER BY (o.status IN ('pending', 'countered')) DESC,
		          o.updated_at DESC
		 LIMIT 100`, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	offers := []fanficOffer{}
	for rows.Next() {
		o, err := scanFanficOffer(rows, u.ID)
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

type respondFanficOfferBody struct {
	Action  string `json:"action"` // accept | reject | counter
	Percent *int   `json:"percent"`
	Message string `json:"message"`
}

// respondFanficOffer drives the negotiation state machine:
//
//	pending   --original accept-->  accepted (agreed = proposed)
//	pending   --original reject-->  rejected
//	pending   --original counter->  countered (counter = percent)
//	countered --fanfic accept---->  accepted (agreed = counter)
//	countered --fanfic counter--->  pending   (proposed = percent)
//	countered --fanfic reject---->  rejected
//	rejected  --fanfic counter--->  pending   (re-offer)
//
// Accepting snapshots the agreed percent onto the fanfic novel and
// unlocks publishing; rejecting keeps it draft-only.
func (s *server) respondFanficOffer(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	offerID := chi.URLParam(r, "id")
	var body respondFanficOfferBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	body.Message = strings.TrimSpace(body.Message)
	if body.Action != "accept" && body.Action != "reject" && body.Action != "counter" {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if body.Action == "counter" && !validFanficAuthorShare(body.Percent) {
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

	var origAuthorID, fanficAuthorID, fanficNovelID, origNovelID, status string
	var proposed int
	var counter *int
	err = tx.QueryRow(r.Context(),
		`SELECT orig.author_id::text, o.fanfic_author_id::text,
		        o.fanfic_novel_id::text, o.original_novel_id::text, o.status,
		        o.proposed_author_share_percent, o.counter_author_share_percent
		   FROM fanfic_offers o
		   JOIN novels orig ON orig.id = o.original_novel_id
		  WHERE o.id = $1
		  FOR UPDATE OF o`, offerID).
		Scan(&origAuthorID, &fanficAuthorID, &fanficNovelID, &origNovelID,
			&status, &proposed, &counter)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "offer_not_found")
		return
	}
	if err != nil {
		// Malformed UUIDs land here too: not found, not a 500.
		writeError(w, http.StatusNotFound, "offer_not_found")
		return
	}
	isOriginal := origAuthorID == u.ID
	isFanfic := fanficAuthorID == u.ID
	if !isOriginal && !isFanfic && !isAdmin(u) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}

	newStatus := status
	var agreed *int
	invalid := func() { writeError(w, http.StatusConflict, "invalid_transition") }
	switch {
	case status == "pending" && isOriginal && body.Action == "accept":
		newStatus, agreed = "accepted", &proposed
	case status == "pending" && isOriginal && body.Action == "reject":
		newStatus = "rejected"
	case status == "pending" && isOriginal && body.Action == "counter":
		newStatus = "countered"
		counter = body.Percent
	case status == "countered" && isFanfic && body.Action == "accept":
		if counter == nil {
			invalid()
			return
		}
		newStatus, agreed = "accepted", counter
	case status == "countered" && isFanfic && body.Action == "counter":
		newStatus = "pending"
		proposed = *body.Percent
		counter = nil
	case status == "countered" && isFanfic && body.Action == "reject":
		newStatus = "rejected"
	case status == "rejected" && isFanfic && body.Action == "counter":
		newStatus = "pending"
		proposed = *body.Percent
		counter = nil
	default:
		invalid()
		return
	}

	// A negotiation opened before the adaptation cap may still carry
	// a proposed/counter share above 20. Accepting it now would
	// create a NEW deal over the cap, and silently clamping would
	// rewrite what the parties negotiated, so the accept is refused
	// and the parties counter again within 0..20. Deals accepted
	// before the cap keep their snapshot untouched.
	if newStatus == "accepted" && agreed != nil &&
		!validFanficAuthorShare(agreed) {
		writeError(w, http.StatusBadRequest, "invalid_license_share")
		return
	}

	// Accepting freezes the deal: snapshot the license terms text
	// as it stands NOW (under the original novel's row lock, in this
	// tx) and recheck the 20-chapter eligibility, so neither a
	// concurrent terms edit nor mass-unpublishing can change what
	// was agreed after the fact.
	agreedTerms := ""
	if newStatus == "accepted" {
		var origPublished int64
		var licTerms string
		if err := tx.QueryRow(r.Context(),
			`SELECT (SELECT COUNT(*) FROM chapters c
			          WHERE c.novel_id = n.id AND c.is_published
			            AND (c.scheduled_at IS NULL OR c.scheduled_at <= now())),
			        COALESCE(fl.terms, '')
			   FROM novels n
			   LEFT JOIN fanfic_licenses fl ON fl.novel_id = n.id
			  WHERE n.id = $1 FOR UPDATE OF n`, origNovelID).
			Scan(&origPublished, &licTerms); err != nil {
			s.serverError(w, err)
			return
		}
		if origPublished < fanficLicenseMinChapters {
			writeErrorFields(w, http.StatusForbidden,
				"fanfic_not_eligible", map[string]any{
					"published_chapters": origPublished,
					"min_chapters":       fanficLicenseMinChapters,
				})
			return
		}
		agreedTerms = licTerms
	}

	if _, err := tx.Exec(r.Context(),
		`UPDATE fanfic_offers
		    SET status = $2,
		        proposed_author_share_percent = $3,
		        counter_author_share_percent = $4,
		        agreed_author_share_percent = $5,
		        agreed_terms = $7,
		        message = CASE WHEN $6 <> '' THEN $6 ELSE message END,
		        updated_at = now()
		  WHERE id = $1`,
		offerID, newStatus, proposed, counter, agreed, body.Message,
		agreedTerms); err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.Exec(r.Context(),
		`UPDATE novels
		    SET fanfic_status = $2,
		        fanfic_author_share_percent = $3,
		        updated_at = now()
		  WHERE id = $1`,
		fanficNovelID, newStatus, agreed); err != nil {
		s.serverError(w, err)
		return
	}
	// Translations of this fanfic carry a copy of the linkage (see
	// acceptBid); keep their status/share in sync so an acceptance
	// unblocks them and a rejection keeps them blocked.
	if _, err := tx.Exec(r.Context(),
		`UPDATE novels
		    SET fanfic_status = $2,
		        fanfic_author_share_percent = $3,
		        updated_at = now()
		  WHERE original_novel_id = $1
		    AND fanfic_of_novel_id IS NOT NULL`,
		fanficNovelID, newStatus, agreed); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	// Notify the counterparty (both parties when staff acted;
	// notify() itself excludes the actor).
	kind := "fanfic_offer_countered"
	switch newStatus {
	case "accepted":
		kind = "fanfic_offer_accepted"
	case "rejected":
		kind = "fanfic_offer_rejected"
	}
	s.notifyFanficOffer(r.Context(), offerID, u.ID, u.DisplayName, kind, origAuthorID)
	s.notifyFanficOffer(r.Context(), offerID, u.ID, u.DisplayName, kind, fanficAuthorID)
	offer, err := scanFanficOffer(s.pool.QueryRow(r.Context(),
		fanficOfferCols+" WHERE o.id = $1", offerID), u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"offer": offer})
}
