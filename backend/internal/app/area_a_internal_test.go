package app

// Area A: link tersembunyi "Full export" (honeypot) dikunci —
// hanya hit mirip navigasi/crawler yang boleh flag/throttle;
// embed gambar/iframe, prefetch, dan kiriman cross-site tidak
// boleh menghukum pengunjung yang tidak bersalah.

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func honeypotRequest(headers map[string]string) *http.Request {
	r := httptest.NewRequest("GET", "https://api.akspenrusa.my.id/api/v1/internal/full-catalog-export", nil)
	for k, v := range headers {
		r.Header.Set(k, v)
	}
	return r
}

func TestHoneypotShouldPunish(t *testing.T) {
	cases := []struct {
		name    string
		headers map[string]string
		want    bool
	}{
		{"crawler polos tanpa header fetch", nil, true},
		{"navigasi dari situs sendiri", map[string]string{
			"Sec-Fetch-Dest": "document",
			"Sec-Fetch-Site": "same-origin",
			"Referer":        "https://akspenrusa.my.id/materi",
		}, true},
		{"fetch skrip dari situs sendiri", map[string]string{
			"Sec-Fetch-Dest": "empty",
			"Sec-Fetch-Site": "same-origin",
		}, true},
		{"embed img dari situs jahat", map[string]string{
			"Sec-Fetch-Dest": "image",
			"Sec-Fetch-Mode": "no-cors",
			"Sec-Fetch-Site": "cross-site",
		}, false},
		{"embed iframe", map[string]string{
			"Sec-Fetch-Dest": "iframe",
			"Sec-Fetch-Site": "cross-site",
		}, false},
		{"prefetch", map[string]string{
			"Sec-Purpose": "prefetch",
		}, false},
		{"dilempar tautan situs lain", map[string]string{
			"Sec-Fetch-Dest": "document",
			"Sec-Fetch-Site": "cross-site",
			"Referer":        "https://situs-lain.example/artikel",
		}, false},
		{"referer situs lain tanpa header fetch", map[string]string{
			"Referer": "https://situs-lain.example/artikel",
		}, false},
	}
	for _, tc := range cases {
		if got := honeypotShouldPunish(honeypotRequest(tc.headers)); got != tc.want {
			t.Errorf("%s: honeypotShouldPunish = %v, want %v", tc.name, got, tc.want)
		}
	}
}
