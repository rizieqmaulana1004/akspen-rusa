package app_test

// Staff console (Batch B) integration tests: console-only staff
// accounts (landing + ordinary surface closed on the server),
// revenue/orders super_admin-only, and permission tests for every
// new admin endpoint (admin vs super_admin vs ordinary user).

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"
)

func TestStaffConsoleOnlySurface(t *testing.T) {
	setup(t)
	adminAccess, _ := makeStaff(t, "admin")
	superAccess, _ := makeStaff(t, "super_admin")
	readerAccess, _, _ := register(t, "reader", "id")

	// /me carries the landing instruction for staff, home for users.
	for _, tc := range []struct {
		token, landing string
		staff          bool
	}{
		{adminAccess, "/admin", true},
		{superAccess, "/admin", true},
		{readerAccess, "/", false},
	} {
		res := do(t, "GET", "/api/v1/me", tc.token, nil)
		if res.status != 200 || res.body["landing_path"] != tc.landing ||
			res.body["is_staff"] != tc.staff ||
			res.body["console_only"] != tc.staff {
			t.Fatalf("me landing: %d %s", res.status, res.raw)
		}
		usr, _ := res.body["user"].(map[string]any)
		if usr["landing_path"] != tc.landing {
			t.Fatalf("me user landing: %s", res.raw)
		}
		if tc.staff {
			roles, _ := usr["roles"].([]any)
			if len(roles) != 1 {
				t.Fatalf("staff roles must be staff-only: %s", res.raw)
			}
		}
	}

	// Ordinary-user surface is closed to staff on the server.
	blocked := []struct{ method, path string }{
		{"GET", "/api/v1/novels"},
		{"GET", "/api/v1/novels/senja-di-pelabuhan-sunda"},
		{"GET", "/api/v1/novels/senja-di-pelabuhan-sunda/chapters"},
		{"GET", "/api/v1/novels/senja-di-pelabuhan-sunda/chapters/1"},
		{"GET", "/api/v1/tags"},
		{"GET", "/api/v1/hero-slides"},
		{"GET", "/api/v1/search/popular"},
		{"GET", "/api/v1/library"},
		{"GET", "/api/v1/marketplace/jobs"},
		{"GET", "/api/v1/me/contracts"},
		{"GET", "/api/v1/me/earnings"},
		{"GET", "/api/v1/coins/packages"},
		{"GET", "/api/v1/me/coins"},
		{"POST", "/api/v1/coins/check-in"},
		{"POST", "/api/v1/coins/orders"},
		{"GET", "/api/v1/coins/events"},
		{"GET", "/api/v1/me/streak"},
		{"GET", "/api/v1/me/referral"},
		{"GET", "/api/v1/author/novels"},
		{"GET", "/api/v1/me/capabilities"},
		{"GET", "/api/v1/me/editor/queue"},
		{"GET", "/api/v1/me/translator/stats"},
		{"GET", "/api/v1/talent"},
		{"GET", "/api/v1/cover-jobs"},
		{"GET", "/api/v1/audiobook/jobs"},
		{"POST", "/api/v1/reports"},
	}
	for _, token := range []string{adminAccess, superAccess} {
		for _, b := range blocked {
			res := do(t, b.method, b.path, token, nil)
			if res.status != http.StatusForbidden ||
				res.body["error"] != "staff_console_only" ||
				res.body["landing_path"] != "/admin" {
				t.Errorf("staff %s %s = %d %s, want 403 staff_console_only",
					b.method, b.path, res.status, res.raw)
			}
		}
	}

	// The same surface stays open to ordinary users and anonymous
	// catalogue reads.
	for _, path := range []string{
		"/api/v1/novels", "/api/v1/library", "/api/v1/coins/packages",
		"/api/v1/me/coins", "/api/v1/marketplace/jobs",
	} {
		if res := do(t, "GET", path, readerAccess, nil); res.status != 200 {
			t.Errorf("reader GET %s = %d %s, want 200", path, res.status, res.raw)
		}
	}
	if res := do(t, "GET", "/api/v1/novels", "", nil); res.status != 200 {
		t.Errorf("anonymous catalogue = %d, want 200", res.status)
	}
	// Pasar Kerja katalog publik read-only: tamu melihat lowongan
	// terbuka semua role + talenta tanpa login (audit UI 2026-12-16),
	// tapi permukaan "milik saya" tetap butuh akun.
	for _, path := range []string{
		"/api/v1/marketplace/jobs", "/api/v1/talent",
		"/api/v1/cover-jobs", "/api/v1/audiobook/jobs",
	} {
		if res := do(t, "GET", path, "", nil); res.status != 200 {
			t.Errorf("anonymous GET %s = %d %s, want 200", path, res.status, res.raw)
		}
	}
	for _, path := range []string{
		"/api/v1/cover-jobs?mine=1", "/api/v1/audiobook/jobs?mine=1",
	} {
		if res := do(t, "GET", path, "", nil); res.status != 401 {
			t.Errorf("anonymous GET %s = %d, want 401", path, res.status)
		}
	}

	// Console + account-security surfaces stay open to staff.
	for _, path := range []string{
		"/api/v1/admin/dashboard", "/api/v1/admin/overview",
		"/api/v1/me/notifications",
	} {
		if res := do(t, "GET", path, adminAccess, nil); res.status != 200 {
			t.Errorf("admin GET %s = %d %s, want 200", path, res.status, res.raw)
		}
	}
}

func TestStaffLoginLanding(t *testing.T) {
	setup(t)
	email := uniqueEmail("staff-login")
	regBody := registerBodyFor("reader")
	regBody["full_name"] = "Staff Tes"
	regBody["email"] = email
	res := do(t, "POST", "/api/v1/auth/register", "", regBody)
	if res.status != 201 || res.body["landing_path"] != "/" ||
		res.body["is_staff"] != false {
		t.Fatalf("register reader: %d %s", res.status, res.raw)
	}
	usr, _ := res.body["user"].(map[string]any)
	if _, err := testPool.Exec(context.Background(),
		`UPDATE users SET role = 'admin' WHERE id = $1`, usr["id"]); err != nil {
		t.Fatal(err)
	}
	res = do(t, "POST", "/api/v1/auth/login", "", map[string]any{
		"email": email, "password": "password-tes-123",
	})
	if res.status != 200 || res.body["landing_path"] != "/admin" ||
		res.body["is_staff"] != true || res.body["console_only"] != true {
		t.Fatalf("staff login landing: %d %s", res.status, res.raw)
	}
	// Refresh keeps the console landing too.
	res = do(t, "POST", "/api/v1/auth/refresh", "", map[string]any{
		"refresh_token": res.body["refresh_token"],
	})
	if res.status != 200 || res.body["landing_path"] != "/admin" {
		t.Fatalf("staff refresh landing: %d %s", res.status, res.raw)
	}
}

func TestConsoleRevenueOrdersSuperOnly(t *testing.T) {
	setup(t)
	adminAccess, _ := makeStaff(t, "admin")
	superAccess, _ := makeStaff(t, "super_admin")
	readerAccess, _, _ := register(t, "reader", "id")

	// Order list, ledger, finance: super_admin only.
	for _, path := range []string{
		"/api/v1/admin/coin-orders", "/api/v1/admin/coin-ledger",
		"/api/v1/admin/finance",
	} {
		if res := do(t, "GET", path, adminAccess, nil); res.status != 403 {
			t.Errorf("admin GET %s = %d, want 403 (%s)", path, res.status, res.raw)
		}
		if res := do(t, "GET", path, readerAccess, nil); res.status != 403 {
			t.Errorf("reader GET %s = %d, want 403", path, res.status)
		}
		if res := do(t, "GET", path, superAccess, nil); res.status != 200 {
			t.Errorf("super GET %s = %d %s, want 200", path, res.status, res.raw)
		}
	}

	// Dashboard: admin sees operations without any revenue/order
	// field; super_admin sees the full payload.
	res := do(t, "GET", "/api/v1/admin/dashboard", adminAccess, nil)
	if res.status != 200 {
		t.Fatalf("admin dashboard: %d %s", res.status, res.raw)
	}
	for _, banned := range []string{
		"orders_paid", "revenue_idr", "recent_orders",
	} {
		if strings.Contains(res.raw, banned) {
			t.Errorf("admin dashboard leaks %q: %s", banned, res.raw)
		}
	}
	if res.body["revenue_visible"] != false {
		t.Errorf("admin dashboard revenue_visible: %s", res.raw)
	}
	res = do(t, "GET", "/api/v1/admin/dashboard", superAccess, nil)
	if res.status != 200 || !strings.Contains(res.raw, "orders_paid_idr") ||
		!strings.Contains(res.raw, "recent_orders") {
		t.Errorf("super dashboard must carry revenue: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/admin/dashboard", readerAccess, nil); res.status != 403 {
		t.Errorf("reader dashboard = %d, want 403", res.status)
	}
	// Finance frontend aliases + paid/free split fields.
	res = do(t, "GET", "/api/v1/admin/finance", superAccess, nil)
	fin, _ := res.body["finance"].(map[string]any)
	for _, key := range []string{
		"revenue_idr", "orders_paid", "orders_refunded", "coins_sold",
		"paid_balance", "free_balance",
	} {
		if _, ok := fin[key]; !ok {
			t.Errorf("finance missing %q: %s", key, res.raw)
		}
	}
}

func TestConsoleCoinPackagesPermissions(t *testing.T) {
	setup(t)
	adminAccess, _ := makeStaff(t, "admin")
	superAccess, _ := makeStaff(t, "super_admin")
	readerAccess, _, _ := register(t, "reader", "id")
	code := fmt.Sprintf("test-pkg-%d", time.Now().UnixNano())
	body := map[string]any{
		"code": code, "name_id": "Paket Tes", "name_en": "Test Pack",
		"coins": 10, "price_idr": 5000, "sort_order": 99,
	}

	if res := do(t, "GET", "/api/v1/admin/coin-packages", adminAccess, nil); res.status != 200 {
		t.Fatalf("admin list packages: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/admin/coin-packages", readerAccess, nil); res.status != 403 {
		t.Errorf("reader list packages = %d, want 403", res.status)
	}
	if res := do(t, "POST", "/api/v1/admin/coin-packages", adminAccess, body); res.status != 403 {
		t.Errorf("admin create package = %d, want 403", res.status)
	}
	if res := do(t, "POST", "/api/v1/admin/coin-packages", readerAccess, body); res.status != 403 {
		t.Errorf("reader create package = %d, want 403", res.status)
	}

	res := do(t, "POST", "/api/v1/admin/coin-packages", superAccess, body)
	if res.status != 201 {
		t.Fatalf("super create package: %d %s", res.status, res.raw)
	}
	pkg, _ := res.body["package"].(map[string]any)
	pkgID, _ := pkg["id"].(string)
	if pkgID == "" || pkg["price_idr"] != float64(5000) {
		t.Fatalf("created package: %s", res.raw)
	}
	// Frontend pricing form shape: {coins, bonus_coins, price_idr,
	// active} with no code/name. Buyer total = coins + bonus.
	res = do(t, "POST", "/api/v1/admin/coin-packages", superAccess,
		map[string]any{"coins": 50, "bonus_coins": 10,
			"price_idr": 15000, "active": true})
	if res.status != 201 {
		t.Fatalf("frontend-shaped create: %d %s", res.status, res.raw)
	}
	bonusPkg, _ := res.body["package"].(map[string]any)
	if bonusPkg["coins"] != float64(50) ||
		bonusPkg["bonus_coins"] != float64(10) ||
		bonusPkg["total_coins"] != float64(60) ||
		bonusPkg["active"] != true {
		t.Errorf("bonus package shape: %s", res.raw)
	}
	if res := do(t, "DELETE",
		"/api/v1/admin/coin-packages/"+bonusPkg["id"].(string),
		superAccess, nil); res.status != 204 {
		t.Fatalf("cleanup bonus package: %d %s", res.status, res.raw)
	}

	// Duplicate code conflicts; invalid pricing is rejected.
	if res := do(t, "POST", "/api/v1/admin/coin-packages", superAccess, body); res.status != 409 {
		t.Errorf("duplicate code = %d, want 409 (%s)", res.status, res.raw)
	}
	bad := map[string]any{"code": code + "-x", "name_id": "X",
		"coins": 0, "price_idr": 5000}
	if res := do(t, "POST", "/api/v1/admin/coin-packages", superAccess, bad); res.status != 400 {
		t.Errorf("zero coins = %d, want 400", res.status)
	}

	// Reprice: admin cannot, super can, public list reflects it.
	patch := map[string]any{"price_idr": 6000}
	if res := do(t, "PATCH", "/api/v1/admin/coin-packages/"+pkgID, adminAccess, patch); res.status != 403 {
		t.Errorf("admin patch package = %d, want 403", res.status)
	}
	res = do(t, "PATCH", "/api/v1/admin/coin-packages/"+pkgID, superAccess, patch)
	if res.status != 200 {
		t.Fatalf("super patch package: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/coins/packages", readerAccess, nil)
	if res.status != 200 || !strings.Contains(res.raw, code) ||
		!strings.Contains(res.raw, "6000") {
		t.Errorf("public packages after reprice: %d %s", res.status, res.raw)
	}

	// Delete deactivates: gone from public, still in admin list.
	if res := do(t, "DELETE", "/api/v1/admin/coin-packages/"+pkgID, adminAccess, nil); res.status != 403 {
		t.Errorf("admin delete package = %d, want 403", res.status)
	}
	if res := do(t, "DELETE", "/api/v1/admin/coin-packages/"+pkgID, superAccess, nil); res.status != 204 {
		t.Fatalf("super delete package: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/coins/packages", readerAccess, nil)
	if strings.Contains(res.raw, code) {
		t.Errorf("deactivated package still public: %s", res.raw)
	}
	res = do(t, "GET", "/api/v1/admin/coin-packages", adminAccess, nil)
	if !strings.Contains(res.raw, code) {
		t.Errorf("deactivated package missing from admin list: %s", res.raw)
	}
}

func TestConsolePlatformSettingsPermissions(t *testing.T) {
	setup(t)
	adminAccess, _ := makeStaff(t, "admin")
	superAccess, _ := makeStaff(t, "super_admin")
	readerAccess, _, _ := register(t, "reader", "id")

	res := do(t, "GET", "/api/v1/admin/platform-settings", adminAccess, nil)
	if res.status != 200 {
		t.Fatalf("admin get settings: %d %s", res.status, res.raw)
	}
	original, _ := res.body["platform_fee_percent"].(float64)
	if res := do(t, "GET", "/api/v1/admin/platform-settings", readerAccess, nil); res.status != 403 {
		t.Errorf("reader get settings = %d, want 403", res.status)
	}
	patch := map[string]any{"platform_fee_percent": 25}
	if res := do(t, "PATCH", "/api/v1/admin/platform-settings", adminAccess, patch); res.status != 403 {
		t.Errorf("admin patch fee = %d, want 403", res.status)
	}
	if res := do(t, "PATCH", "/api/v1/admin/platform-settings", readerAccess, patch); res.status != 403 {
		t.Errorf("reader patch fee = %d, want 403", res.status)
	}
	res = do(t, "PATCH", "/api/v1/admin/rates", superAccess, patch)
	if res.status != 200 || res.body["platform_fee_percent"] != float64(25) {
		t.Fatalf("super patch fee: %d %s", res.status, res.raw)
	}
	// Out-of-range fee rejected; restore the original rate.
	if res := do(t, "PATCH", "/api/v1/admin/platform-settings", superAccess,
		map[string]any{"platform_fee_percent": 95}); res.status != 400 {
		t.Errorf("fee 95 = %d, want 400", res.status)
	}
	res = do(t, "PATCH", "/api/v1/admin/platform-settings", superAccess,
		map[string]any{"platform_fee_percent": int(original)})
	if res.status != 200 {
		t.Fatalf("restore fee: %d %s", res.status, res.raw)
	}
}

func TestConsolePaymentConfigPermissionsAndSecret(t *testing.T) {
	setup(t)
	adminAccess, _ := makeStaff(t, "admin")
	superAccess, _ := makeStaff(t, "super_admin")
	readerAccess, _, _ := register(t, "reader", "id")

	for _, token := range []string{adminAccess, readerAccess} {
		if res := do(t, "GET", "/api/v1/admin/payment-config", token, nil); res.status != 403 {
			t.Errorf("non-super get payment config = %d, want 403", res.status)
		}
		if res := do(t, "PATCH", "/api/v1/admin/payment-config", token,
			map[string]any{"provider": "midtrans"}); res.status != 403 {
			t.Errorf("non-super patch payment config = %d, want 403", res.status)
		}
	}

	res := do(t, "GET", "/api/v1/admin/payment-config", superAccess, nil)
	if res.status != 200 || res.body["provider"] == nil ||
		res.body["secret_source"] == nil {
		t.Fatalf("super get payment config: %d %s", res.status, res.raw)
	}

	const secret = "SB-Mid-server-testsecret9876"
	patch := map[string]any{
		"provider": "midtrans", "mode": "sandbox",
		"client_key": "SB-Mid-client-test", "server_key": secret,
	}
	// Without an encryption key the secret is refused, never
	// stored plaintext.
	t.Setenv("PLATFORM_CONFIG_ENCRYPTION_KEY", "")
	res = do(t, "PATCH", "/api/v1/admin/payment-config", superAccess, patch)
	if res.status != 400 ||
		res.body["error"] != "config_encryption_not_configured" {
		t.Fatalf("secret without encryption key: %d %s", res.status, res.raw)
	}

	t.Setenv("PLATFORM_CONFIG_ENCRYPTION_KEY",
		"test-encryption-key-at-least-32-chars!!")
	res = do(t, "PATCH", "/api/v1/admin/payment-config", superAccess, patch)
	if res.status != 200 {
		t.Fatalf("super patch payment config: %d %s", res.status, res.raw)
	}
	if strings.Contains(res.raw, secret) {
		t.Fatalf("response leaks plaintext secret: %s", res.raw)
	}
	if res.body["server_key_configured"] == nil ||
		res.body["mode"] == nil {
		t.Errorf("payment config frontend fields: %s", res.raw)
	}
	stored, _ := res.body["stored"].(map[string]any)
	if stored["secret_configured"] != true ||
		stored["secret_masked"] != "••••9876" {
		t.Errorf("stored view: %s", res.raw)
	}
	if res.body["requires_restart"] != true {
		t.Errorf("staged gateway must report requires_restart: %s", res.raw)
	}
	// At rest: ciphertext only.
	var ciphertext, last4 string
	if err := testPool.QueryRow(context.Background(),
		`SELECT payment_secret_ciphertext, payment_secret_last4
		   FROM platform_settings WHERE id = 1`).
		Scan(&ciphertext, &last4); err != nil {
		t.Fatal(err)
	}
	if ciphertext == "" || strings.Contains(ciphertext, secret) ||
		last4 != "9876" {
		t.Errorf("stored secret shape: last4=%q ciphertext len=%d",
			last4, len(ciphertext))
	}

	// Restore: clear the staged secret and provider so other
	// tests/boot see the sandbox default again.
	res = do(t, "PATCH", "/api/v1/admin/payment-config", superAccess,
		map[string]any{"provider": "sandbox", "clear_secret": true,
			"client_key": ""})
	if res.status != 200 {
		t.Fatalf("restore payment config: %d %s", res.status, res.raw)
	}
	stored, _ = res.body["stored"].(map[string]any)
	if stored["secret_configured"] != false {
		t.Errorf("secret not cleared: %s", res.raw)
	}
}

func TestConsoleUserDetailAndEventDeletePermissions(t *testing.T) {
	setup(t)
	adminAccess, _ := makeStaff(t, "admin")
	superAccess, _ := makeStaff(t, "super_admin")
	readerAccess, _, readerUser := register(t, "reader", "id")
	readerID, _ := readerUser["id"].(string)

	path := "/api/v1/admin/users/" + readerID
	// Maulana 2026-12-15: admin manages users too.
	if res := do(t, "GET", path, adminAccess, nil); res.status != 200 {
		t.Errorf("admin user detail = %d, want 200", res.status)
	}
	if res := do(t, "GET", path, readerAccess, nil); res.status != 403 {
		t.Errorf("reader user detail = %d, want 403", res.status)
	}
	res := do(t, "GET", path, superAccess, nil)
	if res.status != 200 || !strings.Contains(res.raw, "coin_balance") {
		t.Fatalf("super user detail: %d %s", res.status, res.raw)
	}

	// Event lifecycle: super_admin creates + deactivates (events
	// mint coins); admin and reader cannot.
	now := time.Now().UTC()
	eventBody := map[string]any{
		"title_id": "Event Tes Konsol", "event_type": "read_chapters",
		"target": 1, "reward_coins": 5,
		"starts_at": now.Add(-time.Hour).Format(time.RFC3339),
		"ends_at":   now.Add(24 * time.Hour).Format(time.RFC3339),
	}
	if res := do(t, "POST", "/api/v1/admin/coin-events", adminAccess, eventBody); res.status != 403 {
		t.Errorf("admin create event = %d, want 403", res.status)
	}
	res = do(t, "POST", "/api/v1/admin/coin-events", superAccess, eventBody)
	if res.status != 201 {
		t.Fatalf("super create event: %d %s", res.status, res.raw)
	}
	ev, _ := res.body["event"].(map[string]any)
	eventID, _ := ev["id"].(string)
	if res := do(t, "DELETE", "/api/v1/admin/coin-events/"+eventID,
		readerAccess, nil); res.status != 403 {
		t.Errorf("reader delete event = %d, want 403", res.status)
	}
	if res := do(t, "DELETE", "/api/v1/admin/coin-events/"+eventID,
		adminAccess, nil); res.status != 403 {
		t.Errorf("admin delete event = %d, want 403", res.status)
	}
	res = do(t, "DELETE", "/api/v1/admin/coin-events/"+eventID,
		superAccess, nil)
	if res.status != 200 || res.body["deleted"] != true {
		t.Fatalf("super delete event: %d %s", res.status, res.raw)
	}
	var remaining int
	if err := testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM coin_events WHERE id = $1`, eventID).
		Scan(&remaining); err != nil {
		t.Fatal(err)
	}
	if remaining != 0 {
		t.Error("event without claims must be hard-deleted")
	}
}
