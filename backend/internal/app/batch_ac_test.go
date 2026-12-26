package app_test

// Batch A+C integration tests: admin endpoint permissions (000042
// endpoints + owner-only coin events), sandbox order paid/free
// split, one-path check-in, staff event-claim ban, takedown/restore
// visibility, and heartbeat-only reading proof for events.

import (
	"context"
	"fmt"
	"testing"
	"time"
)

func TestAdminEndpointPermissionsBatchAC(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	readerAccess, _, _ := register(t, "reader", "id")
	employeeAccess, _ := makeStaff(t, "admin")
	ownerAccess, _ := makeStaff(t, "super_admin")

	reads := []string{
		"/api/v1/admin/dashboard",
		"/api/v1/admin/coin-events",
		"/api/v1/admin/novels",
		"/api/v1/admin/comments",
	}
	for _, path := range reads {
		if res := do(t, "GET", path, readerAccess, nil); res.status != 403 {
			t.Errorf("reader GET %s: %d, want 403", path, res.status)
		}
		if res := do(t, "GET", path, employeeAccess, nil); res.status != 200 {
			t.Errorf("employee GET %s: %d %s, want 200", path, res.status, res.raw)
		}
		if res := do(t, "GET", path, ownerAccess, nil); res.status != 200 {
			t.Errorf("owner GET %s: %d %s, want 200", path, res.status, res.raw)
		}
	}
	// Owner-only: order list (revenue), full ledger trail and
	// balance-touching refund.
	if res := do(t, "GET", "/api/v1/admin/coin-orders", employeeAccess, nil); res.status != 403 {
		t.Errorf("employee coin-orders: %d, want 403", res.status)
	}
	if res := do(t, "GET", "/api/v1/admin/coin-orders", ownerAccess, nil); res.status != 200 {
		t.Errorf("owner coin-orders: %d %s, want 200", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/admin/coin-ledger", employeeAccess, nil); res.status != 403 {
		t.Errorf("employee ledger: %d, want 403", res.status)
	}
	if res := do(t, "GET", "/api/v1/admin/coin-ledger", ownerAccess, nil); res.status != 200 {
		t.Errorf("owner ledger: %d %s, want 200", res.status, res.raw)
	}
	fakeID := "00000000-0000-4000-8000-000000000099"
	if res := do(t, "POST", "/api/v1/admin/coin-orders/"+fakeID+"/refund",
		employeeAccess, map[string]any{}); res.status != 403 {
		t.Errorf("employee refund: %d, want 403", res.status)
	}

	// Coin events mint coins: create/patch are owner-only and the
	// reward is capped.
	eventBody := func(reward int) map[string]any {
		return map[string]any{
			"title_id": "Event Tes", "event_type": "checkin_days",
			"target": 1, "reward_coins": reward,
			"starts_at": time.Now().Add(-time.Hour).Format(time.RFC3339),
			"ends_at":   time.Now().Add(24 * time.Hour).Format(time.RFC3339),
		}
	}
	if res := do(t, "POST", "/api/v1/admin/coin-events", employeeAccess,
		eventBody(10)); res.status != 403 {
		t.Errorf("employee create event: %d, want 403", res.status)
	}
	if res := do(t, "POST", "/api/v1/admin/coin-events", ownerAccess,
		eventBody(1001)); res.status != 400 {
		t.Errorf("owner create over-cap event: %d %s, want 400", res.status, res.raw)
	}
	res := do(t, "POST", "/api/v1/admin/coin-events", ownerAccess, eventBody(10))
	if res.status != 201 {
		t.Fatalf("owner create event: %d %s", res.status, res.raw)
	}
	ev, _ := res.body["event"].(map[string]any)
	evID, _ := ev["id"].(string)
	if res := do(t, "PATCH", "/api/v1/admin/coin-events/"+evID,
		employeeAccess, map[string]any{"reward_coins": 20}); res.status != 403 {
		t.Errorf("employee patch event: %d, want 403", res.status)
	}
	// Staff may not claim events (self-dealing with minted coins).
	for name, tok := range map[string]string{
		"employee": employeeAccess, "owner": ownerAccess} {
		if res := do(t, "POST", "/api/v1/coins/events/"+evID+"/claim",
			tok, map[string]any{}); res.status != 403 {
			t.Errorf("%s claim event: %d %s, want 403", name, res.status, res.raw)
		}
	}
	// A reader who checked in today can claim; reward is free coins.
	if res := do(t, "POST", "/api/v1/coins/check-in", readerAccess,
		map[string]any{}); res.status != 200 {
		t.Fatalf("reader check-in: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/coins/events/"+evID+"/claim",
		readerAccess, map[string]any{})
	if res.status != 200 || res.body["reward_coins"] != float64(10) {
		t.Fatalf("reader claim event: %d %s", res.status, res.raw)
	}
	if res.body["free_balance"] != float64(20) || res.body["paid_balance"] != float64(0) {
		t.Errorf("claim split: %s, want paid 0 free 20", res.raw)
	}
}

func TestSandboxOrderPaidFreeSplit(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	access, _, reader := register(t, "reader", "id")
	// Free coins first: check-in +10 free.
	do(t, "POST", "/api/v1/coins/check-in", access, map[string]any{})

	res := do(t, "GET", "/api/v1/coins/packages", "", nil)
	if res.status != 200 || res.body["provider"] != "sandbox" ||
		res.body["payments_enabled"] != true {
		t.Fatalf("packages: %d %s", res.status, res.raw)
	}
	pkgs, _ := res.body["packages"].([]any)
	if len(pkgs) == 0 {
		t.Fatal("no coin packages seeded")
	}
	pkg, _ := pkgs[0].(map[string]any)
	pkgID, _ := pkg["id"].(string)
	coins, _ := pkg["coins"].(float64)

	key := fmt.Sprintf("batch-ac-%d", time.Now().UnixNano())
	res = do(t, "POST", "/api/v1/coins/orders", access, map[string]any{
		"package_id": pkgID, "idempotency_key": key,
	})
	if res.status != 201 {
		t.Fatalf("create order: %d %s", res.status, res.raw)
	}
	orderID, _ := res.body["order_id"].(string)
	// Idempotent replay returns the same order, not a second one.
	res = do(t, "POST", "/api/v1/coins/orders", access, map[string]any{
		"package_id": pkgID, "idempotency_key": key,
	})
	if res.status != 200 || res.body["order_id"] != orderID {
		t.Fatalf("order replay: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/coins/orders/"+orderID+"/sandbox-pay",
		access, map[string]any{})
	if res.status != 200 || res.body["granted"] != true {
		t.Fatalf("sandbox-pay: %d %s", res.status, res.raw)
	}
	if res.body["paid_balance"] != coins || res.body["free_balance"] != float64(10) {
		t.Errorf("sandbox-pay split: %s, want paid %v free 10", res.raw, coins)
	}
	res = do(t, "GET", "/api/v1/me/coins", access, nil)
	if res.body["paid_balance"] != coins || res.body["free_balance"] != float64(10) ||
		res.body["balance"] != coins+10 {
		t.Errorf("me/coins split: %s", res.raw)
	}

	// Unlock spends free coins first: cost 10 eats the free
	// bucket, paid stays whole for a possible refund clawback.
	ctx := context.Background()
	if _, err := testPool.Exec(ctx,
		`UPDATE users SET email_verified_at = now(),
		        created_at = now() - interval '2 days' WHERE id = $1`,
		reader["id"]); err != nil {
		t.Fatal(err)
	}
	_, _, author := register(t, "author", "id")
	slug := fmt.Sprintf("split-unlock-%d", time.Now().UnixNano())
	var novelID, chapterID string
	if err := testPool.QueryRow(ctx,
		`INSERT INTO novels (slug, title, author_id, genre, is_public)
		 VALUES ($1, 'Tes Split', $2, 'romance', true) RETURNING id::text`,
		slug, author["id"]).Scan(&novelID); err != nil {
		t.Fatal(err)
	}
	if err := testPool.QueryRow(ctx,
		`INSERT INTO chapters (novel_id, number, title, body, is_published,
		                       is_locked, unlock_cost_coins)
		 VALUES ($1, 1, 'Bab 1', 'isi', true, true, 10) RETURNING id::text`,
		novelID).Scan(&chapterID); err != nil {
		t.Fatal(err)
	}
	res = do(t, "POST", "/api/v1/chapters/"+chapterID+"/unlock", access,
		map[string]any{})
	if res.status != 200 || res.body["free_balance"] != float64(0) ||
		res.body["paid_balance"] != coins {
		t.Fatalf("unlock free-first: %d %s", res.status, res.raw)
	}

	// Owner refund claws the paid bucket back to zero.
	ownerAccess, _ := makeStaff(t, "super_admin")
	res = do(t, "POST", "/api/v1/admin/coin-orders/"+orderID+"/refund",
		ownerAccess, map[string]any{})
	if res.status != 200 || res.body["status"] != "refunded" {
		t.Fatalf("admin refund: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/me/coins", access, nil)
	if res.body["balance"] != float64(0) || res.body["paid_balance"] != float64(0) {
		t.Errorf("balance after refund: %s, want 0", res.raw)
	}
}

func TestCheckInOnePathNoDouble(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	access, _, _ := register(t, "reader", "id")
	res := do(t, "POST", "/api/v1/coins/check-in", access, map[string]any{})
	if res.status != 200 || res.body["granted"] != true {
		t.Fatalf("legacy check-in: %d %s", res.status, res.raw)
	}
	// The streak endpoint is the same path: already checked in.
	res = do(t, "POST", "/api/v1/me/streak/check-in", access, map[string]any{})
	if res.status != 200 || res.body["already_checked_in"] != true ||
		res.body["checkin_coins"] != float64(0) {
		t.Fatalf("streak check-in after legacy: %d %s", res.status, res.raw)
	}
	// Timezone hopping east must not mint a second grant today.
	res = do(t, "POST", "/api/v1/me/streak/check-in", access,
		map[string]any{"timezone": "Pacific/Kiritimati"})
	if res.body["checkin_coins"] != float64(0) {
		t.Fatalf("timezone hop check-in: %s", res.raw)
	}
	res = do(t, "GET", "/api/v1/me/coins", access, nil)
	if res.body["balance"] != float64(10) || res.body["checked_in_today"] != true {
		t.Errorf("balance after check-ins: %s, want 10/true", res.raw)
	}
}

func TestTakedownRestoreKeepsPrivate(t *testing.T) {
	setup(t)
	ctx := context.Background()
	ownerAccess, _ := makeStaff(t, "super_admin")
	_, _, author := register(t, "author", "id")
	for _, tc := range []struct {
		public bool
	}{
		{false}, {true},
	} {
		slug := fmt.Sprintf("takedown-%v-%d", tc.public, time.Now().UnixNano())
		if _, err := testPool.Exec(ctx,
			`INSERT INTO novels (slug, title, author_id, genre, is_public)
			 VALUES ($1, 'Tes Takedown', $2, 'romance', $3)`,
			slug, author["id"], tc.public); err != nil {
			t.Fatal(err)
		}
		res := do(t, "POST", "/api/v1/admin/novels/"+slug+"/takedown",
			ownerAccess, map[string]any{"reason": "tes"})
		if res.status != 200 || res.body["is_public"] != false {
			t.Fatalf("takedown public=%v: %d %s", tc.public, res.status, res.raw)
		}
		res = do(t, "POST", "/api/v1/admin/novels/"+slug+"/restore",
			ownerAccess, map[string]any{})
		if res.status != 200 || res.body["is_public"] != tc.public {
			t.Fatalf("restore public=%v: %d %s, want is_public=%v",
				tc.public, res.status, res.raw, tc.public)
		}
		var isPublic bool
		var takedownAt any
		if err := testPool.QueryRow(ctx,
			`SELECT is_public, takedown_at FROM novels WHERE slug = $1`,
			slug).Scan(&isPublic, &takedownAt); err != nil {
			t.Fatal(err)
		}
		if isPublic != tc.public || takedownAt != nil {
			t.Errorf("restored novel public=%v takedown=%v, want %v/nil",
				isPublic, takedownAt, tc.public)
		}
	}
}

func TestEventReadingProofIgnoresPercentAndLocked(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	ctx := context.Background()
	ownerAccess, _ := makeStaff(t, "super_admin")
	readerAccess, _, reader := register(t, "reader", "id")
	_, _, author := register(t, "author", "id")
	slug := fmt.Sprintf("proof-%d", time.Now().UnixNano())
	var novelID, freeChapterID, lockedChapterID string
	if err := testPool.QueryRow(ctx,
		`INSERT INTO novels (slug, title, author_id, genre, is_public)
		 VALUES ($1, 'Tes Bukti', $2, 'romance', true) RETURNING id::text`,
		slug, author["id"]).Scan(&novelID); err != nil {
		t.Fatal(err)
	}
	if err := testPool.QueryRow(ctx,
		`INSERT INTO chapters (novel_id, number, title, body, is_published, word_count)
		 VALUES ($1, 1, 'Bab 1', 'isi', true, 1000) RETURNING id::text`,
		novelID).Scan(&freeChapterID); err != nil {
		t.Fatal(err)
	}
	if err := testPool.QueryRow(ctx,
		`INSERT INTO chapters (novel_id, number, title, body, is_published,
		                       is_locked, unlock_cost_coins, word_count)
		 VALUES ($1, 2, 'Bab 2', 'isi', true, true, 10, 1000) RETURNING id::text`,
		novelID).Scan(&lockedChapterID); err != nil {
		t.Fatal(err)
	}
	// Client-asserted percent=100 on the free chapter: not proof.
	if _, err := testPool.Exec(ctx,
		`INSERT INTO reading_progress (user_id, chapter_id, percent)
		 VALUES ($1, $2, 100)`, reader["id"], freeChapterID); err != nil {
		t.Fatal(err)
	}
	// A rewarded-looking session on a locked chapter the reader
	// never unlocked: not proof either.
	if _, err := testPool.Exec(ctx,
		`INSERT INTO reading_sessions
		   (user_id, chapter_id, started_at, last_heartbeat_at,
		    heartbeat_count, max_scroll_percent, rewarded_at)
		 VALUES ($1, $2, now() - interval '2 hours', now(), 5, 100, now())`,
		reader["id"], lockedChapterID); err != nil {
		t.Fatal(err)
	}
	res := do(t, "POST", "/api/v1/admin/coin-events", ownerAccess, map[string]any{
		"title_id": "Baca Tes", "event_type": "read_chapters",
		"target": 1, "reward_coins": 10,
		"starts_at": time.Now().Add(-time.Hour).Format(time.RFC3339),
		"ends_at":   time.Now().Add(24 * time.Hour).Format(time.RFC3339),
	})
	if res.status != 201 {
		t.Fatalf("create event: %d %s", res.status, res.raw)
	}
	ev, _ := res.body["event"].(map[string]any)
	evID, _ := ev["id"].(string)
	res = do(t, "POST", "/api/v1/coins/events/"+evID+"/claim",
		readerAccess, map[string]any{})
	if res.status != 409 {
		t.Fatalf("claim without heartbeat proof: %d %s, want 409", res.status, res.raw)
	}
}
