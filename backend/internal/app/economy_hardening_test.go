package app_test

// Economy-hardening API tests (000021): email verification flow +
// sybil unlock gate + expected_price, admin coin-adjust guard rails
// and audit log, dispute-hold release endpoint. Shares the app_test
// server/schema.

import (
	"context"
	"fmt"
	"testing"
	"time"
)

func auditCount(t *testing.T, actorID, action, targetID string) int {
	t.Helper()
	var n int
	if err := testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM admin_audit_log
		  WHERE actor_id = $1 AND action = $2 AND target_id = $3`,
		actorID, action, targetID).Scan(&n); err != nil {
		t.Fatalf("count audit rows: %v", err)
	}
	return n
}

func TestEmailVerificationAndSybilUnlockGate(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	t.Setenv("APP_ENV", "dev") // dev token return; never production in tests
	ctx := context.Background()

	// Register returns a verification token outside production and
	// reports email_verified=false.
	email := uniqueEmail("verify")
	regBody := registerBodyFor("reader")
	regBody["full_name"] = "Verif Tes"
	regBody["email"] = email
	res := do(t, "POST", "/api/v1/auth/register", "", regBody)
	if res.status != 201 || res.body["email_verified"] != false {
		t.Fatalf("register: %d %s", res.status, res.raw)
	}
	token, _ := res.body["verification_token"].(string)
	access, _ := res.body["access_token"].(string)
	user, _ := res.body["user"].(map[string]any)
	userID, _ := user["id"].(string)
	if token == "" || access == "" || userID == "" {
		t.Fatalf("register shape: %s", res.raw)
	}

	// A paid chapter by another author; fund the fresh reader via the
	// owner (coin adjustment is owner-only).
	adminAccess, _ := makeStaff(t, "super_admin")
	_, _, author := register(t, "author", "id")
	var novelID, chapterID string
	slug := fmt.Sprintf("verify-gate-%d", time.Now().UnixNano())
	if err := testPool.QueryRow(ctx,
		`INSERT INTO novels (slug, title, author_id, genre, is_public)
		 VALUES ($1, 'Gerbang Verif', $2, 'romance', true) RETURNING id::text`,
		slug, author["id"]).Scan(&novelID); err != nil {
		t.Fatal(err)
	}
	if err := testPool.QueryRow(ctx,
		`INSERT INTO chapters (novel_id, number, title, body, is_published, is_locked, unlock_cost_coins)
		 VALUES ($1, 1, 'Bab 1', 'isi bab berbayar', true, true, 10) RETURNING id::text`,
		novelID).Scan(&chapterID); err != nil {
		t.Fatal(err)
	}
	res = do(t, "POST", "/api/v1/admin/coins/adjust", adminAccess, map[string]any{
		"user_id": userID, "amount": 100, "reason": "verify gate test",
		"idempotency_key": "verify-gate-" + userID[:8],
	})
	if res.status != 200 {
		t.Fatalf("fund fresh reader: %d %s", res.status, res.raw)
	}

	// Fresh + unverified: paid unlock blocked, no charge.
	res = do(t, "POST", "/api/v1/chapters/"+chapterID+"/unlock", access, map[string]any{})
	if res.status != 403 || res.body["error"] != "email_verification_required" {
		t.Fatalf("fresh unlock: %d %s, want 403 email_verification_required", res.status, res.raw)
	}

	// Bad token rejected; good token verifies; reuse is already_verified.
	res = do(t, "POST", "/api/v1/auth/verify-email", "", map[string]any{"token": "bukan-token"})
	if res.status != 400 {
		t.Fatalf("bad verify token: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/auth/verify-email", "", map[string]any{"token": token})
	if res.status != 200 || res.body["email_verified"] != true {
		t.Fatalf("verify: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/auth/verify-email?token="+token, "", nil)
	if res.status != 200 || res.body["already_verified"] != true {
		t.Fatalf("re-verify: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/auth/resend-verification", access, map[string]any{})
	if res.status != 200 || res.body["already_verified"] != true {
		t.Fatalf("resend after verify: %d %s", res.status, res.raw)
	}

	// Verified now: stale expected_price -> 409 price_changed, then the
	// confirmed price unlocks.
	res = do(t, "POST", "/api/v1/chapters/"+chapterID+"/unlock", access,
		map[string]any{"expected_price": 5})
	if res.status != 409 || res.body["error"] != "price_changed" || res.body["cost"] != float64(10) {
		t.Fatalf("stale price unlock: %d %s, want 409 price_changed cost 10", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/chapters/"+chapterID+"/unlock", access,
		map[string]any{"expected_price": 10})
	if res.status != 200 || res.body["charged"] != true || res.body["balance"] != float64(90) {
		t.Fatalf("unlock at confirmed price: %d %s", res.status, res.raw)
	}
}

func TestAdminAdjustGuardRailsAndAudit(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	adminAccess, adminID := makeStaff(t, "super_admin")
	otherAdminAccess, _ := makeStaff(t, "super_admin")
	_, _, target := register(t, "reader", "id")
	targetID := target["id"].(string)
	key := fmt.Sprintf("guard-%d", time.Now().UnixNano())

	// Cannot adjust own coins.
	res := do(t, "POST", "/api/v1/admin/coins/adjust", adminAccess, map[string]any{
		"user_id": adminID, "amount": 100, "reason": "self", "idempotency_key": key + "-self",
	})
	if res.status != 400 || res.body["error"] != "cannot_adjust_own_coins" {
		t.Fatalf("self adjust: %d %s", res.status, res.raw)
	}
	// Cap lowered to 10000.
	res = do(t, "POST", "/api/v1/admin/coins/adjust", adminAccess, map[string]any{
		"user_id": targetID, "amount": 10001, "reason": "too much", "idempotency_key": key + "-cap",
	})
	if res.status != 400 {
		t.Fatalf("over-cap adjust: %d %s, want 400", res.status, res.raw)
	}
	// Normal adjust + audit row; replay does not double-audit.
	payload := map[string]any{
		"user_id": targetID, "amount": 250, "reason": "guard test",
		"idempotency_key": key,
	}
	for i := 0; i < 2; i++ {
		res = do(t, "POST", "/api/v1/admin/coins/adjust", adminAccess, payload)
		if res.status != 200 || res.body["balance"] != float64(250) {
			t.Fatalf("adjust %d: %d %s", i, res.status, res.raw)
		}
	}
	if n := auditCount(t, adminID, "coins.adjust", targetID); n != 1 {
		t.Fatalf("coins.adjust audit rows = %d, want 1", n)
	}
	// Same client key from a different owner account is a distinct adjustment
	// (idempotency bound to actor+target), not a replay.
	res = do(t, "POST", "/api/v1/admin/coins/adjust", otherAdminAccess, payload)
	if res.status != 200 || res.body["granted"] != true || res.body["balance"] != float64(500) {
		t.Fatalf("other-admin same key: %d %s, want distinct grant to 500", res.status, res.raw)
	}
	// Hero slide creation is audited too.
	slide := createSlide(t, adminAccess, baseSlidePayload(uniqueTitle("Audit Slide")))
	if n := auditCount(t, adminID, "hero_slide.create", slide["id"].(string)); n != 1 {
		t.Fatalf("hero_slide.create audit rows = %d, want 1", n)
	}
}

func TestReleaseDisputeHoldsEndpoint(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	ctx := context.Background()
	adminAccess, adminID := makeStaff(t, "admin")
	_, _, writer := register(t, "author", "id")
	_, _, editor := register(t, "reader", "id")
	writerID, editorID := writer["id"].(string), editor["id"].(string)

	var novelID, contractID string
	slug := fmt.Sprintf("dispute-hold-%d", time.Now().UnixNano())
	if err := testPool.QueryRow(ctx,
		`INSERT INTO novels (slug, title, author_id, genre, is_public)
		 VALUES ($1, 'Tahan Sengketa', $2, 'romance', true) RETURNING id::text`,
		slug, writerID).Scan(&novelID); err != nil {
		t.Fatal(err)
	}
	// Contract still disputed: release must refuse.
	if err := testPool.QueryRow(ctx,
		`INSERT INTO contracts (type, scheme, writer_id, worker_id, novel_id,
		   source_language, revenue_share_percent, status)
		 VALUES ('editor', 'revenue_share', $1, $2, $3, 'id', 20, 'disputed')
		 RETURNING id::text`, writerID, editorID, novelID).Scan(&contractID); err != nil {
		t.Fatal(err)
	}
	// Simulate a hold recorded during the dispute: platform credited 40.
	var platformSum int64
	if err := testPool.QueryRow(ctx,
		`SELECT COALESCE(SUM(amount),0) FROM coin_ledger
		  WHERE user_id = '00000000-0000-4000-8000-000000000001'`).Scan(&platformSum); err != nil {
		t.Fatal(err)
	}
	if _, err := testPool.Exec(ctx,
		`INSERT INTO coin_ledger (user_id, amount, kind, idempotency_key, balance_after, ref_type, ref_id, metadata)
		 VALUES ('00000000-0000-4000-8000-000000000001', 40, 'dispute_hold', $1, $2,
		         'contract', $3, jsonb_build_object('held_for', $4::text, 'role', 'editor'))`,
		"test-hold-"+contractID, platformSum+40, contractID, editorID); err != nil {
		t.Fatal(err)
	}

	res := do(t, "POST", "/api/v1/admin/contracts/"+contractID+"/dispute-holds/release",
		adminAccess, map[string]any{"outcome": "worker"})
	if res.status != 409 || res.body["error"] != "contract_still_disputed" {
		t.Fatalf("release while disputed: %d %s", res.status, res.raw)
	}

	// Dispute resolved by cancellation: outcome must be writer.
	if _, err := testPool.Exec(ctx,
		`UPDATE contracts SET status = 'cancelled' WHERE id = $1`, contractID); err != nil {
		t.Fatal(err)
	}
	res = do(t, "POST", "/api/v1/admin/contracts/"+contractID+"/dispute-holds/release",
		adminAccess, map[string]any{"outcome": "worker"})
	if res.status != 409 || res.body["error"] != "outcome_mismatch" {
		t.Fatalf("release wrong outcome: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/admin/contracts/"+contractID+"/dispute-holds/release",
		adminAccess, map[string]any{"outcome": "writer"})
	if res.status != 200 || res.body["released"] != float64(1) || res.body["total_coins"] != float64(40) {
		t.Fatalf("release to writer: %d %s", res.status, res.raw)
	}
	var writerBalance int64
	if err := testPool.QueryRow(ctx,
		`SELECT COALESCE(SUM(amount),0) FROM coin_ledger WHERE user_id = $1`,
		writerID).Scan(&writerBalance); err != nil || writerBalance != 40 {
		t.Fatalf("writer balance = %d err=%v, want 40", writerBalance, err)
	}
	if n := auditCount(t, adminID, "contract.dispute_holds_release", contractID); n != 1 {
		t.Fatalf("dispute release audit rows = %d, want 1", n)
	}
	// Re-run: no-op.
	res = do(t, "POST", "/api/v1/admin/contracts/"+contractID+"/dispute-holds/release",
		adminAccess, map[string]any{"outcome": "writer"})
	if res.status != 200 || res.body["released"] != float64(0) {
		t.Fatalf("re-release: %d %s", res.status, res.raw)
	}
}
