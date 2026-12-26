package app_test

// Chapter + paragraph comment tests (Maulana, 2026-12-13): create/list
// paragraph vs chapter level, paragraph counts, auth required, delete
// ownership, and locked chapters leaking no comments.

import (
	"fmt"
	"strings"
	"testing"
	"time"
)

func commentsOf(t *testing.T, res response) []map[string]any {
	t.Helper()
	return itemsOf(t, res, "comments")
}

func TestChapterAndParagraphComments(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	access, _, user := register(t, "reader", "id")
	otherAccess, _, _ := register(t, "reader", "id")
	freeID := chapterIDByNumber(t, "senja-di-pelabuhan-sunda", 1)
	marker := fmt.Sprintf("komentar-uji-%d", time.Now().UnixNano())

	// Auth required for read and write.
	if res := do(t, "GET", "/api/v1/chapters/"+freeID+"/comments", "", nil); res.status != 401 {
		t.Fatalf("list comments without token: %d, want 401", res.status)
	}
	if res := do(t, "POST", "/api/v1/chapters/"+freeID+"/comments", "",
		map[string]any{"body": marker}); res.status != 401 {
		t.Fatalf("post comment without token: %d, want 401", res.status)
	}

	// Chapter-level comment.
	res := do(t, "POST", "/api/v1/chapters/"+freeID+"/comments", access,
		map[string]any{"body": marker + " bab"})
	if res.status != 201 {
		t.Fatalf("create chapter comment: %d %s", res.status, res.raw)
	}
	chapterComment, _ := res.body["comment"].(map[string]any)
	if chapterComment["paragraph_index"] != nil ||
		chapterComment["body"] != marker+" bab" {
		t.Fatalf("chapter comment shape: %s", res.raw)
	}
	author, _ := chapterComment["author"].(map[string]any)
	if author["id"] != user["id"] || author["display_name"] == "" {
		t.Fatalf("comment author: %s", res.raw)
	}
	chapterCommentID, _ := chapterComment["id"].(string)

	// Paragraph comment on paragraph 0.
	res = do(t, "POST", "/api/v1/chapters/"+freeID+"/comments", access,
		map[string]any{"body": marker + " paragraf", "paragraph_index": 0})
	if res.status != 201 {
		t.Fatalf("create paragraph comment: %d %s", res.status, res.raw)
	}
	paraComment, _ := res.body["comment"].(map[string]any)
	if paraComment["paragraph_index"] != float64(0) {
		t.Fatalf("paragraph comment shape: %s", res.raw)
	}
	paraCommentID, _ := paraComment["id"].(string)

	// Chapter list: chapter-level only + paragraph counts map.
	res = do(t, "GET", "/api/v1/chapters/"+freeID+"/comments", access, nil)
	foundChapter, foundPara := false, false
	for _, c := range commentsOf(t, res) {
		if c["id"] == chapterCommentID {
			foundChapter = true
		}
		if c["id"] == paraCommentID {
			foundPara = true
		}
	}
	if !foundChapter || foundPara {
		t.Fatalf("chapter list mixing levels: %s", res.raw)
	}
	counts, _ := res.body["paragraph_counts"].(map[string]any)
	if counts == nil || counts["0"] == nil || counts["0"].(float64) < 1 {
		t.Fatalf("paragraph_counts missing 0: %s", res.raw)
	}

	// Paragraph list: only that paragraph's comments.
	res = do(t, "GET", "/api/v1/chapters/"+freeID+"/comments?paragraph=0", access, nil)
	foundPara = false
	for _, c := range commentsOf(t, res) {
		if c["paragraph_index"] != float64(0) {
			t.Fatalf("paragraph list leaked other level: %s", res.raw)
		}
		if c["id"] == paraCommentID {
			foundPara = true
		}
	}
	if !foundPara {
		t.Fatalf("paragraph comment missing from paragraph list: %s", res.raw)
	}

	// Validation: empty, too long, paragraph out of range, bad param.
	for name, payload := range map[string]map[string]any{
		"empty":     {"body": "   "},
		"too long":  {"body": strings.Repeat("a", 1001)},
		"para -1":   {"body": marker, "paragraph_index": -1},
		"para huge": {"body": marker, "paragraph_index": 100000},
	} {
		if res := do(t, "POST", "/api/v1/chapters/"+freeID+"/comments",
			access, payload); res.status != 400 {
			t.Fatalf("%s: %d %s, want 400", name, res.status, res.raw)
		}
	}
	if res := do(t, "GET", "/api/v1/chapters/"+freeID+"/comments?paragraph=abc",
		access, nil); res.status != 400 {
		t.Fatalf("paragraph=abc: %d, want 400", res.status)
	}
	if res := do(t, "GET", "/api/v1/chapters/bukan-uuid/comments",
		access, nil); res.status != 404 {
		t.Fatalf("unknown chapter: %d, want 404", res.status)
	}

	// Delete: stranger forbidden, owner ok, then gone.
	if res := do(t, "DELETE",
		"/api/v1/chapters/"+freeID+"/comments/"+paraCommentID,
		otherAccess, nil); res.status != 403 {
		t.Fatalf("delete other's comment: %d, want 403", res.status)
	}
	if res := do(t, "DELETE",
		"/api/v1/chapters/"+freeID+"/comments/"+paraCommentID,
		access, nil); res.status != 200 {
		t.Fatalf("delete own comment: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/chapters/"+freeID+"/comments?paragraph=0", access, nil)
	for _, c := range commentsOf(t, res) {
		if c["id"] == paraCommentID {
			t.Fatalf("deleted comment still listed: %s", res.raw)
		}
	}
	// Clean up the chapter-level comment too (shared test DB).
	if res := do(t, "DELETE",
		"/api/v1/chapters/"+freeID+"/comments/"+chapterCommentID,
		access, nil); res.status != 200 {
		t.Fatalf("cleanup delete: %d %s", res.status, res.raw)
	}
}

func TestCommentsOnLockedChapterBlocked(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	access, _, _ := register(t, "reader", "id")
	lockedID := chapterIDByNumber(t, "tinta-di-tengah-malam", 3)

	// Not unlocked: list, paragraph list, and post all 403, no data.
	for _, tc := range []struct{ method, path string }{
		{"GET", "/api/v1/chapters/" + lockedID + "/comments"},
		{"GET", "/api/v1/chapters/" + lockedID + "/comments?paragraph=0"},
		{"POST", "/api/v1/chapters/" + lockedID + "/comments"},
	} {
		var payload any
		if tc.method == "POST" {
			payload = map[string]any{"body": "halo"}
		}
		res := do(t, tc.method, tc.path, access, payload)
		if res.status != 403 || res.body["error"] != "chapter_locked" {
			t.Fatalf("%s %s on locked chapter: %d %s, want 403 chapter_locked",
				tc.method, tc.path, res.status, res.raw)
		}
		if strings.Contains(res.raw, "comments") {
			t.Fatalf("locked chapter leaked comment data: %s", res.raw)
		}
	}
}
