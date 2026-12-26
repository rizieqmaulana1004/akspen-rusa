package app_test

// Fansart/cosplay (000078): wajib gambar + novel asal, badge kind,
// blur 18+ (payload tanpa URL + serve ditolak untuk tamu/gate
// mati, terbuka gate menyala), gift split 50/20/30 idempotent,
// self-gift ditolak, report alasan dewasa tidak ditandai masuk
// antrean admin.

import (
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"
)

func TestFansartCosplayGiftAndAdultBlur(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	tok := cpTok()
	authorToken, _, _ := register(t, "author", "id")
	creatorToken, _, _ := register(t, "reader", "id")
	gifterToken, _, _ := register(t, "reader", "id")

	slug := makeNovel(t, authorToken, []int{5}, []bool{false})
	if res := do(t, "PATCH", "/api/v1/author/novels/"+slug, authorToken,
		map[string]any{"is_public": true}); res.status != 200 {
		t.Fatalf("toggle public: %d %s", res.status, res.raw)
	}

	// Fansart tanpa gambar / tanpa novel ditolak.
	for label, payload := range map[string]map[string]any{
		"no image": {"body": "fanart " + tok, "kind": "fansart",
			"novel_slug": slug},
		"no novel": {"body": "fanart " + tok, "kind": "cosplay",
			"image_url": "/uploads/posts/" + strings.Repeat("b", 32) + ".jpg"},
		"bad kind": {"body": "x " + tok, "kind": "meme"},
	} {
		res := do(t, "POST", "/api/v1/posts", creatorToken, payload)
		if res.status != 400 {
			t.Fatalf("%s: %d %s, want 400", label, res.status, res.raw)
		}
	}

	up := cpUploadImage(t, creatorToken)
	imageURL, _ := up.body["image_url"].(string)
	if up.status != http.StatusCreated || imageURL == "" {
		t.Fatalf("upload: %d %s", up.status, up.raw)
	}
	post := cpCreate(t, creatorToken, map[string]any{
		"body": "Fansart tokoh utama " + tok, "kind": "fansart",
		"image_url": imageURL, "novel_slug": slug, "is_adult": true,
	})
	postID, _ := post["id"].(string)
	if post["kind"] != "fansart" || post["is_adult"] != true ||
		post["image_url"] != imageURL || post["image_locked"] != false {
		t.Fatalf("fanwork shape (author sees own): %v", post)
	}

	// Tamu + gate mati: payload tanpa URL asli, terkunci.
	guest := cpFind(cpPosts(t, do(t, "GET",
		"/api/v1/posts?q="+tok, "", nil)), postID)
	if guest == nil || guest["image_url"] != nil ||
		guest["image_locked"] != true || guest["has_image"] != true ||
		guest["is_adult"] != true {
		t.Fatalf("guest adult payload must hide URL: %v", guest)
	}
	// Serve langsung URL asli ditolak untuk tamu.
	served, err := http.Get(testServer.URL + imageURL)
	if err != nil || served.StatusCode != http.StatusForbidden {
		t.Fatalf("guest serve adult image: %v %v, want 403", served, err)
	}
	_ = served.Body.Close()
	// Gate mati (login, belum opt-in) juga terkunci.
	locked := cpFind(cpPosts(t, do(t, "GET",
		"/api/v1/posts?q="+tok, gifterToken, nil)), postID)
	if locked == nil || locked["image_url"] != nil ||
		locked["image_locked"] != true {
		t.Fatalf("gate-off payload must hide URL: %v", locked)
	}
	// Nyalakan gate: URL tampil, serve terbuka.
	if res := do(t, "PATCH", "/api/v1/me/profile", gifterToken,
		map[string]any{"show_adult_content": true}); res.status != 200 {
		t.Fatalf("adult opt-in: %d %s", res.status, res.raw)
	}
	open := cpFind(cpPosts(t, do(t, "GET",
		"/api/v1/posts?q="+tok, gifterToken, nil)), postID)
	if open == nil || open["image_url"] != imageURL ||
		open["image_locked"] != false {
		t.Fatalf("gate-on payload: %v", open)
	}
	req, _ := http.NewRequest("GET", testServer.URL+imageURL, nil)
	req.Header.Set("Authorization", "Bearer "+gifterToken)
	served, err = http.DefaultClient.Do(req)
	if err != nil || served.StatusCode != 200 {
		t.Fatalf("gate-on serve: %v %v, want 200", served, err)
	}
	_ = served.Body.Close()

	// Section Fansart detail novel: filter novel_id + kind=fanwork.
	novelRes := do(t, "GET", "/api/v1/novels/"+slug, "", nil)
	novel, _ := novelRes.body["novel"].(map[string]any)
	novelID, _ := novel["id"].(string)
	if novelID == "" {
		t.Fatalf("novel id: %s", novelRes.raw)
	}
	section := cpPosts(t, do(t, "GET",
		"/api/v1/posts?novel_id="+novelID+"&kind=fanwork", "", nil))
	if cpFind(section, postID) == nil {
		t.Fatalf("fansart section missing post: %v", section)
	}

	// Gift: check-in koin gratis 10, gift 10 -> split 5/2/3,
	// replay idempotent, self-gift + saldo kurang ditolak.
	_ = do(t, "POST", "/api/v1/me/streak/check-in", gifterToken,
		map[string]any{})
	key := fmt.Sprintf("fanwork-%d", time.Now().UnixNano())
	res := do(t, "POST", "/api/v1/posts/"+postID+"/gift", gifterToken,
		map[string]any{"amount": 10, "message": "keren",
			"idempotency_key": key})
	if res.status != 200 || res.body["granted"] != true {
		t.Fatalf("fanwork gift: %d %s", res.status, res.raw)
	}
	shares, _ := res.body["shares"].([]any)
	gotShares := map[string]float64{}
	for _, raw := range shares {
		share, _ := raw.(map[string]any)
		gotShares[share["role"].(string)], _ = share["amount"].(float64)
	}
	if gotShares["creator"] != 5 || gotShares["novel_author"] != 2 ||
		gotShares["platform"] != 3 {
		t.Fatalf("split 50/20/30 of 10: %v (%s)", gotShares, res.raw)
	}
	res = do(t, "POST", "/api/v1/posts/"+postID+"/gift", gifterToken,
		map[string]any{"amount": 10, "idempotency_key": key})
	if res.status != 200 || res.body["granted"] != false {
		t.Fatalf("gift replay: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/posts/"+postID+"/gift", creatorToken,
		map[string]any{"amount": 1, "idempotency_key": key + "-self"})
	if res.status != 400 || !strings.Contains(res.raw, "self_gift") {
		t.Fatalf("self gift: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/posts/"+postID+"/gift", gifterToken,
		map[string]any{"amount": 9999, "idempotency_key": key + "-big"})
	if res.status != 409 {
		t.Fatalf("insufficient: %d %s, want 409", res.status, res.raw)
	}
	// Total gift tampil di post.
	after := cpFind(cpPosts(t, do(t, "GET",
		"/api/v1/posts?q="+tok, gifterToken, nil)), postID)
	if after == nil || after["gift_coins"] != float64(10) {
		t.Fatalf("gift_coins total: %v", after)
	}

	// Report dari menu titik tiga: alasan dewasa tidak ditandai,
	// masuk antrean admin dengan kind/is_adult.
	res = do(t, "POST", "/api/v1/posts/"+postID+"/report", authorToken,
		map[string]any{
			"reason": "Konten dewasa tidak ditandai 18+: uji " + tok,
		})
	if res.status != http.StatusCreated {
		t.Fatalf("report fanwork: %d %s", res.status, res.raw)
	}
	adminToken, _ := makeStaff(t, "admin")
	res = do(t, "GET", "/api/v1/admin/posts/reports?status=open",
		adminToken, nil)
	if res.status != 200 || !strings.Contains(res.raw, postID) ||
		!strings.Contains(res.raw, `"post_kind":"fansart"`) ||
		!strings.Contains(res.raw, "Konten dewasa tidak ditandai") {
		t.Fatalf("admin report queue: %d %s", res.status, res.raw)
	}
}
