package config

import "testing"

// Sandbox fail-closed (Batch A): the local sandbox provider exists
// only with APP_ENV=dev explicitly; non-dev without a Midtrans key
// disables payments instead of minting free coins.
func TestResolvePaymentProvider(t *testing.T) {
	cases := []struct {
		env, requested, key, want string
	}{
		{"dev", "", "", "sandbox"},
		{"dev", "sandbox", "", "sandbox"},
		{"DEV", "", "", "sandbox"},
		{"", "", "", "disabled"},
		{"production", "", "", "disabled"},
		{"staging", "sandbox", "", "disabled"},
		{"", "sandbox", "key", "disabled"},
		{"production", "", "key", "midtrans"},
		{"dev", "", "key", "midtrans"},
		{"production", "midtrans", "", "midtrans"},
		{"production", "xendit", "", "xendit"},
		{"dev", "disabled", "", "disabled"},
		{"dev", "bogus", "", ""},
	}
	for _, tc := range cases {
		if got := ResolvePaymentProvider(tc.env, tc.requested, tc.key); got != tc.want {
			t.Errorf("ResolvePaymentProvider(%q,%q,%q) = %q, want %q",
				tc.env, tc.requested, tc.key, got, tc.want)
		}
	}
	if !(Config{AppEnv: "dev"}).IsDev() || (Config{}).IsDev() ||
		(Config{AppEnv: "production"}).IsDev() {
		t.Error("IsDev must be true only for explicit dev")
	}
}

// Production hardening: exact CORS origins, placeholder JWT
// secrets, and strict TRUSTED_PROXY parsing fail at startup
// instead of silently weakening the deployment.
func TestValidateHardeningConfig(t *testing.T) {
	if err := validateCORSOrigin("https://novelovia.com", false); err != nil {
		t.Errorf("https origin rejected: %v", err)
	}
	if err := validateCORSOrigin("http://localhost:3000", false); err != nil {
		t.Errorf("localhost http origin rejected: %v", err)
	}
	for _, bad := range []string{
		"*", "https://*.novelovia.com", "novelovia.com",
		"https://novelovia.com/path", "https://novelovia.com/",
		"ftp://novelovia.com", "http://novelovia.com",
		"https://user@novelovia.com",
	} {
		if err := validateCORSOrigin(bad, false); err == nil {
			t.Errorf("bad CORS origin %q accepted", bad)
		}
	}
	if err := validateCORSOrigin("http://192.168.1.10:3000", true); err != nil {
		t.Errorf("dev LAN origin rejected: %v", err)
	}
	if err := validateFrontendBaseURL("https://novelovia.com", false); err != nil {
		t.Errorf("https frontend base rejected: %v", err)
	}
	if err := validateFrontendBaseURL("http://novelovia.com", false); err == nil {
		t.Error("cleartext frontend base accepted outside dev")
	}
	if err := validateJWTSecret("change-me-please-this-is-long-enough-1234"); err == nil {
		t.Error("placeholder JWT secret accepted")
	}
	if err := validateJWTSecret("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"); err == nil {
		t.Error("constant JWT secret accepted")
	}
	if err := validateJWTSecret("x9K2mQ7pL4vR8nW3zB6cF1hJ5sD0gA9e"); err != nil {
		t.Errorf("random JWT secret rejected: %v", err)
	}
	if _, err := ParseTrustedProxies("127.0.0.1, 172.16.0.0/12"); err != nil {
		t.Errorf("valid trusted proxies rejected: %v", err)
	}
	if _, err := ParseTrustedProxies("localhost"); err == nil {
		t.Error("hostname trusted proxy accepted")
	}
	if _, err := ParseTrustedProxies("10.0.0.0/33"); err == nil {
		t.Error("invalid CIDR accepted")
	}
	prefixes, err := ParseTrustedProxies("*")
	if err != nil || len(prefixes) != 2 {
		t.Errorf("wildcard parse = %v, %v", prefixes, err)
	}
}

// Google OAuth config: all three env vars or none; redirect URL
// must be https outside dev/loopback.
func TestGoogleConfigValidation(t *testing.T) {
	if (Config{}).GoogleEnabled() {
		t.Error("empty config must not enable Google")
	}
	full := Config{GoogleClientID: "id", GoogleClientSecret: "secret",
		GoogleRedirectURL: "https://api.example.id/api/v1/auth/google/callback"}
	if !full.GoogleEnabled() {
		t.Error("full config must enable Google")
	}
	if err := validateGoogleRedirectURL(
		"http://localhost:8080/api/v1/auth/google/callback", false); err != nil {
		t.Errorf("loopback http redirect rejected: %v", err)
	}
	for _, bad := range []string{
		"http://api.example.id/callback", "ftp://api.example.id/cb",
		"https://api.example.id/cb?x=1", "bukan-url",
	} {
		if err := validateGoogleRedirectURL(bad, false); err == nil {
			t.Errorf("bad Google redirect %q accepted", bad)
		}
	}
}

// SSO cookie domain: bare parent hostname only.
func TestValidateSessionCookieDomain(t *testing.T) {
	for _, good := range []string{
		"dunianaskah.my.id", "novelovia.com", "localhost",
	} {
		if err := validateSessionCookieDomain(good); err != nil {
			t.Errorf("good domain %q rejected: %v", good, err)
		}
	}
	for _, bad := range []string{
		"com", "*.novelovia.com", "https://novelovia.com",
		"novelovia.com:8080", "novelovia.com/path", "127.0.0.1",
		".novelovia.com", "novelovia..com", "novelovia_com",
	} {
		if err := validateSessionCookieDomain(bad); err == nil {
			t.Errorf("bad domain %q accepted", bad)
		}
	}
}

// Tanya AI AKSPEN: batas harian default 20, nilai env harus
// bilangan bulat masuk akal; typo operator gagal keras di Load,
// bukan diam-diam membuka batas.
func TestParseAkspenAIDailyLimit(t *testing.T) {
	if n, err := ParseAkspenAIDailyLimit(""); err != nil || n != 20 {
		t.Errorf("kosong = %d, %v; mau default 20", n, err)
	}
	if n, err := ParseAkspenAIDailyLimit(" 5 "); err != nil || n != 5 {
		t.Errorf(`" 5 " = %d, %v; mau 5`, n, err)
	}
	for _, bad := range []string{"0", "-1", "abc", "2.5", "10001"} {
		if _, err := ParseAkspenAIDailyLimit(bad); err == nil {
			t.Errorf("batas %q diterima", bad)
		}
	}
	if DefaultGeminiModel != "gemini-2.0-flash" {
		t.Errorf("DefaultGeminiModel = %q", DefaultGeminiModel)
	}
}
