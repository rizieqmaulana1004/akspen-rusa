package app

// Konfigurasi Google OAuth dinamis AKSPEN (panel Super User).
//
// Client ID + Client Secret diisi Super User di panel admin
// dan disimpan di akspen_settings key "google_oauth"; secret
// terenkripsi at-rest dengan encryptAIStoredKey slot
// "google-secret" (akspen_ai_security.go) dan write-only:
// GET panel menampilkan client_id apa adanya, secret hanya
// sebagai client_secret_configured bool, tidak pernah
// dikembalikan API atau ditulis ke log.
//
// Redirect URI dan authorized origin TETAP (tidak bisa diubah
// panel/env): keduanya ditampilkan di respons admin supaya
// Super User mendaftarkannya persis di Google Cloud Console.
//
// Urutan sumber konfigurasi efektif:
//  1. Baris akspen_settings "google_oauth" ada -> itu sumber
//     kebenaran (termasuk enabled=false / kredensial dikosongkan
//     = Google mati, env tidak menghidupkan lagi diam-diam).
//  2. Baris belum ada -> fallback env lama GOOGLE_CLIENT_ID /
//     GOOGLE_CLIENT_SECRET (GOOGLE_REDIRECT_URL lama tidak lagi
//     dipakai sebagai redirect; redirect selalu yang tetap).
//
// Route panel (Super User saja, PUT diaudit auditStaff):
//   GET /admin/akspen-google-config
//   PUT /admin/akspen-google-config

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
)

const (
	googleOAuthSettingKey = "google_oauth"
	googleSecretSlot      = "google-secret"

	// Tetap: didaftarkan persis seperti ini di Google Cloud
	// Console (Authorized redirect URI + Authorized JavaScript
	// origin). Panel hanya menampilkannya, tidak mengedit.
	googleRedirectURI      = "https://akspenrusa.my.id/api/v1/auth/google/callback"
	googleAuthorizedOrigin = "https://akspenrusa.my.id"
)

var errInvalidGoogleConfig = errors.New("invalid google config")

// googleOAuthStoredConfig: bentuk tersimpan di akspen_settings.
// ClientSecret berbentuk enc:v1:... (atau plaintext lama yang
// diteruskan baca dan ditulis ulang terenkripsi saat simpan
// berikutnya, pola yang sama dengan key AI/R2). Enabled nil =
// belum pernah diatur panel -> hidup bila kredensial lengkap.
type googleOAuthStoredConfig struct {
	Enabled      *bool  `json:"enabled,omitempty"`
	ClientID     string `json:"client_id"`
	ClientSecret string `json:"client_secret,omitempty"`
}

// googleOAuthConfigBody: body PUT panel. ClientID otoritatif
// seperti dikirim (kosong = dikosongkan, karena nilainya tampil
// di panel). ClientSecret kosong = pertahankan yang tersimpan;
// clear_secret true = hapus secret (field secret diabaikan).
// Enabled tidak dikirim = pertahankan pilihan sebelumnya
// (belum pernah diatur = hidup bila kredensial lengkap).
// redirect_uri/authorized_origin boleh ikut terkirim balik dari
// GET (readonly), tetapi nilai lain dari yang tetap ditolak.
type googleOAuthConfigBody struct {
	Enabled          *bool  `json:"enabled,omitempty"`
	ClientID         string `json:"client_id"`
	ClientSecret     string `json:"client_secret"`
	ClearSecret      bool   `json:"clear_secret,omitempty"`
	RedirectURI      string `json:"redirect_uri,omitempty"`
	AuthorizedOrigin string `json:"authorized_origin,omitempty"`
}

// googleEffectiveConfig: konfigurasi siap pakai, secret sudah
// terdekripsi. Hanya hidup di memori request.
type googleEffectiveConfig struct {
	ClientID     string
	ClientSecret string
	RedirectURL  string
	Enabled      bool
	// Source: "panel" (akspen_settings) atau "env" (fallback).
	Source string
}

func (c googleEffectiveConfig) configured() bool {
	return c.ClientID != "" && c.ClientSecret != ""
}

// enabled: saklar panel hidup DAN kredensial lengkap.
func (c googleEffectiveConfig) enabled() bool {
	return c.Enabled && c.configured()
}

var googleClientIDRe = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]*$`)

func validGoogleClientID(clientID string) bool {
	return clientID == "" ||
		(len(clientID) >= 10 && len(clientID) <= 255 &&
			googleClientIDRe.MatchString(clientID))
}

func validGoogleClientSecret(secret string) bool {
	if len(secret) > 512 ||
		strings.HasPrefix(secret, aiStoredKeyPrefix) {
		return false
	}
	// Secret hanya masuk form token + HMAC state; batasi ke
	// ASCII tercetak tanpa spasi supaya tidak ada karakter
	// kontrol yang ikut tersimpan.
	for _, r := range secret {
		if r < 0x21 || r > 0x7e {
			return false
		}
	}
	return true
}

// buildGoogleConfigForStorage memvalidasi body PUT,
// mempertahankan secret lama bila field kosong (atau
// menghapusnya bila clear_secret), lalu mengenkripsi secret.
// errInvalidGoogleConfig = 400; error lain (gagal enkripsi) =
// gagal simpan, tidak pernah jatuh ke plaintext.
func (s *server) buildGoogleConfigForStorage(
	body googleOAuthConfigBody, saved googleOAuthStoredConfig,
) (googleOAuthStoredConfig, error) {
	clientID := strings.TrimSpace(body.ClientID)
	secret := strings.TrimSpace(body.ClientSecret)
	if (body.RedirectURI != "" && body.RedirectURI != googleRedirectURI) ||
		(body.AuthorizedOrigin != "" &&
			body.AuthorizedOrigin != googleAuthorizedOrigin) ||
		!validGoogleClientID(clientID) ||
		!validGoogleClientSecret(secret) {
		return googleOAuthStoredConfig{}, errInvalidGoogleConfig
	}
	if body.ClearSecret {
		secret = ""
	} else if secret == "" {
		secret = saved.ClientSecret
	}
	// Secret lama yang dipertahankan bisa berbentuk enc:v1:
	// (diteruskan apa adanya oleh encryptAIStoredKey) atau
	// plaintext lama (dienkripsi sekarang).
	encSecret, err := s.encryptAIStoredKey(googleSecretSlot, secret)
	if err != nil {
		return googleOAuthStoredConfig{}, err
	}
	enabled := body.Enabled
	if enabled == nil {
		enabled = saved.Enabled
	}
	return googleOAuthStoredConfig{
		Enabled:      enabled,
		ClientID:     clientID,
		ClientSecret: encSecret,
	}, nil
}

// effectiveGoogleConfigFromSaved menurunkan konfigurasi siap
// pakai dari bentuk tersimpan panel (secret terdekripsi per
// slot; ciphertext tak terbaca = kosong = belum
// terkonfigurasi, bukan ciphertext dipakai sebagai secret).
func (s *server) effectiveGoogleConfigFromSaved(
	saved googleOAuthStoredConfig) googleEffectiveConfig {
	cfg := googleEffectiveConfig{
		ClientID:     strings.TrimSpace(saved.ClientID),
		ClientSecret: s.decryptAIStoredKey(googleSecretSlot, saved.ClientSecret),
		RedirectURL:  googleRedirectURI,
		Enabled:      true,
		Source:       "panel",
	}
	if saved.Enabled != nil {
		cfg.Enabled = *saved.Enabled
	}
	return cfg
}

// envGoogleConfig: fallback env lama. Redirect tetap yang
// AKSPEN; GOOGLE_REDIRECT_URL lama tidak dipakai lagi.
func (s *server) envGoogleConfig() googleEffectiveConfig {
	return googleEffectiveConfig{
		ClientID:     strings.TrimSpace(s.cfg.GoogleClientID),
		ClientSecret: strings.TrimSpace(s.cfg.GoogleClientSecret),
		RedirectURL:  googleRedirectURI,
		Enabled:      true,
		Source:       "env",
	}
}

// loadGoogleStoredConfig membaca baris panel; found=false bila
// baris belum ada (baru saat itu env jadi fallback).
func (s *server) loadGoogleStoredConfig(
	ctx context.Context) (googleOAuthStoredConfig, bool, error) {
	var saved googleOAuthStoredConfig
	if s.pool == nil {
		return saved, false, nil
	}
	var raw []byte
	err := s.pool.QueryRow(ctx,
		`SELECT value FROM akspen_settings WHERE key = $1`,
		googleOAuthSettingKey).Scan(&raw)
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

// effectiveGoogleConfig: panel menang bila barisnya ada, env
// lama jadi fallback. DB gagal dibaca = anggap belum
// terkonfigurasi (fail closed), jangan menebak kredensial.
func (s *server) effectiveGoogleConfig(
	ctx context.Context) googleEffectiveConfig {
	saved, found, err := s.loadGoogleStoredConfig(ctx)
	if err != nil {
		return googleEffectiveConfig{RedirectURL: googleRedirectURI}
	}
	if !found {
		return s.envGoogleConfig()
	}
	return s.effectiveGoogleConfigFromSaved(saved)
}

// googleConfigAdminResponse: bentuk GET panel. Client ID
// tampil, secret tidak pernah ikut (hanya *_configured),
// redirect/origin tetap ikut supaya bisa disalin ke Google
// Cloud Console.
func googleConfigAdminResponse(cfg googleEffectiveConfig) map[string]any {
	return map[string]any{
		"enabled":                  cfg.enabled(),
		"configured":               cfg.configured(),
		"client_id":                cfg.ClientID,
		"client_secret_configured": cfg.ClientSecret != "",
		"redirect_uri":             googleRedirectURI,
		"redirect_url":             googleRedirectURI,
		"authorized_origin":        googleAuthorizedOrigin,
		"origin":                   googleAuthorizedOrigin,
		"source":                   cfg.Source,
	}
}

// googleFirstPutSaved: basis simpan pertama panel (baris
// belum ada). Secret env lama hanya ikut terbawa (lalu
// terenkripsi) bila client_id yang disimpan persis client_id
// env dan field secret kosong: itu migrasi config yang sama,
// bukan memasangkan secret env ke client_id lain yang bisa
// tidak cocok. Client ID beda = panel wajib mengisi secret
// barunya sendiri.
func (s *server) googleFirstPutSaved(
	body googleOAuthConfigBody) googleOAuthStoredConfig {
	env := s.envGoogleConfig()
	if !body.ClearSecret &&
		strings.TrimSpace(body.ClientSecret) == "" &&
		strings.TrimSpace(body.ClientID) != "" &&
		strings.TrimSpace(body.ClientID) == env.ClientID {
		return googleOAuthStoredConfig{ClientSecret: env.ClientSecret}
	}
	return googleOAuthStoredConfig{}
}

// GET /admin/akspen-google-config — Super User saja; secret
// tidak tampil.
func (s *server) adminGetAkspenGoogleConfig(
	w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if u.Classification != "super_admin" {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	saved, found, err := s.loadGoogleStoredConfig(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	cfg := s.envGoogleConfig()
	if found {
		cfg = s.effectiveGoogleConfigFromSaved(saved)
	}
	writeJSON(w, http.StatusOK, googleConfigAdminResponse(cfg))
}

// PUT /admin/akspen-google-config — Super User saja, diaudit
// auditStaff di route (method/path/status, tanpa body/secret).
func (s *server) adminPutAkspenGoogleConfig(
	w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if u.Classification != "super_admin" {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	var body googleOAuthConfigBody
	if !decodeStrict(w, r, &body, 16384, false) {
		return
	}
	if s.pool == nil {
		s.serverError(w, errors.New("google config store unavailable"))
		return
	}
	saved, found, err := s.loadGoogleStoredConfig(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	if !found {
		saved = s.googleFirstPutSaved(body)
	}
	stored, err := s.buildGoogleConfigForStorage(body, saved)
	if errors.Is(err, errInvalidGoogleConfig) {
		writeError(w, http.StatusBadRequest, "invalid_google_config")
		return
	}
	if err != nil {
		// Gagal enkripsi = gagal simpan.
		s.serverError(w, err)
		return
	}
	if err := s.putAkspenSetting(
		r.Context(), googleOAuthSettingKey, stored); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, googleConfigAdminResponse(
		s.effectiveGoogleConfigFromSaved(stored)))
}

// --- Username otomatis akun Google baru -------------------------------

// googleUsernameBase menurunkan basis username dari email
// (bagian sebelum @), jatuh ke nama Google bila email tidak
// menghasilkan basis yang sah. Hasil selalu memenuhi pola
// usernameRe kecuali soal keunikan/reserved (diurus
// googleUsernameCandidate + cek DB di callback).
func googleUsernameBase(email, name string) string {
	for _, raw := range []string{
		strings.Split(email, "@")[0], name,
	} {
		if base := sanitizeGoogleUsername(raw); base != "" {
			return base
		}
	}
	return "member"
}

func sanitizeGoogleUsername(raw string) string {
	var b strings.Builder
	lastUnderscore := true // awal tidak boleh '_' / digit
	for _, r := range strings.ToLower(strings.TrimSpace(raw)) {
		switch {
		case r >= 'a' && r <= 'z':
			b.WriteRune(r)
			lastUnderscore = false
		case r >= '0' && r <= '9':
			if b.Len() == 0 {
				// Username wajib mulai huruf.
				b.WriteString("member_")
			}
			b.WriteRune(r)
			lastUnderscore = false
		default:
			// Titik/spasi/tanda lain -> satu '_' pemisah,
			// tidak di awal dan tidak dobel.
			if b.Len() > 0 && !lastUnderscore {
				b.WriteByte('_')
				lastUnderscore = true
			}
		}
		if b.Len() >= 30 {
			break
		}
	}
	base := strings.TrimRight(b.String(), "_")
	if len(base) > 30 {
		base = strings.TrimRight(base[:30], "_")
	}
	if len(base) < 3 {
		return ""
	}
	return base
}

// googleUsernameCandidate: attempt 0 = basis apa adanya,
// berikutnya basis + angka (2, 3, ...), basis dipangkas
// supaya total tetap <= 30. Basis reserved (admin, studio,
// dst.) tidak pernah dipakai apa adanya.
func googleUsernameCandidate(base string, attempt int) string {
	if attempt <= 0 && validUsername(base) {
		return base
	}
	n := attempt + 1
	if n < 2 {
		n = 2
	}
	suffix := strconv.Itoa(n)
	trimmed := base
	if len(trimmed)+len(suffix) > 30 {
		trimmed = strings.TrimRight(
			trimmed[:30-len(suffix)], "_")
	}
	return trimmed + suffix
}
