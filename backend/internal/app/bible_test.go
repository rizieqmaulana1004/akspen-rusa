package app_test

// Tokoh & Kata (bible) CRUD/authz and chapter editor fields (000012): owner and
// staff write, actively contracted editors/translators read only,
// strangers are locked out; chapter author_note/word_target/
// scheduled_at round-trip, raw HTML is stripped from bodies, and the
// "Bab N -" display prefix is never stored in the title.

import (
	"net/http"
	"strings"
	"testing"
)

func TestStoryBibleCRUDAndAuthz(t *testing.T) {
	setup(t)
	authorAccess, _, author := register(t, "author", "id")
	authorID, _ := author["id"].(string)
	slug := makeStudioNovel(t, authorAccess)
	novelID := novelIDBySlug(t, slug)
	base := "/api/v1/author/novels/" + slug + "/bible"

	// Starts empty (a JSON array, not null).
	res := do(t, "GET", base, authorAccess, nil)
	if res.status != 200 || len(itemsOf(t, res, "entries")) != 0 {
		t.Fatalf("empty bible: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", base, "", nil); res.status != 401 {
		t.Fatalf("bible without token: %d, want 401", res.status)
	}

	// Owner creates entries; summary/details default to "".
	res = do(t, "POST", base, authorAccess, map[string]any{
		"kind": "character", "name": "Nirmala",
		"summary": "Juru arsip pelabuhan", "details": "Takut pada bunyi lonceng.",
	})
	entry, _ := res.body["entry"].(map[string]any)
	if res.status != 201 || entry["kind"] != "character" ||
		entry["name"] != "Nirmala" || entry["novel_id"] != novelID ||
		entry["created_by"] != authorID || entry["summary"] != "Juru arsip pelabuhan" {
		t.Fatalf("create bible entry: %d %s", res.status, res.raw)
	}
	entryID, _ := entry["id"].(string)
	if entryID == "" || entry["created_at"] == nil || entry["updated_at"] == nil {
		t.Fatalf("bible entry shape: %s", res.raw)
	}
	// Legacy kinds (setting/lore/item/faction) map to "term": @ is
	// only characters + frequent words now, old entries keep working.
	res = do(t, "POST", base, authorAccess, map[string]any{
		"kind": "setting", "name": "Pelabuhan Sunda",
	})
	second, _ := res.body["entry"].(map[string]any)
	if res.status != 201 || second["kind"] != "term" || second["summary"] != "" || second["details"] != "" {
		t.Fatalf("create minimal entry: %d %s", res.status, res.raw)
	}
	secondID, _ := second["id"].(string)
	if got := itemsOf(t, do(t, "GET", base, authorAccess, nil), "entries"); len(got) != 2 {
		t.Fatalf("bible list = %d entries, want 2", len(got))
	}

	// Partial patch: only the named fields change.
	res = do(t, "PATCH", base+"/"+entryID, authorAccess, map[string]any{
		"summary": "Juru arsip yang menyimpan rahasia",
	})
	entry, _ = res.body["entry"].(map[string]any)
	if res.status != 200 || entry["name"] != "Nirmala" ||
		entry["summary"] != "Juru arsip yang menyimpan rahasia" ||
		entry["details"] != "Takut pada bunyi lonceng." {
		t.Fatalf("patch bible entry: %d %s", res.status, res.raw)
	}

	// Validation: kind, lengths, unknown fields, empty/null patch.
	for name, payload := range map[string]map[string]any{
		"bad kind":      {"kind": "monster", "name": "X"},
		"empty name":    {"kind": "term", "name": "  "},
		"long name":     {"kind": "term", "name": strings.Repeat("a", 121)},
		"long summary":  {"kind": "term", "name": "X", "summary": strings.Repeat("a", 501)},
		"long details":  {"kind": "term", "name": "X", "details": strings.Repeat("a", 10001)},
		"unknown field": {"kind": "term", "name": "X", "novel_id": novelID},
		"missing kind":  {"name": "X"},
	} {
		if res := do(t, "POST", base, authorAccess, payload); res.status != 400 {
			t.Fatalf("create %s: %d, want 400 (%s)", name, res.status, res.raw)
		}
	}
	if res := do(t, "PATCH", base+"/"+entryID, authorAccess,
		map[string]any{}); res.status != 400 {
		t.Fatalf("empty patch: %d, want 400", res.status)
	}
	if res := do(t, "PATCH", base+"/"+entryID, authorAccess,
		map[string]any{"name": nil}); res.status != 400 {
		t.Fatalf("null name patch: %d, want 400", res.status)
	}
	if res := do(t, "PATCH", base+"/"+entryID, authorAccess,
		map[string]any{"kind": "monster"}); res.status != 400 {
		t.Fatalf("bad kind patch: %d, want 400", res.status)
	}

	// Unknown novel / entry are 404 (malformed id too).
	missing := "/api/v1/author/novels/tidak-ada-novel-ini/bible"
	if res := do(t, "GET", missing, authorAccess, nil); res.status != 404 {
		t.Fatalf("bible of unknown novel: %d, want 404", res.status)
	}
	if res := do(t, "POST", missing, authorAccess, map[string]any{
		"kind": "term", "name": "X",
	}); res.status != 404 {
		t.Fatalf("create in unknown novel: %d, want 404", res.status)
	}
	for _, id := range []string{"00000000-0000-0000-0000-000000000099", "bukan-uuid"} {
		if res := do(t, "PATCH", base+"/"+id, authorAccess,
			map[string]any{"name": "Y"}); res.status != 404 {
			t.Fatalf("patch unknown entry %s: %d, want 404", id, res.status)
		}
		if res := do(t, "DELETE", base+"/"+id, authorAccess, nil); res.status != 404 {
			t.Fatalf("delete unknown entry %s: %d, want 404", id, res.status)
		}
	}

	// Strangers (reader or another author) get nothing.
	strangerAccess, _, _ := register(t, "reader", "id")
	otherAuthorAccess, _, _ := register(t, "author", "id")
	for _, token := range []string{strangerAccess, otherAuthorAccess} {
		if res := do(t, "GET", base, token, nil); res.status != 403 {
			t.Fatalf("stranger list bible: %d, want 403", res.status)
		}
		if res := do(t, "POST", base, token, map[string]any{
			"kind": "term", "name": "Sisipan",
		}); res.status != 403 {
			t.Fatalf("stranger create entry: %d, want 403", res.status)
		}
		if res := do(t, "PATCH", base+"/"+entryID, token,
			map[string]any{"name": "Diubah"}); res.status != 403 {
			t.Fatalf("stranger patch entry: %d, want 403", res.status)
		}
		if res := do(t, "DELETE", base+"/"+entryID, token, nil); res.status != 403 {
			t.Fatalf("stranger delete entry: %d, want 403", res.status)
		}
	}

	// Actively contracted editor: read-only.
	editorAccess, _, editor := register(t, "reader", "id")
	editorID, _ := editor["id"].(string)
	insertContract(t, "editor", authorID, editorID, novelID, nil)
	if got := itemsOf(t, do(t, "GET", base, editorAccess, nil), "entries"); len(got) != 2 {
		t.Fatalf("editor bible list = %d, want 2", len(got))
	}
	if res := do(t, "POST", base, editorAccess, map[string]any{
		"kind": "term", "name": "Dari Editor",
	}); res.status != 403 {
		t.Fatalf("editor create entry: %d, want 403", res.status)
	}
	if res := do(t, "PATCH", base+"/"+entryID, editorAccess,
		map[string]any{"name": "Diubah Editor"}); res.status != 403 {
		t.Fatalf("editor patch entry: %d, want 403", res.status)
	}
	if res := do(t, "DELETE", base+"/"+entryID, editorAccess, nil); res.status != 403 {
		t.Fatalf("editor delete entry: %d, want 403", res.status)
	}

	// Actively contracted translator: read-only on BOTH the source
	// novel (novel_id) and the translated novel (translated_novel_id).
	sourceSlug := makeStudioNovel(t, authorAccess)
	sourceID := novelIDBySlug(t, sourceSlug)
	translatorAccess, _, translator := register(t, "reader", "en")
	translatorID, _ := translator["id"].(string)
	insertContract(t, "translation", authorID, translatorID, sourceID, &novelID)
	if res := do(t, "GET", base, translatorAccess, nil); res.status != 200 {
		t.Fatalf("translator reads translated novel bible: %d %s", res.status, res.raw)
	}
	sourceBase := "/api/v1/author/novels/" + sourceSlug + "/bible"
	if res := do(t, "GET", sourceBase, translatorAccess, nil); res.status != 200 {
		t.Fatalf("translator reads source novel bible: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", base, translatorAccess, map[string]any{
		"kind": "term", "name": "Dari Penerjemah",
	}); res.status != 403 {
		t.Fatalf("translator create entry: %d, want 403", res.status)
	}

	// Staff use Studio/Tokoh & Kata like members (and keep the
	// owner/staff write access bibleNovel grants): admin creates
	// an entry instead of hitting a console-only 403.
	adminAccess, _ := makeStaff(t, "admin")
	res = do(t, "POST", base, adminAccess, map[string]any{
		"kind": "faction", "name": "Serikat Juru Arsip",
	})
	if res.status != 201 {
		t.Fatalf("admin create entry: %d %s, want 201",
			res.status, res.raw)
	}

	// Owner delete: 204, gone from the list, second delete 404.
	if res := do(t, "DELETE", base+"/"+secondID, authorAccess, nil); res.status != 204 {
		t.Fatalf("owner delete entry: %d, want 204", res.status)
	}
	if got := itemsOf(t, do(t, "GET", base, authorAccess, nil), "entries"); len(got) != 1 {
		t.Fatalf("bible list after delete = %d, want 1", len(got))
	}
	if res := do(t, "DELETE", base+"/"+secondID, authorAccess, nil); res.status != 404 {
		t.Fatalf("re-delete entry: %d, want 404", res.status)
	}
}

func TestChapterEditorFieldsAndSanitization(t *testing.T) {
	setup(t)
	authorAccess, _, author := register(t, "author", "id")
	authorID, _ := author["id"].(string)
	slug := makeStudioNovel(t, authorAccess)
	novelID := novelIDBySlug(t, slug)
	chaptersPath := "/api/v1/author/novels/" + slug + "/chapters"

	// Defaults on a chapter created without the new fields.
	res := do(t, "GET", chaptersPath+"/1", authorAccess, nil)
	chapter, _ := res.body["chapter"].(map[string]any)
	if res.status != 200 || chapter["author_note"] != "" ||
		chapter["word_target"] != float64(0) || chapter["scheduled_at"] != nil ||
		chapter["chapter_label"] != "Bab" {
		t.Fatalf("chapter field defaults: %d %s", res.status, res.raw)
	}

	// Create with editor fields, a "Bab N -" title, and a body carrying
	// script/iframe/event-handler HTML plus markdown + a bible token.
	bibleUUID := "123e4567-e89b-12d3-a456-426614174000"
	res = do(t, "POST", chaptersPath, authorAccess, map[string]any{
		"number": 4, "title": "Bab 4 - Awal Baru", "is_published": true,
		"body": "## Pembuka\n\n**Tebal** dan [[bible:" + bibleUUID + "|Nirmala]] pergi. " +
			`<script>alert(1)</script> <img src="x" onerror="alert(2)"> ` +
			`<iframe src="https://evil.example"></iframe> Selesai.`,
		"author_note":   "Bab ini ditulis sambil hujan.",
		"word_target":   2000,
		"scheduled_at":  "2030-01-02T03:04:05Z",
		"chapter_label": "Episode",
	})
	chapter, _ = res.body["chapter"].(map[string]any)
	// Label is free choice and stored as-is; the "Bab 4 -" prefix is
	// stripped from the title regardless of the chosen label.
	if res.status != 201 || chapter["title"] != "Awal Baru" ||
		chapter["chapter_label"] != "Episode" ||
		chapter["author_note"] != "Bab ini ditulis sambil hujan." ||
		chapter["word_target"] != float64(2000) {
		t.Fatalf("create chapter with editor fields: %d %s", res.status, res.raw)
	}
	if scheduled, _ := chapter["scheduled_at"].(string); !strings.HasPrefix(scheduled, "2030-01-02T03:04:05") {
		t.Fatalf("scheduled_at = %v, want 2030-01-02T03:04:05Z", chapter["scheduled_at"])
	}
	// Pembuka, **Tebal**, dan, Nirmala (token name), pergi., Selesai. = 6;
	// the ## markup and the stripped HTML count for nothing.
	if chapter["word_count"] != float64(6) {
		t.Fatalf("word_count = %v, want 6 (%s)", chapter["word_count"], res.raw)
	}

	// Studio GET: sanitized body, markdown and bible token intact.
	res = do(t, "GET", chaptersPath+"/4", authorAccess, nil)
	chapter, _ = res.body["chapter"].(map[string]any)
	body, _ := chapter["body"].(string)
	if res.status != 200 || chapter["title"] != "Awal Baru" {
		t.Fatalf("studio chapter 4: %d %s", res.status, res.raw)
	}
	for _, banned := range []string{"<script", "alert", "onerror", "<iframe", "<img", "evil.example"} {
		if strings.Contains(body, banned) {
			t.Fatalf("stored body still contains %q: %q", banned, body)
		}
	}
	for _, kept := range []string{"## Pembuka", "**Tebal**", "[[bible:" + bibleUUID + "|Nirmala]]", "Selesai."} {
		if !strings.Contains(body, kept) {
			t.Fatalf("stored body lost %q: %q", kept, body)
		}
	}

	// Chapter meta in the studio list carries the fields too.
	found := false
	for _, c := range itemsOf(t, do(t, "GET", chaptersPath, authorAccess, nil), "chapters") {
		if c["number"] == float64(4) {
			found = c["author_note"] == "Bab ini ditulis sambil hujan." &&
				c["word_target"] == float64(2000) && c["scheduled_at"] != nil &&
				c["chapter_label"] == "Episode"
		}
	}
	if !found {
		t.Fatal("studio chapter list meta missing editor fields for chapter 4")
	}

	// PATCH the fields, then clear scheduled_at with explicit null.
	res = do(t, "PATCH", chaptersPath+"/4", authorAccess, map[string]any{
		"author_note": "Catatan revisi.", "word_target": 1500,
		"scheduled_at":  "2030-02-03T04:05:06Z",
		"title":         "Chapter 4 - Judul Revisi",
		"chapter_label": "Part",
	})
	chapter, _ = res.body["chapter"].(map[string]any)
	if res.status != 200 || chapter["title"] != "Judul Revisi" ||
		chapter["chapter_label"] != "Part" ||
		chapter["author_note"] != "Catatan revisi." ||
		chapter["word_target"] != float64(1500) {
		t.Fatalf("patch chapter fields: %d %s", res.status, res.raw)
	}
	res = do(t, "PATCH", chaptersPath+"/4", authorAccess, map[string]any{
		"scheduled_at": nil,
	})
	chapter, _ = res.body["chapter"].(map[string]any)
	if res.status != 200 || chapter["scheduled_at"] != nil ||
		chapter["author_note"] != "Catatan revisi." ||
		chapter["word_target"] != float64(1500) {
		t.Fatalf("clear scheduled_at: %d %s", res.status, res.raw)
	}

	// PATCH body is sanitized too (inline tags + javascript: link).
	res = do(t, "PATCH", chaptersPath+"/4", authorAccess, map[string]any{
		"body": `<p>Halo <b>dunia</b>.</p><p><a href="javascript:alert(3)" onclick="x()">Klik</a> [tautan](javascript:alert(4))</p>`,
	})
	if res.status != 200 {
		t.Fatalf("patch body: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", chaptersPath+"/4", authorAccess, nil)
	chapter, _ = res.body["chapter"].(map[string]any)
	body, _ = chapter["body"].(string)
	if body != "Halo dunia.\n\nKlik [tautan](#alert(4))" {
		t.Fatalf("sanitized patched body = %q", body)
	}

	// Validation on create and patch.
	for name, payload := range map[string]map[string]any{
		"word_target too big":  {"number": 5, "title": "X", "body": "isi", "word_target": 100001},
		"word_target negative": {"number": 5, "title": "X", "body": "isi", "word_target": -1},
		"author_note too long": {"number": 5, "title": "X", "body": "isi", "author_note": strings.Repeat("a", 2001)},
		"scheduled_at garbage": {"number": 5, "title": "X", "body": "isi", "scheduled_at": "besok pagi"},
		"label too long":       {"number": 5, "title": "X", "body": "isi", "chapter_label": strings.Repeat("a", 31)},
	} {
		if res := do(t, "POST", chaptersPath, authorAccess, payload); res.status != 400 {
			t.Fatalf("create %s: %d, want 400 (%s)", name, res.status, res.raw)
		}
	}
	// Draft-first autosave (P0-1): empty title/body drafts are
	// allowed; only publishing requires content.
	if res := do(t, "POST", chaptersPath, authorAccess, map[string]any{
		"number": 5, "title": "Bab 5 - ", "body": "<script>alert(1)</script>",
	}); res.status != 201 {
		t.Fatalf("empty draft create: %d, want 201 (%s)", res.status, res.raw)
	}
	for name, payload := range map[string]map[string]any{
		"word_target too big":  {"word_target": 100001},
		"author_note too long": {"author_note": strings.Repeat("a", 2001)},
		"scheduled_at garbage": {"scheduled_at": "nanti"},
		"label empty":          {"chapter_label": "  "},
		"label too long":       {"chapter_label": strings.Repeat("a", 31)},
		"number zero":          {"number": 0},
	} {
		if res := do(t, "PATCH", chaptersPath+"/4", authorAccess, payload); res.status != 400 {
			t.Fatalf("patch %s: %d, want 400 (%s)", name, res.status, res.raw)
		}
	}

	// A contracted editor is a guest: every direct PATCH is 403
	// editor_suggestion_only, text/title included.
	editorAccess, _, editor := register(t, "reader", "id")
	editorID, _ := editor["id"].(string)
	insertContract(t, "editor", authorID, editorID, novelID, nil)
	for name, payload := range map[string]map[string]any{
		"author_note":   {"author_note": "dari editor"},
		"word_target":   {"word_target": 999},
		"scheduled_at":  {"scheduled_at": "2030-03-04T05:06:07Z"},
		"clear sched":   {"scheduled_at": nil},
		"chapter_label": {"chapter_label": "Episode"},
		"number":        {"number": 9},
	} {
		if res := do(t, "PATCH", chaptersPath+"/4", editorAccess, payload); res.status != 403 {
			t.Fatalf("editor patch %s: %d, want 403 (%s)", name, res.status, res.raw)
		}
	}
	res = do(t, "PATCH", chaptersPath+"/4", editorAccess, map[string]any{
		"title": "Bab 4 - Suntingan Editor", "body": "Isi suntingan editor.",
	})
	if res.status != http.StatusForbidden || res.body["error"] != "editor_suggestion_only" {
		t.Fatalf("editor text patch: %d %s, want 403 editor_suggestion_only", res.status, res.raw)
	}

	// Owner renumbering: clash with chapter 1 is 409, a free number
	// moves the chapter (old number 404s afterwards).
	if res := do(t, "PATCH", chaptersPath+"/4", authorAccess,
		map[string]any{"number": 1}); res.status != 409 {
		t.Fatalf("renumber onto existing chapter: %d, want 409 (%s)", res.status, res.raw)
	}
	res = do(t, "PATCH", chaptersPath+"/4", authorAccess, map[string]any{
		"number": 9, "chapter_label": "Epilog",
	})
	chapter, _ = res.body["chapter"].(map[string]any)
	if res.status != 200 || chapter["number"] != float64(9) ||
		chapter["chapter_label"] != "Epilog" {
		t.Fatalf("renumber chapter: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", chaptersPath+"/4", authorAccess, nil); res.status != 404 {
		t.Fatalf("old chapter number after renumber: %d, want 404", res.status)
	}
	if res := do(t, "GET", chaptersPath+"/9", authorAccess, nil); res.status != 200 {
		t.Fatalf("new chapter number after renumber: %d, want 200", res.status)
	}
}
