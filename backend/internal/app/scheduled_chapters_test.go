package app_test

// Jadwal Rilis (Rizieq, 2026-12-18): GET
// /author/scheduled-chapters lists only the caller's own
// future scheduled-published chapters across novels, soonest
// first. Drafts, live chapters, past schedules, quarantined
// chapters, and other authors' chapters never appear.

import (
	"context"
	"testing"
)

func TestAuthorScheduledChapters(t *testing.T) {
	setup(t)
	authorToken, _, _ := register(t, "author", "id")
	otherToken, _, _ := register(t, "author", "id")
	slug := makeStudioNovel(t, authorToken)
	otherSlug := makeStudioNovel(t, otherToken)

	schedule := func(chapterID, when string, published, quarantined bool) {
		t.Helper()
		if _, err := testPool.Exec(context.Background(), `
			UPDATE chapters
			   SET is_published = $2, is_quarantined = $3,
			       scheduled_at = now() + $4::interval
			 WHERE id = $1`,
			chapterID, published, quarantined, when); err != nil {
			t.Fatalf("schedule chapter: %v", err)
		}
	}
	// makeStudioNovel: ch1 published/free, ch2 draft,
	// ch3 published/locked.
	// ch3 releases in 2 days, ch1 in 5 days (order check);
	// ch2 stays a draft with a future date (must not appear).
	schedule(chapterIDOf(t, slug, 3), "2 days", true, false)
	schedule(chapterIDOf(t, slug, 1), "5 days", true, false)
	schedule(chapterIDOf(t, slug, 2), "1 day", false, false)
	// Other author's chapter, sooner — must not leak.
	schedule(chapterIDOf(t, otherSlug, 3), "1 hour", true, false)

	res := do(t, "GET", "/api/v1/author/scheduled-chapters", authorToken, nil)
	if res.status != 200 {
		t.Fatalf("scheduled-chapters: %d %s", res.status, res.raw)
	}
	chapters := itemsOf(t, res, "chapters")
	if len(chapters) != 2 {
		t.Fatalf("chapters = %d, want 2: %s", len(chapters), res.raw)
	}
	if chapters[0]["number"] != float64(3) || chapters[1]["number"] != float64(1) {
		t.Fatalf("order = %v, %v; want 3 then 1 (soonest first): %s",
			chapters[0]["number"], chapters[1]["number"], res.raw)
	}
	if chapters[0]["novel_slug"] != slug || chapters[0]["scheduled_at"] == nil {
		t.Fatalf("row fields wrong: %s", res.raw)
	}
	// limit clamps the list.
	res = do(t, "GET", "/api/v1/author/scheduled-chapters?limit=1", authorToken, nil)
	if res.status != 200 || len(itemsOf(t, res, "chapters")) != 1 {
		t.Fatalf("limit=1: %d %s", res.status, res.raw)
	}
	// Quarantined scheduled chapter disappears.
	schedule(chapterIDOf(t, slug, 3), "2 days", true, true)
	res = do(t, "GET", "/api/v1/author/scheduled-chapters", authorToken, nil)
	if len(itemsOf(t, res, "chapters")) != 1 {
		t.Fatalf("after quarantine: %s", res.raw)
	}
	// Past schedule is live, not upcoming.
	schedule(chapterIDOf(t, slug, 1), "-1 hour", true, false)
	res = do(t, "GET", "/api/v1/author/scheduled-chapters", authorToken, nil)
	if len(itemsOf(t, res, "chapters")) != 0 {
		t.Fatalf("after go-live: %s", res.raw)
	}
	// Anonymous and bad limit.
	res = do(t, "GET", "/api/v1/author/scheduled-chapters", "", nil)
	if res.status != 401 {
		t.Fatalf("anon: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/author/scheduled-chapters?limit=abc", authorToken, nil)
	if res.status != 400 {
		t.Fatalf("bad limit: %d %s", res.status, res.raw)
	}
}
