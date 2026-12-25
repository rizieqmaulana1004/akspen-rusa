package app

// Jadwal Rilis (Rizieq, 2026-12-18): the writer Studio tab
// Karya shows the author's upcoming scheduled chapters across
// all their novels, soonest first. Owner-only by construction:
// the query is scoped to novels the caller owns, future
// scheduled-published chapters only (drafts, live chapters,
// and quarantined chapters never appear).

import (
	"net/http"
	"strconv"
	"time"
)

type scheduledChapter struct {
	NovelSlug   string    `json:"novel_slug"`
	NovelTitle  string    `json:"novel_title"`
	CoverURL    *string   `json:"cover_url"`
	ChapterID   string    `json:"chapter_id"`
	Number      int       `json:"number"`
	Label       string    `json:"chapter_label"`
	Title       string    `json:"title"`
	IsLocked    bool      `json:"is_locked"`
	ScheduledAt time.Time `json:"scheduled_at"`
}

// authorScheduledChapters: GET /author/scheduled-chapters?limit=50
//
// limit defaults to 50, clamped to 1..100; a non-numeric limit
// is 400 invalid_query. Staff never reach this group
// (rejectStaff), anonymous callers get 401 from requireAuth.
func (s *server) authorScheduledChapters(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	limit := 50
	if raw := r.URL.Query().Get("limit"); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid_query")
			return
		}
		limit = n
		if limit < 1 {
			limit = 1
		}
		if limit > 100 {
			limit = 100
		}
	}
	rows, err := s.pool.Query(r.Context(), `
		SELECT n.slug, n.title, n.cover_url,
		       c.id::text, c.number, c.chapter_label, c.title,
		       c.is_locked, c.scheduled_at
		  FROM chapters c
		  JOIN novels n ON n.id = c.novel_id
		 WHERE n.author_id = $1
		   AND c.is_published
		   AND c.scheduled_at > now()
		   AND NOT c.is_quarantined
		 ORDER BY c.scheduled_at ASC, c.number ASC
		 LIMIT $2`, u.ID, limit)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	chapters := []scheduledChapter{}
	for rows.Next() {
		var c scheduledChapter
		if err := rows.Scan(&c.NovelSlug, &c.NovelTitle, &c.CoverURL,
			&c.ChapterID, &c.Number, &c.Label, &c.Title,
			&c.IsLocked, &c.ScheduledAt); err != nil {
			s.serverError(w, err)
			return
		}
		chapters = append(chapters, c)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"chapters": chapters})
}
