package app

// Unit bot WA (000134): normalisasi nomor, gerbang token
// X-Bot-Token, dan penolakan nomor tidak valid sebelum menyentuh
// database. Alur DB (taut/me/quiz/submit) diuji integrasi di
// akspen_bot_integration_test.go bila TEST_DATABASE_URL ada.

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestNormalizeAkspenBotPhone(t *testing.T) {
	valid := map[string]string{
		"6281234567890":                   "6281234567890",
		"+6281234567890":                  "6281234567890",
		"+62 812-3456-7890":               "6281234567890",
		"0812 3456 7890":                  "6281234567890",
		"0812.3456.7890":                  "6281234567890",
		"(0812) 34567890":                 "6281234567890",
		"006281234567890":                 "6281234567890",
		"6281234567890@s.whatsapp.net":    "6281234567890",
		"6281234567890:12@s.whatsapp.net": "6281234567890",
		"  +1 (415) 555-0132 ":            "14155550132",
	}
	for raw, want := range valid {
		got, ok := normalizeAkspenBotPhone(raw)
		if !ok || got != want {
			t.Errorf("normalize %q = %q,%v want %q,true", raw, got, ok, want)
		}
	}
	invalid := []string{
		"", "   ", "abc", "0812", "+62", "12345678",
		"6281234567890123", // 16 digit > E.164
		"62-812-3456-78a0", "++6281234567890",
		"0", "@s.whatsapp.net", "phone:6281234567890",
	}
	for _, raw := range invalid {
		if got, ok := normalizeAkspenBotPhone(raw); ok {
			t.Errorf("normalize %q = %q,true want invalid", raw, got)
		}
	}
}

func TestAkspenBotTokenOK(t *testing.T) {
	s := &server{}
	t.Setenv("AKSPEN_BOT_TOKEN", "")
	if configured, ok := s.akspenBotTokenOK(context.Background(), "apa-pun"); configured || ok {
		t.Fatalf("env kosong: configured=%v ok=%v, want false,false",
			configured, ok)
	}
	t.Setenv("AKSPEN_BOT_TOKEN", "token-rahasia-tes")
	if configured, ok := s.akspenBotTokenOK(context.Background(), "token-rahasia-tes"); !configured || !ok {
		t.Fatalf("token benar: configured=%v ok=%v", configured, ok)
	}
	if _, ok := s.akspenBotTokenOK(context.Background(), " token-rahasia-tes "); !ok {
		t.Fatal("token benar ber-spasi tepi harus diterima")
	}
	for _, got := range []string{"", "salah", "token-rahasia-tes-x"} {
		if configured, ok := s.akspenBotTokenOK(context.Background(), got); !configured || ok {
			t.Fatalf("token %q: configured=%v ok=%v, want true,false",
				got, configured, ok)
		}
	}
}

func botGateRequest(t *testing.T, token string) (int, map[string]any) {
	t.Helper()
	s := &server{}
	handler := s.requireAkspenBotToken(http.HandlerFunc(
		func(w http.ResponseWriter, r *http.Request) {
			writeJSON(w, http.StatusOK, map[string]any{"ok": true})
		}))
	req := httptest.NewRequest(http.MethodGet, "/api/v1/bot/me", nil)
	if token != "" {
		req.Header.Set("X-Bot-Token", token)
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	var body map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &body)
	return rec.Code, body
}

func TestRequireAkspenBotToken(t *testing.T) {
	t.Setenv("AKSPEN_BOT_TOKEN", "")
	if code, body := botGateRequest(t, "apa-pun"); code != http.StatusServiceUnavailable ||
		body["error"] != "bot_not_configured" {
		t.Fatalf("belum dikonfigurasi: %d %v", code, body)
	}
	t.Setenv("AKSPEN_BOT_TOKEN", "token-rahasia-tes")
	if code, body := botGateRequest(t, ""); code != http.StatusUnauthorized ||
		body["error"] != "unauthorized" {
		t.Fatalf("tanpa header: %d %v", code, body)
	}
	if code, body := botGateRequest(t, "salah"); code != http.StatusUnauthorized ||
		body["error"] != "unauthorized" {
		t.Fatalf("token salah: %d %v", code, body)
	}
	if code, body := botGateRequest(t, "token-rahasia-tes"); code != http.StatusOK ||
		body["ok"] != true {
		t.Fatalf("token benar: %d %v", code, body)
	}
}

// Nomor tidak valid ditolak 400 invalid_phone di semua handler
// bot sebelum query apa pun (pool nil di sini membuktikan tidak
// ada akses DB pada jalur ini).
func TestAkspenBotInvalidPhone(t *testing.T) {
	s := &server{}
	cases := []struct {
		name    string
		handler http.HandlerFunc
		method  string
		target  string
		body    string
	}{
		{"link", s.akspenBotLink, http.MethodPost, "/api/v1/bot/link",
			`{"phone":"abc","email":"a@b.co","password":"x"}`},
		{"unlink", s.akspenBotUnlink, http.MethodDelete, "/api/v1/bot/link",
			`{"phone":""}`},
		{"me", s.akspenBotMe, http.MethodGet, "/api/v1/bot/me?phone=0812", ""},
		{"me tanpa phone", s.akspenBotMe, http.MethodGet, "/api/v1/bot/me", ""},
		{"quiz", s.akspenBotQuiz, http.MethodGet,
			"/api/v1/bot/quiz/materi?phone=xyz", ""},
		{"quiz submit", s.akspenBotQuizSubmit, http.MethodPost,
			"/api/v1/bot/quiz/materi/submit",
			`{"phone":"123","answers":[0],"session_id":"x"}`},
	}
	for _, c := range cases {
		var req *http.Request
		if c.body != "" {
			req = httptest.NewRequest(c.method, c.target,
				strings.NewReader(c.body))
		} else {
			req = httptest.NewRequest(c.method, c.target, nil)
		}
		rec := httptest.NewRecorder()
		c.handler(rec, req)
		var body map[string]any
		_ = json.Unmarshal(rec.Body.Bytes(), &body)
		if rec.Code != http.StatusBadRequest || body["error"] != "invalid_phone" {
			t.Errorf("%s: %d %v, want 400 invalid_phone", c.name, rec.Code, body)
		}
	}
}

func TestBotTokenPanelHelpers(t *testing.T) {
	if !validBotToken("token-bot-1234567890") {
		t.Fatal("token sah ditolak")
	}
	for _, bad := range []string{"", "pendek", "ada spasi di token ini",
		aiStoredKeyPrefix + "AAAAAAAAAAAAAAAA"} {
		if validBotToken(bad) {
			t.Fatalf("token tidak sah diterima: %q", bad)
		}
	}
	a, err := generateBotToken()
	if err != nil || !validBotToken(a) {
		t.Fatalf("generate: %q %v", a, err)
	}
	b, _ := generateBotToken()
	if a == b {
		t.Fatal("generate dua kali sama")
	}
	// Tersimpan terenkripsi, terbaca balik persis.
	s := &server{}
	s.cfg.JWTSecret = "jwt-tes"
	enc, err := s.encryptAIStoredKey(botTokenSlot, a)
	if err != nil || !strings.HasPrefix(enc, aiStoredKeyPrefix) ||
		strings.Contains(enc, a) {
		t.Fatalf("enkripsi token: %q %v", enc, err)
	}
	if got := s.decryptAIStoredKey(botTokenSlot, enc); got != a {
		t.Fatalf("dekripsi token = %q", got)
	}
	resp := botTokenAdminResponse(a, "panel")
	if resp["configured"] != true || resp["source"] != "panel" ||
		resp["token"] != a {
		t.Fatalf("respons panel: %v", resp)
	}
	if resp := botTokenAdminResponse("", "panel"); resp["configured"] != false {
		t.Fatalf("respons kosong: %v", resp)
	}
}
