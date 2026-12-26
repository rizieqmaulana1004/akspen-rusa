package app_test

// Regression tests for the 2026-12-16 backend audit fixes:
// chat granular permission, weak passwords on every door,
// stale suspended_until, hero private-novel leak, and the
// moderation-takedown gates on reader/unlock/republish.

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"
)

func TestAuditStrippedAdminCannotUseChatConsole(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	adminAccess, adminID := makeStaff(t, "admin")
	readerAccess, _, _ := register(t, "reader", "id")
	res := do(t, "POST", "/api/v1/chat/support", readerAccess,
		map[string]any{"body": "tolong, koin saya hilang"})
	support, _ := res.body["conversation"].(map[string]any)
	if res.status != 200 || support == nil {
		t.Fatalf("support start: %d %s", res.status, res.raw)
	}
	supportID, _ := support["id"].(string)

	// Default employee set includes chat_manage.
	if res := do(t, "GET", "/api/v1/admin/chat/conversations", adminAccess, nil); res.status != 200 {
		t.Fatalf("default admin chat inbox: %d %s", res.status, res.raw)
	}
	// Strip to a custom set without chat_manage.
	if _, err := testPool.Exec(context.Background(),
		`INSERT INTO admin_permissions (user_id, permission)
		 VALUES ($1, 'custom_set'), ($1, 'flags_resolve')`, adminID); err != nil {
		t.Fatalf("strip permissions: %v", err)
	}
	t.Cleanup(func() {
		_, _ = testPool.Exec(context.Background(),
			`DELETE FROM admin_permissions WHERE user_id = $1`, adminID)
	})
	for _, tc := range []struct {
		method, path string
		body         any
	}{
		{"GET", "/api/v1/admin/chat/conversations", nil},
		{"GET", "/api/v1/admin/chat/conversations?kind=all", nil},
		{"GET", "/api/v1/admin/chat/conversations/" + supportID + "/messages", nil},
		{"POST", "/api/v1/admin/chat/conversations/" + supportID + "/messages",
			map[string]any{"body": "halo"}},
		{"POST", "/api/v1/admin/chat/conversations/" + supportID + "/status",
			map[string]any{"status": "closed"}},
		{"GET", "/api/v1/admin/chat/reports", nil},
	} {
		if res := do(t, tc.method, tc.path, adminAccess, tc.body); res.status != http.StatusForbidden {
			t.Fatalf("stripped admin %s %s: %d %s, want 403",
				tc.method, tc.path, res.status, res.raw)
		}
	}
}

func TestAuditWeakPasswordEveryDoor(t *testing.T) {
	setup(t)
	readerAccess, _, _ := register(t, "reader", "id")
	res := do(t, "POST", "/api/v1/me/change-password", readerAccess,
		map[string]any{"current_password": "password-tes-123",
			"new_password": "password123"})
	if res.status != 400 || !strings.Contains(res.raw, "password_too_weak") {
		t.Fatalf("change to weak: %d %s", res.status, res.raw)
	}
	superAccess, _ := makeStaff(t, "super_admin")
	res = do(t, "POST", "/api/v1/admin/admins", superAccess, map[string]any{
		"email": uniqueEmail("adminlemah"), "password": "admin12345",
		"display_name": "Admin Lemah",
	})
	if res.status != 400 {
		t.Fatalf("create admin weak password: %d %s, want 400", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/admin/admins", superAccess, map[string]any{
		"email": uniqueEmail("adminbarukuat"), "password": "Kuda-Lumping-987!",
		"display_name": "Admin Baru", "role": "super_admin",
	})
	admin, _ := res.body["admin"].(map[string]any)
	if res.status != 201 || admin == nil || admin["role"] != "admin" {
		t.Fatalf("create admin (role must stay admin): %d %s", res.status, res.raw)
	}
	// Employee admin cannot create another admin.
	employeeAccess, _ := makeStaff(t, "admin")
	res = do(t, "POST", "/api/v1/admin/admins", employeeAccess, map[string]any{
		"email": uniqueEmail("adminilegal"), "password": "Kuda-Lumping-987!",
		"display_name": "Ilegal",
	})
	if res.status != http.StatusForbidden {
		t.Fatalf("employee create admin: %d %s, want 403", res.status, res.raw)
	}
}

func TestAuditSuspendClearsStaleDeadline(t *testing.T) {
	setup(t)
	adminAccess, _ := makeStaff(t, "admin")
	_, _, victim := register(t, "reader", "id")
	victimID, _ := victim["id"].(string)
	victimEmail, _ := victim["email"].(string)
	// Lapsed temporary suspension, never lazily cleared.
	if _, err := testPool.Exec(context.Background(),
		`UPDATE users SET suspended_at = now() - interval '2 days',
		        suspended_until = now() - interval '1 day'
		  WHERE id = $1`, victimID); err != nil {
		t.Fatalf("seed lapsed suspension: %v", err)
	}
	res := do(t, "POST", "/api/v1/admin/users/"+victimID+"/suspend",
		adminAccess, map[string]any{"reason": "pelanggaran berulang"})
	if res.status != 200 {
		t.Fatalf("suspend after lapsed temp: %d %s", res.status, res.raw)
	}
	var until *time.Time
	if err := testPool.QueryRow(context.Background(),
		`SELECT suspended_until FROM users WHERE id = $1`, victimID).
		Scan(&until); err != nil || until != nil {
		t.Fatalf("suspended_until = %v (err %v), want NULL", until, err)
	}
	res = do(t, "POST", "/api/v1/auth/login", "", map[string]any{
		"email": victimEmail, "password": "password-tes-123"})
	if res.status != http.StatusForbidden {
		t.Fatalf("login while permanently suspended: %d %s", res.status, res.raw)
	}
}

func TestAuditHeroBannerPrivateNovelHidden(t *testing.T) {
	setup(t)
	adminAccess, _ := makeStaff(t, "admin")
	authorAccess, _, _ := register(t, "author", "id")
	slug := fmt.Sprintf("privat-%d", time.Now().UnixNano())
	res := do(t, "POST", "/api/v1/author/novels", authorAccess, map[string]any{
		"title": "Novel Privat " + slug, "slug": slug, "genre": "fantasy",
		"language": "id", "synopsis": "rahasia dapur",
	})
	if res.status != 201 {
		t.Fatalf("create private novel: %d %s", res.status, res.raw)
	}
	// Banner-kind slide carrying the private novel's slug: the
	// public payload must not join its synopsis/title/cover.
	res = do(t, "POST", "/api/v1/admin/hero-slides", adminAccess, map[string]any{
		"kind": "banner", "title_id": "Promo Privat", "title_en": "Private Promo",
		"image_url": "https://example.com/banner.png", "novel_slug": slug,
		"is_active": true,
	})
	if res.status != 201 {
		t.Fatalf("create hero slide: %d %s", res.status, res.raw)
	}
	slide, _ := res.body["slide"].(map[string]any)
	slideID, _ := slide["id"].(string)
	t.Cleanup(func() {
		_, _ = testPool.Exec(context.Background(),
			`DELETE FROM hero_slides WHERE id = $1`, slideID)
	})
	res = do(t, "GET", "/api/v1/hero-slides", "", nil)
	if strings.Contains(res.raw, slug) || strings.Contains(res.raw, "rahasia dapur") {
		t.Fatalf("public hero leaks private novel: %s", res.raw)
	}
}

func TestAuditModerationHiddenChapterGates(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	adminAccess, _ := makeStaff(t, "admin")
	authorAccess, _, _ := register(t, "author", "id")
	readerAccess, _, _ := register(t, "reader", "id")
	slug := makeNovel(t, authorAccess, []int{50}, []bool{true})
	chapterID := chapterIDByNumber(t, slug, 1)

	res := do(t, "POST", "/api/v1/admin/moderation/chapter/"+chapterID+"/takedown",
		adminAccess, map[string]any{"reason": "konten melanggar"})
	if res.status != 200 {
		t.Fatalf("chapter takedown: %d %s", res.status, res.raw)
	}
	// Author cannot republish it, single or bulk.
	res = do(t, "PATCH", "/api/v1/author/novels/"+slug+"/chapters/1",
		authorAccess, map[string]any{"is_published": true})
	if res.status != http.StatusForbidden ||
		!strings.Contains(res.raw, "chapter_taken_down") {
		t.Fatalf("author republish hidden: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters/bulk",
		authorAccess, map[string]any{
			"ids": []string{chapterID}, "action": "publish"})
	if res.status != http.StatusForbidden {
		t.Fatalf("bulk republish hidden: %d %s", res.status, res.raw)
	}
	// Reader: no content, no unlock charge path, no heartbeat.
	if res := do(t, "GET", "/api/v1/novels/"+slug+"/chapters/1",
		readerAccess, nil); res.status != http.StatusNotFound {
		t.Fatalf("reader hidden chapter: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/chapters/"+chapterID+"/unlock",
		readerAccess, map[string]any{}); res.status != http.StatusNotFound {
		t.Fatalf("unlock hidden chapter: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/reading/heartbeat", readerAccess,
		map[string]any{"chapter_id": chapterID, "scroll_percent": 90}); res.status != http.StatusNotFound {
		t.Fatalf("heartbeat hidden chapter: %d %s", res.status, res.raw)
	}
	// Even if some other path flips is_published back on, the
	// moderation gate itself keeps readers out.
	if _, err := testPool.Exec(context.Background(),
		`UPDATE chapters SET is_published = true WHERE id = $1`,
		chapterID); err != nil {
		t.Fatalf("flip published: %v", err)
	}
	if res := do(t, "GET", "/api/v1/novels/"+slug+"/chapters/1",
		readerAccess, nil); res.status != http.StatusNotFound ||
		strings.Contains(res.raw, "kata") {
		t.Fatalf("reader hidden-but-published: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/chapters/"+chapterID+"/unlock",
		readerAccess, map[string]any{}); res.status != http.StatusNotFound {
		t.Fatalf("unlock hidden-but-published: %d %s", res.status, res.raw)
	}
	// Staff restore brings it back.
	res = do(t, "POST", "/api/v1/admin/moderation/chapter/"+chapterID+"/restore",
		adminAccess, map[string]any{})
	if res.status != 200 {
		t.Fatalf("chapter restore: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/novels/"+slug+"/chapters/1",
		readerAccess, nil); res.status != http.StatusForbidden {
		// Locked again for the reader (paywall), not 404.
		t.Fatalf("reader restored locked chapter: %d %s", res.status, res.raw)
	}
}

func TestAuditRoleChangeRevokesSessionsAndGrants(t *testing.T) {
	setup(t)
	superAccess, _ := makeStaff(t, "super_admin")
	targetAccess, targetRefresh, target := register(t, "reader", "id")
	targetID, _ := target["id"].(string)
	res := do(t, "PATCH", "/api/v1/admin/users/"+targetID+"/role",
		superAccess, map[string]any{"role": "admin"})
	if res.status != 200 {
		t.Fatalf("promote: %d %s", res.status, res.raw)
	}
	// Old reader session must not silently become a staff session.
	if res := do(t, "GET", "/api/v1/me", targetAccess, nil); res.status != http.StatusUnauthorized {
		t.Fatalf("old access after promote: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/auth/refresh", "",
		map[string]any{"refresh_token": targetRefresh}); res.status != http.StatusUnauthorized {
		t.Fatalf("old refresh after promote: %d %s", res.status, res.raw)
	}
}
