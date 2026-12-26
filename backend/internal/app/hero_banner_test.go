package app_test

// Hero banner/novel slides (Maulana, 2026-12-16): admin uploads a
// banner image, recommends a novel (cover+title joined), slide kinds
// acara/novel/banner render on the homepage carousel.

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

func uploadBanner(t *testing.T, token string, data []byte) response {
	t.Helper()
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	part, err := mw.CreateFormFile("banner", "banner.png")
	if err != nil {
		t.Fatalf("form file: %v", err)
	}
	if _, err := part.Write(data); err != nil {
		t.Fatalf("write part: %v", err)
	}
	if err := mw.Close(); err != nil {
		t.Fatalf("close multipart: %v", err)
	}
	req, err := http.NewRequest("POST",
		testServer.URL+"/api/v1/admin/hero-slides/banner-upload", &buf)
	if err != nil {
		t.Fatalf("request: %v", err)
	}
	req.Header.Set("Content-Type", mw.FormDataContentType())
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("upload banner: %v", err)
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	out := response{status: res.StatusCode, raw: string(raw), headers: res.Header}
	_ = json.Unmarshal(raw, &out.body)
	return out
}

func TestHeroBannerAndNovelSlides(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	adminAccess, _ := makeStaff(t, "admin")
	readerAccess, _, _ := register(t, "reader", "id")
	authorAccess, _, _ := register(t, "author", "id")

	// Upload is staff-only.
	if res := uploadBanner(t, readerAccess, tinyPNG); res.status != 403 {
		t.Fatalf("reader banner upload: %d, want 403", res.status)
	}
	res := uploadBanner(t, adminAccess, tinyPNG)
	imageURL, _ := res.body["image_url"].(string)
	if res.status != 201 || !strings.HasPrefix(imageURL, "/uploads/banners/") {
		t.Fatalf("admin banner upload: %d %s", res.status, res.raw)
	}
	// Uploaded banner is served publicly.
	served, err := http.Get(testServer.URL + imageURL)
	if err != nil || served.StatusCode != 200 {
		t.Fatalf("serve banner: %v %v", err, served)
	}
	served.Body.Close()

	// Banner slide without an image is rejected.
	payload := baseSlidePayload(uniqueTitle("Banner No Image"))
	payload["kind"] = "banner"
	if res := do(t, "POST", "/api/v1/admin/hero-slides", adminAccess, payload); res.status != 400 {
		t.Fatalf("banner without image: %d %s", res.status, res.raw)
	}
	// With the uploaded image it saves and shows publicly.
	payload["image_url"] = imageURL
	banner := createSlide(t, adminAccess, payload)
	if banner["kind"] != "banner" || banner["image_url"] != imageURL {
		t.Fatalf("banner slide: %v", banner)
	}
	public := slidesOf(t, do(t, "GET", "/api/v1/hero-slides", "", nil))
	idx := slideIndex(public, payload["title_en"].(string))
	if idx < 0 || public[idx]["image_url"] != imageURL {
		t.Fatalf("public banner slide missing image: %v", public)
	}

	// Recommended novel: create + publish, then pin it in the hero.
	slug := fmt.Sprintf("rekomendasi-%d", time.Now().UnixNano())
	res = do(t, "POST", "/api/v1/author/novels", authorAccess, map[string]any{
		"title": "Novel Rekomendasi", "slug": slug, "genre": "fantasy",
		"language": "id", "synopsis": "Sinopsis rekomendasi.",
	})
	if res.status != 201 {
		t.Fatalf("create novel: %d %s", res.status, res.raw)
	}
	t.Cleanup(func() {
		_, _ = testPool.Exec(context.Background(),
			`DELETE FROM novels WHERE slug = $1`, slug)
	})
	if res := do(t, "PATCH", "/api/v1/author/novels/"+slug, authorAccess,
		map[string]any{"is_public": true}); res.status != 200 {
		t.Fatalf("publish novel: %d %s", res.status, res.raw)
	}
	novelPayload := baseSlidePayload(uniqueTitle("Novel Pick"))
	novelPayload["kind"] = "novel"
	novelPayload["novel_slug"] = slug
	novelPayload["cta_href"] = "/novel/" + slug
	slide := createSlide(t, adminAccess, novelPayload)
	joined, _ := slide["novel"].(map[string]any)
	if joined == nil || joined["title"] != "Novel Rekomendasi" ||
		joined["slug"] != slug || joined["synopsis"] != "Sinopsis rekomendasi." {
		t.Fatalf("create response novel join: %v", slide)
	}
	public = slidesOf(t, do(t, "GET", "/api/v1/hero-slides", "", nil))
	idx = slideIndex(public, novelPayload["title_en"].(string))
	if idx < 0 {
		t.Fatalf("public novel slide missing: %v", public)
	}
	joined, _ = public[idx]["novel"].(map[string]any)
	if joined == nil || joined["title"] != "Novel Rekomendasi" {
		t.Fatalf("public novel join: %v", public[idx])
	}
}
