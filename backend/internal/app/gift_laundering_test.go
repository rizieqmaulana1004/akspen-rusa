package app_test

import (
	"context"
	"fmt"
	"testing"
	"time"
)

// Tukar gift A<->B tidak menghasilkan earned bisa ditarik:
// gift kedua distrip earned-nya, gift pertama tertahan review
// di summary payout (available 0 untuk keduanya).
func TestReciprocalGiftNotWithdrawable(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	aAccess, _, a := register(t, "author", "id")
	bAccess, _, b := register(t, "author", "id")
	ctx := context.Background()
	seedPaid := func(userID string, coins int64) {
		key := fmt.Sprintf("seed-purchase-%s-%d", userID, time.Now().UnixNano())
		if _, err := testPool.Exec(ctx,
			`INSERT INTO coin_ledger
			   (user_id, amount, kind, idempotency_key, balance_after,
			    paid_amount, free_amount, paid_balance_after,
			    free_balance_after, earned_amount, earned_balance_after)
			 VALUES ($1,$2,'purchase',$3,$2,$2,0,$2,0,0,0)`,
			userID, coins, key); err != nil {
			t.Fatalf("seed paid: %v", err)
		}
		if _, err := testPool.Exec(ctx,
			`INSERT INTO coin_balances (user_id, balance, paid_balance, free_balance, earned_balance)
			 VALUES ($1,$2,$2,0,0)
			 ON CONFLICT (user_id) DO UPDATE SET balance=$2, paid_balance=$2`,
			userID, coins); err != nil {
			t.Fatalf("seed balance: %v", err)
		}
	}
	seedPaid(a["id"].(string), 1000)
	seedPaid(b["id"].(string), 1000)

	gift := func(access, toID, key string) {
		res := do(t, "POST", "/api/v1/coins/gift", access, map[string]any{
			"author_id": toID, "amount": 100, "idempotency_key": key,
		})
		if res.status != 200 || res.body["granted"] != true {
			t.Fatalf("gift: %d %s", res.status, res.raw)
		}
	}
	gift(aAccess, b["id"].(string), fmt.Sprintf("ab-%d", time.Now().UnixNano()))
	gift(bAccess, a["id"].(string), fmt.Sprintf("ba-%d", time.Now().UnixNano()))

	for name, access := range map[string]string{"A": aAccess, "B": bAccess} {
		res := do(t, "GET", "/api/v1/me/payouts", access, nil)
		if res.status != 200 {
			t.Fatalf("%s payouts: %d %s", name, res.status, res.raw)
		}
		summary, _ := res.body["summary"].(map[string]any)
		if summary["available_coins"] != float64(0) {
			t.Fatalf("%s available = %v, want 0 (summary %v)", name, summary["available_coins"], summary)
		}
	}
	// B's first-gift earned is held for review, not withdrawable.
	res := do(t, "GET", "/api/v1/me/payouts", bAccess, nil)
	summary, _ := res.body["summary"].(map[string]any)
	if summary["pending_review_coins"] != float64(100) {
		t.Fatalf("B pending_review = %v, want 100", summary["pending_review_coins"])
	}
}
