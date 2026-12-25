package app_test

// Visibility fixes (Maulana approved 2026-12-13):
//   - A published chapter scheduled in the future must not leak to
//     readers (list/read/unlock/comments/counts) until its time; the
//     author still sees it in studio/editor. Past-scheduled is live.
//   - A fanfic whose license is not accepted is hidden from the
//     public catalogue/search/detail/like/library; its author and the
//     original author still see it. Accepted fanfic is public.

import (
	"context"
	"fmt"
	"net/http"
	"testing"
	"time"
)

func chapterNumbers(items []map[string]any) map[float64]bool {
	out := map[float64]bool{}
	for _, c := range items {
		if n, ok := c["number"].(float64); ok {
			out[n] = true
		}
	}
	return out
}

func TestScheduledChapterDoesNotLeak(t *testing.T) {
	setup(t)
	authorToken, _, _ := register(t, "author", "id")
	readerToken, _, _ := register(t, "reader", "id")

	slug := fmt.Sprintf("sched-%d", time.Now().UnixNano())
	res := do(t, "POST", "/api/v1/author/novels", authorToken, map[string]any{
		"title": "Terjadwal " + slug, "slug": slug, "genre": "fantasy",
		"language": "id", "synopsis": "uji jadwal",
	})
	if res.status != http.StatusCreated {
		t.Fatalf("create novel: %d %s", res.status, res.raw)
	}
	t.Cleanup(func() {
		_, _ = testPool.Exec(context.Background(),
			`DELETE FROM novels WHERE slug = $1`, slug)
	})
	future := time.Now().Add(48 * time.Hour).UTC().Format(time.RFC3339)
	past := time.Now().Add(-time.Hour).UTC().Format(time.RFC3339)
	mk := func(number int, locked bool, scheduledAt any) string {
		body := map[string]any{
			"number": number, "title": fmt.Sprintf("Bagian %d", number),
			"body": "isi bab", "is_locked": locked, "is_published": true,
		}
		if locked {
			body["unlock_cost_coins"] = 10
		}
		if scheduledAt != nil {
			body["scheduled_at"] = scheduledAt
		}
		res := do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters", authorToken, body)
		if res.status != http.StatusCreated {
			t.Fatalf("chapter %d: %d %s", number, res.status, res.raw)
		}
		ch, _ := res.body["chapter"].(map[string]any)
		id, _ := ch["id"].(string)
		return id
	}
	mk(1, false, nil)               // live
	futureID := mk(2, true, future) // scheduled: must not leak
	mk(3, false, past)              // past schedule: live

	// Public chapter list hides the future chapter.
	nums := chapterNumbers(itemsOf(t,
		do(t, "GET", "/api/v1/novels/"+slug+"/chapters", "", nil), "chapters"))
	if !nums[1] || nums[2] || !nums[3] {
		t.Fatalf("public chapter list = %v, want 1+3 only", nums)
	}
	// Author preview list includes it.
	nums = chapterNumbers(itemsOf(t,
		do(t, "GET", "/api/v1/novels/"+slug+"/chapters", authorToken, nil), "chapters"))
	if !nums[2] {
		t.Fatalf("author chapter list = %v, want scheduled chapter visible", nums)
	}
	// Studio list includes it with scheduled_at (badge source).
	studio := itemsOf(t,
		do(t, "GET", "/api/v1/author/novels/"+slug+"/chapters", authorToken, nil), "chapters")
	found := false
	for _, c := range studio {
		if c["number"] == float64(2) && c["scheduled_at"] != nil {
			found = true
		}
	}
	if !found {
		t.Fatalf("studio chapters missing scheduled chapter: %v", studio)
	}

	// Reader cannot read or unlock or comment on it; author can read.
	if res := do(t, "GET", "/api/v1/novels/"+slug+"/chapters/2", readerToken, nil); res.status != http.StatusNotFound {
		t.Fatalf("reader read scheduled: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/novels/"+slug+"/chapters/2", authorToken, nil); res.status != 200 {
		t.Fatalf("author read scheduled: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/novels/"+slug+"/chapters/3", readerToken, nil); res.status != 200 {
		t.Fatalf("reader read past-scheduled: %d %s", res.status, res.raw)
	}
	do(t, "POST", "/api/v1/coins/check-in", readerToken, nil)
	if res := do(t, "POST", "/api/v1/chapters/"+futureID+"/unlock", readerToken, nil); res.status != http.StatusNotFound {
		t.Fatalf("reader unlock scheduled: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/chapters/"+futureID+"/comments", readerToken, nil); res.status != http.StatusNotFound {
		t.Fatalf("reader comments scheduled: %d %s", res.status, res.raw)
	}
	// Reading progress on a scheduled chapter is a clean 404.
	if res := do(t, "POST", "/api/v1/reading/progress", readerToken, map[string]any{
		"novel_slug": slug, "chapter_number": 2, "percent": 10,
	}); res.status != http.StatusNotFound {
		t.Fatalf("progress scheduled: %d %s", res.status, res.raw)
	}

	// Counts/latest ignore the scheduled chapter (2 live, latest = 3).
	novel := novelOf(t, do(t, "GET", "/api/v1/novels/"+slug, "", nil))
	if novel["total_chapters"] != float64(2) ||
		novel["latest_chapter_number"] != float64(3) {
		t.Fatalf("counts leak scheduled: total=%v latest=%v",
			novel["total_chapters"], novel["latest_chapter_number"])
	}

	// Fanfic 20-chapter count ignores scheduled chapters: 19 live +
	// 1 future-scheduled is not eligible; making it live is.
	slug20 := makeFanficOriginal(t, authorToken, 19)
	res = do(t, "POST", "/api/v1/author/novels/"+slug20+"/chapters", authorToken,
		map[string]any{
			"number": 20, "title": "Bagian 20", "body": "isi",
			"is_locked": false, "is_published": true, "scheduled_at": future,
		})
	if res.status != http.StatusCreated {
		t.Fatalf("chapter 20 scheduled: %d %s", res.status, res.raw)
	}
	licPath := "/api/v1/author/novels/" + slug20 + "/fanfic-license"
	if res := do(t, "PUT", licPath, authorToken, map[string]any{
		"enabled": true, "author_share_percent": 20, "terms": "",
	}); res.status != http.StatusForbidden {
		t.Fatalf("license with scheduled 20th: %d %s", res.status, res.raw)
	}
	res = do(t, "PATCH", "/api/v1/author/novels/"+slug20+"/chapters/20", authorToken,
		map[string]any{"scheduled_at": past})
	if res.status != 200 {
		t.Fatalf("reschedule to past: %d %s", res.status, res.raw)
	}
	if res := do(t, "PUT", licPath, authorToken, map[string]any{
		"enabled": true, "author_share_percent": 20, "terms": "",
	}); res.status != 200 {
		t.Fatalf("license after schedule passes: %d %s", res.status, res.raw)
	}
}

func TestUnacceptedFanficHiddenFromPublic(t *testing.T) {
	setup(t)
	origToken, _, _ := register(t, "author", "id")
	fanToken, _, _ := register(t, "author", "id")
	readerToken, _, _ := register(t, "reader", "id")

	slug := makeFanficOriginal(t, origToken, 20)
	if res := do(t, "PUT", "/api/v1/author/novels/"+slug+"/fanfic-license", origToken,
		map[string]any{"enabled": true, "author_share_percent": 20, "terms": ""}); res.status != 200 {
		t.Fatalf("enable license: %d %s", res.status, res.raw)
	}
	fanSlug := fmt.Sprintf("fanfic-sembunyi-%d", time.Now().UnixNano())
	res := do(t, "POST", "/api/v1/author/novels/"+slug+"/fanfic", fanToken,
		map[string]any{
			"title": "Fanfic Sembunyi " + fanSlug, "slug": fanSlug,
			"genre": "fantasy", "language": "id", "synopsis": "belum sepakat",
			"mode": "counter", "proposed_author_share_percent": 10,
			"message": "tawar dulu",
		})
	if res.status != http.StatusCreated {
		t.Fatalf("create pending fanfic: %d %s", res.status, res.raw)
	}
	offerID, _ := res.body["offer_id"].(string)

	// Public: catalogue/search/detail/like/library all hide it.
	for _, path := range []string{
		"/api/v1/novels?q=Sembunyi",
		"/api/v1/novels?fanfic=fanfic&q=Sembunyi",
	} {
		for _, n := range novelsOf(t, do(t, "GET", path, "", nil)) {
			if n["slug"] == fanSlug {
				t.Fatalf("pending fanfic in public list %s", path)
			}
		}
	}
	if res := do(t, "GET", "/api/v1/novels/"+fanSlug, "", nil); res.status != http.StatusNotFound {
		t.Fatalf("public detail pending fanfic: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/novels/"+fanSlug, readerToken, nil); res.status != http.StatusNotFound {
		t.Fatalf("reader detail pending fanfic: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/novels/"+fanSlug+"/like", readerToken, nil); res.status != http.StatusNotFound {
		t.Fatalf("reader like pending fanfic: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/library/"+fanSlug, readerToken, nil); res.status != http.StatusNotFound {
		t.Fatalf("reader save pending fanfic: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/novels/"+fanSlug+"/chapters", "", nil); res.status != http.StatusNotFound {
		t.Fatalf("public chapters pending fanfic: %d %s", res.status, res.raw)
	}

	// Both authors still see it; inbox still works.
	if res := do(t, "GET", "/api/v1/novels/"+fanSlug, fanToken, nil); res.status != 200 {
		t.Fatalf("fanfic author detail: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/novels/"+fanSlug, origToken, nil); res.status != 200 {
		t.Fatalf("original author detail: %d %s", res.status, res.raw)
	}
	if offers := itemsOf(t, do(t, "GET", "/api/v1/me/fanfic-offers", origToken, nil), "offers"); len(offers) != 1 {
		t.Fatalf("original inbox = %v", offers)
	}

	// Rejected stays hidden; a fresh accepted fanfic is public.
	if res := do(t, "POST", "/api/v1/fanfic-offers/"+offerID+"/respond", origToken,
		map[string]any{"action": "reject"}); res.status != 200 {
		t.Fatalf("reject offer: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/novels/"+fanSlug, "", nil); res.status != http.StatusNotFound {
		t.Fatalf("public detail rejected fanfic: %d %s", res.status, res.raw)
	}
	acceptedSlug := fmt.Sprintf("fanfic-terbuka-%d", time.Now().UnixNano())
	res = do(t, "POST", "/api/v1/author/novels/"+slug+"/fanfic", fanToken,
		map[string]any{
			"title": "Fanfic Terbuka " + acceptedSlug, "slug": acceptedSlug,
			"genre": "fantasy", "language": "id", "synopsis": "sepakat",
			"mode": "accept",
		})
	if res.status != http.StatusCreated {
		t.Fatalf("create accepted fanfic: %d %s", res.status, res.raw)
	}
	// Accepted but chapterless = still a private draft (000025);
	// publishing its first chapter makes it public.
	if res := do(t, "GET", "/api/v1/novels/"+acceptedSlug, "", nil); res.status != http.StatusNotFound {
		t.Fatalf("chapterless accepted fanfic should be private: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/author/novels/"+acceptedSlug+"/chapters", fanToken,
		map[string]any{
			"number": 1, "title": "Awal", "body": "isi fanfic", "is_published": true,
		})
	if res.status != http.StatusCreated {
		t.Fatalf("publish accepted fanfic chapter: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/novels/"+acceptedSlug, "", nil); res.status != 200 {
		t.Fatalf("public detail accepted fanfic: %d %s", res.status, res.raw)
	}
	seen := false
	for _, n := range novelsOf(t, do(t, "GET", "/api/v1/novels?q=Terbuka", "", nil)) {
		if n["slug"] == acceptedSlug {
			seen = true
		}
	}
	if !seen {
		t.Fatal("accepted fanfic missing from public list")
	}
}

func TestRolesDerivedFromActivity(t *testing.T) {
	setup(t)
	readerToken, _, _ := register(t, "reader", "id")
	rolesOf := func(token string) []any {
		res := do(t, "GET", "/api/v1/me", token, nil)
		u, _ := res.body["user"].(map[string]any)
		roles, _ := u["roles"].([]any)
		return roles
	}
	has := func(roles []any, want string) bool {
		for _, r := range roles {
			if r == want {
				return true
			}
		}
		return false
	}
	// AKSPEN member is pembaca + penulis from registration.
	if roles := rolesOf(readerToken); !has(roles, "reader") ||
		!has(roles, "author") {
		t.Fatalf("fresh member roles = %v", roles)
	}
	// Writing a first book needs no activation step.
	slug := fmt.Sprintf("peran-otomatis-%d", time.Now().UnixNano())
	res := do(t, "POST", "/api/v1/author/novels", readerToken, map[string]any{
		"title": "Peran Otomatis", "slug": slug, "genre": "fantasy",
		"language": "id", "synopsis": "uji peran",
	})
	if res.status != http.StatusCreated {
		t.Fatalf("reader create novel: %d %s", res.status, res.raw)
	}
	t.Cleanup(func() {
		_, _ = testPool.Exec(context.Background(),
			`DELETE FROM novels WHERE slug = $1`, slug)
	})
	if roles := rolesOf(readerToken); !has(roles, "author") ||
		!has(roles, "reader") {
		t.Fatalf("roles after first book = %v, want author+reader", roles)
	}
	// Capabilities endpoint derives from activity too (empty here).
	caps := itemsOf(t, do(t, "GET", "/api/v1/me/capabilities", readerToken, nil), "capabilities")
	if len(caps) != 0 {
		t.Fatalf("capabilities before any job = %v", caps)
	}
}

// Novel draft/private (000025): a new novel is hidden from catalogue,
// search and detail until the first chapter is published (automatic)
// or the author toggles it public explicitly. Author preview works.
func TestDraftNovelPrivateUntilFirstChapterPublished(t *testing.T) {
	setup(t)
	authorToken, _, _ := register(t, "author", "id")
	readerToken, _, _ := register(t, "reader", "id")
	slug := fmt.Sprintf("draf-privat-%d", time.Now().UnixNano())
	res := do(t, "POST", "/api/v1/author/novels", authorToken, map[string]any{
		"title": "Draf Privat Unik", "slug": slug, "genre": "fantasy",
		"language": "id", "synopsis": "belum terbit",
	})
	if res.status != http.StatusCreated {
		t.Fatalf("create novel: %d %s", res.status, res.raw)
	}
	t.Cleanup(func() {
		_, _ = testPool.Exec(context.Background(),
			`DELETE FROM novels WHERE slug = $1`, slug)
	})
	if n, _ := res.body["novel"].(map[string]any); n["is_public"] != false {
		t.Fatalf("new novel is_public = %v, want false", n["is_public"])
	}
	// Hidden from public detail/list/search; author preview sees it.
	if res := do(t, "GET", "/api/v1/novels/"+slug, "", nil); res.status != http.StatusNotFound {
		t.Fatalf("anon detail draft novel: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/novels/"+slug, readerToken, nil); res.status != http.StatusNotFound {
		t.Fatalf("reader detail draft novel: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/novels/"+slug, authorToken, nil); res.status != 200 {
		t.Fatalf("author preview draft novel: %d %s", res.status, res.raw)
	}
	for _, n := range novelsOf(t, do(t, "GET", "/api/v1/novels?q=Draf+Privat+Unik", "", nil)) {
		if n["slug"] == slug {
			t.Fatal("draft novel leaked into public search")
		}
	}
	// Draft chapter does not publish the novel.
	res = do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters", authorToken, map[string]any{
		"number": 1, "title": "Awal", "body": "isi bab", "is_published": false,
	})
	if res.status != http.StatusCreated {
		t.Fatalf("draft chapter: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/novels/"+slug, "", nil); res.status != http.StatusNotFound {
		t.Fatalf("detail after draft chapter: %d %s", res.status, res.raw)
	}
	// Publishing the first chapter makes it public automatically.
	res = do(t, "PATCH", "/api/v1/author/novels/"+slug+"/chapters/1", authorToken, map[string]any{
		"is_published": true,
	})
	if res.status != 200 {
		t.Fatalf("publish chapter: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/novels/"+slug, "", nil); res.status != 200 {
		t.Fatalf("public detail after first publish: %d %s", res.status, res.raw)
	}
	// Explicit toggle back to private hides it again.
	res = do(t, "PATCH", "/api/v1/author/novels/"+slug, authorToken, map[string]any{
		"is_public": false,
	})
	if res.status != 200 {
		t.Fatalf("toggle private: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/novels/"+slug, "", nil); res.status != http.StatusNotFound {
		t.Fatalf("detail after toggle private: %d %s", res.status, res.raw)
	}
	res = do(t, "PATCH", "/api/v1/author/novels/"+slug, authorToken, map[string]any{
		"is_public": true,
	})
	if res.status != 200 {
		t.Fatalf("toggle public: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/novels/"+slug, "", nil); res.status != 200 {
		t.Fatalf("detail after toggle public: %d %s", res.status, res.raw)
	}
}
