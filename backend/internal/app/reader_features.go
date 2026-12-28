package app

// Reader features batch (2026-12-16): the gaps a reader actually
// feels on top of the existing library / notifications / catalogue.
//
//  1. Reading lists (koleksi baca, migration 000065): curated shelves
//     over the flat library, private by default, optionally public
//     and shareable. Novel visibility is re-checked at read time, so
//     a novel that goes private, is taken down, or is 18+ for a
//     viewer who has not opted in never leaks through someone else's
//     public list.
//  2. Personal recommendations ("Untuk Kamu"): scored from the
//     genres/tags of what the caller saved, liked, and read —
//     excluding their library, likes, and own novels. No signal (or
//     no match) honestly reports basis="popular" instead of dressing
//     the popular list up as personal.
//  3. Data export ("Unduh data saya"): the caller's own account data
//     as one JSON download. Never password hashes, tokens, device/IP
//     signals, payout destinations, or payment secrets.
//  4. Scheduled-release notifier: a chapter whose scheduled_at merely
//     passes used to go live silently (notifyChapterPublished only
//     ran on manual publish transitions). A one-minute sweeper claims
//     due chapters (chapters.release_notified_at, claim-first so two
//     instances cannot double-notify) and fans out the same deduped
//     chapter_new notification to library savers.
//
// Coin logic is untouched: nothing here grants, spends, or prices
// coins, and no client-supplied amount is accepted anywhere.

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

const (
	readingListMaxPerUser  = 50
	readingListMaxItems    = 200
	readingListTitleMax    = 80
	readingListDescMax     = 300
	recommendationsMax     = 20
	scheduledReleaseWindow = 7 * 24 * time.Hour
)

// ---------------------------------------------------------------------------
// Reading lists
// ---------------------------------------------------------------------------

type readingListPreview struct {
	Slug     string  `json:"slug"`
	Title    string  `json:"title"`
	Genre    string  `json:"genre"`
	CoverURL *string `json:"cover_url"`
}

type readingList struct {
	ID          string               `json:"id"`
	OwnerID     string               `json:"owner_id"`
	OwnerName   string               `json:"owner_name"`
	Title       string               `json:"title"`
	Description string               `json:"description"`
	IsPublic    bool                 `json:"is_public"`
	IsMine      bool                 `json:"is_mine"`
	NovelCount  int64                `json:"novel_count"`
	Preview     []readingListPreview `json:"preview"`
	CreatedAt   time.Time            `json:"created_at"`
	UpdatedAt   time.Time            `json:"updated_at"`
}

// readingListSelect is the summary projection. $1 = viewer id (uuid or
// NULL), $2 = viewer shows adult content. novel_count and preview only
// count novels the viewer may actually see (public, or their own;
// 18+ only with the opt-in or for the novel's author), so a public
// list never advertises a hidden novel's existence to strangers.
const readingListSelect = `
SELECT l.id::text, l.owner_id::text, ou.display_name, l.title,
       l.description, l.is_public, l.created_at, l.updated_at,
       (SELECT COUNT(*) FROM reading_list_items i
          JOIN novels n ON n.id = i.novel_id
         WHERE i.list_id = l.id
           AND (` + publicNovelPredicate + ` OR n.author_id = $1::uuid)
           AND ($2 OR n.author_id = $1::uuid OR NOT ` + adultNovelPredicate + `)),
       COALESCE((SELECT jsonb_agg(jsonb_build_object(
                   'slug', p.slug, 'title', p.title, 'genre', p.genre,
                   'cover_url', p.cover_url) ORDER BY p.created_at)
                   FROM (SELECT n.slug, n.title, n.genre, n.cover_url,
                                i.created_at
                           FROM reading_list_items i
                           JOIN novels n ON n.id = i.novel_id
                          WHERE i.list_id = l.id
                            AND (` + publicNovelPredicate + ` OR n.author_id = $1::uuid)
                            AND ($2 OR n.author_id = $1::uuid
                                 OR NOT ` + adultNovelPredicate + `)
                          ORDER BY i.created_at
                          LIMIT 4) p), '[]'::jsonb)
  FROM reading_lists l
  JOIN users ou ON ou.id = l.owner_id`

func scanReadingList(row pgx.Row, viewerID string) (readingList, error) {
	var l readingList
	var previewJSON []byte
	err := row.Scan(&l.ID, &l.OwnerID, &l.OwnerName, &l.Title,
		&l.Description, &l.IsPublic, &l.CreatedAt, &l.UpdatedAt,
		&l.NovelCount, &previewJSON)
	if err != nil {
		return l, err
	}
	l.IsMine = viewerID != "" && viewerID == l.OwnerID
	l.Preview = []readingListPreview{}
	if len(previewJSON) > 0 {
		if err := json.Unmarshal(previewJSON, &l.Preview); err != nil {
			return l, err
		}
	}
	return l, nil
}

func readingListViewer(r *http.Request) (viewerID string, viewerArg any, showAdult bool) {
	if u, ok := userFromContext(r.Context()); ok {
		return u.ID, u.ID, u.ShowAdultContent
	}
	return "", nil, false
}

type readingListBody struct {
	Title       *string `json:"title"`
	Description *string `json:"description"`
	IsPublic    *bool   `json:"is_public"`
}

// cleanReadingListText trims and bounds one text field; ok=false when
// the (trimmed) value exceeds max runes or, for required fields, is
// empty. Control characters other than plain spaces are dropped so a
// list title cannot smuggle layout-breaking bytes into other pages.
func cleanReadingListText(raw string, max int, required bool) (string, bool) {
	cleaned := strings.Map(func(r rune) rune {
		if r < 0x20 || r == 0x7f {
			return ' '
		}
		return r
	}, raw)
	cleaned = strings.Join(strings.Fields(cleaned), " ")
	if utf8.RuneCountInString(cleaned) > max || (required && cleaned == "") {
		return "", false
	}
	return cleaned, true
}

// createReadingList: POST /me/reading-lists
func (s *server) createReadingList(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body readingListBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	if body.Title == nil {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	title, ok := cleanReadingListText(*body.Title, readingListTitleMax, true)
	if !ok {
		writeError(w, http.StatusBadRequest, "invalid_title")
		return
	}
	description := ""
	if body.Description != nil {
		description, ok = cleanReadingListText(*body.Description, readingListDescMax, false)
		if !ok {
			writeError(w, http.StatusBadRequest, "invalid_description")
			return
		}
	}
	isPublic := body.IsPublic != nil && *body.IsPublic
	var id string
	// Cap enforced inside the INSERT so concurrent creates cannot
	// race past it; no row back means the cap is hit.
	err := s.pool.QueryRow(r.Context(),
		`INSERT INTO reading_lists (owner_id, title, description, is_public)
		 SELECT $1, $2, $3, $4
		  WHERE (SELECT COUNT(*) FROM reading_lists WHERE owner_id = $1) < $5
		 RETURNING id::text`,
		u.ID, title, description, isPublic, readingListMaxPerUser).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusBadRequest, "reading_list_limit")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	list, err := scanReadingList(s.pool.QueryRow(r.Context(),
		readingListSelect+` WHERE l.id = $3`, u.ID, u.ShowAdultContent, id), u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"list": list})
}

// myReadingLists: GET /me/reading-lists — own lists, recently touched
// first (adding a novel bumps updated_at).
func (s *server) myReadingLists(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	s.writeReadingLists(w, r, ` WHERE l.owner_id = $3
		 ORDER BY l.updated_at DESC, l.created_at DESC`, u.ID)
}

// userReadingLists: GET /users/{id}/reading-lists — a user's PUBLIC
// lists only (their private shelves stay theirs, even for themself;
// /me/reading-lists is the own view).
func (s *server) userReadingLists(w http.ResponseWriter, r *http.Request) {
	ownerID := chi.URLParam(r, "id")
	if !uuidRe.MatchString(ownerID) {
		writeError(w, http.StatusNotFound, "user_not_found")
		return
	}
	s.writeReadingLists(w, r, ` WHERE l.owner_id = $3 AND l.is_public
		 ORDER BY l.updated_at DESC, l.created_at DESC`, ownerID)
}

func (s *server) writeReadingLists(w http.ResponseWriter, r *http.Request, where string, ownerID string) {
	viewerID, viewer, showAdult := readingListViewer(r)
	rows, err := s.pool.Query(r.Context(), readingListSelect+where,
		viewer, showAdult, ownerID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	lists := []readingList{}
	for rows.Next() {
		list, err := scanReadingList(rows, viewerID)
		if err != nil {
			s.serverError(w, err)
			return
		}
		lists = append(lists, list)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"lists": lists})
}

// getReadingList: GET /reading-lists/{id} — public lists for anyone,
// private lists for the owner only; anything else is a clean 404 so
// private list ids cannot be probed. Novels use the canonical novel
// projection, filtered to what this viewer may see.
func (s *server) getReadingList(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "reading_list_not_found")
		return
	}
	viewerID, viewer, showAdult := readingListViewer(r)
	list, err := scanReadingList(s.pool.QueryRow(r.Context(),
		readingListSelect+` WHERE l.id = $3
		   AND (l.is_public OR l.owner_id = $1::uuid)`,
		viewer, showAdult, id), viewerID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "reading_list_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT n.slug FROM reading_list_items i
		   JOIN novels n ON n.id = i.novel_id
		  WHERE i.list_id = $1
		    AND (`+publicNovelPredicate+` OR n.author_id = $2::uuid)
		    AND ($3 OR n.author_id = $2::uuid OR NOT `+adultNovelPredicate+`)
		  ORDER BY i.created_at`,
		id, viewer, showAdult)
	if err != nil {
		s.serverError(w, err)
		return
	}
	var slugs []string
	for rows.Next() {
		var slug string
		if err := rows.Scan(&slug); err != nil {
			rows.Close()
			s.serverError(w, err)
			return
		}
		slugs = append(slugs, slug)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	novels := []novel{}
	for _, slug := range slugs {
		n, err := s.novelBySlug(r, slug)
		if err != nil {
			s.serverError(w, err)
			return
		}
		redactFanficLicenseForAnon(r, &n)
		novels = append(novels, n)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"list": list, "novels": novels,
	})
}

// ownReadingList resolves a list the caller owns; writes the 404 and
// returns false otherwise (missing and someone else's look identical).
func (s *server) ownReadingList(w http.ResponseWriter, r *http.Request) (string, bool) {
	u, _ := userFromContext(r.Context())
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "reading_list_not_found")
		return "", false
	}
	var exists bool
	err := s.pool.QueryRow(r.Context(),
		`SELECT EXISTS (SELECT 1 FROM reading_lists
		                 WHERE id = $1 AND owner_id = $2)`,
		id, u.ID).Scan(&exists)
	if err != nil {
		s.serverError(w, err)
		return "", false
	}
	if !exists {
		writeError(w, http.StatusNotFound, "reading_list_not_found")
		return "", false
	}
	return id, true
}

// updateReadingList: PATCH /me/reading-lists/{id}
func (s *server) updateReadingList(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	id, ok := s.ownReadingList(w, r)
	if !ok {
		return
	}
	var body readingListBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	if body.Title == nil && body.Description == nil && body.IsPublic == nil {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	var title, description any
	if body.Title != nil {
		cleaned, valid := cleanReadingListText(*body.Title, readingListTitleMax, true)
		if !valid {
			writeError(w, http.StatusBadRequest, "invalid_title")
			return
		}
		title = cleaned
	}
	if body.Description != nil {
		cleaned, valid := cleanReadingListText(*body.Description, readingListDescMax, false)
		if !valid {
			writeError(w, http.StatusBadRequest, "invalid_description")
			return
		}
		description = cleaned
	}
	var isPublic any
	if body.IsPublic != nil {
		isPublic = *body.IsPublic
	}
	if _, err := s.pool.Exec(r.Context(),
		`UPDATE reading_lists
		    SET title = COALESCE($3, title),
		        description = COALESCE($4, description),
		        is_public = COALESCE($5, is_public),
		        updated_at = now()
		  WHERE id = $1 AND owner_id = $2`,
		id, u.ID, title, description, isPublic); err != nil {
		s.serverError(w, err)
		return
	}
	list, err := scanReadingList(s.pool.QueryRow(r.Context(),
		readingListSelect+` WHERE l.id = $3`, u.ID, u.ShowAdultContent, id), u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"list": list})
}

// deleteReadingList: DELETE /me/reading-lists/{id}
func (s *server) deleteReadingList(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	id, ok := s.ownReadingList(w, r)
	if !ok {
		return
	}
	if _, err := s.pool.Exec(r.Context(),
		`DELETE FROM reading_lists WHERE id = $1 AND owner_id = $2`,
		id, u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true, "id": id})
}

// addReadingListNovel: POST /me/reading-lists/{id}/novels/{slug} —
// idempotent; the novel must be visible to the caller (same gate as
// saving to the library), so a list can never become a side channel
// to a private or 18+-hidden novel.
func (s *server) addReadingListNovel(w http.ResponseWriter, r *http.Request) {
	id, ok := s.ownReadingList(w, r)
	if !ok {
		return
	}
	var body struct{}
	if !decodeStrict(w, r, &body, 1024, true) {
		return
	}
	slug := chi.URLParam(r, "slug")
	novelID, _, visible, found, err := s.novelVisibility(r, slug)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if !found || !visible {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return
	}
	// One statement: insert unless already present or the list is
	// full. Distinguish the two no-insert outcomes afterwards.
	tag, err := s.pool.Exec(r.Context(),
		`INSERT INTO reading_list_items (list_id, novel_id)
		 SELECT $1, $2
		  WHERE (SELECT COUNT(*) FROM reading_list_items
		          WHERE list_id = $1) < $3
		 ON CONFLICT (list_id, novel_id) DO NOTHING`,
		id, novelID, readingListMaxItems)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		var present bool
		if err := s.pool.QueryRow(r.Context(),
			`SELECT EXISTS (SELECT 1 FROM reading_list_items
			                 WHERE list_id = $1 AND novel_id = $2)`,
			id, novelID).Scan(&present); err != nil {
			s.serverError(w, err)
			return
		}
		if !present {
			writeError(w, http.StatusBadRequest, "reading_list_full")
			return
		}
	} else {
		_, _ = s.pool.Exec(r.Context(),
			`UPDATE reading_lists SET updated_at = now() WHERE id = $1`, id)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"added": true, "list_id": id, "novel_slug": slug,
	})
}

// removeReadingListNovel: DELETE /me/reading-lists/{id}/novels/{slug}
// — idempotent like library removal.
func (s *server) removeReadingListNovel(w http.ResponseWriter, r *http.Request) {
	id, ok := s.ownReadingList(w, r)
	if !ok {
		return
	}
	slug := chi.URLParam(r, "slug")
	if _, err := s.pool.Exec(r.Context(),
		`DELETE FROM reading_list_items
		  WHERE list_id = $1
		    AND novel_id = (SELECT id FROM novels WHERE slug = $2)`,
		id, slug); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"added": false, "list_id": id, "novel_slug": slug,
	})
}

// ---------------------------------------------------------------------------
// Personal recommendations
// ---------------------------------------------------------------------------

// myRecommendations: GET /me/recommendations?limit=10
//
// Signal = the caller's library (weight 1), likes (weight 2 — an
// explicit thumbs-up says more than a save), and novels they have
// reading progress in (weight 1). Candidates are public novels the
// caller has not saved, liked, or written; score is genre affinity
// (x2) plus shared-tag affinity. 18+ follows the usual opt-in gate.
// With no signal or no scored match the response falls back to
// popular titles with basis="popular" so the UI can hide the row
// instead of duplicating the Populer section under a personal label.
func (s *server) myRecommendations(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	limit := 10
	if raw := r.URL.Query().Get("limit"); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 1 {
			writeError(w, http.StatusBadRequest, "invalid_limit")
			return
		}
		limit = min(n, recommendationsMax)
	}

	// Top signal genres, for an honest "based on" caption.
	genreRows, err := s.pool.Query(r.Context(),
		`WITH signal AS (
		   SELECT novel_id, 1 AS w FROM library_entries WHERE user_id = $1
		   UNION ALL
		   SELECT novel_id, 2 FROM novel_likes WHERE user_id = $1
		   UNION ALL
		   SELECT DISTINCT c.novel_id, 1 FROM reading_progress rp
		     JOIN chapters c ON c.id = rp.chapter_id WHERE rp.user_id = $1
		 )
		 SELECT n.genre, SUM(s.w)::bigint AS w
		   FROM signal s JOIN novels n ON n.id = s.novel_id
		  GROUP BY n.genre ORDER BY w DESC, n.genre LIMIT 3`, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	basedOn := []string{}
	for genreRows.Next() {
		var genre string
		var weight int64
		if err := genreRows.Scan(&genre, &weight); err != nil {
			genreRows.Close()
			s.serverError(w, err)
			return
		}
		basedOn = append(basedOn, genre)
	}
	genreRows.Close()
	if err := genreRows.Err(); err != nil {
		s.serverError(w, err)
		return
	}

	slugs, err := s.recommendationSlugs(r, u, limit)
	if err != nil {
		s.serverError(w, err)
		return
	}
	basis := "personal"
	if len(slugs) == 0 {
		basis = "popular"
		basedOn = []string{}
		slugs, err = s.popularFallbackSlugs(r, u, limit)
		if err != nil {
			s.serverError(w, err)
			return
		}
	}
	novels := []novel{}
	for _, slug := range slugs {
		n, err := s.novelBySlug(r, slug)
		if err != nil {
			s.serverError(w, err)
			return
		}
		novels = append(novels, n)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"novels": novels, "basis": basis, "based_on_genres": basedOn,
	})
}

func (s *server) recommendationSlugs(r *http.Request, u user, limit int) ([]string, error) {
	rows, err := s.pool.Query(r.Context(),
		`WITH signal AS (
		   SELECT novel_id, 1 AS w FROM library_entries WHERE user_id = $1
		   UNION ALL
		   SELECT novel_id, 2 FROM novel_likes WHERE user_id = $1
		   UNION ALL
		   SELECT DISTINCT c.novel_id, 1 FROM reading_progress rp
		     JOIN chapters c ON c.id = rp.chapter_id WHERE rp.user_id = $1
		 ), genre_w AS (
		   SELECT n.genre, SUM(s.w) AS w
		     FROM signal s JOIN novels n ON n.id = s.novel_id
		    GROUP BY n.genre
		 ), tag_w AS (
		   SELECT nt.tag_id, SUM(s.w) AS w
		     FROM signal s JOIN novel_tags nt ON nt.novel_id = s.novel_id
		    GROUP BY nt.tag_id
		 ), scored AS (
		   SELECT n.slug, n.reads_count, n.updated_at,
		          COALESCE((SELECT w FROM genre_w WHERE genre = n.genre), 0) * 2
		          + COALESCE((SELECT SUM(tw.w) FROM novel_tags nt
		                        JOIN tag_w tw ON tw.tag_id = nt.tag_id
		                       WHERE nt.novel_id = n.id), 0) AS score
		     FROM novels n
		    WHERE `+publicNovelPredicate+`
		      AND n.author_id <> $1
		      AND NOT EXISTS (SELECT 1 FROM library_entries le
		                       WHERE le.user_id = $1 AND le.novel_id = n.id)
		      AND NOT EXISTS (SELECT 1 FROM novel_likes nl
		                       WHERE nl.user_id = $1 AND nl.novel_id = n.id)
		      AND ($2 OR NOT `+adultNovelPredicate+`)
		 )
		 SELECT slug FROM scored
		  WHERE score > 0
		  ORDER BY score DESC, reads_count DESC, updated_at DESC
		  LIMIT $3`, u.ID, u.ShowAdultContent, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var slugs []string
	for rows.Next() {
		var slug string
		if err := rows.Scan(&slug); err != nil {
			return nil, err
		}
		slugs = append(slugs, slug)
	}
	return slugs, rows.Err()
}

func (s *server) popularFallbackSlugs(r *http.Request, u user, limit int) ([]string, error) {
	rows, err := s.pool.Query(r.Context(),
		`SELECT n.slug FROM novels n
		  WHERE `+publicNovelPredicate+`
		    AND n.author_id <> $1
		    AND NOT EXISTS (SELECT 1 FROM library_entries le
		                     WHERE le.user_id = $1 AND le.novel_id = n.id)
		    AND ($2 OR NOT `+adultNovelPredicate+`)
		  ORDER BY n.reads_count DESC, n.rating_avg DESC, n.updated_at DESC
		  LIMIT $3`, u.ID, u.ShowAdultContent, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var slugs []string
	for rows.Next() {
		var slug string
		if err := rows.Scan(&slug); err != nil {
			return nil, err
		}
		slugs = append(slugs, slug)
	}
	return slugs, rows.Err()
}

// ---------------------------------------------------------------------------
// Data export
// ---------------------------------------------------------------------------

// exportRows runs one own-data query and returns JSON-ready rows.
// Callers select ids as ::text; jsonb columns come back as raw JSON.
func (s *server) exportRows(ctx context.Context, query string, args ...any) ([]map[string]any, error) {
	rows, err := s.pool.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	fields := rows.FieldDescriptions()
	out := []map[string]any{}
	for rows.Next() {
		values, err := rows.Values()
		if err != nil {
			return nil, err
		}
		row := make(map[string]any, len(fields))
		for i, field := range fields {
			value := values[i]
			if raw, ok := value.([]byte); ok {
				value = json.RawMessage(raw)
			}
			row[field.Name] = value
		}
		out = append(out, row)
	}
	return out, rows.Err()
}

const exportRowCap = 5000

// exportMyData: GET /me/export — one JSON file with the caller's own
// account data (profile, library, reading lists, progress, likes,
// follows, comments, notifications, coin ledger, unlocks, own novel
// metadata). Secrets and security signals are never included:
// no password hash, no tokens, no IP/device/fingerprint data, no
// payout destination, no payment credentials. Chapter manuscripts
// stay in Studio's own export; this file carries metadata only.
// Each collection is capped and says so when truncated.
func (s *server) exportMyData(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	ctx := r.Context()

	profile, err := s.exportRows(ctx,
		`SELECT id::text, email::text, display_name, username::text,
		        pen_name, bio, avatar_url, social_links, role,
		        preferred_language, show_adult_content,
		        email_verified_at, created_at, updated_at
		   FROM users WHERE id = $1`, u.ID)
	if err != nil || len(profile) == 0 {
		s.serverError(w, err)
		return
	}
	collections := []struct {
		name  string
		query string
	}{
		{"library", `SELECT n.slug, n.title, le.created_at AS saved_at
		   FROM library_entries le JOIN novels n ON n.id = le.novel_id
		  WHERE le.user_id = $1 ORDER BY le.created_at LIMIT $2`},
		{"reading_lists", `SELECT l.id::text, l.title, l.description,
		        l.is_public, l.created_at, l.updated_at,
		        COALESCE((SELECT jsonb_agg(jsonb_build_object(
		                    'slug', n.slug, 'title', n.title,
		                    'added_at', i.created_at)
		                    ORDER BY i.created_at)
		                    FROM reading_list_items i
		                    JOIN novels n ON n.id = i.novel_id
		                   WHERE i.list_id = l.id), '[]'::jsonb) AS novels
		   FROM reading_lists l WHERE l.owner_id = $1
		  ORDER BY l.created_at LIMIT $2`},
		{"reading_progress", `SELECT n.slug, n.title, c.number AS chapter_number,
		        rp.percent, rp.updated_at
		   FROM reading_progress rp
		   JOIN chapters c ON c.id = rp.chapter_id
		   JOIN novels n ON n.id = c.novel_id
		  WHERE rp.user_id = $1 ORDER BY rp.updated_at DESC LIMIT $2`},
		{"likes", `SELECT n.slug, n.title, nl.created_at AS liked_at
		   FROM novel_likes nl JOIN novels n ON n.id = nl.novel_id
		  WHERE nl.user_id = $1 ORDER BY nl.created_at LIMIT $2`},
		{"following", `SELECT f.author_id::text AS user_id,
		        ou.display_name, ou.username::text, f.created_at
		   FROM follows f JOIN users ou ON ou.id = f.author_id
		  WHERE f.follower_id = $1 ORDER BY f.created_at LIMIT $2`},
		{"followers", `SELECT f.follower_id::text AS user_id,
		        ou.display_name, ou.username::text, f.created_at
		   FROM follows f JOIN users ou ON ou.id = f.follower_id
		  WHERE f.author_id = $1 ORDER BY f.created_at LIMIT $2`},
		{"comments", `SELECT n.slug, n.title, c.number AS chapter_number,
		        cm.paragraph_index, cm.body, cm.created_at, cm.updated_at
		   FROM comments cm
		   JOIN chapters c ON c.id = cm.chapter_id
		   JOIN novels n ON n.id = c.novel_id
		  WHERE cm.user_id = $1 ORDER BY cm.created_at LIMIT $2`},
		{"notifications", `SELECT kind, category, href, payload,
		        read_at, created_at
		   FROM notifications WHERE user_id = $1
		  ORDER BY created_at DESC LIMIT $2`},
		{"coin_ledger", `SELECT amount, kind, ref_type, ref_id,
		        balance_after, created_at
		   FROM coin_ledger WHERE user_id = $1
		  ORDER BY created_at LIMIT $2`},
		{"chapter_unlocks", `SELECT n.slug, n.title,
		        c.number AS chapter_number, cu.created_at AS unlocked_at
		   FROM chapter_unlocks cu
		   JOIN chapters c ON c.id = cu.chapter_id
		   JOIN novels n ON n.id = c.novel_id
		  WHERE cu.user_id = $1 ORDER BY cu.created_at LIMIT $2`},
		{"my_novels", `SELECT slug, title, genre, language, status,
		        is_public, synopsis, created_at, updated_at
		   FROM novels WHERE author_id = $1 AND deleted_at IS NULL
		  ORDER BY created_at LIMIT $2`},
		{"notification_preferences", `SELECT category, enabled, updated_at
		   FROM notification_preferences WHERE user_id = $1 LIMIT $2`},
	}
	data := map[string]any{
		"exported_at": time.Now().UTC(),
		"profile":     profile[0],
		"note": "Ekspor data akun AKSPEN RUSA. Kata sandi, token, sinyal " +
			"keamanan, dan tujuan pembayaran tidak disertakan. " +
			"Naskah Bab diekspor melalui Studio.",
	}
	for _, collection := range collections {
		rows, err := s.exportRows(ctx, collection.query, u.ID, exportRowCap+1)
		if err != nil {
			s.serverError(w, err)
			return
		}
		truncated := len(rows) > exportRowCap
		if truncated {
			rows = rows[:exportRowCap]
		}
		data[collection.name] = rows
		if truncated {
			data[collection.name+"_truncated_at"] = exportRowCap
		}
	}
	w.Header().Set("Content-Disposition",
		`attachment; filename="akspen-rusa-data-`+
			time.Now().UTC().Format("20060102")+`.json"`)
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, data)
}

// ---------------------------------------------------------------------------
// Scheduled-release notifier
// ---------------------------------------------------------------------------

// runScheduledReleaseNotify claims chapters whose scheduled_at has
// passed (within the last week — older ones went live while the
// server was down for a long stretch and notifying now would read as
// spam about stale chapters) and fans out chapter_new to library
// savers. Claim-first UPDATE ... RETURNING: the row is marked before
// notifying, so concurrent instances and restarts cannot double-send;
// notifyChapterPublished additionally dedups per reader per chapter.
func (s *server) runScheduledReleaseNotify(ctx context.Context) (int, error) {
	rows, err := s.pool.Query(ctx,
		`UPDATE chapters c
		    SET release_notified_at = now()
		   FROM novels n
		   JOIN users au ON au.id = n.author_id
		  WHERE c.novel_id = n.id
		    AND c.id IN (
		      SELECT id FROM chapters
		       WHERE is_published
		         AND scheduled_at IS NOT NULL
		         AND scheduled_at <= now()
		         AND scheduled_at > now() - $1::interval
		         AND release_notified_at IS NULL
		         AND deleted_at IS NULL
		         AND moderation_hidden_at IS NULL
		       ORDER BY scheduled_at
		       LIMIT 200)
		  RETURNING c.id::text, n.author_id::text, au.display_name`,
		scheduledReleaseWindow.String())
	if err != nil {
		return 0, err
	}
	type due struct{ chapterID, authorID, authorName string }
	var claimed []due
	for rows.Next() {
		var d due
		if err := rows.Scan(&d.chapterID, &d.authorID, &d.authorName); err != nil {
			rows.Close()
			return 0, err
		}
		claimed = append(claimed, d)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, err
	}
	for _, d := range claimed {
		s.notifyChapterPublished(ctx, d.chapterID, d.authorID, d.authorName)
	}
	return len(claimed), nil
}

// startScheduledReleaseNotifier launches the one-minute sweeper.
// Called once from New(); disabled in tests (RateLimitDisabled, they
// drive runScheduledReleaseNotify explicitly) and via
// SCHEDULED_RELEASE_NOTIFY_DISABLED=1.
func (s *server) startScheduledReleaseNotifier() {
	if s == nil || s.pool == nil || s.cfg.RateLimitDisabled {
		return
	}
	if os.Getenv("SCHEDULED_RELEASE_NOTIFY_DISABLED") == "1" {
		log.Printf("akspen-rusa: scheduled-release notifier disabled " +
			"(SCHEDULED_RELEASE_NOTIFY_DISABLED=1); scheduled chapters " +
			"will go live without a chapter_new notification")
		return
	}
	go func() {
		timer := time.NewTimer(20 * time.Second)
		defer timer.Stop()
		for {
			<-timer.C
			ctx, cancel := context.WithTimeout(
				context.Background(), 2*time.Minute)
			claimed, err := s.runScheduledReleaseNotify(ctx)
			if err != nil {
				log.Printf("akspen-rusa: scheduled-release notify: %v", err)
			} else if claimed > 0 {
				log.Printf("akspen-rusa: scheduled-release notify: "+
					"%d chapter(s) went live", claimed)
			}
			// Bab terjadwal AKSPEN yang jatuh tempo (000131):
			// notifikasi bab baru ke pengikut penulis.
			due, err := s.runAkspenDueChapterNotify(ctx)
			cancel()
			if err != nil {
				log.Printf("akspen-rusa: akspen chapter notify: %v", err)
			} else if due > 0 {
				log.Printf("akspen-rusa: akspen chapter notify: "+
					"%d chapter(s) due", due)
			}
			timer.Reset(time.Minute)
		}
	}()
}
