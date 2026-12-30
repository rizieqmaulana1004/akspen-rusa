package app

// Panel admin rombak (000110): pengaturan Tools (tampil/urutan),
// konfigurasi AI (provider/model/key/batas harian; key write-only,
// tidak pernah dikembalikan API, tersimpan terenkripsi at-rest —
// akspen_ai_security.go), dan entri kamus kustom admin
// sebagai overlay dataset KBBI lokal (KBBI + tesaurus).
// Kamus bahasa dunia memakai API gratis dari browser; admin
// mengatur bahasa bawaan lewat settings kamus_bahasa.

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

type akspenToolSetting struct {
	Slug    string `json:"slug"`
	Visible bool   `json:"visible"`
	Sort    int    `json:"sort"`
}

var akspenToolSlugs = []string{
	"tanya-ai", "kbbi", "tesaurus", "kamus-bahasa", "translate",
	"kosakata-sastra", "kamus-istilah", "cek-ejaan",
	"hitung-kata", "analisis-bab", "analisis-dialog", "analisis-narasi",
	"riwayat-analisis", "nama-tokoh", "prompt-latihan",
	"cek-kemiripan", "konsistensi-tokoh", "plot-hole", "show-dont-tell",
	"cek-pov", "judul-blurb", "outline-beat",
	"tata-bahasa", "struktur-kalimat", "idiom-peribahasa-majas", "puisi",
	"fonetik-ipa", "konjugasi", "tes-cefr", "koreksi-kalimat", "flashcard-srs",
	"etimologi-keluarga-kata", "contoh-kalimat", "kolokasi-frekuensi", "konkordansi-klasik", "perpustakaan-klasik", "gaya-penulis-klasik", "bank-kutipan", "pacing-cliffhanger", "suara-tokoh-dialog", "sinopsis-pitch-query", "riset-sitasi-pustaka", "kosakata-bacaan-flashcard", "kuis-pemahaman-teks", "false-friends-phrasal-irregular", "alfabet-aksara-transliterasi", "linimasa-sastra", "close-reading-klasik",
}

func defaultAkspenTools() []akspenToolSetting {
	out := make([]akspenToolSetting, len(akspenToolSlugs))
	for i, slug := range akspenToolSlugs {
		out[i] = akspenToolSetting{Slug: slug, Visible: true, Sort: (i + 1) * 10}
	}
	return out
}

// akspenAIProvider satu entri daftar provider AI: urutan array
// = urutan coba (enabled pertama = utama). ID stabil per entri
// supaya key tersimpan bisa dipertahankan saat panel mengirim
// api_key kosong. Enabled *bool: field tidak dikirim = true,
// false eksplisit = dilewati rantai provider.
type akspenAIProvider struct {
	ID       string `json:"id"`
	Name     string `json:"name,omitempty"`
	Provider string `json:"provider"` // gemini | openai | adaption
	Model    string `json:"model"`
	BaseURL  string `json:"base_url,omitempty"`
	APIKey   string `json:"api_key,omitempty"` // write-only
	Enabled  *bool  `json:"enabled,omitempty"`
}

func aiProviderEnabled(p akspenAIProvider) bool {
	return p.Enabled == nil || *p.Enabled
}

func aiBoolPtr(v bool) *bool { return &v }

const akspenAIMaxProviders = 12

type akspenAIConfig struct {
	// Providers daftar provider bebas urutan (maks 12). Bila
	// ada, ini sumber kebenaran; field legacy di bawah adalah
	// cermin 3 provider enabled pertama untuk rollback/kompat.
	Providers  []akspenAIProvider `json:"providers,omitempty"`
	Provider   string             `json:"provider"` // gemini | openai | adaption
	Model      string             `json:"model"`
	APIKey     string             `json:"api_key,omitempty"` // write-only
	BaseURL    string             `json:"base_url,omitempty"`
	DailyLimit int                `json:"daily_limit"` // 0 = tanpa batas
	// DailyLimitSet membedakan daily_limit=0 (tanpa batas, diset admin)
	// dari field yang belum pernah diset (pakai default env).
	DailyLimitSet bool `json:"daily_limit_set,omitempty"`
	// Cadangan opsional: dipakai otomatis bila provider utama gagal
	// (mis. kuota habis). Key write-only, tidak pernah dikembalikan API.
	FallbackProvider string `json:"fallback_provider,omitempty"`
	FallbackModel    string `json:"fallback_model,omitempty"`
	FallbackAPIKey   string `json:"fallback_api_key,omitempty"`
	FallbackBaseURL  string `json:"fallback_base_url,omitempty"`
	ClearFallback    bool   `json:"clear_fallback,omitempty"`
	// Cadangan kedua: dicoba bila utama dan cadangan pertama gagal.
	Fallback2Provider string `json:"fallback2_provider,omitempty"`
	Fallback2Model    string `json:"fallback2_model,omitempty"`
	Fallback2APIKey   string `json:"fallback2_api_key,omitempty"`
	Fallback2BaseURL  string `json:"fallback2_base_url,omitempty"`
	ClearFallback2    bool   `json:"clear_fallback2,omitempty"`
}

func (s *server) akspenSetting(ctx context.Context, key string, dst any) error {
	var raw []byte
	err := s.pool.QueryRow(ctx,
		`SELECT value FROM akspen_settings WHERE key = $1`, key).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	return json.Unmarshal(raw, dst)
}

func (s *server) putAkspenSetting(ctx context.Context, key string, v any) error {
	raw, err := json.Marshal(v)
	if err != nil {
		return err
	}
	_, err = s.pool.Exec(ctx,
		`INSERT INTO akspen_settings (key, value, updated_at)
		 VALUES ($1, $2, now())
		 ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
		key, raw)
	return err
}

// Konfigurasi AI efektif: settings admin menimpa env.
func (s *server) effectiveAIConfig(ctx context.Context) akspenAIConfig {
	var saved akspenAIConfig
	if s.pool != nil {
		_ = s.akspenSetting(ctx, "ai", &saved)
	}
	return s.effectiveAIConfigFromSaved(saved)
}

// effectiveAIConfigFromSaved: saved.providers ada -> pakai itu
// (key didekripsi AAD per id provider), field legacy diturunkan
// dari 3 provider enabled pertama. Tanpa providers -> perilaku
// lama persis (legacy saved menimpa env, key env tetap dipakai
// bila key utama tersimpan kosong), lalu providers disintesis
// dari slot legacy/env supaya panel dan rantai provider selalu
// melihat daftar yang sama.
func (s *server) effectiveAIConfigFromSaved(saved akspenAIConfig) akspenAIConfig {
	cfg := akspenAIConfig{
		Provider: "gemini", Model: strings.TrimSpace(s.cfg.GeminiModel),
		APIKey:     strings.TrimSpace(s.cfg.GeminiAPIKey),
		DailyLimit: s.akspenAIDailyLimit(),
	}
	if cfg.Model == "" {
		cfg.Model = "gemini-2.0-flash"
	}
	if saved.DailyLimitSet {
		cfg.DailyLimit = saved.DailyLimit
	} else if saved.DailyLimit >= 1 {
		cfg.DailyLimit = saved.DailyLimit
	}
	if len(saved.Providers) > 0 {
		cfg.Providers = make([]akspenAIProvider, 0, len(saved.Providers))
		for _, p := range saved.Providers {
			p.Name = strings.TrimSpace(p.Name)
			p.Provider = strings.TrimSpace(strings.ToLower(p.Provider))
			p.Model = strings.TrimSpace(p.Model)
			p.BaseURL = strings.TrimSpace(p.BaseURL)
			// Terenkripsi (enc:v1:) didekripsi per id; plaintext
			// lama diteruskan; ciphertext tak terbaca = kosong.
			p.APIKey = s.decryptAIStoredKey("provider:"+p.ID, p.APIKey)
			p.Enabled = aiBoolPtr(aiProviderEnabled(p))
			cfg.Providers = append(cfg.Providers, p)
		}
		applyLegacyFromProviders(&cfg, cfg.Providers)
		return cfg
	}
	if saved.Provider != "" {
		cfg.Provider = saved.Provider
	}
	if saved.Model != "" {
		cfg.Model = saved.Model
	}
	if saved.APIKey != "" {
		cfg.APIKey = s.decryptAIStoredKey("primary", saved.APIKey)
	}
	if saved.BaseURL != "" {
		cfg.BaseURL = saved.BaseURL
	}
	cfg.FallbackProvider = saved.FallbackProvider
	cfg.FallbackModel = saved.FallbackModel
	cfg.FallbackAPIKey = s.decryptAIStoredKey("fallback", saved.FallbackAPIKey)
	cfg.FallbackBaseURL = saved.FallbackBaseURL
	cfg.Fallback2Provider = saved.Fallback2Provider
	cfg.Fallback2Model = saved.Fallback2Model
	cfg.Fallback2APIKey = s.decryptAIStoredKey("fallback2", saved.Fallback2APIKey)
	cfg.Fallback2BaseURL = saved.Fallback2BaseURL
	cfg.Providers = synthesizeAIProvidersFromLegacy(cfg)
	return cfg
}

// synthesizeAIProvidersFromLegacy mengubah slot legacy/env jadi
// daftar providers ber-id stabil primary/fallback/fallback2.
// Slot utama selalu ada (env Gemini bila belum ada simpanan);
// cadangan hanya bila slotnya memang terisi.
func synthesizeAIProvidersFromLegacy(cfg akspenAIConfig) []akspenAIProvider {
	out := []akspenAIProvider{{
		ID: "primary", Name: "Utama", Provider: cfg.Provider,
		Model: cfg.Model, BaseURL: cfg.BaseURL, APIKey: cfg.APIKey,
		Enabled: aiBoolPtr(true),
	}}
	if cfg.FallbackProvider != "" || cfg.FallbackModel != "" ||
		cfg.FallbackAPIKey != "" || cfg.FallbackBaseURL != "" {
		out = append(out, akspenAIProvider{
			ID: "fallback", Name: "Cadangan",
			Provider: cfg.FallbackProvider, Model: cfg.FallbackModel,
			BaseURL: cfg.FallbackBaseURL, APIKey: cfg.FallbackAPIKey,
			Enabled: aiBoolPtr(true),
		})
	}
	if cfg.Fallback2Provider != "" || cfg.Fallback2Model != "" ||
		cfg.Fallback2APIKey != "" || cfg.Fallback2BaseURL != "" {
		out = append(out, akspenAIProvider{
			ID: "fallback2", Name: "Cadangan 2",
			Provider: cfg.Fallback2Provider, Model: cfg.Fallback2Model,
			BaseURL: cfg.Fallback2BaseURL, APIKey: cfg.Fallback2APIKey,
			Enabled: aiBoolPtr(true),
		})
	}
	return out
}

// enabledAIProviders: provider enabled saja, urutan dipertahankan.
func enabledAIProviders(providers []akspenAIProvider) []akspenAIProvider {
	out := []akspenAIProvider{}
	for _, p := range providers {
		if aiProviderEnabled(p) {
			out = append(out, p)
		}
	}
	return out
}

// applyLegacyFromProviders menurunkan field legacy cfg dari 3
// provider enabled pertama (kosong bila tidak ada yang enabled).
// Key disalin apa adanya: pemanggil yang menyimpan wajib
// memastikan key cermin berbentuk plaintext sebelum enkripsi
// slot legacy (ciphertext AAD provider tidak terbaca slot lama).
func applyLegacyFromProviders(cfg *akspenAIConfig, providers []akspenAIProvider) {
	cfg.Provider, cfg.Model, cfg.APIKey, cfg.BaseURL = "", "", "", ""
	cfg.FallbackProvider, cfg.FallbackModel = "", ""
	cfg.FallbackAPIKey, cfg.FallbackBaseURL = "", ""
	cfg.Fallback2Provider, cfg.Fallback2Model = "", ""
	cfg.Fallback2APIKey, cfg.Fallback2BaseURL = "", ""
	enabled := enabledAIProviders(providers)
	if len(enabled) > 3 {
		enabled = enabled[:3]
	}
	for i, p := range enabled {
		switch i {
		case 0:
			cfg.Provider, cfg.Model = p.Provider, p.Model
			cfg.APIKey, cfg.BaseURL = p.APIKey, p.BaseURL
		case 1:
			cfg.FallbackProvider, cfg.FallbackModel = p.Provider, p.Model
			cfg.FallbackAPIKey, cfg.FallbackBaseURL = p.APIKey, p.BaseURL
		case 2:
			cfg.Fallback2Provider, cfg.Fallback2Model = p.Provider, p.Model
			cfg.Fallback2APIKey, cfg.Fallback2BaseURL = p.APIKey, p.BaseURL
		}
	}
}

// GET /akspen-tools-config — publik: urutan + tampil tools.
func (s *server) getAkspenToolsConfig(w http.ResponseWriter, r *http.Request) {
	tools := defaultAkspenTools()
	if s.pool != nil {
		var saved []akspenToolSetting
		if err := s.akspenSetting(r.Context(), "tools", &saved); err == nil && len(saved) > 0 {
			// Gabung config lama dengan slug baru: tool baru tampil
			// di urutan default, pilihan tampil/urutan lama utuh.
			bySlug := map[string]akspenToolSetting{}
			for _, t := range saved {
				bySlug[t.Slug] = t
			}
			for i, t := range tools {
				if old, ok := bySlug[t.Slug]; ok {
					tools[i] = old
				}
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"tools": tools})
}

func (s *server) adminPutAkspenToolsConfig(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionToolsManage) {
		return
	}
	var body struct {
		Tools []akspenToolSetting `json:"tools"`
	}
	if !decodeStrict(w, r, &body, 16384, false) {
		return
	}
	known := map[string]bool{}
	for _, slug := range akspenToolSlugs {
		known[slug] = true
	}
	seen := map[string]bool{}
	for _, t := range body.Tools {
		if !known[t.Slug] || seen[t.Slug] {
			writeError(w, http.StatusBadRequest, "invalid_tools")
			return
		}
		seen[t.Slug] = true
	}
	if len(body.Tools) != len(akspenToolSlugs) {
		writeError(w, http.StatusBadRequest, "invalid_tools")
		return
	}
	if err := s.putAkspenSetting(r.Context(), "tools", body.Tools); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"tools": body.Tools})
}

// aiConfigAdminResponse: bentuk GET /admin/akspen-ai-config.
// providers urut sesuai simpanan (termasuk disabled, supaya bisa
// diedit panel); field legacy diturunkan dari 3 provider enabled
// pertama. Key tidak pernah ikut, hanya key_configured.
func aiConfigAdminResponse(cfg akspenAIConfig) map[string]any {
	providers := cfg.Providers
	if len(providers) == 0 {
		providers = synthesizeAIProvidersFromLegacy(cfg)
	}
	list := make([]map[string]any, 0, len(providers))
	for _, p := range providers {
		list = append(list, map[string]any{
			"id": p.ID, "name": p.Name, "provider": p.Provider,
			"model": p.Model, "base_url": p.BaseURL,
			"key_configured": p.APIKey != "",
			"enabled":        aiProviderEnabled(p),
		})
	}
	var legacy akspenAIConfig
	applyLegacyFromProviders(&legacy, providers)
	return map[string]any{
		"daily_limit": cfg.DailyLimit,
		"providers":   list,
		"provider":    legacy.Provider, "model": legacy.Model,
		"base_url":                 legacy.BaseURL,
		"key_configured":           legacy.APIKey != "",
		"fallback_provider":        legacy.FallbackProvider,
		"fallback_model":           legacy.FallbackModel,
		"fallback_key_configured":  legacy.FallbackAPIKey != "",
		"fallback_base_url":        legacy.FallbackBaseURL,
		"fallback2_provider":       legacy.Fallback2Provider,
		"fallback2_model":          legacy.Fallback2Model,
		"fallback2_key_configured": legacy.Fallback2APIKey != "",
		"fallback2_base_url":       legacy.Fallback2BaseURL,
	}
}

// GET /admin/akspen-ai-config — Super User saja; key tidak tampil.
func (s *server) adminGetAkspenAIConfig(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if u.Classification != "super_admin" {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	writeJSON(w, http.StatusOK,
		aiConfigAdminResponse(s.effectiveAIConfig(r.Context())))
}

// validAIBaseURL ada di akspen_ai_security.go (https + host
// publik saja, anti-SSRF).

// PUT /admin/akspen-ai-config — Super User saja. Format baru
// {daily_limit, providers:[...]} (urutan array = urutan coba)
// dan format lama field legacy sama-sama diterima.
func (s *server) adminPutAkspenAIConfig(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if u.Classification != "super_admin" {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	var body akspenAIConfig
	if !decodeStrict(w, r, &body, 32768, false) {
		return
	}
	var saved akspenAIConfig
	if err := s.akspenSetting(r.Context(), "ai", &saved); err != nil {
		s.serverError(w, err)
		return
	}
	var cfg akspenAIConfig
	var ok bool
	if body.Providers != nil {
		cfg, ok = s.buildAIConfigFromProviders(r.Context(), body, saved)
	} else {
		cfg, ok = buildAIConfigFromLegacy(r.Context(), body, saved)
	}
	if !ok {
		writeError(w, http.StatusBadRequest, "invalid_ai_config")
		return
	}
	// Key ditulis terenkripsi at-rest; gagal enkripsi = gagal
	// simpan (tidak pernah jatuh ke plaintext).
	if err := s.encodeAIConfigKeysForStorage(&cfg); err != nil {
		s.serverError(w, err)
		return
	}
	if err := s.putAkspenSetting(r.Context(), "ai", cfg); err != nil {
		s.serverError(w, err)
		return
	}
	s.adminGetAkspenAIConfig(w, r)
}

// validAIProviderType: tipe provider yang dikenal rantai AI
// (aiGenerateOne). "adaption" = Adaption Labs /responses,
// "openai" = OpenAI-compatible /chat/completions, "gemini" =
// Gemini generateContent.
func validAIProviderType(provider string) bool {
	switch provider {
	case "gemini", "openai", "adaption":
		return true
	}
	return false
}

func validAIProviderID(id string) bool {
	if id == "" || len(id) > 64 {
		return false
	}
	for _, r := range id {
		if (r < 'a' || r > 'z') && (r < 'A' || r > 'Z') &&
			(r < '0' || r > '9') && r != '-' && r != '_' {
			return false
		}
	}
	return true
}

func newAIProviderID(used map[string]bool) (string, error) {
	for {
		var raw [8]byte
		if _, err := rand.Read(raw[:]); err != nil {
			return "", err
		}
		id := hex.EncodeToString(raw[:])
		if !used[id] {
			return id, nil
		}
	}
}

// aiKeyPreserveSource: key tersimpan yang bisa dipertahankan
// panel dengan api_key kosong. aad adalah slot AAD ciphertext
// tersimpan; aad kosong berarti stored masih plaintext (key env
// atau plaintext lama).
type aiKeyPreserveSource struct {
	stored string
	aad    string
}

// buildAIConfigFromProviders memvalidasi format providers,
// mempertahankan key lama per id, memberi id stabil untuk
// entri baru, dan mencerminkan 3 provider enabled pertama ke
// field legacy (key cermin plaintext, dienkripsi slot legacy
// saat encode). Hasil belum terenkripsi kecuali key yang
// dipertahankan dari providers tersimpan (ciphertext AAD
// provider:id diteruskan apa adanya).
func (s *server) buildAIConfigFromProviders(ctx context.Context,
	body, saved akspenAIConfig) (akspenAIConfig, bool) {
	if body.DailyLimit < 0 || body.DailyLimit > 1000 ||
		len(body.Providers) < 1 || len(body.Providers) > akspenAIMaxProviders {
		return akspenAIConfig{}, false
	}
	// Sumber key lama per id. Providers tersimpan menang; tanpa
	// itu slot legacy/env ber-id primary/fallback/fallback2
	// (persis id sintesis GET) supaya migrasi format tidak
	// menghilangkan key, termasuk key env yang belum tersimpan.
	sources := map[string]aiKeyPreserveSource{}
	if len(saved.Providers) > 0 {
		for _, p := range saved.Providers {
			if p.ID != "" {
				sources[p.ID] = aiKeyPreserveSource{
					stored: p.APIKey, aad: "provider:" + p.ID}
			}
		}
	} else {
		primary := aiKeyPreserveSource{stored: saved.APIKey, aad: "primary"}
		if saved.APIKey == "" {
			if envKey := strings.TrimSpace(s.cfg.GeminiAPIKey); envKey != "" {
				primary = aiKeyPreserveSource{stored: envKey}
			}
		}
		sources["primary"] = primary
		if saved.FallbackProvider != "" || saved.FallbackModel != "" ||
			saved.FallbackAPIKey != "" || saved.FallbackBaseURL != "" {
			sources["fallback"] = aiKeyPreserveSource{
				stored: saved.FallbackAPIKey, aad: "fallback"}
		}
		if saved.Fallback2Provider != "" || saved.Fallback2Model != "" ||
			saved.Fallback2APIKey != "" || saved.Fallback2BaseURL != "" {
			sources["fallback2"] = aiKeyPreserveSource{
				stored: saved.Fallback2APIKey, aad: "fallback2"}
		}
	}

	seen := map[string]bool{}
	built := make([]akspenAIProvider, 0, len(body.Providers))
	for _, in := range body.Providers {
		p := akspenAIProvider{
			ID:       strings.TrimSpace(in.ID),
			Name:     strings.TrimSpace(in.Name),
			Provider: strings.TrimSpace(strings.ToLower(in.Provider)),
			Model:    strings.TrimSpace(in.Model),
			BaseURL:  strings.TrimSpace(in.BaseURL),
			APIKey:   strings.TrimSpace(in.APIKey),
			Enabled:  aiBoolPtr(aiProviderEnabled(in)),
		}
		if !validAIProviderType(p.Provider) ||
			p.Model == "" || len(p.Model) > 120 ||
			utf8.RuneCountInString(p.Name) > 60 ||
			len(p.APIKey) > 512 || len(p.BaseURL) > 300 ||
			!validAIBaseURL(p.BaseURL) ||
			strings.HasPrefix(p.APIKey, aiStoredKeyPrefix) ||
			(p.ID != "" && !validAIProviderID(p.ID)) ||
			(p.ID != "" && seen[p.ID]) {
			return akspenAIConfig{}, false
		}
		// Hostname yang resolve ke alamat privat/metadata
		// ditolak saat simpan bila DNS menjawab (dialer
		// request tetap penjaga akhir anti-rebinding).
		if aiBaseURLResolvesPrivate(ctx, p.BaseURL) {
			return akspenAIConfig{}, false
		}
		if p.ID != "" {
			seen[p.ID] = true
		}
		if p.APIKey == "" && p.ID != "" {
			if src, ok := sources[p.ID]; ok {
				switch {
				case src.aad == "provider:"+p.ID:
					// Ciphertext AAD sama: teruskan apa adanya,
					// tetap terbaca walau kunci enkripsi sedang
					// tidak tersedia saat simpan ini.
					p.APIKey = src.stored
				case strings.HasPrefix(src.stored, aiStoredKeyPrefix):
					// Pindah AAD (legacy -> provider): dekripsi
					// dulu, encode mengenkripsi ulang per id.
					p.APIKey = s.decryptAIStoredKey(src.aad, src.stored)
				default:
					p.APIKey = src.stored
				}
			}
		}
		built = append(built, p)
	}
	// Id kosong/baru (tidak dikenal simpanan) diganti id acak
	// stabil; id yang dikenal dipertahankan supaya key dan
	// identitas entri tidak berubah antar-simpan.
	used := map[string]bool{}
	for _, p := range built {
		if p.ID != "" {
			if _, known := sources[p.ID]; known {
				used[p.ID] = true
			}
		}
	}
	for i := range built {
		if _, known := sources[built[i].ID]; built[i].ID == "" || !known {
			id, err := newAIProviderID(used)
			if err != nil {
				return akspenAIConfig{}, false
			}
			built[i].ID = id
			used[id] = true
		}
	}

	cfg := akspenAIConfig{
		Providers: built, DailyLimit: body.DailyLimit,
		DailyLimitSet: true,
	}
	// Cermin legacy untuk rollback: key ciphertext AAD provider
	// didekripsi jadi plaintext di cermin, lalu encode
	// mengenkripsinya dengan AAD slot primary/fallback/fallback2.
	mirror := make([]akspenAIProvider, len(built))
	copy(mirror, built)
	for i := range mirror {
		if strings.HasPrefix(mirror[i].APIKey, aiStoredKeyPrefix) {
			mirror[i].APIKey = s.decryptAIStoredKey(
				"provider:"+mirror[i].ID, mirror[i].APIKey)
		}
	}
	applyLegacyFromProviders(&cfg, mirror)
	return cfg, true
}

// buildAIConfigFromLegacy: PUT format lama persis perilaku
// sebelumnya (key kosong = pertahankan, cadangan kosong semua =
// pertahankan, clear_* menghapus). Providers dikosongkan supaya
// daftar tersimpan lama tidak menimpa simpanan legacy ini;
// GET/rantai mensintesis providers dari slot legacy.
func buildAIConfigFromLegacy(ctx context.Context,
	body, saved akspenAIConfig) (akspenAIConfig, bool) {
	body.Providers = nil
	body.Provider = strings.TrimSpace(strings.ToLower(body.Provider))
	body.Model = strings.TrimSpace(body.Model)
	body.APIKey = strings.TrimSpace(body.APIKey)
	body.BaseURL = strings.TrimSpace(body.BaseURL)
	if !validAIProviderType(body.Provider) ||
		body.Model == "" || len(body.Model) > 120 ||
		body.DailyLimit < 0 || body.DailyLimit > 1000 ||
		len(body.APIKey) > 512 || len(body.BaseURL) > 300 || !validAIBaseURL(body.BaseURL) ||
		strings.HasPrefix(body.APIKey, aiStoredKeyPrefix) {
		return akspenAIConfig{}, false
	}
	body.FallbackProvider = strings.TrimSpace(strings.ToLower(body.FallbackProvider))
	body.FallbackModel = strings.TrimSpace(body.FallbackModel)
	body.FallbackAPIKey = strings.TrimSpace(body.FallbackAPIKey)
	body.FallbackBaseURL = strings.TrimSpace(body.FallbackBaseURL)
	if (body.FallbackProvider != "" &&
		!validAIProviderType(body.FallbackProvider)) ||
		len(body.FallbackModel) > 120 || len(body.FallbackAPIKey) > 512 ||
		len(body.FallbackBaseURL) > 300 || !validAIBaseURL(body.FallbackBaseURL) ||
		strings.HasPrefix(body.FallbackAPIKey, aiStoredKeyPrefix) ||
		(body.FallbackProvider != "" && body.FallbackModel == "") {
		return akspenAIConfig{}, false
	}
	body.Fallback2Provider = strings.TrimSpace(strings.ToLower(body.Fallback2Provider))
	body.Fallback2Model = strings.TrimSpace(body.Fallback2Model)
	body.Fallback2APIKey = strings.TrimSpace(body.Fallback2APIKey)
	body.Fallback2BaseURL = strings.TrimSpace(body.Fallback2BaseURL)
	if (body.Fallback2Provider != "" &&
		!validAIProviderType(body.Fallback2Provider)) ||
		len(body.Fallback2Model) > 120 || len(body.Fallback2APIKey) > 512 ||
		len(body.Fallback2BaseURL) > 300 || !validAIBaseURL(body.Fallback2BaseURL) ||
		strings.HasPrefix(body.Fallback2APIKey, aiStoredKeyPrefix) ||
		(body.Fallback2Provider != "" && body.Fallback2Model == "") {
		return akspenAIConfig{}, false
	}
	if aiBaseURLResolvesPrivate(ctx, body.BaseURL) ||
		aiBaseURLResolvesPrivate(ctx, body.FallbackBaseURL) ||
		aiBaseURLResolvesPrivate(ctx, body.Fallback2BaseURL) {
		return akspenAIConfig{}, false
	}
	// Key kosong = pertahankan key tersimpan. Cadangan yang tidak
	// dikirim panel (field kosong semua) juga dipertahankan.
	// saved dibaca apa adanya (terenkripsi/plaintext lama);
	// encode di handler mengenkripsi yang masih plaintext.
	// Bila simpanan sebelumnya format providers, key lama
	// diambil dari cermin legacy-nya (slot yang sama).
	if body.APIKey == "" {
		body.APIKey = saved.APIKey
	}
	if body.ClearFallback {
		body.FallbackProvider, body.FallbackModel = "", ""
		body.FallbackAPIKey, body.FallbackBaseURL = "", ""
	} else if body.FallbackProvider == "" && body.FallbackModel == "" &&
		body.FallbackAPIKey == "" && body.FallbackBaseURL == "" {
		body.FallbackProvider = saved.FallbackProvider
		body.FallbackModel = saved.FallbackModel
		body.FallbackAPIKey = saved.FallbackAPIKey
		body.FallbackBaseURL = saved.FallbackBaseURL
	} else if body.FallbackAPIKey == "" {
		body.FallbackAPIKey = saved.FallbackAPIKey
	}
	body.ClearFallback = false
	if body.ClearFallback2 {
		body.Fallback2Provider, body.Fallback2Model = "", ""
		body.Fallback2APIKey, body.Fallback2BaseURL = "", ""
	} else if body.Fallback2Provider == "" && body.Fallback2Model == "" &&
		body.Fallback2APIKey == "" && body.Fallback2BaseURL == "" {
		body.Fallback2Provider = saved.Fallback2Provider
		body.Fallback2Model = saved.Fallback2Model
		body.Fallback2APIKey = saved.Fallback2APIKey
		body.Fallback2BaseURL = saved.Fallback2BaseURL
	} else if body.Fallback2APIKey == "" {
		body.Fallback2APIKey = saved.Fallback2APIKey
	}
	body.ClearFallback2 = false
	body.DailyLimitSet = true
	return body, true
}

// ---- Kamus kustom (KBBI + tesaurus overlay) ----

type akspenKamusCustom struct {
	ID           string   `json:"id"`
	Word         string   `json:"word"`
	WordClass    string   `json:"word_class"`
	Meaning      string   `json:"meaning"`
	StandardForm string   `json:"standard_form"`
	Synonyms     []string `json:"synonyms"`
	Antonyms     []string `json:"antonyms"`
}

func (s *server) adminListKamusCustom(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionKamusManage) {
		return
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT id::text, word, word_class, meaning, standard_form,
		        synonyms, antonyms
		   FROM akspen_kamus_custom ORDER BY word`)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	out := []akspenKamusCustom{}
	for rows.Next() {
		var e akspenKamusCustom
		var syn, ant []byte
		if err := rows.Scan(&e.ID, &e.Word, &e.WordClass, &e.Meaning,
			&e.StandardForm, &syn, &ant); err != nil {
			s.serverError(w, err)
			return
		}
		_ = json.Unmarshal(syn, &e.Synonyms)
		_ = json.Unmarshal(ant, &e.Antonyms)
		if e.Synonyms == nil {
			e.Synonyms = []string{}
		}
		if e.Antonyms == nil {
			e.Antonyms = []string{}
		}
		out = append(out, e)
	}
	ds, _ := loadKbbi()
	dataset := 0
	if ds != nil {
		dataset = len(ds.Entries)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"entries": out, "dataset_entries": dataset,
	})
}

func (s *server) adminUpsertKamusCustom(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionKamusManage) {
		return
	}
	var body akspenKamusCustom
	if !decodeStrict(w, r, &body, 16384, false) {
		return
	}
	body.Word = normalizeKbbiQuery(body.Word)
	if body.Word == "" || len(body.Word) > 80 ||
		len(body.Meaning) > 2000 || len(body.Synonyms) > 30 ||
		len(body.Antonyms) > 30 {
		writeError(w, http.StatusBadRequest, "invalid_entry")
		return
	}
	if body.Synonyms == nil {
		body.Synonyms = []string{}
	}
	if body.Antonyms == nil {
		body.Antonyms = []string{}
	}
	syn, _ := json.Marshal(body.Synonyms)
	ant, _ := json.Marshal(body.Antonyms)
	_, err := s.pool.Exec(r.Context(),
		`INSERT INTO akspen_kamus_custom
		   (word, word_class, meaning, standard_form, synonyms, antonyms)
		 VALUES ($1,$2,$3,$4,$5,$6)
		 ON CONFLICT (word) DO UPDATE SET
		   word_class = EXCLUDED.word_class, meaning = EXCLUDED.meaning,
		   standard_form = EXCLUDED.standard_form,
		   synonyms = EXCLUDED.synonyms, antonyms = EXCLUDED.antonyms,
		   updated_at = now()`,
		body.Word, strings.TrimSpace(body.WordClass),
		strings.TrimSpace(body.Meaning),
		normalizeKbbiQuery(body.StandardForm), syn, ant)
	if err != nil {
		s.serverError(w, err)
		return
	}
	s.adminListKamusCustom(w, r)
}

func (s *server) adminDeleteKamusCustom(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionKamusManage) {
		return
	}
	if _, err := s.pool.Exec(r.Context(),
		`DELETE FROM akspen_kamus_custom WHERE id = $1`,
		chi.URLParam(r, "id")); err != nil {
		s.serverError(w, err)
		return
	}
	s.adminListKamusCustom(w, r)
}

// Entri kustom untuk lookup KBBI/tesaurus publik.
func (s *server) kamusCustomEntry(ctx context.Context, q string) *akspenKamusCustom {
	if s.pool == nil {
		return nil
	}
	var e akspenKamusCustom
	var syn, ant []byte
	err := s.pool.QueryRow(ctx,
		`SELECT id::text, word, word_class, meaning, standard_form,
		        synonyms, antonyms
		   FROM akspen_kamus_custom WHERE word = $1`, q).
		Scan(&e.ID, &e.Word, &e.WordClass, &e.Meaning,
			&e.StandardForm, &syn, &ant)
	if err != nil {
		return nil
	}
	_ = json.Unmarshal(syn, &e.Synonyms)
	_ = json.Unmarshal(ant, &e.Antonyms)
	return &e
}
