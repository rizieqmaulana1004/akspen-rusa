package app

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func aiNovelRequest(t *testing.T, s *server, payload map[string]any,
	auth bool) (*httptest.ResponseRecorder, map[string]any) {
	t.Helper()
	raw, _ := json.Marshal(payload)
	req := httptest.NewRequest(http.MethodPost,
		"/api/v1/akspen-ai/novel", strings.NewReader(string(raw)))
	if auth {
		req = req.WithContext(context.WithValue(req.Context(),
			userCtxKey, user{ID: "user-1"}))
	}
	rec := httptest.NewRecorder()
	s.akspenAINovel(rec, req)
	var body map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &body)
	return rec, body
}

func aiNovelOutlinePayload() map[string]any {
	return map[string]any{
		"step": "outline", "tema": "penjaga mercusuar dan surat lama",
		"genre": "romansa fantasi", "judul": "Mercusuar Terakhir",
	}
}

func aiNovelBabPayload() map[string]any {
	payload := aiNovelOutlinePayload()
	payload["step"] = "bab"
	payload["outline"] = "Bab 1 — Kedatangan: Rani tiba di kota asing " +
		"dan menemukan surat tanpa pengirim. Hook: nama Rani tertulis di surat itu."
	payload["words"] = 2000
	return payload
}

// geminiSystemPrompt + geminiUserMessage membaca prompt yang
// benar-benar terkirim ke mock provider.
func geminiSystemPrompt(t *testing.T, gemini *mockGemini) string {
	t.Helper()
	system, _ := gemini.lastBody["systemInstruction"].(map[string]any)
	parts, _ := system["parts"].([]any)
	if len(parts) == 0 {
		t.Fatalf("systemInstruction kosong: %v", gemini.lastBody)
	}
	prompt, _ := parts[0].(map[string]any)["text"].(string)
	return prompt
}

func geminiUserMessage(t *testing.T, gemini *mockGemini) string {
	t.Helper()
	contents, _ := gemini.lastBody["contents"].([]any)
	if len(contents) == 0 {
		t.Fatalf("contents kosong: %v", gemini.lastBody)
	}
	last, _ := contents[len(contents)-1].(map[string]any)
	parts, _ := last["parts"].([]any)
	if len(parts) == 0 {
		t.Fatalf("contents terakhir kosong: %v", last)
	}
	text, _ := parts[0].(map[string]any)["text"].(string)
	return text
}

func TestAkspenAINovelOutlineSuccess(t *testing.T) {
	store := &fakeAIStore{}
	gemini := newMockGemini(t)
	s := aiTestServer(store, gemini, 20)
	rec, body := aiNovelRequest(t, s, aiNovelOutlinePayload(), true)
	if rec.Code != http.StatusOK || body["reply"] == "" {
		t.Fatalf("outline: %d %v", rec.Code, body)
	}
	if body["step"] != "outline" {
		t.Fatalf("step balasan = %v", body["step"])
	}
	usage, _ := body["usage"].(map[string]any)
	if usage["used_today"] != float64(1) ||
		usage["daily_limit"] != float64(20) ||
		usage["remaining"] != float64(19) {
		t.Fatalf("usage = %v", usage)
	}
	// Prompt kind bot gen-novel-outline dipakai apa adanya,
	// bahan terstruktur berlabel.
	prompt := geminiSystemPrompt(t, gemini)
	for _, want := range []string{"Bab-per-Bab", "Logline"} {
		if !strings.Contains(prompt, want) {
			t.Errorf("prompt outline tidak memuat %q", want)
		}
	}
	message := geminiUserMessage(t, gemini)
	for _, want := range []string{
		"Tema: penjaga mercusuar dan surat lama",
		"Genre: romansa fantasi",
		"Judul: Mercusuar Terakhir",
	} {
		if !strings.Contains(message, want) {
			t.Errorf("bahan outline tidak memuat %q: %q", want, message)
		}
	}
	gen, _ := gemini.lastBody["generationConfig"].(map[string]any)
	if gen["maxOutputTokens"] != float64(1800) {
		t.Errorf("maxOutputTokens = %v, mau 1800", gen["maxOutputTokens"])
	}
	// Kuota tercatat dengan penanda [novel-ai] (disaring dari
	// riwayat chat), bukan isi bahan member.
	if len(store.messages) != 1 ||
		!strings.HasPrefix(store.messages[0].Content, "[novel-ai] ") {
		t.Fatalf("penanda kuota = %+v", store.messages)
	}
}

func TestAkspenAINovelBabSuccess(t *testing.T) {
	store := &fakeAIStore{}
	gemini := newMockGemini(t)
	s := aiTestServer(store, gemini, 20)
	rec, body := aiNovelRequest(t, s, aiNovelBabPayload(), true)
	if rec.Code != http.StatusOK || body["reply"] == "" {
		t.Fatalf("bab: %d %v", rec.Code, body)
	}
	if body["step"] != "bab" {
		t.Fatalf("step balasan = %v", body["step"])
	}
	prompt := geminiSystemPrompt(t, gemini)
	for _, want := range []string{"SATU BAB NOVEL UTUH", "1000-3000 kata"} {
		if !strings.Contains(prompt, want) {
			t.Errorf("prompt bab tidak memuat %q", want)
		}
	}
	message := geminiUserMessage(t, gemini)
	for _, want := range []string{
		"Tema: penjaga mercusuar dan surat lama",
		"Genre: romansa fantasi",
		"Judul: Mercusuar Terakhir",
		"Target kata bab ini: 2000 kata",
		"Outline novel (ambil bagian bab ini saja):",
		"Rani tiba di kota asing",
	} {
		if !strings.Contains(message, want) {
			t.Errorf("bahan bab tidak memuat %q: %q", want, message)
		}
	}
	gen, _ := gemini.lastBody["generationConfig"].(map[string]any)
	if gen["maxOutputTokens"] != float64(6500) {
		t.Errorf("maxOutputTokens = %v, mau 6500", gen["maxOutputTokens"])
	}
	if len(store.messages) != 1 ||
		!strings.HasPrefix(store.messages[0].Content, "[novel-ai] ") {
		t.Fatalf("penanda kuota = %+v", store.messages)
	}
}

func TestAkspenAINovelValidation(t *testing.T) {
	cases := []struct {
		name    string
		mutate  func(map[string]any)
		wantErr string
	}{
		{"step ngaco", func(p map[string]any) { p["step"] = "ending" },
			"invalid_step"},
		{"step kosong", func(p map[string]any) { p["step"] = "" },
			"invalid_step"},
		{"tema kosong", func(p map[string]any) { p["tema"] = "  " },
			"invalid_tema"},
		{"tema kepanjangan", func(p map[string]any) {
			p["tema"] = strings.Repeat("a", akspenAINovelMaxTemaRunes+1)
		}, "invalid_tema"},
		{"genre kosong", func(p map[string]any) { p["genre"] = "" },
			"invalid_genre"},
		{"genre kepanjangan", func(p map[string]any) {
			p["genre"] = strings.Repeat("a", akspenAINovelMaxGenreRunes+1)
		}, "invalid_genre"},
		{"judul kosong", func(p map[string]any) { p["judul"] = "" },
			"invalid_judul"},
		{"judul kepanjangan", func(p map[string]any) {
			p["judul"] = strings.Repeat("a", akspenAINovelMaxJudulRunes+1)
		}, "invalid_judul"},
		{"bab outline kosong", func(p map[string]any) {
			p["step"] = "bab"
			p["words"] = 2000
		}, "invalid_outline"},
		{"bab outline kepanjangan", func(p map[string]any) {
			p["step"] = "bab"
			p["words"] = 2000
			p["outline"] = strings.Repeat("a",
				akspenAINovelMaxOutlineRunes+1)
		}, "invalid_outline"},
		{"bab words nol", func(p map[string]any) {
			p["step"] = "bab"
			p["outline"] = "Bab 1: Rani tiba."
		}, "invalid_words"},
		{"bab words kurang", func(p map[string]any) {
			p["step"] = "bab"
			p["outline"] = "Bab 1: Rani tiba."
			p["words"] = akspenAINovelMinWords - 1
		}, "invalid_words"},
		{"bab words lebih", func(p map[string]any) {
			p["step"] = "bab"
			p["outline"] = "Bab 1: Rani tiba."
			p["words"] = akspenAINovelMaxWords + 1
		}, "invalid_words"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			store := &fakeAIStore{}
			gemini := newMockGemini(t)
			s := aiTestServer(store, gemini, 20)
			payload := aiNovelOutlinePayload()
			c.mutate(payload)
			rec, body := aiNovelRequest(t, s, payload, true)
			if rec.Code != http.StatusBadRequest ||
				body["error"] != c.wantErr {
				t.Fatalf("status %d error %v, mau 400 %s",
					rec.Code, body["error"], c.wantErr)
			}
			// Validasi gagal tidak boleh membakar kuota atau
			// menembak provider.
			if gemini.calls != 0 || len(store.messages) != 0 {
				t.Fatalf("provider calls %d, kuota %d; harus nol",
					gemini.calls, len(store.messages))
			}
		})
	}
}

func TestAkspenAINovelAuthAndNotConfigured(t *testing.T) {
	store := &fakeAIStore{}
	gemini := newMockGemini(t)
	s := aiTestServer(store, gemini, 20)
	rec, body := aiNovelRequest(t, s, aiNovelOutlinePayload(), false)
	if rec.Code != http.StatusUnauthorized ||
		body["error"] != "unauthorized" {
		t.Fatalf("tanpa login: %d %v", rec.Code, body)
	}
	if gemini.calls != 0 || len(store.messages) != 0 {
		t.Fatalf("provider calls %d, kuota %d; harus nol",
			gemini.calls, len(store.messages))
	}

	s.cfg.GeminiAPIKey = ""
	rec, body = aiNovelRequest(t, s, aiNovelOutlinePayload(), true)
	if rec.Code != http.StatusServiceUnavailable ||
		body["error"] != "ai_not_configured" {
		t.Fatalf("AI belum terkonfigurasi: %d %v", rec.Code, body)
	}
	if gemini.calls != 0 || len(store.messages) != 0 {
		t.Fatalf("provider calls %d, kuota %d; harus nol",
			gemini.calls, len(store.messages))
	}
}

func TestAkspenAINovelQuotaLimit(t *testing.T) {
	store := &fakeAIStore{}
	gemini := newMockGemini(t)
	s := aiTestServer(store, gemini, 1)
	rec, _ := aiNovelRequest(t, s, aiNovelOutlinePayload(), true)
	if rec.Code != http.StatusOK {
		t.Fatalf("outline pertama: %d", rec.Code)
	}
	// Kuota bersama Nara: step berikutnya kena batas sama.
	rec, body := aiNovelRequest(t, s, aiNovelBabPayload(), true)
	if rec.Code != http.StatusTooManyRequests ||
		body["error"] != "ai_daily_limit_reached" {
		t.Fatalf("kuota habis: %d %v", rec.Code, body)
	}
	if rec.Header().Get("Retry-After") == "" {
		t.Errorf("429 tanpa Retry-After")
	}
	usage, _ := body["usage"].(map[string]any)
	if usage["used_today"] != float64(1) ||
		usage["remaining"] != float64(0) {
		t.Fatalf("usage 429 = %v", usage)
	}
	if gemini.calls != 1 {
		t.Fatalf("provider calls = %d, mau 1 (429 tidak menembak)",
			gemini.calls)
	}
}

func TestAkspenAINovelUpstreamRefund(t *testing.T) {
	store := &fakeAIStore{}
	gemini := newMockGemini(t)
	gemini.status = http.StatusInternalServerError
	s := aiTestServer(store, gemini, 1)
	rec, body := aiNovelRequest(t, s, aiNovelBabPayload(), true)
	if rec.Code != http.StatusBadGateway ||
		body["error"] != "ai_upstream_error" {
		t.Fatalf("upstream gagal: %d %v", rec.Code, body)
	}
	// Kuota dikembalikan: tidak ada sisa penanda, percobaan
	// berikutnya dengan provider sehat tetap bisa jalan
	// walau batas hariannya 1.
	if len(store.messages) != 0 {
		t.Fatalf("kuota tidak direfund: %+v", store.messages)
	}
	gemini.status = http.StatusOK
	rec, _ = aiNovelRequest(t, s, aiNovelBabPayload(), true)
	if rec.Code != http.StatusOK {
		t.Fatalf("sesudah refund harus bisa lagi: %d", rec.Code)
	}
}

func TestAkspenAINovelRequestTimeout(t *testing.T) {
	if got := requestTimeoutForPath(http.MethodPost,
		"/api/v1/akspen-ai/novel"); got != 260*time.Second {
		t.Errorf("POST novel timeout = %v, mau 260s", got)
	}
	if got := requestTimeoutForPath(http.MethodGet,
		"/api/v1/akspen-ai/novel"); got == 260*time.Second {
		t.Errorf("GET novel ikut jendela panjang: %v", got)
	}
}
