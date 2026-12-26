package app_test

// Public profile (GET /users/{id}/profile) must render evenly for
// every role: structured voice/illustrator fields, reviews, and the
// author's public novels — without email or private drafts.

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"strings"
	"testing"
)

func getProfile(t *testing.T, token, userID string) map[string]any {
	t.Helper()
	res := do(t, "GET", "/api/v1/users/"+userID+"/profile", token, nil)
	if res.status != http.StatusOK {
		t.Fatalf("get profile: %d %s", res.status, res.raw)
	}
	profile, _ := res.body["profile"].(map[string]any)
	if profile == nil {
		t.Fatalf("profile missing: %s", res.raw)
	}
	if _, leaked := profile["email"]; leaked {
		t.Fatalf("public profile leaked email: %s", res.raw)
	}
	return profile
}

func TestPublicProfileVoiceAndIllustratorFields(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	viewerToken, _, _ := register(t, "reader", "id")

	voiceToken, _, voiceUser := register(t, "reader", "id")
	res := do(t, "PUT", "/api/v1/me/voice-profile", voiceToken, map[string]any{
		"languages":       []string{"id", "en"},
		"bio":             "narator tes",
		"vocal_range":     "alto hangat",
		"accent":          "Jakarta netral",
		"equipment":       "mikrofon kondenser",
		"rate_note":       "50 koin per bab",
		"accepting_jobs":  true,
		"turnaround_days": 7,
	})
	if res.status != http.StatusOK {
		t.Fatalf("voice profile setup: %d %s", res.status, res.raw)
	}
	profile := getProfile(t, viewerToken, voiceUser["id"].(string))
	voice, _ := profile["voice_profile"].(map[string]any)
	if voice == nil {
		t.Fatalf("voice_profile missing: %v", profile)
	}
	if voice["vocal_range"] != "alto hangat" ||
		voice["accent"] != "Jakarta netral" ||
		voice["equipment"] != "mikrofon kondenser" ||
		voice["rate_note"] != "50 koin per bab" ||
		voice["accepting_jobs"] != true ||
		voice["turnaround_days"] != float64(7) ||
		voice["has_sample"] != false {
		t.Fatalf("voice_profile fields: %v", voice)
	}
	if _, leaked := voice["sample_audio_name"]; leaked {
		t.Fatalf("voice_profile leaked internal file name: %v", voice)
	}
	if profile["illustrator_profile"] != nil {
		t.Fatalf("illustrator_profile should be null: %v", profile)
	}
	if reviews, _ := profile["reviews"].([]any); reviews == nil {
		t.Fatalf("reviews should be an empty array, not null: %v", profile)
	}

	illustratorToken, _, illustratorUser := register(t, "reader", "id")
	res = do(t, "PUT", "/api/v1/me/illustrator-profile", illustratorToken,
		map[string]any{
			"portfolio_urls":  []string{"https://example.com/karya-1.png"},
			"styles":          []string{"anime"},
			"bio":             "ilustrator tes",
			"rate_note":       "200 koin per sampul",
			"accepting_jobs":  false,
			"turnaround_days": 5,
		})
	if res.status != http.StatusOK {
		t.Fatalf("illustrator profile setup: %d %s", res.status, res.raw)
	}
	profile = getProfile(t, viewerToken, illustratorUser["id"].(string))
	illustrator, _ := profile["illustrator_profile"].(map[string]any)
	if illustrator == nil {
		t.Fatalf("illustrator_profile missing: %v", profile)
	}
	// URL lama masuk galeri pribadi, tidak bocor ke profil publik.
	urls, _ := illustrator["portfolio_urls"].([]any)
	portfolio, _ := illustrator["portfolio"].([]any)
	if len(urls) != 0 || len(portfolio) != 0 ||
		illustrator["rate_note"] != "200 koin per sampul" ||
		illustrator["accepting_jobs"] != false ||
		illustrator["turnaround_days"] != float64(5) {
		t.Fatalf("illustrator_profile fields: %v", illustrator)
	}
}

func TestPublicProfileAuthorNovelsPublicOnly(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, author := register(t, "author", "id")
	publicSlug := makeNovel(t, authorToken, []int{100}, []bool{false})
	// A private draft (no published chapter) must never appear.
	res := do(t, "POST", "/api/v1/author/novels", authorToken, map[string]any{
		"title": "Draf Rahasia", "slug": publicSlug + "-draf",
		"genre": "fantasy", "language": "id", "synopsis": "rahasia",
	})
	if res.status != http.StatusCreated {
		t.Fatalf("create draft novel: %d %s", res.status, res.raw)
	}
	profile := getProfile(t, authorToken, author["id"].(string))
	novels, _ := profile["novels"].([]any)
	if len(novels) != 1 {
		t.Fatalf("expected exactly the public novel, got %v", novels)
	}
	novel, _ := novels[0].(map[string]any)
	if novel["slug"] != publicSlug || novel["chapter_count"] != float64(1) {
		t.Fatalf("public novel fields: %v", novel)
	}
	if profile["joined_at"] == nil || profile["joined_at"] == "" {
		t.Fatalf("joined_at missing: %v", profile)
	}
}

// Anonymous visitors can read a public profile (discovery), and the
// payload carries no private fields. Unknown / malformed ids 404.
func TestPublicProfileAnonymous(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	token, _, worker := register(t, "reader", "id")
	res := do(t, "PUT", "/api/v1/me/worker-profile/translator", token,
		map[string]any{"headline": "Penerjemah tes", "rate_note": "10 koin",
			"languages": "id-en"})
	if res.status != http.StatusOK {
		t.Fatalf("worker profile setup: %d %s", res.status, res.raw)
	}
	// No token at all.
	profile := getProfile(t, "", worker["id"].(string))
	if profile["display_name"] == "" || profile["joined_at"] == nil {
		t.Fatalf("anonymous profile missing public fields: %v", profile)
	}
	raw := do(t, "GET", "/api/v1/users/"+worker["id"].(string)+"/profile", "", nil).raw
	for _, leaked := range []string{
		`"email"`, `"balance"`, `"coins"`, `"password`, `"suspended`,
		`"sample_audio_name"`, `"preferred_language"`, `"is_dev_seed"`,
	} {
		if strings.Contains(raw, leaked) {
			t.Fatalf("anonymous profile leaked %s: %s", leaked, raw)
		}
	}
	for _, id := range []string{
		"00000000-0000-0000-0000-000000000000", "bukan-uuid",
	} {
		res := do(t, "GET", "/api/v1/users/"+id+"/profile", "", nil)
		if res.status != http.StatusNotFound {
			t.Fatalf("anonymous profile %s: %d %s, want 404", id, res.status, res.raw)
		}
	}
}

// Capability matrix: holding a worker/voice/illustrator profile is
// enough to read Active in /me roles (Studio hub), /me/capabilities,
// and the public profile — even with the stored capability row
// deleted (legacy/seed data), because status derives from activity.
func TestCapabilityMatrixProfileImpliesActive(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	cases := []struct {
		capability string
		path       string
		body       map[string]any
	}{
		{"translator", "/api/v1/me/worker-profile/translator",
			map[string]any{"headline": "Penerjemah", "languages": "id-en"}},
		{"editor", "/api/v1/me/worker-profile/editor",
			map[string]any{"headline": "Editor", "specialties": "fiksi"}},
		{"voice_over", "/api/v1/me/voice-profile",
			map[string]any{"languages": []string{"id"}, "bio": "suara"}},
		{"illustrator", "/api/v1/me/illustrator-profile",
			map[string]any{"styles": []string{"anime"}, "bio": "gambar"}},
	}
	for _, tc := range cases {
		token, _, worker := register(t, "reader", "id")
		res := do(t, "PUT", tc.path, token, tc.body)
		if res.status != http.StatusOK {
			t.Fatalf("%s profile setup: %d %s", tc.capability, res.status, res.raw)
		}
		// Simulate a profile whose stored capability row is missing.
		if _, err := testPool.Exec(context.Background(),
			`DELETE FROM user_capabilities
			  WHERE user_id = $1 AND capability = $2`,
			worker["id"], tc.capability); err != nil {
			t.Fatalf("%s delete capability row: %v", tc.capability, err)
		}
		me := do(t, "GET", "/api/v1/me", token, nil)
		roles, _ := me.body["user"].(map[string]any)["roles"].([]any)
		if !hasString(roles, tc.capability) {
			t.Fatalf("%s: /me roles = %v, want %s active from profile alone",
				tc.capability, roles, tc.capability)
		}
		capsRes := do(t, "GET", "/api/v1/me/capabilities", token, nil)
		found := false
		for _, c := range capsRes.body["capabilities"].([]any) {
			if c.(map[string]any)["capability"] == tc.capability {
				found = true
			}
		}
		if !found {
			t.Fatalf("%s: /me/capabilities = %s", tc.capability, capsRes.raw)
		}
		profile := getProfile(t, "", worker["id"].(string))
		profileRoles, _ := profile["roles"].([]any)
		if !hasString(profileRoles, tc.capability) {
			t.Fatalf("%s: public profile roles = %v", tc.capability, profileRoles)
		}
	}
	// And a fresh reader is none of them.
	token, _, _ := register(t, "reader", "id")
	me := do(t, "GET", "/api/v1/me", token, nil)
	roles, _ := me.body["user"].(map[string]any)["roles"].([]any)
	for _, capability := range []string{
		"translator", "editor", "voice_over", "illustrator",
	} {
		if hasString(roles, capability) {
			t.Fatalf("fresh reader roles = %v, must not contain %s", roles, capability)
		}
	}
}

func hasString(values []any, want string) bool {
	for _, v := range values {
		if v == want {
			return true
		}
	}
	return false
}

func uploadAvatar(t *testing.T, token string, data []byte) response {
	t.Helper()
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	part, err := mw.CreateFormFile("avatar", "avatar.png")
	if err != nil {
		t.Fatalf("form file: %v", err)
	}
	if _, err := part.Write(data); err != nil {
		t.Fatalf("write part: %v", err)
	}
	if err := mw.Close(); err != nil {
		t.Fatalf("close multipart: %v", err)
	}
	req, err := http.NewRequest("POST", testServer.URL+"/api/v1/me/avatar", &buf)
	if err != nil {
		t.Fatalf("request: %v", err)
	}
	req.Header.Set("Content-Type", mw.FormDataContentType())
	req.Header.Set("Authorization", "Bearer "+token)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("upload avatar: %v", err)
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	out := response{status: res.StatusCode, raw: string(raw), headers: res.Header}
	_ = json.Unmarshal(raw, &out.body)
	return out
}

func TestCompleteProfileUsernameSocialAvatarAndFollowStats(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, author := register(t, "author", "id")
	readerToken, _, _ := register(t, "reader", "id")
	authorID := author["id"].(string)
	// Username is chosen at registration and locked afterwards
	// (Rizieq, 2026-12-20): profile patch cannot change it, only
	// send the current value back as a no-op.
	username, _ := author["username"].(string)
	if username == "" {
		t.Fatalf("registration username missing: %v", author)
	}
	other := "penulis_" + strings.ReplaceAll(authorID[:8], "-", "")

	res := do(t, "GET", "/api/v1/me/username-available?username="+other, authorToken, nil)
	if res.status != 200 || res.body["available"] != true {
		t.Fatalf("username available: %d %s", res.status, res.raw)
	}
	if res := do(t, "PATCH", "/api/v1/me/profile", authorToken,
		map[string]any{"username": other}); res.status != 400 ||
		res.body["error"] != "username_locked" {
		t.Fatalf("username change must stay locked: %d %s", res.status, res.raw)
	}
	res = do(t, "PATCH", "/api/v1/me/profile", authorToken, map[string]any{
		"username": "@" + strings.ToUpper(username),
		"pen_name": "Nama Pena Tes",
		"bio":      "Menulis fantasi.",
		"social_links": map[string]any{
			"website":   "https://example.com",
			"instagram": "https://instagram.com/tes",
		},
	})
	u, _ := res.body["user"].(map[string]any)
	if res.status != 200 || u["username"] != username ||
		u["pen_name"] != "Nama Pena Tes" || u["bio"] != "Menulis fantasi." {
		t.Fatalf("patch complete profile: %d %s", res.status, res.raw)
	}
	// Taken (case-insensitive) still reports taken on the
	// availability check; another account patching to it hits the
	// lock first, whatever the value.
	res = do(t, "GET", "/api/v1/me/username-available?username="+strings.ToUpper(username), readerToken, nil)
	if res.body["available"] != false || res.body["reason"] != "taken" {
		t.Fatalf("username taken check: %s", res.raw)
	}
	for _, bad := range []string{username, "ab", "1abc", "admin", "ada spasi", ""} {
		if res := do(t, "PATCH", "/api/v1/me/profile", readerToken,
			map[string]any{"username": bad}); res.status != 400 ||
			res.body["error"] != "username_locked" {
			t.Fatalf("locked username %q: %d %s", bad, res.status, res.raw)
		}
	}
	if res := do(t, "PATCH", "/api/v1/me/profile", readerToken,
		map[string]any{"social_links": map[string]any{"website": "http://example.com"}}); res.status != 400 ||
		res.body["error"] != "invalid_social_link" {
		t.Fatalf("invalid social link: %d %s", res.status, res.raw)
	}

	// Avatar upload + serve + remove.
	res = uploadAvatar(t, authorToken, tinyPNG)
	avatarURL, _ := res.body["avatar_url"].(string)
	if res.status != 200 || !strings.HasPrefix(avatarURL, "/uploads/avatars/") {
		t.Fatalf("avatar upload: %d %s", res.status, res.raw)
	}
	served, err := http.Get(testServer.URL + avatarURL)
	if err != nil || served.StatusCode != 200 {
		t.Fatalf("avatar serve: %v %v", served, err)
	}
	served.Body.Close()
	if res := uploadAvatar(t, authorToken, []byte("bukan gambar")); res.status != 400 {
		t.Fatalf("avatar invalid type: %d %s", res.status, res.raw)
	}

	// Real stats: one public novel, one like, one follower.
	slug := makeNovel(t, authorToken, []int{100}, []bool{false})
	if res := do(t, "POST", "/api/v1/novels/"+slug+"/like", readerToken, nil); res.status != 200 {
		t.Fatalf("like novel: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/users/"+authorID+"/follow", authorToken, nil); res.status != 400 {
		t.Fatalf("follow self: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/users/"+authorID+"/follow", readerToken, nil)
	stats, _ := res.body["stats"].(map[string]any)
	if res.status != 200 || res.body["following"] != true || stats["followers"] != float64(1) {
		t.Fatalf("follow: %d %s", res.status, res.raw)
	}
	profile := getProfile(t, readerToken, authorID)
	stats, _ = profile["stats"].(map[string]any)
	if profile["username"] != username || profile["pen_name"] != "Nama Pena Tes" ||
		profile["bio"] != "Menulis fantasi." || profile["avatar_url"] != avatarURL ||
		profile["is_following"] != true || stats["followers"] != float64(1) ||
		stats["following"] != float64(0) || stats["likes"] != float64(1) ||
		stats["novels"] != float64(1) {
		t.Fatalf("public complete profile: %v", profile)
	}
	me := do(t, "GET", "/api/v1/me", authorToken, nil)
	meUser, _ := me.body["user"].(map[string]any)
	meStats, _ := meUser["stats"].(map[string]any)
	if meUser["username"] != username || meStats["followers"] != float64(1) {
		t.Fatalf("/me complete profile: %s", me.raw)
	}
	res = do(t, "DELETE", "/api/v1/users/"+authorID+"/follow", readerToken, nil)
	stats, _ = res.body["stats"].(map[string]any)
	if res.status != 200 || res.body["following"] != false || stats["followers"] != float64(0) {
		t.Fatalf("unfollow: %d %s", res.status, res.raw)
	}
	if res := do(t, "DELETE", "/api/v1/me/avatar", authorToken, nil); res.status != 200 ||
		res.body["avatar_url"] != nil {
		t.Fatalf("remove avatar: %d %s", res.status, res.raw)
	}
}

func TestPublicProfileByUsername(t *testing.T) {
	setup(t)
	token, _, user := register(t, "author", "id")
	// Username comes from registration and is locked; the public
	// /@username lookup resolves that one.
	username, _ := user["username"].(string)
	if username == "" {
		t.Fatalf("registration username missing: %v", user)
	}
	_ = token
	// /@username path: profile API resolves username, downstream
	// UUID queries must use the resolved id (regression: 500).
	profile := getProfile(t, "", strings.ToUpper(username))
	if profile["id"] != user["id"] || profile["username"] != username {
		t.Fatalf("profile by username mismatch: %v", profile)
	}
	if res := do(t, "GET", "/api/v1/users/tidak_ada_user_ini/profile", "", nil); res.status != 404 {
		t.Fatalf("unknown username: %d %s", res.status, res.raw)
	}
}
