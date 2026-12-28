package app_test

// Integrasi hapus karya sendiri (DELETE /author/novels/{slug}),
// konsistensi counts novel AKSPEN (dibaca/like/rating/komentar),
// dan novels.updated_at yang naik saat bab dibuat/diedit/dihapus/
// publish/unpublish.

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"
)

func akspenTestNovel(t *testing.T, authorToken, slug, title string) {
	t.Helper()
	res := do(t, "POST", "/api/v1/author/novels", authorToken, map[string]any{
		"title": title, "slug": slug, "genre": "fantasy",
		"language": "id", "synopsis": "Karya tes counts dan hapus.",
	})
	if res.status != 201 {
		t.Fatalf("create novel: %d %s", res.status, res.raw)
	}
}

func akspenTestChapter(t *testing.T, authorToken, slug string, number int, body string) {
	t.Helper()
	res := do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters",
		authorToken, map[string]any{
			"number": number,
			"title":  fmt.Sprintf("Bab %d", number),
			"body":   body,
		})
	if res.status != 201 {
		t.Fatalf("create chapter %d: %d %s", number, res.status, res.raw)
	}
}

// detailCount membaca satu count dari kartu detail AKSPEN.
func detailCount(t *testing.T, slug, token, field string) float64 {
	t.Helper()
	res := do(t, "GET", "/api/v1/akspen-novels/"+slug, token, nil)
	if res.status != 200 {
		t.Fatalf("detail: %d %s", res.status, res.raw)
	}
	novel, _ := res.body["novel"].(map[string]any)
	v, _ := novel[field].(float64)
	return v
}

func TestAkspenNovelCountsConsistent(t *testing.T) {
	setup(t)
	authorToken, _, _ := register(t, "author", "id")
	readerToken, _, _ := register(t, "reader", "id")
	reader2Token, _, reader2 := register(t, "reader", "id")
	staffToken, _, staff := register(t, "reader", "id")
	if _, err := testPool.Exec(context.Background(),
		`UPDATE users SET role = 'admin' WHERE id = $1`, staff["id"]); err != nil {
		t.Fatalf("promote staff: %v", err)
	}
	slug := fmt.Sprintf("counts-%d", time.Now().UnixNano()%100000000)
	akspenTestNovel(t, authorToken, slug, "Counts Konsisten")
	akspenTestChapter(t, authorToken, slug, 1, "Isi bab pertama counts.")
	akspenTestChapter(t, authorToken, slug, 2, "Isi bab kedua counts.")
	if res := do(t, "POST", "/api/v1/akspen-novels/"+slug+"/publish",
		authorToken, nil); res.status != 200 {
		t.Fatalf("publish: %d %s", res.status, res.raw)
	}

	// Dibaca: refresh berulang member yang sama di bab yang sama
	// hanya +1; penulis sendiri dan staff tidak dihitung; bab
	// lain dan member lain masing-masing +1.
	for i := 0; i < 3; i++ {
		if res := do(t, "GET", "/api/v1/akspen-novels/"+slug+"/chapters/1",
			readerToken, nil); res.status != 200 {
			t.Fatalf("read ch1 #%d: %d %s", i, res.status, res.raw)
		}
	}
	for _, token := range []string{authorToken, staffToken} {
		if res := do(t, "GET", "/api/v1/akspen-novels/"+slug+"/chapters/1",
			token, nil); res.status != 200 {
			t.Fatalf("read ch1 author/staff: %d %s", res.status, res.raw)
		}
	}
	if got := detailCount(t, slug, readerToken, "reads_count"); got != 1 {
		t.Fatalf("reads_count after refresh+author+staff = %v, want 1", got)
	}
	do(t, "GET", "/api/v1/akspen-novels/"+slug+"/chapters/2", readerToken, nil)
	do(t, "GET", "/api/v1/akspen-novels/"+slug+"/chapters/1", reader2Token, nil)
	if got := detailCount(t, slug, readerToken, "reads_count"); got != 3 {
		t.Fatalf("reads_count after ch2+reader2 = %v, want 3", got)
	}
	var dailyServed int64
	if err := testPool.QueryRow(context.Background(), `
		SELECT COALESCE(SUM(v.served), 0) FROM chapter_view_daily v
		  JOIN novels n ON n.id = v.novel_id WHERE n.slug = $1`,
		slug).Scan(&dailyServed); err != nil || dailyServed != 3 {
		t.Fatalf("chapter_view_daily served = %d (err %v), want 3",
			dailyServed, err)
	}

	// Like: karya sendiri 403 own_novel; like/unlike idempoten.
	res := do(t, "POST", "/api/v1/akspen-novels/"+slug+"/like", authorToken, nil)
	if res.status != 403 || !strings.Contains(res.raw, `"own_novel"`) {
		t.Fatalf("like own: %d %s, want 403 own_novel", res.status, res.raw)
	}
	for i := 0; i < 2; i++ {
		res = do(t, "POST", "/api/v1/akspen-novels/"+slug+"/like", readerToken, nil)
		if res.status != 200 || !strings.Contains(res.raw, `"likes_count":1`) ||
			!strings.Contains(res.raw, `"liked_by_me":true`) {
			t.Fatalf("like #%d: %d %s", i, res.status, res.raw)
		}
	}
	if got := detailCount(t, slug, readerToken, "likes_count"); got != 1 {
		t.Fatalf("detail likes_count = %v, want 1", got)
	}
	for i := 0; i < 2; i++ {
		res = do(t, "DELETE", "/api/v1/akspen-novels/"+slug+"/like", readerToken, nil)
		if res.status != 200 || !strings.Contains(res.raw, `"likes_count":0`) ||
			!strings.Contains(res.raw, `"liked_by_me":false`) {
			t.Fatalf("unlike #%d: %d %s", i, res.status, res.raw)
		}
	}
	do(t, "POST", "/api/v1/akspen-novels/"+slug+"/like", readerToken, nil)

	// Rating: karya sendiri 403 own_novel; PUT ulang mengubah,
	// bukan menambah penilai; hapus rating idempoten.
	res = do(t, "PUT", "/api/v1/akspen-novels/"+slug+"/rating",
		authorToken, map[string]any{"rating": 5})
	if res.status != 403 || !strings.Contains(res.raw, `"own_novel"`) {
		t.Fatalf("rating own: %d %s, want 403 own_novel", res.status, res.raw)
	}
	do(t, "PUT", "/api/v1/akspen-novels/"+slug+"/rating",
		readerToken, map[string]any{"rating": 5})
	res = do(t, "PUT", "/api/v1/akspen-novels/"+slug+"/rating",
		readerToken, map[string]any{"rating": 3})
	if !strings.Contains(res.raw, `"rating_count":1`) ||
		!strings.Contains(res.raw, `"rating_avg":3`) {
		t.Fatalf("re-rating: %s, want count 1 avg 3", res.raw)
	}
	res = do(t, "PUT", "/api/v1/akspen-novels/"+slug+"/rating",
		reader2Token, map[string]any{"rating": 5})
	if !strings.Contains(res.raw, `"rating_count":2`) ||
		!strings.Contains(res.raw, `"rating_avg":4`) {
		t.Fatalf("second rating: %s, want count 2 avg 4", res.raw)
	}
	for i := 0; i < 2; i++ {
		res = do(t, "DELETE", "/api/v1/akspen-novels/"+slug+"/rating",
			readerToken, nil)
		if res.status != 200 || !strings.Contains(res.raw, `"rating_count":1`) {
			t.Fatalf("delete rating #%d: %d %s", i, res.status, res.raw)
		}
	}
	do(t, "PUT", "/api/v1/akspen-novels/"+slug+"/rating",
		readerToken, map[string]any{"rating": 4})
	if got := detailCount(t, slug, readerToken, "rating_count"); got != 2 {
		t.Fatalf("detail rating_count = %v, want 2", got)
	}

	// Komentar: count detail = jumlah tampil di semua bab terbit,
	// sama dengan jumlah comments_count per bab dan total daftar.
	res = do(t, "POST", "/api/v1/akspen-novels/"+slug+"/chapters/1/comments",
		readerToken, map[string]any{"body": "Komentar bab satu."})
	if res.status != 201 {
		t.Fatalf("comment ch1: %d %s", res.status, res.raw)
	}
	parent, _ := res.body["comment"].(map[string]any)
	parentID, _ := parent["id"].(string)
	res = do(t, "POST", "/api/v1/akspen-novels/"+slug+"/chapters/1/comments",
		authorToken, map[string]any{
			"body": "Balasan penulis.", "parent_id": parentID})
	if res.status != 201 {
		t.Fatalf("reply: %d %s", res.status, res.raw)
	}
	reply, _ := res.body["comment"].(map[string]any)
	replyID, _ := reply["id"].(string)
	if res := do(t, "POST", "/api/v1/akspen-novels/"+slug+"/chapters/2/comments",
		reader2Token, map[string]any{"body": "Komentar bab dua."}); res.status != 201 {
		t.Fatalf("comment ch2: %d %s", res.status, res.raw)
	}
	if got := detailCount(t, slug, readerToken, "comments_count"); got != 3 {
		t.Fatalf("detail comments_count = %v, want 3", got)
	}
	res = do(t, "GET", "/api/v1/akspen-novels/"+slug, readerToken, nil)
	chapters, _ := res.body["chapters"].([]any)
	var chapterSum float64
	for _, c := range chapters {
		chapterSum += c.(map[string]any)["comments_count"].(float64)
	}
	if chapterSum != 3 {
		t.Fatalf("sum chapter comments_count = %v, want 3 (%s)",
			chapterSum, res.raw)
	}
	res = do(t, "GET", "/api/v1/akspen-novels?q=Counts+Konsisten", "", nil)
	if res.status != 200 || !strings.Contains(res.raw, slug) ||
		!strings.Contains(res.raw, `"comments_count":3`) {
		t.Fatalf("catalog comments_count: %d %s", res.status, res.raw)
	}

	// Komentar paragraf warisan + komentar penulis terhapus tidak
	// tampil di daftar AKSPEN, jadi tidak boleh terhitung.
	if _, err := testPool.Exec(context.Background(), `
		INSERT INTO comments (chapter_id, user_id, paragraph_index, body)
		SELECT c.id, $2, 0, 'Komentar paragraf warisan.'
		  FROM chapters c JOIN novels n ON n.id = c.novel_id
		 WHERE n.slug = $1 AND c.number = 1`, slug, reader2["id"]); err != nil {
		t.Fatalf("insert paragraph comment: %v", err)
	}
	ghostToken, _, ghost := register(t, "reader", "id")
	if res := do(t, "POST", "/api/v1/akspen-novels/"+slug+"/chapters/1/comments",
		ghostToken, map[string]any{"body": "Komentar akun terhapus."}); res.status != 201 {
		t.Fatalf("ghost comment: %d %s", res.status, res.raw)
	}
	if _, err := testPool.Exec(context.Background(),
		`UPDATE users SET deleted_at = now() WHERE id = $1`,
		ghost["id"]); err != nil {
		t.Fatalf("delete ghost user: %v", err)
	}
	if got := detailCount(t, slug, readerToken, "comments_count"); got != 3 {
		t.Fatalf("comments_count with paragraph+deleted-author = %v, want 3", got)
	}
	res = do(t, "GET", "/api/v1/akspen-novels/"+slug+"/chapters/1/comments",
		readerToken, nil)
	if !strings.Contains(res.raw, `"total":2`) {
		t.Fatalf("comments list total: %s, want total 2", res.raw)
	}

	// Induk disembunyikan moderasi: balasan ikut tidak tampil dan
	// tidak terhitung.
	if _, err := testPool.Exec(context.Background(),
		`UPDATE comments SET hidden_at = now() WHERE id = $1`,
		parentID); err != nil {
		t.Fatalf("hide parent: %v", err)
	}
	if got := detailCount(t, slug, readerToken, "comments_count"); got != 1 {
		t.Fatalf("comments_count parent hidden = %v, want 1", got)
	}
	res = do(t, "GET", "/api/v1/akspen-novels/"+slug+"/chapters/1/comments",
		readerToken, nil)
	if !strings.Contains(res.raw, `"total":0`) {
		t.Fatalf("comments list parent hidden: %s, want total 0", res.raw)
	}
	if _, err := testPool.Exec(context.Background(),
		`UPDATE comments SET hidden_at = NULL WHERE id = $1`,
		parentID); err != nil {
		t.Fatalf("unhide parent: %v", err)
	}

	// Hapus komentar menurunkan count persis sejumlah baris hilang.
	if res := do(t, "DELETE",
		"/api/v1/akspen-novels/"+slug+"/chapters/1/comments/"+replyID,
		authorToken, nil); res.status != 200 {
		t.Fatalf("delete reply: %d %s", res.status, res.raw)
	}
	if got := detailCount(t, slug, readerToken, "comments_count"); got != 2 {
		t.Fatalf("comments_count after delete reply = %v, want 2", got)
	}
	if res := do(t, "DELETE",
		"/api/v1/akspen-novels/"+slug+"/chapters/1/comments/"+parentID,
		readerToken, nil); res.status != 200 {
		t.Fatalf("delete parent: %d %s", res.status, res.raw)
	}
	if got := detailCount(t, slug, readerToken, "comments_count"); got != 1 {
		t.Fatalf("comments_count after delete parent = %v, want 1", got)
	}
}

// sentinelUpdatedAt memundurkan novels.updated_at ke tahun 2000
// supaya kenaikan aktivitas terlihat tanpa bergantung jam.
func sentinelUpdatedAt(t *testing.T, slug string) {
	t.Helper()
	if _, err := testPool.Exec(context.Background(),
		`UPDATE novels SET updated_at = '2000-01-01T00:00:00Z'
		  WHERE slug = $1`, slug); err != nil {
		t.Fatalf("sentinel updated_at: %v", err)
	}
}

func assertUpdatedBumped(t *testing.T, slug, step string, want bool) {
	t.Helper()
	var bumped bool
	if err := testPool.QueryRow(context.Background(),
		`SELECT updated_at > '2000-01-02T00:00:00Z' FROM novels
		  WHERE slug = $1`, slug).Scan(&bumped); err != nil {
		t.Fatalf("read updated_at after %s: %v", step, err)
	}
	if bumped != want {
		t.Fatalf("updated_at bumped after %s = %v, want %v", step, bumped, want)
	}
}

func TestAkspenNovelUpdatedAtAndDeleteOwn(t *testing.T) {
	setup(t)
	authorToken, _, author := register(t, "author", "id")
	readerToken, _, _ := register(t, "reader", "id")
	staffToken, _, staff := register(t, "reader", "id")
	if _, err := testPool.Exec(context.Background(),
		`UPDATE users SET role = 'admin' WHERE id = $1`, staff["id"]); err != nil {
		t.Fatalf("promote staff: %v", err)
	}
	nano := time.Now().UnixNano() % 100000000
	slug := fmt.Sprintf("hapus-karya-%d", nano)
	title := fmt.Sprintf("Hapus Karya %d", nano)
	akspenTestNovel(t, authorToken, slug, title)
	akspenTestChapter(t, authorToken, slug, 1, "Isi bab pertama hapus.")

	// Bab dibuat / diedit menaikkan updated_at.
	sentinelUpdatedAt(t, slug)
	akspenTestChapter(t, authorToken, slug, 2, "Isi bab kedua hapus.")
	assertUpdatedBumped(t, slug, "create chapter", true)

	sentinelUpdatedAt(t, slug)
	res := do(t, "PATCH", "/api/v1/author/novels/"+slug+"/chapters/2",
		authorToken, map[string]any{"body": "Isi bab kedua suntingan."})
	if res.status != 200 {
		t.Fatalf("edit chapter: %d %s", res.status, res.raw)
	}
	assertUpdatedBumped(t, slug, "edit chapter", true)

	// Publish menaikkan; publish ulang idempoten tidak.
	sentinelUpdatedAt(t, slug)
	if res := do(t, "POST", "/api/v1/akspen-novels/"+slug+"/publish",
		authorToken, nil); res.status != 200 {
		t.Fatalf("publish: %d %s", res.status, res.raw)
	}
	assertUpdatedBumped(t, slug, "publish novel", true)
	sentinelUpdatedAt(t, slug)
	if res := do(t, "POST", "/api/v1/akspen-novels/"+slug+"/publish",
		authorToken, nil); res.status != 200 {
		t.Fatalf("republish: %d %s", res.status, res.raw)
	}
	assertUpdatedBumped(t, slug, "idempotent republish", false)

	// Unpublish/publish per bab dan per novel menaikkan.
	sentinelUpdatedAt(t, slug)
	do(t, "POST", "/api/v1/akspen-novels/"+slug+"/chapters/2/unpublish",
		authorToken, nil)
	assertUpdatedBumped(t, slug, "unpublish chapter", true)
	sentinelUpdatedAt(t, slug)
	do(t, "POST", "/api/v1/akspen-novels/"+slug+"/chapters/2/publish",
		authorToken, nil)
	assertUpdatedBumped(t, slug, "publish chapter", true)
	sentinelUpdatedAt(t, slug)
	do(t, "POST", "/api/v1/akspen-novels/"+slug+"/unpublish", authorToken, nil)
	assertUpdatedBumped(t, slug, "unpublish novel", true)
	sentinelUpdatedAt(t, slug)
	do(t, "POST", "/api/v1/akspen-novels/"+slug+"/publish", authorToken, nil)
	assertUpdatedBumped(t, slug, "publish novel again", true)

	// Bab dihapus menaikkan; novel tetap terbit selama masih ada
	// bab terbaca lain.
	sentinelUpdatedAt(t, slug)
	if res := do(t, "DELETE", "/api/v1/author/novels/"+slug+"/chapters/2",
		authorToken, nil); res.status != 204 {
		t.Fatalf("delete chapter: %d %s", res.status, res.raw)
	}
	assertUpdatedBumped(t, slug, "delete chapter", true)
	if res := do(t, "GET", "/api/v1/akspen-novels/"+slug,
		readerToken, nil); res.status != 200 {
		t.Fatalf("detail after delete ch2: %d %s", res.status, res.raw)
	}

	// Mengosongkan bab terbit terakhir ikut meng-unpublish novel:
	// tidak ada detail published tanpa bab terbaca.
	res = do(t, "PATCH", "/api/v1/author/novels/"+slug+"/chapters/1",
		authorToken, map[string]any{"body": ""})
	if res.status != 200 {
		t.Fatalf("empty chapter: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/akspen-novels/"+slug,
		readerToken, nil); res.status != 404 {
		t.Fatalf("detail after emptying last chapter: %d %s",
			res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/akspen-novels/mine", authorToken, nil)
	if !strings.Contains(res.raw, slug) ||
		!strings.Contains(res.raw, `"publication_status":"unpublished"`) {
		t.Fatalf("mine after auto-unpublish: %d %s", res.status, res.raw)
	}
	// Isi lagi + publish ulang memulihkan.
	do(t, "PATCH", "/api/v1/author/novels/"+slug+"/chapters/1",
		authorToken, map[string]any{"body": "Isi bab pertama kembali."})
	if res := do(t, "POST", "/api/v1/akspen-novels/"+slug+"/publish",
		authorToken, nil); res.status != 200 {
		t.Fatalf("publish restored: %d %s", res.status, res.raw)
	}
	do(t, "POST", "/api/v1/akspen-novels/"+slug+"/bookmark", readerToken, nil)
	do(t, "POST", "/api/v1/akspen-novels/"+slug+"/like", readerToken, nil)

	// Hapus karya: bukan pemilik (termasuk staff) 403, pemilik 200.
	for name, token := range map[string]string{
		"reader": readerToken, "staff": staffToken,
	} {
		res := do(t, "DELETE", "/api/v1/author/novels/"+slug, token, nil)
		if res.status != 403 || !strings.Contains(res.raw, `"forbidden"`) {
			t.Fatalf("delete by %s: %d %s, want 403 forbidden",
				name, res.status, res.raw)
		}
	}
	if res := do(t, "DELETE", "/api/v1/author/novels/tidak-ada-"+slug,
		authorToken, nil); res.status != 404 {
		t.Fatalf("delete missing: %d %s, want 404", res.status, res.raw)
	}
	res = do(t, "DELETE", "/api/v1/author/novels/"+slug, authorToken, nil)
	if res.status != 200 || !strings.Contains(res.raw, `"deleted":true`) ||
		!strings.Contains(res.raw, `"already_deleted":false`) {
		t.Fatalf("delete own: %d %s", res.status, res.raw)
	}

	// Karya terbit yang dihapus hilang dari semua permukaan.
	res = do(t, "GET", fmt.Sprintf("/api/v1/akspen-novels?q=%d", nano), "", nil)
	if res.status != 200 || strings.Contains(res.raw, slug) {
		t.Fatalf("catalog after delete: %d %s", res.status, res.raw)
	}
	for name, token := range map[string]string{
		"guest": "", "reader": readerToken, "author": authorToken,
	} {
		if res := do(t, "GET", "/api/v1/akspen-novels/"+slug, token, nil); res.status != 404 {
			t.Fatalf("detail after delete (%s): %d %s", name, res.status, res.raw)
		}
	}
	if res := do(t, "GET", "/api/v1/akspen-novels/"+slug+"/chapters/1",
		readerToken, nil); res.status != 404 {
		t.Fatalf("read after delete: %d %s", res.status, res.raw)
	}
	for _, path := range []string{
		"/api/v1/akspen-novels/mine",
		"/api/v1/author/novels",
	} {
		res := do(t, "GET", path, authorToken, nil)
		if res.status != 200 || strings.Contains(res.raw, slug) {
			t.Fatalf("%s after delete: %d %s", path, res.status, res.raw)
		}
	}
	res = do(t, "GET", "/api/v1/akspen-novels/bookmarks", readerToken, nil)
	if strings.Contains(res.raw, slug) {
		t.Fatalf("bookmarks after delete: %s", res.raw)
	}
	authorID, _ := author["id"].(string)
	res = do(t, "GET", "/api/v1/akspen-novels/authors/"+authorID, "", nil)
	if strings.Contains(res.raw, slug) {
		t.Fatalf("author profile after delete: %s", res.raw)
	}
	// Jalur Studio/mutasi karya terhapus tertutup 404.
	if res := do(t, "POST", "/api/v1/akspen-novels/"+slug+"/publish",
		authorToken, nil); res.status != 404 {
		t.Fatalf("publish after delete: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters",
		authorToken, map[string]any{"number": 9, "title": "X", "body": "Y"}); res.status != 404 {
		t.Fatalf("create chapter after delete: %d %s", res.status, res.raw)
	}
	if res := do(t, "PATCH", "/api/v1/author/novels/"+slug,
		authorToken, map[string]any{"synopsis": "Baru."}); res.status != 404 {
		t.Fatalf("patch after delete: %d %s", res.status, res.raw)
	}
	if res := do(t, "PATCH", "/api/v1/author/novels/"+slug+"/chapters/1",
		authorToken, map[string]any{"body": "Baru."}); res.status != 404 {
		t.Fatalf("edit chapter after delete: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/author/novels/"+slug+"/chapters",
		authorToken, nil); res.status != 404 {
		t.Fatalf("chapter list after delete: %d %s", res.status, res.raw)
	}

	// Idempoten untuk pemilik; slug tidak dibebaskan; audit ada.
	res = do(t, "DELETE", "/api/v1/author/novels/"+slug, authorToken, nil)
	if res.status != 200 || !strings.Contains(res.raw, `"already_deleted":true`) {
		t.Fatalf("delete again: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/author/novels", authorToken, map[string]any{
		"title": title, "slug": slug, "genre": "fantasy",
		"language": "id", "synopsis": "Slug sama.",
	})
	if res.status != 409 || !strings.Contains(res.raw, "slug_taken") {
		t.Fatalf("reuse slug: %d %s, want 409 slug_taken", res.status, res.raw)
	}
	var deleted, unpublished bool
	var auditRows int64
	if err := testPool.QueryRow(context.Background(), `
		SELECT n.deleted_at IS NOT NULL,
		       COALESCE(p.status, '') = 'unpublished',
		       (SELECT COUNT(*) FROM admin_audit_log a
		         WHERE a.action = 'author_novel.delete'
		           AND a.target_id = n.id::text
		           AND a.details->>'slug' = n.slug)
		  FROM novels n
		  LEFT JOIN akspen_novel_publications p ON p.novel_id = n.id
		 WHERE n.slug = $1`, slug).Scan(&deleted, &unpublished, &auditRows); err != nil {
		t.Fatalf("db state after delete: %v", err)
	}
	if !deleted || !unpublished || auditRows != 1 {
		t.Fatalf("db after delete: deleted=%v unpublished=%v audit=%d, "+
			"want true/true/1", deleted, unpublished, auditRows)
	}
}
