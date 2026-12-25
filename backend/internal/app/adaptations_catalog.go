package app

// Unified catalogue (Jalur 3 — komik + katalog): one mixed feed of
// novels, fanfic, comics and audiobooks so the catalogue page can
// filter Novel/Komik/Audiobook/Fanfic without four round trips.
//
//   GET /catalog?kind=all|novel|comic|audiobook|fanfic
//               &language=<code>&limit=<n>&offset=<n>
//     -> {items: [...], total: n}
//
// Route registration is the integrator's job (server.go is not owned
// here); register behind optionalAuth like listNovels so a logged-in
// viewer's adult opt-in applies and guests stay fail-closed.
//
// Sources per kind:
//   - novel:     public novels that are neither fanfic
//                (fanfic_of_novel_id) nor a translation
//                (original_novel_id) — translations surface under
//                their own language, not as duplicate catalogue rows.
//   - fanfic:    accepted fanfic novels PLUS published fanfic
//                adaptations.
//   - comic /
//     audiobook: published adaptations of that kind. Comics are
//                priced per chapter by the illustrator and never
//                join a bundle/paket hemat; price_per_chapter is
//                surfaced as-is for the card.
//   - all:       every source above (translation adaptations are
//                not a catalogue kind and stay out).
//
// Adult gate mirrors listNovels exactly: 18+ works are hidden unless
// the viewer opted in (viewerShowsAdult); guests never see them.
// Adaptations carry no age tag of their own in the fondasi schema,
// so an adaptation inherits its SOURCE novel's rating — the source
// novel is joined as alias n precisely so adultNovelPredicate
// applies unchanged. The source must also still be public
// (publicNovelPredicate): unpublishing/takedown of the source pulls
// its adaptations out of the catalogue instead of leaking the
// source title/slug. If jalur 1 later adds an is_adult column to
// adaptations, OR it into the adaptation branch.
//
// One UNION ALL query for the page (chapter counts are scalar
// subqueries, no per-row follow-ups), ordered recommended first
// (author-recommended adaptation, 1 per kind, enforced by jalur 1),
// then newest. total rides along as COUNT(*) OVER(); only an
// out-of-range page (offset past the end) pays a second count query.

import (
	"encoding/json"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// catalogKinds is the ?kind= whitelist; "" means all.
var catalogKinds = map[string]bool{
	"all": true, "novel": true, "comic": true,
	"audiobook": true, "fanfic": true,
}

const catalogMaxLimit = 60

type catalogParams struct {
	Kind     string
	Language string
	Limit    int
	Offset   int
}

// parseCatalogParams validates the query string. limit is clamped
// to catalogMaxLimit (cap, not an error); malformed numbers, an
// unknown kind or a bad language code are invalid_query, mirroring
// listNovels.
func parseCatalogParams(q url.Values) (catalogParams, bool) {
	p := catalogParams{Kind: "all", Limit: 20}
	if v := strings.ToLower(strings.TrimSpace(q.Get("kind"))); v != "" {
		if !catalogKinds[v] {
			return p, false
		}
		p.Kind = v
	}
	p.Language = strings.ToLower(strings.TrimSpace(q.Get("language")))
	if p.Language != "" && !languageRe.MatchString(p.Language) {
		return p, false
	}
	if v := q.Get("limit"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 {
			return p, false
		}
		p.Limit = min(n, catalogMaxLimit)
	}
	if v := q.Get("offset"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 0 || n > 100000 {
			return p, false
		}
		p.Offset = n
	}
	return p, true
}

// catalogSources maps a kind filter to the UNION branches it needs.
// Pure, so the filter mapping is unit-testable without a DB.
type catalogSources struct {
	Novels            bool // plain public novels
	FanficNovels      bool // accepted fanfic novels
	Comic             bool // adaptations kind=comic
	Audiobook         bool // adaptations kind=audiobook
	FanficAdaptations bool // adaptations kind=fanfic
}

func sourcesForKind(kind string) catalogSources {
	switch kind {
	case "novel":
		return catalogSources{Novels: true}
	case "comic":
		return catalogSources{Comic: true}
	case "audiobook":
		return catalogSources{Audiobook: true}
	case "fanfic":
		return catalogSources{FanficNovels: true, FanficAdaptations: true}
	default: // all
		return catalogSources{
			Novels: true, FanficNovels: true, Comic: true,
			Audiobook: true, FanficAdaptations: true,
		}
	}
}

type catalogWork struct {
	WorkKind         string    `json:"work_kind"` // novel|fanfic|comic|audiobook
	ID               string    `json:"id"`
	SlugOrID         string    `json:"slug_or_id"` // novel slug, adaptation id
	Title            string    `json:"title"`
	Synopsis         string    `json:"synopsis"`
	CoverURL         *string   `json:"cover_url"`
	CreatorName      string    `json:"creator_name"`
	CreatorUsername  string    `json:"creator_username"`
	SourceNovelTitle string    `json:"source_novel_title"` // "" for plain novels
	SourceNovelSlug  string    `json:"source_novel_slug"`
	IsRecommended    bool      `json:"is_recommended"`
	PricePerChapter  *int      `json:"price_per_chapter"` // null for novels
	ChapterCount     int64     `json:"chapter_count"`
	Language         string    `json:"language"`
	CreatedAt        time.Time `json:"created_at"`
}

// catalogBranchNovels: plain public novels (not fanfic, not a
// translation). $1 = viewer shows adult, $2 = language ('' = any).
const catalogBranchNovels = `
SELECT 'novel'::text AS work_kind, n.id::text AS id, n.slug AS slug_or_id,
       n.title, n.synopsis, n.cover_url,
       u.display_name AS creator_name,
       COALESCE(u.username::text, '') AS creator_username,
       ''::text AS source_novel_title, ''::text AS source_novel_slug,
       false AS is_recommended, NULL::int AS price_per_chapter,
       (SELECT COUNT(*) FROM chapters c
         WHERE c.novel_id = n.id AND c.is_published
           AND (c.scheduled_at IS NULL OR c.scheduled_at <= now())) AS chapter_count,
       n.language, n.created_at
  FROM novels n
  JOIN users u ON u.id = n.author_id
 WHERE ` + publicNovelPredicate + `
   AND n.fanfic_of_novel_id IS NULL
   AND n.original_novel_id IS NULL
   AND ($1 OR NOT ` + adultNovelPredicate + `)
   AND ($2 = '' OR n.language = $2)`

// catalogBranchFanficNovels: accepted fanfic novels. A translated
// fanfic keeps its fanfic linkage (000022) and shows here under its
// own language; the adult gate reads the fanfic's own tags, same as
// listNovels.
const catalogBranchFanficNovels = `
SELECT 'fanfic'::text AS work_kind, n.id::text AS id, n.slug AS slug_or_id,
       n.title, n.synopsis, n.cover_url,
       u.display_name AS creator_name,
       COALESCE(u.username::text, '') AS creator_username,
       COALESCE(fo.title, '') AS source_novel_title,
       COALESCE(fo.slug, '') AS source_novel_slug,
       false AS is_recommended, NULL::int AS price_per_chapter,
       (SELECT COUNT(*) FROM chapters c
         WHERE c.novel_id = n.id AND c.is_published
           AND (c.scheduled_at IS NULL OR c.scheduled_at <= now())) AS chapter_count,
       n.language, n.created_at
  FROM novels n
  JOIN users u ON u.id = n.author_id
  LEFT JOIN novels fo ON fo.id = n.fanfic_of_novel_id
 WHERE ` + publicNovelPredicate + `
   AND n.fanfic_of_novel_id IS NOT NULL
   AND n.fanfic_status = 'accepted'
   AND ($1 OR NOT ` + adultNovelPredicate + `)
   AND ($2 = '' OR n.language = $2)`

// catalogBranchAdaptation builds one published-adaptation branch.
// kind is only ever an internal whitelist literal (comic/audiobook/
// fanfic), never request input. The source novel is alias n so
// publicNovelPredicate + adultNovelPredicate apply to it unchanged.
func catalogBranchAdaptation(kind string) string {
	return `
SELECT '` + kind + `'::text AS work_kind, a.id::text AS id,
       a.id::text AS slug_or_id,
       a.title, COALESCE(a.synopsis, '') AS synopsis, a.cover_url,
       u.display_name AS creator_name,
       COALESCE(u.username::text, '') AS creator_username,
       n.title AS source_novel_title, n.slug AS source_novel_slug,
       a.is_recommended, a.price_per_chapter,
       (SELECT COUNT(*) FROM adaptation_chapters ac
         WHERE ac.adaptation_id = a.id AND ac.is_published) AS chapter_count,
       a.language, a.created_at
  FROM adaptations a
  JOIN users u ON u.id = a.creator_id
  JOIN novels n ON n.id = a.source_novel_id
 WHERE a.kind = '` + kind + `'
   AND a.status = 'published'
   AND ` + publicNovelPredicate + `
   AND ($1 OR NOT ` + adultNovelPredicate + `)
   AND ($2 = '' OR a.language = $2)`
}

// catalogUnion assembles the branch set for a kind filter. Every
// branch projects identical column types in identical order.
func catalogUnion(kind string) string {
	src := sourcesForKind(kind)
	var branches []string
	if src.Novels {
		branches = append(branches, catalogBranchNovels)
	}
	if src.FanficNovels {
		branches = append(branches, catalogBranchFanficNovels)
	}
	if src.Comic {
		branches = append(branches, catalogBranchAdaptation("comic"))
	}
	if src.Audiobook {
		branches = append(branches, catalogBranchAdaptation("audiobook"))
	}
	if src.FanficAdaptations {
		branches = append(branches, catalogBranchAdaptation("fanfic"))
	}
	return strings.Join(branches, "\nUNION ALL\n")
}

// catalogWorks serves GET /catalog (see file header).
func (s *server) catalogWorks(w http.ResponseWriter, r *http.Request) {
	p, ok := parseCatalogParams(r.URL.Query())
	if !ok {
		writeError(w, http.StatusBadRequest, "invalid_query")
		return
	}
	union := catalogUnion(p.Kind)
	args := []any{viewerShowsAdult(r), p.Language}
	rows, err := s.pool.Query(r.Context(), `
SELECT work_kind, id, slug_or_id, title, synopsis, cover_url,
       creator_name, creator_username,
       source_novel_title, source_novel_slug,
       is_recommended, price_per_chapter, chapter_count,
       language, created_at,
       COUNT(*) OVER() AS total
  FROM (`+union+`) works
 ORDER BY is_recommended DESC, created_at DESC, id DESC
 LIMIT $3 OFFSET $4`, append(args, p.Limit, p.Offset)...)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	items := []catalogWork{}
	var total int64
	for rows.Next() {
		var it catalogWork
		if err := rows.Scan(&it.WorkKind, &it.ID, &it.SlugOrID,
			&it.Title, &it.Synopsis, &it.CoverURL,
			&it.CreatorName, &it.CreatorUsername,
			&it.SourceNovelTitle, &it.SourceNovelSlug,
			&it.IsRecommended, &it.PricePerChapter, &it.ChapterCount,
			&it.Language, &it.CreatedAt, &total); err != nil {
			s.serverError(w, err)
			return
		}
		items = append(items, it)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	rows.Close()
	if len(items) == 0 && p.Offset > 0 {
		// Window count is lost on an empty page; only this
		// out-of-range case pays a second (count-only) query.
		if err := s.pool.QueryRow(r.Context(),
			`SELECT COUNT(*) FROM (`+union+`) works`, args...).
			Scan(&total); err != nil {
			s.serverError(w, err)
			return
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"items": items,
		"total": total,
	})
}

// --- Comic page validation (shared with jalur 1) -------------------

// maxComicPages caps one comic chapter's page list. 100 pages is
// already a long chapter; the cap keeps a single JSONB payload (and
// the reader's preload) bounded.
const maxComicPages = 100

// comicUploadPageRe is the existing upload-path shape
// (/uploads/<subdir>/<32-hex>.<jpg|png|webp>, see cover_upload.go /
// postImageRe) with the subdir left open so a future
// /uploads/comics/… from jalur 1 validates without a change here.
// Traversal, .svg/.php and invented names never match.
var comicUploadPageRe = regexp.MustCompile(
	`^/uploads/[a-z][a-z0-9_-]*/[a-f0-9]{32}\.(jpg|png|webp)$`)

// validComicPages reports whether pages is a publishable comic
// chapter page list: 1..maxComicPages entries, each either an
// existing upload path or an https image URL. http, data:,
// javascript:, protocol-relative and credential-bearing URLs are
// rejected; an https URL whose path carries an extension must carry
// an image extension (extensionless CDN URLs are allowed).
func validComicPages(pages []string) bool {
	if len(pages) == 0 || len(pages) > maxComicPages {
		return false
	}
	for _, page := range pages {
		if !validComicPage(page) {
			return false
		}
	}
	return true
}

func validComicPage(page string) bool {
	if page == "" || len(page) > 2048 ||
		strings.TrimSpace(page) != page ||
		strings.ContainsAny(page, " \t\r\n") {
		return false
	}
	if strings.HasPrefix(page, "/") {
		return comicUploadPageRe.MatchString(page)
	}
	parsed, err := url.Parse(page)
	if err != nil || parsed.Scheme != "https" || parsed.Host == "" ||
		parsed.User != nil {
		return false
	}
	// Public catalogue pages must be publicly fetchable: a real
	// hostname (or localhost for dev), not a bare intranet label.
	host := parsed.Hostname()
	if host != "localhost" && !strings.Contains(host, ".") {
		return false
	}
	path := strings.ToLower(parsed.Path)
	if dot := strings.LastIndex(path, "."); dot > strings.LastIndex(path, "/") {
		switch path[dot:] {
		case ".jpg", ".jpeg", ".png", ".webp":
		default:
			return false
		}
	}
	return true
}

// validComicPagesJSON is validComicPages for a raw JSONB/request
// payload: it must decode as a JSON array of strings (null, an
// object, or non-string entries are rejected).
func validComicPagesJSON(raw json.RawMessage) bool {
	if len(raw) == 0 {
		return false
	}
	var pages []string
	if err := json.Unmarshal(raw, &pages); err != nil {
		return false
	}
	return validComicPages(pages)
}
