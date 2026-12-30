package app

// Keamanan konfigurasi AI AKSPEN (panel admin, akspen_settings
// key "ai"):
//
//  1. API key tersimpan terenkripsi at-rest (AES-256-GCM pola
//     existing SMTP/WhatsApp/payment: encryptPaymentSecret +
//     PLATFORM_CONFIG_ENCRYPTION_KEY). Nilai tersimpan berbentuk
//     "enc:v1:" + base64(nonce||ciphertext) di field JSON yang
//     sama, jadi tidak perlu migrasi. Baris lama plaintext tetap
//     terbaca (backward-compat) dan baru ditulis terenkripsi
//     saat admin menyimpan ulang konfigurasi — deploy tidak
//     merusak key yang sedang live. Key tidak pernah dilog atau
//     dikembalikan API (GET hanya key_configured bool).
//  2. Base URL provider anti-SSRF: https saja, host publik saja
//     (localhost/private/link-local/metadata ditolak), hostname
//     yang resolve ke alamat non-publik ditolak saat simpan
//     bila DNS menjawab, dan dialer saat request memvalidasi +
//     mem-pin IP hasil resolve (anti DNS-rebinding) serta
//     redirect hanya ke URL https publik.

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// aiStoredKeyPrefix menandai nilai api_key/fallback*_api_key di
// akspen_settings yang sudah terenkripsi. Tanpa prefix = plaintext
// lama (sebelum enkripsi at-rest) yang masih diterima saat baca.
const aiStoredKeyPrefix = "enc:v1:"

// aiSecretEncryptionKeys: kunci enkripsi key AI, urutan preferensi.
// Utama PLATFORM_CONFIG_ENCRYPTION_KEY (env existing secret
// SMTP/WhatsApp/payment). Bila env itu belum diset di server,
// turunannya dari JWT secret — pola yang sama dengan
// signalEncryptionKey/payoutEncryptionKey — supaya update panel
// tidak pernah menulis plaintext dan key live tidak rusak hanya
// karena env enkripsi belum dipasang. Dekripsi mencoba keduanya,
// jadi memasang PLATFORM_CONFIG_ENCRYPTION_KEY belakangan tetap
// bisa membaca nilai lama (dan simpanan berikutnya terenkripsi
// dengan kunci utama). Mengganti keduanya sekaligus membuat key
// tersimpan tidak terbaca: panel menampilkan key_configured=false
// dan Super User memasukkan ulang key-nya.
func (s *server) aiSecretEncryptionKeys() []string {
	var keys []string
	if k := s.configEncryptionKey(); k != "" {
		keys = append(keys, k)
	}
	if s.cfg.JWTSecret != "" {
		keys = append(keys, "akspen-ai-config:"+s.cfg.JWTSecret)
	}
	return keys
}

// encryptAIStoredKey mengubah key plaintext menjadi bentuk
// tersimpan. Nilai yang sudah berbentuk enc:v1: (key lama yang
// dipertahankan panel saat field dikosongkan) diteruskan apa
// adanya; input baru berprefix itu ditolak di handler supaya
// tidak tertukar. Gagal enkripsi = error, pemanggil wajib gagal
// tertutup (tidak menulis plaintext).
func (s *server) encryptAIStoredKey(slot, plain string) (string, error) {
	if plain == "" || strings.HasPrefix(plain, aiStoredKeyPrefix) {
		return plain, nil
	}
	keys := s.aiSecretEncryptionKeys()
	if len(keys) == 0 {
		return "", errors.New("ai config encryption key unavailable")
	}
	ct, err := encryptPaymentSecret(keys[0], "akspen-ai:"+slot, plain)
	if err != nil {
		return "", err
	}
	return aiStoredKeyPrefix + ct, nil
}

// decryptAIStoredKey membaca nilai tersimpan: plaintext lama
// diteruskan, enc:v1: didekripsi (AAD per slot, jadi ciphertext
// slot utama tidak bisa dipindah ke slot cadangan). Ciphertext
// yang tidak terbaca (kunci berganti/rusak) menghasilkan ""
// — tidak pernah mengembalikan ciphertext sebagai key.
func (s *server) decryptAIStoredKey(slot, stored string) string {
	if !strings.HasPrefix(stored, aiStoredKeyPrefix) {
		return stored
	}
	ct := strings.TrimPrefix(stored, aiStoredKeyPrefix)
	for _, key := range s.aiSecretEncryptionKeys() {
		if plain, err := decryptPaymentSecret(key, "akspen-ai:"+slot, ct); err == nil {
			return plain
		}
	}
	return ""
}

// encodeAIConfigKeysForStorage mengenkripsi key tiap provider
// (AAD unik per id provider) plus ketiga slot cermin legacy
// sebelum konfigurasi ditulis ke akspen_settings. Nilai yang
// sudah enc:v1: diteruskan apa adanya oleh encryptAIStoredKey.
func (s *server) encodeAIConfigKeysForStorage(cfg *akspenAIConfig) error {
	var err error
	for i := range cfg.Providers {
		p := &cfg.Providers[i]
		if p.APIKey, err = s.encryptAIStoredKey("provider:"+p.ID, p.APIKey); err != nil {
			return err
		}
	}
	if cfg.APIKey, err = s.encryptAIStoredKey("primary", cfg.APIKey); err != nil {
		return err
	}
	if cfg.FallbackAPIKey, err = s.encryptAIStoredKey("fallback", cfg.FallbackAPIKey); err != nil {
		return err
	}
	if cfg.Fallback2APIKey, err = s.encryptAIStoredKey("fallback2", cfg.Fallback2APIKey); err != nil {
		return err
	}
	return nil
}

// --- Validasi base URL anti-SSRF -------------------------------------------

// aiNonPublicPrefixes: rentang yang bukan unicast publik global
// di luar yang sudah dicakup IsPrivate/IsLoopback/IsLinkLocal*
// (CGNAT termasuk alamat metadata beberapa cloud, dokumentasi,
// benchmarking, reserved, NAT64/6to4 yang bisa membungkus IPv4
// privat).
var aiNonPublicPrefixes = []netip.Prefix{
	netip.MustParsePrefix("0.0.0.0/8"),
	netip.MustParsePrefix("100.64.0.0/10"),
	netip.MustParsePrefix("192.0.0.0/24"),
	netip.MustParsePrefix("192.0.2.0/24"),
	netip.MustParsePrefix("198.18.0.0/15"),
	netip.MustParsePrefix("198.51.100.0/24"),
	netip.MustParsePrefix("203.0.113.0/24"),
	netip.MustParsePrefix("240.0.0.0/4"),
	netip.MustParsePrefix("64:ff9b::/96"),
	netip.MustParsePrefix("64:ff9b:1::/48"),
	netip.MustParsePrefix("2001:db8::/32"),
	netip.MustParsePrefix("2002::/16"),
}

// isPublicAIAddr: hanya alamat unicast publik global yang boleh
// jadi tujuan request AI (169.254.169.254 metadata, 10/8,
// 172.16/12, 192.168/16, ::1, fe80::/10, fc00::/7, dst. ditolak).
func isPublicAIAddr(addr netip.Addr) bool {
	addr = addr.Unmap()
	if !addr.IsValid() || addr.IsUnspecified() || addr.IsLoopback() ||
		addr.IsPrivate() || addr.IsLinkLocalUnicast() ||
		addr.IsLinkLocalMulticast() || addr.IsMulticast() {
		return false
	}
	for _, p := range aiNonPublicPrefixes {
		if p.Contains(addr) {
			return false
		}
	}
	return true
}

// validAIBaseURL: base URL provider dari panel admin. Kosong sah
// (berarti host bawaan provider). Selain itu wajib https, tanpa
// userinfo/query/fragment, host berupa IP publik atau hostname
// publik berdot. Preset existing (generativelanguage.googleapis.com,
// api.openai.com, ai.sumopod.com, api.groq.com,
// api.zephrouter.com) lolos; http://localhost:…, IP privat, dan
// metadata ditolak. Pemeriksaan ini murni sintaksis (tanpa DNS)
// supaya deterministik; resolve privat dicek terpisah.
func validAIBaseURL(raw string) bool {
	return validAIUpstreamURL(raw, false)
}

// validAIUpstreamURL sama seperti validAIBaseURL; allowQuery
// untuk target redirect upstream.
func validAIUpstreamURL(raw string, allowQuery bool) bool {
	if raw == "" {
		return true
	}
	if raw != strings.TrimSpace(raw) ||
		strings.ContainsAny(raw, " \t\r\n\\") {
		return false
	}
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.Host == "" ||
		u.User != nil || u.Opaque != "" || u.Fragment != "" ||
		(!allowQuery && u.RawQuery != "") {
		return false
	}
	if port := u.Port(); port != "" {
		n, err := strconv.Atoi(port)
		if err != nil || n < 1 || n > 65535 {
			return false
		}
	}
	host := strings.TrimSuffix(strings.ToLower(u.Hostname()), ".")
	if host == "" {
		return false
	}
	if addr, err := netip.ParseAddr(host); err == nil {
		return isPublicAIAddr(addr)
	}
	// Bentuk numerik inet_aton (127.1, 2130706433, 0x7f000001,
	// 0177.0.0.1) bisa ditafsirkan resolver sebagai IP lokal.
	labels := strings.Split(host, ".")
	if len(labels) < 2 {
		return false // nama satu label: localhost, metadata, postgres…
	}
	allNumeric := true
	for _, label := range labels {
		if label == "" || len(label) > 63 ||
			strings.HasPrefix(label, "-") || strings.HasSuffix(label, "-") {
			return false
		}
		if strings.HasPrefix(label, "0x") {
			return false
		}
		for _, r := range label {
			if (r < 'a' || r > 'z') && (r < '0' || r > '9') && r != '-' {
				return false
			}
			if r < '0' || r > '9' {
				allNumeric = false
			}
		}
	}
	if allNumeric {
		return false
	}
	switch labels[len(labels)-1] {
	case "localhost", "local", "internal", "intranet", "lan",
		"home", "corp", "onion":
		return false
	}
	return true
}

// aiHostResolver di-stub di test; produksi memakai resolver sistem.
var aiHostResolver interface {
	LookupIPAddr(ctx context.Context, host string) ([]net.IPAddr, error)
} = net.DefaultResolver

// aiBaseURLResolvesPrivate: true hanya bila DNS benar-benar
// menjawab dengan alamat non-publik (atau campuran publik+privat).
// DNS gagal/timeout tidak memblokir simpan konfigurasi — dialer
// saat request yang berwenang dan gagal tertutup — supaya panel
// tetap bisa disimpan saat DNS sedang gangguan dan test unit
// tidak butuh network.
func aiBaseURLResolvesPrivate(ctx context.Context, raw string) bool {
	if raw == "" || !validAIBaseURL(raw) {
		return false
	}
	u, err := url.Parse(raw)
	if err != nil {
		return false
	}
	host := strings.TrimSuffix(strings.ToLower(u.Hostname()), ".")
	if _, err := netip.ParseAddr(host); err == nil {
		return false // IP literal sudah divalidasi sintaksis
	}
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	addrs, err := aiHostResolver.LookupIPAddr(ctx, host)
	if err != nil || len(addrs) == 0 {
		return false
	}
	for _, a := range addrs {
		ip, ok := netip.AddrFromSlice(a.IP)
		if !ok || !isPublicAIAddr(ip) {
			return true
		}
	}
	return false
}

// aiDialContext me-resolve hostname sendiri, menolak bila ada
// alamat hasil resolve yang non-publik, lalu dial ke IP yang
// sudah divalidasi itu (pinning anti DNS-rebinding/TOCTOU).
// Verifikasi TLS tetap memakai hostname URL (Transport mengisi
// ServerName dari host URL, bukan IP tujuan dial).
func aiDialContext(ctx context.Context, network, addr string) (net.Conn, error) {
	host, port, err := net.SplitHostPort(addr)
	if err != nil {
		return nil, err
	}
	dialer := &net.Dialer{Timeout: 10 * time.Second}
	if ip, err := netip.ParseAddr(host); err == nil {
		if !isPublicAIAddr(ip) {
			return nil, errors.New("ai upstream host blocked")
		}
		return dialer.DialContext(ctx, network, addr)
	}
	addrs, err := aiHostResolver.LookupIPAddr(ctx, host)
	if err != nil {
		return nil, err
	}
	if len(addrs) == 0 {
		return nil, errors.New("ai upstream host tidak ter-resolve")
	}
	ips := make([]netip.Addr, 0, len(addrs))
	for _, a := range addrs {
		ip, ok := netip.AddrFromSlice(a.IP)
		if !ok || !isPublicAIAddr(ip) {
			return nil, errors.New("ai upstream host blocked")
		}
		ips = append(ips, ip.Unmap())
	}
	var lastErr error
	for _, ip := range ips {
		conn, err := dialer.DialContext(ctx, network,
			net.JoinHostPort(ip.String(), port))
		if err == nil {
			return conn, nil
		}
		lastErr = err
	}
	return nil, lastErr
}

// aiGuardedHTTPClient: klien bersama untuk base URL dari panel
// admin dan host bawaan provider publik (pool koneksi dipakai
// ulang). Redirect hanya ke https publik (maks 3), dial selalu
// lewat aiDialContext.
var aiGuardedClient = newAIGuardedHTTPClient(95*time.Second, 90*time.Second)

func aiGuardedHTTPClient() *http.Client { return aiGuardedClient }

// aiGuardedHTTPLongClient: varian anggaran panjang untuk
// generate yang memang lama (gen-novel-bab, anggaran total
// akspenAILongTotalTimeout 240 detik). Tanpa varian ini klien
// biasa (95 detik, header 90 detik) memotong bab panjang di
// tengah walau konteks attempt masih punya jatah. Aturan
// anti-SSRF-nya persis sama, hanya plafon waktunya di atas
// anggaran panjang supaya konteks attempt yang memotong.
var aiGuardedLongClient = newAIGuardedHTTPClient(250*time.Second, 245*time.Second)

func aiGuardedHTTPLongClient() *http.Client { return aiGuardedLongClient }

func newAIGuardedHTTPClient(timeout, headerTimeout time.Duration) *http.Client {
	return &http.Client{
		// Di atas anggaran total AI pemanggilnya: konteks
		// attempt yang memotong, bukan klien ini.
		Timeout: timeout,
		Transport: &http.Transport{
			DialContext:         aiDialContext,
			ForceAttemptHTTP2:   true,
			TLSHandshakeTimeout: 10 * time.Second,
			// Provider non-streaming (mis. muse2api) baru
			// mengirim header sesudah jawaban jadi, bisa
			// 40-75 detik; 40 detik lama memotongnya di tengah.
			ResponseHeaderTimeout: headerTimeout,
			MaxIdleConns:          10,
			IdleConnTimeout:       90 * time.Second,
		},
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= 3 || !validAIUpstreamURL(req.URL.String(), true) {
				return errors.New("ai upstream redirect blocked")
			}
			return nil
		},
	}
}
