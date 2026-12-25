package app

// Unit tests that need no database: chunking, slugify, JWT verification
// (alg pinning, expiry, issuer), the rate limiter, and CORS/headers.

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"novelovia/backend/internal/config"
)

func TestChunkBody(t *testing.T) {
	chunks := chunkBody("Para one.\n\nPara two.\nStill two.\n\n\nPara three.")
	if len(chunks) != 4 {
		t.Fatalf("chunks = %q, want 4 paragraphs/lines", chunks)
	}
	if got := chunkBody("   \n\n  "); len(got) != 0 {
		t.Fatalf("empty body chunks = %q, want none", got)
	}
	// A single very long paragraph must not come back as one chunk.
	long := strings.Repeat("Kalimat yang cukup panjang untuk diuji. ", 100)
	chunks = chunkBody(long)
	if len(chunks) < 2 {
		t.Fatalf("long paragraph produced %d chunk(s), want several", len(chunks))
	}
	for _, c := range chunks {
		if len([]rune(c)) > 1000 {
			t.Fatalf("chunk too long: %d runes", len([]rune(c)))
		}
	}
	// A boxed template is one chunk however long its payload is, so
	// paragraph-comment indexes stay stable.
	box := `::chat:: {"b":[{"f":"Raka","s":"l","t":"` +
		strings.Repeat("pesan panjang ", 200) + `"}]}`
	chunks = chunkBody("Pembuka.\n" + box + "\nPenutup.")
	if len(chunks) != 3 || chunks[1] != box {
		t.Fatalf("box chunks = %d, want 3 with the box intact", len(chunks))
	}
	// Same exemption for a status sheet, however long its payload.
	sheet := `::status:: {"n":"Raka","lv":12,"t":"` +
		strings.Repeat("gelar panjang ", 200) +
		`","s":[{"k":"HP","v":80,"m":100}]}`
	chunks = chunkBody("Pembuka.\n" + sheet + "\nPenutup.")
	if len(chunks) != 3 || chunks[1] != sheet {
		t.Fatalf("status chunks = %d, want 3 with the sheet intact", len(chunks))
	}
}

func TestSlugify(t *testing.T) {
	cases := map[string]string{
		"Senja di Pelabuhan Sunda": "senja-di-pelabuhan-sunda",
		"The Clockwork Sea!":       "the-clockwork-sea",
		"  --A--  B-- ":            "a-b",
		"Bab 19: Pulang":           "bab-19-pulang",
	}
	for in, want := range cases {
		if got := slugify(in); got != want {
			t.Fatalf("slugify(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestAccessTokenVerification(t *testing.T) {
	secret := "test-only-jwt-secret-at-least-32-chars"
	u := user{ID: "00000000-0000-0000-0000-000000000001", Role: "reader"}
	token, err := signAccessToken(secret, u)
	if err != nil {
		t.Fatalf("sign: %v", err)
	}
	claims, err := verifyAccessToken(secret, token)
	if err != nil || claims.Subject != u.ID {
		t.Fatalf("verify valid token: %+v err=%v", claims, err)
	}
	if _, err := verifyAccessToken("wrong-secret-wrong-secret-wrong-12", token); err == nil {
		t.Fatal("verify with wrong secret must fail")
	}

	// alg=none must be rejected even with a well-formed payload.
	payload, _ := json.Marshal(accessClaims{
		Subject: u.ID, Role: "admin", Issuer: jwtIssuer,
		IssuedAt: time.Now().Unix(), ExpiresAt: time.Now().Add(time.Hour).Unix(),
	})
	noneToken := base64.RawURLEncoding.EncodeToString([]byte(`{"alg":"none","typ":"JWT"}`)) +
		"." + base64.RawURLEncoding.EncodeToString(payload) + "."
	if _, err := verifyAccessToken(secret, noneToken); err == nil {
		t.Fatal("alg=none token must be rejected")
	}

	// Expired token (correctly signed) must be rejected.
	header := base64.RawURLEncoding.EncodeToString([]byte(`{"alg":"HS256","typ":"JWT"}`))
	expired, _ := json.Marshal(accessClaims{
		Subject: u.ID, Role: "reader", Issuer: jwtIssuer,
		IssuedAt: time.Now().Add(-time.Hour).Unix(), ExpiresAt: time.Now().Add(-time.Minute).Unix(),
	})
	signing := header + "." + base64.RawURLEncoding.EncodeToString(expired)
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(signing))
	expiredToken := signing + "." + base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	if _, err := verifyAccessToken(secret, expiredToken); err == nil {
		t.Fatal("expired token must be rejected")
	}
}

func TestRateLimiter(t *testing.T) {
	l := newRateLimiter()
	for i := 0; i < 3; i++ {
		if ok, _ := l.allow("k", 3, time.Minute); !ok {
			t.Fatalf("request %d should be allowed", i+1)
		}
	}
	ok, retry := l.allow("k", 3, time.Minute)
	if ok || retry <= 0 {
		t.Fatalf("4th request: ok=%v retry=%v, want blocked with retry", ok, retry)
	}
	if ok, _ := l.allow("other", 3, time.Minute); !ok {
		t.Fatal("different key must have its own bucket")
	}
}

func TestCORSAndSecurityHeaders(t *testing.T) {
	handler := New(nil, nil, config.Config{
		JWTSecret:   "test-only-jwt-secret-at-least-32-chars",
		CORSOrigins: []string{"http://localhost:3000"},
	})
	// Allowed origin gets the grant; a random origin does not.
	for origin, wantGrant := range map[string]bool{
		"http://localhost:3000": true,
		"https://evil.example":  false,
	} {
		req := httptest.NewRequest("GET", "/health", nil)
		req.Header.Set("Origin", origin)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		grant := rec.Header().Get("Access-Control-Allow-Origin")
		if wantGrant && grant != origin {
			t.Fatalf("origin %s: ACAO=%q, want %q", origin, grant, origin)
		}
		if !wantGrant && grant != "" {
			t.Fatalf("origin %s: ACAO=%q, want no grant", origin, grant)
		}
		if rec.Header().Get("X-Frame-Options") != "DENY" {
			t.Fatal("missing X-Frame-Options")
		}
	}
	// Preflight from an allowed origin.
	req := httptest.NewRequest("OPTIONS", "/api/v1/novels", nil)
	req.Header.Set("Origin", "http://localhost:3000")
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusNoContent ||
		rec.Header().Get("Access-Control-Allow-Origin") != "http://localhost:3000" {
		t.Fatalf("preflight: %d headers=%v", rec.Code, rec.Header())
	}
	// Regression (2026-12-15): the frontend sends anti-abuse signal
	// headers on every authFetch; if preflight does not allow them,
	// the browser blocks authenticated pages (Marketplace showed
	// "cannot reach the API") while public pages keep working.
	allowHeaders := rec.Header().Get("Access-Control-Allow-Headers")
	for _, want := range []string{"Authorization", "Content-Type", "X-Device-Fingerprint", "X-Device-Id", "X-Adblock-Suspected"} {
		if !strings.Contains(allowHeaders, want) {
			t.Fatalf("preflight Allow-Headers %q missing %q", allowHeaders, want)
		}
	}
}

// Regression (2026-12-15 reconciliation): New(nil, nil, ...) without
// RateLimitDisabled (TestCORSAndSecurityHeaders) used to launch the
// plagiarism monitor goroutine, which panicked on the nil pool once
// its initial delay elapsed. Both monitors must no-op without a
// pool, and their env switches must parse as documented.
func TestScanMonitorsNilPoolAndEnv(t *testing.T) {
	s := &server{}
	s.startPlagiarismMonitor()
	s.startAbuseMonitor()
	var nilServer *server
	nilServer.startPlagiarismMonitor()
	nilServer.startAbuseMonitor()

	t.Setenv("PLAGIARISM_SCAN_INTERVAL", "off")
	t.Setenv("ABUSE_SCAN_DISABLED", "1")
	if loadPlagiarismMonitorSettings().Enabled {
		t.Fatal("PLAGIARISM_SCAN_INTERVAL=off must disable the monitor")
	}
	if loadAbuseMonitorSettings().Enabled {
		t.Fatal("ABUSE_SCAN_DISABLED=1 must disable the monitor")
	}
	t.Setenv("ABUSE_SCAN_DISABLED", "")
	t.Setenv("ABUSE_SCAN_INTERVAL", "30s")
	if got := loadAbuseMonitorSettings(); !got.Enabled || got.Interval != time.Minute {
		t.Fatalf("ABUSE_SCAN_INTERVAL=30s = %+v, want enabled clamped to 1m", got)
	}
	t.Setenv("ABUSE_SCAN_INTERVAL", "2h")
	if got := loadAbuseMonitorSettings(); !got.Enabled || got.Interval != 2*time.Hour {
		t.Fatalf("ABUSE_SCAN_INTERVAL=2h = %+v, want enabled 2h", got)
	}
}
