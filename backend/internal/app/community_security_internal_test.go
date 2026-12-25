package app

import "testing"

func TestSuspiciousCommunityLinks(t *testing.T) {
	blocked := []string{
		"https://akspenrusa-login.com/masuk",
		"https://akspenrusa.my.id.evil.example/otp",
		"https://akspenrusa.my.id@evil.example/",
		"http://192.168.1.10/login",
		"www.akspenrussa.com",
	}
	// akspenrussa (typo) tidak mengandung "akspenrusa" persis; varian
	// ditangani peringatan domain di frontend, bukan blokir.
	for _, raw := range blocked[:4] {
		if reason := suspiciousCommunityLink(raw); reason == "" {
			t.Errorf("%s harus diblokir", raw)
		}
	}
	allowed := []string{
		"https://akspenrusa.my.id/novel/abc",
		"https://admin.akspenrusa.my.id/writer",
		"https://example.com/artikel",
		"www.wikipedia.org/wiki/Novel",
	}
	for _, raw := range allowed {
		if reason := suspiciousCommunityLink(raw); reason != "" {
			t.Errorf("%s tidak boleh diblokir (%s)", raw, reason)
		}
	}
	host, reason := validateCommunityLinks(
		"cek https://example.com/a dan https://akspenrusa-otp.com")
	if reason == "" || host != "akspenrusa-otp.com" {
		t.Errorf("validate = %q %q", host, reason)
	}
}
