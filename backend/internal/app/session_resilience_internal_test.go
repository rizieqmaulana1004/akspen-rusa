package app

// Session resilience (re-audit 2026-12-14): a brief API/DB outage
// must not end the session. Auth handlers used to answer 401 for
// ANY database error, so a transient failure looked exactly like a
// dead refresh token / wrong password / expired session and the
// client discarded its tokens. These tests point the pool at a
// dead port and require 503 (retryable, token kept) instead.
// No live database needed.

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"novelovia/backend/internal/config"
)

const testSecret = "test-only-jwt-secret-at-least-32-chars"

func deadPoolServer(t *testing.T) *server {
	t.Helper()
	pool, err := pgxpool.New(context.Background(),
		"postgres://postgres@127.0.0.1:1/novelovia?connect_timeout=1&sslmode=disable")
	if err != nil {
		t.Fatalf("dead pool: %v", err)
	}
	t.Cleanup(pool.Close)
	return &server{
		pool:    pool,
		cfg:     config.Config{JWTSecret: testSecret},
		limiter: newRateLimiter(),
	}
}

func TestAuthDBOutageIs503Not401(t *testing.T) {
	s := deadPoolServer(t)

	// Refresh with a (presumably valid) token while DB is down:
	// 503, so the client keeps the token and retries; the old
	// code answered 401 invalid_refresh_token and the session died.
	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/refresh",
		strings.NewReader(`{"refresh_token":"some-token"}`))
	rec := httptest.NewRecorder()
	s.refresh(rec, req)
	if rec.Code != http.StatusServiceUnavailable {
		t.Errorf("refresh during DB outage = %d, want 503 (body %s)", rec.Code, rec.Body)
	}

	// Login during outage: 503, not "wrong password".
	req = httptest.NewRequest(http.MethodPost, "/api/v1/auth/login",
		strings.NewReader(`{"email":"a@b.co","password":"password-123"}`))
	rec = httptest.NewRecorder()
	s.login(rec, req)
	if rec.Code != http.StatusServiceUnavailable {
		t.Errorf("login during DB outage = %d, want 503 (body %s)", rec.Code, rec.Body)
	}

	// Authenticated request with a valid access token during
	// outage: 503, not "session expired".
	token, err := signAccessToken(testSecret, user{
		ID:   "00000000-0000-4000-8000-000000000001",
		Role: "reader",
	})
	if err != nil {
		t.Fatalf("sign token: %v", err)
	}
	next := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	})
	req = httptest.NewRequest(http.MethodGet, "/api/v1/me", nil)
	req.Header.Set("Authorization", "Bearer "+token)
	rec = httptest.NewRecorder()
	s.requireAuth(next).ServeHTTP(rec, req)
	if rec.Code != http.StatusServiceUnavailable {
		t.Errorf("requireAuth during DB outage = %d, want 503 (body %s)", rec.Code, rec.Body)
	}
}

// Login rate limiting counts failures only: successful logins
// (multi-account audit, re-login after outage) never lock the IP
// out; 30 failures in a minute do, even for the right password.
func TestLoginRateLimitCountsFailuresOnly(t *testing.T) {
	s := &server{limiter: newRateLimiter()}
	handler := s.rateLimitFailures("auth-login", 30, time.Minute, ipKey)(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Query().Get("ok") == "1" {
				w.WriteHeader(http.StatusOK)
				return
			}
			w.WriteHeader(http.StatusUnauthorized)
		}))
	call := func(ok bool) int {
		path := "/api/v1/auth/login"
		if ok {
			path += "?ok=1"
		}
		req := httptest.NewRequest(http.MethodPost, path, nil)
		req.RemoteAddr = "203.0.113.7:1234"
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		return rec.Code
	}
	for i := 0; i < 60; i++ {
		if code := call(true); code != http.StatusOK {
			t.Fatalf("successful login %d = %d, want 200 (successes must not consume budget)", i, code)
		}
	}
	for i := 0; i < 30; i++ {
		if code := call(false); code != http.StatusUnauthorized {
			t.Fatalf("failed login %d = %d, want 401", i, code)
		}
	}
	if code := call(false); code != http.StatusTooManyRequests {
		t.Errorf("31st failed login = %d, want 429", code)
	}
	if code := call(true); code != http.StatusTooManyRequests {
		t.Errorf("login at failure ceiling = %d, want 429 lockout", code)
	}
}

// Slow-but-legitimate paths get a minute, audio upload/streaming
// the full transfer window; everything else stays on the tight
// default. The delivery LIST (GET) is not an upload and stays tight.
func TestRequestTimeoutForPath(t *testing.T) {
	cases := []struct {
		method, path string
		want         time.Duration
	}{
		{"GET", "/api/v1/novels", 15 * time.Second},
		{"POST", "/api/v1/auth/refresh", 15 * time.Second},
		{"GET", "/api/v1/author/novels/x/export", 60 * time.Second},
		{"POST", "/api/v1/author/cover-upload", 60 * time.Second},
		{"POST", "/api/v1/author/novels/x/cover", 60 * time.Second},
		{"GET", "/api/v1/author/novels/x/chapters/1", 15 * time.Second},
		{"GET", "/api/v1/author/novels/export-lookalike/coverx", 15 * time.Second},
		{"POST", "/api/v1/audiobook/projects/x/deliveries", audioTransferWindow},
		{"GET", "/api/v1/audiobook/projects/x/deliveries", 15 * time.Second},
		{"POST", "/api/v1/me/voice-sample", audioTransferWindow},
		{"GET", "/api/v1/audiobook/projects/x/deliveries/y/audio", audioTransferWindow},
		{"GET", "/api/v1/novels/s/audiobook/1/audio", audioTransferWindow},
		{"GET", "/api/v1/voice-samples/u1", audioTransferWindow},
	}
	for _, c := range cases {
		if got := requestTimeoutForPath(c.method, c.path); got != c.want {
			t.Errorf("requestTimeoutForPath(%q, %q) = %v, want %v",
				c.method, c.path, got, c.want)
		}
	}
}
