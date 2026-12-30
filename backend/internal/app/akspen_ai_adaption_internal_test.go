package app

// Unit provider AI "adaption" (Adaption Labs /responses):
// bentuk request + parse respons, validasi tipe provider di
// panel (format providers maupun legacy), fallback rantai
// panel tetap jalan sesudah slot adaption, dan klien terjaga
// varian panjang untuk anggaran gen-novel-bab. Request diuji
// lewat httptest dengan klien yang di-inject (pola cover):
// produksi tetap aiGuardedHTTPClient yang menolak localhost.

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"novelovia/backend/internal/config"
)

func TestAdaptionGenerateRequestAndParse(t *testing.T) {
	var gotPath, gotAuth, gotContentType string
	var gotBody map[string]any
	srv := httptest.NewServer(http.HandlerFunc(
		func(w http.ResponseWriter, r *http.Request) {
			gotPath = r.URL.Path
			gotAuth = r.Header.Get("Authorization")
			gotContentType = r.Header.Get("Content-Type")
			raw, _ := io.ReadAll(r.Body)
			_ = json.Unmarshal(raw, &gotBody)
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(
				`{"output_text":"Bab satu dimulai di mercusuar."}`))
		}))
	defer srv.Close()

	cfg := akspenAIConfig{Provider: "adaption", Model: "adaption-model",
		APIKey: "panel-key", BaseURL: srv.URL + "/api/v1"}
	history := []akspenAIMessage{
		{Role: "user", Content: "buatkan bab pembuka"},
		{Role: "assistant", Content: "siap, genrenya apa?"},
	}
	reply, err := adaptionGenerate(context.Background(), cfg,
		"sistem prompt", history, "romansa, target 2000 kata",
		6500, srv.Client())
	if err != nil {
		t.Fatal(err)
	}
	if reply != "Bab satu dimulai di mercusuar." {
		t.Fatalf("reply = %q", reply)
	}
	if gotPath != "/api/v1/responses" {
		t.Errorf("path = %q, want /api/v1/responses", gotPath)
	}
	if gotAuth != "Bearer panel-key" {
		t.Errorf("Authorization = %q", gotAuth)
	}
	if gotContentType != "application/json" {
		t.Errorf("Content-Type = %q", gotContentType)
	}
	if gotBody["model"] != "adaption-model" ||
		gotBody["instructions"] != "sistem prompt" ||
		gotBody["max_output_tokens"] != float64(6500) ||
		gotBody["temperature"] != 0.7 ||
		gotBody["store"] != false {
		t.Errorf("body salah: %v", gotBody)
	}
	input, _ := gotBody["input"].([]any)
	if len(input) != 3 {
		t.Fatalf("input = %v, want riwayat 2 + pesan baru", gotBody["input"])
	}
	wantInput := []struct{ role, content string }{
		{"user", "buatkan bab pembuka"},
		{"assistant", "siap, genrenya apa?"},
		{"user", "romansa, target 2000 kata"},
	}
	for i, want := range wantInput {
		item, _ := input[i].(map[string]any)
		if item["role"] != want.role || item["content"] != want.content {
			t.Errorf("input[%d] = %v, want %s/%s",
				i, item, want.role, want.content)
		}
	}
	// Key panel tidak boleh ikut di badan request.
	raw, _ := json.Marshal(gotBody)
	if strings.Contains(string(raw), "panel-key") {
		t.Errorf("body membocorkan key: %s", raw)
	}
}

func TestAdaptionGenerateUpstreamError(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(
		func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(http.StatusBadGateway)
			_, _ = w.Write([]byte(`{"error":"detail akun rahasia"}`))
		}))
	defer srv.Close()
	_, err := adaptionGenerate(context.Background(),
		akspenAIConfig{Provider: "adaption", Model: "m",
			APIKey: "k", BaseURL: srv.URL},
		"sistem", nil, "halo", 100, srv.Client())
	if !errors.Is(err, errGeminiUpstream) {
		t.Fatalf("err = %v, want errGeminiUpstream", err)
	}
	if strings.Contains(err.Error(), "rahasia") {
		t.Fatalf("error membocorkan badan upstream: %v", err)
	}
}

func TestAdaptionParseReply(t *testing.T) {
	cases := []struct {
		name string
		body string
		want string
		err  error
	}{
		{"output_text", `{"output_text":"  halo dunia  "}`, "halo dunia", nil},
		{"output array", `{"output":[{"type":"reasoning","content":` +
			`[{"type":"reasoning_text","text":"abaikan"}]},` +
			`{"type":"message","content":[` +
			`{"type":"output_text","text":"bagian satu "},` +
			`{"type":"text","text":"bagian dua"}]}]}`,
			"bagian satu bagian dua", nil},
		{"output_text menang", `{"output_text":"utama","output":` +
			`[{"content":[{"type":"output_text","text":"cadangan"}]}]}`,
			"utama", nil},
		{"kosong", `{"output":[]}`, "", errGeminiEmpty},
		{"tanpa teks", `{"output":[{"content":` +
			`[{"type":"refusal","text":"tidak"}]}]}`, "", errGeminiEmpty},
		{"json rusak", `{bukan json`, "", errGeminiUpstream},
	}
	for _, tc := range cases {
		got, err := adaptionParseReply([]byte(tc.body))
		if tc.err != nil {
			if !errors.Is(err, tc.err) {
				t.Errorf("%s: err = %v, want %v", tc.name, err, tc.err)
			}
			continue
		}
		if err != nil || got != tc.want {
			t.Errorf("%s: got %q err %v, want %q", tc.name, got, err, tc.want)
		}
	}
	if adaptionDefaultBaseURL != "https://api.prod.adaptionlabs.ai/api/v1" {
		t.Errorf("base bawaan adaption = %q", adaptionDefaultBaseURL)
	}
	if !validAIBaseURL(adaptionDefaultBaseURL) {
		t.Error("base bawaan adaption harus lolos validAIBaseURL")
	}
}

func TestAdaptionProviderValidation(t *testing.T) {
	stubPublicAIResolver(t)
	s := aiProvidersServer()
	// Format providers: adaption sah di urutan mana pun,
	// termasuk base_url kosong (host bawaan) dan override
	// https publik.
	built, ok := s.buildAIConfigFromProviders(context.Background(),
		akspenAIConfig{Providers: []akspenAIProvider{
			{Name: "Adaption", Provider: "Adaption", Model: "adaption-model",
				APIKey: "key-a"},
			{Provider: "openai", Model: "o1", APIKey: "key-o",
				BaseURL: "https://api.example.com/v1"},
			{Provider: "adaption", Model: "adaption-2", APIKey: "key-b",
				BaseURL: "https://api.prod.adaptionlabs.ai/api/v1"},
		}}, akspenAIConfig{})
	if !ok {
		t.Fatal("providers adaption ditolak")
	}
	if built.Providers[0].Provider != "adaption" ||
		built.Provider != "adaption" || built.FallbackProvider != "openai" ||
		built.Fallback2Provider != "adaption" {
		t.Fatalf("cermin legacy adaption salah: %+v", built)
	}
	// Rantai mempertahankan urutan panel persis.
	eff := s.effectiveAIConfigFromSaved(storeAIConfig(t, s, built))
	if got := strings.Join(chainModels(aiProviderChain(eff)), ","); got != "adaption-model,o1,adaption-2" {
		t.Fatalf("rantai = %s", got)
	}
	// Base URL privat tetap ditolak untuk adaption.
	if _, ok := s.buildAIConfigFromProviders(context.Background(),
		akspenAIConfig{Providers: []akspenAIProvider{
			{Provider: "adaption", Model: "m", APIKey: "k",
				BaseURL: "https://127.0.0.1/api/v1"}}},
		akspenAIConfig{}); ok {
		t.Fatal("base privat adaption harus ditolak")
	}
	// Format legacy: utama + kedua cadangan boleh adaption.
	legacy, ok := buildAIConfigFromLegacy(context.Background(),
		akspenAIConfig{
			Provider: "adaption", Model: "m1", APIKey: "k1",
			FallbackProvider: "adaption", FallbackModel: "m2",
			FallbackAPIKey:    "k2",
			Fallback2Provider: "gemini", Fallback2Model: "g1",
			Fallback2APIKey: "k3",
		}, akspenAIConfig{})
	if !ok {
		t.Fatal("legacy adaption ditolak")
	}
	if legacy.Provider != "adaption" || legacy.FallbackProvider != "adaption" {
		t.Fatalf("legacy adaption salah: %+v", legacy)
	}
	// Tipe asing tetap ditolak di kedua format.
	if validAIProviderType("lain") || validAIProviderType("") {
		t.Fatal("tipe asing harus tidak valid")
	}
}

// Slot adaption yang base URL-nya tidak diizinkan tidak pernah
// dihubungi dan rantai lanjut ke provider berikutnya sesuai
// urutan panel (fallback tetap jalan), termasuk di anggaran
// panjang aiGenerateTimeout.
func TestAdaptionChainFallbackToNextProvider(t *testing.T) {
	gemini := newMockGemini(t)
	s := &server{cfg: config.Config{GeminiBaseURL: gemini.server.URL}}
	cfg := akspenAIConfig{Providers: []akspenAIProvider{
		{ID: "a", Provider: "adaption", Model: "adaption-model",
			APIKey: "key-a", BaseURL: "https://127.0.0.1/api/v1"},
		{ID: "g", Provider: "gemini", Model: "gemini-2.0-flash",
			APIKey: "key-g"},
	}}
	reply, err := s.aiGenerateTimeout(context.Background(), cfg,
		"sistem", nil, "halo", 6500, akspenAILongTotalTimeout)
	if err != nil {
		t.Fatal(err)
	}
	if reply != gemini.reply || gemini.calls != 1 {
		t.Fatalf("fallback gemini tidak melayani: reply=%q calls=%d",
			reply, gemini.calls)
	}
}

func TestAIGuardedLongClientTimeouts(t *testing.T) {
	if akspenAILongTotalTimeout != 240*time.Second {
		t.Fatalf("anggaran panjang = %v, want 240s", akspenAILongTotalTimeout)
	}
	long := aiGuardedHTTPLongClient()
	if long.Timeout <= akspenAILongTotalTimeout {
		t.Fatalf("klien panjang timeout = %v, harus di atas anggaran %v",
			long.Timeout, akspenAILongTotalTimeout)
	}
	transport, ok := long.Transport.(*http.Transport)
	if !ok {
		t.Fatal("transport klien panjang bukan *http.Transport")
	}
	if transport.ResponseHeaderTimeout <= akspenAILongTotalTimeout {
		t.Fatalf("ResponseHeaderTimeout panjang = %v, bakal motong bab",
			transport.ResponseHeaderTimeout)
	}
	// Klien biasa tidak berubah plafonnya.
	if aiGuardedClientFor(false) != aiGuardedHTTPClient() ||
		aiGuardedClientFor(true) != aiGuardedHTTPLongClient() {
		t.Fatal("pemilihan klien terjaga salah")
	}
	// Jendela request bot analyze mengikuti anggaran panjang.
	if got := requestTimeoutForPath(http.MethodPost,
		"/api/v1/bot/analyze"); got != akspenAILongTotalTimeout+20*time.Second {
		t.Fatalf("timeout /bot/analyze = %v, want %v",
			got, akspenAILongTotalTimeout+20*time.Second)
	}
}
