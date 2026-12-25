package app

// Campaign/event reusable admin (Rizieq 2026-12-20, 000079).
// Satu sistem campaign untuk semua jenis: undang teman,
// login/check-in harian, baca bab, absen beruntun, like,
// komentar, posting fansart/cosplay, dan kontes fansart
// bermetrik. Admin mengadakan/menghentikan/menghapus/
// mengadakan lagi dari dashboard tanpa ngoding: audiens,
// template, target, hadiah, periode, pengulangan klaim,
// tampil/sembunyi semua kolom coin_events.
//
// Campaign bawaan (check-in harian, referral, bonus streak)
// tetap jalur ledger lamanya supaya saldo/riwayat user tidak
// berubah; yang ditambah hanya toggle admin
// (platform_settings.*_enabled) di samping hadiah dynamic
// yang sudah ada sejak 000047.

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

// eventClaimWindow is the progress window + claim period key
// for an event at `now` in the user's timezone. Recurring
// campaigns (daily/weekly/monthly) measure progress inside
// the current period and allow one claim per period; a plain
// campaign measures the whole event window, period "".
func eventClaimWindow(ev coinEvent, timezone string, now time.Time) (start, end time.Time, period string) {
	if ev.Recurrence == "" || ev.Recurrence == "none" {
		return ev.StartsAt, ev.EndsAt, ""
	}
	loc := loadTimezone(timezone)
	anchor := now
	if anchor.Before(ev.StartsAt) {
		anchor = ev.StartsAt
	}
	if anchor.After(ev.EndsAt) {
		anchor = ev.EndsAt
	}
	local := anchor.In(loc)
	var pStart, pEnd time.Time
	switch ev.Recurrence {
	case "daily":
		pStart = time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, loc)
		pEnd = pStart.AddDate(0, 0, 1).Add(-time.Nanosecond)
		period = local.Format("2006-01-02")
	case "weekly":
		// ISO week, Monday start.
		offset := (int(local.Weekday()) + 6) % 7
		pStart = time.Date(local.Year(), local.Month(), local.Day()-offset, 0, 0, 0, 0, loc)
		pEnd = pStart.AddDate(0, 0, 7).Add(-time.Nanosecond)
		year, week := local.ISOWeek()
		period = fmt.Sprintf("%04d-W%02d", year, week)
	case "monthly":
		pStart = time.Date(local.Year(), local.Month(), 1, 0, 0, 0, 0, loc)
		pEnd = pStart.AddDate(0, 1, 0).Add(-time.Nanosecond)
		period = local.Format("2006-01")
	default:
		return ev.StartsAt, ev.EndsAt, ""
	}
	start, end = pStart, pEnd
	if start.Before(ev.StartsAt) {
		start = ev.StartsAt
	}
	if end.After(ev.EndsAt) {
		end = ev.EndsAt
	}
	return start, end, period
}

// contestMetricExpr is the honest metric of one eligible
// fansart/cosplay post (alias p, event alias e): likes and
// comments received inside the event window from other users,
// share presses, or gift transactions on the post. Never a
// client counter.
func contestMetricExpr(metric string) string {
	switch metric {
	case "likes":
		return `(SELECT COUNT(*) FROM post_likes pl
		          WHERE pl.post_id = p.id AND pl.user_id <> p.author_id
		            AND pl.created_at >= e.starts_at
		            AND pl.created_at <= e.ends_at)`
	case "comments":
		return `(SELECT COUNT(*) FROM post_comments pc
		          WHERE pc.post_id = p.id AND pc.status = 'open'
		            AND pc.author_id <> p.author_id
		            AND pc.created_at >= e.starts_at
		            AND pc.created_at <= e.ends_at)`
	case "shares":
		return `p.share_count`
	case "gifts":
		return `(SELECT COUNT(*) FROM coin_ledger cl
		          WHERE cl.kind = 'gift_send' AND cl.ref_type = 'post'
		            AND cl.ref_id = p.id::text
		            AND cl.created_at >= e.starts_at
		            AND cl.created_at <= e.ends_at)`
	}
	return `0`
}

// contestEntry is one ranked fansart/cosplay entry. ImageURL
// is nil when the post is 18+ and the viewer may not see it
// (adult gate off) — the ranking still shows, the image does
// not leak.
type contestEntry struct {
	Rank        int     `json:"rank"`
	PostID      string  `json:"post_id"`
	Kind        string  `json:"kind"`
	AuthorID    string  `json:"author_id"`
	AuthorName  string  `json:"author_name"`
	Username    string  `json:"username"`
	AvatarURL   *string `json:"avatar_url"`
	ImageURL    *string `json:"image_url"`
	ImageLocked bool    `json:"image_locked"`
	NovelID     string  `json:"novel_id"`
	NovelTitle  string  `json:"novel_title"`
	MetricValue int64   `json:"metric_value"`
	WinnerPaid  bool    `json:"winner_paid"`
	RewardCoins int     `json:"reward_coins,omitempty"`
}

// contestRanking returns the best eligible post per author,
// ranked by the event metric (ties: earlier post first).
// Eligible: fansart/cosplay, open, posted inside the period,
// attached novel matches the contest novel when the admin
// bound one, novel public/not taken down, author not staff,
// not deleted, not currently suspended.
func contestRanking(ctx context.Context, q querier, ev coinEvent,
	viewer user, limit int) ([]contestEntry, error) {
	if limit < 1 || limit > 100 {
		limit = 100
	}
	rows, err := q.Query(ctx, `
		SELECT post_id, kind, author_id, author_name, username,
		       avatar_url, image_url, is_adult, novel_id, novel_title,
		       metric_value,
		       EXISTS (SELECT 1 FROM coin_event_winners w
		                WHERE w.event_id = $1::uuid AND w.post_id = best.post_id::uuid),
		       COALESCE((SELECT w.reward_coins FROM coin_event_winners w
		                  WHERE w.event_id = $1::uuid AND w.post_id = best.post_id::uuid), 0)
		  FROM (
		    SELECT DISTINCT ON (p.author_id)
		           p.id::text AS post_id, p.kind,
		           p.author_id::text AS author_id,
		           au.display_name AS author_name,
		           COALESCE(au.username::text, '') AS username,
		           au.avatar_url, p.image_url, p.is_adult,
		           n.id::text AS novel_id, n.title AS novel_title,
		           `+contestMetricExpr(ev.ContestMetric)+` AS metric_value,
		           p.created_at
		      FROM coin_events e
		      JOIN posts p ON p.kind IN ('fansart', 'cosplay')
		           AND p.status = 'open'
		           AND p.created_at >= e.starts_at
		           AND p.created_at <= e.ends_at
		           AND (e.contest_novel_id IS NULL
		                OR p.novel_id = e.contest_novel_id)
		      JOIN novels n ON n.id = p.novel_id
		           AND n.is_public AND n.takedown_at IS NULL
		      JOIN users au ON au.id = p.author_id
		           AND au.role NOT IN ('admin', 'super_admin')
		           AND au.deleted_at IS NULL
		           AND (au.suspended_at IS NULL
		                OR (au.suspended_until IS NOT NULL
		                    AND au.suspended_until <= now()))
		     WHERE e.id = $1::uuid
		     ORDER BY p.author_id, metric_value DESC, p.created_at ASC, p.id ASC
		  ) best
		 ORDER BY metric_value DESC, created_at ASC, post_id ASC
		 LIMIT $2`, ev.ID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	entries := []contestEntry{}
	for rows.Next() {
		var en contestEntry
		var isAdult bool
		if err := rows.Scan(&en.PostID, &en.Kind, &en.AuthorID,
			&en.AuthorName, &en.Username, &en.AvatarURL, &en.ImageURL,
			&isAdult, &en.NovelID, &en.NovelTitle, &en.MetricValue,
			&en.WinnerPaid, &en.RewardCoins); err != nil {
			return nil, err
		}
		if isAdult && !viewer.ShowAdultContent &&
			viewer.ID != en.AuthorID && !isAdmin(viewer) {
			en.ImageURL = nil
			en.ImageLocked = true
		}
		en.Rank = len(entries) + 1
		entries = append(entries, en)
	}
	return entries, rows.Err()
}

// getCoinEventContest: GET /coins/events/{id}/contest (reader)
// and GET /admin/coin-events/{id}/contest (staff preview,
// inactive events included). Podium/baris peringkat kontes.
func (s *server) getCoinEventContest(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "event_not_found")
		return
	}
	ctx := r.Context()
	ev, err := scanCoinEvent(s.pool.QueryRow(ctx,
		`SELECT `+coinEventCols+` FROM coin_events e WHERE e.id = $1`, id))
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && !ev.IsActive && !isAdmin(u)) {
		writeError(w, http.StatusNotFound, "event_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if ev.EventType != "fansart_contest" {
		writeError(w, http.StatusBadRequest, "not_a_contest")
		return
	}
	entries, err := contestRanking(ctx, s.pool, ev, u, 100)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"event": ev, "entries": entries, "metric": ev.ContestMetric,
	})
}

// payContestWinners: POST /admin/coin-events/{id}/pay-winners
// (super_admin). One click after the contest ends: top
// winner_count entries at/above the target metric are paid
// reward_coins each through the ledger (event_reward,
// idempotency contest:<event>:<user>) and recorded in
// coin_event_winners in the same transaction. Clicking again
// returns the recorded winners and pays nothing twice.
func (s *server) payContestWinners(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !isSuperAdmin(u) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if s.rejectIfSuspended(w, r, u) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "event_not_found")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	ev, err := scanCoinEvent(tx.QueryRow(ctx,
		`SELECT `+coinEventCols+` FROM coin_events e WHERE e.id = $1 FOR UPDATE OF e`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "event_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if ev.EventType != "fansart_contest" {
		writeError(w, http.StatusBadRequest, "not_a_contest")
		return
	}
	if time.Now().Before(ev.EndsAt) {
		writeError(w, http.StatusConflict, "contest_not_ended")
		return
	}
	entries, err := contestRanking(ctx, tx, ev, u, ev.WinnerCount)
	if err != nil {
		s.serverError(w, err)
		return
	}
	alreadyPaid := false
	paid := []contestEntry{}
	for _, en := range entries {
		if en.MetricValue < int64(ev.Target) {
			continue
		}
		if en.WinnerPaid {
			alreadyPaid = true
			paid = append(paid, en)
			continue
		}
		tag, err := tx.Exec(ctx,
			`INSERT INTO coin_event_winners
			   (event_id, post_id, user_id, rank, metric_value, reward_coins)
			 VALUES ($1, $2, $3, $4, $5, $6)
			 ON CONFLICT DO NOTHING`,
			ev.ID, en.PostID, en.AuthorID, en.Rank, en.MetricValue,
			ev.RewardCoins)
		if err != nil {
			s.serverError(w, err)
			return
		}
		if tag.RowsAffected() == 0 {
			alreadyPaid = true
			continue
		}
		if _, _, err := grantCoinsTx(ctx, tx, en.AuthorID,
			int64(ev.RewardCoins), "event_reward",
			"contest:"+ev.ID+":"+en.AuthorID, "coin_event", ev.ID,
			map[string]any{"event_type": ev.EventType,
				"contest_metric": ev.ContestMetric, "rank": en.Rank,
				"metric_value": en.MetricValue, "post_id": en.PostID}); err != nil {
			s.serverError(w, err)
			return
		}
		en.WinnerPaid = true
		en.RewardCoins = ev.RewardCoins
		paid = append(paid, en)
	}
	if err := auditAdminTx(ctx, tx, u.ID, "coin_event.pay_winners",
		"coin_event", ev.ID, map[string]any{
			"winners": len(paid), "already_paid": alreadyPaid,
			"reward_coins": ev.RewardCoins, "metric": ev.ContestMetric}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	for _, en := range paid {
		s.notify(ctx, en.AuthorID, u.ID, "event_winner", "event",
			"/acara", map[string]any{"event_id": ev.ID,
				"rank": en.Rank, "reward_coins": en.RewardCoins})
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"event": ev, "winners": paid, "already_paid": alreadyPaid,
	})
}
