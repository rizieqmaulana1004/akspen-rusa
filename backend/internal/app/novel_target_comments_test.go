package app_test

// Editor target comments (migrations 000083 + 000086): active editor
// comments on cover/synopsis/title/tag/structure/outline/detail
// (clicked node/tag context stored server-side), author replies,
// strangers and non-editor contracts stay out.

import (
	"net/http"
	"testing"
)

func TestNovelTargetCommentsFlow(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, author := register(t, "author", "id")
	authorID, _ := author["id"].(string)
	slug, _ := makeSuggestionNovel(t, authorToken, "id",
		"Bab pertama mulai. Kalimat kedua menyusul.")
	novelID := novelIDBySlug(t, slug)

	editorToken, _, editor := register(t, "reader", "id")
	editorID, _ := editor["id"].(string)
	insertContract(t, "editor", authorID, editorID, novelID, nil)

	strangerToken, _, _ := register(t, "reader", "id")
	path := "/api/v1/author/novels/" + slug + "/target-comments"

	// Authz: anonymous 401, stranger 403 create + list.
	if res := do(t, "POST", path, "", map[string]any{
		"target": "cover", "body": "cover kurang kontras",
	}); res.status != 401 {
		t.Fatalf("anonymous create: %d, want 401", res.status)
	}
	if res := do(t, "POST", path, strangerToken, map[string]any{
		"target": "cover", "body": "cover kurang kontras",
	}); res.status != 403 {
		t.Fatalf("stranger create: %d %s, want 403", res.status, res.raw)
	}
	if res := do(t, "GET", path, strangerToken, nil); res.status != 403 {
		t.Fatalf("stranger list: %d, want 403", res.status)
	}
	// Invalid target / empty body.
	if res := do(t, "POST", path, editorToken, map[string]any{
		"target": "bab", "body": "bukan target",
	}); res.status != 400 {
		t.Fatalf("invalid target: %d, want 400", res.status)
	}
	if res := do(t, "POST", path, editorToken, map[string]any{
		"target": "cover", "body": "  ",
	}); res.status != 400 {
		t.Fatalf("empty body: %d, want 400", res.status)
	}

	// Editor comments on every target.
	ids := map[string]string{}
	for _, target := range []string{
		"title", "cover", "synopsis", "tag", "detail", "outline", "structure",
		"notes", "character",
	} {
		res := do(t, "POST", path, editorToken, map[string]any{
			"target": target, "body": "catatan editor soal " + target,
		})
		if res.status != http.StatusCreated {
			t.Fatalf("create %s: %d %s", target, res.status, res.raw)
		}
		c, _ := res.body["comment"].(map[string]any)
		if c == nil || c["target"] != target || c["author_id"] != editorID ||
			c["is_novel_author"] != false {
			t.Fatalf("create %s shape: %s", target, res.raw)
		}
		ids[target], _ = c["id"].(string)
	}

	// List all + filter one target, author and editor both see them.
	list := itemsOf(t, do(t, "GET", path, authorToken, nil), "comments")
	if len(list) != 9 {
		t.Fatalf("author list = %d, want 9", len(list))
	}
	filtered := itemsOf(t,
		do(t, "GET", path+"?target=cover", editorToken, nil), "comments")
	if len(filtered) != 1 || filtered[0]["id"] != ids["cover"] {
		t.Fatalf("filtered list: %v", filtered)
	}
	if res := do(t, "GET", path+"?target=aneh", authorToken, nil); res.status != 400 {
		t.Fatalf("bad target filter: %d, want 400", res.status)
	}

	// Clicked-node context (000086): structure node + tag comments
	// carry key/label back to the author; oversized context is 400.
	resCtx := do(t, "POST", path, editorToken, map[string]any{
		"target": "structure", "body": "node ini lemah",
		"context_key": "node:abc", "context_label": "Konflik: Pengkhianatan",
	})
	if resCtx.status != http.StatusCreated {
		t.Fatalf("create with context: %d %s", resCtx.status, resCtx.raw)
	}
	if c, _ := resCtx.body["comment"].(map[string]any); c == nil ||
		c["context_key"] != "node:abc" ||
		c["context_label"] != "Konflik: Pengkhianatan" {
		t.Fatalf("context shape: %s", resCtx.raw)
	}
	long := make([]byte, 201)
	for i := range long {
		long[i] = 'x'
	}
	if res := do(t, "POST", path, editorToken, map[string]any{
		"target": "tag", "body": "tag kurang pas",
		"context_label": string(long),
	}); res.status != 400 {
		t.Fatalf("oversized context label: %d, want 400", res.status)
	}

	// Author replies; editor answers back; stranger cannot.
	replyPath := "/api/v1/author/target-comments/" + ids["cover"] + "/reply"
	if res := do(t, "POST", replyPath, strangerToken,
		map[string]any{"body": "ikut nimbrung"}); res.status != 403 {
		t.Fatalf("stranger reply: %d, want 403", res.status)
	}
	res := do(t, "POST", replyPath, authorToken,
		map[string]any{"body": "siap, cover kuganti yang lebih kontras"})
	if res.status != http.StatusCreated {
		t.Fatalf("author reply: %d %s", res.status, res.raw)
	}
	if rep, _ := res.body["reply"].(map[string]any); rep == nil ||
		rep["is_novel_author"] != true {
		t.Fatalf("author reply shape: %s", res.raw)
	}
	if res := do(t, "POST", replyPath, editorToken,
		map[string]any{"body": "makasih, ditunggu revisinya"}); res.status != 201 {
		t.Fatalf("editor reply back: %d %s", res.status, res.raw)
	}
	list = itemsOf(t, do(t, "GET", path+"?target=cover", authorToken, nil), "comments")
	replies, _ := list[0]["replies"].([]any)
	if len(replies) != 2 {
		t.Fatalf("embedded replies = %v", list[0]["replies"])
	}

	// Unknown comment reply is 404.
	if res := do(t, "POST",
		"/api/v1/author/target-comments/123e4567-e89b-12d3-a456-426614174000/reply",
		authorToken, map[string]any{"body": "halo"}); res.status != 404 {
		t.Fatalf("unknown comment reply: %d, want 404", res.status)
	}
}
