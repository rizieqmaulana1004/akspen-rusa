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
	"errors"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

const akspenAIAnalyzeMaxRunes = 12000

var akspenAIAnalyzeKinds = map[string]struct {
	label  string
	system string
}{
	"bab": {
		label:  "Analisis Bab",
		system: `Kamu editor kepenulisan AKSPEN RUSA. Analisis bab berikut secara kualitatif, bahasa Indonesia ringkas dan terstruktur dengan judul: Kekuatan, Masalah Utama, Struktur & Ritme, Tokoh & POV, Hook & Penutup, 3 Langkah Revisi. Sebut bukti konkret dari teks (kutip frasa pendek). Jangan menulis ulang babnya, jangan mengarang hitungan kata/statistik. Maksimal sekitar 450 kata.`,
	},
	"dialog": {
		label:  "Analisis Dialog",
		system: `Kamu editor dialog AKSPEN RUSA. Analisis dialog dalam teks berikut, bahasa Indonesia ringkas terstruktur: Kealamian, Suara Tokoh, Subteks, Dialog Tag & Aksi, 3 Langkah Perbaikan. Kutip frasa pendek sebagai bukti. Jangan menulis ulang seluruh adegan, jangan mengarang statistik. Maksimal sekitar 350 kata.`,
	},
	"narasi": {
		label:  "Analisis Narasi",
		system: `Kamu editor narasi AKSPEN RUSA. Analisis narasi teks berikut, bahasa Indonesia ringkas terstruktur: POV & Jarak Narator, Deskripsi & Indra, Ritme Kalimat, Show vs Tell, 3 Langkah Perbaikan. Kutip frasa pendek sebagai bukti. Jangan menulis ulang seluruh teks, jangan mengarang statistik. Maksimal sekitar 350 kata.`,
	},
	"prompt": {
		label: "Prompt Latihan",
		system: `Kamu pelatih menulis AKSPEN RUSA. Buat SATU prompt latihan menulis yang segar dan spesifik dalam bahasa Indonesia. Format persis:
Tema: <tema singkat>
Target: <target kata/waktu>
Prompt: <2-3 kalimat instruksi konkret dengan situasi, batasan teknik, dan twist kecil>
Jangan beri penjelasan lain di luar format itu.`,
	},
}

func (s *server) akspenAIAnalyze(w http.ResponseWriter, r *http.Request) {
	u, ok := userFromContext(r.Context())
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	aiCfg := s.effectiveAIConfig(r.Context())
	if strings.TrimSpace(aiCfg.APIKey) == "" {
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
	reply, err := s.aiGenerate(ctx, aiCfg, kind.system, nil, message)
	if err != nil {
		if derr := store.deleteMessage(ctx, userMsgID); derr != nil {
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
