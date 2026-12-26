package app

// Unit test keamanan konfigurasi AI: enkripsi key at-rest
// (roundtrip, plaintext lama, AAD per slot, transisi kunci) dan
// validasi base URL anti-SSRF (preset publik lolos, privat/
// metadata/http ditolak, resolve privat + dialer diblokir lewat
// resolver stub — tanpa network).

import (
	"context"
	"errors"
	"net"
	"strings"
	"testing"

	"novelovia/backend/internal/config"
)

func aiSecurityServer(platformKey, jwt string) *server {
	return &server{cfg: config.Config{
		ConfigEncryptionKey: platformKey, JWTSecret: jwt}}
}

func TestAIStoredKeyEncryption(t *testing.T) {
	const jwt = "test-jwt-secret-at-least-32-characters"
	const platform = "test-platform-encryption-key-32-chars"
	s := aiSecurityServer(platform, jwt)

	stored, err := s.encryptAIStoredKey("primary", "sk-test-plain-key")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(stored, aiStoredKeyPrefix) ||
		strings.Contains(stored, "sk-test-plain-key") {
		t.Fatalf("stored form leaks or unmarked: %q", stored)
	}
	if got := s.decryptAIStoredKey("primary", stored); got != "sk-test-plain-key" {
		t.Fatalf("roundtrip = %q", got)
	}
	// AAD per slot: ciphertext utama tidak terbaca sebagai cadangan.
	if got := s.decryptAIStoredKey("fallback", stored); got != "" {
		t.Fatalf("slot mismatch decrypted: %q", got)
	}
	// Plaintext lama (sebelum enkripsi) tetap terbaca apa adanya.
	if got := s.decryptAIStoredKey("primary", "sk-legacy-plain"); got != "sk-legacy-plain" {
		t.Fatalf("legacy plaintext = %q", got)
	}
	// Sudah terenkripsi diteruskan apa adanya (key dipertahankan
	// panel saat field dikosongkan), kosong tetap kosong.
	if again, err := s.encryptAIStoredKey("primary", stored); err != nil || again != stored {
		t.Fatalf("re-encode = %q, %v", again, err)
	}
	if empty, err := s.encryptAIStoredKey("primary", ""); err != nil || empty != "" {
		t.Fatalf("empty = %q, %v", empty, err)
	}
	// Ciphertext rusak tidak pernah dikembalikan sebagai key.
	if got := s.decryptAIStoredKey("primary", aiStoredKeyPrefix+"AAAA"); got != "" {
		t.Fatalf("corrupt ciphertext = %q", got)
	}
}

func TestAIStoredKeyKeyTransition(t *testing.T) {
	const jwt = "test-jwt-secret-at-least-32-characters"
	const platform = "test-platform-encryption-key-32-chars"

	// Tanpa PLATFORM_CONFIG_ENCRYPTION_KEY: turunan JWT (key live
	// tidak rusak, simpanan tetap terenkripsi).
	jwtOnly := aiSecurityServer("", jwt)
	stored, err := jwtOnly.encryptAIStoredKey("fallback", "sk-fallback")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(stored, aiStoredKeyPrefix) {
		t.Fatalf("jwt-derived stored = %q", stored)
	}
	// Memasang kunci platform belakangan tetap membaca nilai lama.
	both := aiSecurityServer(platform, jwt)
	if got := both.decryptAIStoredKey("fallback", stored); got != "sk-fallback" {
		t.Fatalf("after platform key added = %q", got)
	}
	// Nilai terenkripsi kunci platform tidak terbaca tanpa kunci itu.
	platformStored, err := both.encryptAIStoredKey("fallback", "sk-fallback")
	if err != nil {
		t.Fatal(err)
	}
	if got := jwtOnly.decryptAIStoredKey("fallback", platformStored); got != "" {
		t.Fatalf("platform ciphertext read without key: %q", got)
	}
	// Tanpa kunci apa pun enkripsi gagal tertutup.
	if _, err := aiSecurityServer("", "").encryptAIStoredKey(
		"primary", "sk-x"); err == nil {
		t.Fatal("encrypt without any key must fail")
	}
}

func TestValidAIBaseURL(t *testing.T) {
	valid := []string{
		"", // host bawaan provider
		"https://generativelanguage.googleapis.com",
		"https://api.openai.com/v1",
		"https://ai.sumopod.com/v1",
		"https://api.groq.com/openai/v1",
		"https://api.zephrouter.com/v1",
		"https://api.example-provider.com:8443/v1",
		"https://8.8.8.8/v1",
		"https://[2606:4700:4700::1111]/v1",
	}
	for _, raw := range valid {
		if !validAIBaseURL(raw) {
			t.Errorf("validAIBaseURL(%q) = false, want true", raw)
		}
	}
	invalid := []string{
		"http://api.openai.com/v1",          // http ditolak
		"https://localhost/v1",              // localhost
		"https://localhost:8080/v1",         //
		"https://foo.localhost/v1",          //
		"https://127.0.0.1/v1",              // loopback
		"https://127.1/v1",                  // inet_aton pendek
		"https://2130706433/v1",             // inet_aton desimal
		"https://0x7f000001/v1",             // inet_aton hex
		"https://0177.0.0.1/v1",             // inet_aton oktal
		"https://10.0.0.5/v1",               // privat
		"https://172.16.0.1/v1",             //
		"https://192.168.1.1/v1",            //
		"https://169.254.169.254/latest",    // metadata cloud
		"https://100.100.100.100/v1",        // metadata CGNAT
		"https://[::1]/v1",                  // loopback v6
		"https://[fe80::1]/v1",              // link-local v6
		"https://[fd00:ec2::254]/v1",        // metadata v6 ULA
		"https://[::ffff:127.0.0.1]/v1",     // mapped loopback
		"https://metadata.google.internal",  // metadata hostname
		"https://postgres/v1",               // satu label internal
		"https://db.internal/v1",            //
		"https://printer.local/v1",          // mDNS
		"https://user:pass@api.groq.com/v1", // userinfo
		"https://api.groq.com/v1?x=1",       // query di base
		"https://api.groq.com/v1#frag",      // fragment
		"https://api.groq.com:99999/v1",     // port rusak
		"api.groq.com/v1",                   // tanpa skema
		"https://",                          //
	}
	for _, raw := range invalid {
		if validAIBaseURL(raw) {
			t.Errorf("validAIBaseURL(%q) = true, want false", raw)
		}
	}
}

type fakeAIResolver struct {
	addrs []net.IPAddr
	err   error
}

func (f fakeAIResolver) LookupIPAddr(_ context.Context,
	_ string) ([]net.IPAddr, error) {
	return f.addrs, f.err
}

func withFakeAIResolver(t *testing.T, r fakeAIResolver) {
	t.Helper()
	old := aiHostResolver
	aiHostResolver = r
	t.Cleanup(func() { aiHostResolver = old })
}

func TestAIBaseURLResolvesPrivate(t *testing.T) {
	ctx := context.Background()
	withFakeAIResolver(t, fakeAIResolver{addrs: []net.IPAddr{
		{IP: net.ParseIP("10.1.2.3")}}})
	if !aiBaseURLResolvesPrivate(ctx, "https://api.example.com/v1") {
		t.Fatal("private resolve must block")
	}
	// Campuran publik+privat juga blokir.
	withFakeAIResolver(t, fakeAIResolver{addrs: []net.IPAddr{
		{IP: net.ParseIP("8.8.8.8")}, {IP: net.ParseIP("192.168.0.1")}}})
	if !aiBaseURLResolvesPrivate(ctx, "https://api.example.com/v1") {
		t.Fatal("mixed resolve must block")
	}
	withFakeAIResolver(t, fakeAIResolver{addrs: []net.IPAddr{
		{IP: net.ParseIP("8.8.8.8")}}})
	if aiBaseURLResolvesPrivate(ctx, "https://api.example.com/v1") {
		t.Fatal("public resolve must pass")
	}
	// DNS gagal tidak memblokir simpan (dialer penjaga akhir).
	withFakeAIResolver(t, fakeAIResolver{err: errors.New("dns down")})
	if aiBaseURLResolvesPrivate(ctx, "https://api.example.com/v1") {
		t.Fatal("dns failure must not block save")
	}
}

func TestAIDialContextBlocksPrivate(t *testing.T) {
	ctx := context.Background()
	// IP literal privat: ditolak sebelum dial.
	if _, err := aiDialContext(ctx, "tcp", "169.254.169.254:443"); err == nil {
		t.Fatal("metadata IP dial must block")
	}
	// Hostname resolve privat (rebinding): ditolak.
	withFakeAIResolver(t, fakeAIResolver{addrs: []net.IPAddr{
		{IP: net.ParseIP("127.0.0.1")}}})
	if _, err := aiDialContext(ctx, "tcp", "api.example.com:443"); err == nil {
		t.Fatal("private resolve dial must block")
	}
}
