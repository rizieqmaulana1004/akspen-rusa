package app

// Gambar di dalam bab AKSPEN -> Cloudflare R2.
//
// Penulis mengunggah gambar sisipan bab lewat
// POST /author/chapter-image-upload; server men-sanitasi +
// mengonversi wajib ke WebP terkompres (maks 1600x2400 q82,
// hasil akhir <= 1,5MB) lalu PUT ke bucket R2 dengan SigV4
// manual (tanpa SDK). URL publiknya
// <public_base_url>/chapters/<32hex>.webp dan disisipkan ke
// body bab sebagai baris markdown ![keterangan](url).
// Maksimal 10 gambar host media kita per bab, ditegakkan
// server di semua jalur simpan body bab.
//
// Konfigurasi (account id, bucket, domain publik, access key,
// secret key) diisi Super User sendiri di panel admin dan
// disimpan di akspen_settings key "r2"; kedua key terenkripsi
// at-rest dengan encryptAIStoredKey slot "r2-access" /
// "r2-secret" (akspen_ai_security.go). Key tidak pernah
// dikembalikan API atau ditulis ke log. Belum terkonfigurasi
// lengkap = unggahan ditolak 503 image_storage_not_configured;
// tidak ada fallback simpan lokal diam-diam.
//
// Registry kuota memakai akspen_uploads yang sama dengan
// unggahan lokal: subdir "chapters", name "<32hex>.webp",
// path = URL publik penuh. cleanupOrphanUploads mengecualikan
// semua baris ber-path URL media (objeknya di R2, bukan
// berkas lokal; baris registry adalah buku kuota dan tidak
// boleh dihapus cleanup lokal), jadi kuota per user/global
// tetap menghitungnya. Gambar permukaan lain (cover/avatar/
// banner/materi/hero/pengumuman) menyusul ke R2 di
// akspen_r2_images.go + migrasi akspen_r2_migrate.go.

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"image"
	"image/jpeg"
	"io"
	"log"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	r2DefaultBucket       = "akspen"
	r2DefaultPublicBase   = "https://media.akspenrusa.my.id"
	r2MediaHost           = "media.akspenrusa.my.id"
	maxChapterImageInput  = 8 << 20   // 8MB masukan mentah
	maxChapterImageBytes  = 1_500_000 // hasil WebP akhir <= 1,5MB
	maxChapterImages      = 10        // blok gambar per bab
	r2CacheControl        = "public, max-age=31536000, immutable"
	chapterImageSubdir    = "chapters"
	exportImageMaxBytes   = 2 << 20
	exportImageMaxTotal   = 24 << 20
	exportImageMaxCount   = 60
	exportImageFetchLimit = 40 * time.Second
)

var (
	r2AccountIDRe = regexp.MustCompile(`^[0-9a-f]{32}$`)
	r2BucketRe    = regexp.MustCompile(`^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$`)
	r2AccessKeyRe = regexp.MustCompile(`^[A-Za-z0-9_-]+$`)
	// chapterImageRe: gambar bab host media kita di body,
	// di mana pun posisinya (bukan hanya baris sendiri),
	// supaya batas 10 tidak bisa dilewati inline. Title
	// markdown opsional adalah ukuran persen manual
	// ("65%", 10-100); title apa pun tetap terhitung
	// supaya batas tidak bisa dilewati title tidak sah.
	chapterImageRe = regexp.MustCompile(
		`!\[[^\]]*\]\(https://media\.akspenrusa\.my\.id/chapters/[a-f0-9]{32}\.webp(?:\s+"[^"]*")?\)`)
	// chapterImageLineRe: satu baris blok gambar utuh
	// (untuk parse export): ![keterangan](url-media "65%").
	chapterImageLineRe = regexp.MustCompile(
		`^!\[([^\]]*)\]\((https://media\.akspenrusa\.my\.id/chapters/[a-f0-9]{32}\.webp)(?:\s+"([^"]*)")?\)$`)
	chapterImageURLRe = regexp.MustCompile(
		`^https://media\.akspenrusa\.my\.id/chapters/[a-f0-9]{32}\.webp$`)
)

var errInvalidR2Config = errors.New("invalid r2 config")

// akspenR2StoredConfig: bentuk tersimpan di akspen_settings
// key "r2". AccessKeyID/SecretAccessKey berbentuk enc:v1:...
// (atau plaintext lama sebelum enkripsi, diteruskan baca dan
// ditulis ulang terenkripsi saat simpan berikutnya).
type akspenR2StoredConfig struct {
	AccountID       string `json:"account_id"`
	Bucket          string `json:"bucket"`
	PublicBaseURL   string `json:"public_base_url"`
	AccessKeyID     string `json:"access_key_id,omitempty"`
	SecretAccessKey string `json:"secret_access_key,omitempty"`
}

// akspenR2ConfigBody: body PUT panel admin. Key kosong =
// pertahankan yang tersimpan; clear_keys true = hapus kedua
// key (field key diabaikan).
type akspenR2ConfigBody struct {
	AccountID       string `json:"account_id"`
	Bucket          string `json:"bucket"`
	PublicBaseURL   string `json:"public_base_url"`
	AccessKeyID     string `json:"access_key_id"`
	SecretAccessKey string `json:"secret_access_key"`
	ClearKeys       bool   `json:"clear_keys,omitempty"`
}

// r2EffectiveConfig: konfigurasi siap pakai, key sudah
// terdekripsi. Hanya hidup di memori request.
type r2EffectiveConfig struct {
	AccountID       string
	Bucket          string
	PublicBaseURL   string
	AccessKeyID     string
	SecretAccessKey string
}

func (c r2EffectiveConfig) configured() bool {
	return r2AccountIDRe.MatchString(c.AccountID) &&
		validR2Bucket(c.Bucket) &&
		validR2PublicBaseURL(c.PublicBaseURL) &&
		c.AccessKeyID != "" && c.SecretAccessKey != ""
}

func validR2Bucket(bucket string) bool {
	if !r2BucketRe.MatchString(bucket) ||
		strings.Contains(bucket, "..") ||
		strings.Contains(bucket, ".-") ||
		strings.Contains(bucket, "-.") {
		return false
	}
	// Nama mirip alamat IP ditolak aturan S3/R2.
	numeric := true
	for _, r := range bucket {
		if (r < '0' || r > '9') && r != '.' {
			numeric = false
			break
		}
	}
	return !numeric
}

// validR2PublicBaseURL: https saja, host publik, tanpa
// path/query/fragment/userinfo. "/" tunggal di ujung boleh
// (dinormalkan hilang saat simpan).
func validR2PublicBaseURL(raw string) bool {
	if raw == "" || raw != strings.TrimSpace(raw) ||
		strings.ContainsAny(raw, " \t\r\n\\") {
		return false
	}
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.Host == "" ||
		u.User != nil || u.Opaque != "" || u.RawQuery != "" ||
		u.Fragment != "" || (u.Path != "" && u.Path != "/") {
		return false
	}
	// Host publik saja (localhost/IP privat/metadata ditolak),
	// pola yang sama dengan base URL provider AI.
	return validAIBaseURL(raw)
}

func normalizeR2PublicBaseURL(raw string) string {
	raw = strings.TrimSpace(raw)
	raw = strings.TrimSuffix(raw, "/")
	// Hanya bentuk yang sudah sah yang dinormalkan (host
	// huruf kecil); bentuk tidak sah diteruskan apa adanya
	// supaya validR2PublicBaseURL menolaknya — normalisasi
	// tidak boleh diam-diam memperbaiki http/path/query.
	if u, err := url.Parse(raw); err == nil && u.Scheme == "https" &&
		u.Host != "" && u.User == nil && u.Opaque == "" &&
		u.RawQuery == "" && u.Fragment == "" && u.Path == "" {
		return "https://" + strings.ToLower(u.Host)
	}
	return raw
}

func validR2KeyMaterial(accessKey, secretKey string) bool {
	if len(accessKey) > 256 || len(secretKey) > 256 {
		return false
	}
	if accessKey != "" && !r2AccessKeyRe.MatchString(accessKey) {
		return false
	}
	// Secret hanya masuk HMAC, tapi tetap batasi ke ASCII
	// tercetak tanpa spasi supaya tidak ada karakter kontrol
	// yang ikut tersimpan.
	for _, r := range secretKey {
		if r < 0x21 || r > 0x7e {
			return false
		}
	}
	if strings.HasPrefix(accessKey, aiStoredKeyPrefix) ||
		strings.HasPrefix(secretKey, aiStoredKeyPrefix) {
		return false
	}
	return true
}

// buildR2ConfigForStorage memvalidasi body PUT, menerapkan
// default bucket/domain, mempertahankan key lama bila field
// kosong (atau menghapusnya bila clear_keys), lalu
// mengenkripsi kedua key. errInvalidR2Config = 400; error
// lain (gagal enkripsi) = gagal simpan, tidak pernah jatuh
// ke plaintext.
func (s *server) buildR2ConfigForStorage(
	body akspenR2ConfigBody, saved akspenR2StoredConfig,
) (akspenR2StoredConfig, error) {
	accountID := strings.ToLower(strings.TrimSpace(body.AccountID))
	bucket := strings.TrimSpace(body.Bucket)
	if bucket == "" {
		bucket = r2DefaultBucket
	}
	publicBase := normalizeR2PublicBaseURL(body.PublicBaseURL)
	if publicBase == "" {
		publicBase = r2DefaultPublicBase
	}
	accessKey := strings.TrimSpace(body.AccessKeyID)
	secretKey := strings.TrimSpace(body.SecretAccessKey)
	if (accountID != "" && !r2AccountIDRe.MatchString(accountID)) ||
		!validR2Bucket(bucket) ||
		!validR2PublicBaseURL(publicBase) ||
		!validR2KeyMaterial(accessKey, secretKey) {
		return akspenR2StoredConfig{}, errInvalidR2Config
	}
	if body.ClearKeys {
		accessKey, secretKey = "", ""
	} else {
		if accessKey == "" {
			accessKey = saved.AccessKeyID
		}
		if secretKey == "" {
			secretKey = saved.SecretAccessKey
		}
	}
	// Key lama yang dipertahankan bisa berbentuk enc:v1:
	// (diteruskan apa adanya oleh encryptAIStoredKey) atau
	// plaintext lama (dienkripsi sekarang).
	encAccess, err := s.encryptAIStoredKey("r2-access", accessKey)
	if err != nil {
		return akspenR2StoredConfig{}, err
	}
	encSecret, err := s.encryptAIStoredKey("r2-secret", secretKey)
	if err != nil {
		return akspenR2StoredConfig{}, err
	}
	return akspenR2StoredConfig{
		AccountID:       accountID,
		Bucket:          bucket,
		PublicBaseURL:   publicBase,
		AccessKeyID:     encAccess,
		SecretAccessKey: encSecret,
	}, nil
}

// effectiveR2ConfigFromSaved menurunkan konfigurasi siap
// pakai dari bentuk tersimpan (default bucket/domain, key
// terdekripsi per slot; ciphertext tak terbaca = kosong =
// belum terkonfigurasi, bukan ciphertext dipakai sebagai key).
func (s *server) effectiveR2ConfigFromSaved(
	saved akspenR2StoredConfig) r2EffectiveConfig {
	cfg := r2EffectiveConfig{
		AccountID:     strings.ToLower(strings.TrimSpace(saved.AccountID)),
		Bucket:        strings.TrimSpace(saved.Bucket),
		PublicBaseURL: normalizeR2PublicBaseURL(saved.PublicBaseURL),
		AccessKeyID:   s.decryptAIStoredKey("r2-access", saved.AccessKeyID),
		SecretAccessKey: s.decryptAIStoredKey(
			"r2-secret", saved.SecretAccessKey),
	}
	if cfg.Bucket == "" {
		cfg.Bucket = r2DefaultBucket
	}
	if cfg.PublicBaseURL == "" {
		cfg.PublicBaseURL = r2DefaultPublicBase
	}
	return cfg
}

// r2ConfigAdminResponse: bentuk GET panel. Key tidak pernah
// ikut, hanya *_configured.
func (s *server) r2ConfigAdminResponse(
	saved akspenR2StoredConfig) map[string]any {
	cfg := s.effectiveR2ConfigFromSaved(saved)
	return map[string]any{
		"account_id":            cfg.AccountID,
		"bucket":                cfg.Bucket,
		"public_base_url":       cfg.PublicBaseURL,
		"access_key_configured": cfg.AccessKeyID != "",
		"secret_key_configured": cfg.SecretAccessKey != "",
		"configured":            cfg.configured(),
	}
}

func (s *server) loadR2StoredConfig(
	ctx context.Context) (akspenR2StoredConfig, error) {
	var saved akspenR2StoredConfig
	if s.pool == nil {
		return saved, nil
	}
	err := s.akspenSetting(ctx, "r2", &saved)
	return saved, err
}

func (s *server) effectiveR2Config(ctx context.Context) r2EffectiveConfig {
	if s.r2ConfigOverride != nil {
		return *s.r2ConfigOverride
	}
	saved, err := s.loadR2StoredConfig(ctx)
	if err != nil {
		// DB sesaat gagal: anggap belum terkonfigurasi
		// (unggahan 503), jangan menebak konfigurasi.
		return r2EffectiveConfig{
			Bucket: r2DefaultBucket, PublicBaseURL: r2DefaultPublicBase}
	}
	return s.effectiveR2ConfigFromSaved(saved)
}

// GET /admin/akspen-r2-config — Super User saja; key tidak tampil.
func (s *server) adminGetAkspenR2Config(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if u.Classification != "super_admin" {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	saved, err := s.loadR2StoredConfig(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, s.r2ConfigAdminResponse(saved))
}

// PUT /admin/akspen-r2-config — Super User saja.
func (s *server) adminPutAkspenR2Config(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if u.Classification != "super_admin" {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	var body akspenR2ConfigBody
	if !decodeStrict(w, r, &body, 16384, false) {
		return
	}
	if s.pool == nil {
		s.serverError(w, errors.New("r2 config store unavailable"))
		return
	}
	saved, err := s.loadR2StoredConfig(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	stored, err := s.buildR2ConfigForStorage(body, saved)
	if errors.Is(err, errInvalidR2Config) {
		writeError(w, http.StatusBadRequest, "invalid_r2_config")
		return
	}
	if err != nil {
		// Gagal enkripsi = gagal simpan.
		s.serverError(w, err)
		return
	}
	if err := s.putAkspenSetting(r.Context(), "r2", stored); err != nil {
		s.serverError(w, err)
		return
	}
	s.adminGetAkspenR2Config(w, r)
}

// --- Batas gambar per bab --------------------------------------------

// countChapterImages menghitung gambar bab host media kita
// di body. Gambar markdown host lain TIDAK dihitung dan
// tidak ditolak backend: isi materi lama memang mengizinkan
// gambar eksternal (validAkspenImageURL) dan body bab tidak
// pernah divalidasi gambarnya, jadi menolak host lain bisa
// merusak bab lama saat autosave. Frontend hanya merender
// host media kita sebagai blok gambar.
func countChapterImages(body string) int {
	return len(chapterImageRe.FindAllStringIndex(body, -1))
}

// chapterImageWidthPct membaca ukuran dari title markdown
// gambar bab: "65%" (10-100). Tanpa title / title tidak sah
// = 85% (bawaan).
func chapterImageWidthPct(title string) int {
	title = strings.TrimSpace(title)
	if !strings.HasSuffix(title, "%") {
		return 85
	}
	n, err := strconv.Atoi(strings.TrimSuffix(title, "%"))
	if err != nil || n < 10 || n > 100 {
		return 85
	}
	return n
}

func chapterImagesWithinLimit(body string) bool {
	return countChapterImages(body) <= maxChapterImages
}

// --- Konversi WebP wajib ----------------------------------------------

// convertChapterImageToWebP mengonversi gambar hasil sanitasi
// menjadi WebP maks 1600x2400 q82 (spec "chapters" di
// webpSpecs) dan menurunkan kualitas/ukuran bertahap sampai
// hasil <= 1,5MB. ok=false (animasi, piksel raksasa, decode
// rusak, hasil tetap terlalu besar) berarti unggahan ditolak;
// original tidak pernah disimpan sebagai fallback.
func convertChapterImageToWebP(ctx context.Context, data []byte,
	ext string, orientation int) ([]byte, bool) {
	spec := webpSpecs[chapterImageSubdir]
	if ext == ".webp" && bytes.Contains(data, []byte("ANIM")) {
		return nil, false
	}
	cfg, _, err := decodeImageConfig(data, ext)
	if err != nil || !imageDimensionsOK(cfg.Width, cfg.Height) ||
		int64(cfg.Width)*int64(cfg.Height) > maxConvertPixels {
		return nil, false
	}
	if !acquireConvert(ctx) {
		return nil, false
	}
	defer releaseConvert()
	img, err := decodeImage(data, ext)
	if err != nil {
		return nil, false
	}
	if orientation > 1 {
		img = applyOrientation(img, orientation)
	}
	// Tangga penurunan: kualitas dulu di ukuran penuh, lalu
	// kotak makin kecil. Langkah terakhir 480x720 q30 praktis
	// selalu jauh di bawah 1,5MB.
	steps := [][3]int{
		{spec.mainMaxW, spec.mainMaxH, spec.quality},
		{spec.mainMaxW, spec.mainMaxH, 70},
		{spec.mainMaxW, spec.mainMaxH, 58},
		{1280, 1920, 58},
		{1280, 1920, 46},
		{1024, 1536, 46},
		{1024, 1536, 36},
		{800, 1200, 36},
		{640, 960, 30},
		{480, 720, 30},
	}
	type dims struct{ w, h int }
	cache := map[dims]*image.NRGBA{}
	for _, step := range steps {
		key := dims{step[0], step[1]}
		small, ok := cache[key]
		if !ok {
			small = resizeFit(img, step[0], step[1])
			cache[key] = small
		}
		encoded, ok := encodeWebP(small, step[2])
		if !ok {
			return nil, false
		}
		if len(encoded) <= maxChapterImageBytes {
			return encoded, true
		}
	}
	return nil, false
}

// --- SigV4 manual untuk R2 (S3 API, region "auto") ----------------------

func hmacSHA256(key []byte, data string) []byte {
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte(data))
	return mac.Sum(nil)
}

// signR2Request menandatangani request PUT objek R2:
// header cache-control, content-type, host,
// x-amz-content-sha256, x-amz-date ikut ditandatangani,
// payload hash asli (bukan UNSIGNED-PAYLOAD). Secret hanya
// masuk turunan HMAC, tidak pernah masuk header/log.
func signR2Request(req *http.Request, accessKey, secretKey string,
	payload []byte, now time.Time) {
	now = now.UTC()
	amzDate := now.Format("20060102T150405Z")
	dateStamp := now.Format("20060102")
	payloadHash := hex.EncodeToString(sha256sum(payload))
	req.Header.Set("X-Amz-Date", amzDate)
	req.Header.Set("X-Amz-Content-Sha256", payloadHash)

	host := req.Host
	if host == "" {
		host = req.URL.Host
	}
	signed := map[string]string{
		"cache-control":        req.Header.Get("Cache-Control"),
		"content-type":         req.Header.Get("Content-Type"),
		"host":                 host,
		"x-amz-content-sha256": payloadHash,
		"x-amz-date":           amzDate,
	}
	names := make([]string, 0, len(signed))
	for name := range signed {
		names = append(names, name)
	}
	sort.Strings(names)
	var canonicalHeaders strings.Builder
	for _, name := range names {
		canonicalHeaders.WriteString(name)
		canonicalHeaders.WriteString(":")
		canonicalHeaders.WriteString(strings.TrimSpace(signed[name]))
		canonicalHeaders.WriteString("\n")
	}
	signedHeaders := strings.Join(names, ";")
	canonicalRequest := strings.Join([]string{
		req.Method,
		req.URL.EscapedPath(),
		"", // canonical query string kosong
		canonicalHeaders.String(),
		signedHeaders,
		payloadHash,
	}, "\n")
	scope := dateStamp + "/auto/s3/aws4_request"
	stringToSign := strings.Join([]string{
		"AWS4-HMAC-SHA256",
		amzDate,
		scope,
		hex.EncodeToString(sha256sum([]byte(canonicalRequest))),
	}, "\n")
	kDate := hmacSHA256([]byte("AWS4"+secretKey), dateStamp)
	kRegion := hmacSHA256(kDate, "auto")
	kService := hmacSHA256(kRegion, "s3")
	kSigning := hmacSHA256(kService, "aws4_request")
	signature := hex.EncodeToString(hmacSHA256(kSigning, stringToSign))
	req.Header.Set("Authorization",
		"AWS4-HMAC-SHA256 Credential="+accessKey+"/"+scope+
			", SignedHeaders="+signedHeaders+
			", Signature="+signature)
}

// r2UpstreamError: penolakan R2 dengan kode S3 aman tampil
// (AccessDenied, NoSuchBucket, InvalidAccessKeyId, dst).
type r2UpstreamError struct {
	status int
	code   string
}

func (e *r2UpstreamError) Error() string {
	return "r2 upstream rejected upload: " + e.code
}

var r2ErrorCodeRe = regexp.MustCompile(`<Code>([A-Za-z0-9_.-]{1,64})</Code>`)

func r2UpstreamErrorCode(body []byte) string {
	if m := r2ErrorCodeRe.FindSubmatch(body); m != nil {
		return string(m[1])
	}
	return "Unknown"
}

// r2FailureReason: alasan gagal migrasi yang aman ditampilkan
// panel admin (tanpa path/secret).
func r2FailureReason(err error) string {
	var up *r2UpstreamError
	if errors.As(err, &up) {
		return "r2_" + strings.ToLower(up.code)
	}
	return "migration_failed"
}

func sha256sum(data []byte) []byte {
	sum := sha256.Sum256(data)
	return sum[:]
}

// putR2ChapterImage PUT satu objek WebP gambar bab ke
// https://<account_id>.r2.cloudflarestorage.com/<bucket>/chapters/<name>.
func (s *server) putR2ChapterImage(ctx context.Context,
	cfg r2EffectiveConfig, name string, data []byte) error {
	return s.putR2Object(ctx, cfg, chapterImageSubdir, name, data)
}

// putR2ObjectURL PUT satu objek gambar ke URL objek R2 yang
// sudah tersusun (putR2Object, akspen_r2_images.go, untuk
// semua subdir gambar). Content-Type mengikuti ekstensi nama
// (unggahan baru selalu image/webp; salinan migrasi gambar
// lama bisa jpg/png). Error upstream dikembalikan generik;
// pemanggil menjawab 502 tanpa detail/secret.
func (s *server) putR2ObjectURL(ctx context.Context,
	cfg r2EffectiveConfig, objectURL, name string, data []byte) error {
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPut,
		objectURL, bytes.NewReader(data))
	if err != nil {
		return errors.New("r2 request invalid")
	}
	contentType := http.DetectContentType(data)
	switch {
	case strings.HasSuffix(name, ".webp"):
		contentType = "image/webp"
	case strings.HasSuffix(name, ".jpg"):
		contentType = "image/jpeg"
	case strings.HasSuffix(name, ".png"):
		contentType = "image/png"
	}
	req.Header.Set("Content-Type", contentType)
	req.Header.Set("Cache-Control", r2CacheControl)
	req.ContentLength = int64(len(data))
	signR2Request(req, cfg.AccessKeyID, cfg.SecretAccessKey, data, time.Now())
	client := s.r2ClientOverride
	if client == nil {
		client = &http.Client{
			Timeout: 30 * time.Second,
			CheckRedirect: func(*http.Request, []*http.Request) error {
				return errors.New("r2 redirect blocked")
			},
		}
	}
	resp, err := client.Do(req)
	if err != nil {
		return errors.New("r2 upstream unreachable")
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		// Hanya kode error S3 + status yang dilog/dikembalikan
		// (mis. AccessDenied = token read-only); body mentah
		// dan secret tidak pernah ikut.
		code := r2UpstreamErrorCode(body)
		log.Printf("akspen-r2: PUT ditolak status=%d code=%s",
			resp.StatusCode, code)
		return &r2UpstreamError{status: resp.StatusCode, code: code}
	}
	return nil
}

// uploadChapterImage: POST /author/chapter-image-upload —
// multipart field "image", maks 8MB jpg/png/webp, hasil wajib
// WebP <= 1,5MB di R2. Belum terkonfigurasi = 503, tidak ada
// fallback lokal.
func (s *server) uploadChapterImage(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	cfg := s.effectiveR2Config(r.Context())
	if !cfg.configured() {
		writeError(w, http.StatusServiceUnavailable,
			"image_storage_not_configured")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxChapterImageInput+(1<<20))
	if err := r.ParseMultipartForm(1 << 20); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_upload")
		return
	}
	defer func() { _ = r.MultipartForm.RemoveAll() }()
	file, _, err := r.FormFile("image")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_upload")
		return
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, maxChapterImageInput+1))
	if err != nil || len(data) == 0 {
		writeError(w, http.StatusBadRequest, "invalid_upload")
		return
	}
	if len(data) > maxChapterImageInput {
		writeError(w, http.StatusRequestEntityTooLarge,
			"chapter_image_too_large")
		return
	}
	ext, ok := coverTypes[http.DetectContentType(data)]
	if !ok {
		writeError(w, http.StatusBadRequest, "invalid_upload")
		return
	}
	orientation := 1
	if ext == ".jpg" {
		orientation = jpegOrientation(data)
	}
	data, ok = sanitizeImage(data, ext)
	if !ok {
		writeError(w, http.StatusBadRequest, "invalid_upload")
		return
	}
	converted, ok := convertChapterImageToWebP(
		r.Context(), data, ext, orientation)
	if !ok {
		writeError(w, http.StatusBadRequest, "invalid_upload")
		return
	}
	// Kuota registry yang sama dengan unggahan lokal
	// (per user + global, akspen_uploads.go).
	s.cleanupOrphanUploads(r.Context())
	if !s.checkUploadQuota(r.Context(), u.ID, int64(len(converted))) {
		writeError(w, http.StatusRequestEntityTooLarge,
			"upload_quota_exceeded")
		return
	}
	random := make([]byte, 16)
	if _, err := rand.Read(random); err != nil {
		s.serverError(w, err)
		return
	}
	name := hex.EncodeToString(random) + ".webp"
	if err := s.putR2ChapterImage(r.Context(), cfg, name, converted); err != nil {
		writeError(w, http.StatusBadGateway, "image_storage_failed")
		return
	}
	imageURL := cfg.PublicBaseURL + "/chapters/" + name
	// Catat ke registry kuota: path = URL publik penuh.
	// Cleanup yatim lokal mengecualikan subdir chapters,
	// jadi baris ini tidak pernah dihapus cleanup dan objek
	// R2 tidak pernah disentuh jalur lokal.
	s.registerUploadRecord(r.Context(), u.ID, chapterImageSubdir,
		name, imageURL, int64(len(converted)))
	writeJSON(w, http.StatusCreated, map[string]any{"image_url": imageURL})
}

// --- Fetch gambar bab untuk export PDF/DOCX ------------------------------

// attachExportChapterImages mengambil gambar blok image
// (hanya URL persis https://media.akspenrusa.my.id/chapters/
// <32hex>.webp) dan menyematkannya sebagai JPEG ke blok
// untuk export PDF/DOCX. Host lain tidak pernah di-fetch
// (anti-SSRF: URL di body bab adalah masukan penulis).
// Gagal ambil/decode = blok tetap tanpa data dan renderer
// menampilkan placeholder [Gambar: keterangan] + URL.
// Anggaran total dibatasi jumlah, byte, dan waktu supaya
// export novel panjang tidak menggantung.
func (s *server) attachExportChapterImages(ctx context.Context,
	chapters []exportChapterData) {
	urls := []string{}
	seen := map[string]bool{}
	for _, ch := range chapters {
		for _, b := range ch.Blocks {
			if b.Kind == "image" && chapterImageURLRe.MatchString(b.ImageURL) &&
				!seen[b.ImageURL] {
				seen[b.ImageURL] = true
				urls = append(urls, b.ImageURL)
			}
		}
	}
	if len(urls) == 0 {
		return
	}
	if len(urls) > exportImageMaxCount {
		urls = urls[:exportImageMaxCount]
	}
	ctx, cancel := context.WithTimeout(ctx, exportImageFetchLimit)
	defer cancel()
	type result struct {
		url  string
		jpeg []byte
		w, h int
	}
	results := make(chan result, len(urls))
	sem := make(chan struct{}, 4)
	var wg sync.WaitGroup
	var totalMu sync.Mutex
	var totalBytes int64
	for _, imageURL := range urls {
		wg.Add(1)
		go func(imageURL string) {
			defer wg.Done()
			select {
			case sem <- struct{}{}:
				defer func() { <-sem }()
			case <-ctx.Done():
				return
			}
			jpegData, w, h, ok := s.fetchExportChapterImage(ctx, imageURL)
			if !ok {
				return
			}
			totalMu.Lock()
			if totalBytes+int64(len(jpegData)) > exportImageMaxTotal {
				totalMu.Unlock()
				return
			}
			totalBytes += int64(len(jpegData))
			totalMu.Unlock()
			results <- result{url: imageURL, jpeg: jpegData, w: w, h: h}
		}(imageURL)
	}
	wg.Wait()
	close(results)
	byURL := map[string]result{}
	for res := range results {
		byURL[res.url] = res
	}
	for i := range chapters {
		for j := range chapters[i].Blocks {
			b := &chapters[i].Blocks[j]
			if res, ok := byURL[b.ImageURL]; ok && b.Kind == "image" {
				b.ImageJPEG = res.jpeg
				b.ImageW = res.w
				b.ImageH = res.h
			}
		}
	}
}

func (s *server) fetchExportChapterImage(ctx context.Context,
	imageURL string) ([]byte, int, int, bool) {
	if !chapterImageURLRe.MatchString(imageURL) {
		return nil, 0, 0, false
	}
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, imageURL, nil)
	if err != nil {
		return nil, 0, 0, false
	}
	client := s.exportImageClientOverride
	if client == nil {
		// Dialer anti-SSRF yang sama dengan provider AI:
		// resolve divalidasi publik + IP di-pin. Redirect
		// hanya ke host media yang sama.
		client = &http.Client{
			Timeout: 8 * time.Second,
			Transport: &http.Transport{
				DialContext:         aiDialContext,
				ForceAttemptHTTP2:   true,
				TLSHandshakeTimeout: 5 * time.Second,
			},
			CheckRedirect: func(req *http.Request, via []*http.Request) error {
				if len(via) >= 2 || req.URL.Scheme != "https" ||
					req.URL.Host != r2MediaHost {
					return errors.New("export image redirect blocked")
				}
				return nil
			},
		}
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, 0, 0, false
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, 0, 0, false
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, exportImageMaxBytes+1))
	if err != nil || len(data) == 0 || len(data) > exportImageMaxBytes ||
		http.DetectContentType(data) != "image/webp" {
		return nil, 0, 0, false
	}
	sanitized, ok := sanitizeImage(data, ".webp")
	if !ok || bytes.Contains(sanitized, []byte("ANIM")) {
		return nil, 0, 0, false
	}
	cfg, _, err := decodeImageConfig(sanitized, ".webp")
	if err != nil || !imageDimensionsOK(cfg.Width, cfg.Height) ||
		int64(cfg.Width)*int64(cfg.Height) > maxConvertPixels {
		return nil, 0, 0, false
	}
	if !acquireConvert(ctx) {
		return nil, 0, 0, false
	}
	defer releaseConvert()
	img, err := decodeImage(sanitized, ".webp")
	if err != nil {
		return nil, 0, 0, false
	}
	// Ukuran semat dibatasi 1200x1800: cukup untuk halaman
	// A4/DOCX tanpa membengkakkan berkas export.
	small := resizeFit(img, 1200, 1800)
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, small, &jpeg.Options{Quality: 82}); err != nil {
		return nil, 0, 0, false
	}
	b := small.Bounds()
	return buf.Bytes(), b.Dx(), b.Dy(), true
}

// exportImagePlaceholder: teks pengganti gambar di format
// yang tidak bisa menyematkan (atau fetch gagal).
func exportImagePlaceholder(b exportBlock) string {
	caption := strings.TrimSpace(b.Text)
	if caption == "" {
		caption = "tanpa keterangan"
	}
	return "[Gambar: " + caption + "] " + b.ImageURL
}
