package app_test

// Private document pages (000016): outline/structure/notes CRUD with
// Tokoh & Kata authz — owner/staff write, contracted editor reads,
// strangers locked out, and documents never surface as chapters.

import (
	"strings"
	"testing"
)

func TestNovelDocumentsCRUDAndAuthz(t *testing.T) {
	setup(t)
	authorAccess, _, author := register(t, "author", "id")
	authorID, _ := author["id"].(string)
	slug := makeStudioNovel(t, authorAccess)
	novelID := novelIDBySlug(t, slug)
	base := "/api/v1/author/novels/" + slug + "/documents"

	res := do(t, "GET", base, authorAccess, nil)
	if res.status != 200 || len(itemsOf(t, res, "documents")) != 0 {
		t.Fatalf("empty documents: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", base, "", nil); res.status != 401 {
		t.Fatalf("documents without token: %d, want 401", res.status)
	}

	// Blank page first: kind only, body empty, title defaults to
	// the kind label so the sidebar never shows an unnamed page.
	res = do(t, "POST", base, authorAccess, map[string]any{"kind": "outline"})
	doc, _ := res.body["document"].(map[string]any)
	if res.status != 201 || doc["kind"] != "outline" || doc["title"] != "Outline" ||
		doc["body"] != "" || doc["novel_id"] != novelID ||
		doc["created_by"] != authorID {
		t.Fatalf("create outline: %d %s", res.status, res.raw)
	}
	docID, _ := doc["id"].(string)
	if docID == "" {
		t.Fatalf("document shape: %s", res.raw)
	}
	// Structure carries the conflict-graph JSON format verbatim.
	structureBody := `{"format":"structure-v1","graph":{"nodes":[{"id":"a","type":"clue","title":"Kunci","note":"","x":0,"y":0}],"edges":[]}}`
	res = do(t, "POST", base, authorAccess, map[string]any{
		"kind": "structure", "title": "Struktur", "body": structureBody,
	})
	d, _ := res.body["document"].(map[string]any)
	if res.status != 201 || d["body"] != structureBody {
		t.Fatalf("create structure JSON: %d %s", res.status, res.raw)
	}
	// Notes stay free text, sanitized like chapters.
	res = do(t, "POST", base, authorAccess, map[string]any{
		"kind": "notes", "title": "Judul notes", "body": "Isi <b>rahasia</b>",
	})
	d, _ = res.body["document"].(map[string]any)
	if res.status != 201 || strings.Contains(d["body"].(string), "<b>") {
		t.Fatalf("create notes (sanitized): %d %s", res.status, res.raw)
	}
	// List is metadata-only: no bodies leak into the sidebar payload.
	list := itemsOf(t, do(t, "GET", base, authorAccess, nil), "documents")
	if len(list) != 3 {
		t.Fatalf("documents list = %d, want 3", len(list))
	}
	for _, d := range list {
		if d["body"] != "" {
			t.Fatalf("list must omit bodies: %v", d)
		}
	}
	// Documents are not chapters: public/studio chapter lists unchanged.
	chapters := itemsOf(t, do(t, "GET",
		"/api/v1/author/novels/"+slug+"/chapters", authorAccess, nil), "chapters")
	if len(chapters) != 3 {
		t.Fatalf("chapters after documents = %d, want 3 (fixture chapters)", len(chapters))
	}

	// Autosave-style patch: title + body.
	outlineBody := `{"format":"outline-v1","logline":"Pencuri ingatan.","chapterBeats":[{"chapter":"1","goal":"pembuka","conflict":"konflik","change":"","closingHook":""}]}`
	res = do(t, "PATCH", base+"/"+docID, authorAccess, map[string]any{
		"title": "Outline Arc 1", "body": outlineBody,
	})
	doc, _ = res.body["document"].(map[string]any)
	if res.status != 200 || doc["title"] != "Outline Arc 1" ||
		doc["body"] != outlineBody {
		t.Fatalf("patch document: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", base+"/"+docID, authorAccess, nil)
	doc, _ = res.body["document"].(map[string]any)
	if res.status != 200 || doc["title"] != "Outline Arc 1" {
		t.Fatalf("get document: %d %s", res.status, res.raw)
	}

	// Validation.
	for name, payload := range map[string]map[string]any{
		"bad kind":      {"kind": "chapter"},
		"missing kind":  {"title": "X"},
		"long title":    {"kind": "notes", "title": strings.Repeat("a", 201)},
		"long body":     {"kind": "notes", "body": strings.Repeat("a", 200001)},
		"unknown field": {"kind": "notes", "is_published": true},
	} {
		if res := do(t, "POST", base, authorAccess, payload); res.status != 400 {
			t.Fatalf("create %s: %d, want 400 (%s)", name, res.status, res.raw)
		}
	}
	// Graceful bodies (P0-5): free text / missing marker / bare
	// node array are wrapped into the structured format, not 400.
	for name, payload := range map[string]map[string]any{
		"outline text":  {"kind": "outline", "body": "bukan json"},
		"wrong format":  {"kind": "outline", "body": `{"format":"structure-v1"}`},
		"structure arr": {"kind": "structure", "body": `[]`},
		"kind alias":    {"kind": "struktur-konflik", "body": `{"graph":{"nodes":[],"edges":[]}}`},
	} {
		if res := do(t, "POST", base, authorAccess, payload); res.status != 201 {
			t.Fatalf("graceful create %s: %d, want 201 (%s)", name, res.status, res.raw)
		}
	}
	if res := do(t, "PATCH", base+"/"+docID, authorAccess,
		map[string]any{}); res.status != 400 {
		t.Fatalf("empty patch: %d, want 400", res.status)
	}
	if res := do(t, "PATCH", base+"/"+docID, authorAccess,
		map[string]any{"kind": "chapter"}); res.status != 400 {
		t.Fatalf("bad kind patch: %d, want 400", res.status)
	}
	for _, id := range []string{"00000000-0000-0000-0000-000000000099", "bukan-uuid"} {
		if res := do(t, "GET", base+"/"+id, authorAccess, nil); res.status != 404 {
			t.Fatalf("get unknown document %s: %d, want 404", id, res.status)
		}
	}

	// Strangers get nothing; contracted editor reads but cannot write.
	strangerAccess, _, _ := register(t, "reader", "id")
	if res := do(t, "GET", base, strangerAccess, nil); res.status != 403 {
		t.Fatalf("stranger list documents: %d, want 403", res.status)
	}
	if res := do(t, "GET", base+"/"+docID, strangerAccess, nil); res.status != 403 {
		t.Fatalf("stranger get document: %d, want 403", res.status)
	}
	editorAccess, _, editor := register(t, "reader", "id")
	editorID, _ := editor["id"].(string)
	insertContract(t, "editor", authorID, editorID, novelID, nil)
	if res := do(t, "GET", base+"/"+docID, editorAccess, nil); res.status != 200 {
		t.Fatalf("editor reads document: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", base, editorAccess,
		map[string]any{"kind": "notes"}); res.status != 403 {
		t.Fatalf("editor create document: %d, want 403", res.status)
	}
	if res := do(t, "PATCH", base+"/"+docID, editorAccess,
		map[string]any{"title": "Diubah"}); res.status != 403 {
		t.Fatalf("editor patch document: %d, want 403", res.status)
	}
	if res := do(t, "DELETE", base+"/"+docID, editorAccess, nil); res.status != 403 {
		t.Fatalf("editor delete document: %d, want 403", res.status)
	}

	// Owner delete.
	if res := do(t, "DELETE", base+"/"+docID, authorAccess, nil); res.status != 204 {
		t.Fatalf("owner delete document: %d, want 204", res.status)
	}
	if res := do(t, "GET", base+"/"+docID, authorAccess, nil); res.status != 404 {
		t.Fatalf("get deleted document: %d, want 404", res.status)
	}
}
