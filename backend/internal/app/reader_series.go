package app

// Per-novel reader series for the writer Studio chart: real
// reading_sessions on the novel's chapters, grouped by
// Asia/Jakarta calendar day (the same day boundary as
// streak/check-in and the admin dashboard series).

import (
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"
)

type readerSeriesPoint struct {
	Date     string `json:"date"`
	Readers  int64  `json:"readers"`
	Sessions int64  `json:"sessions"`
}

// authorReaderSeries: GET /author/novels/{slug}/reader-series?days=30
//
// Owner only: studioNovel also admits an actively contracted
// editor (myAuthorChapters), so ownerOrAdmin is required on top,
// like deleteAuthorChapter. Staff never reach the handler — the
// author route group runs rejectStaff — so in practice only the
// novel's owner gets the series. Unknown slug 404, non-owner 403.
//
// days must be 1, 3, 7, or 30 in the writer UI (14/90 still
// accepted for older links; default 30); anything else is 400
// invalid_query. Statistik = by time (Maulana): days=1 returns
// 24 hourly buckets for today (Asia/Jakarta), longer ranges
// return one point per Jakarta calendar day, zero-filled.
//
// prev_readers/prev_sessions cover the previous period of the
// same length (yesterday for days=1), so the UI delta compares
// equal periods without fetching double range.
//
// A session counts on the Jakarta date of started_at. The
// heartbeat_count >= 1 filter never drops a real session: the
// first heartbeat already creates the row with heartbeat_count=1
// (internal/coins heartbeat, session_id empty), so a zero-count
// row can only be a manually seeded empty shell, not a reader.
//
// total_readers is COUNT(DISTINCT user_id) over the whole range,
// not the sum of the daily readers — a reader active on three
// days is one reader in the total but appears in three points.
// total_sessions is the plain session count over the range.
func (s *server) authorReaderSeries(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	slug := chi.URLParam(r, "slug")
	novelID, ownerOrAdmin, ok := s.studioNovel(w, r, u, slug)
	if !ok {
		return
	}
	if !ownerOrAdmin {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	days := 30
	if raw := r.URL.Query().Get("days"); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || (n != 1 && n != 3 && n != 7 && n != 14 &&
			n != 30 && n != 90) {
			writeError(w, http.StatusBadRequest, "invalid_query")
			return
		}
		days = n
	}
	rows, err := s.pool.Query(r.Context(), `
		WITH bounds AS (
		  SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date AS today
		),
		buckets AS (
		  SELECT CASE WHEN $2 = 1
		           THEN to_char(b.today, 'YYYY-MM-DD') || 'T' ||
		                lpad(h::text, 2, '0') || ':00'
		           ELSE (b.today - ($2 - 1) + h)::text
		         END AS bucket,
		         h AS ord
		    FROM bounds b,
		         generate_series(0,
		           CASE WHEN $2 = 1 THEN 23 ELSE $2 - 1 END) AS h
		),
		scoped AS (
		  SELECT rs.user_id,
		         CASE WHEN $2 = 1
		           THEN to_char(rs.started_at AT TIME ZONE 'Asia/Jakarta',
		                        'YYYY-MM-DD"T"HH24":00"')
		           ELSE (rs.started_at AT TIME ZONE 'Asia/Jakarta')::date::text
		         END AS bucket
		    FROM reading_sessions rs
		    JOIN chapters c ON c.id = rs.chapter_id
		    CROSS JOIN bounds b
		   WHERE c.novel_id = $1
		     AND rs.heartbeat_count >= 1
		     AND rs.started_at >=
		           ((b.today - ($2 - 1))::timestamp
		              AT TIME ZONE 'Asia/Jakarta')
		     AND rs.started_at <
		           ((b.today + 1)::timestamp
		              AT TIME ZONE 'Asia/Jakarta')
		),
		prev AS (
		  SELECT COUNT(DISTINCT rs.user_id) AS prev_readers,
		         COUNT(*) AS prev_sessions
		    FROM reading_sessions rs
		    JOIN chapters c ON c.id = rs.chapter_id
		    CROSS JOIN bounds b
		   WHERE c.novel_id = $1
		     AND rs.heartbeat_count >= 1
		     AND rs.started_at >=
		           ((b.today - (2 * $2 - 1))::timestamp
		              AT TIME ZONE 'Asia/Jakarta')
		     AND rs.started_at <
		           ((b.today - ($2 - 1))::timestamp
		              AT TIME ZONE 'Asia/Jakarta')
		),
		daily AS (
		  SELECT bucket,
		         COUNT(DISTINCT user_id) AS readers,
		         COUNT(*) AS sessions
		    FROM scoped
		   GROUP BY bucket
		),
		totals AS (
		  SELECT COUNT(DISTINCT user_id) AS total_readers,
		         COUNT(*) AS total_sessions
		    FROM scoped
		)
		SELECT bk.bucket,
		       COALESCE(daily.readers, 0),
		       COALESCE(daily.sessions, 0),
		       totals.total_readers,
		       totals.total_sessions,
		       prev.prev_readers,
		       prev.prev_sessions
		  FROM buckets bk
		  LEFT JOIN daily ON daily.bucket = bk.bucket
		  CROSS JOIN totals
		  CROSS JOIN prev
		 ORDER BY bk.ord ASC`, novelID, days)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	points := []readerSeriesPoint{}
	var totalReaders, totalSessions int64
	var prevReaders, prevSessions int64
	for rows.Next() {
		var p readerSeriesPoint
		if err := rows.Scan(&p.Date, &p.Readers, &p.Sessions,
			&totalReaders, &totalSessions,
			&prevReaders, &prevSessions); err != nil {
			s.serverError(w, err)
			return
		}
		points = append(points, p)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	granularity := "day"
	if days == 1 {
		granularity = "hour"
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"slug":           slug,
		"days":           days,
		"granularity":    granularity,
		"points":         points,
		"total_readers":  totalReaders,
		"total_sessions": totalSessions,
		"prev_readers":   prevReaders,
		"prev_sessions":  prevSessions,
	})
}
