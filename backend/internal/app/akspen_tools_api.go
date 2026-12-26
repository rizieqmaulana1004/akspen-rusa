package app

// API Tools eksternal AKSPEN (panel Node ringan di server
// terpisah, mis. Pterodactyl): dataset idiom/kosakata/istilah/
// kolokasi/aksara/bahasa-daerah/IPA/konjugasi + cache. Web
// utama TIDAK bergantung padanya.
//
// ARSITEKTUR (wajib, keputusan Rizieq): API penting — AI, auth,
// analisis admin, data member — tetap di VPS utama lokal.
// Panel hanya kamus, dataset bahasa, indeks pencarian, cache
// data publik/dataset, worker berat non-sensitif. Backend
// hanya mengirim q/type/limit/offset ke panel: tidak ada API
// key AI, data member, atau naskah pribadi yang menyeberang.
// Token panel hanya kredensial backend utama -> panel.
//
//   - Config dinamis di akspen_settings key "tools_api"
//     (enabled + base_url + token). Token write-only dan
//     tersimpan terenkripsi at-rest pola konfigurasi AI
//     (akspen_ai_security.go); GET hanya token_configured.
//     Tidak ada URL/token yang di-hardcode di kode.
//   - Client timeout pendek (2,5 detik). Panel mati/lambat/
//     error = jatuh ke subset lokal di file ini, dan endpoint
//     lama (/kbbi, /akspen-glossary, /english-dict, /translate)
//     tidak disentuh sama sekali.
//   - Guard config/status: Super User + Admin Utama saja
//     (admin tanpa custom permission set). Admin biasa tidak
//     bisa mengubah tujuan request server (anti-SSRF juga:
//     host publik saja, dialer mem-pin IP seperti client AI).
//
// Route (di bawah prefix existing /api/v1; panel di /v1):
//   GET /api/v1/tools/entries?q=&type=&limit=&offset=  publik
//   GET /api/v1/tools/entries/{type}/{term}            publik
//   GET /api/v1/admin/tools-api/config    Super/Admin Utama
//   PUT /api/v1/admin/tools-api/config    Super/Admin Utama
//   GET /api/v1/admin/tools-api/status    Super/Admin Utama
// Error backend memakai pola existing {error:"<code>",
// message:"<Indonesia>"} (writeError); panel memakai
// {ok:false, error:{code,message}}. Daftar lengkap route:
// docs/api-tools-panel.md.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
)

const akspenToolsAPISettingKey = "tools_api"

// toolsAPITimeout: panel lambat tidak boleh menahan halaman
// tools; lewat batas ini langsung fallback lokal.
var toolsAPITimeout = 2500 * time.Millisecond

type akspenToolsAPIConfig struct {
	Enabled bool   `json:"enabled"`
	BaseURL string `json:"base_url"`
	// Token write-only: diterima PUT, tidak pernah dikembalikan
	// GET. Di akspen_settings tersimpan terenkripsi (enc:v1:).
	Token      string `json:"token,omitempty"`
	ClearToken bool   `json:"clear_token,omitempty"`
}

// canManageToolsAPI: bidang dataset (2026-12-27) — Super User
// + Admin Utama (set default) selalu, Admin biasa hanya dengan
// izin dataset_manage eksplisit.
func canManageToolsAPI(u user) bool {
	return userCan(u, actionDatasetManage)
}

func requireToolsAPIManager(w http.ResponseWriter, r *http.Request) bool {
	u, _ := userFromContext(r.Context())
	if !canManageToolsAPI(u) {
		writeError(w, http.StatusForbidden, "forbidden")
		return false
	}
	return true
}

// --- Token terenkripsi at-rest (pola AI, AAD sendiri) ---------

func (s *server) encryptToolsAPIToken(plain string) (string, error) {
	if plain == "" || strings.HasPrefix(plain, aiStoredKeyPrefix) {
		return plain, nil
	}
	keys := s.aiSecretEncryptionKeys()
	if len(keys) == 0 {
		return "", errors.New("tools api token encryption key unavailable")
	}
	ct, err := encryptPaymentSecret(keys[0], "akspen-tools-api:token", plain)
	if err != nil {
		return "", err
	}
	return aiStoredKeyPrefix + ct, nil
}

func (s *server) decryptToolsAPIToken(stored string) string {
	if !strings.HasPrefix(stored, aiStoredKeyPrefix) {
		return stored // plaintext lama, sama seperti pola AI
	}
	ct := strings.TrimPrefix(stored, aiStoredKeyPrefix)
	for _, key := range s.aiSecretEncryptionKeys() {
		if plain, err := decryptPaymentSecret(
			key, "akspen-tools-api:token", ct); err == nil {
			return plain
		}
	}
	return ""
}

// --- Validasi base URL -----------------------------------------

// normalizeToolsAPIBaseURL memangkas spasi + garis miring akhir.
func normalizeToolsAPIBaseURL(raw string) string {
	return strings.TrimSuffix(strings.TrimSpace(raw), "/")
}

// validToolsAPIBaseURL: kosong sah (belum dikonfigurasi).
// Selain itu http/https ke host publik saja — panel Pterodactyl
// umumnya http di port khusus, jadi http diterima, tetapi
// localhost/IP privat/metadata/nama satu label ditolak persis
// seperti base URL AI. Pemeriksaan host memakai validator AI
// dengan skema diganti https supaya aturannya tidak dobel.
func validToolsAPIBaseURL(raw string) bool {
	raw = normalizeToolsAPIBaseURL(raw)
	if raw == "" {
		return true
	}
	if len(raw) > 300 || strings.Contains(raw, "..") {
		return false
	}
	u, err := url.Parse(raw)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") {
		return false
	}
	probe := *u
	probe.Scheme = "https"
	return validAIUpstreamURL(probe.String(), false)
}

// toolsAPIBaseURLResolvesPrivate: versi http-aware dari cek DNS
// konfigurasi AI (hostname resolve ke alamat non-publik ditolak
// saat simpan bila DNS menjawab; dialer tetap penjaga akhir).
func toolsAPIBaseURLResolvesPrivate(ctx context.Context, raw string) bool {
	raw = normalizeToolsAPIBaseURL(raw)
	if raw == "" {
		return false
	}
	u, err := url.Parse(raw)
	if err != nil {
		return false
	}
	u.Scheme = "https"
	return aiBaseURLResolvesPrivate(ctx, u.String())
}

// --- Config efektif ---------------------------------------------

func (s *server) effectiveToolsAPIConfig(ctx context.Context) akspenToolsAPIConfig {
	if s.toolsAPIConfigOverride != nil {
		return *s.toolsAPIConfigOverride
	}
	var saved akspenToolsAPIConfig
	if s.pool != nil {
		_ = s.akspenSetting(ctx, akspenToolsAPISettingKey, &saved)
	}
	saved.BaseURL = normalizeToolsAPIBaseURL(saved.BaseURL)
	saved.Token = s.decryptToolsAPIToken(saved.Token)
	saved.ClearToken = false
	if saved.BaseURL == "" || !validToolsAPIBaseURL(saved.BaseURL) {
		// Belum dikonfigurasi / URL tersimpan tidak sah:
		// panel dianggap mati, fallback lokal yang jalan.
		saved.Enabled = false
	}
	return saved
}

// prepareToolsAPIConfigForStorage memvalidasi body PUT terhadap
// config tersimpan (token kosong = pertahankan, clear_token =
// hapus) lalu mengenkripsi token. Murni selain enkripsi, supaya
// bisa diuji tanpa DB. ok=false = input tidak sah.
func (s *server) prepareToolsAPIConfigForStorage(
	body, saved akspenToolsAPIConfig) (akspenToolsAPIConfig, bool, error) {
	body.BaseURL = normalizeToolsAPIBaseURL(body.BaseURL)
	body.Token = strings.TrimSpace(body.Token)
	if len(body.Token) > 512 ||
		strings.HasPrefix(body.Token, aiStoredKeyPrefix) ||
		!validToolsAPIBaseURL(body.BaseURL) ||
		(body.Enabled && body.BaseURL == "") {
		return akspenToolsAPIConfig{}, false, nil
	}
	switch {
	case body.ClearToken:
		body.Token = ""
	case body.Token == "":
		body.Token = saved.Token // bentuk tersimpan apa adanya
	}
	body.ClearToken = false
	encrypted, err := s.encryptToolsAPIToken(body.Token)
	if err != nil {
		return akspenToolsAPIConfig{}, false, err
	}
	body.Token = encrypted
	return body, true, nil
}

// toolsAPITransportSecure: token panel hanya aman di jalan
// bila base URL https. Panel Pterodactyl polos umumnya http
// di port khusus (token melintas teks terang — siapa pun di
// jalur jaringan bisa membacanya), jadi http tetap diterima
// supaya panel live tidak putus, tapi status/config admin
// menandainya terang-terangan + docs/api-tools-panel.md
// mewajibkan https (reverse proxy/tunnel) sebagai target dan
// rotasi token setelah pindah. Jangan pernah kirim token ke
// base URL http yang tidak dikenal.
func toolsAPITransportSecure(baseURL string) bool {
	u, err := url.Parse(normalizeToolsAPIBaseURL(baseURL))
	return err == nil && strings.EqualFold(u.Scheme, "https")
}

func toolsAPIConfigPayload(cfg akspenToolsAPIConfig) map[string]any {
	secure := toolsAPITransportSecure(cfg.BaseURL)
	out := map[string]any{
		"enabled":          cfg.Enabled,
		"base_url":         cfg.BaseURL,
		"token_configured": cfg.Token != "",
		"transport_secure": secure,
		"timeout_ms":       int(toolsAPITimeout / time.Millisecond),
	}
	if cfg.BaseURL != "" && !secure {
		out["transport_warning"] = "Base URL panel masih http: token panel melintas tanpa enkripsi. Pindahkan panel ke https (reverse proxy/tunnel), lalu ganti token."
	}
	return out
}

// GET /api/v1/admin/tools-api/config — token tidak tampil.
func (s *server) adminGetToolsAPIConfig(w http.ResponseWriter, r *http.Request) {
	if !requireToolsAPIManager(w, r) {
		return
	}
	writeJSON(w, http.StatusOK,
		toolsAPIConfigPayload(s.effectiveToolsAPIConfig(r.Context())))
}

// PUT /api/v1/admin/tools-api/config — {enabled, base_url,
// token?, clear_token?}. Token kosong mempertahankan yang lama.
func (s *server) adminPutToolsAPIConfig(w http.ResponseWriter, r *http.Request) {
	if !requireToolsAPIManager(w, r) {
		return
	}
	var body akspenToolsAPIConfig
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	if toolsAPIBaseURLResolvesPrivate(r.Context(), body.BaseURL) {
		writeError(w, http.StatusBadRequest, "invalid_tools_api_config")
		return
	}
	var saved akspenToolsAPIConfig
	if err := s.akspenSetting(
		r.Context(), akspenToolsAPISettingKey, &saved); err != nil {
		s.serverError(w, err)
		return
	}
	prepared, ok, err := s.prepareToolsAPIConfigForStorage(body, saved)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if !ok {
		writeError(w, http.StatusBadRequest, "invalid_tools_api_config")
		return
	}
	if err := s.putAkspenSetting(
		r.Context(), akspenToolsAPISettingKey, prepared); err != nil {
		s.serverError(w, err)
		return
	}
	s.adminGetToolsAPIConfig(w, r)
}

// --- Client panel ------------------------------------------------

// toolsAPIClient bersama: dialer yang sama dengan client AI
// (resolve + tolak alamat non-publik + pin IP), redirect tidak
// diikuti, timeout pendek. Override hanya untuk test.
var toolsAPISharedClient = &http.Client{
	Timeout: toolsAPITimeout,
	Transport: &http.Transport{
		DialContext:           aiDialContext,
		TLSHandshakeTimeout:   3 * time.Second,
		ResponseHeaderTimeout: toolsAPITimeout,
		MaxIdleConns:          5,
		IdleConnTimeout:       60 * time.Second,
	},
	CheckRedirect: func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	},
}

func (s *server) toolsAPIHTTPClient() *http.Client {
	if s.toolsAPIClientOverride != nil {
		return s.toolsAPIClientOverride
	}
	return toolsAPISharedClient
}

var errToolsAPIDisabled = errors.New("tools api disabled")

// fetchToolsAPI GET JSON dari panel. Error tidak pernah memuat
// token/body respons — hanya kelas kegagalan, supaya aman
// dicatat/ditampilkan sebagai kode status admin.
func (s *server) fetchToolsAPI(ctx context.Context,
	cfg akspenToolsAPIConfig, path string,
	query url.Values) (map[string]any, error) {
	if !cfg.Enabled || cfg.BaseURL == "" {
		return nil, errToolsAPIDisabled
	}
	ctx, cancel := context.WithTimeout(ctx, toolsAPITimeout)
	defer cancel()
	target := cfg.BaseURL + path
	if len(query) > 0 {
		target += "?" + query.Encode()
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", "AKSPEN-RUSA/1.0")
	if cfg.Token != "" {
		req.Header.Set("Authorization", "Bearer "+cfg.Token)
	}
	resp, err := s.toolsAPIHTTPClient().Do(req)
	if err != nil {
		if errors.Is(err, context.DeadlineExceeded) ||
			errors.Is(ctx.Err(), context.DeadlineExceeded) {
			return nil, errors.New("timeout")
		}
		return nil, errors.New("unreachable")
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("http_%d", resp.StatusCode)
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 512<<10))
	if err != nil {
		return nil, errors.New("unreachable")
	}
	var body map[string]any
	if err := json.Unmarshal(raw, &body); err != nil || body["ok"] != true {
		return nil, errors.New("invalid_response")
	}
	return body, nil
}

// probeToolsAPI mengecek health publik lalu endpoint entries
// yang butuh token, supaya status membedakan panel mati vs
// token salah/kosong. Token tidak pernah ikut respons.
func (s *server) probeToolsAPI(r *http.Request, cfg akspenToolsAPIConfig) map[string]any {
	secure := toolsAPITransportSecure(cfg.BaseURL)
	out := map[string]any{
		"configured":       cfg.BaseURL != "",
		"enabled":          cfg.Enabled,
		"base_url":         cfg.BaseURL,
		"token_configured": cfg.Token != "",
		"transport_secure": secure,
		"reachable":        false,
		"auth_ok":          false,
		"timeout_ms":       int(toolsAPITimeout / time.Millisecond),
	}
	if cfg.BaseURL != "" && !secure {
		out["transport_warning"] = "Base URL panel masih http: token panel melintas tanpa enkripsi. Pindahkan panel ke https (reverse proxy/tunnel), lalu ganti token."
	}
	if cfg.BaseURL == "" {
		out["error"] = "not_configured"
		return out
	}
	probe := cfg
	probe.Enabled = true
	start := time.Now()
	health, err := s.fetchToolsAPI(r.Context(), probe, "/v1/health", nil)
	out["latency_ms"] = time.Since(start).Milliseconds()
	if err != nil {
		out["error"] = err.Error()
		return out
	}
	out["reachable"] = true
	out["version"] = health["version"]
	out["datasets"] = health["datasets"]
	out["auth_required"] = health["auth_required"]
	// Health publik tidak membuktikan token benar.
	if _, err := s.fetchToolsAPI(r.Context(), probe, "/v1/entries",
		url.Values{"q": {""}, "type": {"all"}, "limit": {"1"}, "offset": {"0"}}); err != nil {
		if err.Error() == "http_401" || err.Error() == "http_403" {
			out["error"] = "unauthorized"
		} else {
			out["error"] = err.Error()
		}
		return out
	}
	out["auth_ok"] = true
	return out
}

// GET /api/v1/admin/tools-api/status — probe config tersimpan
// (tetap diprobe walau enabled=false selama URL terisi).
func (s *server) adminToolsAPIStatus(w http.ResponseWriter, r *http.Request) {
	if !requireToolsAPIManager(w, r) {
		return
	}
	writeJSON(w, http.StatusOK,
		s.probeToolsAPI(r, s.effectiveToolsAPIConfig(r.Context())))
}

// POST /api/v1/admin/tools-api/test — tes URL/token dari form
// sebelum disimpan. Token kosong memakai token tersimpan,
// clear_token menguji tanpa token. Tidak menyimpan apa pun.
func (s *server) adminTestToolsAPI(w http.ResponseWriter, r *http.Request) {
	if !requireToolsAPIManager(w, r) {
		return
	}
	var body akspenToolsAPIConfig
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	body.BaseURL = normalizeToolsAPIBaseURL(body.BaseURL)
	body.Token = strings.TrimSpace(body.Token)
	if body.BaseURL == "" || len(body.Token) > 512 ||
		strings.HasPrefix(body.Token, aiStoredKeyPrefix) ||
		!validToolsAPIBaseURL(body.BaseURL) ||
		toolsAPIBaseURLResolvesPrivate(r.Context(), body.BaseURL) {
		writeError(w, http.StatusBadRequest, "invalid_tools_api_config")
		return
	}
	if body.Token == "" && !body.ClearToken {
		body.Token = s.effectiveToolsAPIConfig(r.Context()).Token
	}
	if body.ClearToken {
		body.Token = ""
	}
	body.Enabled = true
	writeJSON(w, http.StatusOK, s.probeToolsAPI(r, body))
}

// --- Subset lokal (fallback) -------------------------------------
//
// Subset ringkas sejenis dataset panel, supaya tools tetap
// menjawab saat panel mati/belum dikonfigurasi. Panel memegang
// dataset yang lebih lengkap; file ini jangan dikejar setara.

type akspenToolsEntry struct {
	Type    string `json:"type"`
	Term    string `json:"term"`
	Meaning string `json:"meaning"`
	Example string `json:"example"`
	Detail  string `json:"detail"`
	// Provenance per record: atribusi teks native (tanpa URL)
	// + lisensi, selalu ikut respons (audit Mel2).
	SourceID string `json:"source_id"`
	Source   string `json:"source"`
	License  string `json:"license"`
}

var akspenToolsLocalEntries = []akspenToolsEntry{
	{"idiom", "besar kepala", "sombong, merasa dirinya paling hebat", "Baru sekali menang, ia sudah besar kepala.", "kategori: Idiom; harfiah: kepala yang besar", "dataset-subset-akspen", "", ""},
	{"idiom", "buah bibir", "bahan pembicaraan orang banyak", "Kemenangannya menjadi buah bibir di sekolah.", "kategori: Idiom; harfiah: buah dari bibir", "dataset-subset-akspen", "", ""},
	{"idiom", "kambing hitam", "orang yang dipersalahkan atas kesalahan orang lain", "Jangan jadikan dia kambing hitam kegagalan tim.", "kategori: Idiom; harfiah: kambing berwarna hitam", "dataset-subset-akspen", "", ""},
	{"idiom", "naik daun", "sedang terkenal atau digemari", "Novel barunya sedang naik daun.", "kategori: Idiom; harfiah: daun yang naik", "dataset-subset-akspen", "", ""},
	{"idiom", "banting tulang", "bekerja keras", "Ayah banting tulang demi biaya sekolah anaknya.", "kategori: Idiom; harfiah: membanting tulang", "dataset-subset-akspen", "", ""},
	{"idiom", "kepala batu", "keras kepala, sulit dinasihati", "Anak itu kepala batu, tidak mau mendengar.", "kategori: Idiom; harfiah: kepala dari batu", "dataset-subset-akspen", "", ""},
	{"idiom", "lapang dada", "sabar dan menerima dengan ikhlas", "Ia menerima kritik dengan lapang dada.", "kategori: Idiom; harfiah: dada yang lapang", "dataset-subset-akspen", "", ""},
	{"idiom", "kutu buku", "orang yang gemar membaca", "Sejak kecil ia dikenal sebagai kutu buku.", "kategori: Idiom; harfiah: kutu di buku", "dataset-subset-akspen", "", ""},
	{"kosakata", "senja", "waktu menjelang matahari terbenam", "Senja turun perlahan di tepi danau.", "sinonim: petang, lembayung", "dataset-subset-akspen", "", ""},
	{"kosakata", "rindu", "rasa ingin bertemu orang atau tempat yang jauh", "Rindu pada ibu tak pernah padam.", "sinonim: kangen, kerinduan", "dataset-subset-akspen", "", ""},
	{"kosakata", "nestapa", "kesedihan yang mendalam", "Hidupnya diliputi nestapa.", "sinonim: lara, duka", "dataset-subset-akspen", "", ""},
	{"kosakata", "temaram", "redup, samar-samar gelap", "Lampu temaram menemani malam yang sunyi.", "sinonim: redup, remang", "dataset-subset-akspen", "", ""},
	{"kosakata", "cakrawala", "kaki langit, batas pandangan langit dan bumi", "Matahari tenggelam di cakrawala.", "sinonim: kaki langit, ufuk", "dataset-subset-akspen", "", ""},
	{"kosakata", "gulita", "gelap gulita, sangat gelap", "Jalan setapak itu gulita tanpa lampu.", "sinonim: kelam, pekat", "dataset-subset-akspen", "", ""},
	{"kosakata", "abadi", "kekal, tidak berkesudahan", "Cinta sejati bersifat abadi.", "antonim: fana", "dataset-subset-akspen", "", ""},
	{"kosakata", "kalbu", "hati, perasaan terdalam", "Kata-katanya menyentuh kalbu.", "sinonim: hati, sanubari", "dataset-subset-akspen", "", ""},
	{"ipa", "saya", "kata ganti orang pertama", "Saya pergi ke sekolah.", "/ˈsaja/", "dataset-subset-akspen", "", ""},
	{"ipa", "cahaya", "sinar, terang", "Cahaya matahari masuk lewat jendela.", "/tʃaˈhaja/", "dataset-subset-akspen", "", ""},
	{"ipa", "bahasa", "sistem lambang bunyi untuk berkomunikasi", "Bahasa adalah jembatan budaya.", "/baˈhasa/", "dataset-subset-akspen", "", ""},
	{"ipa", "sekolah", "tempat belajar", "Sekolah kami dekat sungai.", "/səˈkɔlah/", "dataset-subset-akspen", "", ""},
	{"ipa", "senja", "waktu menjelang matahari terbenam", "Senja di pantai sangat indah.", "/sənˈdʒa/", "dataset-subset-akspen", "", ""},
	{"ipa", "hujan", "titik air yang jatuh dari langit", "Hujan turun sejak sore.", "/ˈhudʒan/", "dataset-subset-akspen", "", ""},
	{"ipa", "bintang", "benda langit yang bercahaya di malam hari", "Bintang pertama muncul di timur.", "/binˈtaŋ/", "dataset-subset-akspen", "", ""},
	{"ipa", "matahari", "bintang pusat tata surya", "Matahari terbit di timur.", "/mataˈhari/", "dataset-subset-akspen", "", ""},
	{"konjugasi", "tulis", "membuat huruf atau angka dengan alat tulis", "Ia menulis surat untuk ibunya.", "menulis, ditulis, tulisan, penulis, tertulis", "dataset-subset-akspen", "", ""},
	{"konjugasi", "baca", "melihat serta memahami isi tulisan", "Adik membaca dongeng sebelum tidur.", "membaca, dibaca, bacaan, pembaca, terbaca", "dataset-subset-akspen", "", ""},
	{"konjugasi", "buat", "menciptakan, menghasilkan", "Ibu membuat kue.", "membuat, dibuat, buatan, pembuat, perbuatan, terbuat", "dataset-subset-akspen", "", ""},
	{"konjugasi", "lihat", "menggunakan mata untuk memandang", "Ia melihat bintang jatuh.", "melihat, dilihat, penglihatan, terlihat, kelihatan", "dataset-subset-akspen", "", ""},
	{"konjugasi", "ajar", "petunjuk yang diberikan agar diketahui", "Guru mengajar dengan sabar.", "mengajar, diajar, belajar, pelajar, pelajaran, pengajar", "dataset-subset-akspen", "", ""},
	{"konjugasi", "sapu", "alat untuk membersihkan lantai; membersihkan", "Ia menyapu halaman.", "menyapu, disapu, penyapu, tersapu", "dataset-subset-akspen", "", ""},
	{"konjugasi", "go", "pergi (bahasa Inggris)", "I go to school every day.", "go, went, gone, going, goes", "dataset-subset-akspen", "", ""},
	{"konjugasi", "write", "menulis (bahasa Inggris)", "He writes a novel.", "write, wrote, written, writing, writes", "dataset-subset-akspen", "", ""},
	{"istilah", "POV", "sudut pandang penceritaan: siapa yang melihat dan menceritakan peristiwa", "POV orang pertama membuat pembaca dekat dengan tokoh.", "kategori: Narasi", "dataset-subset-akspen", "", ""},
	{"istilah", "klimaks", "titik ketegangan tertinggi dalam cerita sebelum penyelesaian", "Klimaks bab itu membuat pembaca menahan napas.", "kategori: Struktur", "dataset-subset-akspen", "", ""},
	{"istilah", "dialog tag", "penanda penutur sesudah atau sebelum dialog, mis. katanya", "Dialog tag yang hemat membuat percakapan mengalir.", "kategori: Dialog", "dataset-subset-akspen", "", ""},
	{"istilah", "show don't tell", "menunjukkan lewat tindakan dan detail, bukan menyebut sifat tokoh langsung", "Prinsip show don't tell membuat adegan terasa hidup.", "kategori: Teknik", "dataset-subset-akspen", "", ""},
	{"kolokasi", "mengambil keputusan", "menetapkan pilihan setelah mempertimbangkan", "Ia mengambil keputusan untuk pulang.", "kategori: Kata Kerja + Objek", "dataset-subset-akspen", "", ""},
	{"kolokasi", "hujan deras", "hujan yang lebat", "Hujan deras mengguyur desa sejak sore.", "kategori: Nomina + Sifat", "dataset-subset-akspen", "", ""},
	{"kolokasi", "tidur nyenyak", "tidur pulas tanpa gangguan", "Bayi itu tidur nyenyak dalam pelukan ibunya.", "kategori: Frasa Tetap", "dataset-subset-akspen", "", ""},
	{"aksara", "ꦲ", "ha, huruf pertama aksara Jawa (hanacaraka)", "ꦲꦤꦕꦫꦏ dibaca hanacaraka.", "bahasa: Jawa; kategori: Aksara Jawa", "dataset-subset-akspen", "", ""},
	{"aksara", "ᜀ", "a, huruf vokal aksara Baybayin", "ᜀ adalah huruf a dalam Baybayin.", "bahasa: Tagalog; kategori: Baybayin", "dataset-subset-akspen", "", ""},
	{"bahasa-daerah", "mangan", "makan", "Wis mangan durung? (Sudah makan belum?)", "bahasa: Jawa", "dataset-subset-akspen", "", ""},
	{"bahasa-daerah", "wilujeng", "selamat, sejahtera; dipakai dalam salam", "Wilujeng enjing, kumaha damang?", "bahasa: Sunda", "dataset-subset-akspen", "", ""},
	{"bahasa-daerah", "matur nuwun", "terima kasih", "Matur nuwun sanget, sampun dibantu.", "bahasa: Jawa", "dataset-subset-akspen", "", ""},
}

// Type dataset panel yang boleh diminta frontend. Panel
// menambah type baru = tambah di sini + wiring tool-nya.
var akspenToolsTypes = []string{
	"idiom", "kosakata", "istilah", "kolokasi",
	"aksara", "bahasa-daerah", "ipa", "konjugasi",
}

func normalizeToolsQuery(q string) string {
	return strings.Join(strings.Fields(strings.ToLower(strings.TrimSpace(q))), " ")
}

func searchLocalTools(q, typ string, limit int) []akspenToolsEntry {
	needle := normalizeToolsQuery(q)
	type scored struct {
		entry akspenToolsEntry
		score int
	}
	var hits []scored
	for _, e := range akspenToolsLocalEntries {
		if typ != "all" && e.Type != typ {
			continue
		}
		if needle == "" {
			hits = append(hits, scored{e, 0})
			continue
		}
		term := normalizeToolsQuery(e.Term)
		haystack := normalizeToolsQuery(
			e.Term + " " + e.Meaning + " " + e.Example + " " + e.Detail)
		score := -1
		switch {
		case term == needle:
			score = 100
		case strings.HasPrefix(term, needle):
			score = 80
		case strings.Contains(term, needle):
			score = 60
		case strings.Contains(haystack, needle):
			score = 30
		default:
			// Fuzzy: typo 1-2 huruf tetap ketemu.
			if d := toolsEditDistance(needle, term); d <= 2 &&
				len([]rune(needle)) >= 4 {
				score = 20 - d*5
			}
		}
		if score >= 0 {
			hits = append(hits, scored{e, score})
		}
	}
	sort.SliceStable(hits, func(i, j int) bool {
		if hits[i].score != hits[j].score {
			return hits[i].score > hits[j].score
		}
		return hits[i].entry.Term < hits[j].entry.Term
	})
	out := []akspenToolsEntry{}
	for _, h := range hits {
		if h.entry.Source == "" {
			h.entry.SourceID = "dataset-subset-akspen"
			h.entry.Source = "Dataset subset AKSPEN RUSA."
			h.entry.License = "Ringkasan sendiri AKSPEN RUSA"
		}
		if len(out) >= limit {
			break
		}
		out = append(out, h.entry)
	}
	return out
}

// --- Handler publik proxy + fallback ------------------------------

func parseToolsAPIQuery(w http.ResponseWriter, r *http.Request) (
	q, typ string, limit, offset int, ok bool) {
	params := r.URL.Query()
	q = params.Get("q")
	if len([]rune(q)) > 100 {
		q = string([]rune(q)[:100])
	}
	typ = strings.ToLower(strings.TrimSpace(params.Get("type")))
	if typ == "" {
		typ = "all"
	}
	valid := typ == "all"
	for _, t := range akspenToolsTypes {
		valid = valid || typ == t
	}
	if !valid {
		writeError(w, http.StatusBadRequest, "invalid_tools_api_query")
		return "", "", 0, 0, false
	}
	limit = 20
	if v, err := strconv.Atoi(params.Get("limit")); err == nil {
		limit = min(max(v, 1), 100)
	}
	if v, err := strconv.Atoi(params.Get("offset")); err == nil {
		offset = min(max(v, 0), 100000)
	}
	return q, typ, limit, offset, true
}

// proxyToolsAPI mencoba panel dulu; sukses = respons panel +
// source "panel", gagal apa pun = nil supaya handler menyajikan
// fallback lokal (source "local_fallback"). Panel yang belum
// diperbarui (404 endpoint baru) juga jatuh ke lokal.
func (s *server) proxyToolsAPI(r *http.Request, path string,
	q, typ string, limit, offset int) map[string]any {
	if s.sourceKilled(r.Context(), "panel-dataset") {
		return nil
	}
	cfg := s.effectiveToolsAPIConfig(r.Context())
	if !cfg.Enabled {
		return nil
	}
	var query url.Values
	if path == "/v1/entries" {
		query = url.Values{
			"q": {q}, "type": {typ},
			"limit":  {strconv.Itoa(limit)},
			"offset": {strconv.Itoa(offset)},
		}
	}
	body, err := s.fetchToolsAPI(r.Context(), cfg, path, query)
	if err != nil {
		return nil
	}
	// Kill switch per sumber: entri panel ber-source_id
	// terbunuh disaring sebelum sampai member.
	killed := s.killedSources(r.Context())
	if len(killed) > 0 {
		if results, ok := body["results"].([]any); ok {
			kept := []any{}
			for _, item := range results {
				if m, ok := item.(map[string]any); ok {
					if id, _ := m["source_id"].(string); killed[id] {
						continue
					}
				}
				kept = append(kept, item)
			}
			body["results"] = kept
			body["count"] = len(kept)
		}
		if entry, ok := body["entry"].(map[string]any); ok {
			if id, _ := entry["source_id"].(string); killed[id] {
				return nil
			}
		}
	}
	// Respons publik hanya field kontrak entri. Body panel
	// tidak diteruskan mentah: field internal panel (versi,
	// hitungan dataset, path, dsb. dari /v1/health atau
	// endpoint lain) tidak boleh bocor ke publik lewat proxy
	// ini — detail panel hanya untuk status admin.
	allowed := []string{"ok", "query", "type", "total", "count",
		"offset", "limit", "has_more", "next_offset", "results",
		"found", "entry"}
	clean := make(map[string]any, len(allowed)+1)
	for _, k := range allowed {
		if v, ok := body[k]; ok {
			clean[k] = v
		}
	}
	clean["source"] = "panel"
	return clean
}

// GET /api/v1/tools/entries?q=&type=&limit=&offset=
// Koleksi entri: q terisi = pencarian, kosong = jelajah.
// Panel dulu, gagal apa pun = subset lokal (source membedakan).
func (s *server) listToolsEntries(w http.ResponseWriter, r *http.Request) {
	q, typ, limit, offset, ok := parseToolsAPIQuery(w, r)
	if !ok {
		return
	}
	if body := s.proxyToolsAPI(r, "/v1/entries", q, typ, limit, offset); body != nil {
		writeJSON(w, http.StatusOK, body)
		return
	}
	all := searchLocalTools(q, typ, len(akspenToolsLocalEntries))
	if s.sourceKilled(r.Context(), "dataset-subset-akspen") {
		all = []akspenToolsEntry{}
	}
	results := []akspenToolsEntry{}
	if offset < len(all) {
		results = all[offset:min(offset+limit, len(all))]
	}
	nextOffset := offset + len(results)
	var next any
	if nextOffset < len(all) {
		next = nextOffset
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok": true, "query": q, "type": typ, "total": len(all),
		"count": len(results), "offset": offset, "limit": limit,
		"has_more": nextOffset < len(all), "next_offset": next,
		"results": results, "source": "local_fallback",
	})
}

// GET /api/v1/tools/entries/{type}/{term}
// Lookup persis satu entri. Tidak ketemu di panel maupun lokal
// = 404 entry_not_found (pola error existing backend) +
// suggestions dari subset lokal.
func (s *server) getToolsEntry(w http.ResponseWriter, r *http.Request) {
	typ := strings.ToLower(strings.TrimSpace(chi.URLParam(r, "type")))
	term := chi.URLParam(r, "term")
	if len([]rune(term)) > 100 {
		term = string([]rune(term)[:100])
	}
	valid := false
	for _, t := range akspenToolsTypes {
		valid = valid || typ == t
	}
	if !valid || strings.TrimSpace(term) == "" {
		writeError(w, http.StatusBadRequest, "invalid_tools_api_query")
		return
	}
	panelPath := "/v1/entries/" + typ + "/" + url.PathEscape(term)
	if body := s.proxyToolsAPI(r, panelPath, "", typ, 1, 0); body != nil {
		writeJSON(w, http.StatusOK, body)
		return
	}
	needle := normalizeToolsQuery(term)
	for i, e := range akspenToolsLocalEntries {
		if e.Type == typ && normalizeToolsQuery(e.Term) == needle {
			entry := akspenToolsLocalEntries[i]
			if entry.Source == "" {
				entry.Source = "Dataset subset AKSPEN RUSA."
				entry.License = "Ringkasan sendiri AKSPEN RUSA"
			}
			writeJSON(w, http.StatusOK, map[string]any{
				"ok": true, "found": true, "type": typ,
				"entry":  entry,
				"source": "local_fallback",
			})
			return
		}
	}
	writeErrorFields(w, http.StatusNotFound, "entry_not_found",
		map[string]any{
			"suggestions": searchLocalTools(term, typ, 8),
			"source":      "local_fallback",
		})
}

// toolsEditDistance: jarak Levenshtein sederhana buat fuzzy
// pencarian lokal (dataset kecil, cukup).
func toolsEditDistance(a, b string) int {
	ar, br := []rune(a), []rune(b)
	if len(ar)-len(br) > 2 || len(br)-len(ar) > 2 {
		// Tetap hitung kata per kata di pemanggil lewat term
		// utuh; selisih besar = bukan typo.
		if len(ar) < 4 {
			return 99
		}
	}
	prev := make([]int, len(br)+1)
	for j := range prev {
		prev[j] = j
	}
	for i := 1; i <= len(ar); i++ {
		cur := make([]int, len(br)+1)
		cur[0] = i
		for j := 1; j <= len(br); j++ {
			cost := 0
			if ar[i-1] != br[j-1] {
				cost = 1
			}
			cur[j] = min(prev[j]+1, cur[j-1]+1, prev[j-1]+cost)
		}
		prev = cur
	}
	return prev[len(br)]
}
