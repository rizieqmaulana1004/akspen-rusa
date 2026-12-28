package app

// Admin-customisable homepage sections (Maulana, 2026-12-16):
// console CRUD over home_sections; the homepage renders visible
// sections in sort order and resolves each section's novel source
// (popular/rating/updated/completed/editor/genre/tag/status/manual).

import (
	"errors"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

var homeSectionKinds = map[string]bool{
	"materi": true, "novel": true, "badge": true, "tanya_ai": true, "praktik": true, "tools": true, "pengumuman": true,
}

var homeSectionDisplayStyles = map[string]bool{
	"auto": true, "rows": true, "podium": true, "grid": true,
}

var homeSectionRankMetrics = map[string]bool{
	"readers": true, "likes": true, "rating": true,
}

var homeSectionSources = map[string]bool{
	"popular": true, "rating": true, "updated": true, "completed": true,
	"editor": true, "genre": true, "tag": true, "status": true,
	"manual": true, "none": true, "facet": true, "contest": true,
}

type homeSection struct {
	ID            string    `json:"id"`
	Kind          string    `json:"kind"`
	TitleID       string    `json:"title_id"`
	TitleEN       string    `json:"title_en"`
	SourceType    string    `json:"source_type"`
	SourceValue   string    `json:"source_value"`
	NovelSlugs    []string  `json:"novel_slugs"`
	ItemLimit     int       `json:"item_limit"`
	SortOrder     int       `json:"sort_order"`
	IsVisible     bool      `json:"is_visible"`
	DisplayStyle  string    `json:"display_style"`
	RankMetric    string    `json:"rank_metric"`
	ShowRankBadge bool      `json:"show_rank_badge"`
	CreatedAt     time.Time `json:"created_at"`
	UpdatedAt     time.Time `json:"updated_at"`
}

const homeSectionCols = `id::text, kind, title_id, title_en, source_type,
	source_value, novel_slugs, item_limit, sort_order, is_visible,
	display_style, rank_metric, show_rank_badge,
	created_at, updated_at`

func scanHomeSection(row pgx.Row) (homeSection, error) {
	var s homeSection
	err := row.Scan(&s.ID, &s.Kind, &s.TitleID, &s.TitleEN, &s.SourceType,
		&s.SourceValue, &s.NovelSlugs, &s.ItemLimit, &s.SortOrder,
		&s.IsVisible, &s.DisplayStyle, &s.RankMetric, &s.ShowRankBadge,
		&s.CreatedAt, &s.UpdatedAt)
	if s.NovelSlugs == nil {
		s.NovelSlugs = []string{}
	}
	return s, err
}

func collectHomeSections(rows pgx.Rows) ([]homeSection, error) {
	sections := []homeSection{}
	for rows.Next() {
		s, err := scanHomeSection(rows)
		if err != nil {
			return nil, err
		}
		sections = append(sections, s)
	}
	return sections, rows.Err()
}

// listPublicHomeSections: GET /home-sections — visible, in order.
func (s *server) listPublicHomeSections(w http.ResponseWriter, r *http.Request) {
	rows, err := s.pool.Query(r.Context(),
		`SELECT `+homeSectionCols+` FROM home_sections
		  WHERE is_visible ORDER BY sort_order, created_at, id
		  LIMIT 100`)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	sections, err := collectHomeSections(rows)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"sections": sections})
}

func (s *server) adminListHomeSections(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionHeroManage) {
		return
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT `+homeSectionCols+` FROM home_sections
		  ORDER BY sort_order, created_at, id`)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	sections, err := collectHomeSections(rows)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"sections": sections})
}

type homeSectionBody struct {
	Kind          optional[string]   `json:"kind"`
	TitleID       optional[string]   `json:"title_id"`
	TitleEN       optional[string]   `json:"title_en"`
	SourceType    optional[string]   `json:"source_type"`
	SourceValue   optional[string]   `json:"source_value"`
	NovelSlugs    optional[[]string] `json:"novel_slugs"`
	ItemLimit     optional[int]      `json:"item_limit"`
	SortOrder     optional[int]      `json:"sort_order"`
	IsVisible     optional[bool]     `json:"is_visible"`
	DisplayStyle  optional[string]   `json:"display_style"`
	RankMetric    optional[string]   `json:"rank_metric"`
	ShowRankBadge optional[bool]     `json:"show_rank_badge"`
}

func (b *homeSectionBody) applyTo(s *homeSection) bool {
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
	if !(str(b.Kind, &s.Kind) && str(b.TitleID, &s.TitleID) &&
		str(b.TitleEN, &s.TitleEN) && str(b.SourceType, &s.SourceType) &&
		str(b.SourceValue, &s.SourceValue) &&
		str(b.DisplayStyle, &s.DisplayStyle) &&
		str(b.RankMetric, &s.RankMetric)) {
		return false
	}
	if b.NovelSlugs.Set {
		if b.NovelSlugs.Value == nil {
			s.NovelSlugs = []string{}
		} else {
			s.NovelSlugs = *b.NovelSlugs.Value
		}
	}
	if b.ItemLimit.Set {
		if b.ItemLimit.Value == nil {
			return false
		}
		s.ItemLimit = *b.ItemLimit.Value
	}
	if b.SortOrder.Set {
		if b.SortOrder.Value == nil {
			return false
		}
		s.SortOrder = *b.SortOrder.Value
	}
	if b.IsVisible.Set {
		if b.IsVisible.Value == nil {
			return false
		}
		s.IsVisible = *b.IsVisible.Value
	}
	if b.ShowRankBadge.Set {
		if b.ShowRankBadge.Value == nil {
			return false
		}
		s.ShowRankBadge = *b.ShowRankBadge.Value
	}
	return true
}

func validateHomeSection(s *homeSection) string {
	s.Kind = strings.ToLower(strings.TrimSpace(s.Kind))
	s.TitleID = strings.TrimSpace(s.TitleID)
	s.TitleEN = strings.TrimSpace(s.TitleEN)
	s.SourceType = strings.ToLower(strings.TrimSpace(s.SourceType))
	s.SourceValue = strings.ToLower(strings.TrimSpace(s.SourceValue))
	s.DisplayStyle = strings.ToLower(strings.TrimSpace(s.DisplayStyle))
	if s.DisplayStyle == "" {
		s.DisplayStyle = "auto"
	}
	s.RankMetric = strings.ToLower(strings.TrimSpace(s.RankMetric))
	if s.RankMetric == "" {
		s.RankMetric = "readers"
	}
	if s.ItemLimit == 0 {
		s.ItemLimit = 10
	}
	if !homeSectionKinds[s.Kind] || !homeSectionSources[s.SourceType] ||
		!homeSectionDisplayStyles[s.DisplayStyle] ||
		!homeSectionRankMetrics[s.RankMetric] ||
		utf8.RuneCountInString(s.TitleID) > 120 ||
		utf8.RuneCountInString(s.TitleEN) > 120 ||
		s.ItemLimit < 1 || s.ItemLimit > 30 ||
		len(s.NovelSlugs) > 30 {
		return "invalid_body"
	}
	// Genre/tag/status sources need a slug/status value.
	switch s.SourceType {
	case "genre", "tag":
		if !slugRe.MatchString(s.SourceValue) {
			return "invalid_body"
		}
	case "facet":
		// "facet:value" from the dynamic taxonomy (genre, mood,
		// character, plot, world, ...), e.g. "mood:dark".
		facet, value, ok := strings.Cut(s.SourceValue, ":")
		if !ok || !slugRe.MatchString(facet) || !slugRe.MatchString(value) {
			return "invalid_body"
		}
	case "status":
		if s.SourceValue != "ongoing" && s.SourceValue != "completed" &&
			s.SourceValue != "hiatus" {
			return "invalid_body"
		}
	case "manual", "contest":
		// Contest: admin picks the entered novels; the reader
		// side orders them by rank_metric (no invented points).
		if len(s.NovelSlugs) == 0 {
			return "invalid_body"
		}
	}
	seen := map[string]bool{}
	cleaned := s.NovelSlugs[:0]
	for _, slug := range s.NovelSlugs {
		slug = strings.ToLower(strings.TrimSpace(slug))
		if !slugRe.MatchString(slug) {
			return "invalid_body"
		}
		if !seen[slug] {
			seen[slug] = true
			cleaned = append(cleaned, slug)
		}
	}
	s.NovelSlugs = cleaned
	if s.NovelSlugs == nil {
		s.NovelSlugs = []string{}
	}
	return ""
}

func (s *server) adminCreateHomeSection(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionHeroManage) {
		return
	}
	var body homeSectionBody
	if !decodeStrict(w, r, &body, 16384, false) {
		return
	}
	sec := homeSection{Kind: "materi", SourceType: "none", IsVisible: true, DisplayStyle: "auto", RankMetric: "readers", ShowRankBadge: true}
	if !body.applyTo(&sec) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if code := validateHomeSection(&sec); code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if !body.SortOrder.Set || sec.SortOrder == 0 {
		var maxOrder int
		if err := tx.QueryRow(ctx,
			`SELECT COALESCE(MAX(sort_order), 0) FROM home_sections`).
			Scan(&maxOrder); err != nil {
			s.serverError(w, err)
			return
		}
		sec.SortOrder = maxOrder + 10
	}
	created, err := scanHomeSection(tx.QueryRow(ctx, `
		INSERT INTO home_sections (kind, title_id, title_en, source_type,
		  source_value, novel_slugs, item_limit, sort_order, is_visible,
		  display_style, rank_metric, show_rank_badge)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
		RETURNING `+homeSectionCols,
		sec.Kind, sec.TitleID, sec.TitleEN, sec.SourceType, sec.SourceValue,
		sec.NovelSlugs, sec.ItemLimit, sec.SortOrder, sec.IsVisible,
		sec.DisplayStyle, sec.RankMetric, sec.ShowRankBadge))
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "home_section.create",
		"home_section", created.ID,
		map[string]any{"kind": created.Kind, "title_id": created.TitleID}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"section": created})
}

func (s *server) adminPatchHomeSection(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionHeroManage) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "home_section_not_found")
		return
	}
	var body homeSectionBody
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
	sec, err := scanHomeSection(tx.QueryRow(ctx,
		`SELECT `+homeSectionCols+` FROM home_sections WHERE id = $1 FOR UPDATE`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "home_section_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if !body.applyTo(&sec) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if code := validateHomeSection(&sec); code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	updated, err := scanHomeSection(tx.QueryRow(ctx, `
		UPDATE home_sections SET kind=$2, title_id=$3, title_en=$4,
		  source_type=$5, source_value=$6, novel_slugs=$7, item_limit=$8,
		  sort_order=$9, is_visible=$10, display_style=$11,
		  rank_metric=$12, show_rank_badge=$13, updated_at=now()
		 WHERE id = $1 RETURNING `+homeSectionCols,
		id, sec.Kind, sec.TitleID, sec.TitleEN, sec.SourceType,
		sec.SourceValue, sec.NovelSlugs, sec.ItemLimit, sec.SortOrder,
		sec.IsVisible, sec.DisplayStyle, sec.RankMetric, sec.ShowRankBadge))
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "home_section.update",
		"home_section", id,
		map[string]any{"kind": updated.Kind, "is_visible": updated.IsVisible}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"section": updated})
}

func (s *server) adminDeleteHomeSection(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionHeroManage) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "home_section_not_found")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	tag, err := tx.Exec(ctx, `DELETE FROM home_sections WHERE id = $1`, id)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "home_section_not_found")
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "home_section.delete",
		"home_section", id, map[string]any{}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *server) adminMoveHomeSection(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionHeroManage) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "home_section_not_found")
		return
	}
	var body moveHeroSlideBody
	if !decodeStrict(w, r, &body, 1024, false) {
		return
	}
	if body.Direction != "up" && body.Direction != "down" {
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
	if _, err := tx.Exec(ctx,
		`LOCK TABLE home_sections IN SHARE ROW EXCLUSIVE MODE`); err != nil {
		s.serverError(w, err)
		return
	}
	rows, err := tx.Query(ctx,
		`SELECT `+homeSectionCols+` FROM home_sections
		  ORDER BY sort_order, created_at, id`)
	if err != nil {
		s.serverError(w, err)
		return
	}
	sections, err := collectHomeSections(rows)
	rows.Close()
	if err != nil {
		s.serverError(w, err)
		return
	}
	idx := -1
	for i, sec := range sections {
		if strings.EqualFold(sec.ID, id) {
			idx = i
			break
		}
	}
	if idx < 0 {
		writeError(w, http.StatusNotFound, "home_section_not_found")
		return
	}
	neighbour := idx - 1
	if body.Direction == "down" {
		neighbour = idx + 1
	}
	if neighbour >= 0 && neighbour < len(sections) {
		sections[idx], sections[neighbour] = sections[neighbour], sections[idx]
		for i := range sections {
			want := (i + 1) * 10
			if sections[i].SortOrder == want {
				continue
			}
			sections[i].SortOrder = want
			if _, err := tx.Exec(ctx,
				`UPDATE home_sections SET sort_order = $2, updated_at = now()
				  WHERE id = $1`, sections[i].ID, want); err != nil {
				s.serverError(w, err)
				return
			}
		}
		if err := auditAdminTx(ctx, tx, u.ID, "home_section.move",
			"home_section", id,
			map[string]any{"direction": body.Direction}); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"sections": sections})
}
