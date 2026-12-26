package app_test

// Draf perubahan bab terbit (000082): editing a live chapter saves
// into chapter_pending_edits, readers keep the live version, and
// only Terbitkan Perubahan (author/staff, 700-word floor) swaps it.

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"
)

func TestPendingEditLiveChapter(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	base := wordFloorBase(t)
	authorToken, _, author := register(t, "author", "id")
	editorToken, _, editor := register(t, "reader", "id")
	slug := fmt.Sprintf("pending-novel-%d", time.Now().UnixNano())
	res := doFloor(t, base, "POST", "/api/v1/author/novels", authorToken,
		map[string]any{
			"title": "Novel Draf Perubahan", "slug": slug, "genre": "fantasy",
			"language": "id", "synopsis": "sinopsis draf perubahan",
		})
	if res.status != 201 {
		t.Fatalf("create novel: %d %s", res.status, res.raw)
	}
	liveBody := "Versi terbit yang dibaca pembaca. " + strings.Repeat("kata ", 700)
	res = doFloor(t, base, "POST",
		"/api/v1/author/novels/"+slug+"/chapters", authorToken,
		map[string]any{"number": 1, "title": "Bab Satu", "body": liveBody,
			"is_published": true, "author_note": "catatan terbit"})
	if res.status != 201 {
		t.Fatalf("create live chapter: %d %s", res.status, res.raw)
	}
	ch1 := chapterIDOf(t, slug, 1)
	liveBody = chapterBodyOf(t, ch1)
	chapterPath := "/api/v1/author/novels/" + slug + "/chapters/1"

	// Author edits the live chapter: pending draft, live untouched.
	newBody := "Versi revisi yang belum diterbitkan. " + strings.Repeat("baru ", 700)
	res = doFloor(t, base, "PATCH", chapterPath, authorToken, map[string]any{
		"title": "Bab Satu Revisi", "body": newBody,
		"author_note": "catatan revisi", "is_published": true,
	})
	chapter, _ := res.body["chapter"].(map[string]any)
	if res.status != 200 || chapter["has_pending_edit"] != true ||
		chapter["title"] != "Bab Satu Revisi" {
		t.Fatalf("patch live -> pending: %d %s", res.status, res.raw)
	}
	if got := chapterBodyOf(t, ch1); got != liveBody {
		t.Fatalf("live body changed before Terbitkan Perubahan")
	}
	// Studio GET opens the pending copy; public list stays live.
	res = doFloor(t, base, "GET", chapterPath, authorToken, nil)
	chapter, _ = res.body["chapter"].(map[string]any)
	if chapter["has_pending_edit"] != true ||
		!strings.Contains(chapter["body"].(string), "Versi revisi") {
		t.Fatalf("studio get pending: %d %s", res.status, res.raw)
	}
	res = doFloor(t, base, "GET", "/api/v1/novels/"+slug+"/chapters", "", nil)
	if strings.Contains(res.raw, "Revisi") {
		t.Fatalf("public chapter list leaked pending edit: %s", res.raw)
	}

	// Contracted editor is a guest: direct PATCH is refused, the
	// pending draft is invisible to them, and they cannot publish
	// or discard it.
	setCapability(t, editorToken, "editor")
	var novelID string
	if err := testPool.QueryRow(context.Background(),
		`SELECT id::text FROM novels WHERE slug = $1`, slug).Scan(&novelID); err != nil {
		t.Fatalf("novel id: %v", err)
	}
	insertContract(t, "editor", author["id"].(string), editor["id"].(string), novelID, nil)
	editorBody := "Suntingan editor kontrak. " + strings.Repeat("sunting ", 700)
	res = doFloor(t, base, "PATCH", chapterPath, editorToken,
		map[string]any{"body": editorBody})
	if res.status != 403 || res.body["error"] != "editor_suggestion_only" {
		t.Fatalf("editor patch live: %d %s, want 403 editor_suggestion_only", res.status, res.raw)
	}
	res = doFloor(t, base, "GET", chapterPath, editorToken, nil)
	chapter, _ = res.body["chapter"].(map[string]any)
	if res.status != 200 || chapter["access"] != "editor_guest" ||
		chapter["has_pending_edit"] == true ||
		strings.Contains(chapter["body"].(string), "Versi revisi") {
		t.Fatalf("editor guest get: %d %s", res.status, res.raw)
	}
	if got := chapterBodyOf(t, ch1); got != liveBody {
		t.Fatalf("live body changed by editor edit")
	}
	if res := doFloor(t, base, "POST", chapterPath+"/pending-edit/publish",
		editorToken, map[string]any{}); res.status != 403 {
		t.Fatalf("editor publish pending: %d, want 403 (%s)", res.status, res.raw)
	}
	if res := doFloor(t, base, "DELETE", chapterPath+"/pending-edit",
		editorToken, nil); res.status != 403 {
		t.Fatalf("editor discard pending: %d, want 403 (%s)", res.status, res.raw)
	}

	// Author publishes: live swaps atomically, pending clears,
	// both versions snapshot.
	res = doFloor(t, base, "POST", chapterPath+"/pending-edit/publish",
		authorToken, map[string]any{})
	chapter, _ = res.body["chapter"].(map[string]any)
	if res.status != 200 || chapter["has_pending_edit"] == true {
		t.Fatalf("publish pending: %d %s", res.status, res.raw)
	}
	if got := chapterBodyOf(t, ch1); !strings.Contains(got, "Versi revisi") {
		t.Fatalf("live body after publish = %.60q", got)
	}
	var pendingCount, snapshotCount int
	if err := testPool.QueryRow(context.Background(),
		`SELECT (SELECT count(*) FROM chapter_pending_edits WHERE chapter_id = $1),
		        (SELECT count(*) FROM chapter_versions
		          WHERE chapter_id = $1 AND source = 'pending_publish')`,
		ch1).Scan(&pendingCount, &snapshotCount); err != nil {
		t.Fatalf("pending/snapshot counts: %v", err)
	}
	if pendingCount != 0 || snapshotCount != 2 {
		t.Fatalf("pending=%d snapshots=%d, want 0/2", pendingCount, snapshotCount)
	}
	// Publishing again: nothing pending.
	if res := doFloor(t, base, "POST", chapterPath+"/pending-edit/publish",
		authorToken, map[string]any{}); res.status != 404 ||
		res.body["error"] != "no_pending_edit" {
		t.Fatalf("re-publish: %d %s, want 404 no_pending_edit", res.status, res.raw)
	}

	// Discard path: edit again, buang, live stays the published one.
	publishedBody := chapterBodyOf(t, ch1)
	res = doFloor(t, base, "PATCH", chapterPath, authorToken,
		map[string]any{"body": strings.Repeat("buang ", 700)})
	if res.status != 200 {
		t.Fatalf("patch live again: %d %s", res.status, res.raw)
	}
	if res := doFloor(t, base, "DELETE", chapterPath+"/pending-edit",
		authorToken, nil); res.status != 200 {
		t.Fatalf("discard pending: %d %s", res.status, res.raw)
	}
	if got := chapterBodyOf(t, ch1); got != publishedBody {
		t.Fatalf("live body changed after discard")
	}
	res = doFloor(t, base, "GET", chapterPath, authorToken, nil)
	chapter, _ = res.body["chapter"].(map[string]any)
	if chapter["has_pending_edit"] == true {
		t.Fatalf("has_pending_edit still set after discard: %s", res.raw)
	}
}
