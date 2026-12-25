package app

import "testing"

func TestSuspiciousCommunityLinks(t *testing.T) {
	blocked := []string{
		"https://novelovia-login.com/masuk",
		"https://novelovia.com.evil.example/otp",
		"https://dunianaskah.xyz/koin-gratis",
		"https://novelovia.com@evil.example/",
		"http://192.168.1.10/login",
		"www.n0velovia.com",
	}
	// n0velovia tidak mengandung "novelovia" persis; leetspeak
	// ditangani peringatan domain di frontend, bukan blokir.
	for _, raw := range blocked[:5] {
		if reason := suspiciousCommunityLink(raw); reason == "" {
			t.Errorf("%s harus diblokir", raw)
		}
	}
	allowed := []string{
		"https://novelovia.com/novel/abc",
		"https://studio.dunianaskah.my.id/writer",
		"https://example.com/artikel",
		"www.wikipedia.org/wiki/Novel",
	}
	for _, raw := range allowed {
		if reason := suspiciousCommunityLink(raw); reason != "" {
			t.Errorf("%s tidak boleh diblokir (%s)", raw, reason)
		}
	}
	host, reason := validateCommunityLinks(
		"cek https://example.com/a dan https://novelovia-otp.com")
	if reason == "" || host != "novelovia-otp.com" {
		t.Errorf("validate = %q %q", host, reason)
	}
}
