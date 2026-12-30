package app

// Unit test Tanya AI AKSPEN (000102): alur chat dengan mock
// Gemini (httptest) + store in-memory — sukses + materi terkait,
// 503 tanpa GEMINI_API_KEY, batas harian, refund kuota saat
// upstream gagal, dan riwayat. SQL kuota atomiknya sendiri
// (advisory lock + hitung Asia/Jakarta) di pgAkspenAIStore.

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"novelovia/backend/internal/config"
)

// fakeAIStore meniru semantik pgAkspenAIStore di memori:
// reserve menghitung pesan user dan menolak di batas.
type fakeAIStore struct {
	messages  []akspenAIMessage
	materials []akspenAIMaterialRef
	seq       int
}

func (f *fakeAIStore) nextID() string {
	f.seq++
	return fmt.Sprintf("msg-%d", f.seq)
}

func (f *fakeAIStore) reserveUserMessage(_ context.Context,
	_, content string, limit int) (string, int, error) {
	used, _ := f.usedToday(context.Background(), "")
	if limit > 0 && used >= limit {
		return "", used, errAkspenAIDailyLimit
	}
	id := f.nextID()
	f.messages = append(f.messages, akspenAIMessage{
		ID: id, Role: "user", Content: content,
		RelatedMaterials: []akspenAIRelatedMaterial{},
		CreatedAt:        time.Now()})
	return id, used + 1, nil
}

func (f *fakeAIStore) deleteMessage(_ context.Context, id string) error {
	for i, msg := range f.messages {
		if msg.ID == id {
			f.messages = append(f.messages[:i], f.messages[i+1:]...)
			return nil
		}
	}
	return nil
}

func (f *fakeAIStore) insertAssistantMessage(_ context.Context,
	_, content string,
	related []akspenAIRelatedMaterial) (akspenAIMessage, error) {
	msg := akspenAIMessage{ID: f.nextID(), Role: "assistant",
		Content: content, RelatedMaterials: related,
		CreatedAt: time.Now()}
	f.messages = append(f.messages, msg)
	return msg, nil
}

func (f *fakeAIStore) recentMessages(_ context.Context, _ string,
	limit int) ([]akspenAIMessage, error) {
	if len(f.messages) <= limit {
		return append([]akspenAIMessage{}, f.messages...), nil
	}
	return append([]akspenAIMessage{},
		f.messages[len(f.messages)-limit:]...), nil
}

func (f *fakeAIStore) usedToday(_ context.Context, _ string) (int, error) {
	used := 0
	for _, msg := range f.messages {
		if msg.Role == "user" {
			used++
		}
	}
	return used, nil
}

func (f *fakeAIStore) publishedMaterials(_ context.Context) (
	[]akspenAIMaterialRef, error) {
	return f.materials, nil
}

// mockGemini adalah server Gemini palsu yang merekam request.
type mockGemini struct {
	server   *httptest.Server
	status   int
	reply    string
	calls    int
	lastPath string
	lastKey  string
	lastBody map[string]any
}

func newMockGemini(t *testing.T) *mockGemini {
	t.Helper()
	m := &mockGemini{status: http.StatusOK,
		reply: "Dialogmu terasa datar karena semua tokoh bicara dengan gaya yang sama. Coba bedakan diksi tiap tokoh sesuai latar dan sifatnya."}
	m.server = httptest.NewServer(http.HandlerFunc(
		func(w http.ResponseWriter, r *http.Request) {
			m.calls++
			m.lastPath = r.URL.Path
			m.lastKey = r.Header.Get("x-goog-api-key")
			raw, _ := io.ReadAll(r.Body)
			_ = json.Unmarshal(raw, &m.lastBody)
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(m.status)
			if m.status != http.StatusOK {
				_, _ = w.Write([]byte(`{"error":{"message":"mock gagal"}}`))
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"candidates": []any{map[string]any{
					"content": map[string]any{
						"role":  "model",
						"parts": []any{map[string]any{"text": m.reply}},
					},
					"finishReason": "STOP",
				}},
			})
		}))
	t.Cleanup(m.server.Close)
	return m
}

func aiTestServer(store *fakeAIStore, gemini *mockGemini,
	limit int) *server {
	cfg := config.Config{
		GeminiAPIKey:       "test-key",
		GeminiModel:        "gemini-2.0-flash",
		AkspenAIDailyLimit: limit,
	}
	if gemini != nil {
		cfg.GeminiBaseURL = gemini.server.URL
	}
	return &server{cfg: cfg, aiStoreOverride: store}
}

func aiChatRequest(t *testing.T, s *server, message string) (
	*httptest.ResponseRecorder, map[string]any) {
	t.Helper()
	raw, _ := json.Marshal(map[string]string{"message": message})
	req := httptest.NewRequest(http.MethodPost, "/api/v1/akspen-ai/chat",
		strings.NewReader(string(raw)))
	req = req.WithContext(context.WithValue(req.Context(),
		userCtxKey, user{ID: "user-1"}))
	rec := httptest.NewRecorder()
	s.akspenAIChat(rec, req)
	var body map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &body)
	return rec, body
}

func TestAkspenAIChatSuccessWithRelatedMaterial(t *testing.T) {
	store := &fakeAIStore{materials: []akspenAIMaterialRef{
		{Title: "Dialog Natural", Slug: "dialog-natural",
			Summary:  "Membuat dialog tokoh terasa hidup.",
			Keywords: []string{"dialog"}, SortOrder: 10},
		{Title: "POV Ruangan", Slug: "pov-ruangan",
			Summary:  "Sudut pandang dan ruang adegan.",
			Keywords: []string{"pov"}, SortOrder: 20},
	}}
	gemini := newMockGemini(t)
	s := aiTestServer(store, gemini, 20)

	rec, body := aiChatRequest(t, s,
		"Dialog tokohku terasa datar dan kaku, gimana memperbaikinya?")
	if rec.Code != http.StatusOK {
		t.Fatalf("status %d body %s", rec.Code, rec.Body.String())
	}
	if body["reply"] != gemini.reply {
		t.Fatalf("reply = %v", body["reply"])
	}
	related, _ := body["related_materials"].([]any)
	if len(related) != 1 ||
		related[0].(map[string]any)["slug"] != "dialog-natural" {
		t.Fatalf("related_materials = %v", body["related_materials"])
	}
	usage, _ := body["usage"].(map[string]any)
	if usage["used_today"] != float64(1) ||
		usage["daily_limit"] != float64(20) ||
		usage["remaining"] != float64(19) {
		t.Fatalf("usage = %v", usage)
	}
	// Request ke Gemini: model di path, key di header (bukan URL),
	// system prompt berisi aturan + materi terkait, pesan member
	// jadi content terakhir.
	if gemini.lastPath != "/v1beta/models/gemini-2.0-flash:generateContent" {
		t.Fatalf("path = %s", gemini.lastPath)
	}
	if gemini.lastKey != "test-key" {
		t.Fatalf("x-goog-api-key = %q", gemini.lastKey)
	}
	system, _ := gemini.lastBody["systemInstruction"].(map[string]any)
	parts, _ := system["parts"].([]any)
	prompt, _ := parts[0].(map[string]any)["text"].(string)
	for _, want := range []string{"Jawab langsung", "Dialog Natural",
		"dialog-natural", "Jangan menuliskan bab utuh",
		"Bahasa Indonesia santai", "DILARANG memakai format kaku"} {
		if !strings.Contains(prompt, want) {
			t.Errorf("system prompt tidak memuat %q", want)
		}
	}
	contents, _ := gemini.lastBody["contents"].([]any)
	last, _ := contents[len(contents)-1].(map[string]any)
	lastParts, _ := last["parts"].([]any)
	if last["role"] != "user" ||
		!strings.Contains(lastParts[0].(map[string]any)["text"].(string),
			"Dialog tokohku") {
		t.Fatalf("contents terakhir = %v", last)
	}
	// Riwayat tersimpan: user + assistant dengan materi terkait.
	if len(store.messages) != 2 ||
		store.messages[0].Role != "user" ||
		store.messages[1].Role != "assistant" ||
		len(store.messages[1].RelatedMaterials) != 1 {
		t.Fatalf("riwayat = %+v", store.messages)
	}
}

func TestAkspenAIChatNotConfigured503(t *testing.T) {
	store := &fakeAIStore{}
	gemini := newMockGemini(t)
	s := aiTestServer(store, gemini, 20)
	s.cfg.GeminiAPIKey = ""

	rec, body := aiChatRequest(t, s, "Plotku macet di tengah.")
	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("status %d body %s", rec.Code, rec.Body.String())
	}
	if body["error"] != "ai_not_configured" {
		t.Fatalf("error = %v", body["error"])
	}
	if msg, _ := body["message"].(string); !strings.Contains(msg, "GEMINI_API_KEY") {
		t.Fatalf("message harus jelas soal konfigurasi: %q", msg)
	}
	if gemini.calls != 0 || len(store.messages) != 0 {
		t.Fatalf("gemini calls %d, riwayat %d; harus nol",
			gemini.calls, len(store.messages))
	}
}

func TestAkspenAIChatDailyLimit(t *testing.T) {
	store := &fakeAIStore{}
	gemini := newMockGemini(t)
	s := aiTestServer(store, gemini, 2)

	for i := 1; i <= 2; i++ {
		rec, body := aiChatRequest(t, s, "Tokohku terasa datar.")
		if rec.Code != http.StatusOK {
			t.Fatalf("pesan %d: status %d %s", i, rec.Code, rec.Body.String())
		}
		usage, _ := body["usage"].(map[string]any)
		if usage["used_today"] != float64(i) ||
			usage["remaining"] != float64(2-i) {
			t.Fatalf("pesan %d usage = %v", i, usage)
		}
	}
	rec, body := aiChatRequest(t, s, "Satu lagi dong.")
	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("status %d body %s", rec.Code, rec.Body.String())
	}
	if body["error"] != "ai_daily_limit_reached" {
		t.Fatalf("error = %v", body["error"])
	}
	if rec.Header().Get("Retry-After") == "" {
		t.Error("429 harus membawa Retry-After")
	}
	if gemini.calls != 2 {
		t.Fatalf("gemini calls = %d, pesan ke-3 tidak boleh diteruskan",
			gemini.calls)
	}
}

func TestAkspenAIChatUpstreamFailureRefundsQuota(t *testing.T) {
	store := &fakeAIStore{}
	gemini := newMockGemini(t)
	gemini.status = http.StatusInternalServerError
	s := aiTestServer(store, gemini, 1)

	rec, body := aiChatRequest(t, s, "Adegan aksiku membosankan.")
	if rec.Code != http.StatusBadGateway ||
		body["error"] != "ai_upstream_error" {
		t.Fatalf("status %d body %s", rec.Code, rec.Body.String())
	}
	if len(store.messages) != 0 {
		t.Fatalf("pesan gagal harus dihapus (refund), riwayat %+v",
			store.messages)
	}
	// Kuota utuh lagi: percobaan berikutnya dengan Gemini sehat
	// tetap bisa walau limit hanya 1.
	gemini.status = http.StatusOK
	rec, _ = aiChatRequest(t, s, "Adegan aksiku membosankan.")
	if rec.Code != http.StatusOK {
		t.Fatalf("setelah refund status %d %s", rec.Code, rec.Body.String())
	}
}

func TestAkspenAIChatInvalidMessage(t *testing.T) {
	store := &fakeAIStore{}
	gemini := newMockGemini(t)
	s := aiTestServer(store, gemini, 20)
	for _, message := range []string{"", "   ",
		strings.Repeat("a", akspenAIMaxMessageRunes+1)} {
		rec, body := aiChatRequest(t, s, message)
		if rec.Code != http.StatusBadRequest ||
			body["error"] != "invalid_message" {
			t.Fatalf("message %q...: status %d body %s",
				message[:min(10, len(message))], rec.Code,
				rec.Body.String())
		}
	}
	if gemini.calls != 0 || len(store.messages) != 0 {
		t.Fatal("pesan invalid tidak boleh menyentuh Gemini/riwayat")
	}
}

func TestAkspenAIHistory(t *testing.T) {
	store := &fakeAIStore{}
	gemini := newMockGemini(t)
	s := aiTestServer(store, gemini, 20)
	if rec, _ := aiChatRequest(t, s, "Deskripsiku kepanjangan."); rec.Code != http.StatusOK {
		t.Fatalf("chat status %d", rec.Code)
	}

	req := httptest.NewRequest(http.MethodGet,
		"/api/v1/akspen-ai/history?limit=10", nil)
	req = req.WithContext(context.WithValue(req.Context(),
		userCtxKey, user{ID: "user-1"}))
	rec := httptest.NewRecorder()
	s.akspenAIHistory(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("status %d %s", rec.Code, rec.Body.String())
	}
	var body map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	messages, _ := body["messages"].([]any)
	if len(messages) != 2 ||
		messages[0].(map[string]any)["role"] != "user" ||
		messages[1].(map[string]any)["role"] != "assistant" {
		t.Fatalf("messages = %v", body["messages"])
	}
	if body["configured"] != true {
		t.Fatalf("configured = %v", body["configured"])
	}
	usage, _ := body["usage"].(map[string]any)
	if usage["used_today"] != float64(1) {
		t.Fatalf("usage = %v", usage)
	}
}

func TestAkspenAIRelatedMaterialsScoring(t *testing.T) {
	materials := []akspenAIMaterialRef{
		{Title: "Dialog Aksi dan Dialog Tag", Slug: "dialog-aksi-tag",
			Keywords: []string{"dialog tag"}, SortOrder: 30},
		{Title: "Dialog Natural", Slug: "dialog-natural",
			Keywords: []string{"dialog"}, SortOrder: 10},
		{Title: "Plot dan Struktur", Slug: "plot-struktur",
			Keywords: []string{"plot"}, SortOrder: 20},
	}
	related := akspenAIRelatedMaterials(
		"Dialog tag di adeganku terasa berulang", materials)
	if len(related) == 0 || related[0].Slug != "dialog-aksi-tag" {
		t.Fatalf("related = %+v", related)
	}
	// Tanpa kata topik yang cocok, tidak ada materi dirujuk.
	if got := akspenAIRelatedMaterials(
		"Halo, apa kabar?", materials); len(got) != 0 {
		t.Fatalf("related tanpa topik = %+v", got)
	}
}

func TestGeminiContentsNormalization(t *testing.T) {
	history := []akspenAIMessage{
		{Role: "assistant", Content: "jawaban yatim"},
		{Role: "user", Content: "pertanyaan satu"},
		{Role: "user", Content: "tambahan"},
		{Role: "assistant", Content: "jawaban"},
	}
	contents := geminiContents(history, "pertanyaan baru")
	if len(contents) != 3 {
		t.Fatalf("contents = %+v", contents)
	}
	if contents[0].Role != "user" ||
		contents[0].Parts[0].Text != "pertanyaan satu\n\ntambahan" ||
		contents[1].Role != "model" ||
		contents[2].Role != "user" {
		t.Fatalf("contents = %+v", contents)
	}
}

// daily_limit 0 dari panel admin = tanpa batas: reserve tidak
// pernah menolak dan remaining null (disembunyikan UI).
func TestAkspenAIUnlimitedDailyLimit(t *testing.T) {
	store := &fakeAIStore{}
	for i := 0; i < 25; i++ {
		if _, _, err := store.reserveUserMessage(
			context.Background(), "user-1", "halo", 0); err != nil {
			t.Fatalf("reserve ke-%d tanpa batas gagal: %v", i+1, err)
		}
	}
	usage := akspenAIUsageOf(25, 0)
	if usage.DailyLimit != 0 || usage.Remaining != nil {
		t.Fatalf("usage tanpa batas = %+v", usage)
	}
}
