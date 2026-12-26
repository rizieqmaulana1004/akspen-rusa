package app

// Admin API: dynamic homepage hero slides and (super-admin only) user
// role management.
//
// Authorization model (Clara's hierarchy): super_admin is the website
// owner, admin is an employee whose powers are a strict subset.
// Employees run operations (hero slides, report/dispute/hold/flag
// queues, overview, audit log); listing accounts and touching an
// account's role, partner status, coin balance, or suspension is
// owner-only. Routes enforce this in server.go and every handler
// re-checks staffCan so a mis-wired route cannot widen access.
// Creating another super_admin via
// the API is deliberately impossible: role must be reader/author/admin,
// and a super admin can never change their own role (no self-lockout).
// The platform system user is invisible and untouchable here.
//
// Hero slides in the DB are admin-managed promos only; ordinary novel
// slides stay feed-driven on the frontend (top novels interleaved).
// kind='novel' + novel_slug exists for future pinning.

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"novelovia/backend/internal/coins"
)

var uuidRe = regexp.MustCompile(
	`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

var heroSlideKinds = map[string]bool{
	"novel": true, "event": true, "marketplace": true, "custom": true,
	"banner": true,
}

// --- Admin audit log (000021) ---------------------------------------------
//
// Every staff mutation in this file writes one admin_audit_log row in
// the SAME transaction as the mutation itself, so an admin action that
// cannot be audited cannot commit. Two variants because this package
// runs pgx transactions for app tables and database/sql transactions
// for the coin ledger.

func auditAdminTx(ctx context.Context, tx pgx.Tx, actorID, action, targetType, targetID string, details map[string]any) error {
	raw, err := json.Marshal(details)
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx,
		`INSERT INTO admin_audit_log (actor_id, action, target_type, target_id, details)
		 VALUES ($1, $2, $3, $4, $5::jsonb)`,
		actorID, action, targetType, targetID, string(raw))
	return err
}

func auditAdminSQLTx(ctx context.Context, tx *sql.Tx, actorID, action, targetType, targetID string, details map[string]any) error {
	raw, err := json.Marshal(details)
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx,
		`INSERT INTO admin_audit_log (actor_id, action, target_type, target_id, details)
		 VALUES ($1, $2, $3, $4, $5::jsonb)`,
		actorID, action, targetType, targetID, string(raw))
	return err
}

// auditAdmin writes one audit row outside a transaction (for
// actions with no DB mutation of their own, e.g. integration tests).
func auditAdmin(ctx context.Context, pool *pgxpool.Pool, actorID, action, targetType, targetID string, details map[string]any) error {
	raw, err := json.Marshal(details)
	if err != nil {
		return err
	}
	_, err = pool.Exec(ctx,
		`INSERT INTO admin_audit_log (actor_id, action, target_type, target_id, details)
		 VALUES ($1, $2, $3, $4, $5::jsonb)`,
		actorID, action, targetType, targetID, string(raw))
	return err
}

// heroSlide is the public shape: no scheduling/audit fields leak.
type heroSlide struct {
	ID               string         `json:"id"`
	Kind             string         `json:"kind"`
	KickerID         string         `json:"kicker_id"`
	KickerEN         string         `json:"kicker_en"`
	TitleID          string         `json:"title_id"`
	TitleEN          string         `json:"title_en"`
	BodyID           string         `json:"body_id"`
	BodyEN           string         `json:"body_en"`
	CTALabelID       string         `json:"cta_label_id"`
	CTALabelEN       string         `json:"cta_label_en"`
	CTAHref          string         `json:"cta_href"`
	SecondaryLabelID string         `json:"secondary_label_id"`
	SecondaryLabelEN string         `json:"secondary_label_en"`
	SecondaryHref    string         `json:"secondary_href"`
	NovelSlug        *string        `json:"novel_slug"`
	ImageURL         *string        `json:"image_url"`
	Novel            *heroNovelInfo `json:"novel,omitempty"`
	Glyph            string         `json:"glyph"`
	SortOrder        int            `json:"sort_order"`
}

// heroNovelInfo is the recommended novel joined onto a kind='novel'
// slide so the carousel/admin preview can show cover + title without
// a second request.
type heroNovelInfo struct {
	ID       string  `json:"id"`
	Slug     string  `json:"slug"`
	Title    string  `json:"title"`
	Author   string  `json:"author"`
	Genre    string  `json:"genre"`
	Synopsis string  `json:"synopsis"`
	CoverURL *string `json:"cover_url"`
	IsAdult  bool    `json:"is_adult"`
}

// adminHeroSlide adds scheduling + audit fields for the admin UI.
type adminHeroSlide struct {
	heroSlide
	IsActive  bool       `json:"is_active"`
	StartsAt  *time.Time `json:"starts_at"`
	EndsAt    *time.Time `json:"ends_at"`
	CreatedBy *string    `json:"created_by"`
	UpdatedBy *string    `json:"updated_by"`
	CreatedAt time.Time  `json:"created_at"`
	UpdatedAt time.Time  `json:"updated_at"`
}

const heroSlidePublicCols = `hero_slides.id::text, hero_slides.kind,
	hero_slides.kicker_id, hero_slides.kicker_en, hero_slides.title_id,
	hero_slides.title_en, hero_slides.body_id, hero_slides.body_en,
	hero_slides.cta_label_id, hero_slides.cta_label_en, hero_slides.cta_href,
	hero_slides.secondary_label_id, hero_slides.secondary_label_en,
	hero_slides.secondary_href, hero_slides.novel_slug,
	hero_slides.image_url, hero_slides.glyph, hero_slides.sort_order`

const heroSlideAdminCols = heroSlidePublicCols + `,
	hero_slides.is_active, hero_slides.starts_at, hero_slides.ends_at,
	hero_slides.created_by::text, hero_slides.updated_by::text,
	hero_slides.created_at, hero_slides.updated_at`

// Novel join columns appended in list queries (never in RETURNING).
const heroNovelJoinCols = `, n.id::text, n.slug, n.title, u.display_name, n.genre,
	n.synopsis, n.cover_url, (` + adultNovelPredicate + `)`

const heroNovelJoin = ` LEFT JOIN novels n ON n.slug = hero_slides.novel_slug
	LEFT JOIN users u ON u.id = n.author_id`

func scanPublicSlide(row pgx.Row) (heroSlide, error) {
	var sl heroSlide
	var novelID, slug, title, author, genre, synopsis *string
	var cover *string
	var isAdult *bool
	err := row.Scan(&sl.ID, &sl.Kind, &sl.KickerID, &sl.KickerEN,
		&sl.TitleID, &sl.TitleEN, &sl.BodyID, &sl.BodyEN,
		&sl.CTALabelID, &sl.CTALabelEN, &sl.CTAHref,
		&sl.SecondaryLabelID, &sl.SecondaryLabelEN, &sl.SecondaryHref,
		&sl.NovelSlug, &sl.ImageURL, &sl.Glyph, &sl.SortOrder,
		&novelID, &slug, &title, &author, &genre, &synopsis, &cover, &isAdult)
	if err == nil && slug != nil && title != nil {
		sl.Novel = &heroNovelInfo{ID: strOrEmpty(novelID), Slug: *slug, Title: *title,
			Author: strOrEmpty(author), Genre: strOrEmpty(genre),
			Synopsis: strOrEmpty(synopsis), CoverURL: cover,
			IsAdult: isAdult != nil && *isAdult}
	}
	return sl, err
}

func strOrEmpty(v *string) string {
	if v == nil {
		return ""
	}
	return *v
}

func scanAdminSlide(row pgx.Row) (adminHeroSlide, error) {
	var sl adminHeroSlide
	err := row.Scan(&sl.ID, &sl.Kind, &sl.KickerID, &sl.KickerEN,
		&sl.TitleID, &sl.TitleEN, &sl.BodyID, &sl.BodyEN,
		&sl.CTALabelID, &sl.CTALabelEN, &sl.CTAHref,
		&sl.SecondaryLabelID, &sl.SecondaryLabelEN, &sl.SecondaryHref,
		&sl.NovelSlug, &sl.ImageURL, &sl.Glyph, &sl.SortOrder,
		&sl.IsActive, &sl.StartsAt, &sl.EndsAt,
		&sl.CreatedBy, &sl.UpdatedBy, &sl.CreatedAt, &sl.UpdatedAt)
	return sl, err
}

func collectAdminSlides(rows pgx.Rows) ([]adminHeroSlide, error) {
	slides := []adminHeroSlide{}
	for rows.Next() {
		sl, err := scanAdminSlide(rows)
		if err != nil {
			return nil, err
		}
		slides = append(slides, sl)
	}
	return slides, rows.Err()
}

func collectAdminSlidesJoined(rows pgx.Rows) ([]adminHeroSlide, error) {
	slides := []adminHeroSlide{}
	for rows.Next() {
		var sl adminHeroSlide
		var novelID, slug, title, author, genre, synopsis, cover *string
		var isAdult *bool
		err := rows.Scan(&sl.ID, &sl.Kind, &sl.KickerID, &sl.KickerEN,
			&sl.TitleID, &sl.TitleEN, &sl.BodyID, &sl.BodyEN,
			&sl.CTALabelID, &sl.CTALabelEN, &sl.CTAHref,
			&sl.SecondaryLabelID, &sl.SecondaryLabelEN, &sl.SecondaryHref,
			&sl.NovelSlug, &sl.ImageURL, &sl.Glyph, &sl.SortOrder,
			&sl.IsActive, &sl.StartsAt, &sl.EndsAt,
			&sl.CreatedBy, &sl.UpdatedBy, &sl.CreatedAt, &sl.UpdatedAt,
			&novelID, &slug, &title, &author, &genre, &synopsis, &cover, &isAdult)
		if err != nil {
			return nil, err
		}
		if slug != nil && title != nil {
			sl.Novel = &heroNovelInfo{ID: strOrEmpty(novelID), Slug: *slug, Title: *title,
				Author: strOrEmpty(author), Genre: strOrEmpty(genre),
				Synopsis: strOrEmpty(synopsis), CoverURL: cover,
				IsAdult: isAdult != nil && *isAdult}
		}
		slides = append(slides, sl)
	}
	return slides, rows.Err()
}

// enrichHeroNovel fills Novel on a freshly written slide (RETURNING
// cannot join), so create/patch responses match list responses.
func (s *server) enrichHeroNovel(ctx context.Context, sl *adminHeroSlide) {
	if sl.NovelSlug == nil {
		return
	}
	var info heroNovelInfo
	err := s.pool.QueryRow(ctx,
		`SELECT n.id::text, n.slug, n.title, u.display_name, n.genre, n.synopsis, n.cover_url,
		        (`+adultNovelPredicate+`)
		   FROM novels n JOIN users u ON u.id = n.author_id
		  WHERE n.slug = $1`, *sl.NovelSlug).
		Scan(&info.ID, &info.Slug, &info.Title, &info.Author, &info.Genre,
			&info.Synopsis, &info.CoverURL, &info.IsAdult)
	if err == nil {
		sl.Novel = &info
	}
}

// listPublicHeroSlides serves only slides live right now: active and
// inside their (optional) schedule window.
func (s *server) listPublicHeroSlides(w http.ResponseWriter, r *http.Request) {
	rows, err := s.pool.Query(r.Context(),
		`SELECT `+heroSlidePublicCols+heroNovelJoinCols+`
		   FROM hero_slides`+heroNovelJoin+`
		  WHERE hero_slides.is_active
		    AND (hero_slides.starts_at IS NULL OR hero_slides.starts_at <= now())
		    AND (hero_slides.ends_at IS NULL OR hero_slides.ends_at > now())
		    AND (hero_slides.kind <> 'novel' OR (n.id IS NOT NULL AND n.is_public))
		    -- Any slide carrying a novel slug joins that novel's
		    -- title/synopsis/cover into the public payload, so a
		    -- private/taken-down/deleted novel must hide the
		    -- slide whatever its kind (banner/promo included).
		    AND (hero_slides.novel_slug IS NULL OR (n.id IS NOT NULL
		         AND n.is_public AND n.deleted_at IS NULL
		         AND n.takedown_at IS NULL))
		    AND (hero_slides.kind <> 'banner' OR (hero_slides.image_url IS NOT NULL
		         AND btrim(hero_slides.image_url) <> ''
		         AND (hero_slides.image_url NOT LIKE 'data:image/svg%' OR hero_slides.image_url LIKE '%seedall-cover%')))
		    AND ($1 OR hero_slides.novel_slug IS NULL OR n.id IS NULL OR NOT (`+adultNovelPredicate+`))
		  ORDER BY hero_slides.sort_order, hero_slides.created_at, hero_slides.id
		  LIMIT 50`, viewerShowsAdult(r))
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	slides := []heroSlide{}
	for rows.Next() {
		sl, err := scanPublicSlide(rows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		slides = append(slides, sl)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"slides": slides})
}

func (s *server) listAdminHeroSlides(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionHeroManage) {
		return
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT `+heroSlideAdminCols+heroNovelJoinCols+`
		   FROM hero_slides`+heroNovelJoin+`
		  ORDER BY hero_slides.sort_order, hero_slides.created_at, hero_slides.id`)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	slides, err := collectAdminSlidesJoined(rows)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"slides": slides})
}

// optional distinguishes "field omitted" from "field set to null" in a
// PATCH body, so nullable fields (novel_slug, starts_at, ends_at) can
// be explicitly cleared. A plain *T cannot tell the two apart.
type optional[T any] struct {
	Set   bool
	Value *T
}

func (o *optional[T]) UnmarshalJSON(data []byte) error {
	o.Set = true
	if string(data) == "null" {
		o.Value = nil
		return nil
	}
	var v T
	if err := json.Unmarshal(data, &v); err != nil {
		return err
	}
	o.Value = &v
	return nil
}

// heroSlideBody is the create/patch input. Every field is optional at
// decode time; validation runs on the merged slide, so a PATCH that
// only flips kind to 'novel' is still checked against the stored slug.
type heroSlideBody struct {
	Kind             optional[string]    `json:"kind"`
	KickerID         optional[string]    `json:"kicker_id"`
	KickerEN         optional[string]    `json:"kicker_en"`
	TitleID          optional[string]    `json:"title_id"`
	TitleEN          optional[string]    `json:"title_en"`
	BodyID           optional[string]    `json:"body_id"`
	BodyEN           optional[string]    `json:"body_en"`
	CTALabelID       optional[string]    `json:"cta_label_id"`
	CTALabelEN       optional[string]    `json:"cta_label_en"`
	CTAHref          optional[string]    `json:"cta_href"`
	SecondaryLabelID optional[string]    `json:"secondary_label_id"`
	SecondaryLabelEN optional[string]    `json:"secondary_label_en"`
	SecondaryHref    optional[string]    `json:"secondary_href"`
	NovelSlug        optional[string]    `json:"novel_slug"`
	ImageURL         optional[string]    `json:"image_url"`
	Glyph            optional[string]    `json:"glyph"`
	SortOrder        optional[int]       `json:"sort_order"`
	IsActive         optional[bool]      `json:"is_active"`
	StartsAt         optional[time.Time] `json:"starts_at"`
	EndsAt           optional[time.Time] `json:"ends_at"`
}

// applyTo merges the body into sl. It reports false when a non-nullable
// field was explicitly set to null (a client bug, rejected rather than
// silently ignored).
func (b *heroSlideBody) applyTo(sl *adminHeroSlide) bool {
	str := func(o optional[string], dst *string) bool {
		if !o.Set {
			return true
		}
		if o.Value == nil {
			return false
		}
		*dst = *o.Value
		return true
	}
	ok := str(b.Kind, &sl.Kind) &&
		str(b.KickerID, &sl.KickerID) && str(b.KickerEN, &sl.KickerEN) &&
		str(b.TitleID, &sl.TitleID) && str(b.TitleEN, &sl.TitleEN) &&
		str(b.BodyID, &sl.BodyID) && str(b.BodyEN, &sl.BodyEN) &&
		str(b.CTALabelID, &sl.CTALabelID) && str(b.CTALabelEN, &sl.CTALabelEN) &&
		str(b.CTAHref, &sl.CTAHref) &&
		str(b.SecondaryLabelID, &sl.SecondaryLabelID) &&
		str(b.SecondaryLabelEN, &sl.SecondaryLabelEN) &&
		str(b.SecondaryHref, &sl.SecondaryHref) &&
		str(b.Glyph, &sl.Glyph)
	if !ok {
		return false
	}
	if b.NovelSlug.Set {
		// null (or empty string from a form) clears the slug.
		if b.NovelSlug.Value == nil || *b.NovelSlug.Value == "" {
			sl.NovelSlug = nil
		} else {
			sl.NovelSlug = b.NovelSlug.Value
		}
	}
	if b.ImageURL.Set {
		if b.ImageURL.Value == nil || *b.ImageURL.Value == "" {
			sl.ImageURL = nil
		} else {
			sl.ImageURL = b.ImageURL.Value
		}
	}
	if b.SortOrder.Set {
		if b.SortOrder.Value == nil {
			return false
		}
		sl.SortOrder = *b.SortOrder.Value
	}
	if b.IsActive.Set {
		if b.IsActive.Value == nil {
			return false
		}
		sl.IsActive = *b.IsActive.Value
	}
	if b.StartsAt.Set {
		sl.StartsAt = b.StartsAt.Value
	}
	if b.EndsAt.Set {
		sl.EndsAt = b.EndsAt.Value
	}
	return true
}

// validateHeroSlide normalises (trims text) and validates a merged
// slide, returning the error code to send, or "" when valid.
func validateHeroSlide(sl *adminHeroSlide) string {
	sl.Kind = strings.ToLower(strings.TrimSpace(sl.Kind))
	sl.KickerID = strings.TrimSpace(sl.KickerID)
	sl.KickerEN = strings.TrimSpace(sl.KickerEN)
	sl.TitleID = strings.TrimSpace(sl.TitleID)
	sl.TitleEN = strings.TrimSpace(sl.TitleEN)
	sl.BodyID = strings.TrimSpace(sl.BodyID)
	sl.BodyEN = strings.TrimSpace(sl.BodyEN)
	sl.CTALabelID = strings.TrimSpace(sl.CTALabelID)
	sl.CTALabelEN = strings.TrimSpace(sl.CTALabelEN)
	sl.SecondaryLabelID = strings.TrimSpace(sl.SecondaryLabelID)
	sl.SecondaryLabelEN = strings.TrimSpace(sl.SecondaryLabelEN)
	sl.Glyph = strings.TrimSpace(sl.Glyph)
	// Hrefs are NOT trimmed: surrounding whitespace is rejected below,
	// so a padded " /register" can never smuggle past validation.

	runes := utf8.RuneCountInString
	if !heroSlideKinds[sl.Kind] ||
		runes(sl.TitleID) < 1 || runes(sl.TitleID) > 200 ||
		runes(sl.TitleEN) < 1 || runes(sl.TitleEN) > 200 ||
		runes(sl.BodyID) > 1000 || runes(sl.BodyEN) > 1000 ||
		runes(sl.KickerID) > 80 || runes(sl.KickerEN) > 80 ||
		runes(sl.CTALabelID) > 80 || runes(sl.CTALabelEN) > 80 ||
		runes(sl.SecondaryLabelID) > 80 || runes(sl.SecondaryLabelEN) > 80 ||
		runes(sl.Glyph) > 8 {
		return "invalid_body"
	}
	if sl.NovelSlug != nil &&
		(len(*sl.NovelSlug) > 100 || !slugRe.MatchString(*sl.NovelSlug)) {
		return "invalid_body"
	}
	if sl.Kind == "novel" && sl.NovelSlug == nil {
		return "invalid_body"
	}
	if sl.Kind == "banner" && sl.ImageURL == nil {
		return "invalid_body"
	}
	if sl.ImageURL != nil && !validHeroImageURL(*sl.ImageURL) {
		return "invalid_body"
	}
	if !validHref(sl.CTAHref) || !validHref(sl.SecondaryHref) {
		return "invalid_href"
	}
	if sl.StartsAt != nil && sl.EndsAt != nil && !sl.EndsAt.After(*sl.StartsAt) {
		return "invalid_schedule"
	}
	return ""
}

var heroBannerNameRe = regexp.MustCompile(
	`^/uploads/banners/[a-f0-9]{32}\.(jpg|png|webp)$`)

// validHeroImageURL: our own uploaded banner, or an https image URL.
func validHeroImageURL(v string) bool {
	if heroBannerNameRe.MatchString(v) {
		return true
	}
	return validHref(v) && strings.HasPrefix(v, "https://")
}

// validHref allows only: empty, an internal path ("/...", never
// protocol-relative "//..."), or an https:// URL. Everything else —
// javascript:, data:, http://, relative paths, backslashes, embedded
// whitespace/control characters — is rejected, so a slide CTA can never
// become an XSS or open-redirect vector.
func validHref(href string) bool {
	if href == "" {
		return true
	}
	if utf8.RuneCountInString(href) > 500 {
		return false
	}
	for _, r := range href {
		if unicode.IsSpace(r) || unicode.IsControl(r) || r == '\\' {
			return false
		}
	}
	if strings.HasPrefix(href, "/") {
		return !strings.HasPrefix(href, "//")
	}
	if !strings.HasPrefix(href, "https://") {
		return false
	}
	parsed, err := url.Parse(href)
	return err == nil && parsed.Scheme == "https" &&
		parsed.Host != "" && parsed.User == nil
}

// heroNovelExists rejects kind='novel' slides pointing at a slug
// that does not exist (a typo would otherwise ship a dead slide).
func (s *server) heroNovelExists(w http.ResponseWriter, r *http.Request, sl *adminHeroSlide) bool {
	if sl.Kind != "novel" || sl.NovelSlug == nil {
		return true
	}
	var exists bool
	if err := s.pool.QueryRow(r.Context(),
		`SELECT EXISTS (SELECT 1 FROM novels WHERE slug = $1)`, *sl.NovelSlug).
		Scan(&exists); err != nil {
		s.serverError(w, err)
		return false
	}
	if !exists {
		writeError(w, http.StatusBadRequest, "novel_not_found")
		return false
	}
	return true
}

func (s *server) createHeroSlide(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionHeroManage) {
		return
	}
	var body heroSlideBody
	if !decodeStrict(w, r, &body, 16384, false) {
		return
	}
	sl := adminHeroSlide{}
	sl.IsActive = true
	if !body.applyTo(&sl) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if code := validateHeroSlide(&sl); code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	if !s.heroNovelExists(w, r, &sl) {
		return
	}
	// Default position: end of the rotation (max + 10) when the client
	// omitted sort_order or sent 0.
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if !body.SortOrder.Set || sl.SortOrder == 0 {
		var maxOrder int
		err := tx.QueryRow(ctx,
			`SELECT COALESCE(MAX(sort_order), 0) FROM hero_slides`).
			Scan(&maxOrder)
		if err != nil {
			s.serverError(w, err)
			return
		}
		sl.SortOrder = maxOrder + 10
	}
	created, err := scanAdminSlide(tx.QueryRow(ctx,
		`INSERT INTO hero_slides (
		   kind, kicker_id, kicker_en, title_id, title_en, body_id, body_en,
		   cta_label_id, cta_label_en, cta_href,
		   secondary_label_id, secondary_label_en, secondary_href,
		   novel_slug, image_url, glyph, sort_order, is_active, starts_at,
		   ends_at, created_by, updated_by)
		 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$21)
		 RETURNING `+heroSlideAdminCols,
		sl.Kind, sl.KickerID, sl.KickerEN, sl.TitleID, sl.TitleEN,
		sl.BodyID, sl.BodyEN, sl.CTALabelID, sl.CTALabelEN, sl.CTAHref,
		sl.SecondaryLabelID, sl.SecondaryLabelEN, sl.SecondaryHref,
		sl.NovelSlug, sl.ImageURL, sl.Glyph, sl.SortOrder, sl.IsActive,
		sl.StartsAt, sl.EndsAt, u.ID))
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "hero_slide.create", "hero_slide", created.ID,
		map[string]any{"kind": created.Kind, "title_id": created.TitleID}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	s.enrichHeroNovel(ctx, &created)
	writeJSON(w, http.StatusCreated, map[string]any{"slide": created})
}

func (s *server) patchHeroSlide(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionHeroManage) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "hero_slide_not_found")
		return
	}
	var body heroSlideBody
	if !decodeStrict(w, r, &body, 16384, false) {
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	sl, err := scanAdminSlide(tx.QueryRow(ctx,
		`SELECT `+heroSlideAdminCols+` FROM hero_slides WHERE id = $1 FOR UPDATE`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "hero_slide_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if !body.applyTo(&sl) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if code := validateHeroSlide(&sl); code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	if !s.heroNovelExists(w, r, &sl) {
		return
	}
	updated, err := scanAdminSlide(tx.QueryRow(ctx,
		`UPDATE hero_slides SET
		   kind=$2, kicker_id=$3, kicker_en=$4, title_id=$5, title_en=$6,
		   body_id=$7, body_en=$8, cta_label_id=$9, cta_label_en=$10,
		   cta_href=$11, secondary_label_id=$12, secondary_label_en=$13,
		   secondary_href=$14, novel_slug=$15, image_url=$16, glyph=$17,
		   sort_order=$18, is_active=$19, starts_at=$20, ends_at=$21,
		   updated_by=$22, updated_at=now()
		 WHERE id = $1
		 RETURNING `+heroSlideAdminCols,
		id, sl.Kind, sl.KickerID, sl.KickerEN, sl.TitleID, sl.TitleEN,
		sl.BodyID, sl.BodyEN, sl.CTALabelID, sl.CTALabelEN, sl.CTAHref,
		sl.SecondaryLabelID, sl.SecondaryLabelEN, sl.SecondaryHref,
		sl.NovelSlug, sl.ImageURL, sl.Glyph, sl.SortOrder, sl.IsActive,
		sl.StartsAt, sl.EndsAt, u.ID))
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "hero_slide_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "hero_slide.update", "hero_slide", id,
		map[string]any{"kind": updated.Kind, "is_active": updated.IsActive}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	s.enrichHeroNovel(ctx, &updated)
	writeJSON(w, http.StatusOK, map[string]any{"slide": updated})
}

func (s *server) deleteHeroSlide(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionHeroManage) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "hero_slide_not_found")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var kind, titleID string
	err = tx.QueryRow(ctx,
		`DELETE FROM hero_slides WHERE id = $1 RETURNING kind, title_id`, id).
		Scan(&kind, &titleID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "hero_slide_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "hero_slide.delete", "hero_slide", id,
		map[string]any{"kind": kind, "title_id": titleID}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// uploadHeroBanner: POST /admin/hero-slides/banner-upload — staff
// upload a banner image (same sanitised raster guard as covers),
// returns {"image_url": "/uploads/banners/…"}. The slide form then
// saves that path in image_url.
func (s *server) uploadHeroBanner(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionHeroManage) {
		return
	}
	path, ok := s.saveImageUpload(w, r, "banner", "banners")
	if !ok {
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"image_url": path})
}

type moveHeroSlideBody struct {
	Direction string `json:"direction"`
}

// moveHeroSlide swaps a slide with its neighbour and renormalises
// sort_order to 10, 20, 30, ... so repeated moves never collide or
// drift. Moving the first slide up / last slide down is a no-op that
// still returns the full ordered list. The whole reorder runs in one
// transaction under a table lock, so concurrent admin edits cannot
// interleave into a half-swapped order.
func (s *server) moveHeroSlide(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionHeroManage) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "hero_slide_not_found")
		return
	}
	var body moveHeroSlideBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	if body.Direction != "up" && body.Direction != "down" {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}

	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(r.Context()) }()

	if _, err := tx.Exec(r.Context(),
		`LOCK TABLE hero_slides IN SHARE ROW EXCLUSIVE MODE`); err != nil {
		s.serverError(w, err)
		return
	}
	rows, err := tx.Query(r.Context(),
		`SELECT `+heroSlideAdminCols+` FROM hero_slides
		  ORDER BY sort_order, created_at, id`)
	if err != nil {
		s.serverError(w, err)
		return
	}
	slides, err := collectAdminSlides(rows)
	rows.Close()
	if err != nil {
		s.serverError(w, err)
		return
	}

	idx := -1
	for i, sl := range slides {
		if strings.EqualFold(sl.ID, id) {
			idx = i
			break
		}
	}
	if idx < 0 {
		writeError(w, http.StatusNotFound, "hero_slide_not_found")
		return
	}
	neighbour := idx - 1
	if body.Direction == "down" {
		neighbour = idx + 1
	}
	moved := neighbour >= 0 && neighbour < len(slides)
	if moved {
		slides[idx], slides[neighbour] = slides[neighbour], slides[idx]
	}
	for i := range slides {
		want := (i + 1) * 10
		if slides[i].SortOrder == want {
			continue
		}
		if _, err := tx.Exec(r.Context(),
			`UPDATE hero_slides
			    SET sort_order = $2, updated_by = $3, updated_at = now()
			  WHERE id = $1`, slides[i].ID, want, u.ID); err != nil {
			s.serverError(w, err)
			return
		}
	}

	if moved {
		if err := auditAdminTx(r.Context(), tx, u.ID, "hero_slide.move",
			"hero_slide", id, map[string]any{"direction": body.Direction}); err != nil {
			s.serverError(w, err)
			return
		}
	}

	// Re-read inside the tx so the response carries fresh audit fields.
	rows, err = tx.Query(r.Context(),
		`SELECT `+heroSlideAdminCols+` FROM hero_slides
		  ORDER BY sort_order, created_at, id`)
	if err != nil {
		s.serverError(w, err)
		return
	}
	slides, err = collectAdminSlides(rows)
	rows.Close()
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	for i := range slides {
		s.enrichHeroNovel(r.Context(), &slides[i])
	}
	writeJSON(w, http.StatusOK, map[string]any{"slides": slides})
}

// --- Super-admin user management -----------------------------------------

type adminUser struct {
	ID          string `json:"id"`
	DisplayName string `json:"display_name"`
	// FullName/AccountType (000059): staff see the legal name
	// (they are the only ones who can change it) and the
	// reader/creator choice behind Classification.
	FullName    string  `json:"full_name"`
	AccountType *string `json:"account_type"`
	Username    *string `json:"username"`
	Email       string  `json:"email"`
	// AkspenRole is the AKSPEN-facing role derived in
	// finalizeAdminUser: member/admin (biasa, custom grant
	// set)/admin_utama (no admin_permissions rows)/super_admin.
	// Stored role alone cannot tell Admin biasa from Admin
	// Utama (both users.role='admin'); PermissionsCustom can.
	AkspenRole        string `json:"akspen_role,omitempty"`
	PermissionsCustom bool   `json:"permissions_custom"`
	// Permissions: set izin Admin biasa, hanya diisi
	// listAdminUsers untuk aktor Super User (UI beri izin di
	// popup Member). Admin Utama = nil (set default).
	Permissions   []string `json:"permissions,omitempty"`
	EmailVerified *bool    `json:"email_verified,omitempty"`
	// Role/Roles are the activity-derived display roles (same
	// composeRoles as /me): a fresh creator reads "creator", an
	// editor with no book reads "editor" — never the stored
	// "author" every creator registration carries. StoredRole
	// stays for the role-change select, the one control that
	// really edits users.role.
	Role       string   `json:"role"`
	Roles      []string `json:"roles"`
	StoredRole string   `json:"stored_role"`
	// Classification is the simple Maulana-facing grouping
	// (2026-12-15): reader vs creator, staff stay admin/super_admin.
	// A writer who also edits/narrates is one Creator with several
	// capability badges, not one ambiguous single role. Derived
	// from role + activity; the stored role model is unchanged.
	Classification string    `json:"classification"`
	Capabilities   []string  `json:"capabilities"`
	CreatedAt      time.Time `json:"created_at"`
	// SuspendedAt hanya diisi listAdminUsers: panel member
	// membutuhkannya untuk status Banned/Aktif + tombol Buka
	// Banned; tanpa ini semua member tampil Aktif.
	SuspendedAt *time.Time `json:"suspended_at,omitempty"`
}

// adminUserCols: capabilities union stored rows with activity-derived
// ones (same derivation as roles.go) plus 'author' only when a book
// exists or writer intent was explicit (become-author: stored
// author on a reader account) — a fresh creator is not Penulis in
// the console either.
const adminCapabilitiesExpr = `COALESCE((SELECT array_agg(capability ORDER BY capability) FROM (
	            SELECT capability FROM user_capabilities WHERE user_id = u.id
	            UNION SELECT 'author' WHERE EXISTS (
	                     SELECT 1 FROM novels WHERE author_id = u.id)
	               OR (u.role = 'author' AND u.account_type = 'reader')
	            UNION SELECT 'translator' WHERE EXISTS (
	              SELECT 1 FROM contracts WHERE worker_id = u.id AND type = 'translation')
	              OR EXISTS (SELECT 1 FROM job_bids b
	                           JOIN marketplace_jobs j ON j.id = b.job_id
	                          WHERE b.bidder_id = u.id AND j.type = 'translation')
	              OR EXISTS (SELECT 1 FROM worker_profiles
	                          WHERE user_id = u.id AND capability = 'translator')
	            UNION SELECT 'editor' WHERE EXISTS (
	              SELECT 1 FROM contracts WHERE worker_id = u.id AND type = 'editor')
	              OR EXISTS (SELECT 1 FROM job_bids b
	                           JOIN marketplace_jobs j ON j.id = b.job_id
	                          WHERE b.bidder_id = u.id AND j.type = 'editor')
	              OR EXISTS (SELECT 1 FROM worker_profiles
	                          WHERE user_id = u.id AND capability = 'editor')
	            UNION SELECT 'illustrator' WHERE EXISTS (
	              SELECT 1 FROM illustrator_profiles WHERE user_id = u.id)
	              OR EXISTS (SELECT 1 FROM illustrator_portfolio WHERE user_id = u.id)
	              OR EXISTS (SELECT 1 FROM cover_bids WHERE bidder_id = u.id)
	              OR EXISTS (SELECT 1 FROM cover_contracts WHERE illustrator_id = u.id)
	            UNION SELECT 'voice_over' WHERE EXISTS (
	              SELECT 1 FROM voice_profiles WHERE user_id = u.id)
	              OR EXISTS (SELECT 1 FROM audiobook_applications WHERE applicant_id = u.id)
	              OR EXISTS (SELECT 1 FROM audiobook_projects WHERE voice_actor_id = u.id)
	          ) caps), '{}')`

const adminUserCols = `u.id::text, u.display_name, u.full_name, u.account_type,
	u.username::text, u.email::text, u.role,
	` + adminCapabilitiesExpr + `,
	u.created_at,
	EXISTS (SELECT 1 FROM admin_permissions ap WHERE ap.user_id = u.id)`

// classifyUser maps account_type (000059, the registration
// choice) to the console grouping. Staff keep their staff role
// labels (the console distinguishes admin from super_admin);
// legacy rows without account_type fall back to role/capabilities.
func classifyUser(role string, accountType *string, capabilities []string) string {
	switch role {
	case "super_admin":
		return "super_admin"
	case "admin":
		return "admin"
	}
	if accountType != nil &&
		(*accountType == "reader" || *accountType == "creator") {
		return *accountType
	}
	if role == "author" || role == "creator" || len(capabilities) > 0 {
		return "creator"
	}
	return "reader"
}

// finalizeAdminUser derives Role/Roles/Classification from the
// scanned stored role + capability badges, exactly like /me
// (composeRoles). Staff keep their member badges too (an admin who
// writes is Penulis as well); the staff role stays primary.
func finalizeAdminUser(usr *adminUser) {
	if usr.Capabilities == nil {
		usr.Capabilities = []string{}
	}
	usr.StoredRole = usr.Role
	usr.Classification = classifyUser(usr.StoredRole, usr.AccountType,
		usr.Capabilities)
	hasBook := false
	caps := make([]string, 0, len(usr.Capabilities))
	for _, c := range usr.Capabilities {
		if c == "author" {
			hasBook = true
			continue
		}
		caps = append(caps, c)
	}
	usr.Roles = composeRoles(usr.StoredRole, usr.AccountType, hasBook, caps)
	usr.Role = usr.Roles[0]
	switch {
	case usr.StoredRole == "super_admin":
		usr.AkspenRole = "super_admin"
	case usr.StoredRole == "admin" && usr.PermissionsCustom:
		usr.AkspenRole = "admin"
	case usr.StoredRole == "admin":
		usr.AkspenRole = "admin_utama"
	default:
		usr.AkspenRole = "member"
	}
}

func scanAdminUser(row pgx.Row) (adminUser, error) {
	var usr adminUser
	err := row.Scan(&usr.ID, &usr.DisplayName, &usr.FullName,
		&usr.AccountType, &usr.Username, &usr.Email, &usr.Role,
		&usr.Capabilities, &usr.CreatedAt, &usr.PermissionsCustom)
	finalizeAdminUser(&usr)
	return usr, err
}

// listAdminUsers searches display_name/full_name/username/email
// (ILIKE, wildcards escaped so q is always a literal substring)
// with limit/offset paging plus the matching total, so the admin
// panel can say honestly "200 dari N" instead of silently
// truncating at the page cap. The platform system user is
// excluded: it is not a person and must never be role-managed.
func (s *server) listAdminUsers(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionUsersList) {
		return
	}
	q := r.URL.Query()
	search := strings.TrimSpace(q.Get("q"))
	if utf8.RuneCountInString(search) > 100 {
		writeError(w, http.StatusBadRequest, "invalid_query")
		return
	}
	limit := 50
	if v := q.Get("limit"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 {
			writeError(w, http.StatusBadRequest, "invalid_query")
			return
		}
		limit = min(n, 200)
	}
	offset := 0
	if v := q.Get("offset"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 0 {
			writeError(w, http.StatusBadRequest, "invalid_query")
			return
		}
		offset = min(n, 100000)
	}

	where := ` FROM users u WHERE u.id <> $1 AND u.deleted_at IS NULL`
	args := []any{coins.PlatformUserID}
	if search != "" {
		esc := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(search)
		args = append(args, "%"+esc+"%")
		where += ` AND (u.display_name ILIKE $2 OR u.full_name ILIKE $2` +
			` OR u.username::text ILIKE $2 OR u.email::text ILIKE $2)`
	}
	var total int
	if err := s.pool.QueryRow(r.Context(),
		`SELECT count(*)`+where, args...).Scan(&total); err != nil {
		s.serverError(w, err)
		return
	}
	query := `SELECT ` + adminUserCols + `, u.suspended_at` + where
	args = append(args, limit, offset)
	query += ` ORDER BY u.created_at DESC, u.id LIMIT $` +
		strconv.Itoa(len(args)-1) + ` OFFSET $` + strconv.Itoa(len(args))

	rows, err := s.pool.Query(r.Context(), query, args...)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	users := []adminUser{}
	for rows.Next() {
		var usr adminUser
		err := rows.Scan(&usr.ID, &usr.DisplayName, &usr.FullName,
			&usr.AccountType, &usr.Username, &usr.Email, &usr.Role,
			&usr.Capabilities, &usr.CreatedAt, &usr.PermissionsCustom,
			&usr.SuspendedAt)
		if err != nil {
			s.serverError(w, err)
			return
		}
		finalizeAdminUser(&usr)
		users = append(users, usr)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	// Super User yang memberi izin: sertakan set izin tiap
	// Admin biasa di halaman ini (satu query, bukan N+1).
	if u.Role == "super_admin" {
		ids := []string{}
		for _, usr := range users {
			if usr.AkspenRole == "admin" {
				ids = append(ids, usr.ID)
			}
		}
		if len(ids) > 0 {
			prows, perr := s.pool.Query(r.Context(),
				`SELECT user_id::text, permission FROM admin_permissions
				  WHERE user_id = ANY($1::uuid[]) AND permission <> $2
				  ORDER BY permission`, ids, customPermissionSentinel)
			if perr == nil {
				byUser := map[string][]string{}
				for prows.Next() {
					var uid, perm string
					if prows.Scan(&uid, &perm) == nil {
						byUser[uid] = append(byUser[uid], perm)
					}
				}
				prows.Close()
				for i := range users {
					if users[i].AkspenRole == "admin" {
						users[i].Permissions = byUser[users[i].ID]
						if users[i].Permissions == nil {
							users[i].Permissions = []string{}
						}
					}
				}
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"users": users, "total": total, "limit": limit,
		"offset": offset, "has_more": offset+len(users) < total,
	})
}

type patchUserFullNameBody struct {
	FullName string `json:"full_name"`
}

// patchUserFullName: PATCH /admin/users/{id}/full-name — the
// ONLY way a full name changes after registration (000059).
// Users cannot edit it themselves (profile patch rejects the
// field) because payout destinations are locked to it; staff
// with user-management permission correct it here, the saved
// payout destination name is synced in the same transaction,
// and the change is audit-logged. Employees may not target
// staff accounts (same guard as delete/suspend).
func (s *server) patchUserFullName(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionUsersManage) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) || strings.EqualFold(id, coins.PlatformUserID) {
		writeError(w, http.StatusNotFound, "user_not_found")
		return
	}
	var body patchUserFullNameBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	fullName, nameCode := validateFullName(body.FullName)
	if nameCode != "" {
		writeError(w, http.StatusBadRequest, nameCode)
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var oldName, targetRole string
	err = tx.QueryRow(ctx,
		`SELECT full_name, role FROM users
		  WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, id).
		Scan(&oldName, &targetRole)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "user_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if !employeeMayTargetAccount(u.Role, targetRole) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if _, err := tx.Exec(ctx,
		`UPDATE users SET full_name = $2, updated_at = now() WHERE id = $1`,
		id, fullName); err != nil {
		s.serverError(w, err)
		return
	}
	tag, err := tx.Exec(ctx,
		`UPDATE payout_destinations SET account_name = $2, updated_at = now()
		  WHERE user_id = $1`, id, fullName)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "user.full_name_change", "user", id,
		map[string]any{
			"from": oldName, "to": fullName,
			"payout_destination_synced": tag.RowsAffected() > 0,
		}); err != nil {
		s.serverError(w, err)
		return
	}
	usr, err := scanAdminUser(tx.QueryRow(ctx,
		`SELECT `+adminUserCols+` FROM users u WHERE u.id = $1`, id))
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": usr})
}

type patchUserRoleBody struct {
	Role string `json:"role"`
}

// patchUserRolePlan maps a requested AKSPEN role to the stored
// role plus what must happen to admin_permissions rows. The model:
// no rows = Admin Utama (full default set), sentinel/granular rows
// = Admin biasa (only explicit grants). Editing someone INTO Admin
// biasa must therefore write the sentinel — the old handler only
// flipped users.role, so a promoted Member silently became Admin
// Utama. Pure, unit-tested.
//
//	permClear      delete all rows (Admin Utama / demosi ke Member)
//	permSentinel   replace rows with sentinel only (promosi
//	               Member/Super -> Admin biasa: grant lama yang
//	               nyangkut tidak boleh bangkit lagi)
//	permEnsure     Admin -> Admin biasa: pertahankan grant kustom
//	               yang ada; Admin Utama (tanpa baris) dapat
//	               sentinel kosong, jadi benar-benar terbatas
type patchUserRolePlan struct {
	akspenRole  string
	storedRole  string
	accountType *string
	permMode    string // "clear" | "sentinel" | "ensure"
	custom      bool   // permissions_custom sesudah perubahan
}

func planPatchUserRole(oldStoredRole string, requested string) (patchUserRolePlan, bool) {
	switch requested {
	case "reader", "author":
		// Legacy stored roles; AKSPEN-facing both are Member.
		return patchUserRolePlan{akspenRole: "member", storedRole: requested,
			accountType: accountTypeForRole(requested), permMode: "clear"}, true
	}
	akspenRole, storedRole, accountType, customPerms, ok := akspenCreateRole(requested)
	if !ok || requested == "" || akspenRole == "super_admin" {
		// Super User tidak pernah lahir dari patch peran (hanya
		// akun baru via POST /admin/users oleh Super User).
		return patchUserRolePlan{}, false
	}
	plan := patchUserRolePlan{akspenRole: akspenRole, storedRole: storedRole,
		accountType: accountType, custom: customPerms}
	switch {
	case akspenRole == "admin" && oldStoredRole == "admin":
		plan.permMode = "ensure"
	case akspenRole == "admin":
		plan.permMode = "sentinel"
	default: // member / admin_utama
		plan.permMode = "clear"
	}
	return plan, true
}

// patchUserRole changes a user's role (PATCH /admin/users/{id}/role,
// Super User only via route + actionRoleChange). Accepts AKSPEN
// roles member|admin|admin_utama plus legacy reader|author;
// super_admin is rejected here. Guard rails: a super admin cannot
// change their own role and the platform system user is untouchable
// (404). Demoting an admin — or another super admin — is allowed.
func (s *server) patchUserRole(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionRoleChange) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "user_not_found")
		return
	}
	var body patchUserRoleBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	requested := strings.ToLower(strings.TrimSpace(body.Role))
	if strings.EqualFold(id, u.ID) {
		writeError(w, http.StatusBadRequest, "cannot_change_own_role")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var oldRole string
	var oldCustom bool
	err = tx.QueryRow(ctx,
		`SELECT role,
		        EXISTS (SELECT 1 FROM admin_permissions
		                 WHERE user_id = users.id)
		   FROM users
		  WHERE id = $1 AND id <> $2 AND deleted_at IS NULL FOR UPDATE`,
		id, coins.PlatformUserID).Scan(&oldRole, &oldCustom)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "user_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	plan, ok := planPatchUserRole(oldRole, requested)
	if !ok {
		writeError(w, http.StatusBadRequest, "invalid_role")
		return
	}
	if _, err := tx.Exec(ctx,
		`UPDATE users SET role = $2, account_type = $3, updated_at = now()
		  WHERE id = $1`,
		id, plan.storedRole, plan.accountType); err != nil {
		s.serverError(w, err)
		return
	}
	// Sentinel/grant rows dalam transaksi yang sama: tidak ada
	// jendela Admin biasa tanpa baris (= Admin Utama penuh).
	switch plan.permMode {
	case "clear":
		if _, err := tx.Exec(ctx,
			`DELETE FROM admin_permissions WHERE user_id = $1`, id); err != nil {
			s.serverError(w, err)
			return
		}
	case "sentinel":
		if err := setAdminPermissionsTx(ctx, tx, u.ID, id, nil, false); err != nil {
			s.serverError(w, err)
			return
		}
	case "ensure":
		// Grant kustom yang ada dipertahankan apa adanya;
		// sentinel disisipkan hanya bila belum ada baris sama
		// sekali (Admin Utama -> Admin biasa) atau grant lama
		// belum punya sentinel.
		if _, err := tx.Exec(ctx,
			`INSERT INTO admin_permissions (user_id, permission, granted_by)
			 VALUES ($1, $2, $3)
			 ON CONFLICT (user_id, permission) DO NOTHING`,
			id, customPermissionSentinel, u.ID); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if oldRole != plan.storedRole || oldCustom != plan.custom {
		// Privilege level changed (termasuk Admin Utama <->
		// Admin biasa yang stored role-nya sama): sesi lama
		// mati, login ulang dengan level baru.
		if _, err := tx.Exec(ctx,
			`UPDATE refresh_tokens SET revoked_at = now(),
			        revoked_reason = 'logout'
			  WHERE user_id = $1 AND revoked_at IS NULL`, id); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if err := auditAdminTx(ctx, tx, u.ID, "user.role_change", "user", id,
		map[string]any{"from": oldRole, "to": plan.storedRole,
			"akspen_role":        plan.akspenRole,
			"permissions_custom": plan.custom}); err != nil {
		s.serverError(w, err)
		return
	}
	usr, err := scanAdminUser(tx.QueryRow(ctx,
		`SELECT `+adminUserCols+` FROM users u WHERE u.id = $1`, id))
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": usr})
}

type patchPartnerBody struct {
	Granted *bool `json:"granted"`
}

// patchUserPartner grants/revokes the owner-verified partner
// capability (publisher/animator/short-drama). Partner is the one
// capability that is never self-assignable (setCapability rejects
// it) and never activity-derived (roles.go), so this owner-only
// endpoint is its only grant path; the owner cannot grant/revoke
// their own partner status either. The capability row and the audit entry
// commit in one transaction; the platform system user is untouchable
// (404, as in patchUserRole). Idempotent: granting an existing
// partner / revoking a non-partner succeeds and still audits.
func (s *server) patchUserPartner(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionPartnerChange) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "user_not_found")
		return
	}
	var body patchPartnerBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	if body.Granted == nil {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if strings.EqualFold(id, u.ID) {
		writeError(w, http.StatusBadRequest, "cannot_change_own_partner")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var exists bool
	err = tx.QueryRow(ctx,
		`SELECT true FROM users WHERE id = $1 AND id <> $2 FOR UPDATE`,
		id, coins.PlatformUserID).Scan(&exists)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "user_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	var wasPartner bool
	if err := tx.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM user_capabilities
		                 WHERE user_id = $1 AND capability = 'partner')`,
		id).Scan(&wasPartner); err != nil {
		s.serverError(w, err)
		return
	}
	if *body.Granted {
		if _, err := tx.Exec(ctx,
			`INSERT INTO user_capabilities (user_id, capability, bio)
			 VALUES ($1, 'partner', '')
			 ON CONFLICT (user_id, capability) DO NOTHING`, id); err != nil {
			s.serverError(w, err)
			return
		}
	} else {
		if _, err := tx.Exec(ctx,
			`DELETE FROM user_capabilities
			  WHERE user_id = $1 AND capability = 'partner'`, id); err != nil {
			s.serverError(w, err)
			return
		}
	}
	action := "user.partner_revoke"
	if *body.Granted {
		action = "user.partner_grant"
	}
	if err := auditAdminTx(ctx, tx, u.ID, action, "user", id,
		map[string]any{"capability": "partner",
			"from": wasPartner, "to": *body.Granted}); err != nil {
		s.serverError(w, err)
		return
	}
	usr, err := scanAdminUser(tx.QueryRow(ctx,
		`SELECT `+adminUserCols+` FROM users u WHERE u.id = $1`, id))
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": usr})
}

// --- Coin abuse flags & manual adjustment ------------------------------------
//
// The abuse-flag queue (coin_abuse_flags) and dispute state used to be
// write-only: flags were created by the heartbeat velocity check but
// no endpoint could review them, and a confirmed flag (which holds
// free-coin rewards) could never be set or cleared. These admin
// endpoints close that loop, plus the manual coin adjustment from
// COIN_SPEC §5 (support refunds / penalties), always through the
// ledger with a caller-supplied idempotency key.

type abuseFlag struct {
	ID              string           `json:"id"`
	UserID          string           `json:"user_id"`
	DisplayName     string           `json:"display_name"`
	Email           string           `json:"email"`
	Reason          string           `json:"reason"`
	RiskScore       int              `json:"risk_score"`
	Evidence        string           `json:"evidence"`
	Status          string           `json:"status"`
	CreatedAt       time.Time        `json:"created_at"`
	ResolvedAt      *time.Time       `json:"resolved_at"`
	RelatedAccounts []map[string]any `json:"related_accounts"`
	DeviceDetail    map[string]any   `json:"device_detail"`
}

func (s *server) listAbuseFlags(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionFlagsResolve) {
		return
	}
	status := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("status")))
	if status == "" {
		status = "open"
	}
	if status != "open" && status != "reviewed" && status != "dismissed" &&
		status != "confirmed" && status != "all" {
		writeError(w, http.StatusBadRequest, "invalid_query")
		return
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT f.id::text, f.user_id::text, `+staffDisplayNameSQL+`, u.email::text,
		        f.reason, f.risk_score,
		        f.evidence::text, f.status, f.created_at, f.resolved_at
		   FROM coin_abuse_flags f
		   JOIN users u ON u.id = f.user_id
		  WHERE ($1 = 'all' OR f.status = $1)
		  ORDER BY f.created_at DESC LIMIT 100`, status)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	flags := []abuseFlag{}
	for rows.Next() {
		var f abuseFlag
		if err := rows.Scan(&f.ID, &f.UserID, &f.DisplayName, &f.Email,
			&f.Reason, &f.RiskScore,
			&f.Evidence, &f.Status, &f.CreatedAt, &f.ResolvedAt); err != nil {
			s.serverError(w, err)
			return
		}
		flags = append(flags, f)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	for i := range flags {
		flags[i].RelatedAccounts = s.relatedAccountsForEvidence(r.Context(), []byte(flags[i].Evidence), flags[i].UserID)
		flags[i].DeviceDetail = s.userDeviceDetail(r.Context(), flags[i].UserID)
	}
	writeJSON(w, http.StatusOK, map[string]any{"flags": flags})
}

type resolveAbuseFlagBody struct {
	Status string `json:"status"` // reviewed | dismissed | confirmed
}

func (s *server) resolveAbuseFlag(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionFlagsResolve) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "flag_not_found")
		return
	}
	var body resolveAbuseFlagBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	status := strings.ToLower(strings.TrimSpace(body.Status))
	if status != "reviewed" && status != "dismissed" && status != "confirmed" {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var flaggedUserID, flaggedRole, reason, flagStatus string
	err = tx.QueryRow(ctx,
		`SELECT f.user_id::text, u.role, f.reason, f.status
		   FROM coin_abuse_flags f
		   JOIN users u ON u.id = f.user_id
		  WHERE f.id = $1
		  FOR UPDATE OF f`, id).
		Scan(&flaggedUserID, &flaggedRole, &reason, &flagStatus)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "flag_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if flagStatus != "open" && flagStatus != "reviewed" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	// Same targeting rule as the queue action endpoint
	// (abuseFlagAction): a regular admin may not act on a staff
	// account's flag at all — including their own — while the
	// owner (super_admin) may mark reviewed/dismiss a flag on
	// their own account (queue hygiene, audit-logged below).
	// Confirming your own flag stays forbidden even for the
	// owner: it holds rewards, a punitive self-action.
	if !employeeMayTargetAccount(u.Role, flaggedRole) ||
		(flaggedUserID == u.ID && status == "confirmed") {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if _, err := tx.Exec(ctx,
		`UPDATE coin_abuse_flags
		    SET status = $2,
		        resolved_at = CASE WHEN $2 = 'reviewed' THEN NULL
		                           ELSE now() END,
		        reviewed_by = $3
		  WHERE id = $1`, id, status, u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "coin_abuse_flag.resolve",
		"coin_abuse_flag", id, map[string]any{
			"status": status, "flagged_user_id": flaggedUserID, "reason": reason,
			"self_action": flaggedUserID == u.ID,
		}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "status": status})
}

type adjustCoinsBody struct {
	UserID         string `json:"user_id"`
	Amount         int64  `json:"amount"`
	Reason         string `json:"reason"`
	IdempotencyKey string `json:"idempotency_key"`
}

// maxAdminCoinAdjust bounds a single manual adjustment. Chapter prices
// top out at 1000 coins; 10000 is already a large support correction.
// Anything bigger should be several deliberate, separately audited
// adjustments, not one fat-fingered (or compromised-admin) request.
const maxAdminCoinAdjust = 10000

// adjustCoins: POST /admin/coins/adjust (admin + super_admin; The one endpoint
// where an amount comes from the client — because the client is the
// owner making a deliberate, audited correction. Employees are
// rejected before the body is even read. Guard rails: the owner can
// never adjust their OWN balance (or the platform user's), the
// amount is capped (maxAdminCoinAdjust), a reason is required, and the
// idempotency key is bound to actor+target so one admin's key can
// never replay another admin's (or another target's) adjustment. The
// ledger row and the admin_audit_log row commit in one transaction.
func (s *server) adjustCoins(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionCoinAdjust) {
		return
	}
	var body adjustCoinsBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	body.Reason = strings.TrimSpace(body.Reason)
	if !uuidRe.MatchString(body.UserID) ||
		strings.EqualFold(body.UserID, coins.PlatformUserID) ||
		body.Amount == 0 || body.Amount > maxAdminCoinAdjust ||
		body.Amount < -maxAdminCoinAdjust ||
		body.Reason == "" || utf8.RuneCountInString(body.Reason) > 500 ||
		len(body.IdempotencyKey) < 8 || len(body.IdempotencyKey) > 128 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if strings.EqualFold(body.UserID, u.ID) {
		writeError(w, http.StatusBadRequest, "cannot_adjust_own_coins")
		return
	}
	var targetRole string
	err := s.pool.QueryRow(r.Context(),
		`SELECT role FROM users WHERE id = $1 AND deleted_at IS NULL`,
		body.UserID).Scan(&targetRole)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "user_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	// Maulana 2026-12-15: employees may adjust coins too, but never
	// a staff account's balance.
	if !employeeMayTargetAccount(u.Role, targetRole) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	meta, _ := json.Marshal(map[string]any{
		"reason": body.Reason, "admin_id": u.ID,
	})
	kind := coins.KindAdjustment
	if body.Amount < 0 {
		kind = coins.KindPenalty
	}
	ctx := r.Context()
	tx, err := s.sqlDB.BeginTx(ctx, nil)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback() }()
	balance, granted, err := coins.GrantCoinsTx(ctx, tx, coins.Grant{
		UserID: body.UserID,
		Amount: body.Amount,
		Kind:   kind,
		// Bound to actor + target: the same client key from a
		// different owner account, or for a different user, is a distinct
		// adjustment; only the exact retry replays.
		IdempotencyKey: fmt.Sprintf("admin-adjust:%s:%s:%s",
			u.ID, strings.ToLower(body.UserID), body.IdempotencyKey),
		RefType:  "admin_adjustment",
		RefID:    u.ID,
		Metadata: string(meta),
	})
	if errors.Is(err, coins.ErrInsufficientBalance) {
		writeError(w, http.StatusConflict, "insufficient_balance")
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
	if granted {
		// A replay (granted=false) was already audited by the
		// original request; auditing again would double-count it.
		if err := auditAdminSQLTx(ctx, tx, u.ID, "coins.adjust", "user", body.UserID,
			map[string]any{
				"amount": body.Amount, "reason": body.Reason,
				"balance_after": balance,
			}); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if err := tx.Commit(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"balance": balance, "granted": granted,
	})
}

type releaseDisputeHoldsBody struct {
	Outcome string `json:"outcome"` // worker | writer
}

// releaseDisputeHolds: POST /admin/contracts/{id}/dispute-holds/release
// (employee or owner; employees may not release holds on a contract
// whose writer/worker is a staff account). While a contract is disputed, its revenue share from chapter
// unlocks is held by the platform (dispute_hold ledger rows, see
// coins.ReleaseDisputeHoldsTx). After the dispute is resolved
// (marketplace resolve: resume -> active, cancel -> cancelled) an admin
// releases the holds here: outcome "worker" pays the translator/editor,
// "writer" pays the writer. The outcome must match the resolution
// (cancelled -> writer, otherwise worker) and the contract must no
// longer be disputed, so holds can never be released mid-dispute or to
// the wrong side by a stray request. Re-running is a no-op.
func (s *server) releaseDisputeHolds(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionHoldsRelease) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "contract_not_found")
		return
	}
	var body releaseDisputeHoldsBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	outcome := strings.ToLower(strings.TrimSpace(body.Outcome))
	if outcome != "worker" && outcome != "writer" {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	ctx := r.Context()
	tx, err := s.sqlDB.BeginTx(ctx, nil)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback() }()
	var status, writerRole, workerRole string
	err = tx.QueryRowContext(ctx,
		`SELECT c.status, wu.role, ku.role
		   FROM contracts c
		   JOIN users wu ON wu.id = c.writer_id
		   JOIN users ku ON ku.id = c.worker_id
		  WHERE c.id = $1 FOR UPDATE OF c`, id).
		Scan(&status, &writerRole, &workerRole)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "contract_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if !employeeMayTargetAccount(u.Role, writerRole) ||
		!employeeMayTargetAccount(u.Role, workerRole) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if status == "disputed" {
		writeError(w, http.StatusConflict, "contract_still_disputed")
		return
	}
	if (status == "cancelled") != (outcome == "writer") {
		writeError(w, http.StatusConflict, "outcome_mismatch")
		return
	}
	released, total, err := coins.ReleaseDisputeHoldsTx(ctx, tx, id, outcome)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if released > 0 {
		if err := auditAdminSQLTx(ctx, tx, u.ID, "contract.dispute_holds_release",
			"contract", id, map[string]any{
				"outcome": outcome, "released": released, "total_coins": total,
				"contract_status": status,
			}); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if err := tx.Commit(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok": true, "released": released, "total_coins": total,
	})
}
