package app_test

import (
	"context"
	"testing"
)

func TestAuthorAnalyticsAggregatesAndOwnership(t *testing.T) {
	setup(t)
	authorToken, _, author := register(t, "author", "id")
	otherToken, _, _ := register(t, "author", "id")
	_, _, reader := register(t, "reader", "id")
	slug := makeStudioNovel(t, authorToken)
	novelID := novelIDBySlug(t, slug)
	ch1 := chapterIDOf(t, slug, 1)
	ch3 := chapterIDOf(t, slug, 3)

	ctx := context.Background()
	stmts := []struct {
		sql  string
		args []any
	}{
		{`INSERT INTO novel_reads (user_id, novel_id) VALUES ($1, $2)`,
			[]any{reader["id"], novelID}},
		{`INSERT INTO reading_progress (user_id, chapter_id, percent)
		  VALUES ($1, $2, 100), ($1, $3, 40)`,
			[]any{reader["id"], ch1, ch3}},
		{`INSERT INTO chapter_unlocks (user_id, chapter_id, price_paid_coins)
		  VALUES ($1, $2, 10)`, []any{reader["id"], ch3}},
		{`INSERT INTO coin_ledger
		    (user_id, kind, amount, ref_type, ref_id, metadata,
		     idempotency_key, balance_after)
		  VALUES ($1, 'revenue_share', 7, 'chapter', $2,
		          jsonb_build_object('role', 'writer', 'gross', 10, 'percent', 70),
		          'analytics-test-' || $2, 7)`,
			[]any{author["id"], ch3}},
	}
	for _, stmt := range stmts {
		if _, err := testPool.Exec(ctx, stmt.sql, stmt.args...); err != nil {
			t.Fatalf("seed analytics: %v", err)
		}
	}

	res := do(t, "GET", "/api/v1/author/analytics?days=30&slug="+slug, authorToken, nil)
	if res.status != 200 {
		t.Fatalf("analytics: %d %s", res.status, res.raw)
	}
	window := res.body["window"].(map[string]any)
	if window["new_readers"] != float64(1) || window["unlocks"] != float64(1) ||
		window["earnings_coins"] != float64(7) {
		t.Fatalf("window = %v", window)
	}
	novels := res.body["novels"].([]any)
	if len(novels) != 1 || novels[0].(map[string]any)["slug"] != slug {
		t.Fatalf("novels = %v", novels)
	}
	chapters := res.body["chapters"].([]any)
	// Published chapters only: 1 (free) and 3 (locked); draft 2 excluded.
	if len(chapters) != 2 {
		t.Fatalf("chapters = %v", chapters)
	}
	locked := chapters[1].(map[string]any)
	if locked["number"] != float64(3) || locked["unlocks"] != float64(1) ||
		locked["earnings_coins"] != float64(7) ||
		locked["readers_reached"] != float64(1) {
		t.Fatalf("locked chapter funnel = %v", locked)
	}
	if daily := res.body["daily"].([]any); len(daily) != 30 {
		t.Fatalf("daily points = %d, want 30", len(daily))
	}

	// Another author cannot read this novel's funnel; unknown slug 404s.
	if res := do(t, "GET", "/api/v1/author/analytics?slug="+slug, otherToken, nil); res.status != 403 {
		t.Fatalf("other author analytics: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/author/analytics?slug=tidak-ada-xyz", authorToken, nil); res.status != 404 {
		t.Fatalf("unknown slug analytics: %d %s", res.status, res.raw)
	}
	// Creator with no book has no author role yet: gated
	// (role_not_active), not honest-zero analytics pretending
	// the writer role exists.
	if res := do(t, "GET", "/api/v1/author/analytics?days=7", otherToken, nil); res.status != 403 ||
		res.body["error"] != "role_not_active" {
		t.Fatalf("empty analytics: %d %s", res.status, res.raw)
	}
}
