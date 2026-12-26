package app

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func aiAnalyzeRequest(t *testing.T, s *server, payload map[string]string) (
	*httptest.ResponseRecorder, map[string]any) {
	t.Helper()
	raw, _ := json.Marshal(payload)
	req := httptest.NewRequest(http.MethodPost,
		"/api/v1/akspen-ai/analyze", strings.NewReader(string(raw)))
	req = req.WithContext(context.WithValue(req.Context(),
		userCtxKey, user{ID: "user-1"}))
	rec := httptest.NewRecorder()
	s.akspenAIAnalyze(rec, req)
	var body map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &body)
	return rec, body
}

func TestAkspenAIAnalyzeSharesQuota(t *testing.T) {
	store := &fakeAIStore{}
	gemini := newMockGemini(t)
	s := aiTestServer(store, gemini, 1)
	text := strings.Repeat("Rani menatap hujan di jendela kamar. ", 5)
	rec, body := aiAnalyzeRequest(t, s,
		map[string]string{"kind": "bab", "text": text})
	if rec.Code != http.StatusOK || body["reply"] == "" {
		t.Fatalf("analisis bab: %d %v", rec.Code, body)
	}
	// Format card ringkas + batas token hemat harus terkirim.
	system, _ := gemini.lastBody["systemInstruction"].(map[string]any)
	parts, _ := system["parts"].([]any)
	prompt, _ := parts[0].(map[string]any)["text"].(string)
	for _, want := range []string{"Skor:", "Ringkas:", "Kekuatan:",
		"Masalah:", "Saran:", "maks 130 kata", "DILARANG memakai markdown"} {
		if !strings.Contains(prompt, want) {
			t.Errorf("prompt analisis tidak memuat %q", want)
		}
	}
	gen, _ := gemini.lastBody["generationConfig"].(map[string]any)
	if gen["maxOutputTokens"] != float64(384) {
		t.Errorf("maxOutputTokens = %v, mau 384", gen["maxOutputTokens"])
	}
	// Kuota bersama: prompt berikutnya kena batas yang sama.
	rec, _ = aiAnalyzeRequest(t, s,
		map[string]string{"kind": "prompt", "tema": "horor"})
	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("kuota bersama harus 429, dapat %d", rec.Code)
	}
}

func TestAkspenAIAnalyzeInvalid(t *testing.T) {
	s := aiTestServer(&fakeAIStore{}, newMockGemini(t), 5)
	rec, _ := aiAnalyzeRequest(t, s,
		map[string]string{"kind": "dialog", "text": "pendek"})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("teks pendek harus 400, dapat %d", rec.Code)
	}
	rec, _ = aiAnalyzeRequest(t, s,
		map[string]string{"kind": "ngaco", "text": strings.Repeat("x", 100)})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("kind ngaco harus 400, dapat %d", rec.Code)
	}
}

// Tools Kepenulisan tahap 1: kind diagnosis/generatif baru
// diterima handler yang sama (kuota bersama), format blurb
// terkunci supaya frontend bisa merendernya rapi.
func TestAkspenAIAnalyzeKepenulisanKinds(t *testing.T) {
	text := strings.Repeat("Rani menatap hujan di jendela kamar sambil memegang surat lama. ", 3)
	for _, kind := range []string{
		"kemiripan", "konsistensi", "plothole", "showtell", "pov",
		"blurb", "outline",
	} {
		s := aiTestServer(&fakeAIStore{}, newMockGemini(t), 5)
		rec, body := aiAnalyzeRequest(t, s,
			map[string]string{"kind": kind, "text": text})
		if rec.Code != http.StatusOK || body["reply"] == "" {
			t.Fatalf("kind %s: %d %v", kind, rec.Code, body)
		}
		if body["kind"] != kind {
			t.Fatalf("kind %s: balasan kind %v", kind, body["kind"])
		}
	}
	gemini := newMockGemini(t)
	s := aiTestServer(&fakeAIStore{}, gemini, 5)
	rec, _ := aiAnalyzeRequest(t, s,
		map[string]string{"kind": "blurb", "text": text})
	if rec.Code != http.StatusOK {
		t.Fatalf("blurb: %d", rec.Code)
	}
	system, _ := gemini.lastBody["systemInstruction"].(map[string]any)
	parts, _ := system["parts"].([]any)
	prompt, _ := parts[0].(map[string]any)["text"].(string)
	for _, want := range []string{"Judul:", "Logline:", "Blurb:", "Hook:", "tanpa spoiler"} {
		if !strings.Contains(prompt, want) {
			t.Errorf("prompt blurb tidak memuat %q", want)
		}
	}
}
