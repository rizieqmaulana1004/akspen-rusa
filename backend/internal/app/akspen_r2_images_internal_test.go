package app

// Unit test semua gambar ke R2: unggahan baru cover/avatar/
// banner ke stub R2 saat terkonfigurasi (+ varian), fallback
// lokal saat belum terkonfigurasi, 502 saat PUT gagal (tanpa
// berkas lokal diam-diam), validator dua bentuk, dan migrasi
// gambar lama (dry-run, salin-verifikasi-update, verifikasi
// gagal = referensi utuh, idempoten, berkas lokal tetap ada).
// Semua tanpa DB/network asli.

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"testing"

	"novelovia/backend/internal/config"
)

// r2ObjectStub: stub endpoint R2 yang mencatat objek per
// path bucket dan bisa digagalkan.
type r2ObjectStub struct {
	mu      sync.Mutex
	objects map[string][]byte
	status  int
	puts    int
}

func (stub *r2ObjectStub) handler(w http.ResponseWriter, r *http.Request) {
	body, _ := io.ReadAll(r.Body)
	stub.mu.Lock()
	defer stub.mu.Unlock()
	stub.puts++
	if stub.status != 0 && stub.status != http.StatusOK {
		w.WriteHeader(stub.status)
		return
	}
	stub.objects[r.URL.Path] = body
	w.WriteHeader(http.StatusOK)
}

func (stub *r2ObjectStub) paths() []string {
	stub.mu.Lock()
	defer stub.mu.Unlock()
	paths := make([]string, 0, len(stub.objects))
	for path := range stub.objects {
		paths = append(paths, path)
	}
	sort.Strings(paths)
	return paths
}

// r2ImagesServer: server test dengan UploadDir sementara dan
// (bila configured) config R2 menunjuk stub.
func r2ImagesServer(t *testing.T, configured bool,
	stub *r2ObjectStub) (*server, string) {
	t.Helper()
	dir := t.TempDir()
	s := &server{cfg: config.Config{UploadDir: dir,
		ConfigEncryptionKey: "test-platform-encryption-key-32-chars",
		JWTSecret:           "test-jwt-secret-at-least-32-characters"}}
	if configured {
		endpoint := httptest.NewServer(http.HandlerFunc(stub.handler))
		t.Cleanup(endpoint.Close)
		s.r2ConfigOverride = &r2EffectiveConfig{
			AccountID: r2TestAccount, Bucket: "akspen",
			PublicBaseURL:   "https://media.akspenrusa.my.id",
			AccessKeyID:     r2TestAccess,
			SecretAccessKey: r2TestSecret,
		}
		s.r2EndpointOverride = endpoint.URL
	}
	return s, dir
}

func imageMultipart(t *testing.T, field string, data []byte) (*bytes.Buffer, string) {
	t.Helper()
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	part, err := mw.CreateFormFile(field, "gambar.png")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := part.Write(data); err != nil {
		t.Fatal(err)
	}
	if err := mw.Close(); err != nil {
		t.Fatal(err)
	}
	return &buf, mw.FormDataContentType()
}

func saveUpload(t *testing.T, s *server, field, subdir string,
	data []byte) (string, *httptest.ResponseRecorder) {
	return saveUploadAs(t, s, "u1", field, subdir, data)
}

func saveUploadAs(t *testing.T, s *server, userID, field, subdir string,
	data []byte) (string, *httptest.ResponseRecorder) {
	t.Helper()
	body, contentType := imageMultipart(t, field, data)
	req := r2Request(http.MethodPost, "/upload", body,
		user{ID: userID, Classification: "creator"})
	req.Header.Set("Content-Type", contentType)
	rec := httptest.NewRecorder()
	path, ok := s.saveImageUpload(rec, req, field, subdir)
	if !ok {
		return "", rec
	}
	return path, rec
}

func TestSaveImageUploadToR2WhenConfigured(t *testing.T) {
	// Cover 900x1350: varian 400 asli + 800 asli; avatar
	// 300x300: varian 160 asli; banner 900x500: varian 480
	// asli + 960 diisi salinan utama (sumber < 960).
	cases := []struct {
		field, subdir string
		w, h          int
		variants      []int
	}{
		{"cover", "covers", 900, 1350, []int{400, 800}},
		{"avatar", "avatars", 300, 300, []int{160}},
		{"banner", "banners", 900, 500, []int{480, 960}},
	}
	for _, tc := range cases {
		stub := &r2ObjectStub{objects: map[string][]byte{}}
		s, dir := r2ImagesServer(t, true, stub)
		path, rec := saveUpload(t, s, tc.field, tc.subdir,
			smallPNG(t, tc.w, tc.h))
		if path == "" {
			t.Fatalf("%s upload gagal: %d %s", tc.subdir, rec.Code, rec.Body)
		}
		if !validMediaImageURL(path, tc.subdir) ||
			!strings.HasSuffix(path, ".webp") {
			t.Fatalf("%s URL bukan media webp: %q", tc.subdir, path)
		}
		name := strings.TrimPrefix(path,
			"https://media.akspenrusa.my.id/"+tc.subdir+"/")
		base := strings.TrimSuffix(name, ".webp")
		want := []string{"/akspen/" + tc.subdir + "/" + name}
		for _, width := range tc.variants {
			want = append(want, "/akspen/"+tc.subdir+"/"+
				r2VariantName(base, width))
		}
		sort.Strings(want)
		got := stub.paths()
		if fmt.Sprint(got) != fmt.Sprint(want) {
			t.Fatalf("%s objek R2 = %v, want %v", tc.subdir, got, want)
		}
		for _, objectPath := range got {
			if http.DetectContentType(stub.objects[objectPath]) != "image/webp" {
				t.Fatalf("%s objek %s bukan webp", tc.subdir, objectPath)
			}
		}
		// Tidak ada berkas lokal yang ditulis.
		entries, _ := os.ReadDir(filepath.Join(dir, tc.subdir))
		if len(entries) != 0 {
			t.Fatalf("%s berkas lokal ikut ditulis: %v", tc.subdir, entries)
		}
	}
}

func TestSaveImageUploadLocalFallbackWhenNotConfigured(t *testing.T) {
	stub := &r2ObjectStub{objects: map[string][]byte{}}
	s, dir := r2ImagesServer(t, false, stub)
	path, rec := saveUpload(t, s, "cover", "covers", smallPNG(t, 600, 900))
	if path == "" {
		t.Fatalf("fallback lokal gagal: %d %s", rec.Code, rec.Body)
	}
	subdir, name, ok := parseLocalUploadPath(path)
	if !ok || subdir != "covers" || !strings.HasSuffix(name, ".webp") {
		t.Fatalf("path fallback salah: %q", path)
	}
	if _, err := os.Stat(filepath.Join(dir, "covers", name)); err != nil {
		t.Fatalf("berkas lokal fallback tidak ada: %v", err)
	}
	base := strings.TrimSuffix(name, ".webp")
	if _, err := os.Stat(filepath.Join(dir, "covers",
		r2VariantName(base, 400))); err != nil {
		t.Fatalf("varian lokal fallback tidak ada: %v", err)
	}
	if stub.puts != 0 {
		t.Fatal("belum terkonfigurasi tapi tetap PUT R2")
	}
}

func TestSaveImageUploadR2Failure502NoLocalFallback(t *testing.T) {
	stub := &r2ObjectStub{objects: map[string][]byte{},
		status: http.StatusForbidden}
	s, dir := r2ImagesServer(t, true, stub)
	path, rec := saveUpload(t, s, "avatar", "avatars", smallPNG(t, 200, 200))
	if path != "" || rec.Code != http.StatusBadGateway ||
		!strings.Contains(rec.Body.String(), "image_storage_failed") {
		t.Fatalf("PUT gagal = %q %d %s, want 502 image_storage_failed",
			path, rec.Code, rec.Body)
	}
	entries, _ := os.ReadDir(filepath.Join(dir, "avatars"))
	if len(entries) != 0 {
		t.Fatalf("PUT gagal tapi berkas lokal ditulis diam-diam: %v", entries)
	}
}

func TestOwnImageURLValidatorsTwoShapes(t *testing.T) {
	hex32 := strings.Repeat("a1", 16)
	local := func(subdir, ext string) string {
		return "/uploads/" + subdir + "/" + hex32 + ext
	}
	media := func(subdir, ext string) string {
		return "https://media.akspenrusa.my.id/" + subdir + "/" + hex32 + ext
	}
	// Dua bentuk sah di permukaan masing-masing.
	if !validCoverURL(local("covers", ".jpg")) ||
		!validCoverURL(media("covers", ".webp")) ||
		!validHeroImageURL(local("banners", ".png")) ||
		!validHeroImageURL(media("banners", ".webp")) ||
		!validEventBannerURL("") ||
		!validEventBannerURL(local("banners", ".webp")) ||
		!validEventBannerURL(media("banners", ".webp")) ||
		!validOwnImageURL(media("avatars", ".webp"), "avatars") ||
		!validOwnImageURL(local("avatars", ".jpg"), "avatars") {
		t.Fatal("bentuk sah ditolak validator")
	}
	// Materi/pengumuman: dua bentuk + eksternal lama tetap sah.
	if !validAkspenImageURL(media("banners", ".webp")) ||
		!validAkspenImageURL(local("banners", ".webp")) ||
		!validAkspenImageURL("https://example.com/gambar.png") {
		t.Fatal("validator materi menolak bentuk sah")
	}
	bank := akspenBankBody{ImageURL: media("banners", ".webp")}
	if !validAkspenBankMedia(&bank) {
		t.Fatal("validator bank menolak URL media")
	}
	// Hero Beranda menerima dua bentuk, menolak sisanya.
	home := akspenHomeConfig{HeroImageURL: media("banners", ".webp")}
	if code := validateAkspenHome(&home); code != "" {
		t.Fatalf("hero media ditolak: %s", code)
	}
	home.HeroImageURL = local("banners", ".jpg")
	if code := validateAkspenHome(&home); code != "" {
		t.Fatalf("hero lokal ditolak: %s", code)
	}
	// Yang tidak boleh lolos: host bebas menyamar media,
	// subdir salah, varian sebagai nilai DB, traversal,
	// http (bukan https) host media, nama bukan 32hex.
	bad := []string{
		"https://evil.example.com/covers/" + hex32 + ".webp",
		"https://media.akspenrusa.my.id.evil.com/covers/" + hex32 + ".webp",
		"http://media.akspenrusa.my.id/covers/" + hex32 + ".webp",
		media("covers", ".webp") + "?x=1",
		"https://media.akspenrusa.my.id/covers/" + hex32 + "-400.webp",
		"https://media.akspenrusa.my.id/covers/abc.webp",
		"https://media.akspenrusa.my.id/rahasia/" + hex32 + ".webp",
		"/uploads/covers/" + hex32 + "-400.webp",
		"/uploads/covers/../" + hex32 + ".webp",
		"/uploads/banners/" + hex32 + ".webp", // subdir salah untuk cover
		media("banners", ".webp"),             // subdir salah untuk cover
	}
	for _, raw := range bad {
		if validCoverURL(raw) {
			t.Fatalf("validator cover meloloskan %q", raw)
		}
	}
	if validEventBannerURL("https://example.com/banner.webp") ||
		validOwnImageURL(media("covers", ".webp"), "avatars") {
		t.Fatal("validator meloloskan hotlink/subdir salah")
	}
	home.HeroImageURL = "https://example.com/hero.webp"
	if code := validateAkspenHome(&home); code != "invalid_hero_image" {
		t.Fatalf("hero eksternal = %q, want invalid_hero_image", code)
	}
}

// --- Migrasi ------------------------------------------------------------

// mediaVerifyStub menyajikan objek hasil PUT stub R2 di
// path publik /<subdir>/<name> untuk verifikasi migrasi;
// fail=true mensimulasikan URL media belum hidup (404).
type mediaVerifyStub struct {
	stub *r2ObjectStub
	fail bool
}

func (v *mediaVerifyStub) handler(w http.ResponseWriter, r *http.Request) {
	if v.fail {
		w.WriteHeader(http.StatusNotFound)
		return
	}
	v.stub.mu.Lock()
	data, ok := v.stub.objects["/akspen"+r.URL.Path]
	v.stub.mu.Unlock()
	if !ok {
		w.WriteHeader(http.StatusNotFound)
		return
	}
	w.Header().Set("Content-Type", http.DetectContentType(data))
	w.Header().Set("Content-Length", strconv.Itoa(len(data)))
	w.WriteHeader(http.StatusOK)
	if r.Method == http.MethodGet {
		_, _ = w.Write(data)
	}
}

type rewriteHostTransport struct {
	target *url.URL
	base   http.RoundTripper
}

func (rt rewriteHostTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	clone := req.Clone(req.Context())
	clone.URL.Scheme = rt.target.Scheme
	clone.URL.Host = rt.target.Host
	clone.Host = rt.target.Host
	return rt.base.RoundTrip(clone)
}

func r2MigrateTestServer(t *testing.T, verifyFail bool) (
	*server, string, *r2ObjectStub, *mediaVerifyStub) {
	t.Helper()
	stub := &r2ObjectStub{objects: map[string][]byte{}}
	s, dir := r2ImagesServer(t, true, stub)
	verify := &mediaVerifyStub{stub: stub, fail: verifyFail}
	public := httptest.NewServer(http.HandlerFunc(verify.handler))
	t.Cleanup(public.Close)
	target, err := url.Parse(public.URL)
	if err != nil {
		t.Fatal(err)
	}
	s.r2VerifyClientOverride = &http.Client{
		Transport: rewriteHostTransport{target, http.DefaultTransport}}
	return s, dir, stub, verify
}

func writeLocalImage(t *testing.T, dir, subdir, name string, data []byte) string {
	t.Helper()
	if err := os.MkdirAll(filepath.Join(dir, subdir), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, subdir, name), data, 0o644); err != nil {
		t.Fatal(err)
	}
	return "/uploads/" + subdir + "/" + name
}

func TestR2MigrationDryRunCountsOnly(t *testing.T) {
	s, dir, stub, _ := r2MigrateTestServer(t, false)
	hexA := strings.Repeat("ab", 16)
	hexB := strings.Repeat("cd", 16)
	refA := writeLocalImage(t, dir, "covers", hexA+".jpg", smallPNG(t, 100, 150))
	refMissing := "/uploads/banners/" + hexB + ".webp"
	applyCalls := 0
	report := s.runR2Migration(context.Background(),
		*s.r2ConfigOverride, []string{refA, refMissing}, true,
		func(context.Context, string, string) (int, error) {
			applyCalls++
			return 1, nil
		})
	if report.Scanned != 2 || report.Copied != 0 ||
		report.Updated != 0 || report.Failed != 1 || !report.DryRun {
		t.Fatalf("dry-run report salah: %+v", report)
	}
	if applyCalls != 0 || stub.puts != 0 {
		t.Fatal("dry-run melakukan PUT/update")
	}
}

func TestR2MigrationCopyVerifyUpdateAndIdempotent(t *testing.T) {
	s, dir, stub, _ := r2MigrateTestServer(t, false)
	hexA := strings.Repeat("ab", 16)
	// Cover lama .jpg (bytes PNG tidak masalah untuk salin;
	// ensureWebPVariants akan membuat saudara .webp dari
	// decode ekstensi .jpg gagal -> ref tetap nama persis).
	// Pakai PNG sungguhan bernama .png supaya convert jalan
	// dan referensi pindah ke .webp.
	ref := writeLocalImage(t, dir, "covers", hexA+".png", smallPNG(t, 900, 1350))
	refs := map[string]string{ref: ref} // DB pura-pura
	apply := func(_ context.Context, localPath, mediaURL string) (int, error) {
		if _, exists := refs[localPath]; !exists {
			return 0, nil
		}
		refs[localPath] = mediaURL
		return 3, nil // 3 baris permukaan berubah
	}
	report := s.runR2Migration(context.Background(),
		*s.r2ConfigOverride, []string{ref}, false, apply)
	if report.Scanned != 1 || report.Copied != 1 ||
		report.Updated != 3 || report.Failed != 0 || report.Skipped != 0 {
		t.Fatalf("report migrasi salah: %+v", report)
	}
	wantURL := "https://media.akspenrusa.my.id/covers/" + hexA + ".webp"
	if refs[ref] != wantURL {
		t.Fatalf("referensi = %q, want %q", refs[ref], wantURL)
	}
	// Objek R2: nama persis + saudara webp + kedua varian.
	for _, objectPath := range []string{
		"/akspen/covers/" + hexA + ".png",
		"/akspen/covers/" + hexA + ".webp",
		"/akspen/covers/" + r2VariantName(hexA, 400),
		"/akspen/covers/" + r2VariantName(hexA, 800),
	} {
		if _, ok := stub.objects[objectPath]; !ok {
			t.Fatalf("objek R2 hilang: %s (ada %v)", objectPath, stub.paths())
		}
	}
	// Berkas lokal tetap ada (rollback).
	if _, err := os.Stat(filepath.Join(dir, "covers", hexA+".png")); err != nil {
		t.Fatalf("berkas lokal hilang sesudah migrasi: %v", err)
	}
	// Ulang dengan referensi yang sudah media: skip, tanpa
	// PUT baru (idempoten/resume).
	putsBefore := stub.puts
	report = s.runR2Migration(context.Background(),
		*s.r2ConfigOverride, []string{wantURL}, false, apply)
	if report.Skipped != 1 || report.Copied != 0 || stub.puts != putsBefore {
		t.Fatalf("ulang idempoten salah: %+v puts %d->%d",
			report, putsBefore, stub.puts)
	}
}

func TestR2MigrationVerifyFailureKeepsReference(t *testing.T) {
	s, dir, _, _ := r2MigrateTestServer(t, true) // URL media 404
	hexA := strings.Repeat("ef", 16)
	ref := writeLocalImage(t, dir, "avatars", hexA+".png", smallPNG(t, 200, 200))
	refs := map[string]string{ref: ref}
	report := s.runR2Migration(context.Background(),
		*s.r2ConfigOverride, []string{ref}, false,
		func(_ context.Context, localPath, mediaURL string) (int, error) {
			refs[localPath] = mediaURL
			return 1, nil
		})
	if report.Failed != 1 || report.Copied != 0 || report.Updated != 0 {
		t.Fatalf("report verifikasi gagal salah: %+v", report)
	}
	if refs[ref] != ref {
		t.Fatalf("referensi berubah padahal verifikasi gagal: %q", refs[ref])
	}
	if _, err := os.Stat(filepath.Join(dir, "avatars", hexA+".png")); err != nil {
		t.Fatalf("berkas lokal hilang: %v", err)
	}
}

func TestR2MigrationHandlersGuardAndNotConfigured(t *testing.T) {
	stub := &r2ObjectStub{objects: map[string][]byte{}}
	s, _ := r2ImagesServer(t, false, stub)
	admin := user{ID: "u1", Classification: "admin"}
	super := user{ID: "u2", Classification: "super_admin"}
	// Bukan super_admin: GET/POST 403.
	for _, handler := range []http.HandlerFunc{
		s.adminGetAkspenR2Migrate, s.adminPostAkspenR2Migrate} {
		rec := httptest.NewRecorder()
		handler(rec, r2Request(http.MethodPost,
			"/admin/akspen-r2-migrate", strings.NewReader(`{"dry_run":true}`),
			admin))
		if rec.Code != http.StatusForbidden {
			t.Fatalf("bukan super_admin = %d, want 403", rec.Code)
		}
	}
	// Super admin, belum terkonfigurasi: GET configured false,
	// POST (dry-run pun) 503 image_storage_not_configured.
	rec := httptest.NewRecorder()
	s.adminGetAkspenR2Migrate(rec, r2Request(http.MethodGet,
		"/admin/akspen-r2-migrate", nil, super))
	if rec.Code != http.StatusOK {
		t.Fatalf("GET = %d: %s", rec.Code, rec.Body)
	}
	var getResp map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &getResp); err != nil {
		t.Fatal(err)
	}
	if getResp["configured"] != false || getResp["local_refs"] != float64(0) {
		t.Fatalf("GET belum config salah: %v", getResp)
	}
	rec = httptest.NewRecorder()
	s.adminPostAkspenR2Migrate(rec, r2Request(http.MethodPost,
		"/admin/akspen-r2-migrate", strings.NewReader(`{"dry_run":true}`),
		super))
	if rec.Code != http.StatusServiceUnavailable ||
		!strings.Contains(rec.Body.String(), "image_storage_not_configured") {
		t.Fatalf("POST belum config = %d %s, want 503", rec.Code, rec.Body)
	}
}
