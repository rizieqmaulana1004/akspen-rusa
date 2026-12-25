package app_test

// SSO integration tests: cookie session across origins
// (root login -> studio Origin reads the same session), CSRF
// double-submit on cookie-authenticated mutations, refresh via
// cookie with rotation, logout clearing everything, and the
// legacy localStorage refresh-token migration path.

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"
)

type rawResponse struct {
	status  int
	body    map[string]any
	raw     string
	cookies map[string]*http.Cookie
	headers http.Header
}

func rawDo(t *testing.T, method, path, origin string,
	cookies map[string]string, headers map[string]string,
	payload any) rawResponse {
	t.Helper()
	var reader io.Reader
	if payload != nil {
		b, err := json.Marshal(payload)
		if err != nil {
			t.Fatalf("marshal: %v", err)
		}
		reader = bytes.NewReader(b)
	}
	req, err := http.NewRequest(method, testServer.URL+path, reader)
	if err != nil {
		t.Fatalf("new request: %v", err)
	}
	if payload != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if origin != "" {
		req.Header.Set("Origin", origin)
	}
	for name, value := range cookies {
		req.AddCookie(&http.Cookie{Name: name, Value: value})
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("%s %s: %v", method, path, err)
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	out := rawResponse{
		status:  res.StatusCode,
		raw:     string(raw),
		cookies: map[string]*http.Cookie{},
		headers: res.Header,
	}
	_ = json.Unmarshal(raw, &out.body)
	for _, c := range res.Cookies() {
		out.cookies[c.Name] = c
	}
	return out
}

func sessionCookies(res rawResponse) map[string]string {
	out := map[string]string{}
	for name, c := range res.cookies {
		if c.Value != "" {
			out[name] = c.Value
		}
	}
	return out
}

func TestSSOCookieSessionAcrossOrigins(t *testing.T) {
	setup(t)
	rootOrigin := "http://localhost:3000"
	studioOrigin := "http://studio.localhost:3000"

	// Register from the root origin: tokens only in cookies.
	body := registerBodyFor("reader")
	email, _ := body["email"].(string)
	reg := rawDo(t, "POST", "/api/v1/auth/register", rootOrigin, nil, nil, body)
	if reg.status != http.StatusCreated {
		t.Fatalf("register: %d %s", reg.status, reg.raw)
	}
	if strings.Contains(reg.raw, `"access_token"`) ||
		strings.Contains(reg.raw, `"refresh_token"`) {
		t.Fatalf("tokens leaked into register body: %s", reg.raw)
	}
	access := reg.cookies["novelovia_access"]
	refresh := reg.cookies["novelovia_refresh"]
	csrf := reg.cookies["novelovia_csrf"]
	if access == nil || !access.HttpOnly || access.Value == "" ||
		refresh == nil || !refresh.HttpOnly || refresh.Value == "" ||
		csrf == nil || csrf.HttpOnly || csrf.Value == "" {
		t.Fatalf("session cookies wrong: %v", reg.cookies)
	}
	if reg.body["csrf_token"] != csrf.Value {
		t.Fatalf("csrf_token body/cookie mismatch: %s", reg.raw)
	}
	jar := sessionCookies(reg)

	// The studio origin reads the same session (SSO).
	me := rawDo(t, "GET", "/api/v1/me", studioOrigin, jar, nil, nil)
	if me.status != 200 {
		t.Fatalf("studio /me: %d %s", me.status, me.raw)
	}
	usr, _ := me.body["user"].(map[string]any)
	if usr["email"] != email {
		t.Fatalf("studio /me user: %s", me.raw)
	}
	if me.headers.Get("Access-Control-Allow-Credentials") != "true" ||
		me.headers.Get("Access-Control-Allow-Origin") != studioOrigin {
		t.Fatalf("studio CORS grant: %v", me.headers)
	}

	// Cookie-authenticated mutation without CSRF -> 403.
	noCSRF := rawDo(t, "POST", "/api/v1/coins/check-in", studioOrigin, jar, nil,
		map[string]any{})
	if noCSRF.status != http.StatusForbidden ||
		!strings.Contains(noCSRF.raw, "csrf_failed") {
		t.Fatalf("mutation without csrf: %d %s", noCSRF.status, noCSRF.raw)
	}
	// Wrong CSRF -> 403.
	wrong := rawDo(t, "POST", "/api/v1/coins/check-in", studioOrigin, jar,
		map[string]string{"X-CSRF-Token": "wrong-token-value"}, map[string]any{})
	if wrong.status != http.StatusForbidden {
		t.Fatalf("mutation with wrong csrf: %d %s", wrong.status, wrong.raw)
	}
	// Correct CSRF -> handler runs (not a CSRF refusal).
	okRes := rawDo(t, "POST", "/api/v1/coins/check-in", studioOrigin, jar,
		map[string]string{"X-CSRF-Token": csrf.Value}, map[string]any{})
	if okRes.status == http.StatusForbidden &&
		strings.Contains(okRes.raw, "csrf_failed") {
		t.Fatalf("mutation with csrf refused: %d %s", okRes.status, okRes.raw)
	}
	// Bearer mutation needs no CSRF (explicit credential).
	bearer := rawDo(t, "POST", "/api/v1/coins/check-in", studioOrigin, nil,
		map[string]string{"Authorization": "Bearer " + access.Value},
		map[string]any{})
	if bearer.status == http.StatusForbidden &&
		strings.Contains(bearer.raw, "csrf_failed") {
		t.Fatalf("bearer mutation csrf-refused: %d %s", bearer.status, bearer.raw)
	}
	// Foreign Origin mutation -> 403 even with valid cookies+CSRF.
	foreign := rawDo(t, "POST", "/api/v1/coins/check-in",
		"https://evil.example", jar,
		map[string]string{"X-CSRF-Token": csrf.Value}, map[string]any{})
	if foreign.status != http.StatusForbidden ||
		!strings.Contains(foreign.raw, "forbidden_origin") {
		t.Fatalf("foreign origin mutation: %d %s", foreign.status, foreign.raw)
	}

	// Refresh via cookie (empty body) from the studio origin
	// rotates the session.
	ref := rawDo(t, "POST", "/api/v1/auth/refresh", studioOrigin, jar,
		map[string]string{"X-CSRF-Token": csrf.Value}, map[string]any{})
	if ref.status != 200 {
		t.Fatalf("cookie refresh: %d %s", ref.status, ref.raw)
	}
	newRefresh := ref.cookies["novelovia_refresh"]
	if newRefresh == nil || newRefresh.Value == "" ||
		newRefresh.Value == refresh.Value {
		t.Fatalf("refresh did not rotate: %v", ref.cookies)
	}
	jar2 := sessionCookies(ref)

	// Logout from studio clears cookies and revokes the family:
	// root is logged out too.
	userID, _ := usr["id"].(string)
	out := rawDo(t, "POST", "/api/v1/auth/logout", studioOrigin, jar2,
		map[string]string{"X-CSRF-Token": jar2["novelovia_csrf"]},
		map[string]any{"user_id": userID})
	if out.status != 200 && out.status != http.StatusNoContent {
		t.Fatalf("logout: %d %s", out.status, out.raw)
	}
	for _, name := range []string{
		"novelovia_access", "novelovia_refresh",
		"novelovia_csrf", "novelovia_has_session",
	} {
		c := out.cookies[name]
		if c == nil || c.MaxAge >= 0 {
			t.Fatalf("logout did not clear %s: %+v", name, c)
		}
	}
	after := rawDo(t, "GET", "/api/v1/me", rootOrigin, jar2, nil, nil)
	if after.status != http.StatusUnauthorized {
		t.Fatalf("/me after logout: %d %s", after.status, after.raw)
	}
	refAfter := rawDo(t, "POST", "/api/v1/auth/refresh", rootOrigin, jar2,
		map[string]string{"X-CSRF-Token": jar2["novelovia_csrf"]},
		map[string]any{})
	if refAfter.status != http.StatusUnauthorized {
		t.Fatalf("refresh after logout: %d %s", refAfter.status, refAfter.raw)
	}

	// Legacy migration: a pre-SSO localStorage refresh token in
	// the body still exchanges for a cookie session.
	_, legacyRefresh, _ := register(t, "reader", "id")
	mig := rawDo(t, "POST", "/api/v1/auth/refresh", rootOrigin, nil, nil,
		map[string]any{"refresh_token": legacyRefresh})
	if mig.status != 200 {
		t.Fatalf("legacy refresh migration: %d %s", mig.status, mig.raw)
	}
	if mig.cookies["novelovia_access"] == nil ||
		mig.cookies["novelovia_refresh"] == nil {
		t.Fatalf("legacy migration set no cookies: %v", mig.cookies)
	}
	meMig := rawDo(t, "GET", "/api/v1/me", studioOrigin,
		sessionCookies(mig), nil, nil)
	if meMig.status != 200 {
		t.Fatalf("migrated session /me: %d %s", meMig.status, meMig.raw)
	}
}
