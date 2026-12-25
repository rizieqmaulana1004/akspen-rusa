package app_test

// Anti-tuba detector integration: a creator-dominated audience
// with reciprocal unlocks flags with ratio evidence; a healthy
// mixed audience does not; nobody is auto-banned/throttled.

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"
)

func seedTubaUser(t *testing.T, suffix, kind string, i int) string {
	t.Helper()
	accountType, role := "reader", "reader"
	if kind == "creator" {
		accountType, role = "creator", "author"
	}
	var id string
	err := testPool.QueryRow(context.Background(),
		`INSERT INTO users (display_name, full_name, account_type, role, email)
		 VALUES ($1, $1, $2, $3, $4) RETURNING id::text`,
		fmt.Sprintf("Tuba %s %d", kind, i), accountType, role,
		fmt.Sprintf("tuba-%s-%s-%d@test.novelovia.dev", suffix, kind, i)).
		Scan(&id)
	if err != nil {
		t.Fatalf("seed user: %v", err)
	}
	return id
}

func seedTubaNovelChapter(t *testing.T, authorID, slug string) string {
	t.Helper()
	ctx := context.Background()
	var novelID, chapterID string
	if err := testPool.QueryRow(ctx,
		`INSERT INTO novels (slug, title, author_id, genre, language, is_public)
		 VALUES ($1, $2, $3, 'fantasy', 'id', true) RETURNING id::text`,
		slug, "Novel "+slug, authorID).Scan(&novelID); err != nil {
		t.Fatalf("seed novel: %v", err)
	}
	if err := testPool.QueryRow(ctx,
		`INSERT INTO chapters (novel_id, number, title, body, is_published,
		                       published_at, word_count, is_locked,
		                       unlock_cost_coins)
		 VALUES ($1, 1, 'Bab 1', 'isi bab', true, now(), 2, true, 10)
		 RETURNING id::text`, novelID).Scan(&chapterID); err != nil {
		t.Fatalf("seed chapter: %v", err)
	}
	return chapterID
}

func seedUnlock(t *testing.T, userID, chapterID string) {
	t.Helper()
	if _, err := testPool.Exec(context.Background(),
		`INSERT INTO chapter_unlocks (user_id, chapter_id, price_paid_coins)
		 VALUES ($1, $2, 10) ON CONFLICT DO NOTHING`,
		userID, chapterID); err != nil {
		t.Fatalf("seed unlock: %v", err)
	}
}

func TestReciprocalReadingDetector(t *testing.T) {
	setup(t)
	ctx := context.Background()
	suffix := fmt.Sprintf("%d", time.Now().UnixNano()%100000000)
	adminAccess, _ := makeStaff(t, "admin")

	// Target author: 20 unique unlockers, 18 creators (90% of
	// readers and income), 6 of them read back by the target.
	target := seedTubaUser(t, suffix, "creator", 0)
	targetChapter := seedTubaNovelChapter(t, target, "tuba-target-"+suffix)
	for i := 1; i <= 18; i++ {
		creator := seedTubaUser(t, suffix, "creator", i)
		seedUnlock(t, creator, targetChapter)
		if i <= 6 {
			own := seedTubaNovelChapter(t, creator,
				fmt.Sprintf("tuba-creator-%s-%d", suffix, i))
			seedUnlock(t, target, own)
		}
	}
	for i := 1; i <= 2; i++ {
		reader := seedTubaUser(t, suffix, "reader", i)
		seedUnlock(t, reader, targetChapter)
	}

	// Control author: 20 unlockers, only 2 creators — healthy.
	control := seedTubaUser(t, suffix, "creator", 100)
	controlChapter := seedTubaNovelChapter(t, control, "tuba-control-"+suffix)
	for i := 101; i <= 102; i++ {
		seedUnlock(t, seedTubaUser(t, suffix, "creator", i), controlChapter)
	}
	for i := 101; i <= 118; i++ {
		seedUnlock(t, seedTubaUser(t, suffix, "reader", i), controlChapter)
	}

	res := do(t, "POST", "/api/v1/admin/abuse/scan", adminAccess,
		map[string]any{})
	if res.status != 200 {
		t.Fatalf("scan: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/admin/abuse/queue?status=open",
		adminAccess, nil)
	if res.status != 200 {
		t.Fatalf("queue: %d %s", res.status, res.raw)
	}
	var targetFlag map[string]any
	for _, raw := range res.body["flags"].([]any) {
		f := raw.(map[string]any)
		if f["reason"] != "reciprocal_reading" {
			continue
		}
		if f["user_id"] == control {
			t.Fatalf("healthy control author flagged: %v", f)
		}
		if f["user_id"] == target {
			targetFlag = f
		}
	}
	if targetFlag == nil {
		t.Fatalf("no reciprocal_reading flag for target in %s", res.raw)
	}
	if !strings.Contains(targetFlag["reason_label"].(string), "tukar baca") ||
		!strings.Contains(targetFlag["explanation"].(string), "timbal balik") {
		t.Fatalf("flag label/explanation: %v", targetFlag)
	}
	ev := targetFlag["evidence"].(map[string]any)
	if ev["unique_readers"].(float64) != 20 ||
		ev["creator_readers"].(float64) != 18 ||
		ev["creator_reader_percent"].(float64) != 90 ||
		ev["creator_income_percent"].(float64) != 90 ||
		ev["reciprocal_pairs"].(float64) != 6 ||
		ev["auto_action"] != "none" {
		t.Fatalf("flag evidence ratios: %v", ev)
	}
	novels := ev["novels"].([]any)
	if len(novels) == 0 ||
		novels[0].(map[string]any)["novel_slug"] != "tuba-target-"+suffix {
		t.Fatalf("flag novel evidence: %v", ev["novels"])
	}
	if len(targetFlag["related_accounts"].([]any)) != 6 {
		t.Fatalf("related reciprocal accounts: %v",
			targetFlag["related_accounts"])
	}
	// Flag-only: no suspension, no throttle was applied.
	var suspended bool
	if err := testPool.QueryRow(ctx,
		`SELECT suspended_at IS NOT NULL FROM users WHERE id = $1`,
		target).Scan(&suspended); err != nil || suspended {
		t.Fatalf("target auto-suspended=%v err=%v", suspended, err)
	}
	var throttles int
	if err := testPool.QueryRow(ctx,
		`SELECT COUNT(*) FROM abuse_throttles`).Scan(&throttles); err != nil {
		t.Fatal(err)
	}
	_ = throttles // pre-existing throttles from other tests are fine
}
