package app_test

// Per-novel reader series (GET /author/novels/{slug}/reader-series):
// owner-only daily distinct readers + sessions from real
// reading_sessions, Asia/Jakarta days, zero-filled. Shares the
// app_test server/schema.

import (
	"context"
	"testing"
	"time"
)

// seedReadingSession inserts a session at noon Asia/Jakarta
// `daysAgo` Jakarta calendar days before today, so the expected
// bucket never depends on the wall-clock time the test runs at.
func seedReadingSession(t *testing.T, userID, chapterID string,
	daysAgo, heartbeatCount int) {
	t.Helper()
	if _, err := testPool.Exec(context.Background(), `
		INSERT INTO reading_sessions
		  (user_id, chapter_id, started_at, last_heartbeat_at,
		   heartbeat_count, max_scroll_percent)
		VALUES ($1, $2,
		  ((((now() AT TIME ZONE 'Asia/Jakarta')::date
		      - $3::int)::date + time '12:00')
		     AT TIME ZONE 'Asia/Jakarta'),
		  ((((now() AT TIME ZONE 'Asia/Jakarta')::date
		      - $3::int)::date + time '12:00')
		     AT TIME ZONE 'Asia/Jakarta'),
		  $4, 50)`, userID, chapterID, daysAgo, heartbeatCount); err != nil {
		t.Fatalf("seed reading session: %v", err)
	}
}

func TestAuthorReaderSeries(t *testing.T) {
	setup(t)
	authorToken, _, _ := register(t, "author", "id")
	otherToken, _, _ := register(t, "author", "id")
	_, _, readerA := register(t, "reader", "id")
	_, _, readerB := register(t, "reader", "id")
	slug := makeStudioNovel(t, authorToken)
	ch1 := chapterIDOf(t, slug, 1)
	ch3 := chapterIDOf(t, slug, 3)
	// A session on someone else's novel must never leak in.
	otherSlug := makeStudioNovel(t, otherToken)
	otherCh1 := chapterIDOf(t, otherSlug, 1)

	aID, bID := readerA["id"].(string), readerB["id"].(string)
	// Today: A twice on ch1 + B once on ch3 -> 2 readers, 3 sessions.
	seedReadingSession(t, aID, ch1, 0, 3)
	seedReadingSession(t, aID, ch1, 0, 1)
	seedReadingSession(t, bID, ch3, 0, 2)
	// Two days ago: A once -> 1 reader, 1 session.
	seedReadingSession(t, aID, ch1, 2, 4)
	// Six days ago (first day of a 7-day range): B once.
	seedReadingSession(t, bID, ch1, 6, 1)
	// Seven days ago: outside 7 days, inside the 30-day default.
	seedReadingSession(t, aID, ch1, 7, 5)
	// Empty shell (heartbeat_count 0) and another novel's session
	// today: neither may count.
	seedReadingSession(t, aID, ch1, 0, 0)
	seedReadingSession(t, aID, otherCh1, 0, 3)

	res := do(t, "GET",
		"/api/v1/author/novels/"+slug+"/reader-series?days=7",
		authorToken, nil)
	if res.status != 200 {
		t.Fatalf("reader-series: %d %s", res.status, res.raw)
	}
	if res.body["slug"] != slug || res.body["days"] != float64(7) {
		t.Fatalf("reader-series head: %s", res.raw)
	}
	// total_readers is distinct over the range (A and B), not the
	// sum of daily readers (2+1+1); total_sessions is 3+1+1.
	if res.body["total_readers"] != float64(2) ||
		res.body["total_sessions"] != float64(5) {
		t.Fatalf("reader-series totals: %s", res.raw)
	}
	points := itemsOf(t, res, "points")
	if len(points) != 7 {
		t.Fatalf("points = %d, want 7: %s", len(points), res.raw)
	}
	// Ascending consecutive Jakarta dates ending today, empty
	// days zero-filled.
	loc, err := time.LoadLocation("Asia/Jakarta")
	if err != nil {
		t.Fatalf("load location: %v", err)
	}
	today := time.Now().In(loc).Format("2006-01-02")
	var prev time.Time
	for i, p := range points {
		day, err := time.ParseInLocation("2006-01-02",
			p["date"].(string), loc)
		if err != nil {
			t.Fatalf("point %d date: %v", i, err)
		}
		if i > 0 && !day.Equal(prev.AddDate(0, 0, 1)) {
			t.Fatalf("points not consecutive at %d: %s", i, res.raw)
		}
		prev = day
	}
	if points[6]["date"] != today {
		t.Fatalf("last point = %v, want Jakarta today %s",
			points[6]["date"], today)
	}
	want := [][2]float64{
		{1, 1}, // 6 days ago: B
		{0, 0}, // 5 days ago: empty, zero-filled
		{0, 0}, // 4 days ago
		{0, 0}, // 3 days ago
		{1, 1}, // 2 days ago: A
		{0, 0}, // yesterday
		{2, 3}, // today: A x2 + B
	}
	for i, w := range want {
		if points[i]["readers"] != w[0] ||
			points[i]["sessions"] != w[1] {
			t.Fatalf("point %d (%v) = readers %v sessions %v, want %v/%v",
				i, points[i]["date"], points[i]["readers"],
				points[i]["sessions"], w[0], w[1])
		}
	}

	// Default range is 30 days and now includes the session from
	// seven days ago.
	res = do(t, "GET", "/api/v1/author/novels/"+slug+"/reader-series",
		authorToken, nil)
	if res.status != 200 || res.body["days"] != float64(30) ||
		res.body["total_readers"] != float64(2) ||
		res.body["total_sessions"] != float64(6) ||
		len(itemsOf(t, res, "points")) != 30 {
		t.Fatalf("reader-series default: %d %s", res.status, res.raw)
	}
	// The other accepted ranges return exactly that many points.
	for _, days := range []string{"14", "90"} {
		res = do(t, "GET", "/api/v1/author/novels/"+slug+
			"/reader-series?days="+days, authorToken, nil)
		if res.status != 200 ||
			len(itemsOf(t, res, "points")) != int(res.body["days"].(float64)) {
			t.Fatalf("reader-series days=%s: %d %s", days, res.status, res.raw)
		}
	}

	// Only the owner: another author gets 403, an unknown slug
	// 404, and no token 401.
	if res := do(t, "GET", "/api/v1/author/novels/"+slug+
		"/reader-series?days=7", otherToken, nil); res.status != 403 {
		t.Fatalf("non-owner reader-series: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET",
		"/api/v1/author/novels/tidak-ada-novel-ini/reader-series",
		authorToken, nil); res.status != 404 {
		t.Fatalf("unknown slug reader-series: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/author/novels/"+slug+
		"/reader-series", "", nil); res.status != 401 {
		t.Fatalf("anonymous reader-series: %d %s", res.status, res.raw)
	}

	// Statistik ranges 1|3|7|30 (Maulana): days=1 is 24 hourly
	// buckets for today; today's sessions were seeded at noon
	// Jakarta, so bucket 12 holds 2 readers / 3 sessions and
	// prev_* is yesterday (empty). days=3 covers 2 days ago..today.
	res = do(t, "GET", "/api/v1/author/novels/"+slug+
		"/reader-series?days=1", authorToken, nil)
	points = itemsOf(t, res, "points")
	if res.status != 200 || res.body["granularity"] != "hour" ||
		len(points) != 24 || res.body["total_readers"] != float64(2) ||
		res.body["total_sessions"] != float64(3) ||
		res.body["prev_readers"] != float64(0) ||
		res.body["prev_sessions"] != float64(0) {
		t.Fatalf("reader-series days=1: %d %s", res.status, res.raw)
	}
	if points[12]["readers"] != float64(2) ||
		points[12]["sessions"] != float64(3) ||
		points[0]["readers"] != float64(0) {
		t.Fatalf("reader-series hourly buckets: %s", res.raw)
	}
	res = do(t, "GET", "/api/v1/author/novels/"+slug+
		"/reader-series?days=3", authorToken, nil)
	if res.status != 200 || res.body["granularity"] != "day" ||
		len(itemsOf(t, res, "points")) != 3 ||
		res.body["total_sessions"] != float64(4) ||
		res.body["prev_sessions"] != float64(0) {
		t.Fatalf("reader-series days=3: %d %s", res.status, res.raw)
	}

	// days outside 1|3|7|14|30|90 is a 400.
	for _, days := range []string{"0", "8", "31", "-7", "abc", "7.5"} {
		res := do(t, "GET", "/api/v1/author/novels/"+slug+
			"/reader-series?days="+days, authorToken, nil)
		if res.status != 400 || res.body["error"] != "invalid_query" {
			t.Fatalf("days=%s: %d %s, want 400 invalid_query",
				days, res.status, res.raw)
		}
	}
}
