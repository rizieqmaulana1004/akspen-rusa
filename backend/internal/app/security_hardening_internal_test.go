package app

// Unit tests for the production-hardening + anti-abuse round:
// security headers/HSTS trust rules, CORS preflight shape, body
// limit, per-email rate limiting, limiter memory cap, trusted-
// proxy normalisation, weak-password policy, image sanitising
// (EXIF strip / polyglot truncation / dimension cap), bot-UA
// precision, email-alias folding, and queue-action permissions.

import (
	"bytes"
	"encoding/binary"
	"hash/crc32"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"novelovia/backend/internal/config"
)

func hardeningServer() *server {
	return &server{
		cfg:     config.Config{JWTSecret: testSecret, CORSOrigins: []string{"https://novelovia.com"}},
		limiter: newRateLimiter(),
	}
}

func TestSecurityHeadersHSTSOnlyOnRealHTTPS(t *testing.T) {
	s := hardeningServer()
	handler := s.securityHeaders(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))
	call := func(remote, host, xfp string) http.Header {
		req := httptest.NewRequest(http.MethodGet, "/api/v1/me", nil)
		req.RemoteAddr = remote
		req.Host = host
		if xfp != "" {
			req.Header.Set("X-Forwarded-Proto", xfp)
		}
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		return rec.Header()
	}
	// Plain http direct: no HSTS, but the rest is present.
	h := call("203.0.113.9:1234", "api.novelovia.com", "")
	if h.Get("Strict-Transport-Security") != "" {
		t.Error("HSTS sent over plain http")
	}
	if h.Get("X-Content-Type-Options") != "nosniff" ||
		h.Get("Referrer-Policy") != "no-referrer" ||
		!strings.Contains(h.Get("Permissions-Policy"), "camera=()") ||
		h.Get("Cache-Control") != "no-store" {
		t.Errorf("missing security headers: %v", h)
	}
	// Untrusted client asserting https: still no HSTS.
	h = call("203.0.113.9:1234", "api.novelovia.com", "https")
	if h.Get("Strict-Transport-Security") != "" {
		t.Error("HSTS from untrusted X-Forwarded-Proto")
	}
	// Loopback host never pinned.
	h = call("127.0.0.1:1234", "localhost:8080", "https")
	if h.Get("Strict-Transport-Security") != "" {
		t.Error("HSTS pinned localhost")
	}
}

func TestCORSPreflightAndVary(t *testing.T) {
	s := hardeningServer()
	handler := s.cors(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusTeapot)
	}))
	// Allowed preflight: grant + 204.
	req := httptest.NewRequest(http.MethodOptions, "/api/v1/me", nil)
	req.Header.Set("Origin", "https://novelovia.com")
	req.Header.Set("Access-Control-Request-Method", "GET")
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusNoContent ||
		rec.Header().Get("Access-Control-Allow-Origin") != "https://novelovia.com" ||
		rec.Header().Get("Access-Control-Allow-Credentials") != "true" ||
		!strings.Contains(rec.Header().Get("Access-Control-Allow-Headers"), "X-CSRF-Token") {
		t.Fatalf("allowed preflight: %d %v", rec.Code, rec.Header())
	}
	// Studio subdomain of an allowed origin is allowed (creator
	// gateway); other subdomains are not.
	req = httptest.NewRequest(http.MethodOptions, "/api/v1/me", nil)
	req.Header.Set("Origin", "https://studio.novelovia.com")
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Header().Get("Access-Control-Allow-Origin") != "https://studio.novelovia.com" ||
		rec.Header().Get("Access-Control-Allow-Credentials") != "true" {
		t.Error("studio subdomain of allowed origin refused")
	}
	req = httptest.NewRequest(http.MethodOptions, "/api/v1/me", nil)
	req.Header.Set("Origin", "https://evil.novelovia.com")
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Header().Get("Access-Control-Allow-Origin") != "" ||
		rec.Header().Get("Access-Control-Allow-Credentials") != "" {
		t.Error("CORS grant reflected to non-studio subdomain")
	}
	// Disallowed origin: no grant, but Vary present.
	req = httptest.NewRequest(http.MethodGet, "/api/v1/me", nil)
	req.Header.Set("Origin", "https://evil.example")
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Header().Get("Access-Control-Allow-Origin") != "" {
		t.Error("CORS grant reflected to disallowed origin")
	}
	if !strings.Contains(strings.Join(rec.Header().Values("Vary"), ","), "Origin") {
		t.Error("Vary: Origin missing for refused origin")
	}
	// Bare OPTIONS keeps the long-standing 204 contract.
	req = httptest.NewRequest(http.MethodOptions, "/api/v1/me", nil)
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusNoContent {
		t.Errorf("bare OPTIONS = %d, want 204", rec.Code)
	}
}

func TestBodyLimitBackstop(t *testing.T) {
	s := hardeningServer()
	handler := s.bodyLimit(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		buf := make([]byte, 2<<20)
		n, _ := r.Body.Read(buf)
		_ = n
		w.WriteHeader(http.StatusOK)
	}))
	// Declared oversize JSON body refused before the handler.
	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login",
		strings.NewReader(strings.Repeat("x", (1<<20)+1)))
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusRequestEntityTooLarge {
		t.Errorf("oversize body = %d, want 413", rec.Code)
	}
	if got := bodyLimitForPath(http.MethodPost, "/api/v1/author/cover-upload"); got != 6<<20 {
		t.Errorf("cover body limit = %d", got)
	}
	if got := bodyLimitForPath(http.MethodPost, "/api/v1/audiobook/projects/x/deliveries"); got != 51<<20 {
		t.Errorf("delivery body limit = %d", got)
	}
	if got := bodyLimitForPath(http.MethodGet, "/api/v1/novels"); got != 1<<20 {
		t.Errorf("default body limit = %d", got)
	}
}

func TestRateLimitEmailFailures(t *testing.T) {
	s := hardeningServer()
	handler := s.rateLimitEmailFailures("login-email-ip", 3, time.Minute, true)(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if strings.Contains(r.URL.RawQuery, "ok") {
				w.WriteHeader(http.StatusOK)
				return
			}
			w.WriteHeader(http.StatusUnauthorized)
		}))
	call := func(email, remote string, ok bool) int {
		path := "/api/v1/auth/login"
		if ok {
			path += "?ok=1"
		}
		req := httptest.NewRequest(http.MethodPost, path,
			strings.NewReader(`{"email":"`+email+`","password":"x"}`))
		req.RemoteAddr = remote
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		return rec.Code
	}
	// Successes never consume.
	for i := 0; i < 5; i++ {
		if code := call("a@example.com", "203.0.113.1:1", true); code != 200 {
			t.Fatalf("success %d = %d", i, code)
		}
	}
	for i := 0; i < 3; i++ {
		if code := call("a@example.com", "203.0.113.1:1", false); code != 401 {
			t.Fatalf("failure %d = %d", i, code)
		}
	}
	if code := call("a@example.com", "203.0.113.1:1", true); code != 429 {
		t.Errorf("locked account+IP = %d, want 429", code)
	}
	// Same account, different IP: not locked by the IP-scoped bucket.
	if code := call("a@example.com", "203.0.113.2:1", true); code != 200 {
		t.Errorf("other IP = %d, want 200", code)
	}
	// Different account, same IP: not locked.
	if code := call("b@example.com", "203.0.113.1:1", true); code != 200 {
		t.Errorf("other account = %d, want 200", code)
	}
}

func TestRateLimiterBucketCap(t *testing.T) {
	l := newRateLimiter()
	// Fill near the cap with live buckets directly (creating
	// 100k via allow would be slow but fine; direct is clearer).
	l.mu.Lock()
	for i := 0; i < maxRateBuckets; i++ {
		l.buckets[string(rune(i%26))+strings.Repeat("x", i/26+1)] =
			&bucket{count: 1, reset: time.Now().Add(time.Hour)}
	}
	l.mu.Unlock()
	if ok, _ := l.allow("brand-new-key", 10, time.Minute); ok {
		t.Error("new key admitted past bucket cap")
	}
	// Existing keys keep counting.
	l.mu.Lock()
	anyKey := ""
	for k := range l.buckets {
		anyKey = k
		break
	}
	l.mu.Unlock()
	if ok, _ := l.allow(anyKey, 10, time.Minute); !ok {
		t.Error("existing key refused at cap")
	}
}

func TestClientIPNormalisesMappedAndZone(t *testing.T) {
	trusted := parseTrustedProxies("127.0.0.1")
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	req.RemoteAddr = "[::ffff:127.0.0.1]:8080"
	req.Header.Set("X-Forwarded-For", "198.51.100.7")
	if got := clientIP(req, trusted); got != "198.51.100.7" {
		t.Errorf("4-in-6 trusted peer: got %s", got)
	}
	req.RemoteAddr = "[::ffff:203.0.113.9]:8080"
	req.Header.Set("X-Forwarded-For", "1.2.3.4")
	if got := clientIP(req, trusted); got != "203.0.113.9" {
		t.Errorf("4-in-6 untrusted peer: got %s", got)
	}
	if got := parseTrustedProxies("localhost"); got != nil {
		t.Errorf("invalid trusted proxy parsed as %v, want nil", got)
	}
}

func TestWeakPasswordPolicy(t *testing.T) {
	weak := []string{"password", "Password123!", "12345678", "aaaaaaaa",
		"qwertyuiop", "sayangku", "novelovia2026"}
	for _, pw := range weak {
		if !weakPassword(pw, "user@example.com", "Pengguna") {
			t.Errorf("weak password %q accepted", pw)
		}
	}
	if !weakPassword("maulana-keren-99", "maulana@example.com", "Maulana") {
		t.Error("password containing email local part accepted")
	}
	strong := []string{"kuda-terbang-di-atas-awan", "Tr7!wqz9#Lm2", "password-tes-123"}
	for _, pw := range strong {
		if weakPassword(pw, "user@example.com", "Pengguna Tes") {
			t.Errorf("strong password %q rejected", pw)
		}
	}
}

func testJPEG(t *testing.T, w, h int) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.Set(x, y, color.RGBA{120, 160, 200, 255})
		}
	}
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, img, nil); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestSanitizeJPEGStripsEXIFAndTrailing(t *testing.T) {
	raw := testJPEG(t, 8, 8)
	// Inject an APP1 EXIF segment after SOI + append a payload.
	exif := []byte("Exif\x00\x00GPS-SECRET-COORDS")
	seg := []byte{0xFF, 0xE1, 0, byte(len(exif) + 2)}
	seg = append(seg, exif...)
	withEXIF := append(append(append([]byte{}, raw[:2]...), seg...), raw[2:]...)
	withEXIF = append(withEXIF, []byte("<script>alert(1)</script>")...)
	clean, ok := sanitizeImage(withEXIF, ".jpg")
	if !ok {
		t.Fatal("valid JPEG rejected")
	}
	if bytes.Contains(clean, []byte("GPS-SECRET")) ||
		bytes.Contains(clean, []byte("<script>")) {
		t.Error("EXIF/trailing payload survived sanitising")
	}
	if _, _, err := image.DecodeConfig(bytes.NewReader(clean)); err != nil {
		t.Errorf("sanitised JPEG no longer decodes: %v", err)
	}
	// Magic bytes only is not an image.
	if _, ok := sanitizeImage([]byte("\xff\xd8\xff\xe0garbage"), ".jpg"); ok {
		t.Error("truncated JPEG accepted")
	}
}

func pngChunk(typ string, data []byte) []byte {
	out := make([]byte, 0, len(data)+12)
	var lenBuf [4]byte
	binary.BigEndian.PutUint32(lenBuf[:], uint32(len(data)))
	out = append(out, lenBuf[:]...)
	out = append(out, []byte(typ)...)
	out = append(out, data...)
	binary.BigEndian.PutUint32(lenBuf[:], crc32.ChecksumIEEE(out[4:]))
	out = append(out, lenBuf[:]...)
	return out
}

func TestSanitizePNGStripsTextAndTrailing(t *testing.T) {
	img := image.NewRGBA(image.Rect(0, 0, 4, 4))
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	raw := buf.Bytes()
	// Insert tEXt after IHDR (8 sig + 25 IHDR chunk) + append junk.
	text := pngChunk("tEXt", []byte("Comment\x00secret-location"))
	withText := append(append(append([]byte{}, raw[:33]...), text...), raw[33:]...)
	withText = append(withText, []byte("MZ-executable")...)
	clean, ok := sanitizeImage(withText, ".png")
	if !ok {
		t.Fatal("valid PNG rejected")
	}
	if bytes.Contains(clean, []byte("secret-location")) ||
		bytes.Contains(clean, []byte("MZ-executable")) {
		t.Error("PNG metadata/trailing payload survived")
	}
	// Corrupt IHDR CRC is rejected.
	bad := append([]byte{}, raw...)
	bad[29] ^= 0xFF
	if _, ok := sanitizeImage(bad, ".png"); ok {
		t.Error("PNG with corrupt IHDR CRC accepted")
	}
}

func TestSanitizeWebPStripsEXIF(t *testing.T) {
	// Minimal VP8L 1x1 + EXIF chunk.
	vp8l := []byte{0x2F, 0, 0, 0, 0}
	exif := []byte("GPS-SECRET")
	build := func(chunks ...struct {
		typ  string
		body []byte
	}) []byte {
		out := []byte("RIFF\x00\x00\x00\x00WEBP")
		for _, c := range chunks {
			out = append(out, []byte(c.typ)...)
			var size [4]byte
			binary.LittleEndian.PutUint32(size[:], uint32(len(c.body)))
			out = append(out, size[:]...)
			out = append(out, c.body...)
			if len(c.body)%2 == 1 {
				out = append(out, 0)
			}
		}
		binary.LittleEndian.PutUint32(out[4:], uint32(len(out)-8))
		return out
	}
	raw := build(
		struct {
			typ  string
			body []byte
		}{"VP8L", vp8l},
		struct {
			typ  string
			body []byte
		}{"EXIF", exif},
	)
	raw = append(raw, []byte("trailing")...)
	clean, ok := sanitizeImage(raw, ".webp")
	if !ok {
		t.Fatal("valid WebP rejected")
	}
	if bytes.Contains(clean, []byte("GPS-SECRET")) ||
		bytes.Contains(clean, []byte("trailing")) {
		t.Error("WebP EXIF/trailing survived")
	}
	if _, ok := sanitizeImage([]byte("RIFF\x04\x00\x00\x00WEBPXXXX"), ".webp"); ok {
		t.Error("WebP without image chunk accepted")
	}
}

func TestImageDimensionCap(t *testing.T) {
	if imageDimensionsOK(8001, 10) || imageDimensionsOK(6000, 6000) ||
		!imageDimensionsOK(2000, 3000) {
		t.Error("dimension cap wrong")
	}
}

func TestBotUAPrecision(t *testing.T) {
	bots := []string{"", "curl/8.0", "python-requests/2.31",
		"Mozilla/5.0 (compatible; Googlebot/2.1)",
		"Mozilla/5.0 HeadlessChrome/120", "Scrapy/2.11"}
	for _, ua := range bots {
		if !isBotUA(ua) {
			t.Errorf("bot UA %q missed", ua)
		}
	}
	humans := []string{
		"Mozilla/5.0 (Linux; Android 13; CUBOT NOTE 30) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36",
		"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36",
	}
	for _, ua := range humans {
		if isBotUA(ua) {
			t.Errorf("human UA %q flagged as bot", ua)
		}
	}
}

func TestNormalizeEmailAlias(t *testing.T) {
	cases := map[string]string{
		"A.B+promo@Gmail.com": "ab@gmail.com",
		"ab@googlemail.com":   "ab@gmail.com",
		"a.b+tag@example.com": "a.b@example.com",
		"plain@example.com":   "plain@example.com",
		"not-an-email":        "",
		"+tag@gmail.com":      "",
	}
	for in, want := range cases {
		if got := normalizeEmailAlias(in); got != want {
			t.Errorf("normalizeEmailAlias(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestAbuseActionPermissions(t *testing.T) {
	if p, ok := abuseActionPermission("clawback_coins"); !ok || p != actionCoinAdjust {
		t.Errorf("clawback permission = %v %v", p, ok)
	}
	if p, ok := abuseActionPermission("ban_permanent"); !ok || p != actionSuspendUser {
		t.Errorf("ban permission = %v %v", p, ok)
	}
	if p, ok := abuseActionPermission("takedown_content"); !ok || p != actionContentModeration {
		t.Errorf("takedown permission = %v %v", p, ok)
	}
	if _, ok := abuseActionPermission("delete_everything"); ok {
		t.Error("unknown action has a permission")
	}
	if normalizeAbuseAction("ban") != "ban_permanent" ||
		normalizeAbuseAction("hold_rewards") != "confirm_hold" {
		t.Error("action aliases broken")
	}
	// Granular custom grants: flags_resolve alone must not unlock
	// clawback/ban/takedown for an employee.
	employee := user{Role: "admin", Permissions: []string{string(actionFlagsResolve)}}
	if userCan(employee, actionCoinAdjust) || userCan(employee, actionSuspendUser) ||
		userCan(employee, actionContentModeration) {
		t.Error("flags-only employee can perform punitive actions")
	}
	if !userCan(employee, actionFlagsResolve) {
		t.Error("flags-only employee lost flags_resolve")
	}
}

func TestRefreshTTLsByRole(t *testing.T) {
	if refreshTTLForRole("super_admin") >= refreshTTLForRole("reader") {
		t.Error("staff refresh TTL not shorter than reader")
	}
	if refreshFamilyMaxAgeForRole("admin") >= refreshFamilyMaxAgeForRole("author") {
		t.Error("staff family cap not shorter than author")
	}
}

func TestSanitizeTinyPNGFixture(t *testing.T) {
	raw := []byte("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x04\x00\x00\x00\xb5\x1c\x0c\x02\x00\x00\x00\x0bIDATx\xdac\xfc_\x0f\x00\x03\x03\x02\x00\xef\xa2\xa7[\x00\x00\x00\x00IEND\xaeB`\x82")
	clean, ok := sanitizeImage(raw, ".png")
	if !ok {
		t.Fatal("1x1 PNG fixture rejected")
	}
	if !bytes.Equal(clean, raw) {
		t.Error("clean PNG was modified")
	}
}

// Console section-hopping is read-heavy: GETs must not 429 at the
// old shared 120/min, while mutations keep that ceiling.
func TestRateLimitAdminReadWriteBuckets(t *testing.T) {
	s := hardeningServer()
	handler := s.rateLimitAdmin()(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))
	call := func(method string) int {
		req := httptest.NewRequest(method, "/api/v1/admin/abuse/queue", nil)
		req.RemoteAddr = "203.0.113.9:1"
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		return rec.Code
	}
	for i := 0; i < 300; i++ {
		if code := call(http.MethodGet); code != http.StatusOK {
			t.Fatalf("admin GET %d = %d, want 200", i, code)
		}
	}
	for i := 0; i < 120; i++ {
		if code := call(http.MethodPost); code != http.StatusOK {
			t.Fatalf("admin POST %d = %d, want 200", i, code)
		}
	}
	if code := call(http.MethodPost); code != http.StatusTooManyRequests {
		t.Errorf("admin POST past ceiling = %d, want 429", code)
	}
	// Write ceiling reached does not block reads.
	if code := call(http.MethodGet); code != http.StatusOK {
		t.Errorf("admin GET after write ceiling = %d, want 200", code)
	}
}
