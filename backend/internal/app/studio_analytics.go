package app

// Studio analytics for authors: honest aggregates from data the
// platform already records (novel_reads unique readers,
// chapter_unlocks, coin_ledger revenue_share rows, reading_progress
// funnel, likes, library saves, comments, recorded chapter
// views/paywall hits from 000037). Seed counters (novels.reads_count, base_likes) are
// never presented as author analytics. Aggregates only — reader
// identities never leave the server. Author-owner only, same
// convention as studio_tools.go.

import (
	"net/http"
	"strconv"
	"time"
)

type analyticsDay struct {
	Date       string `json:"date"`
	NewReaders int64  `json:"new_readers"`
	Unlocks    int64  `json:"unlocks"`
	Earnings   int64  `json:"earnings_coins"`
	Comments   int64  `json:"comments"`
	Likes      int64  `json:"likes"`
	Saves      int64  `json:"saves"`
	Views      int64  `json:"views"`
	PaywallHit int64  `json:"paywall_hits"`
}

type analyticsNovel struct {
	Slug        string `json:"slug"`
	Title       string `json:"title"`
	Readers     int64  `json:"readers"`
	Unlocks     int64  `json:"unlocks"`
	Earnings    int64  `json:"earnings_coins"`
	Comments    int64  `json:"comments"`
	Likes       int64  `json:"likes"`
	Saves       int64  `json:"saves"`
	Chapters    int64  `json:"published_chapters"`
	LastChapter int64  `json:"last_chapter_number"`
}

type analyticsChapter struct {
	Number    int64  `json:"number"`
	Title     string `json:"title"`
	IsLocked  bool   `json:"is_locked"`
	CostCoins int64  `json:"unlock_cost_coins"`
	Readers   int64  `json:"readers_reached"`
	Finished  int64  `json:"readers_finished"`
	Unlocks   int64  `json:"unlocks"`
	Earnings  int64  `json:"earnings_coins"`
	Comments  int64  `json:"comments"`
}

// authorAnalytics: GET /author/analytics?days=7|30|90&slug=optional
// Without slug: totals + daily series + per-novel rows for every
// novel the author owns. With slug: the same, plus the per-chapter
// funnel for that novel (owner-checked, 403/404 like other studio
// endpoints).
func (s *server) authorAnalytics(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	days := 30
	if raw := r.URL.Query().Get("days"); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil {
			days = parsed
		}
	}
	if days != 7 && days != 30 && days != 90 {
		days = 30
	}
	since := time.Now().UTC().AddDate(0, 0, -days+1).Truncate(24 * time.Hour)

	slug := r.URL.Query().Get("slug")
	var focusNovelID string
	if slug != "" {
		id, _, _, ok := s.authorNovelOnly(w, r, u, slug)
		if !ok {
			return
		}
		focusNovelID = id
	}

	ctx := r.Context()

	// Totals for the selected window, plus all-time readers/unlocks/
	// earnings so the author can see both momentum and lifetime.
	var winReaders, winUnlocks, winEarnings, winComments, winLikes, winSaves int64
	var winViews, winPaywallHits int64
	var allReaders, allUnlocks, allEarnings, heldCoins int64
	err := s.pool.QueryRow(ctx, `
		SELECT
		  (SELECT COUNT(*) FROM novel_reads nr JOIN novels n ON n.id = nr.novel_id
		    WHERE n.author_id = $1 AND nr.created_at >= $2),
		  (SELECT COUNT(*) FROM chapter_unlocks cu
		     JOIN chapters c ON c.id = cu.chapter_id
		     JOIN novels n ON n.id = c.novel_id
		    WHERE n.author_id = $1 AND cu.created_at >= $2),
		  (SELECT COALESCE(SUM(l.amount), 0) FROM coin_ledger l
		     JOIN chapters c ON c.id::text = l.ref_id
		     JOIN novels n ON n.id = c.novel_id
		    WHERE n.author_id = $1 AND l.user_id = $1
		      AND l.kind = 'revenue_share' AND l.ref_type = 'chapter'
		      AND l.metadata->>'role' = 'writer' AND l.created_at >= $2),
		  (SELECT COUNT(*) FROM comments cm
		     JOIN chapters c ON c.id = cm.chapter_id
		     JOIN novels n ON n.id = c.novel_id
		    WHERE n.author_id = $1 AND cm.user_id <> $1 AND cm.created_at >= $2),
		  (SELECT COUNT(*) FROM novel_likes nl JOIN novels n ON n.id = nl.novel_id
		    WHERE n.author_id = $1 AND nl.created_at >= $2),
		  (SELECT COUNT(*) FROM library_entries le JOIN novels n ON n.id = le.novel_id
		    WHERE n.author_id = $1 AND le.created_at >= $2),
		  (SELECT COUNT(*) FROM novel_reads nr JOIN novels n ON n.id = nr.novel_id
		    WHERE n.author_id = $1),
		  (SELECT COUNT(*) FROM chapter_unlocks cu
		     JOIN chapters c ON c.id = cu.chapter_id
		     JOIN novels n ON n.id = c.novel_id
		    WHERE n.author_id = $1),
		  (SELECT COALESCE(SUM(l.amount), 0) FROM coin_ledger l
		     JOIN chapters c ON c.id::text = l.ref_id
		     JOIN novels n ON n.id = c.novel_id
		    WHERE n.author_id = $1 AND l.user_id = $1
		      AND l.kind = 'revenue_share' AND l.ref_type = 'chapter'
		      AND l.metadata->>'role' = 'writer'),
		  (SELECT COALESCE(SUM(l.amount), 0) FROM coin_ledger l
		    WHERE l.kind = 'dispute_hold' AND l.metadata->>'held_for' = $1::text),
		  (SELECT COALESCE(SUM(v.served), 0) FROM chapter_view_daily v
		     JOIN novels n ON n.id = v.novel_id
		    WHERE n.author_id = $1 AND v.day >= $2::date),
		  (SELECT COALESCE(SUM(v.paywall_hits), 0) FROM chapter_view_daily v
		     JOIN novels n ON n.id = v.novel_id
		    WHERE n.author_id = $1 AND v.day >= $2::date)`,
		u.ID, since).Scan(
		&winReaders, &winUnlocks, &winEarnings, &winComments, &winLikes, &winSaves,
		&allReaders, &allUnlocks, &allEarnings, &heldCoins,
		&winViews, &winPaywallHits)
	if err != nil {
		s.serverError(w, err)
		return
	}

	// Daily series, zero-filled by generate_series so quiet days are
	// honest zeros, not missing points.
	daily := []analyticsDay{}
	rows, err := s.pool.Query(ctx, `
		WITH days AS (
		  SELECT generate_series($2::date, CURRENT_DATE, interval '1 day')::date AS day
		)
		SELECT d.day,
		  (SELECT COUNT(*) FROM novel_reads nr JOIN novels n ON n.id = nr.novel_id
		    WHERE n.author_id = $1 AND nr.created_at::date = d.day),
		  (SELECT COUNT(*) FROM chapter_unlocks cu
		     JOIN chapters c ON c.id = cu.chapter_id
		     JOIN novels n ON n.id = c.novel_id
		    WHERE n.author_id = $1 AND cu.created_at::date = d.day),
		  (SELECT COALESCE(SUM(l.amount), 0) FROM coin_ledger l
		     JOIN chapters c ON c.id::text = l.ref_id
		     JOIN novels n ON n.id = c.novel_id
		    WHERE n.author_id = $1 AND l.user_id = $1
		      AND l.kind = 'revenue_share' AND l.ref_type = 'chapter'
		      AND l.metadata->>'role' = 'writer'
		      AND l.created_at::date = d.day),
		  (SELECT COUNT(*) FROM comments cm
		     JOIN chapters c ON c.id = cm.chapter_id
		     JOIN novels n ON n.id = c.novel_id
		    WHERE n.author_id = $1 AND cm.user_id <> $1
		      AND cm.created_at::date = d.day),
		  (SELECT COUNT(*) FROM novel_likes nl JOIN novels n ON n.id = nl.novel_id
		    WHERE n.author_id = $1 AND nl.created_at::date = d.day),
		  (SELECT COUNT(*) FROM library_entries le JOIN novels n ON n.id = le.novel_id
		    WHERE n.author_id = $1 AND le.created_at::date = d.day),
		  (SELECT COALESCE(SUM(v.served), 0) FROM chapter_view_daily v
		     JOIN novels n ON n.id = v.novel_id
		    WHERE n.author_id = $1 AND v.day = d.day),
		  (SELECT COALESCE(SUM(v.paywall_hits), 0) FROM chapter_view_daily v
		     JOIN novels n ON n.id = v.novel_id
		    WHERE n.author_id = $1 AND v.day = d.day)
		FROM days d ORDER BY d.day ASC`, u.ID, since)
	if err != nil {
		s.serverError(w, err)
		return
	}
	for rows.Next() {
		var day time.Time
		var row analyticsDay
		if err := rows.Scan(&day, &row.NewReaders, &row.Unlocks, &row.Earnings,
			&row.Comments, &row.Likes, &row.Saves,
			&row.Views, &row.PaywallHit); err != nil {
			rows.Close()
			s.serverError(w, err)
			return
		}
		row.Date = day.Format("2006-01-02")
		daily = append(daily, row)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}

	// Per-novel rows for the window, busiest first.
	novels := []analyticsNovel{}
	nrows, err := s.pool.Query(ctx, `
		SELECT n.slug, n.title,
		  (SELECT COUNT(*) FROM novel_reads nr
		    WHERE nr.novel_id = n.id AND nr.created_at >= $2),
		  (SELECT COUNT(*) FROM chapter_unlocks cu
		     JOIN chapters c ON c.id = cu.chapter_id
		    WHERE c.novel_id = n.id AND cu.created_at >= $2),
		  (SELECT COALESCE(SUM(l.amount), 0) FROM coin_ledger l
		     JOIN chapters c ON c.id::text = l.ref_id
		    WHERE c.novel_id = n.id AND l.user_id = $1
		      AND l.kind = 'revenue_share' AND l.ref_type = 'chapter'
		      AND l.metadata->>'role' = 'writer' AND l.created_at >= $2),
		  (SELECT COUNT(*) FROM comments cm
		     JOIN chapters c ON c.id = cm.chapter_id
		    WHERE c.novel_id = n.id AND cm.user_id <> $1 AND cm.created_at >= $2),
		  (SELECT COUNT(*) FROM novel_likes nl
		    WHERE nl.novel_id = n.id AND nl.created_at >= $2),
		  (SELECT COUNT(*) FROM library_entries le
		    WHERE le.novel_id = n.id AND le.created_at >= $2),
		  (SELECT COUNT(*) FROM chapters c
		    WHERE c.novel_id = n.id AND c.is_published
		      AND (c.scheduled_at IS NULL OR c.scheduled_at <= now())),
		  (SELECT COALESCE(MAX(c.number), 0) FROM chapters c
		    WHERE c.novel_id = n.id AND c.is_published
		      AND (c.scheduled_at IS NULL OR c.scheduled_at <= now()))
		FROM novels n
		WHERE n.author_id = $1
		ORDER BY 4 DESC, 3 DESC, n.updated_at DESC`, u.ID, since)
	if err != nil {
		s.serverError(w, err)
		return
	}
	for nrows.Next() {
		var row analyticsNovel
		if err := nrows.Scan(&row.Slug, &row.Title, &row.Readers, &row.Unlocks,
			&row.Earnings, &row.Comments, &row.Likes, &row.Saves,
			&row.Chapters, &row.LastChapter); err != nil {
			nrows.Close()
			s.serverError(w, err)
			return
		}
		novels = append(novels, row)
	}
	nrows.Close()
	if err := nrows.Err(); err != nil {
		s.serverError(w, err)
		return
	}

	// Per-chapter funnel for the focused novel: readers reached
	// (reading_progress), finished (>=90%), unlocks, writer earnings,
	// comments. Drop-off between chapters is the author's signal.
	chapters := []analyticsChapter{}
	if focusNovelID != "" {
		crows, err := s.pool.Query(ctx, `
			SELECT c.number, c.title, c.is_locked, c.unlock_cost_coins,
			  (SELECT COUNT(DISTINCT rp.user_id) FROM reading_progress rp
			    WHERE rp.chapter_id = c.id),
			  (SELECT COUNT(DISTINCT rp.user_id) FROM reading_progress rp
			    WHERE rp.chapter_id = c.id AND rp.percent >= 90),
			  (SELECT COUNT(*) FROM chapter_unlocks cu WHERE cu.chapter_id = c.id),
			  (SELECT COALESCE(SUM(l.amount), 0) FROM coin_ledger l
			    WHERE l.ref_type = 'chapter' AND l.ref_id = c.id::text
			      AND l.user_id = $1 AND l.kind = 'revenue_share'
			      AND l.metadata->>'role' = 'writer'),
			  (SELECT COUNT(*) FROM comments cm WHERE cm.chapter_id = c.id)
			FROM chapters c
			WHERE c.novel_id = $2 AND c.is_published
			  AND (c.scheduled_at IS NULL OR c.scheduled_at <= now())
			ORDER BY c.number ASC`, u.ID, focusNovelID)
		if err != nil {
			s.serverError(w, err)
			return
		}
		for crows.Next() {
			var row analyticsChapter
			if err := crows.Scan(&row.Number, &row.Title, &row.IsLocked,
				&row.CostCoins, &row.Readers, &row.Finished, &row.Unlocks,
				&row.Earnings, &row.Comments); err != nil {
				crows.Close()
				s.serverError(w, err)
				return
			}
			chapters = append(chapters, row)
		}
		crows.Close()
		if err := crows.Err(); err != nil {
			s.serverError(w, err)
			return
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"days": days,
		"window": map[string]any{
			"new_readers": winReaders, "unlocks": winUnlocks,
			"earnings_coins": winEarnings, "comments": winComments,
			"likes": winLikes, "saves": winSaves,
			"views": winViews, "paywall_hits": winPaywallHits,
		},
		"all_time": map[string]any{
			"readers": allReaders, "unlocks": allUnlocks,
			"earnings_coins": allEarnings, "held_coins": heldCoins,
		},
		"daily":    daily,
		"novels":   novels,
		"chapters": chapters,
	})
}
