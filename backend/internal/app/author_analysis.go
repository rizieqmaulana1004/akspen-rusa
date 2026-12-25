package app

// Per-novel income series + analysis summary for the writer
// Studio (Maulana, 2026-12-17): Statistik Pendapatan is a
// crypto-style chart per work and Analisis Pendapatan /
// Analisis Pembaca are lists per work, mirroring the reader
// pair. All numbers come from real rows only:
//
//   - Income of a novel = the author's coin_ledger rows that
//     are honestly tied to the novel: revenue_share credits
//     whose ref is one of the novel's chapters (unlock split,
//     internal/coins split.go) plus gift_receive credits whose
//     metadata carries this novel's slug (gift sent from the
//     novel/chapter page, gift.go). Net sum, so a clawback
//     debit of the same kinds reduces the day it lands on.
//     Income that cannot be tied to a novel (profile gifts
//     without a slug, escrow, retainer, dispute releases
//     credited against a contract) is NOT attributed here; it
//     still shows in the universal earnings chart/breakdown.
//   - Paid chapters = published, already released, is_locked.
//   - Total unlocks = chapter_unlocks rows on the novel's
//     chapters (one row per reader-chapter entitlement).
//   - Total readers = novels.reads_count, the same counter
//     the reader slide and Performa Novel already display.

import (
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"
)

type earningsSeriesPoint struct {
	Date  string `json:"date"`
	Coins int64  `json:"coins"`
}

// novelIncomeLedgerSQL matches ledger rows (alias l) tied to a
// novel: $1 = author user id, $2 = novel id, $3 = novel slug.
const novelIncomeLedgerSQL = `l.user_id = $1
	AND (
	  (l.kind = 'revenue_share' AND l.ref_type = 'chapter'
	   AND EXISTS (SELECT 1 FROM chapters c
	                WHERE c.id::text = l.ref_id AND c.novel_id = $2))
	  OR
	  (l.kind = 'gift_receive' AND l.metadata->>'novel_slug' = $3)
	)`

// authorEarningsSeries: GET /author/novels/{slug}/earnings-series?days=30
//
// Owner only, same access rule as authorReaderSeries (unknown
// slug 404, non-owner 403, staff never reach the author group).
// days must be 1, 3, 7, or 30 in the writer UI (14/90 still
// accepted; default 30); anything else is 400 invalid_query.
// Statistik = by time: days=1 returns 24 hourly buckets for
// today (Asia/Jakarta), longer ranges one point per Jakarta
// calendar day, zero-filled; coins is the net income credited
// in that bucket (may be negative on a clawback). total_coins
// is the net sum over the range, prev_coins the previous
// period of the same length for the delta.
func (s *server) authorEarningsSeries(w http.ResponseWriter, r *http.Request) {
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
		  SELECT CASE WHEN $4 = 1
		           THEN to_char(b.today, 'YYYY-MM-DD') || 'T' ||
		                lpad(h::text, 2, '0') || ':00'
		           ELSE (b.today - ($4 - 1) + h)::text
		         END AS bucket,
		         h AS ord
		    FROM bounds b,
		         generate_series(0,
		           CASE WHEN $4 = 1 THEN 23 ELSE $4 - 1 END) AS h
		),
		scoped AS (
		  SELECT l.amount,
		         CASE WHEN $4 = 1
		           THEN to_char(l.created_at AT TIME ZONE 'Asia/Jakarta',
		                        'YYYY-MM-DD"T"HH24":00"')
		           ELSE (l.created_at AT TIME ZONE 'Asia/Jakarta')::date::text
		         END AS bucket
		    FROM coin_ledger l
		    CROSS JOIN bounds b
		   WHERE `+novelIncomeLedgerSQL+`
		     AND l.created_at >=
		           ((b.today - ($4 - 1))::timestamp
		              AT TIME ZONE 'Asia/Jakarta')
		     AND l.created_at <
		           ((b.today + 1)::timestamp
		              AT TIME ZONE 'Asia/Jakarta')
		),
		prev AS (
		  SELECT COALESCE(SUM(l.amount), 0) AS prev_coins
		    FROM coin_ledger l
		    CROSS JOIN bounds b
		   WHERE `+novelIncomeLedgerSQL+`
		     AND l.created_at >=
		           ((b.today - (2 * $4 - 1))::timestamp
		              AT TIME ZONE 'Asia/Jakarta')
		     AND l.created_at <
		           ((b.today - ($4 - 1))::timestamp
		              AT TIME ZONE 'Asia/Jakarta')
		),
		daily AS (
		  SELECT bucket, SUM(amount) AS coins
		    FROM scoped
		   GROUP BY bucket
		),
		totals AS (
		  SELECT COALESCE(SUM(amount), 0) AS total_coins FROM scoped
		)
		SELECT bk.bucket,
		       COALESCE(daily.coins, 0),
		       totals.total_coins,
		       prev.prev_coins
		  FROM buckets bk
		  LEFT JOIN daily ON daily.bucket = bk.bucket
		  CROSS JOIN totals
		  CROSS JOIN prev
		 ORDER BY bk.ord ASC`, u.ID, novelID, slug, days)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	points := []earningsSeriesPoint{}
	var totalCoins, prevCoins int64
	for rows.Next() {
		var p earningsSeriesPoint
		if err := rows.Scan(&p.Date, &p.Coins, &totalCoins, &prevCoins); err != nil {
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
		"slug":        slug,
		"days":        days,
		"granularity": granularity,
		"points":      points,
		"total_coins": totalCoins,
		"prev_coins":  prevCoins,
	})
}

type novelAnalysis struct {
	Slug          string  `json:"slug"`
	Title         string  `json:"title"`
	CoverURL      *string `json:"cover_url"`
	Chapters      int64   `json:"chapters"`
	PaidChapters  int64   `json:"paid_chapters"`
	TotalUnlocks  int64   `json:"total_unlocks"`
	TotalReaders  int64   `json:"total_readers"`
	TotalEarnings int64   `json:"total_earnings"`
	Likes         int64   `json:"likes"`
	Comments      int64   `json:"comments"`
	// Rating = likes/readers*5 capped at 5, the existing
	// like_rating formula (likes.go); 0 when no readers yet.
	Rating float64 `json:"rating"`
}

// authorNovelsAnalysis: GET /author/novels/analysis
//
// One row per novel the caller owns (newest-updated first),
// feeding Analisis Pendapatan (paid chapters + total unlocks)
// and Analisis Pembaca (chapters + total readers) plus the
// income carousel totals. Single query with lateral aggregates,
// no N+1. Only the caller's own novels are ever returned.
func (s *server) authorNovelsAnalysis(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	rows, err := s.pool.Query(r.Context(), `
		SELECT n.slug, n.title, n.cover_url, n.reads_count,
		       COALESCE(ch.chapters, 0),
		       COALESCE(ch.paid_chapters, 0),
		       COALESCE(un.total_unlocks, 0),
		       COALESCE(inc.total_earnings, 0),
		       (n.base_likes + COALESCE(lk2.likes, 0))::bigint,
		       COALESCE(cm2.comments, 0)
		  FROM novels n
		  LEFT JOIN LATERAL (
		    SELECT COUNT(*) FILTER (
		             WHERE c.is_published
		               AND (c.scheduled_at IS NULL
		                    OR c.scheduled_at <= now())) AS chapters,
		           COUNT(*) FILTER (
		             WHERE c.is_published AND c.is_locked
		               AND (c.scheduled_at IS NULL
		                    OR c.scheduled_at <= now())) AS paid_chapters
		      FROM chapters c
		     WHERE c.novel_id = n.id
		  ) ch ON true
		  LEFT JOIN LATERAL (
		    SELECT COUNT(*) AS total_unlocks
		      FROM chapter_unlocks cu
		      JOIN chapters c ON c.id = cu.chapter_id
		     WHERE c.novel_id = n.id
		  ) un ON true
		  LEFT JOIN LATERAL (
		    SELECT COALESCE(SUM(l.amount), 0) AS total_earnings
		      FROM coin_ledger l
		     WHERE l.user_id = $1
		       AND (
		         (l.kind = 'revenue_share' AND l.ref_type = 'chapter'
		          AND EXISTS (SELECT 1 FROM chapters c
		                       WHERE c.id::text = l.ref_id
		                         AND c.novel_id = n.id))
		         OR
		         (l.kind = 'gift_receive'
		          AND l.metadata->>'novel_slug' = n.slug)
		       )
		  ) inc ON true
		  LEFT JOIN LATERAL (
		    SELECT COUNT(*) AS likes
		      FROM novel_likes nl
		     WHERE nl.novel_id = n.id
		  ) lk2 ON true
		  LEFT JOIN LATERAL (
		    SELECT COUNT(*) AS comments
		      FROM comments cm
		      JOIN chapters c ON c.id = cm.chapter_id
		     WHERE c.novel_id = n.id AND cm.hidden_at IS NULL
		  ) cm2 ON true
		 WHERE n.author_id = $1
		 ORDER BY n.updated_at DESC`, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	novels := []novelAnalysis{}
	for rows.Next() {
		var a novelAnalysis
		if err := rows.Scan(&a.Slug, &a.Title, &a.CoverURL,
			&a.TotalReaders, &a.Chapters, &a.PaidChapters,
			&a.TotalUnlocks, &a.TotalEarnings,
			&a.Likes, &a.Comments); err != nil {
			s.serverError(w, err)
			return
		}
		if a.TotalReaders > 0 {
			a.Rating = float64(a.Likes) / float64(a.TotalReaders) * 5
			if a.Rating > 5 {
				a.Rating = 5
			}
		}
		novels = append(novels, a)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"novels": novels})
}
