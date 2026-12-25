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

// configuredFrontendBase: FRONTEND_BASE_URL, then APP_BASE_URL,
// then local dev. A localhost value is honoured only as the last
// resort above (request origin wins first).
func (s *server) configuredFrontendBase() string {
	if v := strings.TrimSuffix(strings.TrimSpace(s.cfg.FrontendBaseURL), "/"); v != "" {
		return v
	}
	if v := strings.TrimSuffix(strings.TrimSpace(os.Getenv("APP_BASE_URL")), "/"); v != "" {
		return v
	}
	return "http://localhost:3000"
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
