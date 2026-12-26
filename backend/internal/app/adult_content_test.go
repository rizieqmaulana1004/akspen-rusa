package app_test

// Adult content gate (Maulana, 2026-12-15): "Tampilkan cerita
// dewasa" in Pengaturan Akun, default OFF. 18+ novels
// (age_rating/age-18) are hidden from catalogue/search/hero/library
// and detail/chapters/reader/unlock answer 403 adult_content_hidden
// until the signed-in user opts in. Guests never see them; the
// author always sees their own work (Studio + detail + reader).

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"
)

func TestAdultContentGate(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, _ := register(t, "author", "id")
	readerToken, _, readerUser := register(t, "reader", "id")

	// Default is OFF on /me and on the register payload.
	if readerUser["show_adult_content"] != false {
		t.Fatalf("register show_adult_content = %v, want false", readerUser["show_adult_content"])
	}
	me := do(t, "GET", "/api/v1/me", readerToken, nil)
	meUser, _ := me.body["user"].(map[string]any)
	if meUser["show_adult_content"] != false {
		t.Fatalf("/me show_adult_content = %v, want false", meUser["show_adult_content"])
	}

	slug := fmt.Sprintf("dewasa-%d", time.Now().UnixNano())
	res := do(t, "POST", "/api/v1/author/novels", authorToken, map[string]any{
		"title": "Cerita Dewasa " + slug, "slug": slug, "genre": "romance",
		"language": "id", "synopsis": "khusus dewasa",
		"tags": []string{"age-18"},
	})
	if res.status != http.StatusCreated {
		t.Fatalf("create adult novel: %d %s", res.status, res.raw)
	}
	novel, _ := res.body["novel"].(map[string]any)
	if novel["is_adult"] != true {
		t.Fatalf("created novel is_adult = %v, want true", novel["is_adult"])
	}
	t.Cleanup(func() {
		_, _ = testPool.Exec(context.Background(),
			`DELETE FROM novels WHERE slug = $1`, slug)
		_, _ = testPool.Exec(context.Background(),
			`DELETE FROM hero_slides WHERE novel_slug = $1`, slug)
	})
	if res := do(t, "PATCH", "/api/v1/author/novels/"+slug, authorToken,
		map[string]any{"is_public": true}); res.status != 200 {
		t.Fatalf("toggle public: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters", authorToken,
		map[string]any{
			"number": 1, "title": "Bab Satu", "body": "isi dewasa",
			"is_locked": false, "is_published": true,
		})
	if res.status != http.StatusCreated {
		t.Fatalf("create chapter: %d %s", res.status, res.raw)
	}
	chapter, _ := res.body["chapter"].(map[string]any)
	chapterID, _ := chapter["id"].(string)

	// Hero slide pointing at the adult novel.
	if _, err := testPool.Exec(context.Background(),
		`INSERT INTO hero_slides (kind, title_id, title_en, cta_href, novel_slug, is_active)
		 VALUES ('novel', 'Promo Dewasa', 'Adult Promo', '/novel/`+slug+`', $1, true)`,
		slug); err != nil {
		t.Fatalf("insert hero slide: %v", err)
	}

	hidden := func(label, token string) {
		t.Helper()
		if got := novelsOf(t, do(t, "GET", "/api/v1/novels?limit=100", token, nil)); slugsOf(got)[slug] {
			t.Fatalf("%s: catalogue contains adult novel", label)
		}
		if got := novelsOf(t, do(t, "GET", "/api/v1/novels?q=Cerita+Dewasa", token, nil)); slugsOf(got)[slug] {
			t.Fatalf("%s: search contains adult novel", label)
		}
		if got := novelsOf(t, do(t, "GET", "/api/v1/novels?tags=age-18", token, nil)); slugsOf(got)[slug] {
			t.Fatalf("%s: age-18 tag filter contains adult novel", label)
		}
		for _, path := range []string{
			"/api/v1/novels/" + slug,
			"/api/v1/novels/" + slug + "/chapters",
		} {
			res := do(t, "GET", path, token, nil)
			if res.status != http.StatusForbidden ||
				!strings.Contains(res.raw, "adult_content_hidden") {
				t.Fatalf("%s: GET %s = %d %s, want 403 adult_content_hidden",
					label, path, res.status, res.raw)
			}
			if strings.Contains(res.raw, "Cerita Dewasa") {
				t.Fatalf("%s: GET %s leaks the title", label, path)
			}
		}
		hero := do(t, "GET", "/api/v1/hero-slides", token, nil)
		if strings.Contains(hero.raw, slug) {
			t.Fatalf("%s: hero slides contain adult novel: %s", label, hero.raw)
		}
	}
	hidden("guest", "")
	hidden("reader default off", readerToken)

	// Reader content + unlock + comments are closed while off.
	res = do(t, "GET", "/api/v1/novels/"+slug+"/chapters/1", readerToken, nil)
	if res.status != http.StatusForbidden ||
		!strings.Contains(res.raw, "adult_content_hidden") ||
		strings.Contains(res.raw, "isi dewasa") {
		t.Fatalf("reader content while off: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/chapters/"+chapterID+"/unlock", readerToken,
		map[string]any{})
	if res.status != http.StatusForbidden ||
		!strings.Contains(res.raw, "adult_content_hidden") {
		t.Fatalf("unlock while off: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/chapters/"+chapterID+"/comments", readerToken, nil)
	if res.status != http.StatusForbidden ||
		!strings.Contains(res.raw, "adult_content_hidden") {
		t.Fatalf("comments while off: %d %s", res.status, res.raw)
	}
	// Saving to library while off is refused (novel not visible).
	res = do(t, "POST", "/api/v1/library/"+slug, readerToken, map[string]any{})
	if res.status == http.StatusOK {
		t.Fatalf("save to library while off succeeded: %s", res.raw)
	}

	// The author (opt-in still off) sees their own work everywhere
	// that matters: Studio list, detail, chapter list, reader.
	studio := do(t, "GET", "/api/v1/author/novels", authorToken, nil)
	if !strings.Contains(studio.raw, slug) {
		t.Fatalf("author studio list missing own adult novel: %s", studio.raw)
	}
	for _, path := range []string{
		"/api/v1/novels/" + slug,
		"/api/v1/novels/" + slug + "/chapters",
		"/api/v1/novels/" + slug + "/chapters/1",
	} {
		if res := do(t, "GET", path, authorToken, nil); res.status != 200 {
			t.Fatalf("author GET %s = %d %s, want 200", path, res.status, res.raw)
		}
	}

	// Opt in via Pengaturan (PATCH /me/profile).
	res = do(t, "PATCH", "/api/v1/me/profile", readerToken,
		map[string]any{"show_adult_content": true})
	updated, _ := res.body["user"].(map[string]any)
	if res.status != 200 || updated["show_adult_content"] != true {
		t.Fatalf("opt in: %d %s", res.status, res.raw)
	}
	if got := novelsOf(t, do(t, "GET", "/api/v1/novels?tags=age-18", readerToken, nil)); !slugsOf(got)[slug] {
		t.Fatalf("opted-in catalogue missing adult novel")
	}
	res = do(t, "GET", "/api/v1/novels/"+slug, readerToken, nil)
	detail, _ := res.body["novel"].(map[string]any)
	if res.status != 200 || detail["is_adult"] != true {
		t.Fatalf("opted-in detail: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/novels/"+slug+"/chapters/1", readerToken, nil); res.status != 200 {
		t.Fatalf("opted-in reader: %d %s", res.status, res.raw)
	}
	hero := do(t, "GET", "/api/v1/hero-slides", readerToken, nil)
	if !strings.Contains(hero.raw, slug) {
		t.Fatalf("opted-in hero slides missing adult novel: %s", hero.raw)
	}
	// Guests still never see it.
	hidden("guest after reader opt-in", "")

	// Save while opted in, then opt back out: library hides it again.
	if res := do(t, "POST", "/api/v1/library/"+slug, readerToken,
		map[string]any{}); res.status != http.StatusOK {
		t.Fatalf("save to library while on: %d %s", res.status, res.raw)
	}
	lib := do(t, "GET", "/api/v1/library", readerToken, nil)
	if !strings.Contains(lib.raw, slug) {
		t.Fatalf("library while on missing adult novel: %s", lib.raw)
	}
	res = do(t, "PATCH", "/api/v1/me/profile", readerToken,
		map[string]any{"show_adult_content": false})
	if res.status != 200 {
		t.Fatalf("opt out: %d %s", res.status, res.raw)
	}
	hidden("reader opted back out", readerToken)
	lib = do(t, "GET", "/api/v1/library", readerToken, nil)
	if strings.Contains(lib.raw, slug) {
		t.Fatalf("library while off still contains adult novel: %s", lib.raw)
	}

	// A non-adult novel is unaffected for guests.
	plainSlug := slug + "-biasa"
	res = do(t, "POST", "/api/v1/author/novels", authorToken, map[string]any{
		"title": "Cerita Biasa " + plainSlug, "slug": plainSlug,
		"genre": "romance", "language": "id", "synopsis": "umum",
		"tags": []string{"age-13"},
	})
	if res.status != http.StatusCreated {
		t.Fatalf("create plain novel: %d %s", res.status, res.raw)
	}
	t.Cleanup(func() {
		_, _ = testPool.Exec(context.Background(),
			`DELETE FROM novels WHERE slug = $1`, plainSlug)
	})
	if res := do(t, "PATCH", "/api/v1/author/novels/"+plainSlug, authorToken,
		map[string]any{"is_public": true}); res.status != 200 {
		t.Fatalf("toggle plain public: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/novels/"+plainSlug, "", nil)
	plain, _ := res.body["novel"].(map[string]any)
	if res.status != 200 || plain["is_adult"] != false {
		t.Fatalf("guest plain detail: %d %s", res.status, res.raw)
	}
}
