package app_test

// Studio perfection integration tests (migration 000017): chapter
// versions + restore + autosave conflict, manuscript export,
// find & replace, reorder, bulk actions, writing stats, and the
// author comments inbox. Shares the app_test server/schema.

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"
)

func versionsOf(t *testing.T, token, slug, chapterID string) []map[string]any {
	t.Helper()
	return itemsOf(t, do(t, "GET",
		"/api/v1/author/novels/"+slug+"/chapters/"+chapterID+"/versions",
		token, nil), "versions")
}

func patchChapter(t *testing.T, token, slug string, number int, payload map[string]any) response {
	t.Helper()
	return do(t, "PATCH",
		fmt.Sprintf("/api/v1/author/novels/%s/chapters/%d", slug, number),
		token, payload)
}

func TestChapterVersionsRestoreAndConflict(t *testing.T) {
	setup(t)
	authorToken, _, _ := register(t, "author", "id")
	otherToken, _, _ := register(t, "author", "id")
	slug := makeStudioNovel(t, authorToken)
	ch1 := chapterIDOf(t, slug, 1) // created published
	ch2 := chapterIDOf(t, slug, 2) // draft

	// Born published -> one publish snapshot; author-owner only.
	vs := versionsOf(t, authorToken, slug, ch1)
	if len(vs) != 1 || vs[0]["source"] != "publish" || vs[0]["body"] != nil {
		t.Fatalf("ch1 versions = %v", vs)
	}
	if res := do(t, "GET", "/api/v1/author/novels/"+slug+
		"/chapters/"+ch1+"/versions", otherToken, nil); res.status != 403 {
		t.Fatalf("other author versions: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/author/novels/"+slug+
		"/chapters/123e4567-e89b-12d3-a456-426614174000/versions",
		authorToken, nil); res.status != 404 {
		t.Fatalf("unknown chapter versions: %d %s", res.status, res.raw)
	}

	// Draft save with no history -> autosave snapshot; an immediate
	// second save is inside the 10-minute window -> no new version.
	if res := patchChapter(t, authorToken, slug, 2,
		map[string]any{"body": "draft versi satu"}); res.status != 200 {
		t.Fatalf("patch ch2: %d %s", res.status, res.raw)
	}
	if vs = versionsOf(t, authorToken, slug, ch2); len(vs) != 1 ||
		vs[0]["source"] != "autosave" {
		t.Fatalf("ch2 versions after first save = %v", vs)
	}
	if res := patchChapter(t, authorToken, slug, 2,
		map[string]any{"body": "draft versi dua"}); res.status != 200 {
		t.Fatalf("patch ch2 again: %d %s", res.status, res.raw)
	}
	if vs = versionsOf(t, authorToken, slug, ch2); len(vs) != 1 {
		t.Fatalf("ch2 versions inside window = %d, want 1", len(vs))
	}
	// Age the snapshot past 10 minutes: next save snapshots again.
	if _, err := testPool.Exec(context.Background(),
		`UPDATE chapter_versions SET created_at = now() - interval '11 minutes'
		  WHERE chapter_id = $1`, ch2); err != nil {
		t.Fatalf("backdate version: %v", err)
	}
	if res := patchChapter(t, authorToken, slug, 2,
		map[string]any{"body": "draft versi tiga"}); res.status != 200 {
		t.Fatalf("patch ch2 third: %d %s", res.status, res.raw)
	}
	vs = versionsOf(t, authorToken, slug, ch2)
	if len(vs) != 2 {
		t.Fatalf("ch2 versions after window = %d, want 2", len(vs))
	}
	// Newest first, body fetchable.
	res := do(t, "GET", "/api/v1/author/novels/"+slug+"/chapters/"+ch2+
		"/versions/"+vs[0]["id"].(string), authorToken, nil)
	if res.status != 200 ||
		res.body["version"].(map[string]any)["body"] != "draft versi tiga" {
		t.Fatalf("get version: %d %s", res.status, res.raw)
	}

	// Publishing snapshots unconditionally.
	if res := patchChapter(t, authorToken, slug, 2,
		map[string]any{"is_published": true}); res.status != 200 {
		t.Fatalf("publish ch2: %d %s", res.status, res.raw)
	}
	vs = versionsOf(t, authorToken, slug, ch2)
	if len(vs) != 3 || vs[0]["source"] != "publish" {
		t.Fatalf("ch2 versions after publish = %v", vs)
	}

	// Restore the oldest snapshot: body reverts, a 'restore'
	// pre-image of the current state is kept.
	oldest := vs[len(vs)-1]["id"].(string)
	res = do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters/"+ch2+
		"/versions/"+oldest+"/restore", authorToken, map[string]any{})
	if res.status != 200 ||
		res.body["chapter"].(map[string]any)["body"] != "draft versi satu" {
		t.Fatalf("restore: %d %s", res.status, res.raw)
	}
	vs = versionsOf(t, authorToken, slug, ch2)
	if len(vs) != 4 || vs[0]["source"] != "restore" {
		t.Fatalf("ch2 versions after restore = %v", vs)
	}

	// Autosave conflict: fresh base saves, stale base 409s, omitted
	// base stays last-write-wins.
	res = do(t, "GET", "/api/v1/author/novels/"+slug+"/chapters/2",
		authorToken, nil)
	base := res.body["chapter"].(map[string]any)["updated_at"].(string)
	if res := patchChapter(t, authorToken, slug, 2, map[string]any{
		"body": "dari tab pertama", "base_updated_at": base,
	}); res.status != 200 {
		t.Fatalf("patch with fresh base: %d %s", res.status, res.raw)
	}
	res = patchChapter(t, authorToken, slug, 2, map[string]any{
		"body": "dari tab basi", "base_updated_at": base,
	})
	if res.status != http.StatusConflict || res.body["error"] != "conflict" ||
		res.body["server_updated_at"] == nil {
		t.Fatalf("stale base: %d %s", res.status, res.raw)
	}
	if res := patchChapter(t, authorToken, slug, 2,
		map[string]any{"body": "tanpa base tetap bisa"}); res.status != 200 {
		t.Fatalf("patch without base: %d %s", res.status, res.raw)
	}

	// History caps at 50: seed 55 rows, one restore prunes to 50.
	if _, err := testPool.Exec(context.Background(),
		`INSERT INTO chapter_versions (chapter_id, title, body, word_count, source)
		 SELECT $1, 'Bab Dua Draft', 'isi lama ' || g, 3, 'autosave'
		   FROM generate_series(1, 55) g`, ch2); err != nil {
		t.Fatalf("seed versions: %v", err)
	}
	vs = versionsOf(t, authorToken, slug, ch2)
	res = do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters/"+ch2+
		"/versions/"+vs[0]["id"].(string)+"/restore",
		authorToken, map[string]any{})
	if res.status != 200 {
		t.Fatalf("restore for prune: %d %s", res.status, res.raw)
	}
	var count int
	if err := testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM chapter_versions WHERE chapter_id = $1`,
		ch2).Scan(&count); err != nil {
		t.Fatalf("count versions: %v", err)
	}
	if count != 50 {
		t.Fatalf("versions after prune = %d, want 50", count)
	}
}

func TestExportAndFindReplace(t *testing.T) {
	setup(t)
	authorToken, _, author := register(t, "author", "id")
	otherToken, _, _ := register(t, "author", "id")
	slug := fmt.Sprintf("export-novel-%d", time.Now().UnixNano())
	res := do(t, "POST", "/api/v1/author/novels", authorToken, map[string]any{
		"title": "Novel Ekspor", "slug": slug, "genre": "fantasy",
		"language": "id", "synopsis": "sinopsis",
	})
	if res.status != http.StatusCreated {
		t.Fatalf("create novel: %d %s", res.status, res.raw)
	}
	var bibleID string
	if err := testPool.QueryRow(context.Background(),
		`INSERT INTO bible_entries (novel_id, kind, name, created_by)
		 SELECT id, 'character', 'Nirmala', $2 FROM novels WHERE slug = $1
		 RETURNING id::text`, slug, author["id"]).Scan(&bibleID); err != nil {
		t.Fatalf("insert bible entry: %v", err)
	}
	body1 := "[[bible:" + bibleID + "|Nirmala]] pergi ke [[bible:" + bibleID +
		"]] kota. Nirmala tersenyum.\n" +
		`::chat:: {"b":[{"f":"Raka","t":"Halo Nirmala"}]}` + "\n**Tebal** kata."
	for _, ch := range []map[string]any{
		{"number": 1, "title": "Awal", "body": body1, "is_published": false},
		{"number": 2, "title": "Lanjutan", "body": "Nirmala lagi di sini.",
			"is_published": false},
	} {
		res = do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters",
			authorToken, ch)
		if res.status != http.StatusCreated {
			t.Fatalf("create chapter: %d %s", res.status, res.raw)
		}
	}

	// TXT export: tokens -> names, boxes readable, markdown stripped,
	// drafts included and marked, attachment disposition.
	res = do(t, "GET", "/api/v1/author/novels/"+slug+"/export?format=txt",
		authorToken, nil)
	if res.status != 200 {
		t.Fatalf("export txt: %d %s", res.status, res.raw)
	}
	if cd := res.headers.Get("Content-Disposition"); !strings.Contains(cd,
		`attachment; filename="`+slug+`.txt"`) {
		t.Fatalf("content-disposition = %q", cd)
	}
	for _, want := range []string{
		"Novel Ekspor", "Bab 1 - Awal (draft)", "Bab 2 - Lanjutan (draft)",
		"Nirmala pergi ke Nirmala kota. Nirmala tersenyum.",
		"Raka: Halo Nirmala", "Tebal kata.", "Nirmala lagi di sini.",
	} {
		if !strings.Contains(res.raw, want) {
			t.Fatalf("export txt missing %q:\n%s", want, res.raw)
		}
	}
	for _, banned := range []string{"[[bible", "::chat::", "**Tebal**"} {
		if strings.Contains(res.raw, banned) {
			t.Fatalf("export txt contains %q:\n%s", banned, res.raw)
		}
	}
	// MD keeps markdown, still resolves tokens/boxes.
	res = do(t, "GET", "/api/v1/author/novels/"+slug+"/export?format=md",
		authorToken, nil)
	if res.status != 200 || !strings.Contains(res.raw, "# Novel Ekspor") ||
		!strings.Contains(res.raw, "## Bab 1 - Awal (draft)") ||
		!strings.Contains(res.raw, "**Tebal**") ||
		strings.Contains(res.raw, "[[bible") {
		t.Fatalf("export md: %d\n%s", res.status, res.raw)
	}
	// Studio Nulis pribadi: publish ditolak server, export
	// PDF/DOC/EPUB jalan, format asing tetap ditolak.
	if res := do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters",
		authorToken, map[string]any{
			"number": 3, "title": "Publik", "body": "isi",
			"is_published": true,
		}); res.status != 403 ||
		!strings.Contains(res.raw, "private_studio_publish_disabled") {
		t.Fatalf("publish chapter: %d %s, want 403 private", res.status, res.raw)
	}
	for format, want := range map[string]string{
		"pdf":  "%PDF-",
		"doc":  "Novel Ekspor",
		"epub": "mimetype",
	} {
		res = do(t, "GET",
			"/api/v1/author/novels/"+slug+"/export?format="+format,
			authorToken, nil)
		if res.status != 200 || !strings.Contains(res.raw, want) {
			t.Fatalf("export %s: %d", format, res.status)
		}
		if cd := res.headers.Get("Content-Disposition"); !strings.Contains(cd,
			`attachment; filename="`+slug+"."+format+`"`) {
			t.Fatalf("export %s disposition = %q", format, cd)
		}
	}
	if res := do(t, "GET", "/api/v1/author/novels/"+slug+"/export?format=docx",
		authorToken, nil); res.status != 400 {
		t.Fatalf("export docx: %d, want 400", res.status)
	}
	if res := do(t, "GET", "/api/v1/author/novels/"+slug+"/export",
		otherToken, nil); res.status != 403 {
		t.Fatalf("export other author: %d, want 403", res.status)
	}

	// Dry run counts prose only: ch1 has 1 prose "Nirmala" (token +
	// chat copies are skipped), ch2 has 1.
	res = do(t, "POST", "/api/v1/author/novels/"+slug+"/find-replace",
		authorToken, map[string]any{
			"find": "Nirmala", "replace": "Sari", "dry_run": true,
		})
	if res.status != 200 || res.body["total_occurrences"] != float64(2) ||
		res.body["chapters_affected"] != float64(2) ||
		res.body["chapters_scanned"] != float64(2) {
		t.Fatalf("find-replace dry: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/author/novels/"+slug+"/chapters/1",
		authorToken, nil)
	if got := res.body["chapter"].(map[string]any)["body"]; got != body1 {
		t.Fatalf("dry run changed body: %v", got)
	}

	// Real run: prose replaced, token + chat payload untouched, and a
	// pre-image version snapshot exists for undo.
	res = do(t, "POST", "/api/v1/author/novels/"+slug+"/find-replace",
		authorToken, map[string]any{"find": "Nirmala", "replace": "Sari"})
	if res.status != 200 || res.body["total_occurrences"] != float64(2) {
		t.Fatalf("find-replace real: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/author/novels/"+slug+"/chapters/1",
		authorToken, nil)
	got := res.body["chapter"].(map[string]any)["body"].(string)
	for _, want := range []string{
		"[[bible:" + bibleID + "|Nirmala]]", "Sari tersenyum",
		`"t":"Halo Nirmala"`,
	} {
		if !strings.Contains(got, want) {
			t.Fatalf("after replace missing %q:\n%s", want, got)
		}
	}
	if vs := versionsOf(t, authorToken, slug, chapterIDOf(t, slug, 1)); len(vs) < 2 {
		t.Fatalf("find-replace pre-image snapshot missing: %v", vs)
	}
	if res := do(t, "POST", "/api/v1/author/novels/"+slug+"/find-replace",
		authorToken, map[string]any{"find": "", "replace": "x"}); res.status != 400 {
		t.Fatalf("find-replace empty find: %d, want 400", res.status)
	}
	if res := do(t, "POST", "/api/v1/author/novels/"+slug+"/find-replace",
		otherToken, map[string]any{"find": "Sari", "replace": "x"}); res.status != 403 {
		t.Fatalf("find-replace other author: %d, want 403", res.status)
	}
}

func TestReorderAndBulkChapters(t *testing.T) {
	setup(t)
	authorToken, _, _ := register(t, "author", "id")
	otherToken, _, _ := register(t, "author", "id")
	slug := makeStudioNovel(t, authorToken)
	ids := map[int]string{1: chapterIDOf(t, slug, 1),
		2: chapterIDOf(t, slug, 2), 3: chapterIDOf(t, slug, 3)}

	numbersOf := func(chapters []map[string]any) []int {
		out := []int{}
		for _, c := range chapters {
			out = append(out, int(c["number"].(float64)))
		}
		return out
	}
	// Full reorder [3,1,2]; studio list and public list respect it.
	res := do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters/reorder",
		authorToken, map[string]any{"ids": []string{ids[3], ids[1], ids[2]}})
	if res.status != 200 {
		t.Fatalf("reorder: %d %s", res.status, res.raw)
	}
	if got := fmt.Sprint(numbersOf(itemsOf(t, res, "chapters"))); got != "[3 1 2]" {
		t.Fatalf("reorder response order = %s", got)
	}
	public := itemsOf(t, do(t, "GET", "/api/v1/novels/"+slug+"/chapters",
		"", nil), "chapters")
	if got := fmt.Sprint(numbersOf(public)); got != "[3 1]" {
		t.Fatalf("public order after reorder = %s, want [3 1]", got)
	}
	// Partial reorder moves the listed chapter to the front.
	res = do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters/reorder",
		authorToken, map[string]any{"ids": []string{ids[2]}})
	if got := fmt.Sprint(numbersOf(itemsOf(t, res, "chapters"))); got != "[2 3 1]" {
		t.Fatalf("partial reorder order = %s, want [2 3 1]", got)
	}
	if res := do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters/reorder",
		authorToken, map[string]any{
			"ids": []string{"123e4567-e89b-12d3-a456-426614174000"},
		}); res.status != 400 {
		t.Fatalf("reorder foreign id: %d, want 400", res.status)
	}
	if res := do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters/reorder",
		otherToken, map[string]any{"ids": []string{ids[1]}}); res.status != 403 {
		t.Fatalf("reorder other author: %d, want 403", res.status)
	}

	bulk := func(token string, payload map[string]any) response {
		return do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters/bulk",
			token, payload)
	}
	// Bulk draft, then publish one (snapshot), schedule the other.
	if res := bulk(authorToken, map[string]any{
		"ids": []string{ids[1], ids[3]}, "action": "draft",
	}); res.status != 200 {
		t.Fatalf("bulk draft: %d %s", res.status, res.raw)
	}
	if public := itemsOf(t, do(t, "GET", "/api/v1/novels/"+slug+"/chapters",
		"", nil), "chapters"); len(public) != 0 {
		t.Fatalf("public after bulk draft = %v", public)
	}
	before := len(versionsOf(t, authorToken, slug, ids[1]))
	if res := bulk(authorToken, map[string]any{
		"ids": []string{ids[1]}, "action": "publish",
	}); res.status != 200 {
		t.Fatalf("bulk publish: %d %s", res.status, res.raw)
	}
	if after := len(versionsOf(t, authorToken, slug, ids[1])); after != before+1 {
		t.Fatalf("bulk publish snapshots: %d -> %d", before, after)
	}
	future := time.Now().Add(48 * time.Hour).UTC().Format(time.RFC3339)
	if res := bulk(authorToken, map[string]any{
		"ids": []string{ids[3]}, "action": "schedule", "scheduled_at": future,
	}); res.status != 200 {
		t.Fatalf("bulk schedule: %d %s", res.status, res.raw)
	}
	public = itemsOf(t, do(t, "GET", "/api/v1/novels/"+slug+"/chapters",
		"", nil), "chapters")
	if got := fmt.Sprint(numbersOf(public)); got != "[1]" {
		t.Fatalf("public after schedule = %s, want [1] (3 hidden)", got)
	}
	// Validation: past schedule, missing schedule, schedule on
	// publish, unknown action, foreign id — all 400, nothing changes.
	past := time.Now().Add(-time.Hour).UTC().Format(time.RFC3339)
	for name, payload := range map[string]map[string]any{
		"past schedule":    {"ids": []string{ids[2]}, "action": "schedule", "scheduled_at": past},
		"missing schedule": {"ids": []string{ids[2]}, "action": "schedule"},
		"schedule on pub":  {"ids": []string{ids[2]}, "action": "publish", "scheduled_at": future},
		"unknown action":   {"ids": []string{ids[2]}, "action": "delete"},
		"foreign id": {"ids": []string{ids[2],
			"123e4567-e89b-12d3-a456-426614174000"}, "action": "publish"},
		"empty ids": {"ids": []string{}, "action": "publish"},
	} {
		if res := bulk(authorToken, payload); res.status != 400 {
			t.Fatalf("bulk %s: %d %s, want 400", name, res.status, res.raw)
		}
	}
	chapters := itemsOf(t, do(t, "GET",
		"/api/v1/author/novels/"+slug+"/chapters", authorToken, nil), "chapters")
	for _, c := range chapters {
		if int(c["number"].(float64)) == 2 && c["is_published"] == true {
			t.Fatalf("failed bulk batches published chapter 2: %v", c)
		}
	}
	if res := bulk(otherToken, map[string]any{
		"ids": []string{ids[1]}, "action": "draft",
	}); res.status != 403 {
		t.Fatalf("bulk other author: %d, want 403", res.status)
	}
}

func TestAuthorStatsAndCommentsInbox(t *testing.T) {
	setup(t)
	authorToken, _, author := register(t, "author", "id")
	readerToken, _, _ := register(t, "reader", "id")
	slug := fmt.Sprintf("stats-novel-%d", time.Now().UnixNano())
	res := do(t, "POST", "/api/v1/author/novels", authorToken, map[string]any{
		"title": "Novel Statistik", "slug": slug, "genre": "drama",
		"language": "id", "synopsis": "sinopsis",
	})
	if res.status != http.StatusCreated {
		t.Fatalf("create novel: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters",
		authorToken, map[string]any{
			"number": 1, "title": "Awal", "is_published": true,
			"body": "satu dua tiga empat lima",
		})
	if res.status != http.StatusCreated {
		t.Fatalf("create chapter: %d %s", res.status, res.raw)
	}
	stats := func(token string) map[string]any {
		t.Helper()
		res := do(t, "GET", "/api/v1/author/stats", token, nil)
		if res.status != 200 {
			t.Fatalf("stats: %d %s", res.status, res.raw)
		}
		return res.body["stats"].(map[string]any)
	}
	st := stats(authorToken)
	if st["words_today"] != float64(5) || st["streak_days"] != float64(1) ||
		st["total_words"] != float64(5) {
		t.Fatalf("stats after create = %v", st)
	}
	// +3 words today; then deleting words does not subtract.
	if res := patchChapter(t, authorToken, slug, 1, map[string]any{
		"body": "satu dua tiga empat lima enam tujuh delapan",
	}); res.status != 200 {
		t.Fatalf("grow chapter: %d %s", res.status, res.raw)
	}
	if res := patchChapter(t, authorToken, slug, 1, map[string]any{
		"body": "satu dua",
	}); res.status != 200 {
		t.Fatalf("shrink chapter: %d %s", res.status, res.raw)
	}
	st = stats(authorToken)
	// Live chapter edits land in the pending-edit draft (000082):
	// words_today still counts the writing, total_words keeps the
	// published body (5) until Terbitkan Perubahan.
	if st["words_today"] != float64(8) || st["total_words"] != float64(5) {
		t.Fatalf("stats after edits = %v", st)
	}
	novels := st["novels"].([]any)
	if len(novels) != 1 ||
		novels[0].(map[string]any)["slug"] != slug ||
		novels[0].(map[string]any)["total_words"] != float64(5) ||
		novels[0].(map[string]any)["chapters"] != float64(1) {
		t.Fatalf("per-novel stats = %v", novels)
	}
	// Seed yesterday + the day before: streak becomes 3.
	if _, err := testPool.Exec(context.Background(),
		`INSERT INTO writing_days (user_id, day, words) VALUES
		   ($1, (now() AT TIME ZONE 'utc')::date - 1, 100),
		   ($1, (now() AT TIME ZONE 'utc')::date - 2, 100)`,
		author["id"]); err != nil {
		t.Fatalf("seed writing days: %v", err)
	}
	if st = stats(authorToken); st["streak_days"] != float64(3) {
		t.Fatalf("streak = %v, want 3", st["streak_days"])
	}
	// Area D: author stats is role-guarded; a pure reader gets
	// 403 role_not_active, not an empty 200.
	if res := do(t, "GET", "/api/v1/author/stats", readerToken, nil); res.status != http.StatusForbidden ||
		res.body["error"] != "role_not_active" {
		t.Fatalf("reader stats = %d %s, want 403 role_not_active", res.status, res.raw)
	}

	// Comments inbox: reader comments (chapter + paragraph), author
	// sees both unread with context; own replies stay out.
	chapterID := chapterIDOf(t, slug, 1)
	var commentIDs []string
	for _, payload := range []map[string]any{
		{"body": "Bab yang bagus!"},
		{"body": "Paragraf ini kena banget.", "paragraph_index": 0},
	} {
		res = do(t, "POST", "/api/v1/chapters/"+chapterID+"/comments",
			readerToken, payload)
		if res.status != http.StatusCreated {
			t.Fatalf("reader comment: %d %s", res.status, res.raw)
		}
		commentIDs = append(commentIDs,
			res.body["comment"].(map[string]any)["id"].(string))
	}
	inbox := itemsOf(t, do(t, "GET", "/api/v1/author/comments",
		authorToken, nil), "comments")
	if len(inbox) != 2 {
		t.Fatalf("inbox = %v, want 2", inbox)
	}
	for _, c := range inbox {
		if c["unread"] != true ||
			c["novel"].(map[string]any)["slug"] != slug ||
			int(c["chapter"].(map[string]any)["number"].(float64)) != 1 {
			t.Fatalf("inbox entry = %v", c)
		}
	}
	if got := itemsOf(t, do(t, "GET", "/api/v1/author/comments?unread=1",
		authorToken, nil), "comments"); len(got) != 2 {
		t.Fatalf("unread inbox = %d, want 2", len(got))
	}
	// Area D role guard: reader inbox is 403, not empty 200.
	if res := do(t, "GET", "/api/v1/author/comments", readerToken, nil); res.status != http.StatusForbidden ||
		res.body["error"] != "role_not_active" {
		t.Fatalf("reader inbox = %d %s, want 403 role_not_active", res.status, res.raw)
	}
	// Mark one read (idempotent), reply to the other (marks it read).
	for i := 0; i < 2; i++ {
		if res := do(t, "POST", "/api/v1/author/comments/"+commentIDs[0]+
			"/read", authorToken, map[string]any{}); res.status != 200 {
			t.Fatalf("mark read #%d: %d %s", i, res.status, res.raw)
		}
	}
	res = do(t, "POST", "/api/v1/author/comments/"+commentIDs[1]+"/reply",
		authorToken, map[string]any{"body": "Makasih sudah baca!"})
	if res.status != http.StatusCreated ||
		res.body["comment"].(map[string]any)["author"].(map[string]any)["id"] != author["id"] {
		t.Fatalf("reply: %d %s", res.status, res.raw)
	}
	if got := itemsOf(t, do(t, "GET", "/api/v1/author/comments?unread=1",
		authorToken, nil), "comments"); len(got) != 0 {
		t.Fatalf("unread after read+reply = %v, want 0", got)
	}
	if got := itemsOf(t, do(t, "GET", "/api/v1/author/comments",
		authorToken, nil), "comments"); len(got) != 2 {
		t.Fatalf("inbox after reply = %d, want 2 (own reply excluded)", len(got))
	}
	// Someone else's novel comment is invisible to reply/read;
	// a pure reader hits the Area D role guard (403) first.
	if res := do(t, "POST", "/api/v1/author/comments/"+commentIDs[0]+
		"/reply", readerToken, map[string]any{"body": "bukan penulis"}); res.status != http.StatusForbidden {
		t.Fatalf("reader reply: %d, want 403", res.status)
	}
	if res := do(t, "POST", "/api/v1/author/comments/"+commentIDs[0]+
		"/read", readerToken, map[string]any{}); res.status != http.StatusForbidden {
		t.Fatalf("reader mark read: %d, want 403", res.status)
	}
}
