package app

import (
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"novelovia/backend/internal/dberr"
)

// Canonical international genre slugs (mirrors the novels.genre CHECK).
var genres = map[string]bool{
	"romance": true, "mystery": true, "historical": true, "contemporary": true,
	"fantasy": true, "science-fiction": true, "thriller": true, "horror": true,
	"comedy": true, "drama": true,
}

var (
	slugRe     = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)
	languageRe = regexp.MustCompile(`^[a-z]{2,3}(-[a-z]{2})?$`)
)

type authorRef struct {
	ID           string              `json:"id"`
	DisplayName  string              `json:"display_name"`
	Achievements *achievementSummary `json:"achievements,omitempty"`
}

type novel struct {
	ID       string     `json:"id"`
	Slug     string     `json:"slug"`
	Title    string     `json:"title"`
	Author   authorRef  `json:"author"`
	Genre    string     `json:"genre"`
	Language string     `json:"language"`
	Country  string     `json:"country"`
	Tags     []novelTag `json:"tags"`
	Synopsis string     `json:"synopsis"`
	CoverURL *string    `json:"cover_url"`
	Status   string     `json:"status"`
	// IsPublic (000025): false = draft/private novel, hidden from
	// catalogue/search/detail for everyone but author/staff.
	IsPublic bool `json:"is_public"`
	// IsAdult (000050): carries the age_rating/age-18 tag. Hidden
	// from catalogue/search/detail/reader unless the viewer opted
	// in via "Tampilkan cerita dewasa" (author always sees own).
	IsAdult    bool    `json:"is_adult"`
	ReadsCount int64   `json:"reads_count"`
	RatingAvg  float64 `json:"rating_avg"`
	// Likes + rating (000013): likes_count is base_likes
	// (legacy/imported) + real novel_likes rows; like_rating is
	// likes/reads*5 (5-point scale, cap 5) and rating_percent the
	// same ratio as a percentage (cap 100), both null when reads = 0;
	// liked_by_me is false for anonymous requests.
	LikesCount               int64      `json:"likes_count"`
	LikedByMe                bool       `json:"liked_by_me"`
	RatingPercent            *float64   `json:"rating_percent"`
	LikeRating               *float64   `json:"like_rating"`
	TotalChapters            int64      `json:"total_chapters"`
	LatestChapterNumber      *int       `json:"latest_chapter_number"`
	LatestChapterTitle       *string    `json:"latest_chapter_title"`
	LatestChapterPublishedAt *time.Time `json:"latest_chapter_published_at"`
	// Fanfic licensing (000014): license offer state of THIS novel as
	// an original, plus fanfic linkage when this novel IS a fanfic.
	FanficLicenseEnabled bool       `json:"fanfic_license_enabled"`
	FanficAuthorShare    *int       `json:"fanfic_author_share_percent"`
	FanficLicenseTerms   string     `json:"fanfic_license_terms"`
	FanficEligible       bool       `json:"fanfic_eligible"`
	FanficOf             *fanficRef `json:"fanfic_of"`
	FanficStatus         string     `json:"fanfic_status"`
	FanficAgreedShare    *int       `json:"fanfic_agreed_author_share_percent"`
	// ShareCard (000060): creator-customised "Bagikan Novel" card,
	// edited via PATCH /author/novels/{slug}/share-card.
	ShareCard shareCard `json:"share_card"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

// fanficRef identifies the original work a fanfic novel derives from.
type fanficRef struct {
	ID         string `json:"id"`
	Slug       string `json:"slug"`
	Title      string `json:"title"`
	AuthorName string `json:"author_name"`
}

// fanficLicenseMinChapters is Maulana's threshold: at 20 published
// chapters the author is offered to open fanfic licensing.
const fanficLicenseMinChapters = 20

// likesCountExpr is a novel's total likes: base_likes (legacy/imported,
// migration 000013) plus real novel_likes rows. Assumes alias n = novels.
const likesCountExpr = `(n.base_likes + (SELECT COUNT(*) FROM novel_likes nl
                                          WHERE nl.novel_id = n.id))`

// publicNovelPredicate is the canonical catalogue/search visibility
// rule (alias n = novels): the novel must be public (000025 — first
// published chapter or explicit author toggle) and, if it is a
// fanfic, its license must be accepted.
const publicNovelPredicate = `(n.is_public AND n.deleted_at IS NULL AND n.takedown_at IS NULL AND (n.fanfic_of_novel_id IS NULL OR n.fanfic_status = 'accepted'))`

// adultNovelPredicate (alias n = novels) is true when the novel is
// rated 18+: the age_rating facet's age-18 tag (label match too, so
// an admin-renamed slug with the 18+ label still gates).
const adultNovelPredicate = `EXISTS (SELECT 1 FROM novel_tags nt
	                                  JOIN tags t ON t.id = nt.tag_id
	                                 WHERE nt.novel_id = n.id
	                                   AND t.facet = 'age_rating'
	                                   AND (t.slug = 'age-18' OR t.label_id = '18+'))`

// viewerShowsAdult reports the viewer's "Tampilkan cerita dewasa"
// opt-in. Guests (no user in context) never see 18+.
func viewerShowsAdult(r *http.Request) bool {
	u, ok := userFromContext(r.Context())
	return ok && u.ShowAdultContent
}

// adultBlockedFor is the pure gate: an 18+ novel is closed to a
// viewer who has not opted in, except its own author and staff.
func adultBlockedFor(isAdult, optedIn, isAuthor, isStaff bool) bool {
	return isAdult && !optedIn && !isAuthor && !isStaff
}

// novelSelect is the shared projection. The latest chapter is the highest
// PUBLISHED chapter number (lateral join), with its real title — not a
// hardcoded "Bab 3" and not merely the most recently touched row.
// $1 is always the viewer user id (uuid) or NULL when anonymous, used
// only for liked_by_me; every caller must pass it as the first arg.
const novelSelect = `
SELECT n.id::text, n.slug, n.title, u.id::text, u.display_name,
       n.genre, n.language, n.country,
       COALESCE((SELECT jsonb_agg(
                   jsonb_build_object('slug', t.slug, 'facet', t.facet,
                                      'label_id', t.label_id, 'label_en', t.label_en)
                   ORDER BY t.sort_order, t.slug)
                  FROM novel_tags nt JOIN tags t ON t.id = nt.tag_id
                 WHERE nt.novel_id = n.id), '[]'::jsonb),
       n.synopsis, n.cover_url, n.status, n.is_public,
       n.reads_count, n.rating_avg::float8, n.created_at, n.updated_at,
       ` + likesCountExpr + `::bigint AS likes_count,
       EXISTS (SELECT 1 FROM novel_likes nl
                WHERE nl.novel_id = n.id AND nl.user_id = $1::uuid) AS liked_by_me,
       (SELECT COUNT(*) FROM chapters c
         WHERE c.novel_id = n.id AND c.is_published
           AND (c.scheduled_at IS NULL OR c.scheduled_at <= now())) AS total_chapters,
       lc.number, lc.title, lc.published_at,
       COALESCE(fl.enabled, false), fl.author_share_percent,
       COALESCE(fl.terms, ''),
       fo.id::text, fo.slug, fo.title, fou.display_name,
       n.fanfic_status, n.fanfic_author_share_percent,
       ` + adultNovelPredicate + ` AS is_adult,
       n.share_headline, n.share_quote, n.share_theme, n.share_layout
  FROM novels n
  JOIN users u ON u.id = n.author_id
  LEFT JOIN fanfic_licenses fl ON fl.novel_id = n.id
  LEFT JOIN novels fo ON fo.id = n.fanfic_of_novel_id
  LEFT JOIN users fou ON fou.id = fo.author_id
  LEFT JOIN LATERAL (
        SELECT number, title, published_at FROM chapters
         WHERE novel_id = n.id AND is_published
           AND (scheduled_at IS NULL OR scheduled_at <= now())
         ORDER BY number DESC LIMIT 1
       ) lc ON true`

// wilsonRatingOrder ranks sort=rating by the Wilson score lower bound
// (z = 1.96, ~95% confidence) of the likes/reads proportion, so a
// novel with 9,000/10,000 likes outranks one with 1/1 (100% but no
// evidence). p is capped at 1 (likes can exceed reads); reads = 0
// sorts last (-1). The output alias likes_count cannot be referenced
// inside an ORDER BY expression, so the count expression is inlined.
const wilsonP = `LEAST(` + likesCountExpr + `::float8 / n.reads_count, 1.0)`
const wilsonRatingOrder = `(CASE WHEN n.reads_count = 0 THEN -1 ELSE
	(` + wilsonP + ` + 1.96*1.96/(2*n.reads_count)
	 - 1.96*sqrt((` + wilsonP + ` * (1 - ` + wilsonP + `)
	              + 1.96*1.96/(4*n.reads_count)) / n.reads_count))
	/ (1 + 1.96*1.96/n.reads_count)
END) DESC, n.reads_count DESC, n.updated_at DESC`

// viewerArg is the $1 for novelSelect: the authenticated user's id, or
// nil (SQL NULL => liked_by_me false) for anonymous requests. Public
// list/detail routes run optionalAuth so a token, when present,
// attributes liked_by_me without requiring login.
func viewerArg(r *http.Request) any {
	if u, ok := userFromContext(r.Context()); ok {
		return u.ID
	}
	return nil
}

func scanNovel(row pgx.Row) (novel, error) {
	var n novel
	var tagsJSON []byte
	var foID, foSlug, foTitle, foAuthor *string
	err := row.Scan(&n.ID, &n.Slug, &n.Title, &n.Author.ID, &n.Author.DisplayName,
		&n.Genre, &n.Language, &n.Country, &tagsJSON,
		&n.Synopsis, &n.CoverURL, &n.Status, &n.IsPublic,
		&n.ReadsCount, &n.RatingAvg, &n.CreatedAt, &n.UpdatedAt,
		&n.LikesCount, &n.LikedByMe,
		&n.TotalChapters, &n.LatestChapterNumber, &n.LatestChapterTitle,
		&n.LatestChapterPublishedAt,
		&n.FanficLicenseEnabled, &n.FanficAuthorShare, &n.FanficLicenseTerms,
		&foID, &foSlug, &foTitle, &foAuthor,
		&n.FanficStatus, &n.FanficAgreedShare, &n.IsAdult,
		&n.ShareCard.Headline, &n.ShareCard.Quote,
		&n.ShareCard.Theme, &n.ShareCard.Layout)
	if err != nil {
		return n, err
	}
	n.FanficEligible = n.TotalChapters >= fanficLicenseMinChapters
	if foID != nil {
		n.FanficOf = &fanficRef{ID: *foID, Slug: *foSlug, Title: *foTitle, AuthorName: *foAuthor}
	}
	n.RatingPercent = ratingPercent(n.LikesCount, n.ReadsCount)
	n.LikeRating = likeRating(n.LikesCount, n.ReadsCount)
	if n.LikeRating != nil {
		// One rating number everywhere: rating_avg mirrors the
		// computed likes/reads*5 instead of the stale stored seed
		// value, which contradicted like_rating on the same card.
		n.RatingAvg = *n.LikeRating
	}
	n.Tags = []novelTag{}
	if len(tagsJSON) > 0 {
		if err := json.Unmarshal(tagsJSON, &n.Tags); err != nil {
			return n, err
		}
	}
	return n, nil
}

// redactFanficLicenseForAnon hides fanfic-license deal metadata
// (listed share, terms text, agreed share, negotiation status,
// eligibility) from anonymous callers on the public catalogue/detail.
// The enabled flag stays: it is the public "licensing open" teaser
// that leads to the login CTA, and carries no deal terms. Logged-in
// callers (prospective fanfic writers, the author, staff) see the
// full metadata; the frontend re-fetches detail with auth after
// login because SSR reads are anonymous.
func redactFanficLicenseForAnon(r *http.Request, n *novel) {
	if _, ok := userFromContext(r.Context()); ok {
		return
	}
	n.FanficAuthorShare = nil
	n.FanficLicenseTerms = ""
	n.FanficEligible = false
	n.FanficStatus = ""
	n.FanficAgreedShare = nil
}

func (s *server) listNovels(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	language := strings.ToLower(strings.TrimSpace(q.Get("language")))
	genre := strings.ToLower(strings.TrimSpace(q.Get("genre")))
	status := strings.ToLower(strings.TrimSpace(q.Get("status")))
	country := strings.ToUpper(strings.TrimSpace(q.Get("country")))
	var tagSlugs []string
	if raw := strings.TrimSpace(q.Get("tags")); raw != "" {
		slugs, ok := normalizeTagSlugs(strings.Split(raw, ","))
		if !ok {
			writeError(w, http.StatusBadRequest, "invalid_query")
			return
		}
		tagSlugs = slugs
	}
	sort := q.Get("sort")
	if sort == "" {
		sort = "popular"
	}
	// fanfic=licensed: originals with an open fanfic license;
	// fanfic=fanfic: accepted fanfic novels only.
	fanfic := strings.ToLower(strings.TrimSpace(q.Get("fanfic")))
	// slugs=a,b,c — manual homepage picks resolved in one call.
	var slugList []string
	if raw := strings.TrimSpace(q.Get("slugs")); raw != "" {
		for _, slug := range strings.Split(raw, ",") {
			slug = strings.ToLower(strings.TrimSpace(slug))
			if !slugRe.MatchString(slug) || len(slugList) >= 30 {
				writeError(w, http.StatusBadRequest, "invalid_query")
				return
			}
			slugList = append(slugList, slug)
		}
	}
	search := strings.TrimSpace(q.Get("q"))
	// Advanced browse (2026-12-16): minimum live chapters and
	// "updated within N days" (a chapter actually went live in the
	// window — not merely a metadata edit touching updated_at).
	minChapters, updatedWithinDays := 0, 0
	if v := q.Get("min_chapters"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 0 || n > 10000 {
			writeError(w, http.StatusBadRequest, "invalid_query")
			return
		}
		minChapters = n
	}
	if v := q.Get("updated_within_days"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > 365 {
			writeError(w, http.StatusBadRequest, "invalid_query")
			return
		}
		updatedWithinDays = n
	}
	limit, offset := 20, 0
	if v := q.Get("limit"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > 100 {
			writeError(w, http.StatusBadRequest, "invalid_query")
			return
		}
		limit = n
	}
	if v := q.Get("offset"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 0 || n > 100000 {
			writeError(w, http.StatusBadRequest, "invalid_query")
			return
		}
		offset = n
	}
	if (language != "" && !languageRe.MatchString(language)) ||
		(genre != "" && !slugRe.MatchString(genre)) ||
		(status != "" && status != "ongoing" && status != "completed" && status != "hiatus") ||
		(country != "" && !countryRe.MatchString(country)) ||
		(sort != "popular" && sort != "updated" && sort != "latest" && sort != "rating" && sort != "chapters") ||
		(fanfic != "" && fanfic != "licensed" && fanfic != "fanfic") ||
		len(search) > 100 {
		writeError(w, http.StatusBadRequest, "invalid_query")
		return
	}

	// Canonical public predicate (000025): draft/private novels and
	// unaccepted fanfic are hidden from catalogue/search until public
	// (studio/inbox still see them).
	where := []string{publicNovelPredicate}
	// 18+ novels stay out of catalogue/home/search/recommendations
	// (all served by this list) unless the viewer opted in.
	// Guests never see them; the author finds their own in Studio.
	if !viewerShowsAdult(r) {
		where = append(where, `NOT `+adultNovelPredicate)
	}
	// $1 is the viewer for liked_by_me (see novelSelect); filters
	// number from $2 via add() below.
	args := []any{viewerArg(r)}
	add := func(cond string, val any) {
		args = append(args, val)
		where = append(where, fmt.Sprintf(cond, len(args)))
	}
	if language != "" {
		add("n.language = $%d", language)
	}
	if genre != "" {
		add("n.genre = $%d", genre)
	}
	if status != "" {
		add("n.status = $%d", status)
	}
	if country != "" {
		add("n.country = $%d", country)
	}
	if fanfic == "licensed" {
		where = append(where, `EXISTS (SELECT 1 FROM fanfic_licenses fl2
		                                WHERE fl2.novel_id = n.id AND fl2.enabled)`)
	}
	if fanfic == "fanfic" {
		where = append(where, `n.fanfic_status = 'accepted'`)
	}
	// Tag facet filter: AND semantics — a novel must carry every
	// requested tag. Unknown slugs simply match nothing (clean empty
	// result, not an error: filter semantics, like a genre with no books).
	for _, slug := range tagSlugs {
		add(`EXISTS (SELECT 1 FROM novel_tags nt
		               JOIN tags t ON t.id = nt.tag_id
		              WHERE nt.novel_id = n.id AND t.slug = $%d)`, slug)
	}
	if len(slugList) > 0 {
		args = append(args, slugList)
		where = append(where, fmt.Sprintf("n.slug = ANY($%d)", len(args)))
	}
	if search != "" {
		esc := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(search)
		pattern := "%" + esc + "%"
		args = append(args, pattern)
		i := len(args)
		where = append(where, fmt.Sprintf(
			`(n.title ILIKE $%d OR n.synopsis ILIKE $%d OR u.display_name ILIKE $%d)`, i, i, i))
	}
	if minChapters > 0 {
		add(`(SELECT COUNT(*) FROM chapters mc
		       WHERE mc.novel_id = n.id AND mc.is_published
		         AND (mc.scheduled_at IS NULL OR mc.scheduled_at <= now())) >= $%d`,
			minChapters)
	}
	if updatedWithinDays > 0 {
		add(`EXISTS (SELECT 1 FROM chapters uc
		              WHERE uc.novel_id = n.id AND uc.is_published
		                AND (uc.scheduled_at IS NULL OR uc.scheduled_at <= now())
		                AND COALESCE(uc.published_at, uc.created_at)
		                    >= now() - make_interval(days => $%d))`,
			updatedWithinDays)
	}
	order := "n.reads_count DESC, n.rating_avg DESC, n.updated_at DESC"
	switch sort {
	case "updated", "latest":
		order = "n.updated_at DESC, n.reads_count DESC"
	case "rating":
		order = wilsonRatingOrder
	case "chapters":
		// Longest reads first (live published chapters only).
		order = `(SELECT COUNT(*) FROM chapters cc
		           WHERE cc.novel_id = n.id AND cc.is_published
		             AND (cc.scheduled_at IS NULL OR cc.scheduled_at <= now()))
		         DESC, n.reads_count DESC`
	}
	query := novelSelect
	if len(where) > 0 {
		query += " WHERE " + strings.Join(where, " AND ")
	}
	args = append(args, limit, offset)
	query += fmt.Sprintf(" ORDER BY %s LIMIT $%d OFFSET $%d", order, len(args)-1, len(args))

	rows, err := s.pool.Query(r.Context(), query, args...)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	novels := []novel{}
	for rows.Next() {
		n, err := scanNovel(rows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		redactFanficLicenseForAnon(r, &n)
		novels = append(novels, n)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"novels": novels})
}

func (s *server) novelBySlug(r *http.Request, slug string) (novel, error) {
	// $1 viewer (liked_by_me), $2 slug. Authenticated callers (studio,
	// library, create/patch responses) get their own liked_by_me.
	return scanNovel(s.pool.QueryRow(r.Context(),
		novelSelect+" WHERE n.slug = $2", viewerArg(r), slug))
}

// novelVisibility resolves who may see a novel publicly. A fanfic whose
// license is not yet accepted (pending/countered/rejected) is hidden
// from the public catalogue, search, detail and likes; only its own
// author, the original author, and staff may see it (studio/inbox).
// An 18+ novel (000050) is likewise closed unless the viewer opted
// in via "Tampilkan cerita dewasa"; its author and staff pass.
// Returns found=false for an unknown slug.
func (s *server) novelVisibility(r *http.Request, slug string) (novelID, authorID string, visible, found bool, err error) {
	novelID, authorID, visible, found, _, err = s.novelVisibilityAdult(r, slug)
	return novelID, authorID, visible, found, err
}

// novelVisibilityAdult is novelVisibility plus adultBlocked: true
// when the novel exists and is public but closed ONLY by the 18+
// gate, so detail/reader can answer an honest 403
// adult_content_hidden (enable it in Pengaturan) instead of a 404
// that looks like the book vanished.
func (s *server) novelVisibilityAdult(r *http.Request, slug string) (novelID, authorID string, visible, found, adultBlocked bool, err error) {
	var fanficOf, originalAuthorID *string
	var fanficStatus string
	var isPublic, isAdult bool
	err = s.pool.QueryRow(r.Context(),
		`SELECT n.id::text, n.author_id::text, n.fanfic_of_novel_id::text,
		        n.fanfic_status, fo.author_id::text, n.is_public,
		        `+adultNovelPredicate+`
		   FROM novels n
		   LEFT JOIN novels fo ON fo.id = n.fanfic_of_novel_id
		  WHERE n.slug = $1`, slug).
		Scan(&novelID, &authorID, &fanficOf, &fanficStatus, &originalAuthorID, &isPublic, &isAdult)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", "", false, false, false, nil
	}
	if err != nil {
		return "", "", false, false, false, err
	}
	u, loggedIn := userFromContext(r.Context())
	isAuthor := loggedIn && u.ID == authorID
	staff := loggedIn && isAdmin(u)
	if adultBlockedFor(isAdult, viewerShowsAdult(r), isAuthor, staff) {
		// Only report the adult gate when the novel would otherwise
		// be public; a private/unaccepted 18+ novel stays a plain
		// 404 so the gate never leaks a hidden book's existence.
		public := isPublic && (fanficOf == nil || fanficStatus == "accepted")
		return novelID, authorID, false, true, public, nil
	}
	if isPublic && (fanficOf == nil || fanficStatus == "accepted") {
		return novelID, authorID, true, true, false, nil
	}
	if loggedIn &&
		(isAuthor || staff ||
			(originalAuthorID != nil && u.ID == *originalAuthorID)) {
		return novelID, authorID, true, true, false, nil
	}
	return novelID, authorID, false, true, false, nil
}

func (s *server) getNovel(w http.ResponseWriter, r *http.Request) {
	// Unaccepted fanfic detail is a clean 404 for the public; an
	// 18+ novel closed by the adult gate is an honest 403 so the
	// client can point at Pengaturan instead of "not found".
	if _, _, visible, found, adultBlocked, err := s.novelVisibilityAdult(r, chi.URLParam(r, "slug")); err != nil {
		s.serverError(w, err)
		return
	} else if adultBlocked {
		writeError(w, http.StatusForbidden, "adult_content_hidden")
		return
	} else if !found || !visible {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return
	}
	n, err := s.novelBySlug(r, chi.URLParam(r, "slug"))
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	redactFanficLicenseForAnon(r, &n)
	sum := s.achievementSummaryFor(r.Context(), n.Author.ID)
	n.Author.Achievements = &sum
	writeJSON(w, http.StatusOK, map[string]any{"novel": n})
}

type chapterMeta struct {
	ID              string     `json:"id"`
	NovelID         string     `json:"novel_id"`
	Number          int        `json:"number"`
	Title           string     `json:"title"`
	IsLocked        bool       `json:"is_locked"`
	UnlockCostCoins int        `json:"unlock_cost_coins"`
	IsPublished     bool       `json:"is_published"`
	PublishedAt     *time.Time `json:"published_at"`
	WordCount       int        `json:"word_count"`
	// Chapter editor fields (000012): author's note shown with the
	// chapter, the writing word target, and the optional scheduled
	// publish time (RFC3339 or null).
	AuthorNote  string     `json:"author_note"`
	WordTarget  int        `json:"word_target"`
	ScheduledAt *time.Time `json:"scheduled_at"`
	// Free-choice label rendered before the number ("Bab", "Episode",
	// "Prolog", ...); title stores only the title part.
	ChapterLabel string `json:"chapter_label"`
	// Display order (000017): lists sort by sort_order, then number.
	// Reordering rewrites sort_order, never number.
	SortOrder int `json:"sort_order"`
	// Last save time; the editor echoes it back as base_updated_at
	// on PATCH so a stale autosave gets a 409 instead of clobbering.
	// With a pending edit (000082) studio surfaces report the
	// pending edit's updated_at here (the effective editing base).
	UpdatedAt time.Time `json:"updated_at"`
	// HasPendingEdit (000082): a live chapter with unpublished
	// changes waiting in chapter_pending_edits. Studio surfaces
	// only; readers always see the live version.
	HasPendingEdit bool `json:"has_pending_edit,omitempty"`
	// Access (studio surfaces only): "owner" or "editor_guest"
	// (contracted editor, read + suggestion/comment only).
	Access string `json:"access,omitempty"`
}

const chapterMetaCols = `id::text, novel_id::text, number, title, is_locked,
	unlock_cost_coins, is_published, published_at, word_count,
	author_note, word_target, scheduled_at, chapter_label,
	sort_order, updated_at`

// chapterMetaColsQualified is chapterMetaCols with the chapters
// table prefix, for studio queries that LEFT JOIN
// chapter_pending_edits (which shares title/author_note/updated_at).
const chapterMetaColsQualified = `chapters.id::text, chapters.novel_id::text,
	chapters.number, chapters.title, chapters.is_locked,
	chapters.unlock_cost_coins, chapters.is_published,
	chapters.published_at, chapters.word_count, chapters.author_note,
	chapters.word_target, chapters.scheduled_at, chapters.chapter_label,
	chapters.sort_order, chapters.updated_at`

func scanChapterMeta(row pgx.Row) (chapterMeta, error) {
	var c chapterMeta
	err := row.Scan(&c.ID, &c.NovelID, &c.Number, &c.Title, &c.IsLocked,
		&c.UnlockCostCoins, &c.IsPublished, &c.PublishedAt, &c.WordCount,
		&c.AuthorNote, &c.WordTarget, &c.ScheduledAt, &c.ChapterLabel,
		&c.SortOrder, &c.UpdatedAt)
	return c, err
}

// listChapters returns published chapter METADATA only — never bodies.
func (s *server) listChapters(w http.ResponseWriter, r *http.Request) {
	slug := chi.URLParam(r, "slug")
	novelID, authorID, visible, found, adultBlocked, err := s.novelVisibilityAdult(r, slug)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if adultBlocked {
		writeError(w, http.StatusForbidden, "adult_content_hidden")
		return
	}
	if !found || !visible {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return
	}
	// Scheduled chapters stay hidden until their time; the author and
	// staff preview them here (badge via scheduled_at) and in studio.
	preview := false
	var viewerID any
	if u, ok := userFromContext(r.Context()); ok {
		viewerID = u.ID
		if u.ID == authorID || isAdmin(u) {
			preview = true
		}
	}
	// author_note is part of the chapter content: on a LOCKED chapter
	// it is blanked for anyone who has not unlocked it (author/staff
	// preview excepted), matching getChapterContent's 403. Free
	// chapters keep their note — it is shown with the chapter.
	rows, err := s.pool.Query(r.Context(),
		`SELECT `+chapterMetaCols+`,
		        EXISTS (SELECT 1 FROM chapter_unlocks cu
		                 WHERE cu.chapter_id = chapters.id
		                   AND cu.user_id = $3::uuid)
		   FROM chapters
		  WHERE novel_id = $1 AND is_published
		    AND ($2 OR scheduled_at IS NULL OR scheduled_at <= now())
		  ORDER BY sort_order ASC, number ASC`, novelID, preview, viewerID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	chapters := []chapterMeta{}
	for rows.Next() {
		var c chapterMeta
		var unlocked bool
		err := rows.Scan(&c.ID, &c.NovelID, &c.Number, &c.Title, &c.IsLocked,
			&c.UnlockCostCoins, &c.IsPublished, &c.PublishedAt, &c.WordCount,
			&c.AuthorNote, &c.WordTarget, &c.ScheduledAt, &c.ChapterLabel,
			&c.SortOrder, &c.UpdatedAt, &unlocked)
		if err != nil {
			s.serverError(w, err)
			return
		}
		// AKSPEN: tidak ada bab berbayar. Baris warisan yang
		// terkunci/berharga tampil dan terbaca sebagai bab biasa.
		_ = unlocked
		c.IsLocked = false
		c.UnlockCostCoins = 0
		chapters = append(chapters, c)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"chapters": chapters})
}

// getChapterContent serves a chapter as paragraph chunks (no single
// full-body field) with Cache-Control: no-store. Reading requires
// login (route-level requireAuth: anonymous free and locked
// chapters alike get a clean 401, zero content); a locked chapter
// returns 403 chapter_locked with zero content for unentitled
// readers. 18+ stays opt-in.
func (s *server) getChapterContent(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if throttled, retrySecs := s.throttledFor(r); throttled {
		w.Header().Set("Retry-After", strconv.Itoa(retrySecs))
		writeError(w, http.StatusTooManyRequests, "rate_limited")
		return
	}
	u, _ := userFromContext(r.Context())
	viewerID := u.ID
	slug := chi.URLParam(r, "slug")
	number, err := strconv.Atoi(chi.URLParam(r, "number"))
	if err != nil || number < 1 {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return
	}
	var (
		novelID, novelTitle, novelLanguage, authorID string
		authorName                                   string
		chapterID, title, body, authorNote           string
		chapterLabel                                 string
		isLocked                                     bool
		isAdult                                      bool
		unlockCost, wordCount                        int
		publishedAt                                  *time.Time
		entitled                                     bool
		likesCount, readsCount, commentsCount        int64
		likedByMe                                    bool
	)
	err = s.pool.QueryRow(r.Context(),
		`SELECT n.id::text, n.title, n.language, n.author_id::text,
		        COALESCE(NULLIF(u.pen_name, ''), u.display_name),
		        c.id::text, c.title, c.body, c.is_locked,
		        c.unlock_cost_coins, c.word_count, c.published_at,
		        c.author_note, c.chapter_label,
		        EXISTS (SELECT 1 FROM chapter_unlocks cu
		                 WHERE cu.user_id = $3::uuid AND cu.chapter_id = c.id),
		        `+likesCountExpr+`::bigint,
		        EXISTS (SELECT 1 FROM novel_likes nl
		                 WHERE nl.novel_id = n.id AND nl.user_id = $3::uuid),
		        n.reads_count,
		        (SELECT COUNT(*) FROM comments cm
		          WHERE cm.chapter_id = c.id AND cm.hidden_at IS NULL
		            AND cm.paragraph_index IS NULL),
		        `+adultNovelPredicate+`
		   FROM novels n
		   JOIN users u ON u.id = n.author_id
		   JOIN chapters c ON c.novel_id = n.id
		   LEFT JOIN novels fo ON fo.id = n.fanfic_of_novel_id
		  WHERE n.slug = $1 AND c.number = $2 AND c.is_published AND n.deleted_at IS NULL AND c.deleted_at IS NULL
		    -- Moderation takedown is a hard gate, not just the
		    -- is_public/is_published flips it also performs: a
		    -- chapter/novel restored to published by any other
		    -- path stays closed to readers until staff restore.
		    AND (n.takedown_at IS NULL OR n.author_id = $3::uuid
		         OR EXISTS (SELECT 1 FROM users su WHERE su.id = $3::uuid
		                      AND su.role IN ('admin', 'super_admin')))
		    AND (c.moderation_hidden_at IS NULL OR n.author_id = $3::uuid
		         OR EXISTS (SELECT 1 FROM users su WHERE su.id = $3::uuid
		                      AND su.role IN ('admin', 'super_admin')))
		    AND (c.scheduled_at IS NULL OR c.scheduled_at <= now()
		         OR n.author_id = $3::uuid
		         OR EXISTS (SELECT 1 FROM users su
		                     WHERE su.id = $3::uuid
		                       AND su.role IN ('admin', 'super_admin')))
		    AND ((n.is_public AND (n.fanfic_of_novel_id IS NULL OR n.fanfic_status = 'accepted'))
		         OR n.author_id = $3::uuid OR fo.author_id = $3::uuid
		         OR EXISTS (SELECT 1 FROM users su
		                     WHERE su.id = $3::uuid
		                       AND su.role IN ('admin', 'super_admin')))`,
		slug, number, viewerID).
		Scan(&novelID, &novelTitle, &novelLanguage, &authorID, &authorName, &chapterID, &title, &body,
			&isLocked, &unlockCost, &wordCount, &publishedAt, &authorNote, &chapterLabel, &entitled,
			&likesCount, &likedByMe, &readsCount, &commentsCount, &isAdult)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	// 18+ gate (000050): closed reader until the user opts in via
	// Pengaturan; the author (and staff) always pass. Zero content.
	if adultBlockedFor(isAdult, u.ShowAdultContent, authorID == u.ID, isAdmin(u)) {
		writeError(w, http.StatusForbidden, "adult_content_hidden")
		return
	}
	// Fail-closed entitlement predicate: paywalled = is_locked OR
	// priced. The two must agree (migration 000024 enforces
	// free => price 0, locked => price 1..1000), but if a row ever
	// disagrees — e.g. Bab 2 priced 5 with is_locked lost — the
	// price alone still paywalls it. Only an existing entitlement,
	// the novel's author, or staff may read it; everyone else gets
	// 403 with zero content (no chunks, no author note).
	// AKSPEN: bab terbit terbaca member tanpa entitlement koin,
	// termasuk baris warisan is_locked/berharga. Login tetap
	// wajib (requireAuth di route), 18+ tetap di atas.
	_, _, _ = isLocked, unlockCost, entitled
	// Inline distinct-chapter velocity gate (chapter_velocity.go):
	// a fast walk through many distinct chapters 429s here, before
	// any body is served; normal reading, infinite scroll,
	// prefetch, tabs and re-opens stay under the burst/refill
	// budgets. Author/staff preview is exempt. Denied requests
	// record no access event — only served content counts below.
	if authorID != u.ID && !isAdmin(u) &&
		!s.chapterVelocityOK(w, r, u.ID, slug, number) {
		return
	}
	// Scraper-velocity event: only content actually served, never
	// paywall probes, author/staff preview, or (counted separately)
	// next-chapter prefetch — normal reading must not look like
	// scraping to the detectors.
	if authorID != u.ID && !isAdmin(u) {
		go s.recordChapterAccess(r, u.ID, slug, number, isPrefetchRequest(r))
	}
	// Count the read once per reader per novel (000020): the first
	// chapter actually served to a non-author, non-staff reader bumps
	// reads_count, which drives popularity ordering and the
	// likes/reads rating. Best-effort: a counting failure must never
	// block reading, so it is logged, not returned.
	if authorID != u.ID && !isAdmin(u) {
		s.recordChapterView(r, u.ID, novelID, chapterID, "served")
		if _, err := s.pool.Exec(r.Context(),
			`WITH ins AS (
			   INSERT INTO novel_reads (user_id, novel_id) VALUES ($1, $2)
			   ON CONFLICT (user_id, novel_id) DO NOTHING
			   RETURNING novel_id)
			 UPDATE novels SET reads_count = reads_count + 1
			  WHERE id = (SELECT novel_id FROM ins)`,
			u.ID, novelID); err != nil && !dberr.IsCanceled(err) {
			if dberr.IsTransient(err) {
				s.logTransient(err)
			} else {
				log.Printf("akspen-rusa: count read: %v", err)
			}
		}
	}
	if wordCount <= 0 {
		wordCount = countChapterWords(body)
	}
	chunks := chunkBody(body)
	// Per-reader watermark token (watermark.go): embedded
	// invisibly by the reader so leaked text traces back to this
	// account + chapter. Author/staff preview gets none.
	watermark := ""
	if authorID != u.ID && !isAdmin(u) {
		watermark = s.chapterWatermarkToken(u.ID, chapterID)
		go s.recordChapterWatermark(u.ID, chapterID, watermark)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"novel": map[string]any{
			"id":   novelID,
			"slug": slug, "title": novelTitle, "language": novelLanguage,
			// Like state sejak halaman dibuka, bukan 0 lalu baru
			// benar setelah klik Suka.
			"likes_count": likesCount, "liked_by_me": likedByMe,
			"rating_percent": ratingPercent(likesCount, readsCount),
			"like_rating":    likeRating(likesCount, readsCount),
			// Lets the reader hide the gift button on the author's
			// own novel (self-gift is refused server-side anyway).
			"author_id": authorID, "author_name": authorName,
		},
		"chapter": map[string]any{
			"id": chapterID, "number": number, "title": title,
			"is_locked": false, "unlock_cost_coins": 0,
			// Explicit access grant so the reader can fail closed:
			// paywalled content without this flag is never rendered.
			"access_granted": true,
			"word_count":     wordCount, "published_at": publishedAt,
			"author_note": authorNote, "chapter_label": chapterLabel,
			"comments_count": commentsCount,
			"watermark":      watermark,
		},
		"chunks":      chunks,
		"chunk_count": len(chunks),
	})
}

// chunkBody splits a chapter body into paragraph chunks. Long paragraphs
// are split further at sentence/space boundaries so no single chunk is
// the whole chapter (anti-scrape: no one-field full text to lift).
func chunkBody(body string) []string {
	body = strings.ReplaceAll(body, "\r\n", "\n")
	chunks := []string{}
	for _, para := range strings.Split(body, "\n") {
		para = strings.TrimSpace(para)
		if para == "" {
			continue
		}
		if isTextBoxLine(para) {
			// Boxed template: one chunk, however long the payload.
			chunks = append(chunks, para)
			continue
		}
		chunks = append(chunks, splitLong(para, 1000)...)
	}
	if len(chunks) == 0 {
		return []string{}
	}
	return chunks
}

func splitLong(s string, maxRunes int) []string {
	runes := []rune(s)
	if len(runes) <= maxRunes {
		return []string{s}
	}
	var out []string
	for len(runes) > maxRunes {
		window := runes[:maxRunes]
		cut := -1
		// Prefer a sentence boundary in the back half of the window.
		for i := len(window) - 1; i > maxRunes/2; i-- {
			if (window[i] == '.' || window[i] == '!' || window[i] == '?') &&
				i+1 < len(runes) && runes[i+1] == ' ' {
				cut = i + 1
				break
			}
		}
		if cut < 0 {
			for i := len(window) - 1; i > maxRunes/2; i-- {
				if window[i] == ' ' {
					cut = i
					break
				}
			}
		}
		if cut < 0 {
			cut = maxRunes
		}
		out = append(out, strings.TrimSpace(string(runes[:cut])))
		runes = []rune(strings.TrimSpace(string(runes[cut:])))
	}
	if len(runes) > 0 {
		out = append(out, string(runes))
	}
	return out
}

// --- Author writes --------------------------------------------------------

func slugify(title string) string {
	var b strings.Builder
	lastDash := true // also trims leading dashes
	for _, r := range strings.ToLower(title) {
		switch {
		case r >= 'a' && r <= 'z' || r >= '0' && r <= '9':
			b.WriteRune(r)
			lastDash = false
		default:
			if !lastDash {
				b.WriteByte('-')
				lastDash = true
			}
		}
	}
	slug := strings.Trim(b.String(), "-")
	if len(slug) > 100 {
		slug = strings.Trim(slug[:100], "-")
	}
	return slug
}

// maxTitleWords caps a novel's title at 15 words (Maulana,
// 2026-12-16). Words are whitespace-separated tokens
// (strings.Fields), the same split the frontend counter uses, so
// both sides agree on the count. Enforced on create, patch, and
// fanfic creation; seed commands write directly to SQL and every
// seed title is far below the cap, so they need no bypass. The
// 200-rune title limit still applies on top of this.
const maxTitleWords = 15

func titleWordCount(title string) int {
	return len(strings.Fields(title))
}

// rejectTitleTooLong writes the title_too_long error (with the
// actual count, so clients can show "x/15") and reports whether it
// rejected.
func rejectTitleTooLong(w http.ResponseWriter, title string) bool {
	words := titleWordCount(title)
	if words <= maxTitleWords {
		return false
	}
	writeErrorFields(w, http.StatusBadRequest, "title_too_long", map[string]any{
		"words":     words,
		"max_words": maxTitleWords,
	})
	return true
}

// maxSynopsisWords caps a novel's synopsis/description at 200 words
// (Maulana, 2026-12-16). Words are whitespace-separated tokens
// (strings.Fields), the same split the frontend counter uses, so
// both sides agree on the count. Enforced on create, patch, and
// fanfic creation; seed commands write directly to SQL and their
// synopses are far below the cap, so they need no bypass.
const maxSynopsisWords = 200

func synopsisWordCount(synopsis string) int {
	return len(strings.Fields(synopsis))
}

// rejectSynopsisTooLong writes the synopsis_too_long error (with the
// actual count, so clients can show "x/200") and reports whether it
// rejected.
func rejectSynopsisTooLong(w http.ResponseWriter, synopsis string) bool {
	words := synopsisWordCount(synopsis)
	if words <= maxSynopsisWords {
		return false
	}
	writeErrorFields(w, http.StatusBadRequest, "synopsis_too_long", map[string]any{
		"words":     words,
		"max_words": maxSynopsisWords,
	})
	return true
}

type createNovelBody struct {
	Title    string   `json:"title"`
	Slug     string   `json:"slug"`
	Genre    string   `json:"genre"`
	Language string   `json:"language"`
	Country  string   `json:"country"`
	Synopsis string   `json:"synopsis"`
	CoverURL *string  `json:"cover_url"`
	Status   string   `json:"status"`
	Tags     []string `json:"tags"`
}

func (s *server) createNovel(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body createNovelBody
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
	if body.Status == "" {
		body.Status = "ongoing"
	}
	if body.Slug == "" {
		body.Slug = slugify(body.Title)
	}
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
		(body.Status != "ongoing" && body.Status != "completed" && body.Status != "hiatus") {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if body.CoverURL != nil {
		cover := strings.TrimSpace(*body.CoverURL)
		if cover == "" {
			body.CoverURL = nil
		} else if validCoverURL(cover) {
			body.CoverURL = &cover
		} else if validExternalCoverURL(cover) {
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
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	var novelID string
	err = tx.QueryRow(r.Context(),
		`INSERT INTO novels (slug, title, author_id, genre, language, country, synopsis, cover_url, status)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
		 RETURNING id::text`,
		body.Slug, body.Title, u.ID, body.Genre, body.Language, body.Country,
		body.Synopsis, body.CoverURL, body.Status).Scan(&novelID)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			writeError(w, http.StatusConflict, "slug_taken")
			return
		}
		s.serverError(w, err)
		return
	}
	if err := setNovelTags(r.Context(), tx, novelID, tagSlugs); err != nil {
		s.serverError(w, err)
		return
	}
	// Writing a first book makes you a writer — no activation step.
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
	n, err := s.novelBySlug(r, body.Slug)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"novel": n})
}

type createChapterBody struct {
	Number      int    `json:"number"`
	Title       string `json:"title"`
	Body        string `json:"body"`
	IsLocked    bool   `json:"is_locked"`
	IsPublished bool   `json:"is_published"`
	// Author-set unlock price (Maulana: the author decides lock +
	// price at publish). Required range 1-1000 when locked; defaults
	// to 10 when omitted. Never a reader-supplied amount — this is
	// the author's own price for their own chapter.
	UnlockCostCoins *int       `json:"unlock_cost_coins"`
	AuthorNote      string     `json:"author_note"`
	WordTarget      int        `json:"word_target"`
	ScheduledAt     *time.Time `json:"scheduled_at"`
	// Optional; defaults to "Bab" when omitted/empty.
	ChapterLabel string `json:"chapter_label"`
}

// createChapter adds a chapter to the author's own novel (admins may add
// to any). is_published defaults to false (draft); a future
// scheduled_at implies scheduled-published. The publish state is
// normalized to the canonical draft/scheduled/live trio (000022, see
// normalizeChapterSchedule) exactly like editChapter. The author chooses
// locked/free and the unlock price (1-1000 coins when locked, default
// 10). The body is markdown-ish plain text: raw HTML is stripped
// server-side. A fanfic novel without an accepted license agreement
// may hold drafts but cannot publish.
func (s *server) createChapter(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	slug := chi.URLParam(r, "slug")
	var body createChapterBody
	if !decodeStrict(w, r, &body, 512*1024, false) {
		return
	}
	// Studio Nulis pribadi: bab baru selalu draf pribadi.
	// Permintaan publish/jadwal terbit ditolak server-side,
	// tidak ada bab yang lahir terbit.
	if chapterPublishIntent(&body.IsPublished, body.ScheduledAt, time.Now()) {
		rejectPrivatePublish(w)
		return
	}
	// Store only the title part; the UI adds the "{label} N -" prefix.
	body.Title = stripChapterTitlePrefix(body.Title)
	body.Body = sanitizeChapterBody(body.Body)
	body.AuthorNote = strings.TrimSpace(body.AuthorNote)
	if strings.TrimSpace(body.ChapterLabel) == "" {
		body.ChapterLabel = "Bab"
	}
	label, labelOK := normalizeChapterLabel(body.ChapterLabel)
	body.ChapterLabel = label
	// Draft-first autosave (P0-1): a brand-new chapter may be saved
	// with an empty title/body and no number yet (number 0 = server
	// assigns max+1 below). Only PUBLISHING requires a real title
	// and body, with specific codes the editor can show verbatim.
	if body.Number < 0 || body.Number > 100000 || !labelOK ||
		utf8.RuneCountInString(body.Title) > 200 ||
		utf8.RuneCountInString(body.Body) > 200000 ||
		utf8.RuneCountInString(body.AuthorNote) > 2000 ||
		body.WordTarget < 0 || body.WordTarget > 100000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if !chapterImagesWithinLimit(body.Body) {
		writeError(w, http.StatusBadRequest, "too_many_chapter_images")
		return
	}
	// Schedule validation + normalization (canonical states, same
	// rules as editChapter): >maxScheduleAhead out is rejected; a
	// future scheduled_at means scheduled-published even when
	// is_published was left false (the old false+future combo);
	// a past scheduled_at on a published chapter means live now
	// with the schedule cleared; a draft carries no times at all.
	// published_at is always the go-live moment.
	now := time.Now()
	if body.ScheduledAt != nil && body.ScheduledAt.After(now.Add(maxScheduleAhead)) {
		writeError(w, http.StatusBadRequest, "invalid_schedule")
		return
	}
	var wantPublished *bool
	if body.ScheduledAt == nil || !body.ScheduledAt.After(now) {
		wantPublished = &body.IsPublished
	}
	sched := normalizeChapterSchedule(chapterSchedule{}, wantPublished,
		body.ScheduledAt != nil, body.ScheduledAt, now)
	if sched.published && body.Title == "" {
		writeError(w, http.StatusBadRequest, "title_required")
		return
	}
	if sched.published && body.Body == "" {
		writeError(w, http.StatusBadRequest, "body_required")
		return
	}
	// Price 0/omitted means "not priced yet" (free chapter, or the
	// editor has not set a price): store the default instead of
	// failing the whole autosave. Only out-of-range prices fail.
	// AKSPEN: klien lama yang masih mengirim is_locked/harga
	// diabaikan; bab selalu tersimpan tidak terkunci, harga 0.
	body.IsLocked = false
	unlockCost := 0
	if true {
		// Invariant (000024): a free chapter carries price 0, so a
		// positive price is an unambiguous paywall signal. The
		// editor retains the author's last price client-side and
		// re-sends it on autosave; it must not persist on a free
		// chapter (that ambiguity is what let a priced chapter be
		// served free).
		unlockCost = 0
	}
	var novelID, authorID string
	var takedownAt *time.Time
	err := s.pool.QueryRow(r.Context(),
		`SELECT id::text, author_id::text, takedown_at FROM novels
		  WHERE slug = $1 AND deleted_at IS NULL`, slug).
		Scan(&novelID, &authorID, &takedownAt)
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
	// Publishing into a moderation-taken-down novel would queue
	// unreviewed chapters to go live the moment staff restore it.
	if sched.published && takedownAt != nil && !isAdmin(u) {
		writeError(w, http.StatusForbidden, "novel_taken_down")
		return
	}
	words := countChapterWords(body.Body)
	if sched.published {
		// Publish/schedule word floor (700 words); drafts are
		// free to be shorter.
		if min := s.minChapterPublishWords(); words < min {
			writeChapterTooShort(w, words, min)
			return
		}
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	if sched.published {
		// Atomic fanfic publish gate in the insert tx (same as
		// editChapter): locks the novel row and rechecks license
		// acceptance + the original's 20 published chapters, so a
		// license revoked between any earlier check and commit
		// cannot slip a chapter live/scheduled.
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
	if body.Number == 0 {
		// Server-assigned number (max+1), serialised on the novel
		// row so two tabs creating "the next chapter" at once get
		// consecutive numbers instead of a 409.
		if _, err := tx.Exec(r.Context(),
			`SELECT id FROM novels WHERE id = $1 FOR UPDATE`, novelID); err != nil {
			s.serverError(w, err)
			return
		}
		var next int
		err := tx.QueryRow(r.Context(),
			`SELECT COALESCE(MAX(number), 0) + 1 FROM chapters
			  WHERE novel_id = $1`, novelID).Scan(&next)
		if err != nil {
			s.serverError(w, err)
			return
		}
		body.Number = next
	}
	// New chapters append to the display order (sort_order max+1);
	// number stays the author's chosen identity.
	chapter, err := scanChapterMeta(tx.QueryRow(r.Context(),
		`INSERT INTO chapters (novel_id, number, title, body, is_locked, unlock_cost_coins, is_published, published_at, word_count, author_note, word_target, scheduled_at, chapter_label, sort_order)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
		         (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM chapters WHERE novel_id = $1))
		 RETURNING `+chapterMetaCols,
		novelID, body.Number, body.Title, body.Body, body.IsLocked, unlockCost,
		sched.published, sched.publishedAt, words,
		body.AuthorNote, body.WordTarget, sched.scheduledAt, body.ChapterLabel))
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			writeError(w, http.StatusConflict, "chapter_exists")
			return
		}
		s.serverError(w, err)
		return
	}
	if sched.published {
		// Born published = a publish snapshot (000017), same as a
		// draft flipping live in editChapter/bulk.
		if err := snapshotChapterVersion(r.Context(), tx, chapter.ID,
			body.Title, body.Body, "publish", u.ID); err != nil {
			s.serverError(w, err)
			return
		}
		if _, err := tx.Exec(r.Context(),
			`UPDATE novels SET is_public = true, updated_at = now() WHERE id = $1 AND takedown_at IS NULL`, novelID); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if err := recordWritingWords(r.Context(), tx, u.ID, words); err != nil {
		s.serverError(w, err)
		return
	}
	// Karya pribadi: novel lama yang sempat publik kembali
	// privat begitu pemiliknya menulis lagi di Studio Nulis.
	// Bab baru juga aktivitas terakhir karya: updated_at naik
	// tanpa syarat (sebelumnya hanya jalur publish warisan yang
	// menaikkannya, jadi urutan Studio basi).
	if _, err := tx.Exec(r.Context(),
		`UPDATE novels SET is_public = false, updated_at = now()
		  WHERE id = $1`, novelID); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	// Born live (published now, incl. a past scheduled_at) is a
	// publish event for library readers; born scheduled/draft is not.
	if sched.liveVisible(now) {
		s.notifyChapterPublished(r.Context(), chapter.ID, u.ID, u.DisplayName)
	}
	// Plagiarism detection at publish (incl. scheduled): fingerprint
	// + similarity check against other authors, opening a staff
	// review case on a match. Best-effort and never blocking — the
	// chapter is already committed and stays published; similarity
	// is a flag for staff, never a verdict (plagiarism.go).
	if sched.published {
		s.checkPlagiarismOnPublish(r.Context(), chapter.ID)
	}
	writeJSON(w, http.StatusCreated, map[string]any{"chapter": chapter})
}

// --- Author novel update --------------------------------------------------

type patchNovelBody struct {
	Title    *string   `json:"title"`
	Genre    *string   `json:"genre"`
	Language *string   `json:"language"`
	Country  *string   `json:"country"`
	Synopsis *string   `json:"synopsis"`
	Status   *string   `json:"status"`
	IsPublic *bool     `json:"is_public"`
	Tags     *[]string `json:"tags"`
}

// patchNovel updates the author's own novel (admins may update any).
// Only provided fields change; when tags is present it REPLACES the
// novel's whole tag set (validated against the tags table).
func (s *server) patchNovel(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	slug := chi.URLParam(r, "slug")
	var body patchNovelBody
	if !decodeStrict(w, r, &body, 16384, false) {
		return
	}
	var novelID, authorID string
	err := s.pool.QueryRow(r.Context(),
		`SELECT id::text, author_id::text FROM novels
		  WHERE slug = $1 AND deleted_at IS NULL`, slug).
		Scan(&novelID, &authorID)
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

	var sets []string
	var args []any
	add := func(col string, val any) {
		args = append(args, val)
		sets = append(sets, fmt.Sprintf("%s = $%d", col, len(args)))
	}
	invalid := func() { writeError(w, http.StatusBadRequest, "invalid_body") }
	if body.Title != nil {
		title := strings.TrimSpace(*body.Title)
		if rejectTitleTooLong(w, title) {
			return
		}
		if utf8.RuneCountInString(title) < 1 || utf8.RuneCountInString(title) > 200 {
			invalid()
			return
		}
		add("title", title)
	}
	if body.Genre != nil {
		genre := strings.ToLower(strings.TrimSpace(*body.Genre))
		if !s.genreExists(r.Context(), genre) {
			invalid()
			return
		}
		add("genre", genre)
	}
	if body.Language != nil {
		language := strings.ToLower(strings.TrimSpace(*body.Language))
		if !languageRe.MatchString(language) {
			invalid()
			return
		}
		add("language", language)
	}
	if body.Country != nil {
		country := strings.ToUpper(strings.TrimSpace(*body.Country))
		if !countryRe.MatchString(country) {
			invalid()
			return
		}
		add("country", country)
	}
	if body.Synopsis != nil {
		synopsis := strings.TrimSpace(*body.Synopsis)
		if rejectSynopsisTooLong(w, synopsis) {
			return
		}
		add("synopsis", synopsis)
	}
	if body.Status != nil {
		status := strings.ToLower(strings.TrimSpace(*body.Status))
		if status != "ongoing" && status != "completed" && status != "hiatus" {
			invalid()
			return
		}
		add("status", status)
	}
	if body.IsPublic != nil {
		// Studio Nulis pribadi: menjadikan karya publik ditolak
		// server-side untuk siapa pun (termasuk staff yang
		// mengedit karya sendiri); menjadikan privat tetap boleh.
		if *body.IsPublic {
			rejectPrivatePublish(w)
			return
		}
		add("is_public", false)
	}
	var tagSlugs []string
	if body.Tags != nil {
		slugs, ok := normalizeTagSlugs(*body.Tags)
		if !ok {
			invalid()
			return
		}
		unknown, err := validateTagSlugs(r.Context(), s.pool, slugs)
		if err != nil {
			s.serverError(w, err)
			return
		}
		if len(unknown) > 0 {
			invalidTagsError(w, unknown)
			return
		}
		tagSlugs = slugs
	}
	if len(sets) == 0 && body.Tags == nil {
		invalid()
		return
	}
	// Karya pribadi: patch apa pun mengembalikan novel lama
	// yang sempat publik menjadi privat.
	if body.IsPublic == nil {
		add("is_public", false)
	}

	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	if len(sets) > 0 {
		args = append(args, novelID)
		query := fmt.Sprintf(
			`UPDATE novels SET %s, updated_at = now() WHERE id = $%d`,
			strings.Join(sets, ", "), len(args))
		if _, err := tx.Exec(r.Context(), query, args...); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if body.Tags != nil {
		if err := setNovelTags(r.Context(), tx, novelID, tagSlugs); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	n, err := s.novelBySlug(r, slug)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"novel": n})
}

// recordChapterView counts one served/paywall-hit per reader per
// chapter per day (000037). Best-effort: never blocks reading.
// Hari Asia/Jakarta, sama dengan recordAkspenChapterRead, supaya
// kedua jalur berbagi dedup yang sama.
func (s *server) recordChapterView(r *http.Request, userID, novelID, chapterID, kind string) {
	if userID == "" {
		return
	}
	_, _ = s.pool.Exec(r.Context(), `
		WITH ins AS (
		  INSERT INTO chapter_view_dedup (user_id, chapter_id, day, kind)
		  VALUES ($1, $2, (now() AT TIME ZONE 'Asia/Jakarta')::date, $4)
		  ON CONFLICT DO NOTHING
		  RETURNING chapter_id
		)
		INSERT INTO chapter_view_daily (novel_id, chapter_id, day, served, paywall_hits)
		SELECT $3, chapter_id, (now() AT TIME ZONE 'Asia/Jakarta')::date,
		       CASE WHEN $4 = 'served' THEN 1 ELSE 0 END,
		       CASE WHEN $4 = 'paywall_hit' THEN 1 ELSE 0 END
		  FROM ins
		ON CONFLICT (chapter_id, day) DO UPDATE SET
		  served = chapter_view_daily.served + EXCLUDED.served,
		  paywall_hits = chapter_view_daily.paywall_hits + EXCLUDED.paywall_hits`,
		userID, chapterID, novelID, kind)
}
