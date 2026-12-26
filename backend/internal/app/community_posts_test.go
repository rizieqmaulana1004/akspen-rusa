package app_test

// Komunitas/postingan (000067): buat postingan teks/gambar/lampiran
// novel, feed publik + filter profil, adult gate lampiran 18+,
// like toggle, komentar, hapus pemilik vs orang lain, lapor ->
// admin resolve hide, anti-spam dupe/burst/cap, staff ditolak
// posting, image_url luar ditolak. Shares the app_test schema, so
// searches use unique tokens and count assertions are relative.

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"strings"
	"testing"
	"time"
)

func cpTok() string {
	return fmt.Sprintf("%d", time.Now().UnixNano()%1000000000)
}

func cpPosts(t *testing.T, res response) []map[string]any {
	t.Helper()
	if res.status != 200 {
		t.Fatalf("feed: %d %s", res.status, res.raw)
	}
	raw, ok := res.body["posts"].([]any)
	if !ok {
		t.Fatalf("posts field: %s", res.raw)
	}
	out := make([]map[string]any, 0, len(raw))
	for _, item := range raw {
		out = append(out, item.(map[string]any))
	}
	return out
}

func cpFind(posts []map[string]any, id string) map[string]any {
	for _, p := range posts {
		if p["id"] == id {
			return p
		}
	}
	return nil
}

func cpCreate(t *testing.T, token string, payload map[string]any) map[string]any {
	t.Helper()
	res := do(t, "POST", "/api/v1/posts", token, payload)
	if res.status != http.StatusCreated {
		t.Fatalf("create post: %d %s", res.status, res.raw)
	}
	post, _ := res.body["post"].(map[string]any)
	if post == nil || post["id"] == "" {
		t.Fatalf("create post shape: %s", res.raw)
	}
	return post
}

func cpUploadImage(t *testing.T, token string) response {
	t.Helper()
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	part, err := mw.CreateFormFile("image", "foto.png")
	if err != nil {
		t.Fatalf("form file: %v", err)
	}
	if _, err := part.Write(tinyPNG); err != nil {
		t.Fatalf("write part: %v", err)
	}
	if err := mw.Close(); err != nil {
		t.Fatalf("close multipart: %v", err)
	}
	req, err := http.NewRequest("POST",
		testServer.URL+"/api/v1/posts/image", &buf)
	if err != nil {
		t.Fatalf("request: %v", err)
	}
	req.Header.Set("Content-Type", mw.FormDataContentType())
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("upload post image: %v", err)
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	out := response{status: res.StatusCode, raw: string(raw), headers: res.Header}
	_ = json.Unmarshal(raw, &out.body)
	return out
}

func cpNotifications(t *testing.T, token, kind, postID string) bool {
	t.Helper()
	res := do(t, "GET", "/api/v1/me/notifications?limit=100", token, nil)
	if res.status != 200 {
		t.Fatalf("notifications: %d %s", res.status, res.raw)
	}
	raw, _ := res.body["notifications"].([]any)
	for _, item := range raw {
		n, _ := item.(map[string]any)
		if n["kind"] == kind &&
			n["href"] == "/komunitas?post="+postID {
			return true
		}
	}
	return false
}

func TestCommunityPostFlow(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	tok := cpTok()
	authorToken, _, author := register(t, "author", "id")
	authorID, _ := author["id"].(string)
	readerToken, _, reader := register(t, "reader", "id")
	readerID, _ := reader["id"].(string)
	otherToken, _, _ := register(t, "reader", "id")

	slug := makeNovel(t, authorToken, []int{5}, []bool{false})
	if res := do(t, "PATCH", "/api/v1/author/novels/"+slug, authorToken,
		map[string]any{"is_public": true}); res.status != 200 {
		t.Fatalf("toggle public: %d %s", res.status, res.raw)
	}

	// Postingan teks + lampiran novel.
	bodyTok := "rekomendasi" + tok
	post := cpCreate(t, authorToken, map[string]any{
		"body": "Wajib baca " + bodyTok, "novel_slug": slug,
	})
	postID, _ := post["id"].(string)
	novel, _ := post["novel"].(map[string]any)
	if novel == nil || novel["slug"] != slug || novel["genre"] != "fantasy" ||
		novel["author_name"] == "" || novel["title"] == "" {
		t.Fatalf("post novel attachment: %s", fmt.Sprint(post))
	}
	authorRef, _ := post["author"].(map[string]any)
	if authorRef["id"] != authorID ||
		authorRef["classification"] != "creator" ||
		post["mine"] != true || post["liked_by_me"] != false ||
		post["like_count"] != float64(0) || post["status"] != "open" {
		t.Fatalf("post shape: %v", post)
	}

	// Upload gambar lalu postingan gambar saja (body kosong).
	up := cpUploadImage(t, readerToken)
	imageURL, _ := up.body["image_url"].(string)
	if up.status != http.StatusCreated ||
		!strings.HasPrefix(imageURL, "/uploads/posts/") {
		t.Fatalf("upload image: %d %s", up.status, up.raw)
	}
	served, err := http.Get(testServer.URL + imageURL)
	if err != nil || served.StatusCode != 200 {
		t.Fatalf("serve post image: %v %v", served, err)
	}
	_ = served.Body.Close()
	imgPost := cpCreate(t, readerToken, map[string]any{
		"body": "", "image_url": imageURL,
	})
	imgPostID, _ := imgPost["id"].(string)
	if imgPost["image_url"] != imageURL || imgPost["novel"] != nil {
		t.Fatalf("image post shape: %v", imgPost)
	}

	// Validasi: URL luar, nama karangan, kosong total, kepanjangan,
	// novel tidak ada / tidak publik.
	for label, payload := range map[string]map[string]any{
		"external image": {"body": "x", "image_url": "https://evil.example/a.jpg"},
		"invented image": {"body": "x", "image_url": "/uploads/posts/" +
			strings.Repeat("a", 32) + ".jpg"},
		"cover path":    {"body": "x", "image_url": "/uploads/covers/" + strings.Repeat("a", 32) + ".jpg"},
		"empty":         {"body": "   "},
		"too long":      {"body": strings.Repeat("a", 2001)},
		"unknown novel": {"body": "x", "novel_slug": "tidak-ada-" + tok},
	} {
		res := do(t, "POST", "/api/v1/posts", readerToken, payload)
		want := 400
		if label == "unknown novel" {
			want = 404
		}
		if res.status != want {
			t.Fatalf("%s: %d %s, want %d", label, res.status, res.raw, want)
		}
	}
	privateSlug := "privat-" + tok
	if res := do(t, "POST", "/api/v1/author/novels", authorToken,
		map[string]any{
			"title": "Privat " + tok, "slug": privateSlug,
			"genre": "fantasy", "language": "id", "synopsis": "x",
		}); res.status != http.StatusCreated {
		t.Fatalf("create private novel: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/posts", readerToken,
		map[string]any{"body": "lampiran privat", "novel_slug": privateSlug}); res.status != 404 {
		t.Fatalf("attach private novel: %d %s, want 404", res.status, res.raw)
	}

	// Feed publik: tamu baca, cari q, filter profil penulis.
	guest := cpPosts(t, do(t, "GET", "/api/v1/posts?q="+bodyTok, "", nil))
	if cpFind(guest, postID) == nil {
		t.Fatalf("guest feed missing post: %v", guest)
	}
	if got := cpFind(guest, postID); got["mine"] != false ||
		got["liked_by_me"] != false {
		t.Fatalf("guest post flags: %v", got)
	}
	byAuthor := cpPosts(t, do(t, "GET",
		"/api/v1/posts?author_id="+authorID, "", nil))
	if cpFind(byAuthor, postID) == nil || cpFind(byAuthor, imgPostID) != nil {
		t.Fatalf("author filter: %v", byAuthor)
	}
	byReader := cpPosts(t, do(t, "GET",
		"/api/v1/posts?author_id="+readerID, readerToken, nil))
	if cpFind(byReader, imgPostID) == nil {
		t.Fatalf("reader profile posts: %v", byReader)
	}
	if res := do(t, "GET", "/api/v1/posts/"+postID, "", nil); res.status != 200 {
		t.Fatalf("guest detail: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET",
		"/api/v1/posts/00000000-0000-4000-8000-000000000099", "", nil); res.status != 404 {
		t.Fatalf("unknown detail: %d, want 404", res.status)
	}

	// Like toggle + notifikasi penulis.
	for _, want := range []struct {
		liked bool
		count float64
	}{{true, 1}, {false, 0}, {true, 1}} {
		res := do(t, "POST", "/api/v1/posts/"+postID+"/like", readerToken, nil)
		if res.status != 200 || res.body["liked"] != want.liked ||
			res.body["like_count"] != want.count {
			t.Fatalf("like toggle: %d %s", res.status, res.raw)
		}
	}
	feedReader := cpPosts(t, do(t, "GET", "/api/v1/posts?q="+bodyTok, readerToken, nil))
	if got := cpFind(feedReader, postID); got["liked_by_me"] != true ||
		got["like_count"] != float64(1) {
		t.Fatalf("liked_by_me in feed: %v", got)
	}
	if !cpNotifications(t, authorToken, "post_like", postID) {
		t.Fatalf("author missing post_like notification")
	}

	// Komentar: buat, daftar tamu, hapus oleh orang lain ditolak,
	// pemilik postingan boleh menghapus komentar di postingannya.
	cRes := do(t, "POST", "/api/v1/posts/"+postID+"/comments", readerToken,
		map[string]any{"body": "Setuju, bagus banget " + tok})
	comment, _ := cRes.body["comment"].(map[string]any)
	commentID, _ := comment["id"].(string)
	if cRes.status != http.StatusCreated || commentID == "" ||
		comment["mine"] != true {
		t.Fatalf("create comment: %d %s", cRes.status, cRes.raw)
	}
	list := do(t, "GET", "/api/v1/posts/"+postID+"/comments", "", nil)
	if list.status != 200 || list.body["total"] != float64(1) {
		t.Fatalf("guest comments: %d %s", list.status, list.raw)
	}
	if !cpNotifications(t, authorToken, "post_comment", postID) {
		t.Fatalf("author missing post_comment notification")
	}
	if res := do(t, "DELETE",
		"/api/v1/posts/"+postID+"/comments/"+commentID, otherToken, nil); res.status != 403 {
		t.Fatalf("stranger delete comment: %d, want 403", res.status)
	}
	if res := do(t, "DELETE",
		"/api/v1/posts/"+postID+"/comments/"+commentID, authorToken, nil); res.status != 200 {
		t.Fatalf("post owner delete comment: %d %s", res.status, res.raw)
	}
	list = do(t, "GET", "/api/v1/posts/"+postID+"/comments", "", nil)
	if list.body["total"] != float64(0) {
		t.Fatalf("comments after delete: %s", list.raw)
	}
	if res := do(t, "POST", "/api/v1/posts/"+postID+"/comments", readerToken,
		map[string]any{"body": strings.Repeat("a", 1001)}); res.status != 400 {
		t.Fatalf("comment too long: %d, want 400", res.status)
	}

	// Hapus postingan: orang lain 403, pemilik 200 lalu hilang.
	if res := do(t, "DELETE", "/api/v1/posts/"+imgPostID, otherToken, nil); res.status != 403 {
		t.Fatalf("stranger delete post: %d, want 403", res.status)
	}
	if res := do(t, "DELETE", "/api/v1/posts/"+imgPostID, readerToken, nil); res.status != 200 {
		t.Fatalf("owner delete post: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/posts/"+imgPostID, readerToken, nil); res.status != 404 {
		t.Fatalf("deleted detail: %d, want 404", res.status)
	}

	// Staff ikut seperti member: posting/like/komentar/lapor/
	// feed/upload semua terbuka.
	staffToken, _ := makeStaff(t, "admin")
	staffPost := do(t, "POST", "/api/v1/posts", staffToken,
		map[string]any{"body": "halo dari staff " + tok})
	if staffPost.status != 201 {
		t.Fatalf("staff post: %d %s, want 201", staffPost.status, staffPost.raw)
	}
	staffPostID, _ := staffPost.body["post"].(map[string]any)["id"].(string)
	if res := do(t, "POST", "/api/v1/posts/"+postID+"/like", staffToken, nil); res.status != 200 {
		t.Fatalf("staff like: %d %s, want 200", res.status, res.raw)
	}
	staffComment := do(t, "POST", "/api/v1/posts/"+postID+"/comments",
		staffToken, map[string]any{"body": "komentar staff " + tok})
	if staffComment.status != 201 {
		t.Fatalf("staff comment: %d %s, want 201", staffComment.status, staffComment.raw)
	}
	staffCommentID, _ := staffComment.body["comment"].(map[string]any)["id"].(string)
	if res := do(t, "POST", "/api/v1/posts/"+postID+"/report", staffToken,
		map[string]any{"reason": "spam parah"}); res.status != 201 {
		t.Fatalf("staff report: %d %s, want 201", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/posts", staffToken, nil); res.status != 200 {
		t.Fatalf("staff feed: %d %s, want 200", res.status, res.raw)
	}
	if res := cpUploadImage(t, staffToken); res.status != 201 {
		t.Fatalf("staff upload: %d %s, want 201", res.status, res.raw)
	}
	// Bersihkan jejak staff supaya assertion berikutnya utuh.
	if res := do(t, "DELETE",
		"/api/v1/posts/"+postID+"/comments/"+staffCommentID,
		staffToken, nil); res.status != 200 {
		t.Fatalf("staff delete own comment: %d %s", res.status, res.raw)
	}
	if res := do(t, "DELETE", "/api/v1/posts/"+staffPostID,
		staffToken, nil); res.status != 200 {
		t.Fatalf("staff delete own post: %d %s", res.status, res.raw)
	}
	// Staff juga tetap bisa inspeksi detail untuk moderasi.
	if res := do(t, "GET", "/api/v1/posts/"+postID, staffToken, nil); res.status != 200 {
		t.Fatalf("staff detail inspect: %d %s", res.status, res.raw)
	}

	// Lapor -> antrean admin -> resolve hide_post.
	if res := do(t, "POST", "/api/v1/posts/"+postID+"/report", authorToken,
		map[string]any{"reason": "lapor punya sendiri"}); res.status != 400 {
		t.Fatalf("report own post: %d %s, want 400", res.status, res.raw)
	}
	repRes := do(t, "POST", "/api/v1/posts/"+postID+"/report", readerToken,
		map[string]any{"reason": "spam promosi " + tok})
	reportID, _ := repRes.body["report_id"].(string)
	if repRes.status != http.StatusCreated || reportID == "" {
		t.Fatalf("report post: %d %s", repRes.status, repRes.raw)
	}
	if res := do(t, "POST", "/api/v1/posts/"+postID+"/report", readerToken,
		map[string]any{"reason": "spam lagi ya"}); res.status != 409 {
		t.Fatalf("duplicate report: %d, want 409", res.status)
	}
	queue := do(t, "GET", "/api/v1/admin/posts/reports?status=open&limit=200",
		staffToken, nil)
	reports, _ := queue.body["reports"].([]any)
	found := false
	for _, item := range reports {
		rep, _ := item.(map[string]any)
		if rep["id"] == reportID && rep["post_id"] == postID {
			found = true
		}
	}
	if queue.status != 200 || !found {
		t.Fatalf("admin report queue: %d %s", queue.status, queue.raw)
	}
	if res := do(t, "GET", "/api/v1/admin/posts/reports", readerToken, nil); res.status != 403 {
		t.Fatalf("reader admin queue: %d, want 403", res.status)
	}
	resolve := do(t, "POST",
		"/api/v1/admin/posts/reports/"+reportID+"/resolve", staffToken,
		map[string]any{"status": "actioned", "action": "hide_post"})
	if resolve.status != 200 {
		t.Fatalf("resolve hide: %d %s", resolve.status, resolve.raw)
	}
	if res := do(t, "GET", "/api/v1/posts/"+postID, "", nil); res.status != 404 {
		t.Fatalf("hidden detail guest: %d, want 404", res.status)
	}
	if feed := cpPosts(t, do(t, "GET", "/api/v1/posts?q="+bodyTok, "", nil)); cpFind(feed, postID) != nil {
		t.Fatalf("hidden post still in feed")
	}
	own := do(t, "GET", "/api/v1/posts/"+postID, authorToken, nil)
	ownPost, _ := own.body["post"].(map[string]any)
	if own.status != 200 || ownPost["status"] != "hidden" {
		t.Fatalf("author sees own hidden: %d %s", own.status, own.raw)
	}
	if res := do(t, "POST",
		"/api/v1/admin/posts/reports/"+reportID+"/resolve", staffToken,
		map[string]any{"status": "dismissed"}); res.status != 409 {
		t.Fatalf("resolve twice: %d, want 409", res.status)
	}
	var auditCount int
	if err := testPool.QueryRow(context.Background(), `
		SELECT COUNT(*) FROM admin_audit_log
		 WHERE action = 'post_report.resolve' AND target_id = $1`,
		reportID).Scan(&auditCount); err != nil || auditCount != 1 {
		t.Fatalf("audit row: count=%d err=%v", auditCount, err)
	}

	// Admin daftar + status: sembunyi wajib alasan, restore bebas.
	adminList := cpPosts(t, do(t, "GET",
		"/api/v1/admin/posts?q="+bodyTok+"&status=hidden", staffToken, nil))
	if cpFind(adminList, postID) == nil {
		t.Fatalf("admin hidden list: %v", adminList)
	}
	if res := do(t, "POST", "/api/v1/admin/posts/"+postID+"/status",
		staffToken, map[string]any{"status": "open"}); res.status != 200 {
		t.Fatalf("admin restore: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/admin/posts/"+postID+"/status",
		staffToken, map[string]any{"status": "hidden"}); res.status != 400 {
		t.Fatalf("hide without reason: %d, want 400", res.status)
	}
	if res := do(t, "POST", "/api/v1/admin/posts/"+postID+"/status",
		staffToken, map[string]any{
			"status": "hidden", "reason": "melanggar aturan komunitas",
		}); res.status != 200 {
		t.Fatalf("hide with reason: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/admin/posts/"+postID+"/status",
		staffToken, map[string]any{"status": "open"}); res.status != 200 {
		t.Fatalf("admin restore again: %d %s", res.status, res.raw)
	}

	// Laporan komentar -> resolve hide_comment.
	c2 := do(t, "POST", "/api/v1/posts/"+postID+"/comments", otherToken,
		map[string]any{"body": "komentar kasar " + tok})
	c2Comment, _ := c2.body["comment"].(map[string]any)
	c2ID, _ := c2Comment["id"].(string)
	rep2 := do(t, "POST", "/api/v1/posts/"+postID+"/report", readerToken,
		map[string]any{"reason": "komentar kasar", "comment_id": c2ID})
	rep2ID, _ := rep2.body["report_id"].(string)
	if rep2.status != http.StatusCreated || rep2ID == "" {
		t.Fatalf("report comment: %d %s", rep2.status, rep2.raw)
	}
	if res := do(t, "POST",
		"/api/v1/admin/posts/reports/"+rep2ID+"/resolve", staffToken,
		map[string]any{"status": "actioned", "action": "hide_comment"}); res.status != 200 {
		t.Fatalf("resolve hide_comment: %d %s", res.status, res.raw)
	}
	list = do(t, "GET", "/api/v1/posts/"+postID+"/comments", "", nil)
	if list.body["total"] != float64(0) {
		t.Fatalf("hidden comment still listed: %s", list.raw)
	}
}

func TestCommunityAdultGateAttachment(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	tok := cpTok()
	authorToken, _, _ := register(t, "author", "id")
	posterToken, _, _ := register(t, "reader", "id")
	readerToken, _, _ := register(t, "reader", "id")

	slug := "dewasa-post-" + tok
	res := do(t, "POST", "/api/v1/author/novels", authorToken, map[string]any{
		"title": "Dewasa " + tok, "slug": slug, "genre": "romance",
		"language": "id", "synopsis": "khusus dewasa",
		"tags": []string{"age-18"},
	})
	if res.status != http.StatusCreated {
		t.Fatalf("create adult novel: %d %s", res.status, res.raw)
	}
	if res := do(t, "PATCH", "/api/v1/author/novels/"+slug, authorToken,
		map[string]any{"is_public": true}); res.status != 200 {
		t.Fatalf("toggle public: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters",
		authorToken, map[string]any{
			"number": 1, "title": "Bab Satu", "body": "isi dewasa",
			"is_locked": false, "is_published": true,
		}); res.status != http.StatusCreated {
		t.Fatalf("create chapter: %d %s", res.status, res.raw)
	}

	bodyTok := "lampiran18" + tok
	post := cpCreate(t, posterToken, map[string]any{
		"body": "bahas " + bodyTok, "novel_slug": slug,
	})
	postID, _ := post["id"].(string)

	// Tamu + pembaca belum opt-in: postingan tidak terlihat sama
	// sekali (feed, detail, like).
	if feed := cpPosts(t, do(t, "GET", "/api/v1/posts?q="+bodyTok, "", nil)); cpFind(feed, postID) != nil {
		t.Fatalf("guest sees 18+ attachment post")
	}
	if feed := cpPosts(t, do(t, "GET", "/api/v1/posts?q="+bodyTok, readerToken, nil)); cpFind(feed, postID) != nil {
		t.Fatalf("opted-out reader sees 18+ attachment post")
	}
	if res := do(t, "GET", "/api/v1/posts/"+postID, readerToken, nil); res.status != 404 {
		t.Fatalf("opted-out detail: %d, want 404", res.status)
	}
	if res := do(t, "POST", "/api/v1/posts/"+postID+"/like", readerToken, nil); res.status != 404 {
		t.Fatalf("opted-out like: %d, want 404", res.status)
	}
	// Penulis postingan sendiri tetap melihat postingannya.
	if feed := cpPosts(t, do(t, "GET", "/api/v1/posts?q="+bodyTok, posterToken, nil)); cpFind(feed, postID) == nil {
		t.Fatalf("poster cannot see own 18+ attachment post")
	}
	// Staff inspeksi detail.
	staffToken, _ := makeStaff(t, "admin")
	if res := do(t, "GET", "/api/v1/posts/"+postID, staffToken, nil); res.status != 200 {
		t.Fatalf("staff detail 18+ post: %d %s", res.status, res.raw)
	}
	// Opt-in membuka gate.
	if res := do(t, "PATCH", "/api/v1/me/profile", readerToken,
		map[string]any{"show_adult_content": true}); res.status != 200 {
		t.Fatalf("opt in: %d %s", res.status, res.raw)
	}
	if feed := cpPosts(t, do(t, "GET", "/api/v1/posts?q="+bodyTok, readerToken, nil)); cpFind(feed, postID) == nil {
		t.Fatalf("opted-in reader missing 18+ attachment post")
	}
}

func TestCommunityAntiSpam(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	tok := cpTok()

	age := func(user map[string]any) {
		id, _ := user["id"].(string)
		if _, err := testPool.Exec(context.Background(),
			`UPDATE users SET created_at = now() - interval '48 hours'
			  WHERE id = $1`, id); err != nil {
			t.Fatalf("age account: %v", err)
		}
	}
	// Burst akun lama: 3/menit, yang ke-4 ditolak.
	burstToken, _, burstUser := register(t, "reader", "id")
	age(burstUser)
	for i := 0; i < 3; i++ {
		cpCreate(t, burstToken, map[string]any{
			"body": fmt.Sprintf("burst %s %d", tok, i),
		})
	}
	res := do(t, "POST", "/api/v1/posts", burstToken,
		map[string]any{"body": "burst " + tok + " 4"})
	if res.status != 429 || res.body["error"] != "post_rate_limited" {
		t.Fatalf("burst 4th: %d %s, want 429 post_rate_limited",
			res.status, res.raw)
	}

	// Dupe: body sama lebih dari 3x/jam ditolak (backdate 2 menit
	// per postingan supaya burst tidak ikut campur).
	dupeToken, _, dupeUser := register(t, "reader", "id")
	age(dupeUser)
	dupeBody := "dupe sama persis " + tok
	for i := 0; i < 3; i++ {
		post := cpCreate(t, dupeToken, map[string]any{"body": dupeBody})
		if _, err := testPool.Exec(context.Background(), `
			UPDATE posts SET created_at = created_at - interval '2 minutes'
			 WHERE id = $1`, post["id"]); err != nil {
			t.Fatalf("backdate dupe: %v", err)
		}
	}
	res = do(t, "POST", "/api/v1/posts", dupeToken,
		map[string]any{"body": dupeBody})
	if res.status != 429 || res.body["error"] != "post_rate_limited" {
		t.Fatalf("dupe 4th: %d %s, want 429 post_rate_limited",
			res.status, res.raw)
	}
	// Body berbeda tetap boleh.
	cpCreate(t, dupeToken, map[string]any{"body": "beda isi " + tok})

	// Cap harian: 10 postingan dalam 24 jam, berikutnya ditolak.
	capToken, _, capUser := register(t, "reader", "id")
	age(capUser)
	capID, _ := capUser["id"].(string)
	for i := 0; i < 10; i++ {
		if _, err := testPool.Exec(context.Background(), `
			INSERT INTO posts (author_id, body, created_at)
			VALUES ($1, $2, now() - interval '2 hours')`,
			capID, fmt.Sprintf("cap %s %d", tok, i)); err != nil {
			t.Fatalf("seed cap post: %v", err)
		}
	}
	res = do(t, "POST", "/api/v1/posts", capToken,
		map[string]any{"body": "cap " + tok + " 11"})
	if res.status != 429 || res.body["error"] != "post_rate_limited" {
		t.Fatalf("daily cap: %d %s, want 429 post_rate_limited",
			res.status, res.raw)
	}

	// Komentar dupe: body sama lebih dari 3x/5 menit ditolak.
	authorToken, _, _ := register(t, "author", "id")
	commenterToken, _, commenterUser := register(t, "reader", "id")
	age(commenterUser)
	post := cpCreate(t, authorToken, map[string]any{
		"body": "target komentar " + tok,
	})
	postID, _ := post["id"].(string)
	for i := 0; i < 3; i++ {
		if res := do(t, "POST", "/api/v1/posts/"+postID+"/comments",
			commenterToken, map[string]any{"body": "sama " + tok}); res.status != http.StatusCreated {
			t.Fatalf("comment dupe %d: %d %s", i, res.status, res.raw)
		}
	}
	res = do(t, "POST", "/api/v1/posts/"+postID+"/comments",
		commenterToken, map[string]any{"body": "sama " + tok})
	if res.status != 429 || res.body["error"] != "comment_rate_limited" {
		t.Fatalf("comment dupe 4th: %d %s, want 429 comment_rate_limited",
			res.status, res.raw)
	}

	// Akun baru (<24 jam): burst 1/menit.
	newToken, _, _ := register(t, "reader", "id")
	cpCreate(t, newToken, map[string]any{"body": "baru pertama " + tok})
	res = do(t, "POST", "/api/v1/posts", newToken,
		map[string]any{"body": "baru kedua " + tok})
	if res.status != 429 || res.body["error"] != "post_rate_limited" {
		t.Fatalf("new account burst: %d %s, want 429", res.status, res.raw)
	}

	// Link menyamar domain AKSPEN RUSA ditolak + sinyal anti-abuse.
	res = do(t, "POST", "/api/v1/posts", burstToken,
		map[string]any{"body": "hadiah gratis https://akspenrusa-login.com/otp"})
	if res.status != 400 || res.body["error"] != "suspicious_link" {
		t.Fatalf("phishing link: %d %s, want 400 suspicious_link",
			res.status, res.raw)
	}
	var flags int
	burstID, _ := burstUser["id"].(string)
	if err := testPool.QueryRow(context.Background(), `
		SELECT COUNT(*) FROM coin_abuse_flags
		 WHERE user_id = $1 AND reason = 'community_spam_signal'
		   AND status = 'open'`, burstID).Scan(&flags); err != nil || flags < 1 {
		t.Fatalf("spam signal flag: flags=%d err=%v", flags, err)
	}
}

func TestCommunitySuspendedAuthorHidden(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	tok := cpTok()
	authorToken, _, author := register(t, "reader", "id")
	authorID, _ := author["id"].(string)
	bodyTok := "suspendpost" + tok
	post := cpCreate(t, authorToken, map[string]any{"body": bodyTok})
	postID, _ := post["id"].(string)

	setSuspended(t, authorID, true)
	if feed := cpPosts(t, do(t, "GET", "/api/v1/posts?q="+bodyTok, "", nil)); cpFind(feed, postID) != nil {
		t.Fatalf("suspended author post in feed")
	}
	if res := do(t, "GET", "/api/v1/posts/"+postID, "", nil); res.status != 404 {
		t.Fatalf("suspended author detail: %d, want 404", res.status)
	}
	setSuspended(t, authorID, false)
	if feed := cpPosts(t, do(t, "GET", "/api/v1/posts?q="+bodyTok, "", nil)); cpFind(feed, postID) == nil {
		t.Fatalf("unsuspended author post missing from feed")
	}
}
