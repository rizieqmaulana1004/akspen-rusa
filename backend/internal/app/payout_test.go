package app_test

// Creator payout engine (000054): earned-only withdrawal, hold
// period, snapshot rate, owner-only decisions, reject returns
// coins, idempotent replays, masked/encrypted destination,
// plagiarism debt reduction.

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"
)

// seedEarned inserts a backdated earned revenue_share ledger row
// (as unlock tracing would have written it) and syncs the cache.
func seedEarned(t *testing.T, userID string, coins int64, ageDays int, key string) {
	t.Helper()
	ctx := context.Background()
	if _, err := testPool.Exec(ctx,
		`INSERT INTO coin_balances (user_id, balance) VALUES ($1, 0)
		 ON CONFLICT (user_id) DO NOTHING`, userID); err != nil {
		t.Fatal(err)
	}
	var balance, paid, free, earned int64
	if err := testPool.QueryRow(ctx,
		`SELECT COALESCE(SUM(amount),0),
		        COALESCE(SUM(paid_amount),0),
		        COALESCE(SUM(free_amount),0),
		        COALESCE(SUM(earned_amount),0)
		   FROM coin_ledger WHERE user_id = $1`, userID).
		Scan(&balance, &paid, &free, &earned); err != nil {
		t.Fatal(err)
	}
	if _, err := testPool.Exec(ctx,
		`INSERT INTO coin_ledger
		   (user_id, amount, kind, idempotency_key, balance_after,
		    paid_amount, free_amount, paid_balance_after,
		    free_balance_after, earned_amount, earned_balance_after,
		    created_at)
		 VALUES ($1,$2,'revenue_share',$3,$4,$2,0,$5,$6,$2,$7,
		         now() - make_interval(days => $8))`,
		userID, coins, key, balance+coins, paid+coins, free,
		earned+coins, ageDays); err != nil {
		t.Fatalf("seed earned: %v", err)
	}
	if _, err := testPool.Exec(ctx,
		`UPDATE coin_balances SET balance = $2, paid_balance = $3,
		        free_balance = $4, earned_balance = $5
		  WHERE user_id = $1`,
		userID, balance+coins, paid+coins, free, earned+coins); err != nil {
		t.Fatal(err)
	}
}

func TestPayoutEngineFlow(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	adminAccess, _ := makeStaff(t, "admin")
	superAccess, _ := makeStaff(t, "super_admin")
	authorAccess, _, author := register(t, "author", "id")
	authorID := author["id"].(string)
	suffix := fmt.Sprintf("%d", time.Now().UnixNano()%100000000)
	verifyEmail(t, authorID)

	// Free coins (admin adjust) can never be withdrawn.
	res := do(t, "POST", "/api/v1/admin/coins/adjust", adminAccess, map[string]any{
		"user_id": authorID, "amount": 5000, "reason": "uji payout gratis",
		"idempotency_key": "payout-free-" + suffix,
	})
	if res.status != 200 {
		t.Fatalf("adjust: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/me/payouts", authorAccess, map[string]any{
		"coins": 500, "method": "BCA", "account_name": "Penulis Tes",
		"destination": "1234567890", "idempotency_key": "payout-req-free-" + suffix,
	})
	if res.status != 400 || !strings.Contains(res.raw, "insufficient_earned") {
		t.Fatalf("free-coin payout: %d %s, want 400 insufficient_earned", res.status, res.raw)
	}

	// Earned but still inside the 14-day hold: not available.
	seedEarned(t, authorID, 600, 1, "payout-seed-young-"+suffix)
	res = do(t, "GET", "/api/v1/me/payouts", authorAccess, nil)
	if res.status != 200 {
		t.Fatalf("my payouts: %d %s", res.status, res.raw)
	}
	summary := res.body["summary"].(map[string]any)
	if summary["earned_balance"].(float64) != 600 ||
		summary["available_coins"].(float64) != 0 ||
		summary["holding_coins"].(float64) != 600 {
		t.Fatalf("summary during hold: %v", summary)
	}
	res = do(t, "POST", "/api/v1/me/payouts", authorAccess, map[string]any{
		"coins": 500, "method": "BCA", "account_name": "Penulis Tes",
		"destination": "1234567890", "idempotency_key": "payout-req-hold-" + suffix,
	})
	if res.status != 400 {
		t.Fatalf("payout during hold: %d %s, want 400", res.status, res.raw)
	}

	// Matured earned: request succeeds, snapshot rate 200, coins held.
	seedEarned(t, authorID, 600, 20, "payout-seed-old-"+suffix)
	res = do(t, "POST", "/api/v1/me/payouts", authorAccess, map[string]any{
		"coins": 500, "method": "BCA", "account_name": "Penulis Tes",
		"destination": "1234567890", "idempotency_key": "payout-req-1-" + suffix,
	})
	if res.status != 201 || res.body["payout_engine_live"] != true {
		t.Fatalf("create payout: %d %s", res.status, res.raw)
	}
	payout := res.body["payout"].(map[string]any)
	payoutID := payout["id"].(string)
	if payout["amount_idr"].(float64) != 100000 ||
		payout["rate_idr_per_coin"].(float64) != 200 {
		t.Fatalf("snapshot: %v", payout)
	}
	if strings.Contains(res.raw, "1234567890") {
		t.Fatalf("plaintext destination leaked: %s", res.raw)
	}
	// Destination stored encrypted, not plaintext.
	var ciphertext string
	if err := testPool.QueryRow(context.Background(),
		`SELECT destination_ciphertext FROM payout_requests WHERE id = $1`,
		payoutID).Scan(&ciphertext); err != nil {
		t.Fatal(err)
	}
	if ciphertext == "" || strings.Contains(ciphertext, "1234567890") {
		t.Fatalf("destination not encrypted: %q", ciphertext)
	}

	// Idempotent replay returns the same request, holds once.
	res = do(t, "POST", "/api/v1/me/payouts", authorAccess, map[string]any{
		"coins": 500, "method": "BCA", "account_name": "Penulis Tes",
		"destination": "1234567890", "idempotency_key": "payout-req-1-" + suffix,
	})
	if res.status != 200 ||
		res.body["payout"].(map[string]any)["id"] != payoutID {
		t.Fatalf("replay: %d %s", res.status, res.raw)
	}
	var holdCount int
	if err := testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM coin_ledger
		  WHERE user_id = $1 AND kind = 'payout_hold'`, authorID).
		Scan(&holdCount); err != nil {
		t.Fatal(err)
	}
	if holdCount != 1 {
		t.Fatalf("payout_hold rows = %d, want 1", holdCount)
	}

	// Employee admin sees the queue (masked) but cannot decide.
	res = do(t, "GET", "/api/v1/admin/payouts?status=pending", adminAccess, nil)
	if res.status != 200 || !strings.Contains(res.raw, payoutID) ||
		strings.Contains(res.raw, "1234567890") {
		t.Fatalf("admin queue: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/admin/payouts/"+payoutID+"/approve",
		adminAccess, map[string]any{}); res.status != 403 {
		t.Fatalf("admin approve: %d, want 403", res.status)
	}
	if res := do(t, "POST", "/api/v1/admin/payouts/"+payoutID+"/reveal-destination",
		adminAccess, map[string]any{}); res.status != 403 {
		t.Fatalf("admin reveal: %d, want 403", res.status)
	}

	// Owner reveals (audit-logged), approves, marks paid with proof.
	res = do(t, "POST", "/api/v1/admin/payouts/"+payoutID+"/reveal-destination",
		superAccess, map[string]any{})
	if res.status != 200 || res.body["destination"] != "1234567890" {
		t.Fatalf("super reveal: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/admin/payouts/"+payoutID+"/approve",
		superAccess, map[string]any{"note": "disetujui"})
	if res.status != 200 {
		t.Fatalf("approve: %d %s", res.status, res.raw)
	}
	// Approve replay is a no-op success.
	if res := do(t, "POST", "/api/v1/admin/payouts/"+payoutID+"/approve",
		superAccess, map[string]any{}); res.status != 200 {
		t.Fatalf("approve replay: %d %s", res.status, res.raw)
	}
	// Mark-paid requires transfer reference.
	if res := do(t, "POST", "/api/v1/admin/payouts/"+payoutID+"/mark-paid",
		superAccess, map[string]any{}); res.status != 400 {
		t.Fatalf("mark-paid without ref: %d, want 400", res.status)
	}
	res = do(t, "POST", "/api/v1/admin/payouts/"+payoutID+"/mark-paid",
		superAccess, map[string]any{"transfer_reference": "TRF-" + suffix})
	if res.status != 200 ||
		res.body["payout"].(map[string]any)["status"] != "paid" {
		t.Fatalf("mark paid: %d %s", res.status, res.raw)
	}
	// Double-pay with a different reference is refused; same ref replays.
	if res := do(t, "POST", "/api/v1/admin/payouts/"+payoutID+"/mark-paid",
		superAccess, map[string]any{"transfer_reference": "TRF-LAIN"}); res.status != 409 {
		t.Fatalf("double pay: %d, want 409", res.status)
	}
	if res := do(t, "POST", "/api/v1/admin/payouts/"+payoutID+"/mark-paid",
		superAccess, map[string]any{"transfer_reference": "TRF-" + suffix}); res.status != 200 {
		t.Fatalf("paid replay: %d %s", res.status, res.raw)
	}

	// Reject returns held coins; reason required. Uses saved
	// destination (no destination in body).
	seedEarned(t, authorID, 500, 20, "payout-seed-reject-"+suffix)
	res = do(t, "POST", "/api/v1/me/payouts", authorAccess, map[string]any{
		"coins": 500, "idempotency_key": "payout-req-2-" + suffix,
	})
	if res.status != 201 {
		t.Fatalf("create payout 2 (saved destination): %d %s", res.status, res.raw)
	}
	payout2ID := res.body["payout"].(map[string]any)["id"].(string)
	if res := do(t, "POST", "/api/v1/admin/payouts/"+payout2ID+"/reject",
		superAccess, map[string]any{}); res.status != 400 {
		t.Fatalf("reject without reason: %d, want 400", res.status)
	}
	res = do(t, "POST", "/api/v1/admin/payouts/"+payout2ID+"/reject",
		superAccess, map[string]any{"note": "nama rekening tidak cocok"})
	if res.status != 200 {
		t.Fatalf("reject: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/me/payouts", authorAccess, nil)
	summary = res.body["summary"].(map[string]any)
	// Earned: 600 young + 600 old + 500 - 500 paid = 1200. The
	// rejected 500 returns matured (no new hold clock): matured
	// credits 600+500+500return - holds 1000 = 600 available.
	if summary["earned_balance"].(float64) != 1200 ||
		summary["available_coins"].(float64) != 600 {
		t.Fatalf("after reject: %v, want earned 1200 available 600", summary)
	}

	// Settings: super_admin changes rate; new requests snapshot it.
	if res := do(t, "PATCH", "/api/v1/admin/payout-settings",
		adminAccess, map[string]any{"rate_idr_per_coin": 150}); res.status != 403 {
		t.Fatalf("admin patch settings: %d, want 403", res.status)
	}
	res = do(t, "PATCH", "/api/v1/admin/payout-settings", superAccess,
		map[string]any{"rate_idr_per_coin": 150, "min_coins": 100, "hold_days": 0})
	if res.status != 200 {
		t.Fatalf("patch settings: %d %s", res.status, res.raw)
	}
	defer func() {
		_ = do(t, "PATCH", "/api/v1/admin/payout-settings", superAccess,
			map[string]any{"rate_idr_per_coin": 200, "min_coins": 500, "hold_days": 14})
	}()
	res = do(t, "POST", "/api/v1/me/payouts", authorAccess, map[string]any{
		"coins": 100, "idempotency_key": "payout-req-3-" + suffix,
	})
	if res.status != 201 {
		t.Fatalf("create payout 3: %d %s", res.status, res.raw)
	}
	p3 := res.body["payout"].(map[string]any)
	if p3["rate_idr_per_coin"].(float64) != 150 ||
		p3["amount_idr"].(float64) != 15000 {
		t.Fatalf("new snapshot: %v", p3)
	}
	// Creator cancels pending -> coins return.
	p3ID := p3["id"].(string)
	res = do(t, "POST", "/api/v1/me/payouts/"+p3ID+"/cancel",
		authorAccess, map[string]any{})
	if res.status != 200 ||
		res.body["payout"].(map[string]any)["status"] != "cancelled" {
		t.Fatalf("cancel: %d %s", res.status, res.raw)
	}
}

func TestPayoutPlagiarismDebtBlocks(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	superAccess, _ := makeStaff(t, "super_admin")
	authorAccess, _, author := register(t, "author", "id")
	authorID := author["id"].(string)
	_, _, other := register(t, "author", "id")
	otherID := other["id"].(string)
	suffix := fmt.Sprintf("%d", time.Now().UnixNano()%100000000)
	verifyEmail(t, authorID)
	seedEarned(t, authorID, 600, 20, "payout-debt-seed-"+suffix)

	// Confirmed plagiarism case with 400-coin redirect debt. The
	// accused novel really earned 400 (chapter-linked revenue), so
	// the redirect sweep has something to claw.
	var novelID, chapterID string
	if err := testPool.QueryRow(context.Background(),
		`INSERT INTO novels (slug, title, author_id, genre, is_public)
		 VALUES ($1, 'Novel Utang', $2, 'romance', false) RETURNING id::text`,
		"novel-utang-"+suffix, authorID).Scan(&novelID); err != nil {
		t.Fatal(err)
	}
	if err := testPool.QueryRow(context.Background(),
		`INSERT INTO chapters (novel_id, number, title, body, is_published)
		 VALUES ($1, 1, 'Bab 1', 'isi', true) RETURNING id::text`,
		novelID).Scan(&chapterID); err != nil {
		t.Fatal(err)
	}
	if _, err := testPool.Exec(context.Background(),
		`INSERT INTO coin_ledger
		   (user_id, amount, kind, idempotency_key, balance_after,
		    ref_type, ref_id, metadata, paid_amount, free_amount,
		    paid_balance_after, free_balance_after, earned_amount,
		    earned_balance_after, created_at)
		 VALUES ($1, 400, 'revenue_share', $2, 1000, 'chapter', $3,
		         '{"role":"writer"}'::jsonb, 400, 0, 1000, 0, 400, 1000,
		         now() - interval '20 days')`,
		authorID, "payout-debt-novel-earned-"+suffix, chapterID); err != nil {
		t.Fatal(err)
	}
	if _, err := testPool.Exec(context.Background(),
		`UPDATE coin_balances SET balance = 1000, paid_balance = 1000,
		        earned_balance = 1000 WHERE user_id = $1`, authorID); err != nil {
		t.Fatal(err)
	}
	if _, err := testPool.Exec(context.Background(),
		`INSERT INTO plagiarism_cases
		   (source, status, accused_novel_id, accused_author_id,
		    original_author_id, decision_reason, decided_at,
		    earnings_total_coins, redirect_debt_coins)
		 VALUES ('claim', 'confirmed', $1, $2, $3, 'terbukti', now(), 400, 400)`,
		novelID, authorID, otherID); err != nil {
		t.Fatal(err)
	}

	// Available is reduced by the debt (1000 - 400 = 600) after the
	// pre-request sweep collects what it can. The sweep claws 400
	// from balance to the original author, clearing the debt, so
	// available becomes 600 either way.
	res := do(t, "GET", "/api/v1/me/payouts", authorAccess, nil)
	summary := res.body["summary"].(map[string]any)
	if summary["available_coins"].(float64) != 600 {
		t.Fatalf("available with debt: %v, want 600", summary)
	}
	res = do(t, "POST", "/api/v1/me/payouts", authorAccess, map[string]any{
		"coins": 700, "method": "DANA", "account_name": "Penulis Tes",
		"destination":     "081234567890",
		"idempotency_key": "payout-debt-req-" + suffix,
	})
	if res.status != 400 {
		t.Fatalf("payout above debt-reduced available: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/me/payouts", authorAccess, map[string]any{
		"coins": 600, "method": "DANA", "account_name": "Penulis Tes",
		"destination":     "081234567890",
		"idempotency_key": "payout-debt-req2-" + suffix,
	})
	if res.status != 201 {
		t.Fatalf("payout at available: %d %s", res.status, res.raw)
	}
	payoutID := res.body["payout"].(map[string]any)["id"].(string)
	// The sweep paid the original author earned coins.
	var otherEarned int64
	if err := testPool.QueryRow(context.Background(),
		`SELECT COALESCE(SUM(earned_amount),0) FROM coin_ledger
		  WHERE user_id = $1`, otherID).Scan(&otherEarned); err != nil {
		t.Fatal(err)
	}
	if otherEarned != 400 {
		t.Fatalf("original author earned from redirect = %d, want 400", otherEarned)
	}
	if res := do(t, "POST", "/api/v1/admin/payouts/"+payoutID+"/approve",
		superAccess, map[string]any{}); res.status != 200 {
		t.Fatalf("approve after debt cleared: %d %s", res.status, res.raw)
	}
}
