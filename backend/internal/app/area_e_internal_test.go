package app

// Wilayah E (audit 2026-12-27): health publik miskin detail,
// transport panel https ditandai, respons proxy panel publik
// disaring allowlist, escape wildcard pencarian.

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestHealthPublicNoDetailAnd503WithoutDB(t *testing.T) {
	s := &server{}
	rec := httptest.NewRecorder()
	s.health(rec, httptest.NewRequest("GET", "/health", nil))
	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("health tanpa DB = %d, want 503", rec.Code)
	}
	body := rec.Body.String()
	for _, leak := range []string{"migration", "schema", "postgres", "error"} {
		if strings.Contains(body, leak) {
			t.Fatalf("health bocor %q: %s", leak, body)
		}
	}
	if !strings.Contains(body, `"database":"unavailable"`) {
		t.Fatalf("health body: %s", body)
	}
	if rec.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("health cache = %q", rec.Header().Get("Cache-Control"))
	}
}

func TestToolsAPITransportSecureMarking(t *testing.T) {
	if toolsAPITransportSecure("http://panel.example:25569") {
		t.Fatal("http harus tidak aman")
	}
	if !toolsAPITransportSecure("https://panel.example") {
		t.Fatal("https harus aman")
	}
	payload := toolsAPIConfigPayload(akspenToolsAPIConfig{
		Enabled: true, BaseURL: "http://panel.example:25569", Token: "x"})
	if payload["transport_secure"] != false ||
		payload["transport_warning"] == nil {
		t.Fatalf("payload http: %v", payload)
	}
	if _, leaked := payload["token"]; leaked {
		t.Fatalf("token bocor di payload: %v", payload)
	}
	payload = toolsAPIConfigPayload(akspenToolsAPIConfig{
		Enabled: true, BaseURL: "https://panel.example", Token: "x"})
	if payload["transport_secure"] != true ||
		payload["transport_warning"] != nil {
		t.Fatalf("payload https: %v", payload)
	}
}

func TestEscapeLikePattern(t *testing.T) {
	if got := escapeLikePattern(`100%_a\b`); got != `100\%\_a\\b` {
		t.Fatalf("escape = %q", got)
	}
	if got := escapeLikePattern("dialog"); got != "dialog" {
		t.Fatalf("escape polos = %q", got)
	}
}
