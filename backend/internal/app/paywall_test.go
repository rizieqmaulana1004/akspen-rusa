package app_test

// Paywall bypass regression tests (2026-12-14): Bab 2 priced at
// 5 coins was served in full by the reader's infinite scroll without
// an unlock. Root cause: free chapters retained a positive
// unlock_cost_coins while every entitlement predicate keyed on
// is_locked alone, so a priced chapter whose flag was lost read as
// free. The fix is the invariant free => price 0 / locked => price
// 1..1000 (migration 000024 + write-path normalization) plus
// fail-closed predicates (paywalled = is_locked OR price > 0) on
// every content path. These tests pin all of it: content (initial +
// infinite-scroll next chapter are the same endpoint), chapter list,
// comments, heartbeat, unlock charging, author/admin/entitled
// exceptions, and the DB constraint itself.

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"
)

const paywallSecret = "TEKS-RAHASIA-BAB-DUA"

func makePaywallNovel(t *testing.T, authorToken string) string {
	t.Helper()
	slug := fmt.Sprintf("paywall-novel-%d-%d", time.Now().UnixNano(), studioSeq.Add(1))
	res := do(t, "POST", "/api/v1/author/novels", authorToken, map[string]any{
		"title": "Paywall Novel " + slug, "slug": slug, "genre": "fantasy",
		"language": "id", "synopsis": "sinopsis paywall",
	})
	if res.status != http.StatusCreated {
		t.Fatalf("create paywall novel: %d %s", res.status, res.raw)
	}
	// Bab 1 free (editor retains + re-sends a price of 5 on autosave;
	// it must persist as price 0), Bab 2 locked at 5 coins.
	chapters := []map[string]any{
		{"number": 1, "title": "Bab Satu", "body": "isi bab satu gratis",
			"is_locked": false, "is_published": true, "unlock_cost_coins": 5},
		{"number": 2, "title": "Bab Dua", "body": paywallSecret + " isi lengkap bab dua",
			"is_locked": true, "is_published": true, "unlock_cost_coins": 5,
			"author_note": "catatan rahasia penulis"},
	}
	for _, ch := range chapters {
		res = do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters", authorToken, ch)
		if res.status != http.StatusCreated {
			t.Fatalf("create paywall chapter: %d %s", res.status, res.raw)
		}
	}
	return slug
}

func TestPaywallPricedChapterNeverServedFree(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorAccess, _, _ := register(t, "author", "id")
	readerAccess, _, readerUser := register(t, "reader", "id")
	verifyEmail(t, readerUser["id"].(string))
	slug := makePaywallNovel(t, authorAccess)
	lockedID := chapterIDOf(t, slug, 2)

	// Chapter list: Bab 1 free at price 0 (retained price dropped),
	// Bab 2 locked at 5 with the author note blanked for the reader.
	res := do(t, "GET", "/api/v1/novels/"+slug+"/chapters", readerAccess, nil)
	chapters := itemsOf(t, res, "chapters")
	if len(chapters) != 2 {
		t.Fatalf("chapters = %d, want 2: %s", len(chapters), res.raw)
	}
	if chapters[0]["is_locked"] != false || chapters[0]["unlock_cost_coins"] != float64(0) {
		t.Fatalf("free Bab 1 must carry price 0: %v", chapters[0])
	}
	if chapters[1]["is_locked"] != true || chapters[1]["unlock_cost_coins"] != float64(5) {
		t.Fatalf("Bab 2 must list locked at 5: %v", chapters[1])
	}
	if strings.Contains(res.raw, "catatan rahasia") || strings.Contains(res.raw, paywallSecret) {
		t.Fatalf("chapter list leaked locked content: %s", res.raw)
	}

	// Infinite scroll loads Bab 2 through this same endpoint after
	// Bab 1: it must 403 with zero content, however it is reached.
	res = do(t, "GET", "/api/v1/novels/"+slug+"/chapters/1", readerAccess, nil)
	if res.status != 200 || !strings.Contains(res.raw, "isi bab satu") {
		t.Fatalf("free Bab 1: %d %s", res.status, res.raw)
	}

	// Reading requires login (Maulana): a guest gets a clean 401
	// for free and locked chapters alike — never the body — and
	// heartbeat/progress reject guests the same way. The reader
	// turns that 401 into a login prompt, not a load error.
	for _, path := range []string{
		"/api/v1/novels/" + slug + "/chapters/1",
		"/api/v1/novels/" + slug + "/chapters/2",
	} {
		res = do(t, "GET", path, "", nil)
		if res.status != http.StatusUnauthorized || res.body["error"] != "unauthorized" ||
			strings.Contains(res.raw, "isi bab satu") || strings.Contains(res.raw, paywallSecret) {
			t.Fatalf("guest GET %s: %d %s, want clean 401", path, res.status, res.raw)
		}
	}
	res = do(t, "POST", "/api/v1/reading/heartbeat", "", map[string]any{
		"chapter_id": lockedID, "scroll_percent": 10,
	})
	if res.status != http.StatusUnauthorized {
		t.Fatalf("guest heartbeat: %d %s, want 401", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/reading/progress", "", map[string]any{
		"novel_slug": slug, "chapter_number": 1,
	})
	if res.status != http.StatusUnauthorized {
		t.Fatalf("guest progress: %d %s, want 401", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/novels/"+slug+"/chapters/2", readerAccess, nil)
	if res.status != http.StatusForbidden || res.body["error"] != "chapter_locked" ||
		res.body["chapter_id"] != lockedID || res.body["unlock_cost_coins"] != float64(5) {
		t.Fatalf("locked Bab 2: %d %s, want 403 chapter_locked at 5", res.status, res.raw)
	}
	if strings.Contains(res.raw, paywallSecret) || strings.Contains(res.raw, "chunks") ||
		strings.Contains(res.raw, "catatan rahasia") {
		t.Fatalf("locked Bab 2 leaked content: %s", res.raw)
	}

	// No side doors: comments and heartbeat are paywalled too.
	for _, path := range []string{
		"/api/v1/chapters/" + lockedID + "/comments",
		"/api/v1/chapters/" + lockedID + "/comments?paragraph=0",
	} {
		if res := do(t, "GET", path, readerAccess, nil); res.status != http.StatusForbidden {
			t.Fatalf("GET %s: %d %s, want 403", path, res.status, res.raw)
		}
	}
	res = do(t, "POST", "/api/v1/reading/heartbeat", readerAccess, map[string]any{
		"chapter_id": lockedID, "scroll_percent": 10,
	})
	if res.status != http.StatusForbidden || res.body["error"] != "chapter_locked" {
		t.Fatalf("heartbeat on locked Bab 2: %d %s, want 403", res.status, res.raw)
	}

	// Author exception: the novel's author reads it, with the
	// explicit access grant the reader requires before rendering.
	res = do(t, "GET", "/api/v1/novels/"+slug+"/chapters/2", authorAccess, nil)
	chapter, _ := res.body["chapter"].(map[string]any)
	if res.status != 200 || !strings.Contains(res.raw, paywallSecret) ||
		chapter["is_locked"] != true || chapter["access_granted"] != true {
		t.Fatalf("author reads own locked Bab 2: %d %s", res.status, res.raw)
	}

	// Staff read like members, with the moderation exception on
	// locked chapters (access_granted, like the author).
	adminAccess, _, adminUser := register(t, "reader", "id")
	if _, err := testPool.Exec(context.Background(),
		`UPDATE users SET role = 'admin' WHERE id = $1`, adminUser["id"]); err != nil {
		t.Fatalf("promote admin: %v", err)
	}
	res = do(t, "GET", "/api/v1/novels/"+slug+"/chapters/2", adminAccess, nil)
	chapter, _ = res.body["chapter"].(map[string]any)
	if res.status != 200 || !strings.Contains(res.raw, paywallSecret) ||
		chapter["access_granted"] != true {
		t.Fatalf("admin reads locked Bab 2: %d %s, want 200 granted",
			res.status, res.raw)
	}

	// Unlock actually charges the 5 coins, then content opens as
	// entitled; a second unlock is free.
	res = do(t, "POST", "/api/v1/coins/check-in", readerAccess, map[string]any{})
	if res.status != 200 || res.body["balance"] != float64(10) {
		t.Fatalf("check-in: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/chapters/"+lockedID+"/unlock", readerAccess,
		map[string]any{"expected_price": 5})
	if res.status != 200 || res.body["balance"] != float64(5) ||
		res.body["cost"] != float64(5) || res.body["charged"] != true {
		t.Fatalf("unlock Bab 2 at 5: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/novels/"+slug+"/chapters/2", readerAccess, nil)
	chapter, _ = res.body["chapter"].(map[string]any)
	if res.status != 200 || !strings.Contains(res.raw, paywallSecret) ||
		chapter["access_granted"] != true {
		t.Fatalf("entitled reader reads Bab 2: %d %s", res.status, res.raw)
	}
}

func TestPaywallInvariantWritePaths(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorAccess, _, _ := register(t, "author", "id")
	readerAccess, _, _ := register(t, "reader", "id")
	slug := makePaywallNovel(t, authorAccess)

	// Autosave-shaped PATCH on the free chapter re-sending a retained
	// price: price must not persist, chapter stays free at 0.
	res := do(t, "PATCH", "/api/v1/author/novels/"+slug+"/chapters/1", authorAccess,
		map[string]any{"title": "Bab Satu", "body": "isi bab satu gratis",
			"is_locked": false, "is_published": true, "unlock_cost_coins": 5})
	chapter, _ := res.body["chapter"].(map[string]any)
	if res.status != 200 || chapter["is_locked"] != false ||
		chapter["unlock_cost_coins"] != float64(0) {
		t.Fatalf("free autosave with retained price: %d %s", res.status, res.raw)
	}

	// Locking via PATCH persists flag + price together and paywalls.
	res = do(t, "PATCH", "/api/v1/author/novels/"+slug+"/chapters/1", authorAccess,
		map[string]any{"is_locked": true, "unlock_cost_coins": 5})
	chapter, _ = res.body["chapter"].(map[string]any)
	if res.status != 200 || chapter["is_locked"] != true ||
		chapter["unlock_cost_coins"] != float64(5) {
		t.Fatalf("lock Bab 1 at 5: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/novels/"+slug+"/chapters/1", readerAccess, nil)
	if res.status != http.StatusForbidden || strings.Contains(res.raw, "isi bab satu") {
		t.Fatalf("newly locked Bab 1 must 403: %d %s", res.status, res.raw)
	}

	// Text-only PATCH (lock fields omitted) must not drop the paywall.
	res = do(t, "PATCH", "/api/v1/author/novels/"+slug+"/chapters/1", authorAccess,
		map[string]any{"body": "isi bab satu revisi"})
	chapter, _ = res.body["chapter"].(map[string]any)
	if res.status != 200 || chapter["is_locked"] != true ||
		chapter["unlock_cost_coins"] != float64(5) {
		t.Fatalf("text-only patch dropped paywall: %d %s", res.status, res.raw)
	}

	// The DB constraint itself rejects the bypass row shape.
	novelID := novelIDBySlug(t, slug)
	if _, err := testPool.Exec(context.Background(),
		`INSERT INTO chapters (novel_id, number, title, body, is_published, is_locked, unlock_cost_coins)
		 VALUES ($1, 99, 'Bab Bypass', 'isi bypass', true, false, 5)`, novelID); err == nil {
		t.Fatal("priced-but-unlocked chapter insert must violate chapters_paywall_invariant")
	}
	if _, err := testPool.Exec(context.Background(),
		`INSERT INTO chapters (novel_id, number, title, body, is_published, is_locked, unlock_cost_coins)
		 VALUES ($1, 98, 'Bab Nol', 'isi nol', true, true, 0)`, novelID); err == nil {
		t.Fatal("locked-but-unpriced chapter insert must violate chapters_paywall_invariant")
	}
	// No priced-but-unlocked rows anywhere (seed included).
	var bad int
	if err := testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM chapters
		  WHERE (NOT is_locked AND unlock_cost_coins <> 0)
		     OR (is_locked AND unlock_cost_coins NOT BETWEEN 1 AND 1000)`).Scan(&bad); err != nil {
		t.Fatalf("invariant scan: %v", err)
	}
	if bad != 0 {
		t.Fatalf("%d chapters violate the paywall invariant", bad)
	}
}
