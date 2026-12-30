package app

// AKSPEN RUSA Nara (000102): member bertanya soal masalah
// pembuatan novel, backend mem-proxy ke Gemini API dan menyimpan
// riwayat chat per member.
//
// Kontrak API:
//   POST /akspen-ai/chat    member {message}
//     -> 200 {reply, message_id, related_materials, usage}
//     -> 400 invalid_message          pesan kosong/terlalu panjang
//     -> 429 ai_daily_limit_reached   kuota harian habis
//     -> 502 ai_upstream_error        Gemini gagal/kosong
//     -> 503 ai_not_configured        GEMINI_API_KEY kosong
//   GET  /akspen-ai/history member ?limit=50 (maks 100)
//     -> 200 {messages, configured, usage}
//
// Env: GEMINI_API_KEY (kosong = fitur mati, 503), GEMINI_MODEL
// (default gemini-2.0-flash), AKSPEN_AI_DAILY_LIMIT (default 20
// pesan/member/hari Asia/Jakarta). Key hanya dikirim sebagai
// header x-goog-api-key ke Gemini, tidak pernah ke klien/log.
//
// Kuota: pesan user dimasukkan lebih dulu di dalam transaksi
// ber-advisory-lock per user (hitung + insert atomik, dua
// request bersamaan tidak bisa menembus batas), baru Gemini
// dipanggil di luar transaksi. Bila Gemini gagal, pesan user
// dihapus lagi supaya kuota tidak hangus untuk jawaban yang
// tidak pernah datang.

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

const (
	// akspenAIMaxMessageRunes membatasi satu pertanyaan member;
	// cukup untuk menjelaskan masalah + cuplikan pendek, bukan
	// menempel satu bab utuh.
	akspenAIMaxMessageRunes = 4000
	// akspenAIContextMessages: pesan terakhir yang ikut sebagai
	// konteks percakapan ke Gemini (kurang lebih 5 tanya-jawab).
	akspenAIContextMessages = 10
	// akspenAIRelatedMax: materi terkait terbanyak yang dirujuk.
	akspenAIRelatedMax = 3
	// geminiDefaultBaseURL host Gemini API asli; override hanya
	// untuk test (config.GeminiBaseURL).
	geminiDefaultBaseURL = "https://generativelanguage.googleapis.com"
	// adaptionDefaultBaseURL host Adaption Labs (provider
	// "adaption", endpoint /responses gaya OpenAI Responses);
	// panel admin boleh meng-override lewat base_url yang
	// tetap wajib lolos validAIBaseURL.
	adaptionDefaultBaseURL = "https://api.prod.adaptionlabs.ai/api/v1"
)

// errAkspenAIDailyLimit: kuota harian member sudah habis.
var errAkspenAIDailyLimit = errors.New("akspen ai daily limit reached")

// errGeminiUpstream: Gemini menjawab non-200 / tidak terjangkau.
// Detail upstream tidak diteruskan ke klien.
var errGeminiUpstream = errors.New("gemini upstream error")

// errGeminiEmpty: Gemini menjawab 200 tapi tanpa teks (mis.
// terblokir filter keamanan).
var errGeminiEmpty = errors.New("gemini empty response")

type akspenAIRelatedMaterial struct {
	Title string `json:"title"`
	Slug  string `json:"slug"`
}

type akspenAIMessage struct {
	ID               string                    `json:"id"`
	Role             string                    `json:"role"` // user | assistant
	Content          string                    `json:"content"`
	RelatedMaterials []akspenAIRelatedMaterial `json:"related_materials"`
	CreatedAt        time.Time                 `json:"created_at"`
}

type akspenAIUsage struct {
	UsedToday  int `json:"used_today"`
	DailyLimit int `json:"daily_limit"` // 0 = tanpa batas
	// Remaining null bila tanpa batas (daily_limit 0).
	Remaining *int `json:"remaining"`
}

func akspenAIUsageOf(used, limit int) akspenAIUsage {
	if limit <= 0 {
		return akspenAIUsage{UsedToday: used, DailyLimit: 0}
	}
	remaining := limit - used
	if remaining < 0 {
		remaining = 0
	}
	return akspenAIUsage{UsedToday: used, DailyLimit: limit,
		Remaining: &remaining}
}

// akspenAIMaterialRef adalah bahan pencocokan materi terkait:
// kolom akspen_materials yang relevan untuk skor sederhana.
type akspenAIMaterialRef struct {
	Title     string
	Slug      string
	Summary   string
	Theme     string
	Keywords  []string
	SortOrder int
}

// akspenAIStore memisahkan handler dari Postgres supaya alur
// chat (limit, 503, mock Gemini) bisa diuji unit tanpa DB.
// Implementasi aslinya pgAkspenAIStore di bawah.
type akspenAIStore interface {
	// reserveUserMessage menghitung pesan user hari ini dan
	// memasukkan pesan baru secara atomik; errAkspenAIDailyLimit
	// bila sudah mencapai limit. Mengembalikan id pesan dan
	// pemakaian hari ini termasuk pesan ini.
	reserveUserMessage(ctx context.Context, userID, content string,
		limit int) (string, int, error)
	deleteMessage(ctx context.Context, id string) error
	insertAssistantMessage(ctx context.Context, userID, content string,
		related []akspenAIRelatedMaterial) (akspenAIMessage, error)
	// recentMessages: limit pesan terakhir, urut kronologis.
	recentMessages(ctx context.Context, userID string,
		limit int) ([]akspenAIMessage, error)
	usedToday(ctx context.Context, userID string) (int, error)
	publishedMaterials(ctx context.Context) ([]akspenAIMaterialRef, error)
}

// aiStore mengembalikan store aktif: override test bila diset,
// selain itu implementasi Postgres dari pool server.
func (s *server) aiStore() akspenAIStore {
	if s.aiStoreOverride != nil {
		return s.aiStoreOverride
	}
	return pgAkspenAIStore{pool: s.pool}
}

// akspenAIDailyLimit membaca batas awal dari config dengan default
// aman bila config dibangun manual (test) tanpa Load. Tanpa batas
// (0) diatur lewat panel admin (daily_limit_set), bukan env.
func (s *server) akspenAIDailyLimit() int {
	if s.cfg.AkspenAIDailyLimit >= 1 {
		return s.cfg.AkspenAIDailyLimit
	}
	return 20
}

func (s *server) akspenAIChat(w http.ResponseWriter, r *http.Request) {
	u, ok := userFromContext(r.Context())
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	// Fail closed dan jelas: tanpa key tidak ada jawaban karangan.
	aiCfg := s.effectiveAIConfig(r.Context())
	if !aiConfigured(aiCfg) {
		writeError(w, http.StatusServiceUnavailable, "ai_not_configured")
		return
	}
	var body struct {
		Message string `json:"message"`
	}
	if !decodeStrict(w, r, &body, 64<<10, false) {
		return
	}
	message := strings.TrimSpace(body.Message)
	if message == "" || utf8.RuneCountInString(message) > akspenAIMaxMessageRunes {
		writeError(w, http.StatusBadRequest, "invalid_message")
		return
	}
	ctx := r.Context()
	store := s.aiStore()
	limit := aiCfg.DailyLimit

	history, err := store.recentMessages(ctx, u.ID, akspenAIContextMessages)
	if err != nil {
		s.serverError(w, err)
		return
	}
	materials, err := store.publishedMaterials(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	related := akspenAIRelatedMaterials(message, materials)

	userMsgID, used, err := store.reserveUserMessage(ctx, u.ID, message, limit)
	if errors.Is(err, errAkspenAIDailyLimit) {
		w.Header().Set("Retry-After",
			strconv.Itoa(int(akspenAISecondsToMidnightJakarta(time.Now()))))
		writeErrorFields(w, http.StatusTooManyRequests,
			"ai_daily_limit_reached", map[string]any{
				"usage": akspenAIUsageOf(limit, limit),
			})
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}

	reply, err := s.aiGenerate(ctx, aiCfg,
		akspenAISystemPrompt(relatedMaterialsOf(materials, related)),
		history, message, 1024)
	if err != nil {
		// Kuota dikembalikan: hapus pesan user yang tidak terjawab.
		// Refund kuota pakai konteks segar: ctx permintaan bisa
		// sudah kedaluwarsa (timeout AI) dan refund tidak boleh
		// ikut gagal karenanya.
		refundCtx, refundCancel := context.WithTimeout(
			context.Background(), 5*time.Second)
		derr := store.deleteMessage(refundCtx, userMsgID)
		refundCancel()
		if derr != nil {
			log.Printf("akspen-rusa: tanya ai refund kuota gagal: %v", derr)
		}
		if errors.Is(err, errGeminiUpstream) || errors.Is(err, errGeminiEmpty) {
			log.Printf("akspen-rusa: tanya ai upstream: %v", err)
			writeError(w, http.StatusBadGateway, "ai_upstream_error")
			return
		}
		s.serverError(w, err)
		return
	}

	saved, err := store.insertAssistantMessage(ctx, u.ID, reply, related)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if related == nil {
		related = []akspenAIRelatedMaterial{}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"reply":             reply,
		"message_id":        saved.ID,
		"related_materials": related,
		"usage":             akspenAIUsageOf(used, limit),
	})
}

func (s *server) akspenAIHistory(w http.ResponseWriter, r *http.Request) {
	u, ok := userFromContext(r.Context())
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	limit := 50
	if raw := strings.TrimSpace(r.URL.Query().Get("limit")); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 1 {
			writeError(w, http.StatusBadRequest, "invalid_limit")
			return
		}
		if n > 100 {
			n = 100
		}
		limit = n
	}
	ctx := r.Context()
	store := s.aiStore()
	messages, err := store.recentMessages(ctx, u.ID, limit)
	if err != nil {
		s.serverError(w, err)
		return
	}
	used, err := store.usedToday(ctx, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if messages == nil {
		messages = []akspenAIMessage{}
	}
	for i := range messages {
		if messages[i].RelatedMaterials == nil {
			messages[i].RelatedMaterials = []akspenAIRelatedMaterial{}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"messages":   messages,
		"configured": aiConfigured(s.effectiveAIConfig(ctx)),
		"usage":      akspenAIUsageOf(used, s.effectiveAIConfig(ctx).DailyLimit),
	})
}

// akspenAISecondsToMidnightJakarta: detik sampai kuota harian
// reset (tengah malam Asia/Jakarta), untuk header Retry-After.
func akspenAISecondsToMidnightJakarta(now time.Time) int64 {
	loc, err := time.LoadLocation("Asia/Jakarta")
	if err != nil {
		loc = time.FixedZone("WIB", 7*60*60)
	}
	local := now.In(loc)
	midnight := time.Date(local.Year(), local.Month(), local.Day()+1,
		0, 0, 0, 0, loc)
	secs := int64(midnight.Sub(now).Seconds())
	if secs < 1 {
		secs = 1
	}
	return secs
}

// ---- System prompt + materi terkait ----

// akspenAISystemPrompt: Nara menjawab natural dan
// langsung seperti ngobrol, tanpa format kaku
// Diagnosis/Langkah (keputusan Rizieq 2026-12-30). Bukan
// menuliskan bab utuh menggantikan member.
func akspenAISystemPrompt(related []akspenAIMaterialRef) string {
	var b strings.Builder
	b.WriteString(`Kamu adalah Nara, asisten belajar kepenulisan dan bahasa di komunitas AKSPEN RUSA. Bantu member soal alur/plot, tokoh, POV, dialog, deskripsi, narasi, struktur bab, konsistensi, revisi, tata bahasa, dan kebiasaan menulis.

Cara menjawab:
- Bahasa Indonesia santai, jelas, dan ramah, seperti ngobrol dengan teman yang paham menulis.
- Jawab langsung pertanyaannya di kalimat pertama, lalu jelaskan LENGKAP dan natural: apa maksudnya, kenapa begitu, dan bagaimana menerapkannya di tulisan member. Jangan cuma memberi daftar langkah tanpa penjelasan.
- Wajib sertakan contoh konkret (kalimat/paragraf pendek) yang menunjukkan bedanya, misalnya versi lemah vs versi lebih baik, mengalir di dalam penjelasan tanpa label "Contoh:".
- Pertanyaan pengertian ("apa itu X") dijawab definisinya dulu, lalu penjelasan + contoh. Pertanyaan cara mengatasi masalah dijawab penyebabnya secara wajar, penjelasan, contoh, lalu saran konkret yang bisa langsung dicoba.
- DILARANG memakai format kaku berjudul bagian: tanpa label "Diagnosis:", "Langkah:", "Contoh:", "Materi terkait:", atau judul bagian lain. Tulis mengalir dalam paragraf pendek; daftar poin hanya bila memang urutan cara, tanpa judul di atasnya.
- Informasi kurang: tetap jawab yang bisa dijawab, lalu tanya satu hal paling menentukan di akhir.
- Jangan menuliskan bab utuh, adegan panjang, atau melanjutkan naskah member. Kamu pelatih, bukan penulis pengganti.
- Bila ada materi AKSPEN terkait pada daftar di bawah dan memang relevan, sebut judulnya persis secara natural di akhir jawaban. Jangan mengarang judul materi di luar daftar; bila tidak ada yang cocok, tidak usah menyebut materi sama sekali.
- Di luar topik kepenulisan dan bahasa, tolak dengan sopan dan arahkan kembali ke masalah menulisnya.
- Lengkap tapi enak dibaca: total 200-350 kata. Tanpa markdown **, #, atau backtick.`)

	b.WriteString("\n\nMateri AKSPEN yang mungkin terkait dengan pertanyaan ini:")
	if len(related) == 0 {
		b.WriteString("\n- (tidak ada materi yang cocok)")
	}
	for _, m := range related {
		fmt.Fprintf(&b, "\n- Judul: %s (slug: %s)", m.Title, m.Slug)
		if summary := strings.TrimSpace(m.Summary); summary != "" {
			if utf8.RuneCountInString(summary) > 200 {
				summary = string([]rune(summary)[:200]) + "..."
			}
			fmt.Fprintf(&b, " — %s", summary)
		}
	}
	return b.String()
}

// relatedMaterialsOf mengambil ref lengkap untuk daftar related
// (judul/slug) supaya ringkasannya ikut masuk prompt.
func relatedMaterialsOf(all []akspenAIMaterialRef,
	related []akspenAIRelatedMaterial) []akspenAIMaterialRef {
	bySlug := make(map[string]akspenAIMaterialRef, len(all))
	for _, m := range all {
		bySlug[m.Slug] = m
	}
	out := make([]akspenAIMaterialRef, 0, len(related))
	for _, rel := range related {
		if m, ok := bySlug[rel.Slug]; ok {
			out = append(out, m)
		}
	}
	return out
}

// akspenAIStopwords: kata umum Indonesia yang tidak membedakan
// topik, dibuang sebelum pencocokan materi.
var akspenAIStopwords = map[string]bool{
	"yang": true, "dan": true, "atau": true, "untuk": true,
	"dengan": true, "dari": true, "pada": true, "dalam": true,
	"tidak": true, "bisa": true, "saya": true, "aku": true,
	"ini": true, "itu": true, "ada": true, "juga": true,
	"sudah": true, "akan": true, "bagaimana": true, "kenapa": true,
	"mengapa": true, "apa": true, "gimana": true, "cara": true,
	"agar": true, "supaya": true, "kalau": true, "saat": true,
	"lebih": true, "sangat": true, "banget": true, "novel": true,
	"cerita": true, "menulis": true, "tulis": true, "buat": true,
	"membuat": true, "tolong": true, "mohon": true, "ingin": true,
	"mau": true, "jadi": true, "nya": true, "kok": true,
	"lah": true, "dong": true, "sih": true, "aja": true,
	"saja": true, "terus": true, "lalu": true, "tapi": true,
	"namun": true, "karena": true, "jadi-nya": true,
}

// akspenAITokens memecah teks jadi kata huruf/angka kecil,
// minimal 3 huruf, tanpa stopword.
func akspenAITokens(text string) map[string]bool {
	out := map[string]bool{}
	for _, field := range strings.FieldsFunc(strings.ToLower(text),
		func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsDigit(r) }) {
		if utf8.RuneCountInString(field) >= 3 && !akspenAIStopwords[field] {
			out[field] = true
		}
	}
	return out
}

// akspenAIRelatedMaterials memilih materi published paling
// relevan dengan pertanyaan lewat tumpang-tindih kata sederhana:
// judul/keyword berbobot paling besar, lalu slug, tema, ringkasan.
// Skor 0 tidak dirujuk; hasil maks akspenAIRelatedMax.
func akspenAIRelatedMaterials(message string,
	materials []akspenAIMaterialRef) []akspenAIRelatedMaterial {
	tokens := akspenAITokens(message)
	if len(tokens) == 0 || len(materials) == 0 {
		return nil
	}
	lowerMsg := strings.ToLower(message)
	type scored struct {
		ref   akspenAIMaterialRef
		score int
	}
	var hits []scored
	for _, m := range materials {
		score := 0
		if title := strings.ToLower(strings.TrimSpace(m.Title)); title != "" &&
			strings.Contains(lowerMsg, title) {
			score += 5
		}
		for token := range akspenAITokens(m.Title) {
			if tokens[token] {
				score += 3
			}
		}
		for _, kw := range m.Keywords {
			kwLower := strings.ToLower(strings.TrimSpace(kw))
			if kwLower == "" {
				continue
			}
			if strings.Contains(lowerMsg, kwLower) {
				score += 3
				continue
			}
			for token := range akspenAITokens(kw) {
				if tokens[token] {
					score += 3
				}
			}
		}
		for token := range akspenAITokens(strings.ReplaceAll(m.Slug, "-", " ")) {
			if tokens[token] {
				score += 2
			}
		}
		for token := range akspenAITokens(m.Theme) {
			if tokens[token] {
				score++
			}
		}
		for token := range akspenAITokens(m.Summary) {
			if tokens[token] {
				score++
			}
		}
		if score > 0 {
			hits = append(hits, scored{ref: m, score: score})
		}
	}
	sort.SliceStable(hits, func(i, j int) bool {
		if hits[i].score != hits[j].score {
			return hits[i].score > hits[j].score
		}
		return hits[i].ref.SortOrder < hits[j].ref.SortOrder
	})
	if len(hits) > akspenAIRelatedMax {
		hits = hits[:akspenAIRelatedMax]
	}
	out := make([]akspenAIRelatedMaterial, 0, len(hits))
	for _, h := range hits {
		out = append(out, akspenAIRelatedMaterial{
			Title: h.ref.Title, Slug: h.ref.Slug})
	}
	return out
}

// ---- Klien Gemini ----

type geminiClient struct {
	apiKey     string
	model      string
	baseURL    string
	httpClient *http.Client
}

func (s *server) geminiClient() geminiClient {
	model := strings.TrimSpace(s.cfg.GeminiModel)
	if model == "" {
		model = "gemini-2.0-flash"
	}
	base := strings.TrimSuffix(strings.TrimSpace(s.cfg.GeminiBaseURL), "/")
	if base == "" {
		base = geminiDefaultBaseURL
	}
	return geminiClient{
		apiKey:  strings.TrimSpace(s.cfg.GeminiAPIKey),
		model:   model,
		baseURL: base,
		// Di atas anggaran total AI 85 detik: konteks attempt
		// yang memotong, bukan klien ini.
		httpClient: &http.Client{Timeout: 95 * time.Second},
	}
}

type geminiPart struct {
	Text string `json:"text"`
}

type geminiContent struct {
	Role  string       `json:"role,omitempty"`
	Parts []geminiPart `json:"parts"`
}

// geminiContents menyusun riwayat + pesan baru jadi contents
// Gemini: role assistant -> model, pesan berurutan se-role
// digabung, dan awalan model dibuang (percakapan harus dibuka
// member).
func geminiContents(history []akspenAIMessage, message string) []geminiContent {
	var out []geminiContent
	appendMsg := func(role, text string) {
		text = strings.TrimSpace(text)
		if text == "" {
			return
		}
		if n := len(out); n > 0 && out[n-1].Role == role {
			out[n-1].Parts[0].Text += "\n\n" + text
			return
		}
		out = append(out, geminiContent{Role: role,
			Parts: []geminiPart{{Text: text}}})
	}
	for _, msg := range history {
		role := "user"
		if msg.Role == "assistant" {
			role = "model"
		}
		appendMsg(role, msg.Content)
	}
	for len(out) > 0 && out[0].Role == "model" {
		out = out[1:]
	}
	appendMsg("user", message)
	return out
}

// generate memanggil Gemini generateContent dan mengembalikan
// teks jawaban. Key dikirim lewat header, bukan query string,
// supaya tidak bocor ke log URL.
func (c geminiClient) generate(ctx context.Context, system string,
	history []akspenAIMessage, message string, maxTokens int) (string, error) {
	if maxTokens <= 0 {
		maxTokens = 512
	}
	payload := map[string]any{
		"systemInstruction": geminiContent{
			Parts: []geminiPart{{Text: system}}},
		"contents": geminiContents(history, message),
		"generationConfig": map[string]any{
			"temperature":     0.7,
			"maxOutputTokens": maxTokens,
		},
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return "", err
	}
	endpoint := c.baseURL + "/v1beta/models/" +
		url.PathEscape(c.model) + ":generateContent"
	req, err := http.NewRequestWithContext(ctx, http.MethodPost,
		endpoint, bytes.NewReader(raw))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("x-goog-api-key", c.apiKey)

	client := c.httpClient
	if client == nil {
		client = &http.Client{Timeout: 95 * time.Second}
	}
	resp, err := client.Do(req)
	if err != nil {
		return "", fmt.Errorf("%w: %v", errGeminiUpstream, err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return "", fmt.Errorf("%w: %v", errGeminiUpstream, err)
	}
	if resp.StatusCode != http.StatusOK {
		// Badan error upstream tidak diteruskan/dilog utuh: bisa
		// memuat detail akun; status saja cukup untuk diagnosis.
		return "", fmt.Errorf("%w: status %d", errGeminiUpstream,
			resp.StatusCode)
	}
	var parsed struct {
		Candidates []struct {
			Content struct {
				Parts []geminiPart `json:"parts"`
			} `json:"content"`
			FinishReason string `json:"finishReason"`
		} `json:"candidates"`
		PromptFeedback struct {
			BlockReason string `json:"blockReason"`
		} `json:"promptFeedback"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return "", fmt.Errorf("%w: respons tidak terbaca", errGeminiUpstream)
	}
	var text strings.Builder
	if len(parsed.Candidates) > 0 {
		for _, part := range parsed.Candidates[0].Content.Parts {
			text.WriteString(part.Text)
		}
	}
	reply := strings.TrimSpace(text.String())
	if reply == "" {
		return "", errGeminiEmpty
	}
	return reply, nil
}

// akspenAITotalTimeout: anggaran TOTAL satu permintaan AI
// (utama + semua cadangan), di bawah timeout request 95 detik
// dan batas proxy ~100 detik supaya kegagalan sempat dibalas
// 502 + kuota dikembalikan, bukan putus di tengah. Provider
// utama bisa lambat (thread baru 20-40 detik), jadi totalnya
// tidak lagi 50 detik yang dibagi rata bertiga.
const akspenAITotalTimeout = 85 * time.Second

// akspenAILongTotalTimeout: anggaran total varian panjang
// (aiGenerateTimeout) untuk generate yang memang lama, saat
// ini gen-novel-bab bot (satu bab utuh 1000-3000 kata).
// Pemanggilnya wajib ikut memperpanjang jendela request-nya
// (requestTimeoutForPath /bot/analyze 260 detik + deadline
// koneksi handler), dan klien providernya varian panjang
// (aiGuardedHTTPLongClient) supaya tidak dipotong plafon
// klien biasa 95 detik.
const akspenAILongTotalTimeout = 240 * time.Second

// aiProviderChain menyusun slot provider yang LENGKAP
// (provider+model+key non-kosong sesudah trim) sesuai urutan
// coba. Daftar providers (bila ada) adalah sumbernya: yang
// disabled dan yang tidak lengkap dilewati. Tanpa providers,
// slot legacy utama -> cadangan -> cadangan 2. Slot ber-key
// kosong tidak pernah ditembak; utama kosong tapi cadangan
// lengkap tetap melayani.
func aiProviderChain(cfg akspenAIConfig) []akspenAIConfig {
	var slots []akspenAIConfig
	if len(cfg.Providers) > 0 {
		for _, p := range cfg.Providers {
			if !aiProviderEnabled(p) {
				continue
			}
			slots = append(slots, akspenAIConfig{
				Provider: p.Provider, Model: p.Model,
				APIKey: p.APIKey, BaseURL: p.BaseURL})
		}
	} else {
		slots = []akspenAIConfig{
			{Provider: cfg.Provider, Model: cfg.Model,
				APIKey: cfg.APIKey, BaseURL: cfg.BaseURL},
			{Provider: cfg.FallbackProvider, Model: cfg.FallbackModel,
				APIKey: cfg.FallbackAPIKey, BaseURL: cfg.FallbackBaseURL},
			{Provider: cfg.Fallback2Provider, Model: cfg.Fallback2Model,
				APIKey: cfg.Fallback2APIKey, BaseURL: cfg.Fallback2BaseURL},
		}
	}
	out := []akspenAIConfig{}
	for _, slot := range slots {
		slot.Provider = strings.TrimSpace(strings.ToLower(slot.Provider))
		slot.Model = strings.TrimSpace(slot.Model)
		slot.APIKey = strings.TrimSpace(slot.APIKey)
		slot.BaseURL = strings.TrimSpace(slot.BaseURL)
		if slot.Provider == "" || slot.Model == "" || slot.APIKey == "" {
			continue
		}
		slot.DailyLimit = cfg.DailyLimit
		out = append(out, slot)
	}
	return out
}

// aiConfigured: ada minimal satu slot provider lengkap.
func aiConfigured(cfg akspenAIConfig) bool {
	return len(aiProviderChain(cfg)) > 0
}

// aiAttemptBudget: provider yang sedang dicoba boleh memakai
// sisa anggaran dikurangi cadangan 8 detik per provider
// berikutnya, jadi provider utama yang lambat (thread baru
// 20-40 detik, muse2api non-streaming bisa 40-75 detik) tidak
// dipotong rata, tapi cadangan tetap punya jatah kalau utama
// menggantung sampai habis.
func aiAttemptBudget(remaining time.Duration, attemptsLeft int) time.Duration {
	if attemptsLeft < 1 {
		attemptsLeft = 1
	}
	if remaining <= 0 {
		return 0
	}
	if attemptsLeft == 1 {
		return remaining
	}
	budget := remaining - 8*time.Second*time.Duration(attemptsLeft-1)
	if budget < remaining/time.Duration(attemptsLeft) {
		budget = remaining / time.Duration(attemptsLeft)
	}
	return budget
}

// aiGenerate mencoba rantai provider dalam satu anggaran total
// bawaan (akspenAITotalTimeout).
func (s *server) aiGenerate(ctx context.Context, cfg akspenAIConfig,
	system string, history []akspenAIMessage, message string,
	maxTokens int) (string, error) {
	return s.aiGenerateTimeout(ctx, cfg, system, history, message,
		maxTokens, akspenAITotalTimeout)
}

// aiGenerateTimeout sama dengan aiGenerate tapi anggaran
// totalnya ditentukan pemanggil (<=0 = bawaan). Urutan coba
// tetap urutan rantai panel persis: provider gagal/lambat
// lanjut ke slot berikutnya dalam sisa anggaran yang sama.
// Anggaran di atas bawaan memakai klien provider varian
// panjang supaya plafon klien biasa tidak memotong attempt.
func (s *server) aiGenerateTimeout(ctx context.Context, cfg akspenAIConfig,
	system string, history []akspenAIMessage, message string,
	maxTokens int, totalTimeout time.Duration) (string, error) {
	chain := aiProviderChain(cfg)
	if len(chain) == 0 {
		return "", errGeminiUpstream
	}
	// Identitas AKSPEN ditempel di corong tunggal ini:
	// semua permukaan AI kena, provider apa pun yang jalan.
	system = akspenAIWithIdentity(system)
	if totalTimeout <= 0 {
		totalTimeout = akspenAITotalTimeout
	}
	long := totalTimeout > akspenAITotalTimeout
	ctx, cancel := context.WithTimeout(ctx, totalTimeout)
	defer cancel()
	deadline, _ := ctx.Deadline()
	var err error
	var reply string
	for i, slot := range chain {
		budget := aiAttemptBudget(time.Until(deadline), len(chain)-i)
		if budget <= 0 {
			break
		}
		attemptCtx, attemptCancel := context.WithTimeout(ctx, budget)
		reply, err = s.aiGenerateOne(attemptCtx, slot, system,
			history, message, maxTokens, long)
		attemptCancel()
		if err == nil {
			return akspenAIScrubIdentity(reply), nil
		}
		if ctx.Err() != nil {
			break
		}
	}
	if err == nil {
		err = errGeminiUpstream
	}
	return "", err
}

// aiHTTPDoer memisahkan percobaan provider dari klien terjaga
// produksi supaya unit test bisa memakai server lokal tanpa
// melonggarkan anti-SSRF (pola akspenBotCoverHTTPDoer).
type aiHTTPDoer interface {
	Do(*http.Request) (*http.Response, error)
}

// aiGuardedClientFor memilih klien terjaga sesuai anggaran:
// varian panjang hanya untuk aiGenerateTimeout di atas bawaan.
func aiGuardedClientFor(long bool) *http.Client {
	if long {
		return aiGuardedHTTPLongClient()
	}
	return aiGuardedHTTPClient()
}

func (s *server) aiGenerateOne(ctx context.Context, cfg akspenAIConfig,
	system string, history []akspenAIMessage, message string,
	maxTokens int, long bool) (string, error) {
	// Base URL dari panel admin wajib https publik (anti-SSRF),
	// termasuk nilai lama yang tersimpan sebelum validasi ini:
	// yang tidak lolos tidak pernah dihubungi, rantai cadangan
	// tetap dicoba. Host bawaan/env (GeminiBaseURL test) tidak
	// lewat sini karena cfg.BaseURL kosong.
	if base := strings.TrimSpace(cfg.BaseURL); base != "" &&
		!validAIBaseURL(base) {
		return "", fmt.Errorf("%w: base url tidak diizinkan",
			errGeminiUpstream)
	}
	if cfg.Provider == "openai" {
		return openAIGenerate(ctx, cfg, system, history, message, maxTokens, long)
	}
	if cfg.Provider == "adaption" {
		return adaptionGenerate(ctx, cfg, system, history, message,
			maxTokens, aiGuardedClientFor(long))
	}
	base := strings.TrimSuffix(strings.TrimSpace(cfg.BaseURL), "/")
	if base == "" {
		base = strings.TrimSuffix(strings.TrimSpace(s.cfg.GeminiBaseURL), "/")
	}
	if base == "" {
		base = geminiDefaultBaseURL
	}
	// Klien biasa 95 detik; anggaran panjang butuh plafon di
	// atasnya (250 detik) supaya konteks attempt yang memotong.
	clientTimeout := 95 * time.Second
	if long {
		clientTimeout = 250 * time.Second
	}
	httpClient := &http.Client{Timeout: clientTimeout}
	if strings.TrimSpace(cfg.BaseURL) != "" {
		// Base URL panel: dialer mem-pin IP publik hasil
		// resolve + redirect hanya https publik.
		httpClient = aiGuardedClientFor(long)
	}
	client := geminiClient{apiKey: cfg.APIKey, model: cfg.Model,
		baseURL: base, httpClient: httpClient}
	return client.generate(ctx, system, history, message, maxTokens)
}

func openAIGenerate(ctx context.Context, cfg akspenAIConfig,
	system string, history []akspenAIMessage, message string,
	maxTokens int, long bool) (string, error) {
	if maxTokens <= 0 {
		maxTokens = 512
	}
	base := strings.TrimSuffix(strings.TrimSpace(cfg.BaseURL), "/")
	if base == "" {
		base = "https://api.openai.com/v1"
	}
	messages := []map[string]string{{"role": "system", "content": system}}
	for _, m := range history {
		role := "user"
		if m.Role == "assistant" {
			role = "assistant"
		}
		messages = append(messages, map[string]string{
			"role": role, "content": m.Content})
	}
	messages = append(messages, map[string]string{
		"role": "user", "content": message})
	payload := map[string]any{
		"model": cfg.Model, "messages": messages,
		"temperature": 0.7, "max_tokens": maxTokens,
	}
	// GLM thinking selalu menyala dan memakan max_tokens sebelum
	// content keluar; effort low membuatnya hemat dan tetap menjawab.
	if strings.Contains(strings.ToLower(cfg.Model), "glm") || strings.Contains(strings.ToLower(cfg.Model), "gpt-oss") {
		payload["reasoning_effort"] = "low"
	}
	raw, _ := json.Marshal(payload)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost,
		base+"/chat/completions", bytes.NewReader(raw))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+cfg.APIKey)
	// Selalu klien terjaga: base URL panel sudah divalidasi di
	// aiGenerateOne, host bawaan api.openai.com publik.
	resp, err := aiGuardedClientFor(long).Do(req)
	if err != nil {
		return "", fmt.Errorf("%w: %v", errGeminiUpstream, err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("%w: status %d", errGeminiUpstream, resp.StatusCode)
	}
	var parsed struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
	}
	if json.Unmarshal(body, &parsed) != nil || len(parsed.Choices) == 0 {
		return "", errGeminiEmpty
	}
	reply := strings.TrimSpace(parsed.Choices[0].Message.Content)
	if reply == "" {
		return "", errGeminiEmpty
	}
	return reply, nil
}

// adaptionGenerate memanggil Adaption Labs POST {base}/responses
// (gaya OpenAI Responses): system prompt lewat instructions,
// riwayat + pesan baru sebagai input user/assistant,
// store=false supaya percakapan member tidak disimpan di sisi
// provider. Base URL panel sudah divalidasi validAIBaseURL di
// aiGenerateOne dan request selalu lewat klien terjaga
// anti-SSRF (varian panjang untuk anggaran panjang); kosong =
// host bawaan adaptionDefaultBaseURL. Key hanya header
// Authorization, badan error upstream tidak diteruskan/dilog.
func adaptionGenerate(ctx context.Context, cfg akspenAIConfig,
	system string, history []akspenAIMessage, message string,
	maxTokens int, client aiHTTPDoer) (string, error) {
	if maxTokens <= 0 {
		maxTokens = 512
	}
	base := strings.TrimSuffix(strings.TrimSpace(cfg.BaseURL), "/")
	if base == "" {
		base = adaptionDefaultBaseURL
	}
	input := make([]map[string]string, 0, len(history)+1)
	for _, m := range history {
		role := "user"
		if m.Role == "assistant" {
			role = "assistant"
		}
		input = append(input, map[string]string{
			"role": role, "content": m.Content})
	}
	input = append(input, map[string]string{
		"role": "user", "content": message})
	payload := map[string]any{
		"model":             cfg.Model,
		"instructions":      system,
		"input":             input,
		"max_output_tokens": maxTokens,
		"temperature":       0.7,
		"store":             false,
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return "", err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost,
		base+"/responses", bytes.NewReader(raw))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+cfg.APIKey)
	resp, err := client.Do(req)
	if err != nil {
		return "", fmt.Errorf("%w: %v", errGeminiUpstream, err)
	}
	defer resp.Body.Close()
	// Plafon di atas provider teks lain: bab panjang 6500 token
	// plus item output non-teks (reasoning) bisa jauh lebih
	// besar dari jawaban chat biasa.
	body, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return "", fmt.Errorf("%w: %v", errGeminiUpstream, err)
	}
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("%w: status %d", errGeminiUpstream,
			resp.StatusCode)
	}
	return adaptionParseReply(body)
}

// adaptionParseReply membaca teks jawaban respons /responses:
// output_text tingkat atas menang bila terisi; selain itu teks
// digabung dari output[].content[] bertipe output_text/text
// (item reasoning dan tipe lain dilewati). Tanpa teks sama
// sekali = errGeminiEmpty, JSON rusak = errGeminiUpstream.
func adaptionParseReply(body []byte) (string, error) {
	var parsed struct {
		OutputText string `json:"output_text"`
		Output     []struct {
			Content []struct {
				Type string `json:"type"`
				Text string `json:"text"`
			} `json:"content"`
		} `json:"output"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return "", fmt.Errorf("%w: respons tidak terbaca", errGeminiUpstream)
	}
	if reply := strings.TrimSpace(parsed.OutputText); reply != "" {
		return reply, nil
	}
	var text strings.Builder
	for _, item := range parsed.Output {
		for _, part := range item.Content {
			if part.Type == "output_text" || part.Type == "text" {
				text.WriteString(part.Text)
			}
		}
	}
	reply := strings.TrimSpace(text.String())
	if reply == "" {
		return "", errGeminiEmpty
	}
	return reply, nil
}
