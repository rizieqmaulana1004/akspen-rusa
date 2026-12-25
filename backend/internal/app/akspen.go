package app

// AKSPEN RUSA dynamic content (2026-12-25): materials are articles
// managed by admins in /admin, and the homepage configuration
// (hero, announcement, featured material/event/novels, section
// order/visibility) is stored server-side. Public reads never
// expose drafts; writes require staff actions.

import (
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

type akspenMaterial struct {
	ID          string     `json:"id"`
	Slug        string     `json:"slug"`
	Title       string     `json:"title"`
	Theme       string     `json:"theme"`
	Summary     string     `json:"summary"`
	Body        string     `json:"body,omitempty"`
	ImageURL    string     `json:"image_url"`
	Level       string     `json:"level"`
	Duration    string     `json:"duration"`
	Keywords    []string   `json:"keywords"`
	Status      string     `json:"status"` // draft | published | hold
	SortOrder   int        `json:"sort_order"`
	CreatedAt   time.Time  `json:"created_at"`
	UpdatedAt   time.Time  `json:"updated_at"`
	PublishedAt *time.Time `json:"published_at,omitempty"`
}

const akspenMaterialCols = `id::text, slug, title, theme, summary, body,
	image_url, level, duration, keywords, status, sort_order,
	created_at, updated_at, published_at`

func scanAkspenMaterial(row pgx.Row) (akspenMaterial, error) {
	var m akspenMaterial
	err := row.Scan(&m.ID, &m.Slug, &m.Title, &m.Theme, &m.Summary, &m.Body,
		&m.ImageURL, &m.Level, &m.Duration, &m.Keywords, &m.Status,
		&m.SortOrder, &m.CreatedAt, &m.UpdatedAt, &m.PublishedAt)
	if m.Keywords == nil {
		m.Keywords = []string{}
	}
	return m, err
}

func collectAkspenMaterials(rows pgx.Rows) ([]akspenMaterial, error) {
	out := []akspenMaterial{}
	for rows.Next() {
		m, err := scanAkspenMaterial(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

// GET /akspen-materials?q=&tema= — published + hold (Segera), no
// drafts, body omitted from the list.
func (s *server) listAkspenMaterials(w http.ResponseWriter, r *http.Request) {
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	tema := strings.TrimSpace(r.URL.Query().Get("tema"))
	rows, err := s.pool.Query(r.Context(),
		`SELECT `+akspenMaterialCols+` FROM akspen_materials
		  WHERE status IN ('published','hold')
		    AND ($1 = '' OR theme = $1)
		    AND ($2 = '' OR title ILIKE '%'||$2||'%' OR theme ILIKE '%'||$2||'%'
		         OR summary ILIKE '%'||$2||'%' OR $2 = ANY(keywords))
		  ORDER BY sort_order, created_at, id LIMIT 200`, tema, q)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	materials, err := collectAkspenMaterials(rows)
	if err != nil {
		s.serverError(w, err)
		return
	}
	themes := []string{}
	seen := map[string]bool{}
	for i := range materials {
		materials[i].Body = ""
		if !seen[materials[i].Theme] {
			seen[materials[i].Theme] = true
			themes = append(themes, materials[i].Theme)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"materials": materials, "themes": themes})
}

// GET /akspen-materials/{slug} — published body; hold returns
// metadata only, draft 404s for the public.
func (s *server) getAkspenMaterial(w http.ResponseWriter, r *http.Request) {
	slug := chi.URLParam(r, "slug")
	m, err := scanAkspenMaterial(s.pool.QueryRow(r.Context(),
		`SELECT `+akspenMaterialCols+` FROM akspen_materials
		  WHERE slug = $1 AND status IN ('published','hold')`, slug))
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "material_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if m.Status != "published" {
		m.Body = ""
	}
	writeJSON(w, http.StatusOK, map[string]any{"material": m})
}

type akspenMaterialBody struct {
	Slug      optional[string]   `json:"slug"`
	Title     optional[string]   `json:"title"`
	Theme     optional[string]   `json:"theme"`
	Summary   optional[string]   `json:"summary"`
	Body      optional[string]   `json:"body"`
	ImageURL  optional[string]   `json:"image_url"`
	Level     optional[string]   `json:"level"`
	Duration  optional[string]   `json:"duration"`
	Keywords  optional[[]string] `json:"keywords"`
	Status    optional[string]   `json:"status"`
	SortOrder optional[int]      `json:"sort_order"`
}

func (b *akspenMaterialBody) applyTo(m *akspenMaterial) bool {
	str := func(o optional[string], dst *string) bool {
		if !o.Set {
			return true
		}
		if o.Value == nil {
			return false
		}
		*dst = strings.TrimSpace(*o.Value)
		return true
	}
	ok := str(b.Slug, &m.Slug) && str(b.Title, &m.Title) &&
		str(b.Theme, &m.Theme) && str(b.Summary, &m.Summary) &&
		str(b.ImageURL, &m.ImageURL) && str(b.Level, &m.Level) &&
		str(b.Duration, &m.Duration) && str(b.Status, &m.Status)
	if b.Body.Set {
		if b.Body.Value == nil {
			return false
		}
		m.Body = *b.Body.Value
	}
	if b.Keywords.Set {
		if b.Keywords.Value == nil {
			return false
		}
		m.Keywords = *b.Keywords.Value
	}
	if b.SortOrder.Set {
		if b.SortOrder.Value == nil {
			return false
		}
		m.SortOrder = *b.SortOrder.Value
	}
	return ok
}

var akspenSlugClean = regexp.MustCompile(`[^a-z0-9]+`)

// Gambar sisipan di dalam isi materi ditulis markdown
// ![keterangan](url) pada barisnya sendiri; reader materi
// merendernya sebagai gambar di antara paragraf. URL-nya sama
// ketatnya dengan image_url infografis: unggahan sendiri
// (/uploads/...) atau http(s) — tidak ada data:/javascript:.
var akspenInlineImageRe = regexp.MustCompile(`!\[[^\]]*\]\(([^)\s]+)\)`)

func validAkspenImageURL(url string) bool {
	return strings.HasPrefix(url, "/uploads/") ||
		strings.HasPrefix(url, "https://") ||
		strings.HasPrefix(url, "http://")
}

func akspenSlugify(title string) string {
	s := akspenSlugClean.ReplaceAllString(strings.ToLower(title), "-")
	return strings.Trim(s, "-")
}

func validateAkspenMaterial(m *akspenMaterial) string {
	if m.Title == "" || utf8.RuneCountInString(m.Title) > 160 {
		return "invalid_title"
	}
	if m.Slug == "" {
		m.Slug = akspenSlugify(m.Title)
	}
	if !slugRe.MatchString(m.Slug) || len(m.Slug) > 100 {
		return "invalid_slug"
	}
	if m.Theme == "" || utf8.RuneCountInString(m.Theme) > 60 {
		return "invalid_theme"
	}
	if utf8.RuneCountInString(m.Summary) > 500 ||
		utf8.RuneCountInString(m.Body) > 60000 ||
		len(m.ImageURL) > 1000 ||
		utf8.RuneCountInString(m.Level) > 40 ||
		utf8.RuneCountInString(m.Duration) > 40 {
		return "invalid_body"
	}
	if m.ImageURL != "" && !validAkspenImageURL(m.ImageURL) {
		return "invalid_image_url"
	}
	for _, match := range akspenInlineImageRe.FindAllStringSubmatch(m.Body, -1) {
		if len(match[1]) > 1000 || !validAkspenImageURL(match[1]) {
			return "invalid_image_url"
		}
	}
	switch m.Status {
	case "draft", "published", "hold":
	default:
		return "invalid_status"
	}
	if m.Status == "published" && strings.TrimSpace(m.Body) == "" {
		return "empty_body"
	}
	if len(m.Keywords) > 20 {
		return "invalid_keywords"
	}
	for i, k := range m.Keywords {
		m.Keywords[i] = strings.TrimSpace(k)
		if m.Keywords[i] == "" || utf8.RuneCountInString(m.Keywords[i]) > 40 {
			return "invalid_keywords"
		}
	}
	return ""
}

func (s *server) adminListAkspenMaterials(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionMaterialsWrite) {
		return
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT `+akspenMaterialCols+` FROM akspen_materials
		  ORDER BY sort_order, created_at, id LIMIT 500`)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	materials, err := collectAkspenMaterials(rows)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"materials": materials})
}

func (s *server) adminCreateAkspenMaterial(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionMaterialsWrite) {
		return
	}
	var body akspenMaterialBody
	if !decodeStrict(w, r, &body, 262144, false) {
		return
	}
	m := akspenMaterial{Theme: "Fondasi", Level: "Dasar", Status: "draft",
		Keywords: []string{}}
	if !body.applyTo(&m) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if code := validateAkspenMaterial(&m); code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	created, err := scanAkspenMaterial(s.pool.QueryRow(r.Context(),
		`INSERT INTO akspen_materials
		   (slug,title,theme,summary,body,image_url,level,duration,
		    keywords,status,sort_order,created_by,updated_by,published_at)
		 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$12,
		         CASE WHEN $10='published' THEN now() END)
		 RETURNING `+akspenMaterialCols,
		m.Slug, m.Title, m.Theme, m.Summary, m.Body, m.ImageURL, m.Level,
		m.Duration, m.Keywords, m.Status, m.SortOrder, u.ID))
	if err != nil {
		if isUniqueViolation(err) {
			writeError(w, http.StatusConflict, "slug_taken")
			return
		}
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"material": created})
}

func (s *server) adminPatchAkspenMaterial(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionMaterialsWrite) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "material_not_found")
		return
	}
	var body akspenMaterialBody
	if !decodeStrict(w, r, &body, 262144, false) {
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	m, err := scanAkspenMaterial(tx.QueryRow(ctx,
		`SELECT `+akspenMaterialCols+` FROM akspen_materials
		  WHERE id = $1 FOR UPDATE`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "material_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	wasPublished := m.Status == "published"
	if !body.applyTo(&m) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if code := validateAkspenMaterial(&m); code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	updated, err := scanAkspenMaterial(tx.QueryRow(ctx,
		`UPDATE akspen_materials SET slug=$2,title=$3,theme=$4,summary=$5,
		   body=$6,image_url=$7,level=$8,duration=$9,keywords=$10,
		   status=$11,sort_order=$12,updated_by=$13,updated_at=now(),
		   published_at=CASE WHEN $11='published' AND NOT $14 THEN now()
		                     ELSE published_at END
		  WHERE id=$1 RETURNING `+akspenMaterialCols,
		id, m.Slug, m.Title, m.Theme, m.Summary, m.Body, m.ImageURL,
		m.Level, m.Duration, m.Keywords, m.Status, m.SortOrder, u.ID,
		wasPublished))
	if err != nil {
		if isUniqueViolation(err) {
			writeError(w, http.StatusConflict, "slug_taken")
			return
		}
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"material": updated})
}

func (s *server) adminDeleteAkspenMaterial(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionMaterialsWrite) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "material_not_found")
		return
	}
	tag, err := s.pool.Exec(r.Context(),
		`DELETE FROM akspen_materials WHERE id = $1`, id)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "material_not_found")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

// ---- Homepage configuration -------------------------------------------

type akspenHomeSection struct {
	ID      string `json:"id"`
	Title   string `json:"title"`
	Visible bool   `json:"visible"`
	Sort    int    `json:"sort"`
}

type akspenHomeConfig struct {
	HeroTitle             string              `json:"hero_title"`
	HeroText              string              `json:"hero_text"`
	HeroNovelSlug         string              `json:"hero_novel_slug"`
	HeroMaterialSlug      string              `json:"hero_material_slug"`
	Announcement          string              `json:"announcement"`
	AnnouncementVisible   bool                `json:"announcement_visible"`
	EventTitle            string              `json:"event_title"`
	EventText             string              `json:"event_text"`
	EventVisible          bool                `json:"event_visible"`
	FeaturedMaterialSlugs []string            `json:"featured_material_slugs"`
	FeaturedNovelSlugs    []string            `json:"featured_novel_slugs"`
	Sections              []akspenHomeSection `json:"sections"`
	UpdatedAt             time.Time           `json:"updated_at"`
}

const akspenHomeCols = `hero_title, hero_text, hero_novel_slug,
	hero_material_slug, announcement, announcement_visible,
	event_title, event_text, event_visible,
	featured_material_slugs, featured_novel_slugs, sections, updated_at`

func scanAkspenHome(row pgx.Row) (akspenHomeConfig, error) {
	var c akspenHomeConfig
	var sections []byte
	err := row.Scan(&c.HeroTitle, &c.HeroText, &c.HeroNovelSlug,
		&c.HeroMaterialSlug, &c.Announcement, &c.AnnouncementVisible,
		&c.EventTitle, &c.EventText, &c.EventVisible,
		&c.FeaturedMaterialSlugs, &c.FeaturedNovelSlugs, &sections,
		&c.UpdatedAt)
	if err == nil {
		_ = json.Unmarshal(sections, &c.Sections)
	}
	if c.FeaturedMaterialSlugs == nil {
		c.FeaturedMaterialSlugs = []string{}
	}
	if c.FeaturedNovelSlugs == nil {
		c.FeaturedNovelSlugs = []string{}
	}
	if c.Sections == nil {
		c.Sections = []akspenHomeSection{}
	}
	return c, err
}

func (s *server) getAkspenHome(w http.ResponseWriter, r *http.Request) {
	c, err := scanAkspenHome(s.pool.QueryRow(r.Context(),
		`SELECT `+akspenHomeCols+` FROM akspen_home_config WHERE id = 1`))
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"config": c})
}

func validateAkspenHome(c *akspenHomeConfig) string {
	if utf8.RuneCountInString(c.HeroTitle) > 160 ||
		utf8.RuneCountInString(c.HeroText) > 600 ||
		utf8.RuneCountInString(c.Announcement) > 600 ||
		utf8.RuneCountInString(c.EventTitle) > 160 ||
		utf8.RuneCountInString(c.EventText) > 600 {
		return "invalid_body"
	}
	for _, slug := range append([]string{c.HeroNovelSlug, c.HeroMaterialSlug},
		append(c.FeaturedMaterialSlugs, c.FeaturedNovelSlugs...)...) {
		if slug != "" && (!slugRe.MatchString(slug) || len(slug) > 100) {
			return "invalid_slug"
		}
	}
	if len(c.FeaturedMaterialSlugs) > 12 || len(c.FeaturedNovelSlugs) > 12 ||
		len(c.Sections) > 12 {
		return "invalid_body"
	}
	allowed := map[string]bool{"pengumuman": true, "materi": true,
		"event": true, "novel": true}
	seen := map[string]bool{}
	for _, sec := range c.Sections {
		if !allowed[sec.ID] || seen[sec.ID] ||
			utf8.RuneCountInString(sec.Title) > 80 {
			return "invalid_section"
		}
		seen[sec.ID] = true
	}
	return ""
}

// PUT /admin/akspen-home — full config replace from /admin.
func (s *server) adminPutAkspenHome(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionHeroManage) {
		return
	}
	var c akspenHomeConfig
	if !decodeStrict(w, r, &c, 32768, false) {
		return
	}
	c.HeroTitle = strings.TrimSpace(c.HeroTitle)
	c.HeroText = strings.TrimSpace(c.HeroText)
	if code := validateAkspenHome(&c); code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	sections, _ := json.Marshal(c.Sections)
	updated, err := scanAkspenHome(s.pool.QueryRow(r.Context(),
		`INSERT INTO akspen_home_config
		   (id,hero_title,hero_text,hero_novel_slug,hero_material_slug,
		    announcement,announcement_visible,event_title,event_text,
		    event_visible,featured_material_slugs,featured_novel_slugs,
		    sections,updated_by,updated_at)
		 VALUES (1,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,now())
		 ON CONFLICT (id) DO UPDATE SET
		   hero_title=EXCLUDED.hero_title, hero_text=EXCLUDED.hero_text,
		   hero_novel_slug=EXCLUDED.hero_novel_slug,
		   hero_material_slug=EXCLUDED.hero_material_slug,
		   announcement=EXCLUDED.announcement,
		   announcement_visible=EXCLUDED.announcement_visible,
		   event_title=EXCLUDED.event_title, event_text=EXCLUDED.event_text,
		   event_visible=EXCLUDED.event_visible,
		   featured_material_slugs=EXCLUDED.featured_material_slugs,
		   featured_novel_slugs=EXCLUDED.featured_novel_slugs,
		   sections=EXCLUDED.sections, updated_by=EXCLUDED.updated_by,
		   updated_at=now()
		 RETURNING `+akspenHomeCols,
		c.HeroTitle, c.HeroText, c.HeroNovelSlug, c.HeroMaterialSlug,
		c.Announcement, c.AnnouncementVisible, c.EventTitle, c.EventText,
		c.EventVisible, c.FeaturedMaterialSlugs, c.FeaturedNovelSlugs,
		sections, u.ID))
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"config": updated})
}
