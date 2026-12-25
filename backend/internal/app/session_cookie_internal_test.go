package app

// Unit tests for the SSO session cookies: domain derivation,
// cookie attributes, CSRF double-submit, and the Origin guard.
// The full login/refresh/logout flow is covered by
// session_cookie_test.go (integration, TEST_DATABASE_URL).

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"novelovia/backend/internal/config"
)

func cookieServer(cfg config.Config) *server {
	if cfg.JWTSecret == "" {
		cfg.JWTSecret = testSecret
	}
	return &server{cfg: cfg, limiter: newRateLimiter()}
}

func TestCookieDomainDerivation(t *testing.T) {
	cases := []struct {
		name string
		cfg  config.Config
		host string
		want string
	}{
		{"root cors, api host",
			config.Config{CORSOrigins: []string{"https://dunianaskah.my.id"}},
			"api.dunianaskah.my.id", "dunianaskah.my.id"},
		{"studio-only cors derives parent",
			config.Config{CORSOrigins: []string{"https://studio.dunianaskah.my.id"}},
			"api.dunianaskah.my.id", "dunianaskah.my.id"},
		{"www cors derives parent",
			config.Config{CORSOrigins: []string{"https://www.novelovia.com"}},
			"api.novelovia.com", "novelovia.com"},
		{"explicit env wins",
			config.Config{
				CORSOrigins:         []string{"https://dunianaskah.my.id"},
				SessionCookieDomain: "novelovia.com",
			},
			"api.novelovia.com", "novelovia.com"},
		{"host outside domain falls back host-only",
			config.Config{CORSOrigins: []string{"https://dunianaskah.my.id"}},
			"api.other.example", ""},
		{"localhost cors is host-only",
			config.Config{CORSOrigins: []string{"http://localhost:3000"}, AppEnv: "dev"},
			"localhost:8080", ""},
		{"ip cors is host-only",
			config.Config{CORSOrigins: []string{"http://127.0.0.1:3000"}, AppEnv: "dev"},
			"127.0.0.1:8080", ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			s := cookieServer(tc.cfg)
			req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", nil)
			req.Host = tc.host
			if got := s.cookieDomainFor(req); got != tc.want {
				t.Errorf("cookieDomainFor = %q, want %q", got, tc.want)
			}
		})
	}
}

func TestWriteAuthResponseCookies(t *testing.T) {
	s := cookieServer(config.Config{
		CORSOrigins: []string{"https://dunianaskah.my.id"},
	})
	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", nil)
	req.Host = "api.dunianaskah.my.id"
	rec := httptest.NewRecorder()
	s.writeAuthResponse(rec, req, http.StatusOK, authResponse{
		User:         user{ID: "u1", Role: "reader"},
		AccessToken:  "access-value",
		RefreshToken: "refresh-value",
		TokenType:    "Bearer",
		ExpiresIn:    900,
	})
	body := rec.Body.String()
	if strings.Contains(body, "access-value") ||
		strings.Contains(body, "refresh-value") ||
		strings.Contains(body, `"access_token"`) ||
		strings.Contains(body, `"refresh_token"`) {
		t.Fatalf("tokens leaked into JSON body: %s", body)
	}
	if !strings.Contains(body, `"csrf_token"`) {
		t.Fatalf("csrf_token missing from body: %s", body)
	}
	byName := map[string]*http.Cookie{}
	for _, c := range rec.Result().Cookies() {
		byName[c.Name] = c
	}
	access := byName[accessCookieName]
	if access == nil || access.Value != "access-value" ||
		!access.HttpOnly || !access.Secure ||
		access.Domain != "dunianaskah.my.id" ||
		access.Path != "/api/v1" || access.MaxAge != 900 ||
		access.SameSite != http.SameSiteLaxMode {
		t.Errorf("access cookie wrong: %+v", access)
	}
	refresh := byName[refreshCookieName]
	if refresh == nil || refresh.Value != "refresh-value" ||
		!refresh.HttpOnly || !refresh.Secure ||
		refresh.Domain != "dunianaskah.my.id" ||
		refresh.Path != "/api/v1/auth" || refresh.MaxAge <= 900 {
		t.Errorf("refresh cookie wrong: %+v", refresh)
	}
	csrf := byName[csrfCookieName]
	if csrf == nil || csrf.Value == "" || csrf.HttpOnly ||
		csrf.Domain != "dunianaskah.my.id" || csrf.Path != "/" {
		t.Errorf("csrf cookie wrong: %+v", csrf)
	}
	hint := byName[sessionHintCookie]
	if hint == nil || hint.Value != "1" || hint.HttpOnly ||
		hint.Domain != "dunianaskah.my.id" || hint.Path != "/" {
		t.Errorf("hint cookie wrong: %+v", hint)
	}
}

func TestLocalhostDevCookieAttrs(t *testing.T) {
	dev := cookieServer(config.Config{
		CORSOrigins: []string{"http://localhost:3000"}, AppEnv: "dev",
	})
	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", nil)
	req.Host = "localhost:8080"
	domain, secure, sameSite := dev.sessionCookieAttrs(req)
	if domain != "" || !secure || sameSite != http.SameSiteNoneMode {
		t.Errorf("dev localhost attrs = %q,%v,%v; want host-only,Secure,None",
			domain, secure, sameSite)
	}
	prod := cookieServer(config.Config{
		CORSOrigins: []string{"http://localhost:3000"},
	})
	_, _, sameSite = prod.sessionCookieAttrs(req)
	if sameSite != http.SameSiteLaxMode {
		t.Errorf("non-dev localhost SameSite = %v, want Lax", sameSite)
	}
}

func TestCSRFDoubleSubmit(t *testing.T) {
	mk := func(header, cookie string) *http.Request {
		req := httptest.NewRequest(http.MethodPost, "/api/v1/me", nil)
		if header != "" {
			req.Header.Set(csrfHeaderName, header)
		}
		if cookie != "" {
			req.AddCookie(&http.Cookie{Name: csrfCookieName, Value: cookie})
		}
		return req
	}
	if !csrfOK(mk("tok-123", "tok-123")) {
		t.Error("matching csrf refused")
	}
	if csrfOK(mk("tok-123", "tok-999")) {
		t.Error("mismatched csrf accepted")
	}
	if csrfOK(mk("", "tok-123")) || csrfOK(mk("tok-123", "")) {
		t.Error("missing csrf side accepted")
	}
}

func TestOriginGuard(t *testing.T) {
	s := cookieServer(config.Config{
		CORSOrigins: []string{"https://dunianaskah.my.id"},
	})
	handler := s.originGuard(http.HandlerFunc(
		func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusTeapot)
		}))
	call := func(method, path, origin string) int {
		req := httptest.NewRequest(method, path, nil)
		if origin != "" {
			req.Header.Set("Origin", origin)
		}
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		return rec.Code
	}
	cases := []struct {
		method, path, origin string
		want                 int
	}{
		{"POST", "/api/v1/auth/login", "https://dunianaskah.my.id", http.StatusTeapot},
		{"POST", "/api/v1/auth/login", "https://studio.dunianaskah.my.id", http.StatusTeapot},
		{"POST", "/api/v1/auth/login", "https://evil.example", http.StatusForbidden},
		{"POST", "/api/v1/auth/refresh", "https://evil.example", http.StatusForbidden},
		{"POST", "/api/v1/auth/logout", "https://evil.dunianaskah.my.id", http.StatusForbidden},
		{"POST", "/api/v1/auth/login", "", http.StatusTeapot},
		{"GET", "/api/v1/me", "https://evil.example", http.StatusTeapot},
		{"POST", "/api/v1/payments/webhook/midtrans", "https://evil.example", http.StatusTeapot},
	}
	for _, tc := range cases {
		if got := call(tc.method, tc.path, tc.origin); got != tc.want {
			t.Errorf("%s %s Origin=%q = %d, want %d",
				tc.method, tc.path, tc.origin, got, tc.want)
		}
	}
}

func TestRequestAccessTokenBearerWins(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/api/v1/me", nil)
	req.Header.Set("Authorization", "Bearer explicit")
	req.AddCookie(&http.Cookie{Name: accessCookieName, Value: "ambient"})
	token, viaCookie := requestAccessToken(req)
	if token != "explicit" || viaCookie {
		t.Errorf("bearer+cookie = %q,%v; want explicit,false", token, viaCookie)
	}
	req.Header.Del("Authorization")
	token, viaCookie = requestAccessToken(req)
	if token != "ambient" || !viaCookie {
		t.Errorf("cookie only = %q,%v; want ambient,true", token, viaCookie)
	}
}
