package app_test

import (
	"context"
	"fmt"
	"net/http"
	"testing"
	"time"
)

// Langganan VO membayar penulis asli sesuai persen lisensi adaptasi
// audiobook di katalog VO. Katalog fixture: penulis A 3 bab terbit
// lisensi 20%, penulis B 1 bab terbit lisensi 10%; harga 1000 ->
// A 150, B 25, platform 300, VO sisa 525.
func TestVOSubscriptionPaysOriginalAuthorsByLicense(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	ctx := context.Background()
	buyerToken, _, buyer := register(t, "reader", "id")
	_, _, authorA := register(t, "author", "id")
	_, _, authorB := register(t, "author", "id")
	_, _, vo := register(t, "author", "id")
	buyerID, _ := buyer["id"].(string)
	authorAID, _ := authorA["id"].(string)
	authorBID, _ := authorB["id"].(string)
	voID, _ := vo["id"].(string)
	voUsername, _ := vo["username"].(string)
	if buyerID == "" || authorAID == "" || authorBID == "" ||
		voID == "" || voUsername == "" {
		t.Fatalf("fixture users incomplete: %v %v %v %v",
			buyer, authorA, authorB, vo)
	}

	stamp := time.Now().UnixNano()
	fixtures := []struct {
		authorID string
		share    int
		chapters int
	}{
		{authorAID, 20, 3},
		{authorBID, 10, 1},
	}
	for i, fixture := range fixtures {
		var novelID, adaptationID string
		slug := fmt.Sprintf("vo-sub-source-%d-%d", stamp, i)
		if err := testPool.QueryRow(ctx,
			`INSERT INTO novels (slug, title, author_id, genre, is_public)
			 VALUES ($1, 'Novel Sumber Langganan', $2, 'fantasy', TRUE)
			 RETURNING id::text`, slug, fixture.authorID).
			Scan(&novelID); err != nil {
			t.Fatalf("insert novel: %v", err)
		}
		if err := testPool.QueryRow(ctx,
			`INSERT INTO adaptations
			   (source_novel_id, creator_id, kind, title, status,
			    author_share_percent, platform_percent)
			 VALUES ($1, $2, 'audiobook', 'Audiobook Langganan',
			         'published', $3, 30)
			 RETURNING id::text`, novelID, voID, fixture.share).
			Scan(&adaptationID); err != nil {
			t.Fatalf("insert adaptation: %v", err)
		}
		for chapter := 1; chapter <= fixture.chapters; chapter++ {
			if _, err := testPool.Exec(ctx,
				`INSERT INTO adaptation_chapters
				   (adaptation_id, number, title, audio_url,
				    price_coins, is_published)
				 VALUES ($1, $2, 'Bab Audio', '/uploads/audio/x.mp3',
				         10, TRUE)`, adaptationID, chapter); err != nil {
				t.Fatalf("insert adaptation chapter: %v", err)
			}
		}
	}
	if _, err := testPool.Exec(ctx,
		`INSERT INTO vo_subscription_plans
		   (vo_id, price_coins, duration_days, enabled)
		 VALUES ($1, 1000, 30, TRUE)`, voID); err != nil {
		t.Fatalf("insert VO plan: %v", err)
	}
	if _, err := testPool.Exec(ctx,
		`INSERT INTO coin_balances (user_id, balance, paid_balance)
		 VALUES ($1, 1000, 1000)
		 ON CONFLICT (user_id) DO UPDATE
		   SET balance = 1000, paid_balance = 1000`, buyerID); err != nil {
		t.Fatalf("fund buyer: %v", err)
	}

	res := do(t, "POST", "/api/v1/users/"+voUsername+"/vo-subscribe",
		buyerToken, map[string]any{
			"idempotency_key": fmt.Sprintf("vo-sub-%d", stamp),
		})
	if res.status != http.StatusOK || res.body["charged"] != true {
		t.Fatalf("subscribe VO: %d %s", res.status, res.raw)
	}

	balance := func(userID string) int64 {
		t.Helper()
		var amount int64
		if err := testPool.QueryRow(ctx,
			`SELECT COALESCE((SELECT balance FROM coin_balances
			                   WHERE user_id = $1), 0)`, userID).
			Scan(&amount); err != nil {
			t.Fatalf("read balance %s: %v", userID, err)
		}
		return amount
	}
	if got := balance(buyerID); got != 0 {
		t.Fatalf("buyer balance = %d, want 0", got)
	}
	if got := balance(authorAID); got != 150 {
		t.Fatalf("author A balance = %d, want 150", got)
	}
	if got := balance(authorBID); got != 25 {
		t.Fatalf("author B balance = %d, want 25", got)
	}
	if got := balance(voID); got != 525 {
		t.Fatalf("VO balance = %d, want 525", got)
	}
	var platformAmount int64
	if err := testPool.QueryRow(ctx,
		`SELECT COALESCE(SUM(amount), 0) FROM coin_ledger
		  WHERE ref_type = 'vo_subscription'
		    AND kind = 'platform_fee'
		    AND metadata->>'vo_id' = $1`, voID).
		Scan(&platformAmount); err != nil {
		t.Fatalf("read platform ledger: %v", err)
	}
	if platformAmount != 300 {
		t.Fatalf("platform ledger = %d, want 300", platformAmount)
	}
}
