package app

// Search card support (Maulana, 2026-12-13): the top-bar magnifier
// opens a search panel with history (client localStorage), most
// searched terms (aggregated here), and recommendations.
//
// Privacy: a log row stores only the normalized query text, an
// optional user id (NULL when anonymous), and a timestamp. No IP, no
// user agent, no clicked result. "Popular" aggregates the last 30
// days, so old rows (including the migration's seed terms) age out.

import (
	"net/http"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"
)

const (
	searchQueryMaxRunes = 80
	searchPopularDays   = 30
	searchPopularMax    = 20
)

// normalizeSearchQuery trims, lowercases, and collapses internal
// whitespace so "  Senja   Di  Pelabuhan " and "senja di pelabuhan"
// aggregate as one term. Returns "" for empty/control-only input.
func normalizeSearchQuery(raw string) string {
	var b strings.Builder
	space := false
	for _, r := range strings.TrimSpace(raw) {
		if unicode.IsSpace(r) {
			space = b.Len() > 0
			continue
		}
		if unicode.IsControl(r) {
			continue
		}
		if space {
			b.WriteByte(' ')
			space = false
		}
		b.WriteRune(unicode.ToLower(r))
	}
	return b.String()
}

type searchLogRequest struct {
	Query string `json:"query"`
}

// logSearch records one submitted search (Enter, history/popular click,
// or opening a result). Anonymous is fine; optionalAuth attributes the
// row when a valid token rides along.
func (s *server) logSearch(w http.ResponseWriter, r *http.Request) {
	var req searchLogRequest
	if !decodeStrict(w, r, &req, 1024, false) {
		return
	}
	query := normalizeSearchQuery(req.Query)
	if query == "" || utf8.RuneCountInString(query) > searchQueryMaxRunes {
		writeError(w, http.StatusBadRequest, "invalid_query")
		return
	}
	var userID any
	if u, ok := userFromContext(r.Context()); ok {
		userID = u.ID
	}
	if _, err := s.pool.Exec(r.Context(),
		`INSERT INTO search_queries (query, user_id) VALUES ($1, $2)`,
		query, userID); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"ok": true, "query": query})
}

type popularSearch struct {
	Query string `json:"query"`
	Count int64  `json:"count"`
}

// popularSearches returns the most-searched terms of the last 30 days,
// most frequent first (recency breaks ties). ?limit= caps the list
// (default 10, max 20).
func (s *server) popularSearches(w http.ResponseWriter, r *http.Request) {
	limit := 10
	if raw := r.URL.Query().Get("limit"); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 1 {
			writeError(w, http.StatusBadRequest, "invalid_limit")
			return
		}
		limit = min(n, searchPopularMax)
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT query, count(*)::bigint AS n
		   FROM search_queries
		  WHERE created_at >= now() - make_interval(days => $1)
		  GROUP BY query
		  ORDER BY n DESC, max(created_at) DESC
		  LIMIT $2`, searchPopularDays, limit)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	queries := []popularSearch{}
	for rows.Next() {
		var p popularSearch
		if err := rows.Scan(&p.Query, &p.Count); err != nil {
			s.serverError(w, err)
			return
		}
		queries = append(queries, p)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"queries": queries})
}

type searchAuthor struct {
	ID          string  `json:"id"`
	DisplayName string  `json:"display_name"`
	Username    *string `json:"username"`
	AvatarURL   *string `json:"avatar_url"`
}

// searchAuthors: GET /search/authors?q= — PENULIS group in the search
// panel. Only users with at least one public novel, never staff,
// suspended, or deleted accounts.
func (s *server) searchAuthors(w http.ResponseWriter, r *http.Request) {
	q := normalizeSearchQuery(r.URL.Query().Get("q"))
	if q == "" || utf8.RuneCountInString(q) > searchQueryMaxRunes {
		writeJSON(w, http.StatusOK, map[string]any{"authors": []searchAuthor{}})
		return
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT u.id::text, COALESCE(NULLIF(u.pen_name, ''), u.display_name),
		        u.username::text, u.avatar_url
		   FROM users u
		  WHERE u.deleted_at IS NULL AND u.suspended_at IS NULL
		    AND u.role NOT IN ('admin', 'super_admin')
		    AND EXISTS (SELECT 1 FROM novels n
		                 WHERE n.author_id = u.id AND n.is_public
		                   AND n.deleted_at IS NULL AND n.takedown_at IS NULL)
		    AND (u.display_name ILIKE '%' || $1 || '%'
		      OR COALESCE(u.pen_name, '') ILIKE '%' || $1 || '%'
		      OR COALESCE(u.username::text, '') ILIKE '%' || $1 || '%')
		  ORDER BY (lower(COALESCE(u.username::text, '')) = $1) DESC,
		           u.display_name
		  LIMIT 5`, q)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	authors := []searchAuthor{}
	for rows.Next() {
		var a searchAuthor
		if err := rows.Scan(&a.ID, &a.DisplayName, &a.Username, &a.AvatarURL); err != nil {
			s.serverError(w, err)
			return
		}
		authors = append(authors, a)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"authors": authors})
}
