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

func TestReadingListsLifecycleAndPrivacy(t *testing.T) {
	setup(t)
	authorToken, _, _ := register(t, "author", "id")
	readerToken, _, reader := register(t, "reader", "id")
	otherToken, _, _ := register(t, "reader", "id")
	slug := makeStudioNovel(t, authorToken)
	if res := do(t, "PATCH", "/api/v1/author/novels/"+slug, authorToken,
		map[string]any{"is_public": true}); res.status != 200 {
		t.Fatalf("make public: %d %s", res.status, res.raw)
	}

	// Unauthenticated: own surfaces 401, bogus public id 404.
	for _, tc := range []struct{ method, path string }{
		{"GET", "/api/v1/me/reading-lists"},
		{"POST", "/api/v1/me/reading-lists"},
		{"GET", "/api/v1/me/recommendations"},
		{"GET", "/api/v1/me/export"},
	} {
		if res := do(t, tc.method, tc.path, "", nil); res.status != 401 {
			t.Fatalf("unauth %s %s: %d, want 401", tc.method, tc.path, res.status)
		}
	}
	if res := do(t, "GET", "/api/v1/reading-lists/bukan-uuid", "", nil); res.status != 404 {
		t.Fatalf("bogus list id: %d, want 404", res.status)
	}

	// Invalid titles are rejected, never stored.
	for _, title := range []string{"", "   ", strings.Repeat("a", 81)} {
		res := do(t, "POST", "/api/v1/me/reading-lists", readerToken,
			map[string]any{"title": title})
		if res.status != 400 {
			t.Fatalf("title %q: %d %s, want 400", title, res.status, res.raw)
		}
	}

	// Create private (default), add novel twice (idempotent).
	res := do(t, "POST", "/api/v1/me/reading-lists", readerToken,
		map[string]any{"title": "  Favorit   Sepanjang Masa ", "description": "yang terbaik"})
	if res.status != 201 {
		t.Fatalf("create list: %d %s", res.status, res.raw)
	}
	list, _ := res.body["list"].(map[string]any)
	listID, _ := list["id"].(string)
	if listID == "" || list["is_public"] != false || list["is_mine"] != true ||
		list["title"] != "Favorit Sepanjang Masa" {
		t.Fatalf("created list = %v", list)
	}
	for i := 0; i < 2; i++ {
		res = do(t, "POST", "/api/v1/me/reading-lists/"+listID+"/novels/"+slug,
			readerToken, map[string]any{})
		if res.status != 200 || res.body["added"] != true {
			t.Fatalf("add novel #%d: %d %s", i, res.status, res.raw)
		}
	}
	// Adding a missing novel 404s; another user cannot touch the list.
	if res := do(t, "POST", "/api/v1/me/reading-lists/"+listID+"/novels/tidak-ada",
		readerToken, map[string]any{}); res.status != 404 {
		t.Fatalf("add missing novel: %d, want 404", res.status)
	}
	if res := do(t, "PATCH", "/api/v1/me/reading-lists/"+listID, otherToken,
		map[string]any{"is_public": true}); res.status != 404 {
		t.Fatalf("other patch: %d, want 404", res.status)
	}
	if res := do(t, "DELETE", "/api/v1/me/reading-lists/"+listID, otherToken, nil); res.status != 404 {
		t.Fatalf("other delete: %d, want 404", res.status)
	}

	// Private: invisible to others and guests, absent from public shelves.
	if res := do(t, "GET", "/api/v1/reading-lists/"+listID, otherToken, nil); res.status != 404 {
		t.Fatalf("other view private: %d, want 404", res.status)
	}
	if res := do(t, "GET", "/api/v1/reading-lists/"+listID, "", nil); res.status != 404 {
		t.Fatalf("guest view private: %d, want 404", res.status)
	}
	readerID, _ := reader["id"].(string)
	if lists := itemsOf(t, do(t, "GET",
		"/api/v1/users/"+readerID+"/reading-lists", "", nil), "lists"); len(lists) != 0 {
		t.Fatalf("public shelves while private = %v, want empty", lists)
	}
	// Owner sees it with the novel inside.
	res = do(t, "GET", "/api/v1/reading-lists/"+listID, readerToken, nil)
	if res.status != 200 || !readerSlugsOf(t, res, "novels")[slug] {
		t.Fatalf("owner view: %d %s", res.status, res.raw)
	}

	// Publish: guests can open it, it appears on the public shelf.
	res = do(t, "PATCH", "/api/v1/me/reading-lists/"+listID, readerToken,
		map[string]any{"is_public": true})
	if res.status != 200 {
		t.Fatalf("publish list: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/reading-lists/"+listID, "", nil)
	if res.status != 200 || !readerSlugsOf(t, res, "novels")[slug] {
		t.Fatalf("guest view public: %d %s", res.status, res.raw)
	}
	lists := itemsOf(t, do(t, "GET",
		"/api/v1/users/"+readerID+"/reading-lists", "", nil), "lists")
	if len(lists) != 1 || lists[0]["novel_count"] != float64(1) {
		t.Fatalf("public shelves = %v", lists)
	}

	// Remove novel (idempotent), then delete the list.
	for i := 0; i < 2; i++ {
		res = do(t, "DELETE", "/api/v1/me/reading-lists/"+listID+"/novels/"+slug,
			readerToken, nil)
		if res.status != 200 || res.body["added"] != false {
			t.Fatalf("remove novel #%d: %d %s", i, res.status, res.raw)
		}
	}
	if res := do(t, "DELETE", "/api/v1/me/reading-lists/"+listID, readerToken, nil); res.status != 200 {
		t.Fatalf("delete list: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/reading-lists/"+listID, readerToken, nil); res.status != 404 {
		t.Fatalf("view deleted: %d, want 404", res.status)
	}
}

func TestRecommendationsPersonalAndFallback(t *testing.T) {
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
