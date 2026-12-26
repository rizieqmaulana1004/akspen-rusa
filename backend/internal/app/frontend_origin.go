package app

import (
	"net/http"
	"net/url"
	"os"
	"strings"
)

// frontendOriginForRequest resolves where browser redirects and
// links should land for THIS user: the origin they actually came
// from (Origin, else Referer), validated against the CORS
// allowlist (root + studio sibling), so dunianaskah.my.id users
// stay there and studio users stay on studio even when
// FRONTEND_BASE_URL/APP_BASE_URL still hold the local-dev value
// (Rizieq, 2026-12-20: "kadang suka mental ke :3000"). A
// configured public base is the fallback; localhost only when
// nothing public is known (genuine local dev).
func (s *server) frontendOriginForRequest(r *http.Request) string {
	if r != nil {
		allowed := s.allowedOrigins()
		for _, raw := range []string{r.Header.Get("Origin"), r.Header.Get("Referer")} {
			if origin := originOf(raw); origin != "" && allowed[origin] {
				return origin
			}
		}
	}
	return s.configuredFrontendBase()
}

// akspenPublicBaseURL: alamat publik AKSPEN RUSA, fallback
// terakhir di luar dev supaya tautan email/redirect tidak pernah
// menunjuk localhost di produksi hanya karena env base URL
// kosong/ketinggalan nilai dev (sumber "sitemap/link localhost").
const akspenPublicBaseURL = "https://akspenrusa.my.id"

func isLocalhostBase(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil {
		return false
	}
	host := strings.ToLower(u.Hostname())
	return host == "localhost" || strings.HasSuffix(host, ".localhost") ||
		host == "127.0.0.1" || host == "::1"
}

// configuredFrontendBase: FRONTEND_BASE_URL, lalu APP_BASE_URL,
// lalu origin CORS publik pertama, lalu localhost (dev saja) /
// alamat publik AKSPEN. Nilai localhost di luar APP_ENV=dev
// diabaikan: itu sisa konfigurasi dev, bukan alamat produksi.
func (s *server) configuredFrontendBase() string {
	for _, v := range []string{
		strings.TrimSuffix(strings.TrimSpace(s.cfg.FrontendBaseURL), "/"),
		strings.TrimSuffix(strings.TrimSpace(os.Getenv("APP_BASE_URL")), "/"),
	} {
		if v == "" {
			continue
		}
		if isLocalhostBase(v) && !s.cfg.IsDev() {
			continue
		}
		return v
	}
	for _, o := range s.cfg.CORSOrigins {
		o = strings.TrimSuffix(strings.TrimSpace(o), "/")
		if o == "" || isLocalhostBase(o) {
			continue
		}
		if u, err := url.Parse(o); err == nil && u.Host != "" {
			host := strings.TrimPrefix(strings.ToLower(u.Host), "www.")
			host = strings.TrimPrefix(host, "studio.")
			return u.Scheme + "://" + host
		}
	}
	if s.cfg.IsDev() {
		return "http://localhost:3000"
	}
	return akspenPublicBaseURL
}

// wwwRedirect mengkanonikkan www.<domain> ke apex dengan 308
// (method/body utuh). Repo ini tidak menyimpan Caddyfile live,
// jadi redirect ditegakkan di backend juga: permintaan yang
// sampai ke API lewat www tidak lagi dilayani sebagai host
// kedua (cookie/sesi/sitemap terbelah). Contoh Caddy di
// ops/Caddyfile.example melakukan hal yang sama di tepi untuk
// frontend. Host localhost/IP tidak disentuh.
func (s *server) wwwRedirect(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host := strings.ToLower(r.Host)
		if strings.HasPrefix(host, "www.") {
			apex := strings.TrimPrefix(host, "www.")
			if apex != "" && apex != "localhost" &&
				!strings.HasSuffix(apex, ".localhost") &&
				strings.Contains(apex, ".") {
				target := "https://" + apex + r.URL.RequestURI()
				http.Redirect(w, r, target, http.StatusPermanentRedirect)
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

// validFrontendOrigin reports whether origin is an allowlisted
// frontend origin (used for the origin carried in Google state).
func (s *server) validFrontendOrigin(origin string) bool {
	return origin != "" && s.allowedOrigins()[origin]
}

func originOf(raw string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return ""
	}
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" ||
		(u.Scheme != "http" && u.Scheme != "https") {
		return ""
	}
	return u.Scheme + "://" + u.Host
}
