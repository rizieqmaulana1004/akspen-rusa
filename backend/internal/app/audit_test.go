package app_test

// Regression tests for the 2026-12-13 backend audit: reads_count,
// self-like, locked-chapter progress, document creation labels,
// text round-trip (no silent truncation), false autosave conflict,
// check-in idempotency state, ledger-derived balance, dispute
// resolution, admin coin adjustment + abuse flags, bulk publish of
// empty chapters, and escrow snapshot immutability.

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"
)

// makeAdmin promotes to super_admin: manual coin adjustment (the
// main use here) is owner-only since the 2026-12-14 hierarchy fix.
func makeAdmin(t *testing.T, userID string) {
	t.Helper()
	if _, err := testPool.Exec(context.Background(),
		`UPDATE users SET role='super_admin' WHERE id=$1`, userID); err != nil {
		t.Fatalf("make admin: %v", err)
	}
}

func TestAuditReadsCountAndSelfLike(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, _ := register(t, "author", "id")
	readerToken, _, _ := register(t, "reader", "id")
	slug := makeNovel(t, authorToken, []int{50, 50}, []bool{false, true})

	// Author reading own chapter does not count.
	if res := do(t, "GET", "/api/v1/novels/"+slug+"/chapters/1", authorToken, nil); res.status != 200 {
		t.Fatalf("author read: %d %s", res.status, res.raw)
	}
	// Reader counts once, repeat reads do not double count.
	for i := 0; i < 2; i++ {
		if res := do(t, "GET", "/api/v1/novels/"+slug+"/chapters/1", readerToken, nil); res.status != 200 {
			t.Fatalf("reader read %d: %d %s", i, res.status, res.raw)
		}
	}
	res := do(t, "GET", "/api/v1/novels/"+slug, "", nil)
	novel, _ := res.body["novel"].(map[string]any)
	if novel["reads_count"] != float64(1) {
		t.Fatalf("reads_count = %v, want 1 (%s)", novel["reads_count"], res.raw)
	}

	// Self-like is rejected; reader like works and rating computes.
	if res := do(t, "POST", "/api/v1/novels/"+slug+"/like", authorToken, map[string]any{}); res.status != 403 {
		t.Fatalf("self like: %d, want 403 (%s)", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/novels/"+slug+"/like", readerToken, map[string]any{}); res.status != 200 {
		t.Fatalf("reader like: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/novels/"+slug, "", nil)
	novel, _ = res.body["novel"].(map[string]any)
	if novel["like_rating"] != float64(5) {
		t.Fatalf("like_rating = %v, want 5 (1 like / 1 reader)", novel["rating_avg"])
	}

}

func TestAuditDocumentsAndTextRoundTrip(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, _ := register(t, "author", "id")
	slug := makeNovel(t, authorToken, []int{50}, []bool{false})

	// UI labels as kind must create, not fail.
	for _, kind := range []string{"Struktur Konflik", "Catatan", "structure", "notes"} {
		res := do(t, "POST", "/api/v1/author/novels/"+slug+"/documents", authorToken,
			map[string]any{"kind": kind, "title": "", "body": ""})
		if res.status != http.StatusCreated {
			t.Fatalf("create document kind=%q: %d %s", kind, res.status, res.raw)
		}
	}

	// Typed text must round-trip whole: two sentences, no truncation.
	const text = "Uji audit total. Rani pergi, kata Budi."
	res := do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters", authorToken,
		map[string]any{"number": 2, "title": "Uji", "body": text, "is_published": true})
	if res.status != http.StatusCreated {
		t.Fatalf("create chapter: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/novels/"+slug+"/chapters/2", authorToken, nil)
	if !strings.Contains(res.raw, "Rani pergi, kata Budi.") {
		t.Fatalf("chapter body truncated: %s", res.raw)
	}

	// Autosave with a millisecond-truncated base_updated_at (what a
	// browser sends after JS Date round-trip) is not a conflict.
	res = do(t, "GET", "/api/v1/author/novels/"+slug+"/chapters/2", authorToken, nil)
	chapter, _ := res.body["chapter"].(map[string]any)
	updatedAt, _ := chapter["updated_at"].(string)
	parsed, err := time.Parse(time.RFC3339Nano, updatedAt)
	if err != nil {
		t.Fatalf("parse updated_at %q: %v", updatedAt, err)
	}
	base := parsed.Truncate(time.Millisecond).Format("2006-01-02T15:04:05.000Z07:00")
	res = do(t, "PATCH", "/api/v1/author/novels/"+slug+"/chapters/2", authorToken,
		map[string]any{"body": text + " Kalimat ketiga.", "base_updated_at": base})
	if res.status != 200 {
		t.Fatalf("autosave ms base: %d %s", res.status, res.raw)
	}
}

func TestAuditCheckInStateAndLedgerBalance(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	readerToken, _, reader := register(t, "reader", "id")

	res := do(t, "POST", "/api/v1/coins/check-in", readerToken, map[string]any{})
	if res.status != 200 || res.body["granted"] != true || res.body["balance"] != float64(10) {
		t.Fatalf("check-in: %d %s", res.status, res.raw)
	}
	// Idempotent: second check-in same day grants nothing and says why.
	res = do(t, "POST", "/api/v1/coins/check-in", readerToken, map[string]any{})
	if res.status != 200 || res.body["granted"] != false ||
		res.body["reason"] != "already_checked_in" || res.body["balance"] != float64(10) {
		t.Fatalf("check-in replay: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/me/coins", readerToken, nil)
	if res.body["balance"] != float64(10) || res.body["checked_in_today"] != true {
		t.Fatalf("me/coins state: %s", res.raw)
	}

	// Corrupt the cache: reads and spends must follow the ledger.
	if _, err := testPool.Exec(context.Background(),
		`UPDATE coin_balances SET balance = 999 WHERE user_id = $1`, reader["id"]); err != nil {
		t.Fatalf("corrupt cache: %v", err)
	}
	res = do(t, "GET", "/api/v1/me/coins", readerToken, nil)
	if res.body["balance"] != float64(10) {
		t.Fatalf("balance after cache corruption = %v, want 10 (ledger)", res.body["balance"])
	}
}

func TestAuditAdminAdjustAbuseAndDispute(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	adminToken, _, admin := register(t, "reader", "id")
	makeAdmin(t, admin["id"].(string))
	authorToken, _, author := register(t, "author", "id")
	translatorToken, _, _ := register(t, "reader", "en")
	setCapability(t, translatorToken, "translator")

	// Owner adjustment is idempotent per key.
	payload := map[string]any{
		"user_id": author["id"], "amount": 500,
		"reason": "audit test", "idempotency_key": "audit-adjust-1",
	}
	for i := 0; i < 2; i++ {
		res := do(t, "POST", "/api/v1/admin/coins/adjust", adminToken, payload)
		if res.status != 200 || res.body["balance"] != float64(500) {
			t.Fatalf("adjust %d: %d %s", i, res.status, res.raw)
		}
	}
	// Non-admin cannot adjust.
	if res := do(t, "POST", "/api/v1/admin/coins/adjust", authorToken, payload); res.status != 403 {
		t.Fatalf("non-admin adjust: %d, want 403", res.status)
	}

	// Confirmed abuse flag holds check-in; admin resolves it.
	var flagID string
	if err := testPool.QueryRow(context.Background(),
		`INSERT INTO coin_abuse_flags (user_id, reason, evidence, status)
		 VALUES ($1, 'velocity', '{}', 'confirmed')
		 RETURNING id::text`, author["id"]).Scan(&flagID); err != nil {
		t.Fatalf("insert flag: %v", err)
	}
	res := do(t, "POST", "/api/v1/coins/check-in", authorToken, map[string]any{})
	if res.body["granted"] != false || res.body["reason"] != "account_flagged" {
		t.Fatalf("flagged check-in: %s", res.raw)
	}
	res = do(t, "GET", "/api/v1/admin/coin-abuse-flags?status=confirmed", adminToken, nil)
	if res.status != 200 || !strings.Contains(res.raw, flagID) {
		t.Fatalf("list flags: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/admin/coin-abuse-flags/"+flagID+"/resolve", adminToken,
		map[string]any{"status": "dismissed"})
	if res.status != 409 && res.status != 200 {
		t.Fatalf("resolve flag: %d %s", res.status, res.raw)
	}

	// Dispute -> admin resume -> active again (no dead end).
	slug := makeNovel(t, authorToken, []int{1000}, []bool{false})
	job := postJob(t, authorToken, map[string]any{
		"novel_slug": slug, "type": "translation", "scheme": "direct",
		"target_language": "en", "chapters_count": 1,
		"price_per_1000_words": 10,
	})
	contract := bidAndAccept(t, authorToken, translatorToken, job["id"].(string),
		map[string]any{"price_per_1000_words": 10})
	contractID := contract["id"].(string)
	res = do(t, "POST", "/api/v1/marketplace/contracts/"+contractID+"/dispute",
		authorToken, map[string]any{})
	if res.status != 200 {
		t.Fatalf("dispute: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/marketplace/contracts/"+contractID+"/resolve",
		adminToken, map[string]any{"action": "resume"})
	if res.status != 200 || !strings.Contains(res.raw, `"active"`) {
		t.Fatalf("resolve dispute: %d %s", res.status, res.raw)
	}
	// Admin is not a party and cannot rate.
	res = do(t, "POST", "/api/v1/marketplace/contracts/"+contractID+"/ratings",
		adminToken, map[string]any{"stars": 5})
	if res.status != 403 {
		t.Fatalf("admin rate: %d, want 403 (%s)", res.status, res.raw)
	}
}

func TestAuditEscrowSnapshotAndBulkEmpty(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, author := register(t, "author", "id")
	translatorToken, _, translator := register(t, "reader", "en")
	setCapability(t, translatorToken, "translator")
	fund(t, author["id"].(string), 10000)

	// Chapter numbers 5 only (non 1-based): snapshot must key on 5.
	slug := fmt.Sprintf("audit-snap-%d", time.Now().UnixNano())
	res := do(t, "POST", "/api/v1/author/novels", authorToken, map[string]any{
		"title": "Snap", "slug": slug, "genre": "fantasy",
		"language": "id", "synopsis": "s",
	})
	if res.status != http.StatusCreated {
		t.Fatalf("create novel: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters", authorToken,
		map[string]any{"number": 5, "title": "Lima",
			"body": strings.Repeat("kata ", 1000), "is_published": true})
	if res.status != http.StatusCreated {
		t.Fatalf("create chapter 5: %d %s", res.status, res.raw)
	}
	job := postJob(t, authorToken, map[string]any{
		"novel_slug": slug, "type": "translation", "scheme": "direct",
		"target_language": "en", "chapters_count": 1,
		"price_per_1000_words": 10,
	})
	contract := bidAndAccept(t, authorToken, translatorToken, job["id"].(string),
		map[string]any{"price_per_1000_words": 10})
	contractID := contract["id"].(string)
	if got := balanceOf(t, author["id"].(string)); got != 10000-10 {
		t.Fatalf("escrow hold: author balance %d, want %d", got, 10000-10)
	}

	// Author inflates the original chapter after acceptance: the
	// milestone amount must stay at the snapshot (10), not grow.
	res = do(t, "PATCH", "/api/v1/author/novels/"+slug+"/chapters/5", authorToken,
		map[string]any{"body": strings.Repeat("kata ", 9000)})
	if res.status != 200 {
		t.Fatalf("inflate chapter: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/marketplace/contracts/"+contractID+"/deliver",
		translatorToken, map[string]any{
			"chapter_number": 5, "title": "Five", "body": "translated text here",
		})
	if res.status != http.StatusCreated {
		t.Fatalf("deliver chapter 5: %d %s", res.status, res.raw)
	}
	milestone, _ := res.body["milestone"].(map[string]any)
	if milestone["amount_coins"] != float64(10) {
		t.Fatalf("milestone amount = %v, want snapshot 10", milestone["amount_coins"])
	}
	// Writer cannot cancel out from under the delivered milestone.
	res = do(t, "POST", "/api/v1/marketplace/contracts/"+contractID+"/cancel",
		authorToken, map[string]any{})
	if res.status != 409 {
		t.Fatalf("cancel after delivery: %d, want 409 (%s)", res.status, res.raw)
	}
	res = do(t, "POST", fmt.Sprintf("/api/v1/marketplace/contracts/%s/milestones/%s/accept",
		contractID, milestone["id"]),
		authorToken, map[string]any{})
	if res.status != 200 {
		t.Fatalf("accept milestone: %d %s", res.status, res.raw)
	}
	// 10 escrowed, 30% platform fee: translator gets 7, platform 3.
	if got := balanceOf(t, translator["id"].(string)); got != 7 {
		t.Fatalf("translator balance %d, want 7 (snapshot, not inflated)", got)
	}

	// Bulk publish of an empty chapter is refused.
	res = do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters", authorToken,
		map[string]any{"number": 6, "title": "", "body": "", "is_published": false})
	if res.status != http.StatusCreated {
		t.Fatalf("create empty draft: %d %s", res.status, res.raw)
	}
	emptyChapter, _ := res.body["chapter"].(map[string]any)
	res = do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters/bulk", authorToken,
		map[string]any{"action": "publish", "ids": []string{emptyChapter["id"].(string)}})
	if res.status != 400 {
		t.Fatalf("bulk publish empty: %d, want 400 (%s)", res.status, res.raw)
	}
}
