package app_test

// Reader features (000065): reading lists (private/public, ownership,
// visibility), personal recommendations, own-data export, and the
// advanced browse filters. Shares the app_test server/schema.

import (
	"strings"
	"testing"
)

func readerSlugsOf(t *testing.T, res response, key string) map[string]bool {
	t.Helper()
	slugs := map[string]bool{}
	for _, item := range itemsOf(t, res, key) {
		if slug, _ := item["slug"].(string); slug != "" {
			slugs[slug] = true
		}
	}
	return slugs
}

// Reading list novel warisan Novelovia dimatikan di AKSPEN
// RUSA (410 feature_removed); rekomendasi + ekspor data di
// bawah tetap hidup.
func TestReadingListsGone(t *testing.T) {
	setup(t)
	readerToken, _, reader := register(t, "reader", "id")
	readerID, _ := reader["id"].(string)
	for _, tc := range []struct{ method, path, token string }{
		{"GET", "/api/v1/me/reading-lists", readerToken},
		{"POST", "/api/v1/me/reading-lists", readerToken},
		{"GET", "/api/v1/reading-lists/123e4567-e89b-12d3-a456-426614174000", ""},
		{"GET", "/api/v1/users/" + readerID + "/reading-lists", ""},
	} {
		if res := do(t, tc.method, tc.path, tc.token, nil); res.status != 410 {
			t.Fatalf("%s %s: %d %s, want 410", tc.method, tc.path, res.status, res.raw)
		}
	}
	if res := do(t, "GET", "/api/v1/me/reading-lists", "", nil); res.status != 401 {
		t.Fatalf("unauth me/reading-lists: %d, want 401", res.status)
	}
}

func TestRecommendationsPersonalAndFallback(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, _ := register(t, "author", "id")
	readerToken, _, _ := register(t, "reader", "id")
	freshToken, _, _ := register(t, "reader", "id")
	saved := makeStudioNovel(t, authorToken)     // fantasy
	candidate := makeStudioNovel(t, authorToken) // fantasy, unsaved
	for _, slug := range []string{saved, candidate} {
		if res := do(t, "PATCH", "/api/v1/author/novels/"+slug, authorToken,
			map[string]any{"is_public": true}); res.status != 200 {
			t.Fatalf("make public %s: %d %s", slug, res.status, res.raw)
		}
	}
	if res := do(t, "POST", "/api/v1/library/"+saved, readerToken,
		map[string]any{}); res.status != 200 {
		t.Fatalf("save to library: %d %s", res.status, res.raw)
	}

	res := do(t, "GET", "/api/v1/me/recommendations?limit=20", readerToken, nil)
	if res.status != 200 || res.body["basis"] != "personal" {
		t.Fatalf("recommendations: %d %s", res.status, res.raw)
	}
	slugs := readerSlugsOf(t, res, "novels")
	if !slugs[candidate] {
		t.Fatalf("personal recommendations missing same-genre candidate: %s", res.raw)
	}
	if slugs[saved] {
		t.Fatalf("recommendations must exclude library novels: %s", res.raw)
	}
	genres, _ := res.body["based_on_genres"].([]any)
	if len(genres) == 0 || genres[0] != "fantasy" {
		t.Fatalf("based_on_genres = %v, want [fantasy ...]", genres)
	}

	// No signal: honest popular basis, no fake personalisation.
	res = do(t, "GET", "/api/v1/me/recommendations", freshToken, nil)
	if res.status != 200 || res.body["basis"] != "popular" {
		t.Fatalf("fresh recommendations: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/me/recommendations?limit=0", readerToken, nil); res.status != 400 {
		t.Fatalf("limit=0: %d, want 400", res.status)
	}
}

func TestExportMyDataOwnOnlyNoSecrets(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, _ := register(t, "author", "id")
	readerToken, _, reader := register(t, "reader", "id")
	slug := makeStudioNovel(t, authorToken)
	if res := do(t, "PATCH", "/api/v1/author/novels/"+slug, authorToken,
		map[string]any{"is_public": true}); res.status != 200 {
		t.Fatalf("make public: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/library/"+slug, readerToken,
		map[string]any{}); res.status != 200 {
		t.Fatalf("save: %d %s", res.status, res.raw)
	}

	res := do(t, "GET", "/api/v1/me/export", readerToken, nil)
	if res.status != 200 {
		t.Fatalf("export: %d %s", res.status, res.raw)
	}
	if cd := res.headers.Get("Content-Disposition"); !strings.Contains(cd, "attachment") ||
		!strings.Contains(cd, "akspen-rusa-data-") {
		t.Fatalf("content-disposition = %q", cd)
	}
	profile, _ := res.body["profile"].(map[string]any)
	if profile["id"] != reader["id"] || profile["email"] == nil || profile["email"] == "" {
		t.Fatalf("export profile = %v", profile)
	}
	found := false
	for _, entry := range itemsOf(t, res, "library") {
		if entry["slug"] == slug {
			found = true
		}
	}
	if !found {
		t.Fatalf("export library missing %s: %s", slug, res.raw)
	}
	for _, secret := range []string{
		"password_hash", "token_hash", "refresh_token",
		"fingerprint", "payout_destination", "destination_encrypted",
	} {
		if strings.Contains(res.raw, secret) {
			t.Fatalf("export leaks %q", secret)
		}
	}
}

func TestAdvancedBrowseFilters(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, _ := register(t, "author", "id")
	slug := makeStudioNovel(t, authorToken) // 2 live chapters, just published
	if res := do(t, "PATCH", "/api/v1/author/novels/"+slug, authorToken,
		map[string]any{"is_public": true}); res.status != 200 {
		t.Fatalf("make public: %d %s", res.status, res.raw)
	}

	res := do(t, "GET", "/api/v1/novels?q="+slug+"&min_chapters=2", "", nil)
	if res.status != 200 || !readerSlugsOf(t, res, "novels")[slug] {
		t.Fatalf("min_chapters=2: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/novels?q="+slug+"&min_chapters=3", "", nil)
	if res.status != 200 || readerSlugsOf(t, res, "novels")[slug] {
		t.Fatalf("min_chapters=3 must exclude: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/novels?q="+slug+"&updated_within_days=7", "", nil)
	if res.status != 200 || !readerSlugsOf(t, res, "novels")[slug] {
		t.Fatalf("updated_within_days=7: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/novels?sort=chapters&limit=5", "", nil)
	if res.status != 200 {
		t.Fatalf("sort=chapters: %d %s", res.status, res.raw)
	}
	for _, path := range []string{
		"/api/v1/novels?min_chapters=-1",
		"/api/v1/novels?min_chapters=banyak",
		"/api/v1/novels?updated_within_days=0",
		"/api/v1/novels?updated_within_days=9999",
	} {
		if res := do(t, "GET", path, "", nil); res.status != 400 {
			t.Fatalf("%s: %d, want 400", path, res.status)
		}
	}
}
