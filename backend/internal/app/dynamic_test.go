package app_test

// Dynamic dashboard (000047): taxonomy CRUD + dynamic genre, live
// coin rates, integration secrets, granular admin permissions,
// user add/delete, payout queue, content moderation.

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"
)

func TestDynamicTaxonomyAndGenre(t *testing.T) {
	setup(t)
	t.Cleanup(func() {
		// Keep the shared seed catalogue counts stable for other tests.
		_, _ = testPool.Exec(context.Background(),
			`UPDATE novels SET is_public = false, deleted_at = now()
			  WHERE title LIKE 'Novel Genre Uji %' OR title LIKE 'Novel Kedua %'`)
	})
	adminAccess, _ := makeStaff(t, "admin")
	readerAccess, _, _ := register(t, "reader", "id")
	suffix := fmt.Sprintf("%d", time.Now().UnixNano()%100000000)
	genreSlug := "genre-uji-" + suffix

	// Reader cannot manage taxonomy; admin can.
	if res := do(t, "GET", "/api/v1/admin/taxonomy", readerAccess, nil); res.status != 403 {
		t.Fatalf("reader taxonomy: %d, want 403", res.status)
	}
	res := do(t, "POST", "/api/v1/admin/taxonomy/tags", adminAccess, map[string]any{
		"facet": "genre", "slug": genreSlug,
		"label_id": "Genre Uji", "label_en": "Test Genre", "sort_order": 900,
	})
	if res.status != 201 {
		t.Fatalf("create genre tag: %d %s", res.status, res.raw)
	}
	tagID := res.body["tag"].(map[string]any)["id"].(string)

	// Public taxonomy includes the new genre.
	res = do(t, "GET", "/api/v1/tags", "", nil)
	if res.status != 200 || !strings.Contains(res.raw, genreSlug) {
		t.Fatalf("public tags missing new genre: %d %s", res.status, res.raw)
	}

	// Author can publish a novel in the admin-added genre.
	authorAccess, _, _ := register(t, "author", "id")
	novelSlug := "novel-genre-uji-" + suffix
	res = do(t, "POST", "/api/v1/author/novels", authorAccess, map[string]any{
		"title": "Novel Genre Uji " + suffix, "slug": novelSlug,
		"genre": genreSlug, "language": "id", "synopsis": "uji",
	})
	if res.status != 201 && res.status != 200 {
		t.Fatalf("create novel in new genre: %d %s", res.status, res.raw)
	}

	// In-use genre cannot be deleted; deactivation hides it publicly
	// but the novel keeps it.
	if res := do(t, "DELETE", "/api/v1/admin/taxonomy/tags/"+tagID, adminAccess, nil); res.status != 409 {
		t.Fatalf("delete in-use genre: %d %s, want 409", res.status, res.raw)
	}
	res = do(t, "PATCH", "/api/v1/admin/taxonomy/tags/"+tagID, adminAccess,
		map[string]any{"is_active": false, "label_id": "Genre Uji Nonaktif"})
	if res.status != 200 {
		t.Fatalf("deactivate genre: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/tags", "", nil)
	if strings.Contains(res.raw, genreSlug) {
		t.Fatal("deactivated genre still in public taxonomy")
	}
	// New novels in a deactivated genre are refused.
	res = do(t, "POST", "/api/v1/author/novels", authorAccess, map[string]any{
		"title": "Novel Kedua " + suffix, "slug": novelSlug + "-2",
		"genre": genreSlug, "language": "id", "synopsis": "uji",
	})
	if res.status != 400 {
		t.Fatalf("novel in deactivated genre: %d, want 400", res.status)
	}
	// Reactivate for other tests sharing the schema.
	do(t, "PATCH", "/api/v1/admin/taxonomy/tags/"+tagID, adminAccess,
		map[string]any{"is_active": true})

	// Custom facet lifecycle.
	facetSlug := "facet_uji_" + suffix
	res = do(t, "POST", "/api/v1/admin/taxonomy/facets", adminAccess, map[string]any{
		"slug": facetSlug, "label_id": "Facet Uji", "label_en": "Test Facet",
	})
	if res.status != 201 {
		t.Fatalf("create facet: %d %s", res.status, res.raw)
	}
	res = do(t, "DELETE", "/api/v1/admin/taxonomy/facets/genre", adminAccess, nil)
	if res.status != 409 {
		t.Fatalf("delete system facet: %d, want 409", res.status)
	}
	res = do(t, "DELETE", "/api/v1/admin/taxonomy/facets/"+facetSlug, adminAccess, nil)
	if res.status != 204 {
		t.Fatalf("delete empty facet: %d %s", res.status, res.raw)
	}
}

func TestDynamicRatesAndIntegrations(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	t.Cleanup(func() {
		// Restore defaults + clear test SMTP so later tests neither
		// see changed rates nor attempt real mail sends.
		_, _ = testPool.Exec(context.Background(),
			`UPDATE platform_settings SET checkin_reward_coins = 10,
			        referral_inviter_coins = 30, smtp_host = '',
			        smtp_username = '', smtp_from = '',
			        smtp_password_ciphertext = '', smtp_password_last4 = ''`)
	})
	t.Setenv("PLATFORM_CONFIG_ENCRYPTION_KEY",
		"test-encryption-key-at-least-32-chars-long")
	superAccess, _ := makeStaff(t, "super_admin")
	adminAccess, _ := makeStaff(t, "admin")

	// Employee reads rates, cannot change them.
	res := do(t, "GET", "/api/v1/admin/rates", adminAccess, nil)
	if res.status != 200 {
		t.Fatalf("admin get rates: %d %s", res.status, res.raw)
	}
	rates := res.body["rates"].(map[string]any)
	origCheckin := rates["checkin_reward_coins"]
	if res := do(t, "PATCH", "/api/v1/admin/rates", adminAccess,
		map[string]any{"checkin_reward_coins": 99}); res.status != 403 {
		t.Fatalf("admin patch rates: %d, want 403", res.status)
	}
	res = do(t, "PATCH", "/api/v1/admin/rates", superAccess, map[string]any{
		"checkin_reward_coins": 17, "referral_inviter_coins": 41,
	})
	if res.status != 200 {
		t.Fatalf("super patch rates: %d %s", res.status, res.raw)
	}
	if got := res.body["rates"].(map[string]any)["checkin_reward_coins"]; got != float64(17) {
		t.Fatalf("checkin rate = %v, want 17", got)
	}
	// Out-of-range refused.
	if res := do(t, "PATCH", "/api/v1/admin/rates", superAccess,
		map[string]any{"unlock_default_cost_coins": 0}); res.status != 400 {
		t.Fatalf("unlock rate 0: %d, want 400", res.status)
	}
	// Live: a fresh reader's check-in pays the new rate.
	readerAccess, _, _ := register(t, "reader", "id")
	res = do(t, "POST", "/api/v1/me/streak/check-in", readerAccess, map[string]any{})
	if res.status != 200 || res.body["checkin_coins"] != float64(17) {
		t.Fatalf("check-in at new rate: %d %s", res.status, res.raw)
	}
	// Restore defaults for other tests.
	do(t, "PATCH", "/api/v1/admin/rates", superAccess, map[string]any{
		"checkin_reward_coins": origCheckin, "referral_inviter_coins": 30,
	})

	// Integrations: employee denied, super stores masked secrets.
	if res := do(t, "GET", "/api/v1/admin/integrations", adminAccess, nil); res.status != 403 {
		t.Fatalf("admin integrations: %d, want 403", res.status)
	}
	res = do(t, "PATCH", "/api/v1/admin/integrations", superAccess, map[string]any{
		"smtp_host": "smtp.example.com", "smtp_port": 587,
		"smtp_username": "mailer", "smtp_from": "AKSPEN RUSA <no-reply@example.com>",
		"smtp_password":            "smtp-secret-9876",
		"whatsapp_phone_number_id": "1234567890",
		"whatsapp_access_token":    "wa-token-secret-5432",
		"whatsapp_verify_token":    "verify-secret-1111",
	})
	if res.status != 200 {
		t.Fatalf("patch integrations: %d %s", res.status, res.raw)
	}
	if strings.Contains(res.raw, "smtp-secret-9876") ||
		strings.Contains(res.raw, "wa-token-secret-5432") {
		t.Fatal("integration secret leaked in response")
	}
	smtp := res.body["smtp"].(map[string]any)
	if smtp["password_masked"] != "••••9876" || smtp["configured"] != true {
		t.Fatalf("smtp view wrong: %v", smtp)
	}
	wa := res.body["whatsapp"].(map[string]any)
	if wa["access_token_masked"] != "••••5432" || wa["configured"] != true {
		t.Fatalf("whatsapp view wrong: %v", wa)
	}
	// Stored ciphertext is not plaintext.
	var ct string
	if err := testPool.QueryRow(context.Background(),
		`SELECT smtp_password_ciphertext FROM platform_settings WHERE id = 1`).
		Scan(&ct); err != nil {
		t.Fatal(err)
	}
	if ct == "" || strings.Contains(ct, "smtp-secret") {
		t.Fatal("smtp password not encrypted at rest")
	}
}

func TestDynamicAdminPermissionsAndUsers(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	superAccess, _ := makeStaff(t, "super_admin")
	adminAccess, _ := makeStaff(t, "admin")
	suffix := fmt.Sprintf("%d", time.Now().UnixNano()%100000000)

	// Employee cannot manage admins or grant owner-only permissions.
	if res := do(t, "GET", "/api/v1/admin/admins", adminAccess, nil); res.status != 403 {
		t.Fatalf("admin list admins: %d, want 403", res.status)
	}
	res := do(t, "POST", "/api/v1/admin/admins", superAccess, map[string]any{
		"email":    "ops-" + suffix + "@test.novelovia.dev",
		"password": "password-uji-123", "display_name": "Ops Uji",
		"permissions": []string{"reports_read", "content_moderation"},
	})
	if res.status != 201 {
		t.Fatalf("create admin: %d %s", res.status, res.raw)
	}
	newAdminID := res.body["admin"].(map[string]any)["id"].(string)
	if res := do(t, "POST", "/api/v1/admin/admins", superAccess, map[string]any{
		"email":    "ops2-" + suffix + "@test.novelovia.dev",
		"password": "password-uji-123", "display_name": "Ops Dua",
		"permissions": []string{"finance_read"},
	}); res.status != 400 {
		t.Fatalf("grant owner-only: %d, want 400", res.status)
	}

	// New admin logs in: granted queues work, ungranted denied.
	res = do(t, "POST", "/api/v1/auth/login", "", map[string]any{
		"email":    "ops-" + suffix + "@test.novelovia.dev",
		"password": "password-uji-123",
	})
	if res.status != 200 {
		t.Fatalf("new admin login: %d %s", res.status, res.raw)
	}
	opsAccess := res.body["access_token"].(string)
	if res := do(t, "GET", "/api/v1/admin/reports", opsAccess, nil); res.status != 200 {
		t.Fatalf("ops reports: %d, want 200", res.status)
	}
	if res := do(t, "GET", "/api/v1/admin/users", opsAccess, nil); res.status != 403 {
		t.Fatalf("ops users (ungranted): %d, want 403", res.status)
	}
	if res := do(t, "GET", "/api/v1/admin/moderation/content?type=novel", opsAccess, nil); res.status != 200 {
		t.Fatalf("ops moderation: %d %s, want 200", res.status, res.raw)
	}

	// Owner widens, then removes admin access entirely.
	res = do(t, "PATCH", "/api/v1/admin/admins/"+newAdminID+"/permissions",
		superAccess, map[string]any{"reset": true})
	if res.status != 200 {
		t.Fatalf("reset permissions: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/admin/users", opsAccess, nil); res.status != 200 {
		t.Fatalf("ops users after reset: %d, want 200", res.status)
	}
	res = do(t, "DELETE", "/api/v1/admin/admins/"+newAdminID, superAccess, nil)
	if res.status != 204 {
		t.Fatalf("remove admin: %d %s", res.status, res.raw)
	}
	// Demotion revokes the session family, and access tokens are
	// bound to it: the old access token dies immediately (401),
	// not at its 15-minute expiry.
	if res := do(t, "GET", "/api/v1/admin/users", opsAccess, nil); res.status != 401 {
		t.Fatalf("demoted admin users: %d, want 401 (session revoked)", res.status)
	}

	// Admin adds + deletes a regular user; deleted user cannot log in.
	res = do(t, "POST", "/api/v1/admin/users", adminAccess, map[string]any{
		"email":    "dibuat-" + suffix + "@test.novelovia.dev",
		"password": "password-uji-123", "display_name": "Dibuat Admin",
		"role": "author",
	})
	if res.status != 201 {
		t.Fatalf("admin create user: %d %s", res.status, res.raw)
	}
	createdID := res.body["user"].(map[string]any)["id"].(string)
	// Only a Super User may create staff accounts; an Admin
	// Utama creating an admin is refused 403 (AKSPEN panel
	// account creation, akspen_access_codes_test.go).
	if res := do(t, "POST", "/api/v1/admin/users", adminAccess, map[string]any{
		"email":    "jahat-" + suffix + "@test.novelovia.dev",
		"password": "password-uji-123", "display_name": "Jahat",
		"role": "admin",
	}); res.status != 403 {
		t.Fatalf("admin create staff via users: %d, want 403", res.status)
	}
	res = do(t, "DELETE", "/api/v1/admin/users/"+createdID, adminAccess, nil)
	if res.status != 204 {
		t.Fatalf("admin delete user: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/auth/login", "", map[string]any{
		"email":    "dibuat-" + suffix + "@test.novelovia.dev",
		"password": "password-uji-123",
	})
	if res.status != 401 {
		t.Fatalf("deleted user login: %d, want 401", res.status)
	}
}

func TestDynamicPayoutQueueAndModeration(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	adminAccess, _ := makeStaff(t, "admin")
	superAccess, _ := makeStaff(t, "super_admin")
	authorAccess, _, author := register(t, "author", "id")
	authorID := author["id"].(string)
	suffix := fmt.Sprintf("%d", time.Now().UnixNano()%100000000)
	verifyEmail(t, authorID)

	// Earned (matured) coins fund the withdrawal; free admin
	// adjustments cannot (covered in payout_test.go).
	seedEarned(t, authorID, 500, 20, "dyn-payout-earned-"+suffix)
	res := do(t, "POST", "/api/v1/me/payouts", authorAccess, map[string]any{
		"coins": 500, "method": "BCA", "account_name": "Penulis Tes",
		"destination":     "1234567890",
		"idempotency_key": "dyn-payout-req-" + suffix,
	})
	if res.status != 201 || res.body["payout_engine_live"] != true {
		t.Fatalf("create payout: %d %s", res.status, res.raw)
	}
	payoutID := res.body["payout"].(map[string]any)["id"].(string)

	res = do(t, "GET", "/api/v1/admin/payouts?status=pending", adminAccess, nil)
	if res.status != 200 || !strings.Contains(res.raw, payoutID) {
		t.Fatalf("admin payout queue: %d %s", res.status, res.raw)
	}
	// Decisions are owner-only; mark-paid before approve is refused.
	if res := do(t, "POST", "/api/v1/admin/payouts/"+payoutID+"/approve",
		adminAccess, map[string]any{}); res.status != 403 {
		t.Fatalf("admin approve: %d, want 403", res.status)
	}
	if res := do(t, "POST", "/api/v1/admin/payouts/"+payoutID+"/mark-paid",
		superAccess, map[string]any{"transfer_reference": "TRF-DYN"}); res.status != 409 {
		t.Fatalf("mark-paid pending: %d, want 409", res.status)
	}
	res = do(t, "POST", "/api/v1/admin/payouts/"+payoutID+"/approve",
		superAccess, map[string]any{"note": "disetujui"})
	if res.status != 200 {
		t.Fatalf("approve payout: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/admin/payouts/"+payoutID+"/mark-paid",
		superAccess, map[string]any{"transfer_reference": "TRF-DYN-" + suffix})
	if res.status != 200 ||
		res.body["payout"].(map[string]any)["status"] != "paid" {
		t.Fatalf("mark paid: %d %s", res.status, res.raw)
	}

	// Moderation: novel takedown needs reason, hides publicly,
	// restore brings it back; cover takedown + restore; delete soft.
	novelSlug := "novel-mod-" + suffix
	res = do(t, "POST", "/api/v1/author/novels", authorAccess, map[string]any{
		"title": "Novel Moderasi " + suffix, "slug": novelSlug,
		"genre": "fantasy", "language": "id", "synopsis": "uji",
		"cover_url": "https://example.com/cover.jpg",
	})
	if res.status != 201 && res.status != 200 {
		t.Fatalf("create novel: %d %s", res.status, res.raw)
	}
	if _, err := testPool.Exec(context.Background(),
		`UPDATE novels SET is_public = true WHERE slug = $1`, novelSlug); err != nil {
		t.Fatal(err)
	}
	if res := do(t, "POST", "/api/v1/admin/moderation/novel/"+novelSlug+"/takedown",
		adminAccess, map[string]any{}); res.status != 400 {
		t.Fatalf("takedown without reason: %d, want 400", res.status)
	}
	res = do(t, "POST", "/api/v1/admin/moderation/cover/"+novelSlug+"/takedown",
		adminAccess, map[string]any{"reason": "cover melanggar"})
	if res.status != 200 {
		t.Fatalf("cover takedown: %d %s", res.status, res.raw)
	}
	var cover *string
	if err := testPool.QueryRow(context.Background(),
		`SELECT cover_url FROM novels WHERE slug = $1`, novelSlug).Scan(&cover); err != nil {
		t.Fatal(err)
	}
	if cover != nil {
		t.Fatal("cover still set after takedown")
	}
	res = do(t, "POST", "/api/v1/admin/moderation/cover/"+novelSlug+"/restore",
		adminAccess, map[string]any{})
	if res.status != 200 {
		t.Fatalf("cover restore: %d %s", res.status, res.raw)
	}
	if err := testPool.QueryRow(context.Background(),
		`SELECT cover_url FROM novels WHERE slug = $1`, novelSlug).Scan(&cover); err != nil {
		t.Fatal(err)
	}
	if cover == nil || *cover != "https://example.com/cover.jpg" {
		t.Fatalf("cover not restored: %v", cover)
	}

	res = do(t, "POST", "/api/v1/admin/moderation/novel/"+novelSlug+"/takedown",
		adminAccess, map[string]any{"reason": "konten melanggar aturan"})
	if res.status != 200 {
		t.Fatalf("novel takedown: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/novels?genre=fantasy&limit=100", "", nil)
	if strings.Contains(res.raw, novelSlug) {
		t.Fatal("taken-down novel still in catalogue")
	}
	res = do(t, "POST", "/api/v1/admin/moderation/novel/"+novelSlug+"/restore",
		adminAccess, map[string]any{})
	if res.status != 200 {
		t.Fatalf("novel restore: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/admin/moderation/novel/"+novelSlug+"/delete",
		adminAccess, map[string]any{"reason": "dihapus permanen dari katalog"})
	if res.status != 200 {
		t.Fatalf("novel delete: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/admin/moderation/content?type=novel&q="+novelSlug,
		adminAccess, nil)
	if res.status != 200 || !strings.Contains(res.raw, `"deleted"`) {
		t.Fatalf("moderation list deleted novel: %d %s", res.status, res.raw)
	}
}
