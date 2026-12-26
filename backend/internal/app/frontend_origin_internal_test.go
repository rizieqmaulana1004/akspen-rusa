package app

import (
	"net/http/httptest"
	"testing"

	"novelovia/backend/internal/config"
)

func TestFrontendOriginForRequest(t *testing.T) {
	s := &server{cfg: config.Config{
		CORSOrigins:     []string{"https://dunianaskah.my.id"},
		FrontendBaseURL: "http://localhost:3000",
	}}
	cases := []struct{ origin, referer, want string }{
		{"https://dunianaskah.my.id", "", "https://dunianaskah.my.id"},
		{"https://studio.dunianaskah.my.id", "", "https://studio.dunianaskah.my.id"},
		{"", "https://studio.dunianaskah.my.id/writer", "https://studio.dunianaskah.my.id"},
		// Di luar dev, base localhost sisa konfigurasi dev tidak
		// boleh menang atas origin CORS publik (link email/sitemap
		// localhost di produksi).
		{"https://evil.example", "", "https://dunianaskah.my.id"},
		{"", "", "https://dunianaskah.my.id"},
	}
	for _, c := range cases {
		r := httptest.NewRequest("GET", "/x", nil)
		if c.origin != "" {
			r.Header.Set("Origin", c.origin)
		}
		if c.referer != "" {
			r.Header.Set("Referer", c.referer)
		}
		if got := s.frontendOriginForRequest(r); got != c.want {
			t.Errorf("origin=%q referer=%q: got %q want %q", c.origin, c.referer, got, c.want)
		}
	}
}
