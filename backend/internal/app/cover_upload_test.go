package app_test

// Manual cover upload tests (Maulana, 2026-12-13): validation by
// sniffed content type + size, ownership on attach/remove, cover_url
// updated, uploaded file served, upload-then-attach create flow.

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"strings"
	"testing"
	"time"
)

// 1x1 transparent PNG.
var tinyPNG, _ = base64.StdEncoding.DecodeString(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=")

func uploadCover(t *testing.T, path, token, filename string, data []byte) response {
	t.Helper()
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	part, err := mw.CreateFormFile("cover", filename)
	if err != nil {
		t.Fatalf("form file: %v", err)
	}
	if _, err := part.Write(data); err != nil {
		t.Fatalf("write part: %v", err)
	}
	if err := mw.Close(); err != nil {
		t.Fatalf("close multipart: %v", err)
	}
	req, err := http.NewRequest("POST", testServer.URL+path, &buf)
	if err != nil {
		t.Fatalf("request: %v", err)
	}
	req.Header.Set("Content-Type", mw.FormDataContentType())
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("POST %s: %v", path, err)
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	out := response{status: res.StatusCode, raw: string(raw), headers: res.Header}
	_ = json.Unmarshal(raw, &out.body)
	return out
}

func TestCoverUploadFlow(t *testing.T) {
	setup(t)
	authorAccess, _, _ := register(t, "author", "id")
	otherAccess, _, _ := register(t, "author", "id")
	readerAccess, _, _ := register(t, "reader", "id")

	title := fmt.Sprintf("Cover Upload %d", time.Now().UnixNano()%1000000)
	res := do(t, "POST", "/api/v1/author/novels", authorAccess, map[string]any{
		"title": title, "genre": "romance", "language": "id",
		"synopsis": "x", "status": "ongoing",
	})
	novel, _ := res.body["novel"].(map[string]any)
	slug, _ := novel["slug"].(string)
	if res.status != 201 || slug == "" {
		t.Fatalf("create novel: %d %s", res.status, res.raw)
	}
	attachPath := "/api/v1/author/novels/" + slug + "/cover"

	// Auth + role + ownership.
	if res := uploadCover(t, attachPath, "", "cover.png", tinyPNG); res.status != 401 {
		t.Fatalf("upload without token: %d, want 401", res.status)
	}
	if res := uploadCover(t, attachPath, readerAccess, "cover.png", tinyPNG); res.status != 403 {
		t.Fatalf("reader upload: %d, want 403", res.status)
	}
	if res := uploadCover(t, attachPath, otherAccess, "cover.png", tinyPNG); res.status != 403 {
		t.Fatalf("other author upload: %d, want 403", res.status)
	}

	// Bad type (text renamed .png) and oversize are rejected.
	if res := uploadCover(t, attachPath, authorAccess, "cover.png",
		[]byte("ini bukan gambar")); res.status != 400 ||
		res.body["error"] != "invalid_cover_type" {
		t.Fatalf("text as png: %d %s, want 400 invalid_cover_type", res.status, res.raw)
	}
	big := append(append([]byte{}, tinyPNG...), bytes.Repeat([]byte{0}, (5<<20)+1)...)
	if res := uploadCover(t, attachPath, authorAccess, "cover.png", big); res.status != 413 {
		t.Fatalf("oversize cover: %d %s, want 413", res.status, res.raw)
	}

	// Happy path: attach updates cover_url and the file is
	// served. Upload PNG di-convert otomatis jadi WebP.
	res = uploadCover(t, attachPath, authorAccess, "cover-saya.png", tinyPNG)
	coverURL, _ := res.body["cover_url"].(string)
	if res.status != 200 || !strings.HasPrefix(coverURL, "/uploads/covers/") ||
		!strings.HasSuffix(coverURL, ".webp") {
		t.Fatalf("attach cover: %d %s", res.status, res.raw)
	}
	var stored *string
	if err := testPool.QueryRow(context.Background(),
		`SELECT cover_url FROM novels WHERE slug = $1`, slug).Scan(&stored); err != nil ||
		stored == nil || *stored != coverURL {
		t.Fatalf("stored cover_url = %v, err = %v; want %s", stored, err, coverURL)
	}
	served, err := http.Get(testServer.URL + coverURL)
	if err != nil {
		t.Fatalf("GET cover: %v", err)
	}
	servedBody, _ := io.ReadAll(served.Body)
	served.Body.Close()
	if served.StatusCode != 200 ||
		!bytes.HasPrefix(servedBody, []byte("RIFF")) ||
		served.Header.Get("Content-Type") != "image/webp" ||
		served.Header.Get("X-Content-Type-Options") != "nosniff" {
		t.Fatalf("served cover: %d type=%q nosniff=%q riff=%v",
			served.StatusCode, served.Header.Get("Content-Type"),
			served.Header.Get("X-Content-Type-Options"),
			bytes.HasPrefix(servedBody, []byte("RIFF")))
	}
	// Traversal / non-random names never serve.
	for _, p := range []string{
		"/uploads/covers/..%2F..%2Fgo.mod",
		"/uploads/covers/cover.png",
		"/uploads/covers/" + strings.Repeat("a", 32) + ".php",
	} {
		r, err := http.Get(testServer.URL + p)
		if err != nil {
			t.Fatalf("GET %s: %v", p, err)
		}
		r.Body.Close()
		if r.StatusCode != 404 {
			t.Fatalf("GET %s: %d, want 404", p, r.StatusCode)
		}
	}

	// Remove: stranger forbidden, owner clears cover_url.
	if res := do(t, "DELETE", attachPath, otherAccess, nil); res.status != 403 {
		t.Fatalf("other author remove cover: %d, want 403", res.status)
	}
	if res := do(t, "DELETE", attachPath, authorAccess, nil); res.status != 200 {
		t.Fatalf("remove cover: %d %s", res.status, res.raw)
	}
	if err := testPool.QueryRow(context.Background(),
		`SELECT cover_url FROM novels WHERE slug = $1`, slug).Scan(&stored); err != nil ||
		stored != nil {
		t.Fatalf("cover_url after remove = %v, err = %v; want NULL", stored, err)
	}

	// Upload-then-attach (create flow): path accepted as cover_url.
	res = uploadCover(t, "/api/v1/author/cover-upload", authorAccess, "awal.png", tinyPNG)
	uploadedURL, _ := res.body["cover_url"].(string)
	if res.status != 201 || !strings.HasPrefix(uploadedURL, "/uploads/covers/") {
		t.Fatalf("upload-then-attach: %d %s", res.status, res.raw)
	}
	title2 := fmt.Sprintf("Cover Awal %d", time.Now().UnixNano()%1000000)
	res = do(t, "POST", "/api/v1/author/novels", authorAccess, map[string]any{
		"title": title2, "genre": "romance", "language": "id",
		"synopsis": "x", "status": "ongoing", "cover_url": uploadedURL,
	})
	novel2, _ := res.body["novel"].(map[string]any)
	if res.status != 201 || novel2["cover_url"] != uploadedURL {
		t.Fatalf("create with uploaded cover: %d %s", res.status, res.raw)
	}
	// Fake upload paths are rejected at create.
	res = do(t, "POST", "/api/v1/author/novels", authorAccess, map[string]any{
		"title": title2 + " Palsu", "genre": "romance", "language": "id",
		"synopsis": "x", "status": "ongoing",
		"cover_url": "/uploads/covers/../../etc/passwd",
	})
	if res.status != 400 {
		t.Fatalf("create with fake cover path: %d, want 400", res.status)
	}
}
