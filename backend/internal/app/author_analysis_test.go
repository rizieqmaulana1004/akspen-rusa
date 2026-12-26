package app_test

// Per-novel income series + analysis summary (Maulana,
// 2026-12-17): Statistik = time series, Analisis = per-work
// totals. Income is the author's ledger rows honestly tied to
// the novel (revenue_share on its chapters + gift_receive with
// its slug in metadata), net of clawback debits.

import (
	"context"
	"fmt"
	"testing"
	"time"
)

// seedIncomeLedger inserts a ledger row at noon Asia/Jakarta
// `daysAgo` Jakarta calendar days before today.
func seedIncomeLedger(t *testing.T, userID string, amount int64,
	kind, refType, refID, metadata string, daysAgo int) {
	t.Helper()
	var rt, ri any
	if refType != "" {
		rt = refType
	}
	if refID != "" {
		ri = refID
	}
	if metadata == "" {
		metadata = "{}"
	}
	if _, err := testPool.Exec(context.Background(), `
		INSERT INTO coin_ledger
		  (user_id, amount, kind, ref_type, ref_id,
		   idempotency_key, balance_after, metadata, created_at)
		VALUES ($1,$2,$3,$4,$5,$6,0,$7::jsonb,
		  ((((now() AT TIME ZONE 'Asia/Jakarta')::date
		      - $8::int)::date + time '12:00')
		     AT TIME ZONE 'Asia/Jakarta'))`,
		userID, amount, kind, rt, ri,
		fmt.Sprintf("analysis-test:%d:%d", time.Now().UnixNano(),
			studioSeq.Add(1)),
		metadata, daysAgo); err != nil {
		t.Fatalf("seed income ledger %s %+d: %v", kind, amount, err)
	}
}

func TestAuthorEarningsSeriesAndAnalysis(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, author := register(t, "author", "id")
	otherToken, _, _ := register(t, "author", "id")
	_, _, readerA := register(t, "reader", "id")
	_, _, readerB := register(t, "reader", "id")
	authorID := author["id"].(string)
	// ch1 published/free, ch2 draft, ch3 published/locked.
	slug := makeStudioNovel(t, authorToken)
	ch3 := chapterIDOf(t, slug, 3)
	otherSlug := makeStudioNovel(t, otherToken)
	otherCh3 := chapterIDOf(t, otherSlug, 3)

	// Today: unlock share 70 + novel gift 30 = 100.
	seedIncomeLedger(t, authorID, 70, "revenue_share", "chapter", ch3, "", 0)
	seedIncomeLedger(t, authorID, 30, "gift_receive", "gift",
		readerA["id"].(string),
		fmt.Sprintf(`{"novel_slug":%q}`, slug), 0)
	// Two days ago: share 50, clawback debit -20 -> net 30.
	seedIncomeLedger(t, authorID, 50, "revenue_share", "chapter", ch3, "", 2)
	seedIncomeLedger(t, authorID, -20, "revenue_share", "chapter", ch3, "", 2)
	// Must NOT count: profile gift without slug, share on
	// someone else's chapter, escrow release, and a share
	// outside the 7-day range (inside the 30-day default).
	seedIncomeLedger(t, authorID, 999, "gift_receive", "gift",
		readerA["id"].(string), "", 0)
	seedIncomeLedger(t, authorID, 888, "revenue_share", "chapter",
		otherCh3, "", 0)
	seedIncomeLedger(t, authorID, 777, "escrow_release", "contract",
		"", "", 0)
	seedIncomeLedger(t, authorID, 40, "revenue_share", "chapter", ch3, "", 10)

	res := do(t, "GET",
		"/api/v1/author/novels/"+slug+"/earnings-series?days=7",
		authorToken, nil)
	if res.status != 200 {
		t.Fatalf("earnings-series: %d %s", res.status, res.raw)
	}
	// Prev 7 days holds only the share from ten days ago.
	if res.body["prev_coins"] != float64(40) {
		t.Fatalf("earnings-series prev = %v, want 40: %s",
			res.body["prev_coins"], res.raw)
	}
	if res.body["total_coins"] != float64(130) {
		t.Fatalf("earnings-series total = %v, want 130: %s",
			res.body["total_coins"], res.raw)
	}
	points := itemsOf(t, res, "points")
	if len(points) != 7 {
		t.Fatalf("points = %d, want 7: %s", len(points), res.raw)
	}
	want := []float64{0, 0, 0, 0, 30, 0, 100}
	for i, w := range want {
		if points[i]["coins"] != w {
			t.Fatalf("point %d (%v) = %v coins, want %v",
				i, points[i]["date"], points[i]["coins"], w)
		}
	}
	// Default 30 days includes the share from ten days ago.
	res = do(t, "GET", "/api/v1/author/novels/"+slug+"/earnings-series",
		authorToken, nil)
	if res.status != 200 || res.body["days"] != float64(30) ||
		res.body["total_coins"] != float64(170) ||
		len(itemsOf(t, res, "points")) != 30 {
		t.Fatalf("earnings-series default: %d %s", res.status, res.raw)
	}
	// Statistik ranges: days=1 is 24 hourly buckets (today's
	// income seeded at noon Jakarta -> bucket 12 = 100, prev =
	// yesterday = 0); days=3 covers the net-30 day.
	res = do(t, "GET", "/api/v1/author/novels/"+slug+
		"/earnings-series?days=1", authorToken, nil)
	points = itemsOf(t, res, "points")
	if res.status != 200 || res.body["granularity"] != "hour" ||
		len(points) != 24 || res.body["total_coins"] != float64(100) ||
		res.body["prev_coins"] != float64(0) ||
		points[12]["coins"] != float64(100) ||
		points[0]["coins"] != float64(0) {
		t.Fatalf("earnings-series days=1: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/author/novels/"+slug+
		"/earnings-series?days=3", authorToken, nil)
	if res.status != 200 || len(itemsOf(t, res, "points")) != 3 ||
		res.body["total_coins"] != float64(130) {
		t.Fatalf("earnings-series days=3: %d %s", res.status, res.raw)
	}

	// Authz + validation mirror reader-series.
	if res := do(t, "GET", "/api/v1/author/novels/"+slug+
		"/earnings-series?days=7", otherToken, nil); res.status != 403 {
		t.Fatalf("non-owner earnings-series: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET",
		"/api/v1/author/novels/tidak-ada-novel-ini/earnings-series",
		authorToken, nil); res.status != 404 {
		t.Fatalf("unknown slug earnings-series: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/author/novels/"+slug+
		"/earnings-series", "", nil); res.status != 401 {
		t.Fatalf("anonymous earnings-series: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/author/novels/"+slug+
		"/earnings-series?days=8", authorToken, nil); res.status != 400 {
		t.Fatalf("invalid days earnings-series: %d %s", res.status, res.raw)
	}

	// Analysis: two unlock entitlements on the locked chapter,
	// reads_count as total readers.
	for _, reader := range []map[string]any{readerA, readerB} {
		if _, err := testPool.Exec(context.Background(),
			`INSERT INTO chapter_unlocks (user_id, chapter_id)
			 VALUES ($1, $2)`, reader["id"].(string), ch3); err != nil {
			t.Fatalf("seed unlock: %v", err)
		}
	}
	if _, err := testPool.Exec(context.Background(),
		`UPDATE novels SET reads_count = 100, base_likes = 10
		  WHERE slug = $1`,
		slug); err != nil {
		t.Fatalf("seed reads_count: %v", err)
	}
	// Fanshub/Analisis Karya: 2 real likes (+10 base = 12),
	// 2 visible comments + 1 hidden (excluded).
	for _, reader := range []map[string]any{readerA, readerB} {
		if _, err := testPool.Exec(context.Background(),
			`INSERT INTO novel_likes (user_id, novel_id)
			 SELECT $1, id FROM novels WHERE slug = $2`,
			reader["id"].(string), slug); err != nil {
			t.Fatalf("seed like: %v", err)
		}
		if _, err := testPool.Exec(context.Background(),
			`INSERT INTO comments (chapter_id, user_id, body)
			 VALUES ($1, $2, 'seru banget')`,
			ch3, reader["id"].(string)); err != nil {
			t.Fatalf("seed comment: %v", err)
		}
	}
	if _, err := testPool.Exec(context.Background(),
		`INSERT INTO comments (chapter_id, user_id, body, hidden_at)
		 VALUES ($1, $2, 'spam', now())`,
		ch3, readerA["id"].(string)); err != nil {
		t.Fatalf("seed hidden comment: %v", err)
	}

	res = do(t, "GET", "/api/v1/author/novels/analysis", authorToken, nil)
	if res.status != 200 {
		t.Fatalf("analysis: %d %s", res.status, res.raw)
	}
	novels := itemsOf(t, res, "novels")
	if len(novels) != 1 || novels[0]["slug"] != slug {
		t.Fatalf("analysis novels = %s, want only own novel", res.raw)
	}
	row := novels[0]
	// Published chapters: ch1 + ch3 (draft excluded); paid: ch3.
	if row["chapters"] != float64(2) || row["paid_chapters"] != float64(1) {
		t.Fatalf("analysis chapters = %v/%v, want 2/1: %s",
			row["chapters"], row["paid_chapters"], res.raw)
	}
	if row["total_unlocks"] != float64(2) {
		t.Fatalf("analysis unlocks = %v, want 2: %s",
			row["total_unlocks"], res.raw)
	}
	if row["total_readers"] != float64(100) {
		t.Fatalf("analysis readers = %v, want 100: %s",
			row["total_readers"], res.raw)
	}
	// Likes = base 10 + 2 real; comments exclude hidden;
	// rating = 12/100*5 = 0.6.
	if row["likes"] != float64(12) || row["comments"] != float64(2) {
		t.Fatalf("analysis likes/comments = %v/%v, want 12/2: %s",
			row["likes"], row["comments"], res.raw)
	}
	if rating, _ := row["rating"].(float64); rating < 0.59 || rating > 0.61 {
		t.Fatalf("analysis rating = %v, want ~0.6: %s",
			row["rating"], res.raw)
	}
	// All-time net income tied to the novel: 70+30+50-20+40.
	if row["total_earnings"] != float64(170) {
		t.Fatalf("analysis earnings = %v, want 170: %s",
			row["total_earnings"], res.raw)
	}
	// The other author sees only their own (zero) row; anonymous
	// is rejected.
	res = do(t, "GET", "/api/v1/author/novels/analysis", otherToken, nil)
	novels = itemsOf(t, res, "novels")
	if res.status != 200 || len(novels) != 1 ||
		novels[0]["slug"] != otherSlug ||
		novels[0]["total_earnings"] != float64(0) ||
		novels[0]["total_unlocks"] != float64(0) {
		t.Fatalf("other author analysis: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/author/novels/analysis", "",
		nil); res.status != 401 {
		t.Fatalf("anonymous analysis: %d %s", res.status, res.raw)
	}
}
