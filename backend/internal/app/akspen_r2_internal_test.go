package app

// Unit test gambar bab R2: config panel (preserve + enkripsi
// + GET tidak bocor), validasi, upload belum config 503,
// upload sukses/gagal ke stub R2, vektor SigV4, batas 10
// gambar per bab, konversi WebP wajib, dan blok gambar
// export (TXT/MD/EPUB/PDF/DOCX + placeholder + fetch guard).
// Semua tanpa DB/network asli.

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gen2brain/vpx/webp"
)

const (
	r2TestAccount = "0123456789abcdef0123456789abcdef"
	r2TestAccess  = "test-access-key-id"
	r2TestSecret  = "test-secret-access-key-value"
)

func r2TestServer() *server {
	return aiSecurityServer("test-platform-encryption-key-32-chars",
		"test-jwt-secret-at-least-32-characters")
}

func r2Request(method, path string, body io.Reader, u user) *http.Request {
	req := httptest.NewRequest(method, path, body)
	return req.WithContext(context.WithValue(req.Context(), userCtxKey, u))
}

func TestR2ConfigBuildPreserveEncryptAndResponse(t *testing.T) {
	s := r2TestServer()
	stored, err := s.buildR2ConfigForStorage(akspenR2ConfigBody{
		AccountID: r2TestAccount, AccessKeyID: r2TestAccess,
		SecretAccessKey: r2TestSecret,
	}, akspenR2StoredConfig{})
	if err != nil {
		t.Fatal(err)
	}
	// Default bucket/domain terisi.
	if stored.Bucket != "akspen" ||
		stored.PublicBaseURL != "https://media.akspenrusa.my.id" {
		t.Fatalf("default salah: %+v", stored)
	}
	// Key tersimpan terenkripsi, bukan plaintext.
	for _, enc := range []string{stored.AccessKeyID, stored.SecretAccessKey} {
		if !strings.HasPrefix(enc, aiStoredKeyPrefix) ||
			strings.Contains(enc, r2TestAccess) ||
			strings.Contains(enc, r2TestSecret) {
			t.Fatalf("key tidak terenkripsi: %q", enc)
		}
	}
	if got := s.decryptAIStoredKey("r2-access", stored.AccessKeyID); got != r2TestAccess {
		t.Fatalf("dekripsi access = %q", got)
	}
	if got := s.decryptAIStoredKey("r2-secret", stored.SecretAccessKey); got != r2TestSecret {
		t.Fatalf("dekripsi secret = %q", got)
	}
	// AAD slot berbeda: ciphertext access tidak terbaca
	// sebagai secret.
	if got := s.decryptAIStoredKey("r2-secret", stored.AccessKeyID); got != "" {
		t.Fatalf("slot tertukar terbaca: %q", got)
	}

	// GET response: configured true, key tidak bocor.
	resp := s.r2ConfigAdminResponse(stored)
	raw, _ := json.Marshal(resp)
	for _, leak := range []string{r2TestAccess, r2TestSecret,
		"access_key_id", "secret_access_key", aiStoredKeyPrefix} {
		if strings.Contains(string(raw), leak) {
			t.Fatalf("respons GET membocorkan %q: %s", leak, raw)
		}
	}
	if resp["configured"] != true || resp["access_key_configured"] != true ||
		resp["secret_key_configured"] != true ||
		resp["account_id"] != r2TestAccount {
		t.Fatalf("respons GET salah: %s", raw)
	}

	// PUT berikutnya key kosong = pertahankan ciphertext lama.
	stored2, err := s.buildR2ConfigForStorage(akspenR2ConfigBody{
		AccountID: r2TestAccount, Bucket: "akspen",
		PublicBaseURL: "https://media.akspenrusa.my.id/",
	}, stored)
	if err != nil {
		t.Fatal(err)
	}
	if stored2.AccessKeyID != stored.AccessKeyID ||
		stored2.SecretAccessKey != stored.SecretAccessKey {
		t.Fatal("key kosong tidak mempertahankan key lama")
	}
	if stored2.PublicBaseURL != "https://media.akspenrusa.my.id" {
		t.Fatalf("public_base_url tidak dinormalkan: %q", stored2.PublicBaseURL)
	}

	// Ganti satu key saja: yang lain tetap.
	stored3, err := s.buildR2ConfigForStorage(akspenR2ConfigBody{
		AccountID: r2TestAccount, SecretAccessKey: "secret-baru",
	}, stored)
	if err != nil {
		t.Fatal(err)
	}
	if s.decryptAIStoredKey("r2-access", stored3.AccessKeyID) != r2TestAccess ||
		s.decryptAIStoredKey("r2-secret", stored3.SecretAccessKey) != "secret-baru" {
		t.Fatal("ganti satu key merusak key lain")
	}

	// clear_keys menghapus keduanya.
	stored4, err := s.buildR2ConfigForStorage(akspenR2ConfigBody{
		AccountID: r2TestAccount, ClearKeys: true,
		AccessKeyID: "diabaikan", SecretAccessKey: "diabaikan",
	}, stored)
	if err != nil {
		t.Fatal(err)
	}
	if stored4.AccessKeyID != "" || stored4.SecretAccessKey != "" {
		t.Fatalf("clear_keys tidak menghapus: %+v", stored4)
	}
	if s.r2ConfigAdminResponse(stored4)["configured"] != false {
		t.Fatal("sesudah clear_keys harus belum configured")
	}

	// Kosong total: default + belum configured.
	empty := s.r2ConfigAdminResponse(akspenR2StoredConfig{})
	if empty["bucket"] != "akspen" ||
		empty["public_base_url"] != "https://media.akspenrusa.my.id" ||
		empty["configured"] != false || empty["account_id"] != "" {
		t.Fatalf("respons kosong salah: %v", empty)
	}
}

func TestR2ConfigValidation(t *testing.T) {
	s := r2TestServer()
	bad := []akspenR2ConfigBody{
		{AccountID: "bukan-hex"},
		{AccountID: strings.Repeat("a", 31)},
		{AccountID: strings.Repeat("g", 32)},
		{AccountID: r2TestAccount, Bucket: "Bucket_Besar"},
		{AccountID: r2TestAccount, Bucket: "-akspen"},
		{AccountID: r2TestAccount, Bucket: "ak..spen"},
		{AccountID: r2TestAccount, Bucket: "ab"},
		{AccountID: r2TestAccount, PublicBaseURL: "http://media.akspenrusa.my.id"},
		{AccountID: r2TestAccount, PublicBaseURL: "https://media.akspenrusa.my.id/chapters"},
		{AccountID: r2TestAccount, PublicBaseURL: "https://media.akspenrusa.my.id/?x=1"},
		{AccountID: r2TestAccount, PublicBaseURL: "https://user:pass@media.akspenrusa.my.id"},
		{AccountID: r2TestAccount, PublicBaseURL: "https://localhost"},
		{AccountID: r2TestAccount, PublicBaseURL: "https://127.0.0.1"},
		{AccountID: r2TestAccount, AccessKeyID: "ada spasi"},
		{AccountID: r2TestAccount, AccessKeyID: aiStoredKeyPrefix + "abc"},
		{AccountID: r2TestAccount, SecretAccessKey: "ada spasi"},
	}
	for i, body := range bad {
		if _, err := s.buildR2ConfigForStorage(body, akspenR2StoredConfig{}); err == nil {
			t.Fatalf("kasus %d lolos validasi: %+v", i, body)
		}
	}
	// Account kosong boleh disimpan (panel belum diisi),
	// tapi belum configured.
	stored, err := s.buildR2ConfigForStorage(akspenR2ConfigBody{},
		akspenR2StoredConfig{})
	if err != nil {
		t.Fatal(err)
	}
	if s.effectiveR2ConfigFromSaved(stored).configured() {
		t.Fatal("config kosong tidak boleh configured")
	}
}

func TestR2ConfigHandlersSuperAdminOnly(t *testing.T) {
	s := r2TestServer()
	// Bukan super_admin: GET/PUT 403.
	for _, handler := range []http.HandlerFunc{
		s.adminGetAkspenR2Config, s.adminPutAkspenR2Config} {
		rec := httptest.NewRecorder()
		handler(rec, r2Request(http.MethodGet, "/admin/akspen-r2-config",
			strings.NewReader(`{}`),
			user{ID: "u1", Classification: "admin"}))
		if rec.Code != http.StatusForbidden {
			t.Fatalf("bukan super_admin = %d, want 403", rec.Code)
		}
	}
	// Super admin GET tanpa DB: default, belum configured.
	rec := httptest.NewRecorder()
	s.adminGetAkspenR2Config(rec, r2Request(http.MethodGet,
		"/admin/akspen-r2-config", nil,
		user{ID: "u1", Classification: "super_admin"}))
	if rec.Code != http.StatusOK {
		t.Fatalf("GET super_admin = %d: %s", rec.Code, rec.Body)
	}
	var resp map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	if resp["configured"] != false || resp["bucket"] != "akspen" {
		t.Fatalf("GET default salah: %v", resp)
	}
}

func TestR2UploadNotConfigured503(t *testing.T) {
	s := r2TestServer()
	rec := httptest.NewRecorder()
	s.uploadChapterImage(rec, r2Request(http.MethodPost,
		"/author/chapter-image-upload", strings.NewReader("x"),
		user{ID: "u1", Classification: "creator"}))
	if rec.Code != http.StatusServiceUnavailable ||
		!strings.Contains(rec.Body.String(), "image_storage_not_configured") {
		t.Fatalf("belum config = %d %s, want 503 image_storage_not_configured",
			rec.Code, rec.Body)
	}
}

func TestR2SigV4Vector(t *testing.T) {
	// Vektor dihitung independen (Python hmac/hashlib)
	// untuk request yang sama persis.
	payload := []byte("fake-webp-bytes")
	req := httptest.NewRequest(http.MethodPut,
		"https://"+r2TestAccount+".r2.cloudflarestorage.com"+
			"/akspen/chapters/"+r2TestAccount+".webp",
		bytes.NewReader(payload))
	req.Header.Set("Content-Type", "image/webp")
	req.Header.Set("Cache-Control", r2CacheControl)
	signR2Request(req, "AKIDEXAMPLE",
		"wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY", payload,
		time.Date(2026, 12, 28, 6, 20, 0, 0, time.UTC))
	want := "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20261228/auto/s3/aws4_request" +
		", SignedHeaders=cache-control;content-type;host;x-amz-content-sha256;x-amz-date" +
		", Signature=9ac257d4dbbf4fcd3f7848deab86605e2578a34b33c0246eeb9c7d0cdf9af19b"
	if got := req.Header.Get("Authorization"); got != want {
		t.Fatalf("Authorization =\n%s\nwant\n%s", got, want)
	}
	if req.Header.Get("X-Amz-Date") != "20261228T062000Z" ||
		req.Header.Get("X-Amz-Content-Sha256") !=
			"4fd5500516e59aea3afa9f4d1df295b5e2fd2d7ccdadced7e194506a036d289b" {
		t.Fatalf("header amz salah: %v", req.Header)
	}
}

func chapterImageMultipart(t *testing.T, data []byte) (*bytes.Buffer, string) {
	t.Helper()
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	part, err := mw.CreateFormFile("image", "gambar.png")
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

func smallPNG(t *testing.T, w, h int) []byte {
	t.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.SetNRGBA(x, y, color.NRGBA{
				uint8(x % 256), uint8(y % 256), 128, 255})
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func r2StubServer(t *testing.T, status int) (*server, **http.Request, *[]byte) {
	t.Helper()
	var gotReq *http.Request
	var gotBody []byte
	stub := httptest.NewServer(http.HandlerFunc(
		func(w http.ResponseWriter, r *http.Request) {
			gotReq = r
			gotBody, _ = io.ReadAll(r.Body)
			w.WriteHeader(status)
			_, _ = w.Write([]byte("upstream detail " + r2TestSecret))
		}))
	t.Cleanup(stub.Close)
	s := r2TestServer()
	s.r2ConfigOverride = &r2EffectiveConfig{
		AccountID: r2TestAccount, Bucket: "akspen",
		PublicBaseURL:   "https://media.akspenrusa.my.id",
		AccessKeyID:     r2TestAccess,
		SecretAccessKey: r2TestSecret,
	}
	s.r2EndpointOverride = stub.URL
	return s, &gotReq, &gotBody
}

func TestR2ChapterImageUploadSuccess(t *testing.T) {
	s, gotReq, gotBody := r2StubServer(t, http.StatusOK)
	body, contentType := chapterImageMultipart(t, smallPNG(t, 800, 1200))
	req := r2Request(http.MethodPost, "/author/chapter-image-upload",
		body, user{ID: "u1", Classification: "creator"})
	req.Header.Set("Content-Type", contentType)
	rec := httptest.NewRecorder()
	s.uploadChapterImage(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("upload = %d: %s", rec.Code, rec.Body)
	}
	var resp struct {
		ImageURL string `json:"image_url"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	if !chapterImageURLRe.MatchString(resp.ImageURL) {
		t.Fatalf("image_url tidak sesuai kontrak: %q", resp.ImageURL)
	}
	// Yang di-PUT ke R2 adalah WebP hasil convert.
	if http.DetectContentType(*gotBody) != "image/webp" {
		t.Fatalf("body R2 bukan webp: %q", http.DetectContentType(*gotBody))
	}
	cfg, err := webp.DecodeConfig(bytes.NewReader(*gotBody))
	if err != nil || cfg.Width != 800 || cfg.Height != 1200 {
		t.Fatalf("webp R2 %dx%d err=%v", cfg.Width, cfg.Height, err)
	}
	if len(*gotBody) > maxChapterImageBytes {
		t.Fatalf("webp R2 %d byte > 1,5MB", len(*gotBody))
	}
	// Request PUT ke stub: path bucket/chapters/<nama dari
	// image_url>, header content-type/cache-control/SigV4.
	put := *gotReq
	if put == nil || put.Method != http.MethodPut ||
		put.URL.Path != "/akspen/chapters/"+
			strings.TrimPrefix(resp.ImageURL,
				"https://media.akspenrusa.my.id/chapters/") {
		t.Fatalf("PUT R2 salah: %v", put)
	}
	if put.Header.Get("Content-Type") != "image/webp" ||
		put.Header.Get("Cache-Control") != r2CacheControl ||
		!strings.HasPrefix(put.Header.Get("Authorization"),
			"AWS4-HMAC-SHA256 Credential="+r2TestAccess+"/") ||
		strings.Contains(put.Header.Get("Authorization"), r2TestSecret) {
		t.Fatalf("header PUT R2 salah: %v", put.Header)
	}
}

func TestR2ChapterImageUploadUpstreamFailure502(t *testing.T) {
	s, _, _ := r2StubServer(t, http.StatusForbidden)
	body, contentType := chapterImageMultipart(t, smallPNG(t, 100, 100))
	req := r2Request(http.MethodPost, "/author/chapter-image-upload",
		body, user{ID: "u1", Classification: "creator"})
	req.Header.Set("Content-Type", contentType)
	rec := httptest.NewRecorder()
	s.uploadChapterImage(rec, req)
	if rec.Code != http.StatusBadGateway ||
		!strings.Contains(rec.Body.String(), "image_storage_failed") {
		t.Fatalf("upstream gagal = %d %s, want 502 image_storage_failed",
			rec.Code, rec.Body)
	}
	if strings.Contains(rec.Body.String(), r2TestSecret) ||
		strings.Contains(rec.Body.String(), "upstream detail") {
		t.Fatalf("respons 502 membocorkan detail upstream: %s", rec.Body)
	}
}

func TestR2ChapterImageUploadInvalidRejected(t *testing.T) {
	s, _, gotBody := r2StubServer(t, http.StatusOK)
	body, contentType := chapterImageMultipart(t, []byte("bukan gambar"))
	req := r2Request(http.MethodPost, "/author/chapter-image-upload",
		body, user{ID: "u1", Classification: "creator"})
	req.Header.Set("Content-Type", contentType)
	rec := httptest.NewRecorder()
	s.uploadChapterImage(rec, req)
	if rec.Code != http.StatusBadRequest ||
		!strings.Contains(rec.Body.String(), "invalid_upload") {
		t.Fatalf("bukan gambar = %d %s", rec.Code, rec.Body)
	}
	if len(*gotBody) != 0 {
		t.Fatal("gambar invalid tetap di-PUT ke R2")
	}
}

func TestChapterImageLimitCount(t *testing.T) {
	line := func(n int) string {
		return fmt.Sprintf("![gambar %d](https://media.akspenrusa.my.id/chapters/%032x.webp)", n, n)
	}
	var ten []string
	for i := 1; i <= 10; i++ {
		ten = append(ten, line(i))
	}
	body10 := "Pembuka.\n\n" + strings.Join(ten, "\n\n") + "\n\nPenutup."
	if countChapterImages(body10) != 10 || !chapterImagesWithinLimit(body10) {
		t.Fatalf("10 gambar harus lolos, hitung=%d", countChapterImages(body10))
	}
	body11 := body10 + "\n\n" + line(11)
	if countChapterImages(body11) != 11 || chapterImagesWithinLimit(body11) {
		t.Fatalf("11 gambar harus ditolak, hitung=%d", countChapterImages(body11))
	}
	// Inline (bukan baris sendiri) tetap terhitung.
	inline := "Teks " + line(1) + " sebaris."
	if countChapterImages(inline) != 1 {
		t.Fatalf("inline tidak terhitung: %d", countChapterImages(inline))
	}
	// Host lain tidak dihitung dan tidak ditolak backend
	// (bab/materi lama bergambar eksternal tidak rusak).
	external := strings.Repeat(
		"![luar](https://example.com/x.jpg)\n\n", 15) + body10
	if countChapterImages(external) != 10 ||
		!chapterImagesWithinLimit(external) {
		t.Fatalf("host lain ikut terhitung: %d", countChapterImages(external))
	}
	if countChapterImages("Tanpa gambar sama sekali.") != 0 {
		t.Fatal("body tanpa gambar terhitung")
	}
}

func TestConvertChapterImageWebP(t *testing.T) {
	// PNG besar -> WebP dalam kotak 1600x2400 dan <= 1,5MB.
	var buf bytes.Buffer
	if err := png.Encode(&buf, photoLike(2400, 1600)); err != nil {
		t.Fatal(err)
	}
	converted, ok := convertChapterImageToWebP(
		context.Background(), buf.Bytes(), ".png", 1)
	if !ok {
		t.Fatal("convert gagal")
	}
	cfg, err := webp.DecodeConfig(bytes.NewReader(converted))
	if err != nil || cfg.Width != 1600 || cfg.Height != 1066 {
		t.Fatalf("hasil %dx%d err=%v, want 1600x1066",
			cfg.Width, cfg.Height, err)
	}
	if len(converted) > maxChapterImageBytes {
		t.Fatalf("hasil %d byte > 1,5MB", len(converted))
	}
	// Animasi ditolak, bukan disimpan original.
	animated := append([]byte("RIFF\x00\x00\x00\x00WEBPVP8X"), []byte("ANIM")...)
	if _, ok := convertChapterImageToWebP(
		context.Background(), animated, ".webp", 1); ok {
		t.Fatal("webp animasi lolos convert")
	}
}

const exportImageURL = "https://media.akspenrusa.my.id/chapters/" +
	"0123456789abcdef0123456789abcdef.webp"

func TestChapterImageExportBlocks(t *testing.T) {
	body := "Paragraf pembuka.\n\n![Kucing di atap](" + exportImageURL +
		")\n\nParagraf penutup.\n\n![Luar](https://example.com/x.jpg)"
	blocks := parseExportBlocks(body, nil, false)
	var imageBlocks []exportBlock
	for _, b := range blocks {
		if b.Kind == "image" {
			imageBlocks = append(imageBlocks, b)
		}
	}
	if len(imageBlocks) != 1 || imageBlocks[0].Text != "Kucing di atap" ||
		imageBlocks[0].ImageURL != exportImageURL {
		t.Fatalf("blok image salah: %+v", blocks)
	}
	// TXT placeholder + URL, MD markdown utuh.
	txt := plainChapterBody(body, nil, false)
	if !strings.Contains(txt, "[Gambar: Kucing di atap] "+exportImageURL) {
		t.Fatalf("TXT tidak memuat placeholder+URL:\n%s", txt)
	}
	md := plainChapterBody(body, nil, true)
	if !strings.Contains(md, "![Kucing di atap]("+exportImageURL+")") {
		t.Fatalf("MD tidak memuat markdown gambar:\n%s", md)
	}
	// EPUB/HTML <img> + figcaption.
	htmlOut := exportBlocksHTML(blocks)
	if !strings.Contains(htmlOut, `<img src="`+exportImageURL+`"`) ||
		!strings.Contains(htmlOut, "<figcaption") ||
		!strings.Contains(htmlOut, "Kucing di atap") {
		t.Fatalf("HTML export salah:\n%s", htmlOut)
	}
	if strings.Contains(htmlOut, "example.com") {
		t.Fatalf("HTML export hotlink host luar:\n%s", htmlOut)
	}
}

func exportTestJPEG(t *testing.T) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, photoLike(400, 600),
		&jpeg.Options{Quality: 82}); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestChapterImageExportPDFDOCXEmbedAndPlaceholder(t *testing.T) {
	jpegData := exportTestJPEG(t)
	embedded := []exportChapterData{{Heading: "Bab 1", Blocks: []exportBlock{
		{Kind: "paragraph", Text: "Pembuka."},
		{Kind: "image", Text: "Kucing di atap", ImageURL: exportImageURL,
			ImageJPEG: jpegData, ImageW: 400, ImageH: 600},
	}}}
	pdf := buildManuscriptPDF("Judul", "Penulis", embedded)
	if !bytes.Contains(pdf, []byte("/Subtype /Image")) ||
		!bytes.Contains(pdf, []byte("/DCTDecode")) ||
		!bytes.Contains(pdf, jpegData) {
		t.Fatal("PDF tidak menyematkan JPEG gambar bab")
	}
	docx, err := buildManuscriptDOCX("Judul", "Penulis", embedded)
	if err != nil {
		t.Fatal(err)
	}
	files := unzipToMap(t, docx)
	if !bytes.Equal(files["word/media/image1.jpg"], jpegData) {
		t.Fatalf("DOCX media salah: %v", keysOf(files))
	}
	if !strings.Contains(string(files["word/document.xml"]), "r:embed=") ||
		!strings.Contains(string(files["word/_rels/document.xml.rels"]),
			"media/image1.jpg") {
		t.Fatal("DOCX relasi gambar tidak lengkap")
	}

	// Tanpa data JPEG (fetch gagal): placeholder teks.
	placeholder := []exportChapterData{{Heading: "Bab 1", Blocks: []exportBlock{
		{Kind: "image", Text: "Kucing di atap", ImageURL: exportImageURL},
	}}}
	pdf = buildManuscriptPDF("Judul", "Penulis", placeholder)
	if !bytes.Contains(pdf, []byte("[Gambar:")) ||
		bytes.Contains(pdf, []byte("/Subtype /Image")) {
		t.Fatal("PDF placeholder salah")
	}
	docx, err = buildManuscriptDOCX("Judul", "Penulis", placeholder)
	if err != nil {
		t.Fatal(err)
	}
	files = unzipToMap(t, docx)
	if !strings.Contains(string(files["word/document.xml"]),
		"[Gambar: Kucing di atap]") {
		t.Fatal("DOCX placeholder salah")
	}
	if _, ok := files["word/media/image1.jpg"]; ok {
		t.Fatal("DOCX placeholder tetap menyematkan media")
	}
}

func unzipToMap(t *testing.T, data []byte) map[string][]byte {
	t.Helper()
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		t.Fatal(err)
	}
	out := map[string][]byte{}
	for _, f := range zr.File {
		rc, err := f.Open()
		if err != nil {
			t.Fatal(err)
		}
		content, err := io.ReadAll(rc)
		_ = rc.Close()
		if err != nil {
			t.Fatal(err)
		}
		out[f.Name] = content
	}
	return out
}

func keysOf(m map[string][]byte) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	return out
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) {
	return f(r)
}

func TestAttachExportChapterImagesFetchGuard(t *testing.T) {
	s := r2TestServer()
	// WebP asli kecil untuk disajikan stub.
	webpData, ok := convertChapterImageToWebP(context.Background(),
		smallPNG(t, 200, 300), ".png", 1)
	if !ok {
		t.Fatal("convert stub gagal")
	}
	var fetched []string
	s.exportImageClientOverride = &http.Client{Transport: roundTripFunc(
		func(r *http.Request) (*http.Response, error) {
			fetched = append(fetched, r.URL.String())
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     make(http.Header),
				Body:       io.NopCloser(bytes.NewReader(webpData)),
			}, nil
		})}
	chapters := []exportChapterData{{Heading: "Bab 1", Blocks: []exportBlock{
		{Kind: "image", Text: "Kita", ImageURL: exportImageURL},
		{Kind: "image", Text: "Luar", ImageURL: "https://example.com/x.webp"},
		{Kind: "image", Text: "Metadata",
			ImageURL: "https://169.254.169.254/chapters/" +
				"0123456789abcdef0123456789abcdef.webp"},
	}}}
	s.attachExportChapterImages(context.Background(), chapters)
	if len(fetched) != 1 || fetched[0] != exportImageURL {
		t.Fatalf("fetch tidak terbatas host media: %v", fetched)
	}
	blocks := chapters[0].Blocks
	if len(blocks[0].ImageJPEG) == 0 || blocks[0].ImageW != 200 ||
		blocks[0].ImageH != 300 {
		t.Fatalf("gambar media tidak tersemat: %+v", blocks[0])
	}
	if len(blocks[1].ImageJPEG) != 0 || len(blocks[2].ImageJPEG) != 0 {
		t.Fatal("gambar host luar ikut tersemat")
	}
}

func TestChapterImageWidthPctTitle(t *testing.T) {
	for title, want := range map[string]int{
		"": 85, "65%": 65, "10%": 10, "100%": 100,
		"9%": 85, "101%": 85, "besar": 85, "65": 85, "%": 85,
	} {
		if got := chapterImageWidthPct(title); got != want {
			t.Fatalf("title %q = %d, want %d", title, got, want)
		}
	}
	// Title persen tetap terhitung batas 10; title tidak
	// sah pun terhitung (tidak bisa jadi celah).
	sized := "![a](" + exportImageURL + ` "40%")`
	if countChapterImages(sized) != 1 {
		t.Fatal("gambar bertitle persen tidak terhitung")
	}
	invalid := "![a](" + exportImageURL + ` "150%")`
	if countChapterImages(invalid) != 1 {
		t.Fatal("gambar bertitle tidak sah tidak terhitung")
	}

	body := "Pembuka.\n\n![Kecil](" + exportImageURL + " \"40%\")\n\n" +
		"![Bawaan](" + exportImageURL + ")"
	blocks := parseExportBlocks(body, nil, false)
	var images []exportBlock
	for _, b := range blocks {
		if b.Kind == "image" {
			images = append(images, b)
		}
	}
	if len(images) != 2 || images[0].ImageWidthPct != 40 ||
		images[0].ImageTitle != "40%" || images[1].ImageWidthPct != 85 {
		t.Fatalf("parse ukuran salah: %+v", images)
	}
	// MD mempertahankan markdown apa adanya termasuk title.
	md := plainChapterBody(body, nil, true)
	if !strings.Contains(md, `![Kecil](`+exportImageURL+` "40%")`) ||
		!strings.Contains(md, "![Bawaan]("+exportImageURL+")") {
		t.Fatalf("MD ukuran tidak dipertahankan:\n%s", md)
	}
	// HTML/EPUB width persen persis.
	htmlOut := exportBlocksHTML(blocks)
	if !strings.Contains(htmlOut, "width:40%") ||
		!strings.Contains(htmlOut, "width:85%") {
		t.Fatalf("HTML width persen salah:\n%s", htmlOut)
	}
	// PDF: lebar 40% dari lebar konten 483pt = 193.2pt.
	jpegData := exportTestJPEG(t)
	pdf := buildManuscriptPDF("Judul", "Penulis",
		[]exportChapterData{{Heading: "Bab 1", Blocks: []exportBlock{
			{Kind: "image", Text: "Kecil", ImageURL: exportImageURL,
				ImageWidthPct: 40, ImageJPEG: jpegData,
				ImageW: 400, ImageH: 600},
		}}})
	if !bytes.Contains(pdf, []byte("q 193.2 0 0 289.8")) {
		t.Fatal("PDF lebar gambar bukan 40% lebar teks")
	}
	// DOCX: extent cx 40% dari 5731110 EMU = 2292444.
	docx, err := buildManuscriptDOCX("Judul", "Penulis",
		[]exportChapterData{{Heading: "Bab 1", Blocks: []exportBlock{
			{Kind: "image", Text: "Kecil", ImageURL: exportImageURL,
				ImageWidthPct: 40, ImageJPEG: jpegData,
				ImageW: 400, ImageH: 600},
		}}})
	if err != nil {
		t.Fatal(err)
	}
	files := unzipToMap(t, docx)
	if !strings.Contains(string(files["word/document.xml"]),
		`<wp:extent cx="2292444"`) {
		t.Fatal("DOCX lebar gambar bukan 40% lebar teks")
	}
}
