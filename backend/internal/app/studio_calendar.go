package app

// Release calendar for authors: scheduled + recently published
// chapters across every novel the author owns, in one range query
// (the hub previously fetched chapters per novel). Author-owner
// only; aggregates and own chapter metadata only.

import (
	"net/http"
	"strconv"
	"time"
)

type calendarEntry struct {
	NovelSlug  string    `json:"novel_slug"`
	NovelTitle string    `json:"novel_title"`
	Number     int       `json:"chapter_number"`
	Title      string    `json:"chapter_title"`
	Status     string    `json:"status"` // scheduled | published
	ReleaseAt  time.Time `json:"release_at"`
	IsLocked   bool      `json:"is_locked"`
	CostCoins  int       `json:"unlock_cost_coins"`
	WordCount  int       `json:"word_count"`
}

// authorReleaseCalendar: GET /author/release-calendar?past=14&future=60
func (s *server) authorReleaseCalendar(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	past, future := 14, 60
	if raw := r.URL.Query().Get("past"); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil {
			past = parsed
		}
	}
	if raw := r.URL.Query().Get("future"); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil {
			future = parsed
		}
	}
	if past < 0 {
		past = 0
	}
	if past > 90 {
		past = 90
	}
	if future < 1 {
		future = 1
	}
	if future > 180 {
		future = 180
	}
	now := time.Now().UTC()
	from := now.AddDate(0, 0, -past)
	to := now.AddDate(0, 0, future)

	rows, err := s.pool.Query(r.Context(), `
		SELECT n.slug, n.title, c.number, c.title,
		       CASE WHEN c.scheduled_at > now() THEN 'scheduled'
		            ELSE 'published' END,
		       COALESCE(c.scheduled_at, c.published_at),
		       c.is_locked, c.unlock_cost_coins, c.word_count
		  FROM chapters c
		  JOIN novels n ON n.id = c.novel_id
		 WHERE n.author_id = $1
		   AND c.is_published
		   AND COALESCE(c.scheduled_at, c.published_at) >= $2
		   AND COALESCE(c.scheduled_at, c.published_at) < $3
		 ORDER BY COALESCE(c.scheduled_at, c.published_at) ASC,
		          n.title ASC, c.number ASC
		 LIMIT 500`, u.ID, from, to)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	entries := []calendarEntry{}
	for rows.Next() {
		var e calendarEntry
		if err := rows.Scan(&e.NovelSlug, &e.NovelTitle, &e.Number, &e.Title,
			&e.Status, &e.ReleaseAt, &e.IsLocked, &e.CostCoins,
			&e.WordCount); err != nil {
			s.serverError(w, err)
			return
		}
		entries = append(entries, e)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}

	// Stockpile summary per novel: scheduled chapters waiting and
	// the last scheduled release, so the author sees runway.
	type stockpile struct {
		NovelSlug       string     `json:"novel_slug"`
		NovelTitle      string     `json:"novel_title"`
		ScheduledCount  int64      `json:"scheduled_count"`
		LastScheduledAt *time.Time `json:"last_scheduled_at"`
		DraftCount      int64      `json:"draft_count"`
	}
	srows, err := s.pool.Query(r.Context(), `
		SELECT n.slug, n.title,
		       COUNT(c.id) FILTER (WHERE c.is_published AND c.scheduled_at > now()),
		       MAX(c.scheduled_at) FILTER (WHERE c.is_published AND c.scheduled_at > now()),
		       COUNT(c.id) FILTER (WHERE NOT c.is_published)
		  FROM novels n
		  LEFT JOIN chapters c ON c.novel_id = n.id
		 WHERE n.author_id = $1
		 GROUP BY n.id, n.slug, n.title
		 ORDER BY n.updated_at DESC`, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer srows.Close()
	stock := []stockpile{}
	for srows.Next() {
		var row stockpile
		if err := srows.Scan(&row.NovelSlug, &row.NovelTitle,
			&row.ScheduledCount, &row.LastScheduledAt, &row.DraftCount); err != nil {
			s.serverError(w, err)
			return
		}
		stock = append(stock, row)
	}
	if err := srows.Err(); err != nil {
		s.serverError(w, err)
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"entries": entries, "stockpile": stock,
	})
}
