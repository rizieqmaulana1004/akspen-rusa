package app_test

// Anti-abuse: shared-device flagging, review queue actions,
// honeypot throttle, plagiarism shingle similarity.

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"
)

func TestAbuseScanQueueAndBan(t *testing.T) {
	setup(t)
	adminAccess, _ := makeStaff(t, "admin")
	suffix := fmt.Sprintf("%d", time.Now().UnixNano()%100000000)
	_, _, u1 := register(t, "reader", "id")
	_, _, u2 := register(t, "reader", "id")
	id1, id2 := u1["id"].(string), u2["id"].(string)

	// Same device fingerprint hash on both accounts.
	hash := strings.Repeat("a", 64)
	for _, id := range []string{id1, id2} {
		if _, err := testPool.Exec(context.Background(),
			`INSERT INTO user_signals (user_id, signal_type, signal_hash)
			 VALUES ($1, 'device', $2) ON CONFLICT DO NOTHING`,
			id, hash); err != nil {
			t.Fatal(err)
		}
	}
	res := do(t, "POST", "/api/v1/admin/abuse/scan", adminAccess, map[string]any{})
	if res.status != 200 {
		t.Fatalf("scan: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/admin/abuse/queue?status=open", adminAccess, nil)
	if res.status != 200 || !strings.Contains(res.raw, "device_sharing") {
		t.Fatalf("queue missing device_sharing: %d %s", res.status, res.raw)
	}
	if !strings.Contains(res.raw, `"imei_available":false`) {
		t.Fatal("queue must state IMEI unavailable")
	}
	// Find flag for u1 and ban via queue action.
	var flagID string
	flags := res.body["flags"].([]any)
	for _, raw := range flags {
		f := raw.(map[string]any)
		if f["user_id"] == id1 && f["reason"] == "device_sharing" {
			flagID = f["id"].(string)
			if f["risk_score"].(float64) < 25 {
				t.Fatalf("risk score too low: %v", f["risk_score"])
			}
		}
	}
	if flagID == "" {
		t.Fatalf("no flag for u1 in %s", res.raw)
	}
	res = do(t, "POST", "/api/v1/admin/abuse/flags/"+flagID+"/action",
		adminAccess, map[string]any{"action": "ban", "reason": "multi akun farming " + suffix})
	if res.status != 200 {
		t.Fatalf("ban action: %d %s", res.status, res.raw)
	}
	var suspended bool
	if err := testPool.QueryRow(context.Background(),
		`SELECT suspended_at IS NOT NULL FROM users WHERE id = $1`, id1).
		Scan(&suspended); err != nil {
		t.Fatal(err)
	}
	if !suspended {
		t.Fatal("banned user not suspended")
	}
	// Audit row exists.
	var audits int
	if err := testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM admin_audit_log
		  WHERE action = 'abuse_flag.ban' AND target_id = $1`, flagID).
		Scan(&audits); err != nil {
		t.Fatal(err)
	}
	if audits != 1 {
		t.Fatalf("audit rows = %d, want 1", audits)
	}
}

func TestHoneypotAndPlagiarism(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	t.Cleanup(func() {
		_, _ = testPool.Exec(context.Background(),
			`UPDATE novels SET is_public = false, deleted_at = now()
			  WHERE slug LIKE 'novel-plagiat-%'`)
	})
	adminAccess, _ := makeStaff(t, "admin")
	suffix := fmt.Sprintf("%d", time.Now().UnixNano()%100000000)

	// Honeypot: 404 + IP throttle recorded.
	res := do(t, "GET", "/api/v1/internal/full-catalog-export", "", nil)
	if res.status != 404 {
		t.Fatalf("honeypot: %d, want 404", res.status)
	}
	var throttles int
	if err := testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM abuse_throttles WHERE reason = 'honeypot'`).
		Scan(&throttles); err != nil {
		t.Fatal(err)
	}
	if throttles == 0 {
		t.Fatal("honeypot did not throttle")
	}
	// Clean up so later chapter reads from this IP are not blocked.
	if _, err := testPool.Exec(context.Background(),
		`DELETE FROM abuse_throttles WHERE reason = 'honeypot'`); err != nil {
		t.Fatal(err)
	}

	// Plagiarism: two authors, near-identical chapter text.
	var sb strings.Builder
	for i := 0; i < 120; i++ {
		fmt.Fprintf(&sb, "angin malam nomor %d berhembus melewati menara kertas %d di tepi pelabuhan sunyi %d membawa surat lama %d. ", i, i*3, i*7, i*11)
	}
	body := sb.String()
	slugs := []string{}
	for i := 0; i < 2; i++ {
		authorAccess, _, _ := register(t, "author", "id")
		slug := fmt.Sprintf("novel-plagiat-%s-%d", suffix, i)
		slugs = append(slugs, slug)
		res = do(t, "POST", "/api/v1/author/novels", authorAccess, map[string]any{
			"title": "Novel Plagiat " + suffix + fmt.Sprint(i), "slug": slug,
			"genre": "fantasy", "language": "id", "synopsis": "uji",
		})
		if res.status != 201 && res.status != 200 {
			t.Fatalf("create novel %d: %d %s", i, res.status, res.raw)
		}
		res = do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters",
			authorAccess, map[string]any{
				"number": 1, "title": "Bab Satu", "body": body,
				"is_published": true,
			})
		if res.status != 201 && res.status != 200 {
			t.Fatalf("create chapter %d: %d %s", i, res.status, res.raw)
		}
	}
	res = do(t, "POST", "/api/v1/admin/abuse/scan", adminAccess, map[string]any{})
	if res.status != 200 {
		t.Fatalf("scan: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/admin/abuse/queue?status=open", adminAccess, nil)
	if !strings.Contains(res.raw, "plagiarism") ||
		!strings.Contains(res.raw, slugs[0]) {
		t.Fatalf("plagiarism flag missing: %s", res.raw)
	}
}

// Admin user detail panel: hashed signals, related accounts sharing
// a device, sessions, flags, and the audit row for viewing it.
// Raw IP must never appear — only a hash prefix.
func TestAdminUserDetailPanel(t *testing.T) {
	setup(t)
	adminAccess, _ := makeStaff(t, "admin")
	readerAccess, _, u1 := register(t, "reader", "id")
	_, _, u2 := register(t, "reader", "id")
	id1, id2 := u1["id"].(string), u2["id"].(string)

	hash := strings.Repeat("b", 64)
	for _, id := range []string{id1, id2} {
		if _, err := testPool.Exec(context.Background(),
			`INSERT INTO user_signals
			   (user_id, signal_type, signal_hash, country, seen_count)
			 VALUES ($1, 'device', $2, 'ID', 3)
			 ON CONFLICT (user_id, signal_type, signal_hash)
			 DO UPDATE SET seen_count = 3, country = 'ID'`,
			id, hash); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := testPool.Exec(context.Background(),
		`INSERT INTO coin_abuse_flags (user_id, reason, risk_score, status)
		 VALUES ($1, 'device_sharing', 40, 'open')`, id1); err != nil {
		t.Fatal(err)
	}

	// Non-staff cannot see the panel.
	if res := do(t, "GET", "/api/v1/admin/users/"+id1, readerAccess, nil); res.status != 403 {
		t.Fatalf("reader detail: %d, want 403 (%s)", res.status, res.raw)
	}

	res := do(t, "GET", "/api/v1/admin/users/"+id1, adminAccess, nil)
	if res.status != 200 {
		t.Fatalf("detail: %d %s", res.status, res.raw)
	}
	// Hash prefix present, never the full hash; raw IP/UA storage
	// is encrypted + staff-only and stated honestly.
	if !strings.Contains(res.raw, `"hash_prefix":"bbbbbbbbbbbb"`) {
		t.Fatalf("hash prefix missing: %s", res.raw)
	}
	if strings.Contains(res.raw, hash) {
		t.Fatal("full signal hash leaked")
	}
	if !strings.Contains(res.raw, `"raw_ip_stored":true`) ||
		!strings.Contains(res.raw, `"raw_encrypted":true`) {
		t.Fatal("privacy note missing")
	}
	user := res.body["user"].(map[string]any)
	if user["classification"] != "reader" {
		t.Fatalf("classification = %v, want reader", user["classification"])
	}
	related := user["related_accounts"].([]any)
	found := false
	for _, raw := range related {
		rel := raw.(map[string]any)
		if rel["id"] == id2 {
			found = true
			via := rel["shared_via"].([]any)
			if len(via) != 1 || via[0] != "device" {
				t.Fatalf("shared_via = %v, want [device]", via)
			}
		}
	}
	if !found {
		t.Fatalf("related account %s missing: %s", id2, res.raw)
	}
	if len(user["sessions"].([]any)) == 0 {
		t.Fatal("sessions missing (register creates one)")
	}
	if user["active_sessions"].(float64) < 1 {
		t.Fatalf("active_sessions = %v", user["active_sessions"])
	}
	flags := user["flags"].([]any)
	if len(flags) == 0 || flags[0].(map[string]any)["reason"] != "device_sharing" {
		t.Fatalf("flags = %v", flags)
	}
	// Viewing the panel is audit-logged.
	var audits int
	if err := testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM admin_audit_log
		  WHERE action = 'user.detail_view' AND target_id = $1`, id1).
		Scan(&audits); err != nil {
		t.Fatal(err)
	}
	if audits != 1 {
		t.Fatalf("detail_view audit rows = %d, want 1", audits)
	}
}
