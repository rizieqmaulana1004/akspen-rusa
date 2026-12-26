package app

// Tools AI AKSPEN: Analisis Bab, Analisis Dialog, Analisis
// Narasi, Prompt Latihan Acak memakai provider utama/cadangan
// panel admin (aiGenerate, sama seperti Tanya AI). Hitungan
// pasti (kata/kalimat/porsi dialog) tetap lokal di frontend;
// AI hanya penilaian kualitatif. Kuota bersama Tanya AI:
// reserveUserMessage dengan penanda "[tools-ai]" yang disaring
// dari riwayat/konteks chat (akspen_ai_store.go). Gagal
// upstream -> kuota dikembalikan, frontend fallback lokal.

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

const akspenAIAnalyzeMaxRunes = 12000

// Format jawaban dikunci pendek dan tanpa markdown supaya
// frontend bisa merendernya jadi card Skor/Ringkas/Kekuatan/
// Masalah/Saran. Parser frontend tetap membersihkan markdown
// lama sebagai pengaman.
const akspenAIAnalysisFormat = `
Jawab PERSIS format ini, bahasa Indonesia sederhana:
Skor: <angka 0-100>/100
Ringkas: <1 kalimat, maks 18 kata>
Kekuatan:
- <maks 3 poin, tiap poin maks 14 kata>
Masalah:
- <maks 3 poin, tiap poin maks 14 kata>
Saran:
- <maks 3 poin konkret, tiap poin maks 14 kata>
Total maks 130 kata. DILARANG memakai markdown: tanpa **, #, backtick, atau judul lain. Jangan mengarang statistik.`

var akspenAIAnalyzeKinds = map[string]struct {
	label     string
	system    string
	maxTokens int
}{
	"bab": {
		label: "Analisis Bab", maxTokens: 384,
		system: "Kamu editor kepenulisan AKSPEN RUSA. Nilai bab ini: struktur, ritme, tokoh, POV, hook, penutup. Sebut bukti frasa pendek bila perlu. Jangan menulis ulang babnya." + akspenAIAnalysisFormat,
	},
	"dialog": {
		label: "Analisis Dialog", maxTokens: 384,
		system: "Kamu editor dialog AKSPEN RUSA. Nilai dialog teks ini: kealamian, suara tokoh, subteks, dialog tag dan aksi. Jangan menulis ulang adegannya." + akspenAIAnalysisFormat,
	},
	"narasi": {
		label: "Analisis Narasi", maxTokens: 384,
		system: "Kamu editor narasi AKSPEN RUSA. Nilai narasi teks ini: POV, deskripsi dan indra, ritme kalimat, show vs tell. Jangan menulis ulang teksnya." + akspenAIAnalysisFormat,
	},
	"prompt": {
		label: "Prompt Latihan", maxTokens: 192,
		system: `Kamu pelatih menulis AKSPEN RUSA. Buat SATU prompt latihan segar dan spesifik, bahasa Indonesia sederhana. Format persis:
Tema: <tema singkat>
Target: <target kata/waktu>
Prompt: <maks 2 kalimat, total maks 45 kata, ada situasi dan batasan teknik>
Tanpa markdown (tanpa **, #, backtick) dan tanpa penjelasan lain.`,
	},
}

func (s *server) akspenAIAnalyze(w http.ResponseWriter, r *http.Request) {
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
		Kind string `json:"kind"`
		Text string `json:"text"`
		Tema string `json:"tema"`
	}
	if !decodeStrict(w, r, &body, 128<<10, false) {
		return
	}
	kind, ok := akspenAIAnalyzeKinds[strings.TrimSpace(body.Kind)]
	if !ok {
		writeError(w, http.StatusBadRequest, "invalid_kind")
		return
	}
	text := strings.TrimSpace(body.Text)
	tema := strings.TrimSpace(body.Tema)
	if utf8.RuneCountInString(tema) > 200 {
		writeError(w, http.StatusBadRequest, "invalid_tema")
		return
	}
	message := text
	if body.Kind == "prompt" {
		message = "Buatkan prompt latihan acak."
		if tema != "" {
			message += " Tema/genre yang diminta: " + tema
		}
	} else if utf8.RuneCountInString(text) < 50 ||
		utf8.RuneCountInString(text) > akspenAIAnalyzeMaxRunes {
		writeError(w, http.StatusBadRequest, "invalid_text")
		return
	}
	ctx := r.Context()
	store := s.aiStore()
	limit := aiCfg.DailyLimit
	userMsgID, used, err := store.reserveUserMessage(ctx, u.ID,
		"[tools-ai] "+kind.label, limit)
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
	reply, err := s.aiGenerate(ctx, aiCfg, kind.system, nil, message, kind.maxTokens)
	if err != nil {
		// Refund kuota pakai konteks segar: ctx permintaan bisa
		// sudah kedaluwarsa (timeout AI) dan refund tidak boleh
		// ikut gagal karenanya.
		refundCtx, refundCancel := context.WithTimeout(
			context.Background(), 5*time.Second)
		derr := store.deleteMessage(refundCtx, userMsgID)
		refundCancel()
		if derr != nil {
			log.Printf("akspen-rusa: tools ai refund kuota gagal: %v", derr)
		}
		if errors.Is(err, errGeminiUpstream) ||
			errors.Is(err, errGeminiEmpty) {
			log.Printf("akspen-rusa: tools ai upstream: %v", err)
			writeError(w, http.StatusBadGateway, "ai_upstream_error")
			return
		}
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"reply": reply,
		"kind":  body.Kind,
		"usage": akspenAIUsageOf(used, limit),
	})
}
