package app

// Cover premium Rinara-MD (bot WA) lewat POST /bot/cover,
// autentikasi token bersama X-Bot-Token sama dengan endpoint
// /bot/* lain (requireAkspenBotToken di rute, server.go) dan
// gerbang premium + kuota di bot.
//
// Kontrak:
//   POST /bot/cover {prompt} atau {title,genre,synopsis,style}
//     -> 200 {image_url,prompt}   provider memberi URL gambar
//     -> 200 {b64_json,prompt}    provider memberi base64
//     -> 400 invalid_cover_prompt bahan kosong/kepanjangan
//     -> 502 ai_image_unavailable {error,message,prompt}
//        semua provider gagal/tidak ada provider gambar; prompt
//        cover final tetap dikembalikan supaya bot bisa
//        menampilkannya ke member (generate manual di tempat
//        lain), bukan jalan buntu.
//
// Provider: rantai AI panel admin yang sama dengan Tanya AI
// (effectiveAIConfig + aiProviderChain), hanya slot
// OpenAI-compatible (provider "openai") yang dicoba, urut
// utama -> cadangan, POST {base}/images/generations dengan
// model slot itu, n=1, size 1024x1536 (rasio cover 2:3).
// Slot Gemini dilewati (bukan endpoint images/generations).
// Base URL panel tetap wajib https publik (validAIBaseURL) dan
// request lewat klien terjaga anti-SSRF (aiGuardedHTTPClient),
// sama seperti chat completions. Key hanya header
// Authorization ke provider, tidak pernah ke klien/log; badan
// error upstream tidak diteruskan/dilog (status saja).

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"net/url"
	"strings"
	"time"
	"unicode/utf8"
)

const (
	// akspenBotCoverSize: ukuran portrait rasio 2:3 yang
	// diterima endpoint images/generations OpenAI-compatible
	// (gpt-image dan sejenisnya).
	akspenBotCoverSize = "1024x1536"
	// Batas bahan cover (rune): prompt siap pakai atau bahan
	// penyusunnya. Sinopsis cukup ringkasnya, bukan satu bab.
	akspenBotCoverMaxPromptRunes   = 2000
	akspenBotCoverMaxTitleRunes    = 200
	akspenBotCoverMaxGenreRunes    = 100
	akspenBotCoverMaxSynopsisRunes = 2000
	akspenBotCoverMaxStyleRunes    = 200
	// akspenBotCoverMaxB64Chars: plafon b64_json yang diterima
	// (kurang lebih 12 MB gambar). Di atas itu respons ditolak
	// dan provider berikutnya dicoba: gambar sebesar itu juga
	// tidak terkirim wajar lewat WhatsApp.
	akspenBotCoverMaxB64Chars = 16 << 20
	// akspenBotCoverMaxBodyBytes: plafon baca badan respons
	// provider, di atas plafon b64 + bungkus JSON-nya.
	akspenBotCoverMaxBodyBytes = 24 << 20
)

// akspenBotCoverRequest adalah payload POST /bot/cover. Prompt
// siap pakai menang bila terisi; selain itu prompt disusun
// server dari title/genre/synopsis/style. Description alias
// synopsis untuk pemanggil yang memakai nama itu.
type akspenBotCoverRequest struct {
	Prompt      string `json:"prompt"`
	Title       string `json:"title"`
	Genre       string `json:"genre"`
	Synopsis    string `json:"synopsis"`
	Description string `json:"description"`
	Style       string `json:"style"`
}

// akspenBotCoverPrompt menyusun prompt cover final dari payload
// dan memvalidasi batasnya. ok=false = bahan kosong semua atau
// ada field kepanjangan (400 invalid_cover_prompt). Prompt
// final selalu Bahasa Inggris berkendala cover (portrait 2:3,
// tanpa teks/judul/watermark: teks hasil model gambar rawan
// rusak, judul ditambah member/bot sesudahnya) dan prompt
// inilah yang dikirim ke provider sekaligus dikembalikan ke
// bot, termasuk saat 502.
func akspenBotCoverPrompt(body akspenBotCoverRequest) (string, bool) {
	prompt := strings.TrimSpace(body.Prompt)
	title := strings.TrimSpace(body.Title)
	genre := strings.TrimSpace(body.Genre)
	synopsis := strings.TrimSpace(body.Synopsis)
	if synopsis == "" {
		synopsis = strings.TrimSpace(body.Description)
	}
	style := strings.TrimSpace(body.Style)
	if utf8.RuneCountInString(prompt) > akspenBotCoverMaxPromptRunes ||
		utf8.RuneCountInString(title) > akspenBotCoverMaxTitleRunes ||
		utf8.RuneCountInString(genre) > akspenBotCoverMaxGenreRunes ||
		utf8.RuneCountInString(synopsis) > akspenBotCoverMaxSynopsisRunes ||
		utf8.RuneCountInString(style) > akspenBotCoverMaxStyleRunes {
		return "", false
	}
	if prompt == "" && title == "" && synopsis == "" {
		return "", false
	}
	const coverConstraints = "Vertical book cover illustration, portrait 2:3 composition, " +
		"one strong focal subject, cinematic lighting, rich detail, " +
		"no text, no title, no letters, no watermark, no border."
	if prompt != "" {
		return prompt + "\n" + coverConstraints, true
	}
	var b strings.Builder
	b.WriteString("Book cover illustration")
	if genre != "" {
		b.WriteString(" for a " + genre + " novel")
	}
	if title != "" {
		b.WriteString(" titled \"" + title + "\"")
	}
	b.WriteString(".")
	if synopsis != "" {
		b.WriteString(" Scene and mood based on this story: " + synopsis)
	}
	if style != "" {
		b.WriteString(" Art style: " + style + ".")
	}
	b.WriteString(" " + coverConstraints)
	return b.String(), true
}

// akspenBotCoverSlots menyaring rantai provider panel menjadi
// slot yang bisa images/generations: provider openai saja,
// base URL panel lolos validAIBaseURL (yang tidak lolos tidak
// pernah dihubungi, sama seperti aiGenerateOne), base kosong
// menjadi host bawaan OpenAI. Urutan rantai dipertahankan.
func akspenBotCoverSlots(cfg akspenAIConfig) []akspenAIConfig {
	var out []akspenAIConfig
	for _, slot := range aiProviderChain(cfg) {
		if slot.Provider != "openai" {
			continue
		}
		base := strings.TrimSuffix(strings.TrimSpace(slot.BaseURL), "/")
		if base != "" && !validAIBaseURL(base) {
			continue
		}
		if base == "" {
			base = "https://api.openai.com/v1"
		}
		slot.BaseURL = base
		out = append(out, slot)
	}
	return out
}

// akspenBotCoverResult hasil satu provider yang berhasil:
// tepat satu dari ImageURL/B64JSON terisi.
type akspenBotCoverResult struct {
	ImageURL string
	B64JSON  string
}

var errAkspenBotCoverUnavailable = errors.New("ai image unavailable")

// akspenBotCoverHTTPDoer memisahkan percobaan provider dari
// klien terjaga produksi supaya unit test bisa memakai server
// lokal tanpa melonggarkan anti-SSRF.
type akspenBotCoverHTTPDoer interface {
	Do(*http.Request) (*http.Response, error)
}

// akspenBotCoverGenerate mencoba slot OpenAI-compatible satu
// per satu dalam anggaran total yang sama dengan AI chat
// (akspenAITotalTimeout, jatah per attempt aiAttemptBudget):
// provider lambat/gagal tidak menghabiskan seluruh jendela,
// cadangan tetap kebagian. Semua gagal (termasuk tidak ada
// slot) = errAkspenBotCoverUnavailable.
func akspenBotCoverGenerate(ctx context.Context, slots []akspenAIConfig,
	prompt string, client akspenBotCoverHTTPDoer) (akspenBotCoverResult, error) {
	if len(slots) == 0 {
		return akspenBotCoverResult{}, errAkspenBotCoverUnavailable
	}
	ctx, cancel := context.WithTimeout(ctx, akspenAITotalTimeout)
	defer cancel()
	deadline, _ := ctx.Deadline()
	for i, slot := range slots {
		budget := aiAttemptBudget(time.Until(deadline), len(slots)-i)
		if budget <= 0 {
			break
		}
		attemptCtx, attemptCancel := context.WithTimeout(ctx, budget)
		result, err := akspenBotCoverGenerateOne(attemptCtx, slot, prompt, client)
		attemptCancel()
		if err == nil {
			return result, nil
		}
		log.Printf("akspen-rusa: bot cover provider %d/%d (model %s) gagal: %v",
			i+1, len(slots), slot.Model, err)
		if ctx.Err() != nil {
			break
		}
	}
	return akspenBotCoverResult{}, errAkspenBotCoverUnavailable
}

// akspenBotCoverGenerateOne: satu POST images/generations.
// Error yang dikembalikan hanya memuat status/kelas kegagalan,
// tidak pernah badan upstream atau key.
func akspenBotCoverGenerateOne(ctx context.Context, slot akspenAIConfig,
	prompt string, client akspenBotCoverHTTPDoer) (akspenBotCoverResult, error) {
	payload := map[string]any{
		"model":  slot.Model,
		"prompt": prompt,
		"n":      1,
		"size":   akspenBotCoverSize,
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return akspenBotCoverResult{}, err
	}
	base := strings.TrimSuffix(strings.TrimSpace(slot.BaseURL), "/")
	req, err := http.NewRequestWithContext(ctx, http.MethodPost,
		base+"/images/generations", bytes.NewReader(raw))
	if err != nil {
		return akspenBotCoverResult{}, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+slot.APIKey)
	resp, err := client.Do(req)
	if err != nil {
		return akspenBotCoverResult{}, err
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, akspenBotCoverMaxBodyBytes))
	if err != nil {
		return akspenBotCoverResult{}, err
	}
	if resp.StatusCode != http.StatusOK {
		return akspenBotCoverResult{},
			errors.New("upstream status " + itoa(resp.StatusCode))
	}
	var parsed struct {
		Data []struct {
			URL     string `json:"url"`
			B64JSON string `json:"b64_json"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil || len(parsed.Data) == 0 {
		return akspenBotCoverResult{}, errors.New("upstream respons tanpa data gambar")
	}
	// URL menang atas b64: jauh lebih kecil untuk diteruskan
	// bot ke WhatsApp. Hanya https berhost yang diterima.
	if imageURL := strings.TrimSpace(parsed.Data[0].URL); imageURL != "" {
		if u, err := url.Parse(imageURL); err == nil &&
			u.Scheme == "https" && u.Host != "" {
			return akspenBotCoverResult{ImageURL: imageURL}, nil
		}
	}
	if b64 := strings.TrimSpace(parsed.Data[0].B64JSON); b64 != "" &&
		len(b64) <= akspenBotCoverMaxB64Chars {
		if _, err := base64.StdEncoding.DecodeString(b64); err == nil {
			return akspenBotCoverResult{B64JSON: b64}, nil
		}
	}
	return akspenBotCoverResult{}, errors.New("upstream gambar tidak valid")
}

func (s *server) akspenBotCover(w http.ResponseWriter, r *http.Request) {
	var body akspenBotCoverRequest
	if !decodeStrict(w, r, &body, 64<<10, false) {
		return
	}
	prompt, ok := akspenBotCoverPrompt(body)
	if !ok {
		writeError(w, http.StatusBadRequest, "invalid_cover_prompt")
		return
	}
	slots := akspenBotCoverSlots(s.effectiveAIConfig(r.Context()))
	result, err := akspenBotCoverGenerate(r.Context(), slots, prompt,
		aiGuardedHTTPClient())
	if err != nil {
		// Gagal semua bukan jalan buntu: prompt cover final
		// ikut dikembalikan supaya bot menampilkannya ke
		// member untuk generate manual.
		log.Printf("akspen-rusa: bot cover gagal semua provider (%d slot openai)",
			len(slots))
		writeErrorFields(w, http.StatusBadGateway, "ai_image_unavailable",
			map[string]any{"prompt": prompt})
		return
	}
	if result.ImageURL != "" {
		writeJSON(w, http.StatusOK, map[string]any{
			"image_url": result.ImageURL, "prompt": prompt})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"b64_json": result.B64JSON, "prompt": prompt})
}
