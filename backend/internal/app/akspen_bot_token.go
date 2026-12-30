package app

// Token bot Rinara-MD dari panel admin (Super User saja).
//
// Token tersimpan di akspen_settings key "bot_token",
// terenkripsi at-rest (encryptAIStoredKey slot "bot-token").
// Urutan sumber efektif sama pola Google/R2:
//  1. Baris panel ada -> itu sumber kebenaran (termasuk
//     dikosongkan = bot mati, env tidak menghidupkan lagi).
//  2. Baris belum ada -> fallback env AKSPEN_BOT_TOKEN lama,
//     supaya bot yang sedang jalan tidak putus saat deploy.
//
// Beda dari secret lain: GET panel MENGEMBALIKAN token apa
// adanya, karena Super User memang harus menyalinnya ke env
// bot di PC/panel bot. Itu hanya untuk super_admin, respons
// no-store, dan route-nya diaudit auditStaff (method/path/
// status saja, token tidak pernah masuk log/audit).

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

const (
	botTokenSettingKey = "bot_token"
	botTokenSlot       = "bot-token"
)

type botTokenStored struct {
	Token string `json:"token,omitempty"` // enc:v1:...
}

type botTokenBody struct {
	Token      string `json:"token"`
	Regenerate bool   `json:"regenerate,omitempty"`
	Clear      bool   `json:"clear,omitempty"`
}

var errInvalidBotToken = errors.New("invalid bot token")

func validBotToken(token string) bool {
	if len(token) < 16 || len(token) > 128 ||
		strings.HasPrefix(token, aiStoredKeyPrefix) {
		return false
	}
	for _, r := range token {
		if r < 0x21 || r > 0x7e {
			return false
		}
	}
	return true
}

func generateBotToken() (string, error) {
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(buf), nil
}

func (s *server) loadBotTokenStored(
	ctx context.Context) (botTokenStored, bool, error) {
	var saved botTokenStored
	if s.pool == nil {
		return saved, false, nil
	}
	var raw []byte
	err := s.pool.QueryRow(ctx,
		`SELECT value FROM akspen_settings WHERE key = $1`,
		botTokenSettingKey).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return saved, false, nil
	}
	if err != nil {
		return saved, false, err
	}
	if err := json.Unmarshal(raw, &saved); err != nil {
		return saved, true, err
	}
	return saved, true, nil
}

// effectiveBotToken: token siap pakai + sumbernya
// ("panel"/"env"/""). DB gagal dibaca = kosong (fail closed),
// jangan jatuh ke env diam-diam bila panel mungkin sudah
// mengganti/mematikan token.
func (s *server) effectiveBotToken(
	ctx context.Context) (string, string) {
	saved, found, err := s.loadBotTokenStored(ctx)
	if err != nil {
		return "", ""
	}
	if found {
		return strings.TrimSpace(
			s.decryptAIStoredKey(botTokenSlot, saved.Token)), "panel"
	}
	if env := strings.TrimSpace(os.Getenv("AKSPEN_BOT_TOKEN")); env != "" {
		return env, "env"
	}
	return "", ""
}

// cachedBotToken: cache 5 detik supaya gerbang /bot/* tidak
// query DB tiap pesan; PUT panel mengosongkan cache seketika,
// jadi token baru langsung berlaku.
func (s *server) cachedBotToken(ctx context.Context) string {
	s.botTokenMu.Lock()
	if time.Now().Before(s.botTokenCacheUntil) {
		token := s.botTokenCache
		s.botTokenMu.Unlock()
		return token
	}
	s.botTokenMu.Unlock()

	token, _ := s.effectiveBotToken(ctx)

	if token != "" {
		// Token kosong tidak di-cache: kegagalan DB sesaat
		// tidak memperpanjang mati bot.
		s.botTokenMu.Lock()
		s.botTokenCache = token
		s.botTokenCacheUntil = time.Now().Add(5 * time.Second)
		s.botTokenMu.Unlock()
	}
	return token
}

func (s *server) invalidateBotTokenCache() {
	s.botTokenMu.Lock()
	s.botTokenCache = ""
	s.botTokenCacheUntil = time.Time{}
	s.botTokenMu.Unlock()
}

// akspenBotTokenOK memeriksa header terhadap token efektif
// panel/env. configured=false bila belum ada token sama
// sekali: endpoint bot mati total (503).
func (s *server) akspenBotTokenOK(
	ctx context.Context, got string) (configured, ok bool) {
	token := s.cachedBotToken(ctx)
	if token == "" {
		return false, false
	}
	got = strings.TrimSpace(got)
	return true, subtle.ConstantTimeCompare(
		[]byte(got), []byte(token)) == 1
}

func botTokenAdminResponse(token, source string) map[string]any {
	return map[string]any{
		"configured": token != "",
		"source":     source,
		"token":      token,
	}
}

// GET /admin/akspen-bot-token — Super User saja, token tampil
// untuk disalin ke bot; no-store + diaudit di route.
func (s *server) adminGetAkspenBotToken(
	w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if u.Classification != "super_admin" {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	token, source := s.effectiveBotToken(r.Context())
	w.Header().Set("Cache-Control", "private, no-store")
	writeJSON(w, http.StatusOK, botTokenAdminResponse(token, source))
}

// PUT /admin/akspen-bot-token — ganti manual {token},
// {regenerate:true} token acak baru, atau {clear:true}
// matikan bot. Token lama langsung tidak berlaku.
func (s *server) adminPutAkspenBotToken(
	w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if u.Classification != "super_admin" {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	var body botTokenBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	if s.pool == nil {
		s.serverError(w, errors.New("bot token store unavailable"))
		return
	}
	token := strings.TrimSpace(body.Token)
	switch {
	case body.Clear:
		token = ""
	case body.Regenerate:
		generated, err := generateBotToken()
		if err != nil {
			s.serverError(w, err)
			return
		}
		token = generated
	default:
		if !validBotToken(token) {
			writeError(w, http.StatusBadRequest, "invalid_bot_token")
			return
		}
	}
	enc, err := s.encryptAIStoredKey(botTokenSlot, token)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := s.putAkspenSetting(r.Context(), botTokenSettingKey,
		botTokenStored{Token: enc}); err != nil {
		s.serverError(w, err)
		return
	}
	s.invalidateBotTokenCache()
	w.Header().Set("Cache-Control", "private, no-store")
	writeJSON(w, http.StatusOK, botTokenAdminResponse(token, "panel"))
}
