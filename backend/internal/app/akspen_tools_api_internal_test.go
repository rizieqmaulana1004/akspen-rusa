package app

// Unit test config + client API Tools eksternal: guard
// Super User/Admin Utama, validasi URL anti-SSRF, token
// terenkripsi write-only, proxy ke panel, dan fallback lokal
// saat panel mati/lambat/belum dikonfigurasi — tanpa DB/network
// luar (httptest lokal lewat override client).

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"

	"novelovia/backend/internal/config"
)

func toolsAPIServer() *server {
	return &server{cfg: config.Config{
		ConfigEncryptionKey: "test-platform-encryption-key-32-chars",
		JWTSecret:           "test-jwt-secret-at-least-32-characters",
	}}
}

func TestCanManageToolsAPI(t *testing.T) {
	cases := []struct {
		name string
		u    user
		want bool
	}{
		{"super user", user{Role: "super_admin"}, true},
		{"admin utama", user{Role: "admin", Permissions: nil}, true},
		{"admin biasa set kosong", user{Role: "admin", Permissions: []string{}}, false},
		{"admin biasa berizin", user{Role: "admin", Permissions: []string{"materials_write"}}, false},
		{"member", user{Role: "author"}, false},
		{"tamu", user{}, false},
	}
	for _, c := range cases {
		if got := canManageToolsAPI(c.u); got != c.want {
			t.Errorf("%s: canManageToolsAPI = %v, want %v", c.name, got, c.want)
		}
	}
}

func TestValidToolsAPIBaseURL(t *testing.T) {
	valid := []string{
		"",
		"http://panel.contoh-host.web.id:25569",
		"https://api.example.com:8443/panel",
		"http://8.8.8.8:25569",
	}
	for _, raw := range valid {
		if !validToolsAPIBaseURL(raw) {
			t.Errorf("validToolsAPIBaseURL(%q) = false, want true", raw)
		}
	}
	invalid := []string{
		"http://localhost:25569",
		"http://127.0.0.1:25569",
		"http://10.0.0.5:25569",
		"http://192.168.1.10:25569",
		"http://169.254.169.254/latest/meta-data",
		"http://[::1]:25569",
		"http://panel.local:25569",
		"http://user:pass@api.example.com",
		"http://api.example.com/?token=x",
		"ftp://api.example.com",
		"api.example.com",
		"http://api.example.com/../admin",
	}
	for _, raw := range invalid {
		if validToolsAPIBaseURL(raw) {
			t.Errorf("validToolsAPIBaseURL(%q) = true, want false", raw)
		}
	}
}

func TestToolsAPITokenStorage(t *testing.T) {
	s := toolsAPIServer()
	saved := akspenToolsAPIConfig{
		Enabled: true, BaseURL: "http://panel.example.com:25569",
	}
	// Token baru tersimpan terenkripsi, tidak bocor plaintext.
	prepared, ok, err := s.prepareToolsAPIConfigForStorage(
		akspenToolsAPIConfig{
			Enabled: true,
			BaseURL: "http://panel.example.com:25569/",
			Token:   "token-panel-rahasia",
		}, saved)
	if err != nil || !ok {
		t.Fatalf("prepare = ok %v, err %v", ok, err)
	}
	if !strings.HasPrefix(prepared.Token, aiStoredKeyPrefix) ||
		strings.Contains(prepared.Token, "token-panel-rahasia") {
		t.Fatalf("stored token leaks: %q", prepared.Token)
	}
	if prepared.BaseURL != "http://panel.example.com:25569" {
		t.Fatalf("base_url tidak dinormalisasi: %q", prepared.BaseURL)
	}
	if got := s.decryptToolsAPIToken(prepared.Token); got != "token-panel-rahasia" {
		t.Fatalf("roundtrip token = %q", got)
	}
	// Token kosong = pertahankan; clear_token = hapus.
	kept, ok, _ := s.prepareToolsAPIConfigForStorage(
		akspenToolsAPIConfig{Enabled: true, BaseURL: saved.BaseURL},
		akspenToolsAPIConfig{Token: prepared.Token})
	if !ok || kept.Token != prepared.Token {
		t.Fatalf("token kosong harus mempertahankan: %q", kept.Token)
	}
	cleared, ok, _ := s.prepareToolsAPIConfigForStorage(
		akspenToolsAPIConfig{
			Enabled: true, BaseURL: saved.BaseURL, ClearToken: true},
		akspenToolsAPIConfig{Token: prepared.Token})
	if !ok || cleared.Token != "" {
		t.Fatalf("clear_token harus menghapus: %q", cleared.Token)
	}
	// Input tidak sah ditolak: enabled tanpa URL, URL privat,
	// token berprefix ciphertext.
	for _, body := range []akspenToolsAPIConfig{
		{Enabled: true},
		{Enabled: true, BaseURL: "http://127.0.0.1:25569"},
		{Enabled: true, BaseURL: saved.BaseURL, Token: aiStoredKeyPrefix + "x"},
	} {
		if _, ok, _ := s.prepareToolsAPIConfigForStorage(body, saved); ok {
			t.Errorf("prepare(%+v) ok, want ditolak", body)
		}
	}
	// Payload GET tidak pernah memuat token.
	payload := toolsAPIConfigPayload(akspenToolsAPIConfig{
		Enabled: true, BaseURL: saved.BaseURL, Token: "rahasia"})
	raw, _ := json.Marshal(payload)
	if strings.Contains(string(raw), "rahasia") ||
		payload["token_configured"] != true {
		t.Fatalf("payload GET membocorkan token: %s", raw)
	}
}

func toolsAPIHandlerRequest(s *server, target string) map[string]any {
	router := chi.NewRouter()
	router.Get("/api/v1/tools/entries", s.listToolsEntries)
	router.Get("/api/v1/tools/entries/{type}/{term}", s.getToolsEntry)
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, target, nil))
	var body map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &body)
	body["_status"] = float64(rec.Code)
	return body
}

func TestToolsAPIFallbackLocal(t *testing.T) {
	// Belum dikonfigurasi (pool nil, tanpa override): fallback.
	s := toolsAPIServer()
	body := toolsAPIHandlerRequest(s,
		"/api/v1/tools/entries?q=besar+kepala&type=idiom")
	if body["source"] != "local_fallback" || body["count"] != float64(1) {
		t.Fatalf("fallback search = %v", body)
	}
	kamus := toolsAPIHandlerRequest(s,
		"/api/v1/tools/entries/ipa/cahaya")
	if kamus["found"] != true || kamus["source"] != "local_fallback" {
		t.Fatalf("fallback kamus = %v", kamus)
	}
	miss := toolsAPIHandlerRequest(s,
		"/api/v1/tools/entries/idiom/kepal")
	if miss["_status"] != float64(http.StatusNotFound) ||
		miss["error"] != "entry_not_found" {
		t.Fatalf("fallback miss = %v", miss)
	}

	// Panel mati (port tertutup): tetap fallback, bukan error.
	dead := httptest.NewServer(http.HandlerFunc(
		func(http.ResponseWriter, *http.Request) {}))
	deadURL := dead.URL
	dead.Close()
	s.toolsAPIConfigOverride = &akspenToolsAPIConfig{
		Enabled: true, BaseURL: deadURL, Token: "token-x"}
	s.toolsAPIClientOverride = &http.Client{Timeout: time.Second}
	body = toolsAPIHandlerRequest(s, "/api/v1/tools/entries?q=rindu")
	if body["source"] != "local_fallback" {
		t.Fatalf("panel mati harus fallback: %v", body)
	}
}

func TestToolsAPIProxyPanel(t *testing.T) {
	var gotAuth, gotQuery string
	panel := httptest.NewServer(http.HandlerFunc(
		func(w http.ResponseWriter, r *http.Request) {
			gotAuth = r.Header.Get("Authorization")
			gotQuery = r.URL.RawQuery
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"ok":true,"query":"rindu",` +
				`"type":"all","count":1,"results":[{"type":"kosakata",` +
				`"term":"rindu","meaning":"kangen","example":"",` +
				`"detail":""}]}`))
		}))
	defer panel.Close()

	s := toolsAPIServer()
	s.toolsAPIConfigOverride = &akspenToolsAPIConfig{
		Enabled: true, BaseURL: panel.URL, Token: "token-panel"}
	s.toolsAPIClientOverride = panel.Client()
	body := toolsAPIHandlerRequest(s, "/api/v1/tools/entries?q=rindu")
	if body["source"] != "panel" || body["count"] != float64(1) {
		t.Fatalf("proxy panel = %v", body)
	}
	if gotAuth != "Bearer token-panel" {
		t.Fatalf("auth ke panel = %q", gotAuth)
	}
	if !strings.Contains(gotQuery, "q=rindu") {
		t.Fatalf("query ke panel = %q", gotQuery)
	}

	// Panel lama (404 endpoint baru) jatuh ke fallback lokal.
	old := httptest.NewServer(http.HandlerFunc(
		func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(http.StatusNotFound)
			_, _ = w.Write([]byte(`{"ok":false,"error":"not_found"}`))
		}))
	defer old.Close()
	s.toolsAPIConfigOverride.BaseURL = old.URL
	s.toolsAPIClientOverride = old.Client()
	body = toolsAPIHandlerRequest(s, "/api/v1/tools/entries?q=rindu")
	if body["source"] != "local_fallback" {
		t.Fatalf("panel lama harus fallback: %v", body)
	}
}

func TestToolsAPITimeoutPendek(t *testing.T) {
	slow := httptest.NewServer(http.HandlerFunc(
		func(w http.ResponseWriter, r *http.Request) {
			time.Sleep(2 * time.Second)
			_, _ = w.Write([]byte(`{"ok":true}`))
		}))
	defer slow.Close()

	old := toolsAPITimeout
	toolsAPITimeout = 100 * time.Millisecond
	defer func() { toolsAPITimeout = old }()

	s := toolsAPIServer()
	s.toolsAPIClientOverride = slow.Client()
	start := time.Now()
	_, err := s.fetchToolsAPI(context.Background(),
		akspenToolsAPIConfig{Enabled: true, BaseURL: slow.URL},
		"/v1/health", nil)
	if err == nil || err.Error() != "timeout" {
		t.Fatalf("fetch lambat err = %v, want timeout", err)
	}
	if elapsed := time.Since(start); elapsed > time.Second {
		t.Fatalf("timeout terlalu lama: %v", elapsed)
	}
}

func TestToolsAPIProbeBedakanTokenSalah(t *testing.T) {
	panel := httptest.NewServer(http.HandlerFunc(
		func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			if r.URL.Path == "/v1/health" {
				_, _ = w.Write([]byte(
					`{"ok":true,"version":"1.6.0","auth_required":true}`))
				return
			}
			if r.Header.Get("Authorization") != "Bearer token-benar" {
				w.WriteHeader(http.StatusUnauthorized)
				_, _ = w.Write([]byte(`{"ok":false}`))
				return
			}
			_, _ = w.Write([]byte(`{"ok":true,"count":0,"results":[]}`))
		}))
	defer panel.Close()

	s := toolsAPIServer()
	s.toolsAPIClientOverride = panel.Client()
	req := httptest.NewRequest(http.MethodGet, "/admin/tools-api/status", nil)

	salah := s.probeToolsAPI(req, akspenToolsAPIConfig{
		BaseURL: panel.URL, Token: "token-salah"})
	if salah["reachable"] != true || salah["auth_ok"] != false ||
		salah["error"] != "unauthorized" {
		t.Fatalf("probe token salah = %v", salah)
	}
	benar := s.probeToolsAPI(req, akspenToolsAPIConfig{
		BaseURL: panel.URL, Token: "token-benar"})
	if benar["reachable"] != true || benar["auth_ok"] != true {
		t.Fatalf("probe token benar = %v", benar)
	}
}

func TestToolsAPINewTypesAndLimit(t *testing.T) {
	s := toolsAPIServer()
	// Type dataset baru diterima dan fallback lokal menjawab.
	for _, typ := range []string{
		"istilah", "kolokasi", "aksara", "bahasa-daerah",
	} {
		body := toolsAPIHandlerRequest(s,
			"/api/v1/tools/entries?type="+typ)
		if body["_status"] != float64(http.StatusOK) ||
			body["source"] != "local_fallback" ||
			body["count"] == float64(0) {
			t.Errorf("type %s fallback = %v", typ, body)
		}
	}
	lookup := toolsAPIHandlerRequest(s,
		"/api/v1/tools/entries/bahasa-daerah/mangan")
	if lookup["found"] != true {
		t.Fatalf("lookup bahasa-daerah = %v", lookup)
	}
	// Type tak dikenal tetap ditolak; limit dipangkas ke 100.
	bad := toolsAPIHandlerRequest(s, "/api/v1/tools/entries?type=ngawur")
	if bad["_status"] != float64(http.StatusBadRequest) {
		t.Fatalf("type ngawur = %v", bad)
	}
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet,
		"/api/v1/tools/entries?type=idiom&limit=500&offset=-3", nil)
	_, _, limit, offset, ok := parseToolsAPIQuery(rec, req)
	if !ok || limit != 100 || offset != 0 {
		t.Fatalf("parse limit/offset = %d/%d ok=%v", limit, offset, ok)
	}
}
