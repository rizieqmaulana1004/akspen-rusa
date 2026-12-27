package app_test

// Integrasi publish novel gratis sesama member (000127): karya
// Studio diterbitkan penulis, katalog/detail tamu, baca bab wajib
// login, like/bookmark/rating/komentar, unpublish, takedown admin.

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"
)

func TestAkspenNovelPublishFlow(t *testing.T) {
	setup(t)
	authorToken, _, author := register(t, "author", "id")
	readerToken, _, _ := register(t, "reader", "id")
	slug := fmt.Sprintf("novel-member-%d", time.Now().UnixNano()%100000000)

	res := do(t, "POST", "/api/v1/author/novels", authorToken, map[string]any{
		"title": "Novel Member", "slug": slug, "genre": "fantasy",
		"language": "id", "synopsis": "Cerita gratis sesama member.",
	})
	if res.status != 201 {
		t.Fatalf("create novel: %d %s", res.status, res.raw)
	}
	for _, ch := range []map[string]any{
		{"number": 1, "title": "Awal", "body": "Isi bab pertama yang cukup."},
		{"number": 2, "title": "Lanjut", "body": "Isi bab kedua yang cukup."},
		{"number": 3, "title": "", "body": ""},
	} {
		res = do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters",
			authorToken, ch)
		if res.status != 201 {
			t.Fatalf("create chapter %v: %d %s", ch["number"], res.status, res.raw)
		}
	}

	// Belum diterbitkan: katalog/detail/baca untuk orang lain 404,
	// penulis melihatnya di /mine sebagai unpublished.
	if res := do(t, "GET", "/api/v1/akspen-novels/"+slug, readerToken, nil); res.status != 404 {
		t.Fatalf("unpublished detail for reader: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/akspen-novels/mine", authorToken, nil)
	if res.status != 200 || !strings.Contains(res.raw, slug) ||
		!strings.Contains(res.raw, `"publication_status":"unpublished"`) {
		t.Fatalf("mine: %d %s", res.status, res.raw)
	}
	// Orang lain tidak bisa menerbitkan karya penulis.
	if res := do(t, "POST", "/api/v1/akspen-novels/"+slug+"/publish",
		readerToken, nil); res.status != 403 {
		t.Fatalf("publish by non-owner: %d %s", res.status, res.raw)
	}
	// Bab kosong tidak bisa dipilih untuk diterbitkan.
	res = do(t, "POST", "/api/v1/akspen-novels/"+slug+"/publish",
		authorToken, map[string]any{"chapter_numbers": []int{1, 3}})
	if res.status != 400 || !strings.Contains(res.raw, "chapter_not_publishable") {
		t.Fatalf("publish empty chapter: %d %s", res.status, res.raw)
	}
	// Publish bab 1 saja dulu.
	res = do(t, "POST", "/api/v1/akspen-novels/"+slug+"/publish",
		authorToken, map[string]any{"chapter_numbers": []int{1}})
	if res.status != 200 ||
		!strings.Contains(res.raw, `"publication_status":"published"`) ||
		!strings.Contains(res.raw, `"published_chapter_numbers":[1]`) {
		t.Fatalf("publish: %d %s", res.status, res.raw)
	}

	// Katalog + detail tamu boleh; bab 2 (draf) tidak tampil.
	res = do(t, "GET", "/api/v1/akspen-novels?q=Novel+Member", "", nil)
	if res.status != 200 || !strings.Contains(res.raw, slug) {
		t.Fatalf("catalog guest: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/akspen-novels/"+slug, "", nil)
	if res.status != 200 || !strings.Contains(res.raw, `"number":1`) ||
		strings.Contains(res.raw, `"number":2`) {
		t.Fatalf("detail guest: %d %s", res.status, res.raw)
	}
	// Baca bab: tamu 401, member 200 gratis, bab draf 404.
	if res := do(t, "GET", "/api/v1/akspen-novels/"+slug+"/chapters/1",
		"", nil); res.status != 401 {
		t.Fatalf("read guest: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/akspen-novels/"+slug+"/chapters/1",
		readerToken, nil)
	if res.status != 200 || !strings.Contains(res.raw, "Isi bab pertama") {
		t.Fatalf("read member: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/akspen-novels/"+slug+"/chapters/2",
		readerToken, nil); res.status != 404 {
		t.Fatalf("read draft chapter: %d %s", res.status, res.raw)
	}
	// Terbitkan bab 2 per-bab; prev/next nyambung.
	res = do(t, "POST", "/api/v1/akspen-novels/"+slug+"/chapters/2/publish",
		authorToken, nil)
	if res.status != 200 ||
		!strings.Contains(res.raw, `"published_chapter_numbers":[1,2]`) {
		t.Fatalf("publish chapter 2: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/akspen-novels/"+slug+"/chapters/1",
		readerToken, nil)
	if !strings.Contains(res.raw, `"next_number":2`) {
		t.Fatalf("next_number: %s", res.raw)
	}

	// Like/bookmark/rating: penulis tidak bisa like/rating sendiri.
	if res := do(t, "POST", "/api/v1/akspen-novels/"+slug+"/like",
		authorToken, nil); res.status != 403 {
		t.Fatalf("like own: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/akspen-novels/"+slug+"/like", readerToken, nil)
	if res.status != 200 || !strings.Contains(res.raw, `"likes_count":1`) {
		t.Fatalf("like: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/akspen-novels/"+slug+"/bookmark", readerToken, nil)
	if res.status != 200 || !strings.Contains(res.raw, `"bookmarked":true`) {
		t.Fatalf("bookmark: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/akspen-novels/bookmarks", readerToken, nil)
	if res.status != 200 || !strings.Contains(res.raw, slug) {
		t.Fatalf("bookmarks list: %d %s", res.status, res.raw)
	}
	if res := do(t, "PUT", "/api/v1/akspen-novels/"+slug+"/rating",
		readerToken, map[string]any{"rating": 6}); res.status != 400 {
		t.Fatalf("rating 6: %d %s", res.status, res.raw)
	}
	res = do(t, "PUT", "/api/v1/akspen-novels/"+slug+"/rating",
		readerToken, map[string]any{"rating": 5})
	if res.status != 200 || !strings.Contains(res.raw, `"rating_avg":5`) ||
		!strings.Contains(res.raw, `"my_rating":5`) {
		t.Fatalf("rating: %d %s", res.status, res.raw)
	}

	// Komentar per bab + balasan + hapus milik sendiri.
	res = do(t, "POST", "/api/v1/akspen-novels/"+slug+"/chapters/1/comments",
		readerToken, map[string]any{"body": "Bab awalnya seru!"})
	if res.status != 201 {
		t.Fatalf("comment: %d %s", res.status, res.raw)
	}
	comment, _ := res.body["comment"].(map[string]any)
	commentID, _ := comment["id"].(string)
	res = do(t, "POST", "/api/v1/akspen-novels/"+slug+"/chapters/1/comments",
		authorToken, map[string]any{
			"body": "Makasih sudah baca!", "parent_id": commentID})
	if res.status != 201 {
		t.Fatalf("reply: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/akspen-novels/"+slug+"/chapters/1/comments",
		readerToken, nil)
	if res.status != 200 || !strings.Contains(res.raw, `"total":2`) ||
		!strings.Contains(res.raw, "Makasih sudah baca!") {
		t.Fatalf("comments list: %d %s", res.status, res.raw)
	}

	// Profil penulis: novel terbit + statistik, tanpa email.
	authorID, _ := author["id"].(string)
	res = do(t, "GET", "/api/v1/akspen-novels/authors/"+authorID, "", nil)
	if res.status != 200 || !strings.Contains(res.raw, slug) ||
		strings.Contains(res.raw, "@test.novelovia.dev") {
		t.Fatalf("author profile: %d %s", res.status, res.raw)
	}

	// Unpublish: hilang dari katalog/detail/baca orang lain,
	// publish ulang memulihkan pilihan bab.
	res = do(t, "POST", "/api/v1/akspen-novels/"+slug+"/unpublish",
		authorToken, nil)
	if res.status != 200 ||
		!strings.Contains(res.raw, `"publication_status":"unpublished"`) {
		t.Fatalf("unpublish: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/akspen-novels/"+slug,
		readerToken, nil); res.status != 404 {
		t.Fatalf("detail after unpublish: %d", res.status)
	}
	res = do(t, "POST", "/api/v1/akspen-novels/"+slug+"/publish",
		authorToken, nil)
	if res.status != 200 ||
		!strings.Contains(res.raw, `"published_chapter_numbers":[1,2]`) {
		t.Fatalf("republish restores chapters: %d %s", res.status, res.raw)
	}

	// Moderasi admin: takedown lengket, penulis tidak bisa
	// publish ulang, restore ke unpublished.
	adminToken, _, admin := register(t, "reader", "id")
	if _, err := testPool.Exec(context.Background(),
		`UPDATE users SET role = 'admin' WHERE id = $1`, admin["id"]); err != nil {
		t.Fatalf("promote admin: %v", err)
	}
	res = do(t, "GET", "/api/v1/admin/akspen-novels?status=published",
		adminToken, nil)
	if res.status != 200 || !strings.Contains(res.raw, slug) {
		t.Fatalf("admin list: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/admin/akspen-novels/"+slug+"/takedown",
		adminToken, map[string]any{"reason": "Perlu ditinjau."})
	if res.status != 200 ||
		!strings.Contains(res.raw, `"publication_status":"taken_down"`) {
		t.Fatalf("takedown: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/akspen-novels/"+slug,
		readerToken, nil); res.status != 404 {
		t.Fatalf("detail after takedown: %d", res.status)
	}
	if res := do(t, "POST", "/api/v1/akspen-novels/"+slug+"/publish",
		authorToken, nil); res.status != 403 ||
		!strings.Contains(res.raw, "novel_taken_down") {
		t.Fatalf("publish while taken down: %d %s", res.status, res.raw)
	}
	// Member biasa tidak bisa takedown.
	if res := do(t, "POST", "/api/v1/admin/akspen-novels/"+slug+"/restore",
		readerToken, nil); res.status != 403 {
		t.Fatalf("restore by member: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/admin/akspen-novels/"+slug+"/restore",
		adminToken, nil)
	if res.status != 200 ||
		!strings.Contains(res.raw, `"publication_status":"unpublished"`) {
		t.Fatalf("restore: %d %s", res.status, res.raw)
	}
	// Setelah restore penulis bisa menerbitkan lagi.
	res = do(t, "POST", "/api/v1/akspen-novels/"+slug+"/publish",
		authorToken, nil)
	if res.status != 200 ||
		!strings.Contains(res.raw, `"publication_status":"published"`) {
		t.Fatalf("publish after restore: %d %s", res.status, res.raw)
	}
}
