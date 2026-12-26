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
	"encoding/json"
	"errors"
	"net/http"
	"strings"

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

type akspenAIConfig struct {
	Provider   string `json:"provider"` // gemini | openai
	Model      string `json:"model"`
	APIKey     string `json:"api_key,omitempty"` // write-only
	BaseURL    string `json:"base_url,omitempty"`
	DailyLimit int    `json:"daily_limit"` // 0 = tanpa batas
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
	cfg := akspenAIConfig{
		Provider: "gemini", Model: strings.TrimSpace(s.cfg.GeminiModel),
		APIKey:     strings.TrimSpace(s.cfg.GeminiAPIKey),
		DailyLimit: s.akspenAIDailyLimit(),
	}
	if cfg.Model == "" {
		cfg.Model = "gemini-2.0-flash"
	}
	var saved akspenAIConfig
	if s.pool != nil {
		_ = s.akspenSetting(ctx, "ai", &saved)
	}
	if saved.Provider != "" {
		cfg.Provider = saved.Provider
	}
	if saved.Model != "" {
		cfg.Model = saved.Model
	}
	if saved.APIKey != "" {
		// Terenkripsi (enc:v1:) didekripsi; plaintext lama
		// diteruskan; ciphertext tak terbaca = kosong (panel
		// menampilkan key_configured=false, bukan key rusak).
		cfg.APIKey = s.decryptAIStoredKey("primary", saved.APIKey)
	}
	if saved.BaseURL != "" {
		cfg.BaseURL = saved.BaseURL
	}
	if saved.DailyLimitSet {
		cfg.DailyLimit = saved.DailyLimit
	} else if saved.DailyLimit >= 1 {
		cfg.DailyLimit = saved.DailyLimit
	}
	cfg.FallbackProvider = saved.FallbackProvider
	cfg.FallbackModel = saved.FallbackModel
	cfg.FallbackAPIKey = s.decryptAIStoredKey("fallback", saved.FallbackAPIKey)
	cfg.FallbackBaseURL = saved.FallbackBaseURL
	cfg.Fallback2Provider = saved.Fallback2Provider
	cfg.Fallback2Model = saved.Fallback2Model
	cfg.Fallback2APIKey = s.decryptAIStoredKey("fallback2", saved.Fallback2APIKey)
	cfg.Fallback2BaseURL = saved.Fallback2BaseURL
	return cfg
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
	if !requireStaffAction(w, u, actionMaterialsWrite) {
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

// GET /admin/akspen-ai-config — Super User saja; key tidak tampil.
func (s *server) adminGetAkspenAIConfig(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if u.Classification != "super_admin" {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	cfg := s.effectiveAIConfig(r.Context())
	writeJSON(w, http.StatusOK, map[string]any{
		"provider": cfg.Provider, "model": cfg.Model,
		"base_url": cfg.BaseURL, "daily_limit": cfg.DailyLimit,
		"key_configured":           cfg.APIKey != "",
		"fallback_provider":        cfg.FallbackProvider,
		"fallback_model":           cfg.FallbackModel,
		"fallback_key_configured":  cfg.FallbackAPIKey != "",
		"fallback_base_url":        cfg.FallbackBaseURL,
		"fallback2_provider":       cfg.Fallback2Provider,
		"fallback2_model":          cfg.Fallback2Model,
		"fallback2_key_configured": cfg.Fallback2APIKey != "",
		"fallback2_base_url":       cfg.Fallback2BaseURL,
	})
}

// validAIBaseURL ada di akspen_ai_security.go (https + host
// publik saja, anti-SSRF).

func (s *server) adminPutAkspenAIConfig(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if u.Classification != "super_admin" {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	var body akspenAIConfig
	if !decodeStrict(w, r, &body, 16384, false) {
		return
	}
	body.Provider = strings.TrimSpace(strings.ToLower(body.Provider))
	body.Model = strings.TrimSpace(body.Model)
	body.APIKey = strings.TrimSpace(body.APIKey)
	body.BaseURL = strings.TrimSpace(body.BaseURL)
	if (body.Provider != "gemini" && body.Provider != "openai") ||
		body.Model == "" || len(body.Model) > 120 ||
		body.DailyLimit < 0 || body.DailyLimit > 1000 ||
		len(body.APIKey) > 512 || len(body.BaseURL) > 300 || !validAIBaseURL(body.BaseURL) ||
		strings.HasPrefix(body.APIKey, aiStoredKeyPrefix) {
		writeError(w, http.StatusBadRequest, "invalid_ai_config")
		return
	}
	body.FallbackProvider = strings.TrimSpace(strings.ToLower(body.FallbackProvider))
	body.FallbackModel = strings.TrimSpace(body.FallbackModel)
	body.FallbackAPIKey = strings.TrimSpace(body.FallbackAPIKey)
	body.FallbackBaseURL = strings.TrimSpace(body.FallbackBaseURL)
	if (body.FallbackProvider != "" && body.FallbackProvider != "gemini" &&
		body.FallbackProvider != "openai") ||
		len(body.FallbackModel) > 120 || len(body.FallbackAPIKey) > 512 ||
		len(body.FallbackBaseURL) > 300 || !validAIBaseURL(body.FallbackBaseURL) ||
		strings.HasPrefix(body.FallbackAPIKey, aiStoredKeyPrefix) ||
		(body.FallbackProvider != "" && body.FallbackModel == "") {
		writeError(w, http.StatusBadRequest, "invalid_ai_config")
		return
	}
	body.Fallback2Provider = strings.TrimSpace(strings.ToLower(body.Fallback2Provider))
	body.Fallback2Model = strings.TrimSpace(body.Fallback2Model)
	body.Fallback2APIKey = strings.TrimSpace(body.Fallback2APIKey)
	body.Fallback2BaseURL = strings.TrimSpace(body.Fallback2BaseURL)
	if (body.Fallback2Provider != "" && body.Fallback2Provider != "gemini" &&
		body.Fallback2Provider != "openai") ||
		len(body.Fallback2Model) > 120 || len(body.Fallback2APIKey) > 512 ||
		len(body.Fallback2BaseURL) > 300 || !validAIBaseURL(body.Fallback2BaseURL) ||
		strings.HasPrefix(body.Fallback2APIKey, aiStoredKeyPrefix) ||
		(body.Fallback2Provider != "" && body.Fallback2Model == "") {
		writeError(w, http.StatusBadRequest, "invalid_ai_config")
		return
	}
	// Hostname yang resolve ke alamat privat/metadata ditolak
	// saat simpan bila DNS menjawab (dialer request tetap
	// penjaga akhir anti-rebinding, akspen_ai_security.go).
	if aiBaseURLResolvesPrivate(r.Context(), body.BaseURL) ||
		aiBaseURLResolvesPrivate(r.Context(), body.FallbackBaseURL) ||
		aiBaseURLResolvesPrivate(r.Context(), body.Fallback2BaseURL) {
		writeError(w, http.StatusBadRequest, "invalid_ai_config")
		return
	}
	// Key kosong = pertahankan key tersimpan. Cadangan yang tidak
	// dikirim panel (field kosong semua) juga dipertahankan.
	// saved dibaca apa adanya (terenkripsi/plaintext lama);
	// encode di bawah mengenkripsi yang masih plaintext.
	var saved akspenAIConfig
	if err := s.akspenSetting(r.Context(), "ai", &saved); err != nil {
		s.serverError(w, err)
		return
	}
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
	// Key ditulis terenkripsi at-rest; gagal enkripsi = gagal
	// simpan (tidak pernah jatuh ke plaintext).
	if err := s.encodeAIConfigKeysForStorage(&body); err != nil {
		s.serverError(w, err)
		return
	}
	if err := s.putAkspenSetting(r.Context(), "ai", body); err != nil {
		s.serverError(w, err)
		return
	}
	s.adminGetAkspenAIConfig(w, r)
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
	if !requireStaffAction(w, u, actionMaterialsWrite) {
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
	if !requireStaffAction(w, u, actionMaterialsWrite) {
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
	if !requireStaffAction(w, u, actionMaterialsWrite) {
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
