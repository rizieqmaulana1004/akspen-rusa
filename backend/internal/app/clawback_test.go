package app_test

// Chargeback clawback (000056) + login-to-read + reader
// throttle fairness + logout revocation + owner privacy.
// The stolen-card scenario: buy 700, unlock the alt author's
// chapter, chargeback — creator earned and platform fee are
// clawed, not left payoutable while the platform eats the loss.

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"
)

func buyPackageCoins(t *testing.T, access string, coins int) string {
	t.Helper()
	res := do(t, "GET", "/api/v1/coins/packages", "", nil)
	pkgs, _ := res.body["packages"].([]any)
	var pkgID string
	for _, p := range pkgs {
		m := p.(map[string]any)
		if int(m["coins"].(float64)) == coins {
			pkgID = m["id"].(string)
		}
	}
	if pkgID == "" {
		t.Fatalf("package %d not found: %s", coins, res.raw)
	}
	res = do(t, "POST", "/api/v1/coins/orders", access, map[string]any{
		"package_id":      pkgID,
		"idempotency_key": fmt.Sprintf("claw-test-%d", time.Now().UnixNano()),
	})
	if res.status != 201 {
		t.Fatalf("create order: %d %s", res.status, res.raw)
	}
	orderID := res.body["order_id"].(string)
	res = do(t, "POST", "/api/v1/coins/orders/"+orderID+"/sandbox-pay",
		access, map[string]any{})
	if res.status != 200 {
		t.Fatalf("sandbox pay: %d %s", res.status, res.raw)
	}
	return orderID
}

func makePricedChapter(t *testing.T, authorID string, cost int) (slug, chapterID string) {
	t.Helper()
	slug = fmt.Sprintf("claw-novel-%d", time.Now().UnixNano())
	ctx := context.Background()
	var novelID string
	if err := testPool.QueryRow(ctx,
		`INSERT INTO novels (slug, title, author_id, genre, is_public)
		 VALUES ($1, 'Tes Clawback', $2, 'romance', true)
		 RETURNING id::text`, slug, authorID).Scan(&novelID); err != nil {
		t.Fatal(err)
	}
	if err := testPool.QueryRow(ctx,
		`INSERT INTO chapters (novel_id, number, title, body, is_published,
		                       is_locked, unlock_cost_coins, word_count)
		 VALUES ($1, 1, 'Bab 1', 'isi bab rahasia', true, true, $2, 1000)
		 RETURNING id::text`, novelID, cost).Scan(&chapterID); err != nil {
		t.Fatal(err)
	}
	return slug, chapterID
}

func earnedOf(t *testing.T, userID string) int64 {
	t.Helper()
	var earned int64
	if err := testPool.QueryRow(context.Background(),
		`SELECT COALESCE(SUM(earned_amount),0) FROM coin_ledger
		  WHERE user_id = $1`, userID).Scan(&earned); err != nil {
		t.Fatal(err)
	}
	return earned
}

func ageAndVerify(t *testing.T, userID string) {
	t.Helper()
	if _, err := testPool.Exec(context.Background(),
		`UPDATE users SET email_verified_at = now(),
		        created_at = now() - interval '2 days' WHERE id = $1`,
		userID); err != nil {
		t.Fatal(err)
	}
}

func TestChargebackAfterUnlockClawsCreatorAndPlatform(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	ownerAccess, _ := makeStaff(t, "super_admin")
	authorAccess, _, author := register(t, "author", "id")
	buyerAccess, _, buyer := register(t, "reader", "id")
	authorID, buyerID := author["id"].(string), buyer["id"].(string)
	ageAndVerify(t, buyerID)
	verifyEmail(t, authorID)
	_, chapterID := makePricedChapter(t, authorID, 700)

	orderID := buyPackageCoins(t, buyerAccess, 700)
	res := do(t, "POST", "/api/v1/chapters/"+chapterID+"/unlock",
		buyerAccess, map[string]any{})
	if res.status != 200 {
		t.Fatalf("unlock: %d %s", res.status, res.raw)
	}
	if got := earnedOf(t, authorID); got != 490 {
		t.Fatalf("author earned before chargeback = %d, want 490", got)
	}

	// Chargeback (admin refund path): buyer paid bucket is empty,
	// creator earned + platform fee must be clawed instead.
	res = do(t, "POST", "/api/v1/admin/coin-orders/"+orderID+"/refund",
		ownerAccess, map[string]any{})
	if res.status != 200 || res.body["status"] != "refunded" {
		t.Fatalf("refund: %d %s", res.status, res.raw)
	}
	if got := earnedOf(t, authorID); got != 0 {
		t.Fatalf("author earned after chargeback = %d, want 0", got)
	}
	if got := balanceOf(t, authorID); got != 0 {
		t.Fatalf("author balance after chargeback = %d, want 0", got)
	}
	if got := balanceOf(t, buyerID); got != 0 {
		t.Fatalf("buyer balance after chargeback = %d, want 0", got)
	}
	var collected, debt int64
	if err := testPool.QueryRow(context.Background(),
		`SELECT COALESCE(SUM(collected_coins),0),
		        COALESCE(SUM(debt_coins),0)
		   FROM payment_clawback_allocations WHERE order_id = $1`,
		orderID).Scan(&collected, &debt); err != nil {
		t.Fatal(err)
	}
	if collected != 700 || debt != 0 {
		t.Fatalf("allocations collected/debt = %d/%d, want 700/0",
			collected, debt)
	}
	// Platform fee allocation collected too (210 of the 700).
	var platformCollected int64
	if err := testPool.QueryRow(context.Background(),
		`SELECT COALESCE(SUM(collected_coins),0)
		   FROM payment_clawback_allocations
		  WHERE order_id = $1 AND user_id = $2`,
		orderID, platformID).Scan(&platformCollected); err != nil {
		t.Fatal(err)
	}
	if platformCollected != 210 {
		t.Fatalf("platform collected = %d, want 210", platformCollected)
	}
	// Audit row exists; payout summary shows nothing available.
	var audits int
	if err := testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM admin_audit_log
		  WHERE action = 'coin_order.refund' AND target_id = $1`,
		orderID).Scan(&audits); err != nil || audits != 1 {
		t.Fatalf("refund audit rows = %d err=%v, want 1", audits, err)
	}
	res = do(t, "GET", "/api/v1/me/payouts", authorAccess, nil)
	summary := res.body["summary"].(map[string]any)
	if summary["earned_balance"].(float64) != 0 ||
		summary["available_coins"].(float64) != 0 {
		t.Fatalf("payout summary after clawback: %v", summary)
	}

	// Idempotent: refund again, nothing moves twice.
	var refundRows int
	_ = testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM coin_ledger
		  WHERE kind = 'refund' AND ref_id = $1`, orderID).Scan(&refundRows)
	res = do(t, "POST", "/api/v1/admin/coin-orders/"+orderID+"/refund",
		ownerAccess, map[string]any{})
	if res.status != 200 {
		t.Fatalf("refund replay: %d %s", res.status, res.raw)
	}
	var refundRowsAfter int
	_ = testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM coin_ledger
		  WHERE kind = 'refund' AND ref_id = $1`, orderID).Scan(&refundRowsAfter)
	if refundRowsAfter != refundRows {
		t.Fatalf("refund ledger rows %d -> %d on replay",
			refundRows, refundRowsAfter)
	}
}

func TestChargebackConsumesPendingPayoutHold(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	ownerAccess, _ := makeStaff(t, "super_admin")
	authorAccess, _, author := register(t, "author", "id")
	buyerAccess, _, buyer := register(t, "reader", "id")
	authorID, buyerID := author["id"].(string), buyer["id"].(string)
	ageAndVerify(t, buyerID)
	verifyEmail(t, authorID)
	_, chapterID := makePricedChapter(t, authorID, 700)
	orderID := buyPackageCoins(t, buyerAccess, 700)
	if res := do(t, "POST", "/api/v1/chapters/"+chapterID+"/unlock",
		buyerAccess, map[string]any{}); res.status != 200 {
		t.Fatalf("unlock: %d %s", res.status, res.raw)
	}
	// Mature the revenue + top up earned so a 500 payout can pend.
	if _, err := testPool.Exec(context.Background(),
		`UPDATE coin_ledger SET created_at = now() - interval '20 days'
		  WHERE user_id = $1 AND kind = 'revenue_share'`, authorID); err != nil {
		t.Fatal(err)
	}
	seedEarned(t, authorID, 100, 20,
		fmt.Sprintf("claw-payout-seed-%d", time.Now().UnixNano()))
	res := do(t, "POST", "/api/v1/me/payouts", authorAccess, map[string]any{
		"coins": 500, "method": "BCA", "account_name": "Penulis Tes",
		"destination":     "1234567890",
		"idempotency_key": fmt.Sprintf("claw-payout-%d", time.Now().UnixNano()),
	})
	if res.status != 201 {
		t.Fatalf("create payout: %d %s", res.status, res.raw)
	}
	payoutID := res.body["payout"].(map[string]any)["id"].(string)

	// Chargeback: author balance earned 90 + payout hold 500;
	// claw 490 = 90 balance + 400 of the hold. Payout shrinks to
	// 100 coins / Rp20.000 and stays pending, debt zero.
	res = do(t, "POST", "/api/v1/admin/coin-orders/"+orderID+"/refund",
		ownerAccess, map[string]any{})
	if res.status != 200 {
		t.Fatalf("refund: %d %s", res.status, res.raw)
	}
	var coinsAmt, amountIDR int64
	var status string
	if err := testPool.QueryRow(context.Background(),
		`SELECT coins, amount_idr, status FROM payout_requests
		  WHERE id = $1`, payoutID).Scan(&coinsAmt, &amountIDR, &status); err != nil {
		t.Fatal(err)
	}
	if coinsAmt != 100 || amountIDR != 20000 || status != "pending" {
		t.Fatalf("payout after clawback = %d coins Rp%d %s, want 100/20000/pending",
			coinsAmt, amountIDR, status)
	}
	if got := earnedOf(t, authorID); got != 0 {
		t.Fatalf("author earned = %d, want 0 (100 held, clawed 490 of 590)",
			got)
	}
	// Reduced payout can still be approved for the reduced amount.
	res = do(t, "POST", "/api/v1/admin/payouts/"+payoutID+"/approve",
		ownerAccess, map[string]any{})
	if res.status != 200 {
		t.Fatalf("approve reduced payout: %d %s", res.status, res.raw)
	}
}

func TestChargebackDebtBlocksPayoutUntilSwept(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	ownerAccess, _ := makeStaff(t, "super_admin")
	authorAccess, _, author := register(t, "author", "id")
	buyerAccess, _, buyer := register(t, "reader", "id")
	_, _, other := register(t, "author", "id")
	authorID, buyerID := author["id"].(string), buyer["id"].(string)
	ageAndVerify(t, buyerID)
	ageAndVerify(t, authorID)
	_, chapterID := makePricedChapter(t, authorID, 700)
	orderID := buyPackageCoins(t, buyerAccess, 700)
	if res := do(t, "POST", "/api/v1/chapters/"+chapterID+"/unlock",
		buyerAccess, map[string]any{}); res.status != 200 {
		t.Fatalf("unlock: %d %s", res.status, res.raw)
	}
	// Author spends the earned coins onward (unlock alt chapter):
	// balance earned drops to 0, chargeback can only record debt.
	_, otherChapterID := makePricedChapter(t, other["id"].(string), 490)
	if res := do(t, "POST", "/api/v1/chapters/"+otherChapterID+"/unlock",
		authorAccess, map[string]any{}); res.status != 200 {
		t.Fatalf("author spend earned: %d %s", res.status, res.raw)
	}
	res := do(t, "POST", "/api/v1/admin/coin-orders/"+orderID+"/refund",
		ownerAccess, map[string]any{})
	if res.status != 409 || res.body["error"] != "chargeback_debt" ||
		res.body["status"] != "refunded" {
		t.Fatalf("refund with debt: %d %s, want 409 chargeback_debt/refunded",
			res.status, res.raw)
	}
	// Summary exposes the debt; payout is reduced/blocked by it.
	res = do(t, "GET", "/api/v1/me/payouts", authorAccess, nil)
	summary := res.body["summary"].(map[string]any)
	if summary["chargeback_debt_coins"].(float64) != 490 {
		t.Fatalf("summary chargeback debt: %v", summary)
	}
	seedEarned(t, authorID, 600, 20,
		fmt.Sprintf("claw-debt-seed-%d", time.Now().UnixNano()))
	res = do(t, "POST", "/api/v1/me/payouts", authorAccess, map[string]any{
		"coins": 500, "method": "BCA", "account_name": "Penulis Tes",
		"destination":     "1234567890",
		"idempotency_key": fmt.Sprintf("claw-debt-pay-%d", time.Now().UnixNano()),
	})
	// Sweep collects 490 of the 600 first: only 110 left, below the
	// requested 500 — specific insufficient_earned, debt cleared.
	if res.status != 400 || res.body["error"] != "insufficient_earned" {
		t.Fatalf("payout after debt sweep: %d %s", res.status, res.raw)
	}
	if !strings.Contains(res.raw, "chargeback_debt_coins") {
		t.Fatalf("insufficient_earned lacks chargeback field: %s", res.raw)
	}
	// The creator panel renders the exact shortfall from these
	// numbers (re-audit HP 91a1212): requested 500, and
	// shortfall = requested - available (the swept remainder is
	// still inside its hold window, so available is below 110).
	available, _ := res.body["available_coins"].(float64)
	if res.body["requested_coins"].(float64) != 500 ||
		res.body["shortfall_coins"].(float64) != 500-available {
		t.Fatalf("insufficient_earned numbers: %s, want requested 500 shortfall 500-available",
			res.raw)
	}
	var debt int64
	_ = testPool.QueryRow(context.Background(),
		`SELECT COALESCE(SUM(debt_coins),0)
		   FROM payment_clawback_allocations WHERE user_id = $1`,
		authorID).Scan(&debt)
	if debt != 0 {
		t.Fatalf("debt after sweep = %d, want 0", debt)
	}
	// Below-minimum is its own specific code, not invalid_body.
	res = do(t, "POST", "/api/v1/me/payouts", authorAccess, map[string]any{
		"coins": 0, "method": "BCA", "account_name": "Penulis Tes",
		"destination": "1234567890",
	})
	if res.status != 400 || res.body["error"] != "below_minimum" {
		t.Fatalf("zero payout: %d %s, want below_minimum", res.status, res.raw)
	}
	if strings.Contains(res.raw, "Terjadi kesalahan") {
		t.Fatalf("below_minimum message is generic: %s", res.raw)
	}
	// below_minimum carries requested/min/shortfall so the panel
	// can say how many more coins are needed, in ID and EN.
	minCoins, _ := res.body["min_coins"].(float64)
	if res.body["requested_coins"].(float64) != 0 || minCoins <= 0 ||
		res.body["shortfall_coins"].(float64) != minCoins {
		t.Fatalf("below_minimum numbers: %s, want requested 0 shortfall = min", res.raw)
	}
}

func TestChargebackFreezesUndrawnEscrowPool(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	ownerAccess, _ := makeStaff(t, "super_admin")
	authorAccess, _, author := register(t, "author", "id")
	translatorAccess, _, translator := register(t, "reader", "en")
	authorID := author["id"].(string)
	ageAndVerify(t, authorID)
	slug := makeNovel(t, authorAccess, []int{1000}, []bool{false})
	orderID := buyPackageCoins(t, authorAccess, 700)
	job := postJob(t, authorAccess, map[string]any{
		"novel_slug": slug, "type": "translation", "scheme": "bidding",
		"target_language": "en", "chapters_count": 1,
		"description": "translate please",
	})
	setCapability(t, translatorAccess, "translator")
	contract := bidAndAccept(t, authorAccess, translatorAccess,
		job["id"].(string), map[string]any{
			"price_per_1000_words": 700, "message": "I can do it"})
	contractID := contract["id"].(string)
	if got := balanceOf(t, authorID); got != 0 {
		t.Fatalf("author balance after escrow hold = %d, want 0", got)
	}
	// Chargeback before release: pool frozen, escrow_refunded
	// grows to the full hold, worker gets nothing, debt zero.
	res := do(t, "POST", "/api/v1/admin/coin-orders/"+orderID+"/refund",
		ownerAccess, map[string]any{})
	if res.status != 200 {
		t.Fatalf("refund: %d %s", res.status, res.raw)
	}
	var refunded, released int64
	if err := testPool.QueryRow(context.Background(),
		`SELECT escrow_refunded, escrow_released FROM contracts
		  WHERE id = $1`, contractID).Scan(&refunded, &released); err != nil {
		t.Fatal(err)
	}
	if refunded != 700 || released != 0 {
		t.Fatalf("escrow refunded/released = %d/%d, want 700/0",
			refunded, released)
	}
	if got := balanceOf(t, translator["id"].(string)); got != 0 {
		t.Fatalf("translator balance = %d, want 0", got)
	}
	if got := balanceOf(t, authorID); got != 0 {
		t.Fatalf("author balance after pool claw = %d, want 0", got)
	}
}

func TestReadingRequiresLoginFreeAndLocked(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	_, _, author := register(t, "author", "id")
	slug := fmt.Sprintf("guest-novel-%d", time.Now().UnixNano())
	ctx := context.Background()
	var novelID string
	if err := testPool.QueryRow(ctx,
		`INSERT INTO novels (slug, title, author_id, genre, is_public)
		 VALUES ($1, 'Tes Tamu', $2, 'romance', true) RETURNING id::text`,
		slug, author["id"]).Scan(&novelID); err != nil {
		t.Fatal(err)
	}
	for _, ch := range []struct {
		number int
		body   string
		locked bool
		cost   int
	}{
		{1, "isi bab gratis untuk tamu", false, 0},
		{2, "isi bab terkunci rahasia", true, 10},
	} {
		if _, err := testPool.Exec(ctx,
			`INSERT INTO chapters (novel_id, number, title, body,
			                       is_published, is_locked,
			                       unlock_cost_coins, word_count)
			 VALUES ($1,$2,'Bab',$3,true,$4,$5,1000)`,
			novelID, ch.number, ch.body, ch.locked, ch.cost); err != nil {
			t.Fatal(err)
		}
	}
	// Final rule: reading requires login. Anonymous free AND
	// locked chapters get a clean 401 with zero content.
	for _, n := range []string{"1", "2"} {
		res := do(t, "GET", "/api/v1/novels/"+slug+"/chapters/"+n, "", nil)
		if res.status != 401 ||
			strings.Contains(res.raw, "isi bab") ||
			strings.Contains(res.raw, "rahasia") ||
			strings.Contains(res.raw, "chunks") {
			t.Fatalf("guest chapter %s: %d %s, want clean 401",
				n, res.status, res.raw)
		}
	}
	// Logged-in reader: free chapter 200, locked 403 no leak.
	readerAccess, _, _ := register(t, "reader", "id")
	res := do(t, "GET", "/api/v1/novels/"+slug+"/chapters/1",
		readerAccess, nil)
	if res.status != 200 || !strings.Contains(res.raw, "isi bab gratis") {
		t.Fatalf("reader free chapter: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/novels/"+slug+"/chapters/2",
		readerAccess, nil)
	if res.status != 403 || res.body["error"] != "chapter_locked" ||
		strings.Contains(res.raw, "rahasia") ||
		strings.Contains(res.raw, "chunks") {
		t.Fatalf("reader locked chapter: %d %s", res.status, res.raw)
	}
	// Guest account actions stay refused.
	var chapterID string
	_ = testPool.QueryRow(ctx,
		`SELECT id::text FROM chapters WHERE novel_id = $1 AND number = 2`,
		novelID).Scan(&chapterID)
	for _, tc := range []struct{ path string }{
		{"/api/v1/chapters/" + chapterID + "/unlock"},
		{"/api/v1/reading/heartbeat"},
		{"/api/v1/reading/progress"},
		{"/api/v1/reading/complete"},
	} {
		res = do(t, "POST", tc.path, "", map[string]any{
			"chapter_id": chapterID,
		})
		if res.status != 401 {
			t.Fatalf("guest POST %s: %d %s, want 401", tc.path, res.status, res.raw)
		}
	}
	// Staff read chapter content like members.
	staffAccess, _ := makeStaff(t, "admin")
	res = do(t, "GET", "/api/v1/novels/"+slug+"/chapters/1", staffAccess, nil)
	if res.status != 200 {
		t.Fatalf("staff chapter content: %d %s, want 200", res.status, res.raw)
	}
}

func TestLogoutRevokesAccessTokenImmediately(t *testing.T) {
	setup(t)
	access, refresh, _ := register(t, "reader", "id")
	if res := do(t, "GET", "/api/v1/me", access, nil); res.status != 200 {
		t.Fatalf("me before logout: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/auth/logout", "", map[string]any{
		"refresh_token": refresh,
	}); res.status != 204 {
		t.Fatalf("logout: %d %s", res.status, res.raw)
	}
	// Old access token dies now, not at its 15-minute expiry.
	if res := do(t, "GET", "/api/v1/me", access, nil); res.status != 401 {
		t.Fatalf("me after logout with old access: %d %s, want 401",
			res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/auth/refresh", "", map[string]any{
		"refresh_token": refresh,
	}); res.status != 401 {
		t.Fatalf("refresh after logout: %d, want 401", res.status)
	}
	// A second session (other family) is unaffected.
	access2, refresh2, _ := register(t, "reader", "id")
	if res := do(t, "POST", "/api/v1/auth/logout", access2, map[string]any{
		"refresh_token": refresh2,
	}); res.status != 204 {
		t.Fatalf("logout 2: %d", res.status)
	}
	if res := do(t, "GET", "/api/v1/me", access2, nil); res.status != 401 {
		t.Fatalf("me after logout 2: %d, want 401", res.status)
	}
}

func TestAdminCannotSeeOwnerBalanceOrSessions(t *testing.T) {
	setup(t)
	employeeAccess, _ := makeStaff(t, "admin")
	ownerAccess, ownerID := makeStaff(t, "super_admin")
	// Employee keeps dynamic powers but not owner balance/sessions.
	res := do(t, "GET", "/api/v1/admin/users/"+ownerID, employeeAccess, nil)
	if res.status != 200 {
		t.Fatalf("employee owner detail: %d %s", res.status, res.raw)
	}
	for _, key := range []string{
		"coin_balance", "paid_balance", "free_balance",
		"active_sessions", "sessions", "last_session_at",
	} {
		if strings.Contains(res.raw, `"`+key+`"`) {
			t.Fatalf("employee sees owner %s: %s", key, res.raw)
		}
	}
	if !strings.Contains(res.raw, "owner_details_hidden") {
		t.Fatalf("owner_details_hidden flag missing: %s", res.raw)
	}
	// Owner sees everything; employee detail of a reader is intact.
	res = do(t, "GET", "/api/v1/admin/users/"+ownerID, ownerAccess, nil)
	if res.status != 200 || !strings.Contains(res.raw, "coin_balance") ||
		!strings.Contains(res.raw, "active_sessions") {
		t.Fatalf("owner self detail: %d %s", res.status, res.raw)
	}
	_, _, reader := register(t, "reader", "id")
	res = do(t, "GET", "/api/v1/admin/users/"+reader["id"].(string),
		employeeAccess, nil)
	if res.status != 200 || !strings.Contains(res.raw, "coin_balance") ||
		!strings.Contains(res.raw, "active_sessions") {
		t.Fatalf("employee reader detail: %d %s", res.status, res.raw)
	}
}
