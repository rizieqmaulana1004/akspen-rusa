package app

// Unit cover premium bot WA: penyusunan prompt, penyaringan
// slot OpenAI-compatible dari rantai provider, percobaan
// berurutan images/generations (url/b64, gagal lanjut
// cadangan), dan handler gagal-semua = 502
// ai_image_unavailable + prompt cover.

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestAkspenBotCoverPrompt(t *testing.T) {
	// Prompt siap pakai menang dan tetap diberi kendala cover.
	prompt, ok := akspenBotCoverPrompt(akspenBotCoverRequest{
		Prompt: "a girl on a lighthouse at dusk", Title: "Diabaikan"})
	if !ok || !strings.HasPrefix(prompt, "a girl on a lighthouse") ||
		!strings.Contains(prompt, "2:3") ||
		!strings.Contains(prompt, "no text") {
		t.Errorf("prompt siap pakai = %q ok=%v", prompt, ok)
	}
	// Disusun dari judul/genre/sinopsis/gaya.
	prompt, ok = akspenBotCoverPrompt(akspenBotCoverRequest{
		Title: "Senja di Mercusuar", Genre: "romansa fantasi",
		Synopsis: "Penjaga mercusuar menerima surat dari masa depan.",
		Style:    "anime watercolor"})
	for _, want := range []string{"Senja di Mercusuar", "romansa fantasi",
		"surat dari masa depan", "anime watercolor", "2:3", "no watermark"} {
		if !ok || !strings.Contains(prompt, want) {
			t.Errorf("prompt tersusun %q tanpa %q (ok=%v)", prompt, want, ok)
		}
	}
	// Description alias synopsis.
	if prompt, ok = akspenBotCoverPrompt(akspenBotCoverRequest{
		Description: "Kota terapung di atas awan."}); !ok ||
		!strings.Contains(prompt, "Kota terapung") {
		t.Errorf("description alias = %q ok=%v", prompt, ok)
	}
	// Kosong semua / kepanjangan ditolak.
	for name, body := range map[string]akspenBotCoverRequest{
		"kosong":           {},
		"genre saja":       {Genre: "fantasi"},
		"prompt panjang":   {Prompt: strings.Repeat("a", akspenBotCoverMaxPromptRunes+1)},
		"judul panjang":    {Title: strings.Repeat("a", akspenBotCoverMaxTitleRunes+1)},
		"sinopsis panjang": {Synopsis: strings.Repeat("a", akspenBotCoverMaxSynopsisRunes+1)},
	} {
		if _, ok := akspenBotCoverPrompt(body); ok {
			t.Errorf("%s harus ditolak", name)
		}
	}
}

func TestAkspenBotCoverSlots(t *testing.T) {
	cfg := akspenAIConfig{Providers: []akspenAIProvider{
		{ID: "1", Provider: "gemini", Model: "gemini-2.0-flash", APIKey: "k1"},
		{ID: "2", Provider: "openai", Model: "model-a",
			BaseURL: "https://api.example.com/v1", APIKey: "k2"},
		{ID: "3", Provider: "openai", Model: "model-b", APIKey: "k3"},
		{ID: "4", Provider: "openai", Model: "model-c",
			BaseURL: "http://localhost:9999/v1", APIKey: "k4"},
		{ID: "5", Provider: "openai", Model: "model-d", APIKey: "k5",
			Enabled: aiBoolPtr(false)},
	}}
	slots := akspenBotCoverSlots(cfg)
	if len(slots) != 2 || slots[0].Model != "model-a" ||
		slots[1].Model != "model-b" {
		t.Fatalf("slots = %+v, want model-a lalu model-b saja", slots)
	}
	if slots[1].BaseURL != "https://api.openai.com/v1" {
		t.Errorf("base kosong = %q, want host bawaan OpenAI", slots[1].BaseURL)
	}
}

func TestAkspenBotCoverGenerateChain(t *testing.T) {
	var firstAuth, secondPath, secondSize, secondModel string
	first := httptest.NewServer(http.HandlerFunc(
		func(w http.ResponseWriter, r *http.Request) {
			firstAuth = r.Header.Get("Authorization")
			w.WriteHeader(http.StatusInternalServerError)
		}))
	defer first.Close()
	second := httptest.NewServer(http.HandlerFunc(
		func(w http.ResponseWriter, r *http.Request) {
			secondPath = r.URL.Path
			var body struct {
				Model string `json:"model"`
				Size  string `json:"size"`
				N     int    `json:"n"`
			}
			_ = json.NewDecoder(r.Body).Decode(&body)
			secondSize, secondModel = body.Size, body.Model
			if body.N != 1 {
				t.Errorf("n=%d, want 1", body.N)
			}
			_, _ = w.Write([]byte(
				`{"data":[{"url":"https://cdn.example.com/cover.png"}]}`))
		}))
	defer second.Close()

	slots := []akspenAIConfig{
		{Provider: "openai", Model: "model-a", APIKey: "key-a", BaseURL: first.URL + "/v1"},
		{Provider: "openai", Model: "model-b", APIKey: "key-b", BaseURL: second.URL + "/v1"},
	}
	result, err := akspenBotCoverGenerate(context.Background(), slots,
		"prompt cover", http.DefaultClient)
	if err != nil || result.ImageURL != "https://cdn.example.com/cover.png" ||
		result.B64JSON != "" {
		t.Fatalf("result=%+v err=%v, want image_url provider kedua", result, err)
	}
	if firstAuth != "Bearer key-a" || secondPath != "/v1/images/generations" ||
		secondSize != "1024x1536" || secondModel != "model-b" {
		t.Errorf("auth=%q path=%q size=%q model=%q",
			firstAuth, secondPath, secondSize, secondModel)
	}
}

func TestAkspenBotCoverGenerateB64AndAllFail(t *testing.T) {
	b64 := base64.StdEncoding.EncodeToString([]byte("gambar-palsu"))
	srv := httptest.NewServer(http.HandlerFunc(
		func(w http.ResponseWriter, r *http.Request) {
			_, _ = w.Write([]byte(`{"data":[{"b64_json":"` + b64 + `"}]}`))
		}))
	defer srv.Close()
	slot := akspenAIConfig{Provider: "openai", Model: "m",
		APIKey: "k", BaseURL: srv.URL}
	result, err := akspenBotCoverGenerate(context.Background(),
		[]akspenAIConfig{slot}, "p", http.DefaultClient)
	if err != nil || result.B64JSON != b64 || result.ImageURL != "" {
		t.Fatalf("result=%+v err=%v, want b64_json", result, err)
	}

	// URL non-https dan b64 rusak tidak diterima; tanpa slot
	// juga gagal dengan error yang sama.
	bad := httptest.NewServer(http.HandlerFunc(
		func(w http.ResponseWriter, r *http.Request) {
			_, _ = w.Write([]byte(
				`{"data":[{"url":"http://cdn.example.com/x.png","b64_json":"!!!"}]}`))
		}))
	defer bad.Close()
	slot.BaseURL = bad.URL
	if _, err := akspenBotCoverGenerate(context.Background(),
		[]akspenAIConfig{slot}, "p", http.DefaultClient); err == nil {
		t.Errorf("url http + b64 rusak harus gagal")
	}
	if _, err := akspenBotCoverGenerate(context.Background(),
		nil, "p", http.DefaultClient); err == nil {
		t.Errorf("tanpa slot harus gagal")
	}
}

func TestAkspenBotCoverHandler(t *testing.T) {
	s := &server{} // AI belum terkonfigurasi: tidak ada slot openai
	// Bahan kosong = 400.
	req := httptest.NewRequest(http.MethodPost, "/api/v1/bot/cover",
		strings.NewReader(`{}`))
	rec := httptest.NewRecorder()
	s.akspenBotCover(rec, req)
	if rec.Code != http.StatusBadRequest ||
		!strings.Contains(rec.Body.String(), "invalid_cover_prompt") {
		t.Errorf("kosong: status=%d body=%s", rec.Code, rec.Body.String())
	}
	// Bahan sah tapi semua provider gagal/tidak ada = 502 +
	// prompt cover final supaya bot bisa menampilkannya.
	req = httptest.NewRequest(http.MethodPost, "/api/v1/bot/cover",
		strings.NewReader(`{"title":"Senja di Mercusuar","genre":"fantasi",`+
			`"synopsis":"Penjaga mercusuar menerima surat dari masa depan."}`))
	rec = httptest.NewRecorder()
	s.akspenBotCover(rec, req)
	if rec.Code != http.StatusBadGateway {
		t.Fatalf("gagal semua: status=%d body=%s", rec.Code, rec.Body.String())
	}
	var body struct {
		Error  string `json:"error"`
		Prompt string `json:"prompt"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil ||
		body.Error != "ai_image_unavailable" ||
		!strings.Contains(body.Prompt, "Senja di Mercusuar") ||
		!strings.Contains(body.Prompt, "2:3") {
		t.Errorf("body 502 = %s, want ai_image_unavailable + prompt cover",
			rec.Body.String())
	}
	// Jendela request bot AI: analyze mengikuti anggaran
	// panjang gen-novel-bab (240 detik + 20), cover anggaran
	// gambarnya sendiri, bukan 15 detik bawaan.
	if got := requestTimeoutForPath(http.MethodPost, "/api/v1/bot/analyze"); got != akspenAILongTotalTimeout+20*time.Second {
		t.Errorf("timeout analyze = %v, want anggaran panjang + 20s", got)
	}
	if got := requestTimeoutForPath(http.MethodPost, "/api/v1/bot/cover"); got != akspenBotCoverTotalTimeout+20*time.Second {
		t.Errorf("timeout cover = %v, want anggaran cover + 20s", got)
	}
}

func TestAkspenBotCoverMuseSlotFirstAndAsync(t *testing.T) {
	// Rantai panel nyata: Groq teks, SumoPod teks, muse2api
	// muse-chat. Slot muse harus dicoba pertama walau di
	// panel urutan terakhir.
	cfg := akspenAIConfig{Providers: []akspenAIProvider{
		{ID: "1", Provider: "openai", Model: "openai/gpt-oss-20b",
			BaseURL: "https://api.groq.com/openai/v1", APIKey: "k1"},
		{ID: "2", Provider: "openai", Model: "glm-5.3-flash",
			BaseURL: "https://ai.sumopod.com/v1", APIKey: "k2"},
		{ID: "3", Provider: "openai", Model: "muse-chat",
			BaseURL: "https://api.example.com/v1", APIKey: "k3"},
	}}
	slots := akspenBotCoverSlots(cfg)
	if len(slots) != 3 || slots[0].Model != "muse-chat" {
		t.Fatalf("slots = %+v, want muse-chat pertama", slots)
	}
	if model, isMuse := akspenBotCoverImageModel("muse-chat"); model != "muse-image" || !isMuse {
		t.Errorf("mapping muse-chat = %q,%v want muse-image,true", model, isMuse)
	}

	// muse2api async: POST async:true model muse-image size
	// 2:3 -> task queued, poll -> succeeded + result url.
	var gotModel, gotSize string
	var gotAsync bool
	polls := 0
	srv := httptest.NewServer(http.HandlerFunc(
		func(w http.ResponseWriter, r *http.Request) {
			if r.Method == http.MethodPost {
				var body struct {
					Model string `json:"model"`
					Size  string `json:"size"`
					Async bool   `json:"async"`
				}
				_ = json.NewDecoder(r.Body).Decode(&body)
				gotModel, gotSize, gotAsync = body.Model, body.Size, body.Async
				_, _ = w.Write([]byte(`{"id":"task-1","status":"queued"}`))
				return
			}
			polls++
			if r.URL.Path != "/v1/images/generations/task-1" {
				t.Errorf("poll path = %q", r.URL.Path)
			}
			_, _ = w.Write([]byte(`{"id":"task-1","status":"succeeded",` +
				`"result":{"data":[{"url":"https://cdn.example.com/cover.webp"}]}}`))
		}))
	defer srv.Close()
	slot := akspenAIConfig{Provider: "openai", Model: "muse-chat",
		APIKey: "k", BaseURL: srv.URL + "/v1"}
	result, err := akspenBotCoverGenerate(context.Background(),
		[]akspenAIConfig{slot}, "p", http.DefaultClient)
	if err != nil || result.ImageURL != "https://cdn.example.com/cover.webp" {
		t.Fatalf("result=%+v err=%v, want url dari task async", result, err)
	}
	if gotModel != "muse-image" || gotSize != "2:3" || !gotAsync || polls != 1 {
		t.Errorf("model=%q size=%q async=%v polls=%d, want muse-image/2:3/true/1",
			gotModel, gotSize, gotAsync, polls)
	}
}
