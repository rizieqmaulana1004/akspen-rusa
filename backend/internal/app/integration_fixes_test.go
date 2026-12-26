package app_test

// Integration seams (2026-12-14): locked-chapter author_note
// redaction in the public chapter list, createChapter schedule
// normalization, dispute-resolve releasing holds in the same tx,
// and the admin partner grant path.

import (
	"context"
	"fmt"
	"net/http"
	"testing"
	"time"
)

func TestListChaptersAuthorNoteRedaction(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorAccess, _, _ := register(t, "author", "id")
	slug := makeStudioNovel(t, authorAccess)
	res := do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters", authorAccess,
		map[string]any{
			"number": 90, "title": "Terkunci", "body": "isi terkunci",
			"is_locked": true, "unlock_cost_coins": 10, "is_published": true,
			"author_note": "catatan rahasia bab terkunci",
		})
	if res.status != http.StatusCreated {
		t.Fatalf("create locked chapter: %d %s", res.status, res.raw)
	}
	noteOf := func(token string) string {
		for _, c := range itemsOf(t,
			do(t, "GET", "/api/v1/novels/"+slug+"/chapters", token, nil),
			"chapters") {
			if c["number"] == float64(90) {
				note, _ := c["author_note"].(string)
				return note
			}
		}
		t.Fatal("chapter 90 missing from public list")
		return ""
	}
	if note := noteOf(""); note != "" {
		t.Fatalf("anon author_note leaked: %q", note)
	}
	readerAccess, _, _ := register(t, "reader", "id")
	if note := noteOf(readerAccess); note != "" {
		t.Fatalf("non-unlocked reader author_note leaked: %q", note)
	}
	if note := noteOf(authorAccess); note != "catatan rahasia bab terkunci" {
		t.Fatalf("author author_note = %q, want own note", note)
	}
}

func TestCreateChapterScheduleNormalization(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorAccess, _, _ := register(t, "author", "id")
	slug := makeStudioNovel(t, authorAccess)
	path := "/api/v1/author/novels/" + slug + "/chapters"
	future := time.Now().Add(72 * time.Hour).UTC().Truncate(time.Second)
	past := time.Now().Add(-72 * time.Hour).UTC().Truncate(time.Second)

	// Future schedule + is_published left false => scheduled,
	// published_at = go-live = scheduled_at.
	res := do(t, "POST", path, authorAccess, map[string]any{
		"number": 91, "title": "Terjadwal", "body": "isi",
		"is_published": false, "scheduled_at": future.Format(time.RFC3339),
	})
	ch, _ := res.body["chapter"].(map[string]any)
	if res.status != http.StatusCreated || ch["is_published"] != true ||
		ch["scheduled_at"] != future.Format(time.RFC3339) ||
		ch["published_at"] != future.Format(time.RFC3339) {
		t.Fatalf("scheduled create: %d %s", res.status, res.raw)
	}

	// Past schedule + published => live now, schedule cleared.
	res = do(t, "POST", path, authorAccess, map[string]any{
		"number": 92, "title": "Langsung", "body": "isi",
		"is_published": true, "scheduled_at": past.Format(time.RFC3339),
	})
	ch, _ = res.body["chapter"].(map[string]any)
	if res.status != http.StatusCreated || ch["is_published"] != true ||
		ch["scheduled_at"] != nil || ch["published_at"] == nil {
		t.Fatalf("live create: %d %s", res.status, res.raw)
	}

	// Draft + past schedule => draft with no times.
	res = do(t, "POST", path, authorAccess, map[string]any{
		"number": 93, "title": "Draf", "body": "isi",
		"is_published": false, "scheduled_at": past.Format(time.RFC3339),
	})
	ch, _ = res.body["chapter"].(map[string]any)
	if res.status != http.StatusCreated || ch["is_published"] != false ||
		ch["scheduled_at"] != nil || ch["published_at"] != nil {
		t.Fatalf("draft create: %d %s", res.status, res.raw)
	}

	// Beyond the schedule horizon => invalid_schedule.
	res = do(t, "POST", path, authorAccess, map[string]any{
		"number": 94, "title": "Kejauhan", "body": "isi",
		"is_published": true,
		"scheduled_at": time.Now().Add(6 * 366 * 24 * time.Hour).
			UTC().Format(time.RFC3339),
	})
	if res.status != http.StatusBadRequest ||
		res.body["error"] != "invalid_schedule" {
		t.Fatalf("far schedule: %d %s", res.status, res.raw)
	}
}

func TestAdminPartnerGrantRevoke(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	adminAccess, adminID := makeStaff(t, "super_admin")
	targetAccess, _, target := register(t, "reader", "id")
	targetID := target["id"].(string)
	path := "/api/v1/admin/users/" + targetID + "/partner"

	// Non-staff cannot grant themselves partner.
	res := do(t, "PATCH", path, targetAccess, map[string]any{"granted": true})
	if res.status != http.StatusForbidden {
		t.Fatalf("self partner grant: %d %s, want 403", res.status, res.raw)
	}
	res = do(t, "PATCH", path, adminAccess, map[string]any{"granted": true})
	usr, _ := res.body["user"].(map[string]any)
	caps, _ := usr["capabilities"].([]any)
	if res.status != 200 || len(caps) != 1 || caps[0] != "partner" {
		t.Fatalf("partner grant: %d %s", res.status, res.raw)
	}
	res = do(t, "PATCH", path, adminAccess, map[string]any{"granted": false})
	usr, _ = res.body["user"].(map[string]any)
	caps, _ = usr["capabilities"].([]any)
	if res.status != 200 || len(caps) != 0 {
		t.Fatalf("partner revoke: %d %s", res.status, res.raw)
	}
	if n := auditCount(t, adminID, "user.partner_grant", targetID); n != 1 {
		t.Fatalf("partner_grant audit rows = %d, want 1", n)
	}
	if n := auditCount(t, adminID, "user.partner_revoke", targetID); n != 1 {
		t.Fatalf("partner_revoke audit rows = %d, want 1", n)
	}
}

func TestResolveDisputeReleasesHolds(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	ctx := context.Background()
	adminAccess, adminID := makeStaff(t, "admin")
	_, _, writer := register(t, "author", "id")
	_, _, editor := register(t, "reader", "id")
	writerID, editorID := writer["id"].(string), editor["id"].(string)

	var novelID, contractID string
	slug := fmt.Sprintf("dispute-resolve-%d", time.Now().UnixNano())
	if err := testPool.QueryRow(ctx,
		`INSERT INTO novels (slug, title, author_id, genre, is_public)
		 VALUES ($1, 'Sengketa Selesai', $2, 'romance', true) RETURNING id::text`,
		slug, writerID).Scan(&novelID); err != nil {
		t.Fatal(err)
	}
	if err := testPool.QueryRow(ctx,
		`INSERT INTO contracts (type, scheme, writer_id, worker_id, novel_id,
		   source_language, revenue_share_percent, status)
		 VALUES ('editor', 'revenue_share', $1, $2, $3, 'id', 20, 'disputed')
		 RETURNING id::text`, writerID, editorID, novelID).Scan(&contractID); err != nil {
		t.Fatal(err)
	}
	// Hold recorded during the dispute: platform credited 40 in the
	// ledger AND its balance row (grantCoinsTx debits the balance).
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
	if _, err := testPool.Exec(ctx,
		`INSERT INTO coin_balances (user_id, balance)
		 VALUES ('00000000-0000-4000-8000-000000000001', 40)
		 ON CONFLICT (user_id) DO UPDATE SET balance = coin_balances.balance + 40`); err != nil {
		t.Fatal(err)
	}

	// Cancel resolution releases the hold to the WRITER in the
	// same transaction — no separate admin release call needed.
	res := do(t, "POST", "/api/v1/marketplace/contracts/"+contractID+"/resolve",
		adminAccess, map[string]any{"action": "cancel"})
	if res.status != 200 {
		t.Fatalf("resolve cancel: %d %s", res.status, res.raw)
	}
	var writerBalance int64
	if err := testPool.QueryRow(ctx,
		`SELECT COALESCE(SUM(amount),0) FROM coin_ledger WHERE user_id = $1`,
		writerID).Scan(&writerBalance); err != nil || writerBalance != 40 {
		t.Fatalf("writer balance = %d err=%v, want 40 from released hold",
			writerBalance, err)
	}
	if n := auditCount(t, adminID, "contract.dispute_resolve", contractID); n != 1 {
		t.Fatalf("dispute_resolve audit rows = %d, want 1", n)
	}
}
