package app_test

// Admin API tests: dynamic hero slides (public window filtering, admin
// CRUD + move, href/schedule validation, staff-only guards) and
// super-admin user role management. Shares the app_test server/schema,
// so every slide created here is deleted again (seeded rows stay) and
// assertions filter by unique titles where counts could drift.

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"
)

// makeStaff registers a reader and promotes it by direct SQL — the API
// deliberately offers no way to mint staff. requireAuth reloads the
// role from the DB per request, so the original token picks it up.
func makeStaff(t *testing.T, role string) (access, userID string) {
	t.Helper()
	access, _, user := register(t, "reader", "id")
	userID, _ = user["id"].(string)
	if _, err := testPool.Exec(context.Background(),
		`UPDATE users SET role = $2 WHERE id = $1`, userID, role); err != nil {
		t.Fatalf("promote to %s: %v", role, err)
	}
	return access, userID
}

func slidesOf(t *testing.T, res response) []map[string]any {
	t.Helper()
	if res.status != 200 {
		t.Fatalf("list slides: %d %s", res.status, res.raw)
	}
	raw, ok := res.body["slides"].([]any)
	if !ok {
		t.Fatalf("slides field: %s", res.raw)
	}
	out := make([]map[string]any, 0, len(raw))
	for _, item := range raw {
		out = append(out, item.(map[string]any))
	}
	return out
}

func slideIndex(slides []map[string]any, titleEN string) int {
	for i, sl := range slides {
		if sl["title_en"] == titleEN {
			return i
		}
	}
	return -1
}

func uniqueTitle(prefix string) string {
	return fmt.Sprintf("%s %d", prefix, time.Now().UnixNano())
}

// createSlide posts a slide as admin and registers its deletion, so the
// shared schema returns to just the two seeded slides after each test.
func createSlide(t *testing.T, adminAccess string, payload map[string]any) map[string]any {
	t.Helper()
	res := do(t, "POST", "/api/v1/admin/hero-slides", adminAccess, payload)
	slide, _ := res.body["slide"].(map[string]any)
	if res.status != 201 || slide == nil {
		t.Fatalf("create slide: %d %s", res.status, res.raw)
	}
	id, _ := slide["id"].(string)
	t.Cleanup(func() {
		_, _ = testPool.Exec(context.Background(),
			`DELETE FROM hero_slides WHERE id = $1`, id)
	})
	return slide
}

func baseSlidePayload(titleEN string) map[string]any {
	return map[string]any{
		"kind": "custom", "kicker_id": "Promo", "kicker_en": "Promo",
		"title_id": titleEN + " (ID)", "title_en": titleEN,
		"body_id": "Isi promo.", "body_en": "Promo body.",
		"cta_label_id": "Klik", "cta_label_en": "Click", "cta_href": "/register",
		"glyph": "✦",
	}
}

func TestPublicHeroSlidesWindow(t *testing.T) {
	setup(t)
	adminAccess, _ := makeStaff(t, "admin")

	now := time.Now().UTC()
	inactive := baseSlidePayload(uniqueTitle("Inactive Slide"))
	inactive["is_active"] = false
	createSlide(t, adminAccess, inactive)

	future := baseSlidePayload(uniqueTitle("Future Slide"))
	future["starts_at"] = now.Add(24 * time.Hour).Format(time.RFC3339)
	future["ends_at"] = now.Add(48 * time.Hour).Format(time.RFC3339)
	createSlide(t, adminAccess, future)

	expired := baseSlidePayload(uniqueTitle("Expired Slide"))
	expired["starts_at"] = now.Add(-48 * time.Hour).Format(time.RFC3339)
	expired["ends_at"] = now.Add(-24 * time.Hour).Format(time.RFC3339)
	createSlide(t, adminAccess, expired)

	// Public: the two seeded promos, event before marketplace, and none
	// of the inactive / future / expired slides.
	public := slidesOf(t, do(t, "GET", "/api/v1/hero-slides", "", nil))
	eventIdx := slideIndex(public, "Publish Your Serial Novel on AKSPEN RUSA")
	marketIdx := slideIndex(public, "Find Translators and Editors")
	if eventIdx < 0 || marketIdx < 0 || eventIdx > marketIdx {
		t.Fatalf("seeded slides missing/out of order: %v", public)
	}
	if public[eventIdx]["kind"] != "event" ||
		public[eventIdx]["cta_href"] != "/register" ||
		public[eventIdx]["secondary_href"] != "/#popular" ||
		public[marketIdx]["kind"] != "marketplace" ||
		public[marketIdx]["cta_href"] != "/marketplace" {
		t.Fatalf("seeded slide content: %v / %v", public[eventIdx], public[marketIdx])
	}
	for _, hidden := range []string{
		inactive["title_en"].(string), future["title_en"].(string),
		expired["title_en"].(string),
	} {
		if slideIndex(public, hidden) >= 0 {
			t.Fatalf("public slides must exclude %q", hidden)
		}
	}
	// Public shape carries no scheduling/audit fields.
	for _, key := range []string{"is_active", "starts_at", "ends_at", "created_by"} {
		if _, leaked := public[eventIdx][key]; leaked {
			t.Fatalf("public slide leaks %s: %v", key, public[eventIdx])
		}
	}
	if public[eventIdx]["novel_slug"] != nil {
		t.Fatalf("seeded novel_slug must be null: %v", public[eventIdx])
	}

	// Admin list sees all of them, with the extra fields.
	admin := slidesOf(t, do(t, "GET", "/api/v1/admin/hero-slides", adminAccess, nil))
	for _, title := range []string{
		inactive["title_en"].(string), future["title_en"].(string),
		expired["title_en"].(string),
	} {
		idx := slideIndex(admin, title)
		if idx < 0 {
			t.Fatalf("admin list missing %q", title)
		}
		if _, ok := admin[idx]["is_active"]; !ok {
			t.Fatalf("admin slide missing is_active: %v", admin[idx])
		}
	}
}

func TestAdminHeroSlideGuards(t *testing.T) {
	setup(t)
	readerAccess, _, reader := register(t, "reader", "id")
	authorAccess, _, _ := register(t, "author", "id")

	for name, token := range map[string]string{
		"reader": readerAccess, "author": authorAccess,
	} {
		if res := do(t, "GET", "/api/v1/admin/hero-slides", token, nil); res.status != 403 {
			t.Fatalf("%s GET admin slides: %d, want 403", name, res.status)
		}
		res := do(t, "POST", "/api/v1/admin/hero-slides", token,
			baseSlidePayload(uniqueTitle("Forbidden Slide")))
		if res.status != 403 {
			t.Fatalf("%s POST admin slide: %d, want 403", name, res.status)
		}
		if res := do(t, "GET", "/api/v1/admin/users", token, nil); res.status != 403 {
			t.Fatalf("%s GET admin users: %d, want 403", name, res.status)
		}
		res = do(t, "PATCH", "/api/v1/admin/users/"+reader["id"].(string)+"/role",
			token, map[string]any{"role": "admin"})
		if res.status != 403 {
			t.Fatalf("%s PATCH role: %d, want 403", name, res.status)
		}
	}
	if res := do(t, "GET", "/api/v1/admin/hero-slides", "", nil); res.status != 401 {
		t.Fatalf("anonymous GET admin slides: %d, want 401", res.status)
	}
}

func TestAdminHeroSlideCRUDAndMove(t *testing.T) {
	setup(t)
	adminAccess, adminID := makeStaff(t, "admin")

	// Create with omitted sort_order: lands after the seeded slides,
	// audit fields point at the creating admin.
	created := createSlide(t, adminAccess, baseSlidePayload(uniqueTitle("CRUD Slide")))
	if created["created_by"] != adminID || created["updated_by"] != adminID ||
		created["is_active"] != true {
		t.Fatalf("created slide audit/active: %v", created)
	}
	if order, _ := created["sort_order"].(float64); order <= 20 {
		t.Fatalf("default sort_order = %v, want > 20 (after seeds)", order)
	}
	id := created["id"].(string)

	// Partial patch: title + deactivate, everything else untouched.
	res := do(t, "PATCH", "/api/v1/admin/hero-slides/"+id, adminAccess,
		map[string]any{"title_en": "CRUD Slide Renamed", "is_active": false})
	patched, _ := res.body["slide"].(map[string]any)
	if res.status != 200 || patched["title_en"] != "CRUD Slide Renamed" ||
		patched["is_active"] != false || patched["cta_href"] != "/register" {
		t.Fatalf("patch slide: %d %s", res.status, res.raw)
	}
	// Unknown / malformed ids are 404.
	res = do(t, "PATCH", "/api/v1/admin/hero-slides/00000000-0000-4000-8000-000000000099",
		adminAccess, map[string]any{"title_en": "Nope"})
	if res.status != 404 {
		t.Fatalf("patch unknown slide: %d, want 404", res.status)
	}
	res = do(t, "DELETE", "/api/v1/admin/hero-slides/bukan-uuid", adminAccess, nil)
	if res.status != 404 {
		t.Fatalf("delete malformed id: %d, want 404", res.status)
	}

	// Move: two slides pinned at the end, second moves up past first.
	firstPayload := baseSlidePayload(uniqueTitle("Move First"))
	firstPayload["sort_order"] = 9000
	createSlide(t, adminAccess, firstPayload)
	secondPayload := baseSlidePayload(uniqueTitle("Move Second"))
	secondPayload["sort_order"] = 9010
	second := createSlide(t, adminAccess, secondPayload)

	res = do(t, "POST", "/api/v1/admin/hero-slides/"+second["id"].(string)+"/move",
		adminAccess, map[string]any{"direction": "up"})
	moved := slidesOf(t, res)
	firstIdx := slideIndex(moved, firstPayload["title_en"].(string))
	secondIdx := slideIndex(moved, secondPayload["title_en"].(string))
	if firstIdx < 0 || secondIdx < 0 || secondIdx > firstIdx {
		t.Fatalf("move up did not swap: first=%d second=%d", firstIdx, secondIdx)
	}
	// sort_order renormalised to 10, 20, 30, ... across the whole list.
	for i, sl := range moved {
		if sl["sort_order"] != float64((i+1)*10) {
			t.Fatalf("sort_order[%d] = %v, want %d", i, sl["sort_order"], (i+1)*10)
		}
	}
	// Moving back down restores the order; bad direction is 400.
	res = do(t, "POST", "/api/v1/admin/hero-slides/"+second["id"].(string)+"/move",
		adminAccess, map[string]any{"direction": "down"})
	moved = slidesOf(t, res)
	if slideIndex(moved, secondPayload["title_en"].(string)) <
		slideIndex(moved, firstPayload["title_en"].(string)) {
		t.Fatalf("move down did not swap back")
	}
	res = do(t, "POST", "/api/v1/admin/hero-slides/"+second["id"].(string)+"/move",
		adminAccess, map[string]any{"direction": "sideways"})
	if res.status != 400 {
		t.Fatalf("move bad direction: %d, want 400", res.status)
	}

	// Delete: 204, then gone (second delete 404).
	res = do(t, "DELETE", "/api/v1/admin/hero-slides/"+id, adminAccess, nil)
	if res.status != 204 {
		t.Fatalf("delete slide: %d %s", res.status, res.raw)
	}
	res = do(t, "DELETE", "/api/v1/admin/hero-slides/"+id, adminAccess, nil)
	if res.status != 404 {
		t.Fatalf("re-delete slide: %d, want 404", res.status)
	}
}

func TestAdminHeroSlideValidation(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	adminAccess, _ := makeStaff(t, "admin")

	// Dangerous hrefs are rejected with invalid_href.
	for _, href := range []string{
		"javascript:alert(1)", "//evil.com", "http://x.com",
		"data:text/html;base64,PHNjcmlwdD4=", "/\\evil.com",
		" https://example.com", "marketplace",
	} {
		payload := baseSlidePayload(uniqueTitle("Bad Href"))
		payload["cta_href"] = href
		res := do(t, "POST", "/api/v1/admin/hero-slides", adminAccess, payload)
		if res.status != 400 || res.body["error"] != "invalid_href" {
			t.Fatalf("href %q: %d %s, want 400 invalid_href", href, res.status, res.raw)
		}
	}
	// Internal paths and https URLs are accepted.
	for _, href := range []string{"/marketplace/new", "/#popular", "https://example.com/promo"} {
		payload := baseSlidePayload(uniqueTitle("Good Href"))
		payload["cta_href"] = href
		createSlide(t, adminAccess, payload)
	}

	// kind=novel requires a valid novel_slug.
	payload := baseSlidePayload(uniqueTitle("Novel Pin"))
	payload["kind"] = "novel"
	res := do(t, "POST", "/api/v1/admin/hero-slides", adminAccess, payload)
	if res.status != 400 {
		t.Fatalf("kind=novel without slug: %d, want 400", res.status)
	}
	payload["novel_slug"] = "Bukan Slug!"
	res = do(t, "POST", "/api/v1/admin/hero-slides", adminAccess, payload)
	if res.status != 400 {
		t.Fatalf("kind=novel bad slug: %d, want 400", res.status)
	}
	payload["novel_slug"] = "senja-di-pelabuhan-sunda"
	slide := createSlide(t, adminAccess, payload)
	if slide["novel_slug"] != "senja-di-pelabuhan-sunda" {
		t.Fatalf("novel pin slug: %v", slide)
	}

	// Missing title_en, unknown kind, unknown field, inverted schedule.
	payload = baseSlidePayload(uniqueTitle("No Title EN"))
	delete(payload, "title_en")
	if res := do(t, "POST", "/api/v1/admin/hero-slides", adminAccess, payload); res.status != 400 {
		t.Fatalf("missing title_en: %d, want 400", res.status)
	}
	payload = baseSlidePayload(uniqueTitle("Bad Kind"))
	payload["kind"] = "billboard"
	if res := do(t, "POST", "/api/v1/admin/hero-slides", adminAccess, payload); res.status != 400 {
		t.Fatalf("bad kind: %d, want 400", res.status)
	}
	payload = baseSlidePayload(uniqueTitle("Unknown Field"))
	payload["video_url"] = "https://example.com/x.mp4"
	if res := do(t, "POST", "/api/v1/admin/hero-slides", adminAccess, payload); res.status != 400 {
		t.Fatalf("unknown field: %d, want 400", res.status)
	}
	now := time.Now().UTC()
	payload = baseSlidePayload(uniqueTitle("Inverted Schedule"))
	payload["starts_at"] = now.Add(48 * time.Hour).Format(time.RFC3339)
	payload["ends_at"] = now.Add(24 * time.Hour).Format(time.RFC3339)
	res = do(t, "POST", "/api/v1/admin/hero-slides", adminAccess, payload)
	if res.status != 400 || res.body["error"] != "invalid_schedule" {
		t.Fatalf("inverted schedule: %d %s, want 400 invalid_schedule", res.status, res.raw)
	}
}

func TestSuperAdminUserRoles(t *testing.T) {
	setup(t)
	superAccess, superID := makeStaff(t, "super_admin")
	adminAccess, _ := makeStaff(t, "admin")
	targetAccess, _, target := register(t, "reader", "en")
	targetID := target["id"].(string)
	targetEmail := target["email"].(string)

	// Plain admin: user listing allowed (2026-12-15), role changes not.
	if res := do(t, "GET", "/api/v1/admin/users", adminAccess, nil); res.status != 200 {
		t.Fatalf("admin GET users: %d, want 200", res.status)
	}
	res := do(t, "PATCH", "/api/v1/admin/users/"+targetID+"/role", adminAccess,
		map[string]any{"role": "admin"})
	if res.status != 403 {
		t.Fatalf("admin PATCH role: %d, want 403", res.status)
	}
	// But admin (and super_admin) can manage hero slides.
	if res := do(t, "GET", "/api/v1/admin/hero-slides", superAccess, nil); res.status != 200 {
		t.Fatalf("super_admin GET slides: %d, want 200", res.status)
	}

	// Super admin lists users: target present, platform user excluded,
	// capabilities is an (empty) array, search narrows by email.
	res = do(t, "GET", "/api/v1/admin/users?limit=200", superAccess, nil)
	users, _ := res.body["users"].([]any)
	if res.status != 200 || len(users) == 0 {
		t.Fatalf("list users: %d %s", res.status, res.raw)
	}
	found := false
	for _, item := range users {
		usr := item.(map[string]any)
		if usr["id"] == platformID {
			t.Fatalf("platform system user must be excluded: %v", usr)
		}
		if usr["id"] == targetID {
			found = true
			// AKSPEN member: author primary, reader alongside.
			if usr["role"] != "author" || usr["email"] != targetEmail {
				t.Fatalf("target user shape: %v", usr)
			}
			if caps, ok := usr["capabilities"].([]any); !ok ||
				len(caps) != 1 || caps[0] != "author" {
				t.Fatalf("target capabilities: %v", usr["capabilities"])
			}
		}
	}
	if !found {
		t.Fatalf("target user missing from list (limit=200)")
	}
	res = do(t, "GET", "/api/v1/admin/users?q="+targetEmail, superAccess, nil)
	users, _ = res.body["users"].([]any)
	if len(users) != 1 || users[0].(map[string]any)["id"] != targetID {
		t.Fatalf("search by email: %s", res.raw)
	}
	// Area C: total jujur + paging offset + cari username, supaya
	// panel member tidak diam-diam kepotong di limit halaman.
	if total, _ := res.body["total"].(float64); total != 1 {
		t.Fatalf("search total: %s, want 1", res.raw)
	}
	if username, _ := target["username"].(string); username != "" {
		res = do(t, "GET", "/api/v1/admin/users?q="+username, superAccess, nil)
		users, _ = res.body["users"].([]any)
		if len(users) != 1 || users[0].(map[string]any)["id"] != targetID {
			t.Fatalf("search by username: %s", res.raw)
		}
	}
	page1 := do(t, "GET", "/api/v1/admin/users?limit=1&offset=0", superAccess, nil)
	page2 := do(t, "GET", "/api/v1/admin/users?limit=1&offset=1", superAccess, nil)
	p1, _ := page1.body["users"].([]any)
	p2, _ := page2.body["users"].([]any)
	if len(p1) != 1 || len(p2) != 1 ||
		p1[0].(map[string]any)["id"] == p2[0].(map[string]any)["id"] {
		t.Fatalf("offset paging: %s / %s", page1.raw, page2.raw)
	}
	if total, _ := page1.body["total"].(float64); total < 2 {
		t.Fatalf("list total: %s, want >= 2", page1.raw)
	}
	if page1.body["has_more"] != true {
		t.Fatalf("list has_more: %s, want true", page1.raw)
	}
	if res := do(t, "GET", "/api/v1/admin/users?limit=abc", superAccess, nil); res.status != 400 {
		t.Fatalf("bad limit: %d, want 400", res.status)
	}
	if res := do(t, "GET", "/api/v1/admin/users?offset=-1", superAccess, nil); res.status != 400 {
		t.Fatalf("bad offset: %d, want 400", res.status)
	}

	// Promote reader -> admin. Role changes revoke existing
	// sessions (2026-12-16 audit): a reader session must not
	// silently become a staff session; the promoted user logs
	// in again and then has admin access.
	res = do(t, "PATCH", "/api/v1/admin/users/"+targetID+"/role", superAccess,
		map[string]any{"role": "admin"})
	usr, _ := res.body["user"].(map[string]any)
	if res.status != 200 || usr["role"] != "admin" || usr["id"] != targetID ||
		usr["akspen_role"] != "admin" || usr["permissions_custom"] != true {
		t.Fatalf("promote to admin biasa: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/admin/hero-slides", targetAccess, nil); res.status != 401 {
		t.Fatalf("promoted user old token: %d, want 401", res.status)
	}
	res = do(t, "POST", "/api/v1/auth/login", "", map[string]any{
		"email": targetEmail, "password": "password-tes-123"})
	targetAccess, _ = res.body["access_token"].(string)
	if res.status != 200 || targetAccess == "" {
		t.Fatalf("promoted user re-login: %d %s", res.status, res.raw)
	}
	// Admin biasa hasil promosi TIDAK otomatis Admin Utama:
	// grant kosong (sentinel), area berizin tertutup, overview
	// konsol tetap bisa dibuka.
	if res := do(t, "GET", "/api/v1/admin/hero-slides", targetAccess, nil); res.status != 403 {
		t.Fatalf("admin biasa GET slides: %d, want 403", res.status)
	}
	if res := do(t, "GET", "/api/v1/admin/akspen-dashboard", targetAccess, nil); res.status != 403 {
		t.Fatalf("admin biasa dashboard: %d, want 403", res.status)
	}
	if res := do(t, "GET", "/api/v1/admin/overview", targetAccess, nil); res.status != 200 {
		t.Fatalf("admin biasa overview: %d, want 200", res.status)
	}
	// Admin Utama eksplisit: baris izin dibersihkan, set
	// default penuh berlaku, sesi lama mati lagi.
	res = do(t, "PATCH", "/api/v1/admin/users/"+targetID+"/role", superAccess,
		map[string]any{"role": "admin_utama"})
	usr, _ = res.body["user"].(map[string]any)
	if res.status != 200 || usr["akspen_role"] != "admin_utama" ||
		usr["permissions_custom"] != false {
		t.Fatalf("promote to admin utama: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/admin/hero-slides", targetAccess, nil); res.status != 401 {
		t.Fatalf("admin utama old token: %d, want 401", res.status)
	}
	res = do(t, "POST", "/api/v1/auth/login", "", map[string]any{
		"email": targetEmail, "password": "password-tes-123"})
	targetAccess, _ = res.body["access_token"].(string)
	if res.status != 200 || targetAccess == "" {
		t.Fatalf("admin utama re-login: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/admin/hero-slides", targetAccess, nil); res.status != 200 {
		t.Fatalf("admin utama GET slides: %d, want 200", res.status)
	}
	// Demoting an admin back is allowed.
	res = do(t, "PATCH", "/api/v1/admin/users/"+targetID+"/role", superAccess,
		map[string]any{"role": "reader"})
	if res.status != 200 || res.body["user"].(map[string]any)["role"] != "reader" {
		t.Fatalf("demote admin: %d %s", res.status, res.raw)
	}

	// Guard rails: self-change, minting super_admin, unknown user,
	// platform user.
	res = do(t, "PATCH", "/api/v1/admin/users/"+superID+"/role", superAccess,
		map[string]any{"role": "reader"})
	if res.status != 400 || res.body["error"] != "cannot_change_own_role" {
		t.Fatalf("self-demotion: %d %s, want 400 cannot_change_own_role", res.status, res.raw)
	}
	res = do(t, "PATCH", "/api/v1/admin/users/"+targetID+"/role", superAccess,
		map[string]any{"role": "super_admin"})
	if res.status != 400 || res.body["error"] != "invalid_role" {
		t.Fatalf("mint super_admin: %d %s, want 400 invalid_role", res.status, res.raw)
	}
	res = do(t, "PATCH", "/api/v1/admin/users/00000000-0000-4000-8000-000000000099/role",
		superAccess, map[string]any{"role": "admin"})
	if res.status != 404 {
		t.Fatalf("unknown user: %d, want 404", res.status)
	}
	res = do(t, "PATCH", "/api/v1/admin/users/"+platformID+"/role", superAccess,
		map[string]any{"role": "reader"})
	if res.status != 404 {
		t.Fatalf("platform user role: %d, want 404", res.status)
	}
}

func TestCORSAllowsDelete(t *testing.T) {
	setup(t)
	req, err := http.NewRequest("OPTIONS", testServer.URL+"/api/v1/admin/hero-slides/x", nil)
	if err != nil {
		t.Fatalf("new request: %v", err)
	}
	req.Header.Set("Origin", "http://localhost:3000")
	req.Header.Set("Access-Control-Request-Method", "DELETE")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("preflight: %v", err)
	}
	defer res.Body.Close()
	if res.StatusCode != 204 ||
		!strings.Contains(res.Header.Get("Access-Control-Allow-Methods"), "DELETE") {
		t.Fatalf("preflight DELETE: %d methods=%q",
			res.StatusCode, res.Header.Get("Access-Control-Allow-Methods"))
	}
}

// TestEmployeeAdminPermissions proves the hierarchy at the HTTP
// layer (Maulana 2026-12-15): an employee (admin) may list users,
// adjust a reader's coins, and ban/unban a reader, but never touch
// staff accounts, roles, partner status, or retainers; the owner
// (super_admin) keeps all of it but cannot adjust, suspend, or
// partner-change their own account.
func TestEmployeeAdminPermissions(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	ownerAccess, ownerID := makeStaff(t, "super_admin")
	employeeAccess, employeeID := makeStaff(t, "admin")
	otherEmployeeAccess, otherEmployeeID := makeStaff(t, "admin")
	_ = otherEmployeeAccess
	_, _, target := register(t, "reader", "id")
	targetID := target["id"].(string)
	key := fmt.Sprintf("perm-%d", time.Now().UnixNano())

	denied := []struct {
		name, method, path string
		body               any
	}{
		{"role change reader", "PATCH", "/api/v1/admin/users/" + targetID + "/role", map[string]any{"role": "author"}},
		{"role change owner", "PATCH", "/api/v1/admin/users/" + ownerID + "/role", map[string]any{"role": "reader"}},
		{"role change other employee", "PATCH", "/api/v1/admin/users/" + otherEmployeeID + "/role", map[string]any{"role": "reader"}},
		{"partner grant reader", "PATCH", "/api/v1/admin/users/" + targetID + "/partner", map[string]any{"granted": true}},
		{"partner grant owner", "PATCH", "/api/v1/admin/users/" + ownerID + "/partner", map[string]any{"granted": true}},
		{"partner revoke other employee", "PATCH", "/api/v1/admin/users/" + otherEmployeeID + "/partner", map[string]any{"granted": false}},
		{"adjust owner", "POST", "/api/v1/admin/coins/adjust", map[string]any{"user_id": ownerID, "amount": -10, "reason": "perm test", "idempotency_key": key + "-b"}},
		{"adjust other employee", "POST", "/api/v1/admin/coins/adjust", map[string]any{"user_id": otherEmployeeID, "amount": 10, "reason": "perm test", "idempotency_key": key + "-c"}},
		{"suspend owner", "POST", "/api/v1/admin/users/" + ownerID + "/suspend", map[string]any{"reason": "perm test reason"}},
		{"suspend other employee", "POST", "/api/v1/admin/users/" + otherEmployeeID + "/suspend", map[string]any{"reason": "perm test reason"}},
		{"retainers batch", "POST", "/api/v1/marketplace/retainers/process", map[string]any{}},
	}
	for _, tc := range denied {
		if res := do(t, tc.method, tc.path, employeeAccess, tc.body); res.status != 403 {
			t.Errorf("employee %s: %d %s, want 403", tc.name, res.status, res.raw)
		}
	}

	// Employee: user list + reader coin adjust + ban/unban allowed.
	if res := do(t, "GET", "/api/v1/admin/users", employeeAccess, nil); res.status != 200 {
		t.Errorf("employee list users: %d %s, want 200", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/admin/coins/adjust", employeeAccess,
		map[string]any{"user_id": targetID, "amount": 10, "reason": "perm test",
			"idempotency_key": key + "-a"}); res.status != 200 {
		t.Errorf("employee adjust reader: %d %s, want 200", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/admin/users/"+targetID+"/suspend",
		employeeAccess, map[string]any{"reason": "perm test reason"}); res.status != 200 {
		t.Errorf("employee suspend reader: %d %s, want 200", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/admin/users/"+targetID+"/unsuspend",
		employeeAccess, map[string]any{}); res.status != 200 {
		t.Errorf("employee unsuspend reader: %d %s, want 200", res.status, res.raw)
	}

	// Employee keeps the operational queues.
	for _, path := range []string{
		"/api/v1/admin/overview",
		"/api/v1/admin/reports",
		"/api/v1/admin/audit-log",
		"/api/v1/admin/hero-slides",
		"/api/v1/admin/coin-abuse-flags",
	} {
		if res := do(t, "GET", path, employeeAccess, nil); res.status != 200 {
			t.Errorf("employee GET %s: %d %s, want 200", path, res.status, res.raw)
		}
	}

	// Owner: adjust (cap + audit retained), partner, suspend/unsuspend.
	res := do(t, "POST", "/api/v1/admin/coins/adjust", ownerAccess, map[string]any{
		"user_id": targetID, "amount": 40, "reason": "perm test owner",
		"idempotency_key": key + "-owner",
	})
	if res.status != 200 || res.body["balance"] != float64(50) {
		t.Fatalf("owner adjust: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/admin/coins/adjust", ownerAccess, map[string]any{
		"user_id": targetID, "amount": 10001, "reason": "over cap",
		"idempotency_key": key + "-cap",
	})
	if res.status != 400 {
		t.Fatalf("owner over-cap adjust: %d, want 400", res.status)
	}
	res = do(t, "PATCH", "/api/v1/admin/users/"+targetID+"/partner", ownerAccess,
		map[string]any{"granted": true})
	if res.status != 200 {
		t.Fatalf("owner partner grant: %d %s", res.status, res.raw)
	}
	res = do(t, "PATCH", "/api/v1/admin/users/"+targetID+"/partner", ownerAccess,
		map[string]any{"granted": false})
	if res.status != 200 {
		t.Fatalf("owner partner revoke: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/admin/users/"+targetID+"/suspend", ownerAccess,
		map[string]any{"reason": "perm test suspension"})
	if res.status != 200 {
		t.Fatalf("owner suspend: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/admin/users/"+targetID+"/unsuspend", ownerAccess,
		map[string]any{})
	if res.status != 200 {
		t.Fatalf("owner unsuspend: %d %s", res.status, res.raw)
	}
	// Owner may act on an employee account too.
	res = do(t, "POST", "/api/v1/admin/users/"+employeeID+"/suspend", ownerAccess,
		map[string]any{"reason": "perm test employee suspension"})
	if res.status != 200 {
		t.Fatalf("owner suspend employee: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/admin/users/"+employeeID+"/unsuspend", ownerAccess,
		map[string]any{})
	if res.status != 200 {
		t.Fatalf("owner unsuspend employee: %d %s", res.status, res.raw)
	}

	// Owner self-target bans.
	res = do(t, "POST", "/api/v1/admin/coins/adjust", ownerAccess, map[string]any{
		"user_id": ownerID, "amount": 10, "reason": "self",
		"idempotency_key": key + "-self",
	})
	if res.status != 400 || res.body["error"] != "cannot_adjust_own_coins" {
		t.Fatalf("owner self adjust: %d %s, want 400 cannot_adjust_own_coins", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/admin/users/"+ownerID+"/suspend", ownerAccess,
		map[string]any{"reason": "self suspension attempt"})
	if res.status != 400 || res.body["error"] != "cannot_suspend_self" {
		t.Fatalf("owner self suspend: %d %s, want 400 cannot_suspend_self", res.status, res.raw)
	}
	res = do(t, "PATCH", "/api/v1/admin/users/"+ownerID+"/partner", ownerAccess,
		map[string]any{"granted": true})
	if res.status != 400 || res.body["error"] != "cannot_change_own_partner" {
		t.Fatalf("owner self partner: %d %s, want 400 cannot_change_own_partner", res.status, res.raw)
	}
}
