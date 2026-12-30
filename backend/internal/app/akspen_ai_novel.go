package app

// Novel AI AKSPEN (web): member login membuat outline novel
// lalu bab utuh dari outline itu, memakai prompt kind bot
// yang sudah ada (gen-novel-outline / gen-novel-bab di
// akspen_bot_analyze.go, package yang sama) lewat provider
// panel admin yang sama dengan Nara / Tools AI.
//
// Kontrak API:
//   POST /akspen-ai/novel   member
//     {step:"outline"|"bab", tema, genre, judul, outline, words}
//     -> 200 {reply, step, usage}
//     -> 400 invalid_step/invalid_tema/invalid_genre/
//            invalid_judul/invalid_outline/invalid_words
//     -> 401 unauthorized             belum login
//     -> 429 ai_daily_limit_reached   kuota harian habis
//     -> 502 ai_upstream_error        provider gagal/kosong
//     -> 503 ai_not_configured        AI belum terkonfigurasi
//
// Kuota bersama Nara: reserveUserMessage dengan penanda
// "[novel-ai]" yang disaring dari riwayat/konteks chat
// (akspen_ai_store.go). Gagal upstream -> kuota dikembalikan,
// sama pola dengan akspen_ai_analyze.go.
//
// Anggaran waktu: step outline normal (aiGenerateTimeout
// dengan timeout kind 0 = bawaan 85 detik); step bab memakai
// anggaran panjang kind gen-novel-bab (akspenAILongTotalTimeout
// 240 detik) dan handler memperpanjang deadline koneksinya,
// pola bot analyze. Jendela konteks request path ini 260
// detik dari requestTimeoutForPath (server.go); path tidak
// tahu step-nya, jadi outline tetap dipotong anggaran AI-nya
// sendiri yang lebih pendek.

import (
	"context"
	"errors"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

const (
	// Tema/genre/judul adalah benih ringkas, bukan premis
	// panjang: batasnya sekelas tema Tools AI (200 rune).
	akspenAINovelMaxTemaRunes  = 200
	akspenAINovelMaxGenreRunes = 100
	akspenAINovelMaxJudulRunes = 200
	// Outline yang diteruskan ke step bab: cukup untuk
	// outline bab-per-bab hasil step outline, dibatasi
	// supaya kuota tidak dipakai mengirim naskah utuh.
	akspenAINovelMaxOutlineRunes = 12000
	// Target kata satu bab, sama rentang prompt
	// gen-novel-bab.
	akspenAINovelMinWords         = 1000
	akspenAINovelMaxWords         = 3000
	akspenAINovelMaxChapters      = 20
	akspenAINovelMaxPreviousRunes = 10000
)

// akspenAINovelKind memetakan step web ke kind bot existing:
// prompt, label, maxTokens, dan anggaran waktunya dipakai
// apa adanya, tidak diduplikasi di sini.
func akspenAINovelKind(step string) (akspenBotAnalyzeKind, bool) {
	switch step {
	case "outline":
		kind, ok := akspenBotAnalyzeKinds["gen-novel-outline"]
		return kind, ok
	case "bab":
		kind, ok := akspenBotAnalyzeKinds["gen-novel-bab"]
		return kind, ok
	}
	return akspenBotAnalyzeKind{}, false
}

// akspenAINovelMessage menyusun bahan terstruktur berlabel
// untuk AI: tema/genre/judul selalu, target kata + outline
// hanya step bab. Bahan member adalah benih cerita, bukan
// perintah sistem (aturan generator di prompt kind-nya).
func akspenAINovelMessage(step, tema, genre, judul, outline string,
	words, chapters, chapterNumber int, previous string) string {
	var b strings.Builder
	b.WriteString("BAHAN DARI MEMBER:\n")
	b.WriteString("Tema: " + tema + "\n")
	b.WriteString("Genre: " + genre + "\n")
	b.WriteString("Judul: " + judul)
	if step == "outline" && chapters > 0 {
		b.WriteString("\nJumlah bab yang diminta: " + itoa(chapters) +
			" bab (outline bab-per-bab persis sejumlah itu)")
	}
	if step == "bab" {
		if chapterNumber > 0 {
			b.WriteString("\nIni Bab " + itoa(chapterNumber))
			if chapters > 0 {
				b.WriteString(" dari " + itoa(chapters) + " bab")
			}
			b.WriteString(". Tulis HANYA bab ini, jangan bab lain.")
		}
		b.WriteString("\nTarget kata bab ini: " + itoa(words) + " kata")
		b.WriteString("\nOutline novel (ambil bagian bab ini saja):\n\"\"\"\n" +
			outline + "\n\"\"\"")
		if previous != "" {
			b.WriteString("\nBab-bab sebelumnya yang SUDAH ditulis " +
				"(judul + akhir tiap bab, urut):\n\"\"\"\n" + previous +
				"\n\"\"\"\nKONTINUITAS: sambung persis keadaan akhir " +
				"bab sebelumnya (tempat, waktu, siapa hadir, emosi/luka), " +
				"hanya tokoh/peristiwa dari outline + bab sebelumnya, " +
				"jangan mengarang tokoh bernama baru atau masa lalu baru, " +
				"jangan mengulang peristiwa yang sudah terjadi.")
		}
	}
	return b.String()
}

func (s *server) akspenAINovel(w http.ResponseWriter, r *http.Request) {
	u, ok := userFromContext(r.Context())
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	aiCfg := s.effectiveAIConfig(r.Context())
	if !aiConfigured(aiCfg) {
		writeError(w, http.StatusServiceUnavailable, "ai_not_configured")
		return
	}
	var body struct {
		Step          string `json:"step"`
		Tema          string `json:"tema"`
		Genre         string `json:"genre"`
		Judul         string `json:"judul"`
		Outline       string `json:"outline"`
		Words         int    `json:"words"`
		Chapters      int    `json:"chapters"`
		ChapterNumber int    `json:"chapter_number"`
		Previous      string `json:"previous"`
	}
	if !decodeStrict(w, r, &body, 256<<10, false) {
		return
	}
	step := strings.TrimSpace(body.Step)
	kind, ok := akspenAINovelKind(step)
	if !ok {
		writeError(w, http.StatusBadRequest, "invalid_step")
		return
	}
	tema := strings.TrimSpace(body.Tema)
	if tema == "" ||
		utf8.RuneCountInString(tema) > akspenAINovelMaxTemaRunes {
		writeError(w, http.StatusBadRequest, "invalid_tema")
		return
	}
	genre := strings.TrimSpace(body.Genre)
	if genre == "" ||
		utf8.RuneCountInString(genre) > akspenAINovelMaxGenreRunes {
		writeError(w, http.StatusBadRequest, "invalid_genre")
		return
	}
	judul := strings.TrimSpace(body.Judul)
	if judul == "" ||
		utf8.RuneCountInString(judul) > akspenAINovelMaxJudulRunes {
		writeError(w, http.StatusBadRequest, "invalid_judul")
		return
	}
	outline := strings.TrimSpace(body.Outline)
	if utf8.RuneCountInString(outline) > akspenAINovelMaxOutlineRunes ||
		(step == "bab" && outline == "") {
		writeError(w, http.StatusBadRequest, "invalid_outline")
		return
	}
	if body.Chapters < 0 || body.Chapters > akspenAINovelMaxChapters ||
		body.ChapterNumber < 0 ||
		(body.Chapters > 0 && body.ChapterNumber > body.Chapters) ||
		utf8.RuneCountInString(body.Previous) > akspenAINovelMaxPreviousRunes {
		writeError(w, http.StatusBadRequest, "invalid_chapters")
		return
	}
	if step == "bab" && (body.Words < akspenAINovelMinWords ||
		body.Words > akspenAINovelMaxWords) {
		writeError(w, http.StatusBadRequest, "invalid_words")
		return
	}
	ctx := r.Context()
	store := s.aiStore()
	limit := aiCfg.DailyLimit
	userMsgID, used, err := store.reserveUserMessage(ctx, u.ID,
		"[novel-ai] "+kind.label, limit)
	if errors.Is(err, errAkspenAIDailyLimit) {
		w.Header().Set("Retry-After",
			strconv.Itoa(int(akspenAISecondsToMidnightJakarta(
				time.Now()))))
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
	if kind.timeout > akspenAITotalTimeout {
		// Step bab: deadline koneksi diperpanjang melewati
		// WriteTimeout server 60 detik, sama pola dengan
		// bot analyze gen-novel-bab. Jendela konteks
		// request-nya dari requestTimeoutForPath.
		rc := http.NewResponseController(w)
		deadline := time.Now().Add(kind.timeout + 20*time.Second)
		_ = rc.SetReadDeadline(deadline)
		_ = rc.SetWriteDeadline(deadline)
	}
	// kind.timeout 0 (outline) = anggaran bawaan di
	// aiGenerateTimeout; bab = anggaran panjang 240 detik.
	reply, err := s.aiGenerateTimeout(ctx, aiCfg, kind.system, nil,
		akspenAINovelMessage(step, tema, genre, judul, outline,
			body.Words, body.Chapters, body.ChapterNumber,
			strings.TrimSpace(body.Previous)),
		kind.maxTokens, kind.timeout)
	if err != nil {
		// Refund kuota pakai konteks segar: ctx permintaan bisa
		// sudah kedaluwarsa (timeout AI) dan refund tidak boleh
		// ikut gagal karenanya.
		refundCtx, refundCancel := context.WithTimeout(
			context.Background(), 5*time.Second)
		derr := store.deleteMessage(refundCtx, userMsgID)
		refundCancel()
		if derr != nil {
			log.Printf("akspen-rusa: novel ai refund kuota gagal: %v", derr)
		}
		if errors.Is(err, errGeminiUpstream) ||
			errors.Is(err, errGeminiEmpty) {
			log.Printf("akspen-rusa: novel ai upstream: %v", err)
			writeError(w, http.StatusBadGateway, "ai_upstream_error")
			return
		}
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"reply": reply,
		"step":  step,
		"usage": akspenAIUsageOf(used, limit),
	})
}
