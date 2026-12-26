package app_test

// Library integration tests: save/remove idempotency, own-entries-only
// listing, reading progress surfacing as last_read, cross-user
// isolation, and unauthenticated rejection. Shares the app_test
// server/schema and studio_test helpers.

import (
	"testing"
	"time"
)

func libraryEntries(t *testing.T, token string) []map[string]any {
	t.Helper()
	return itemsOf(t, do(t, "GET", "/api/v1/library", token, nil), "entries")
}

func TestLibraryToggleAndProgress(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, _ := register(t, "author", "id")
	readerToken, _, _ := register(t, "reader", "id")
	otherToken, _, _ := register(t, "reader", "id")
	slug := makeStudioNovel(t, authorToken) // ch1 published, ch2 draft, ch3 published/locked
	slug2 := makeStudioNovel(t, authorToken)

	// Unauthenticated: everything 401.
	for _, tc := range []struct{ method, path string }{
		{"GET", "/api/v1/library"},
		{"POST", "/api/v1/library/" + slug},
		{"DELETE", "/api/v1/library/" + slug},
		{"POST", "/api/v1/reading/progress"},
	} {
		if res := do(t, tc.method, tc.path, "", nil); res.status != 401 {
			t.Fatalf("unauth %s %s: %d, want 401", tc.method, tc.path, res.status)
		}
	}

	// Save: 200 + idempotent; missing novel 404.
	for i := 0; i < 2; i++ {
		res := do(t, "POST", "/api/v1/library/"+slug, readerToken, map[string]any{})
		if res.status != 200 || res.body["saved"] != true ||
			res.body["novel_slug"] != slug {
			t.Fatalf("save #%d: %d %s", i, res.status, res.raw)
		}
	}
	res := do(t, "POST", "/api/v1/library/tidak-ada-novel-ini", readerToken, nil)
	if res.status != 404 || res.body["error"] != "novel_not_found" {
		t.Fatalf("save missing novel: %d %s", res.status, res.raw)
	}

	// List: only own entries, full novel JSON, last_read null at first.
	if entries := libraryEntries(t, otherToken); len(entries) != 0 {
		t.Fatalf("other user library = %v, want empty", entries)
	}
	entries := libraryEntries(t, readerToken)
	if len(entries) != 1 {
		t.Fatalf("library entries = %d, want 1", len(entries))
	}
	novel, _ := entries[0]["novel"].(map[string]any)
	if novel["slug"] != slug || novel["tags"] == nil || novel["country"] == nil ||
		entries[0]["saved_at"] == nil || entries[0]["last_read"] != nil {
		t.Fatalf("library entry = %v", entries[0])
	}

	// Progress on chapter 1 shows up as last_read.
	res = do(t, "POST", "/api/v1/reading/progress", readerToken, map[string]any{
		"novel_slug": slug, "chapter_number": 1, "percent": 45,
	})
	progress, _ := res.body["progress"].(map[string]any)
	if res.status != 200 || progress["novel_slug"] != slug ||
		progress["chapter_number"] != float64(1) ||
		progress["percent"] != float64(45) || progress["updated_at"] == nil {
		t.Fatalf("record progress: %d %s", res.status, res.raw)
	}
	entries = libraryEntries(t, readerToken)
	lastRead, _ := entries[0]["last_read"].(map[string]any)
	// Overall: 2 published chapters (1 free, 3 locked; 2 is draft),
	// so chapter 1 at 45% is 22.5% of the novel.
	if lastRead["chapter_number"] != float64(1) ||
		lastRead["chapter_title"] != "Bab Satu" ||
		lastRead["chapter_label"] == nil ||
		lastRead["percent"] != float64(45) ||
		lastRead["overall_percent"] != float64(22.5) ||
		lastRead["updated_at"] == nil {
		t.Fatalf("last_read = %v", entries[0]["last_read"])
	}

	// Opening chapter 3 (percent omitted → 0 for a fresh chapter)
	// moves last_read there; a later scroll update raises percent.
	res = do(t, "POST", "/api/v1/reading/progress", readerToken, map[string]any{
		"novel_slug": slug, "chapter_number": 3,
	})
	if res.status != 200 || res.body["progress"].(map[string]any)["percent"] != float64(0) {
		t.Fatalf("progress default percent: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/reading/progress", readerToken, map[string]any{
		"novel_slug": slug, "chapter_number": 3, "percent": 90,
	})
	if res.status != 200 {
		t.Fatalf("progress update: %d %s", res.status, res.raw)
	}
	entries = libraryEntries(t, readerToken)
	lastRead, _ = entries[0]["last_read"].(map[string]any)
	// Overall: 1 published chapter before chapter 3, at 90% of it,
	// over 2 published chapters = 95%.
	if lastRead["chapter_number"] != float64(3) ||
		lastRead["percent"] != float64(90) ||
		lastRead["overall_percent"] != float64(95) {
		t.Fatalf("last_read after chapter 3 = %v", lastRead)
	}

	// Reopening the chapter (percent omitted) or scrolling back up
	// (lower percent) must not rewind progress to 0%.
	for _, payload := range []map[string]any{
		{"novel_slug": slug, "chapter_number": 3},
		{"novel_slug": slug, "chapter_number": 3, "percent": 10},
	} {
		res = do(t, "POST", "/api/v1/reading/progress", readerToken, payload)
		if res.status != 200 ||
			res.body["progress"].(map[string]any)["percent"] != float64(90) {
			t.Fatalf("progress rewind %v: %d %s", payload, res.status, res.raw)
		}
	}
	entries = libraryEntries(t, readerToken)
	lastRead, _ = entries[0]["last_read"].(map[string]any)
	if lastRead["percent"] != float64(90) ||
		lastRead["overall_percent"] != float64(95) {
		t.Fatalf("last_read rewound: %v", lastRead)
	}

	// Progress validation: draft/missing chapter 404, percent range,
	// missing novel 404.
	for _, tc := range []struct {
		payload map[string]any
		want    int
	}{
		{map[string]any{"novel_slug": slug, "chapter_number": 2}, 404}, // draft
		{map[string]any{"novel_slug": slug, "chapter_number": 99}, 404},
		{map[string]any{"novel_slug": "tidak-ada-novel-ini", "chapter_number": 1}, 404},
		{map[string]any{"novel_slug": slug, "chapter_number": 1, "percent": 101}, 400},
		{map[string]any{"novel_slug": slug, "chapter_number": 1, "percent": -1}, 400},
		{map[string]any{"novel_slug": slug, "chapter_number": 0}, 400},
	} {
		if res := do(t, "POST", "/api/v1/reading/progress", readerToken,
			tc.payload); res.status != tc.want {
			t.Fatalf("progress %v: %d, want %d (%s)", tc.payload, res.status, tc.want, res.raw)
		}
	}

	// Another user's progress never appears in my library, but
	// reading a readable chapter auto-saves the novel into THEIRS
	// (continue reading includes novels simply started, 2026-12-14).
	res = do(t, "POST", "/api/v1/reading/progress", otherToken, map[string]any{
		"novel_slug": slug, "chapter_number": 1, "percent": 10,
	})
	if res.status != 200 ||
		res.body["progress"].(map[string]any)["saved_to_library"] != true {
		t.Fatalf("other progress: %d %s", res.status, res.raw)
	}
	entries = libraryEntries(t, readerToken)
	lastRead, _ = entries[0]["last_read"].(map[string]any)
	if lastRead["chapter_number"] != float64(3) || lastRead["percent"] != float64(90) {
		t.Fatalf("my last_read changed by other user: %v", lastRead)
	}
	otherEntries := libraryEntries(t, otherToken)
	if len(otherEntries) != 1 ||
		otherEntries[0]["novel"].(map[string]any)["slug"] != slug {
		t.Fatalf("read novel not auto-saved into other library: %v", otherEntries)
	}
	otherLast, _ := otherEntries[0]["last_read"].(map[string]any)
	if otherLast["chapter_number"] != float64(1) ||
		otherLast["percent"] != float64(10) ||
		otherLast["overall_percent"] != float64(5) {
		t.Fatalf("other last_read = %v", otherLast)
	}

	// Landing on a locked, not-yet-unlocked chapter records
	// progress but does NOT auto-save (paywall view ≠ reading).
	lockedToken, _, _ := register(t, "reader", "id")
	res = do(t, "POST", "/api/v1/reading/progress", lockedToken, map[string]any{
		"novel_slug": slug, "chapter_number": 3,
	})
	if res.status != 200 ||
		res.body["progress"].(map[string]any)["saved_to_library"] != false {
		t.Fatalf("locked progress: %d %s", res.status, res.raw)
	}
	if entries := libraryEntries(t, lockedToken); len(entries) != 0 {
		t.Fatalf("locked chapter auto-saved into library: %v", entries)
	}

	// Ordering: most recently saved first.
	time.Sleep(5 * time.Millisecond)
	if res := do(t, "POST", "/api/v1/library/"+slug2, readerToken, nil); res.status != 200 {
		t.Fatalf("save second novel: %d %s", res.status, res.raw)
	}
	entries = libraryEntries(t, readerToken)
	if len(entries) != 2 ||
		entries[0]["novel"].(map[string]any)["slug"] != slug2 ||
		entries[1]["novel"].(map[string]any)["slug"] != slug {
		t.Fatalf("library order = %v", entries)
	}

	// Remove: idempotent, and removing a missing slug still succeeds.
	for i := 0; i < 2; i++ {
		res := do(t, "DELETE", "/api/v1/library/"+slug, readerToken, nil)
		if res.status != 200 || res.body["saved"] != false ||
			res.body["novel_slug"] != slug {
			t.Fatalf("remove #%d: %d %s", i, res.status, res.raw)
		}
	}
	if res := do(t, "DELETE", "/api/v1/library/tidak-ada-novel-ini",
		readerToken, nil); res.status != 200 || res.body["saved"] != false {
		t.Fatalf("remove missing slug: %d %s", res.status, res.raw)
	}
	entries = libraryEntries(t, readerToken)
	if len(entries) != 1 || entries[0]["novel"].(map[string]any)["slug"] != slug2 {
		t.Fatalf("library after remove = %v", entries)
	}
}
