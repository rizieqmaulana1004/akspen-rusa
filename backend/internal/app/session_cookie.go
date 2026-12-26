package app

// SSO session cookies (Rizieq, 2026-12-19: "bikin jadi sso").
//
// The session used to live in localStorage per origin, so logging
// in on the root domain did not carry to studio.<domain>. Now the
// API (api.<domain>) sets domain-wide cookies:
//
//   novelovia_access   httpOnly, Path=/api/v1, 15 min (the JWT)
//   novelovia_refresh  httpOnly, Path=/api/v1/auth, refresh TTL
//   novelovia_csrf     readable, Path=/, refresh TTL (double-submit)
//   novelovia_has_session readable "1", Path=/, refresh TTL
//                      (presence hint for middleware/frontend;
//                      carries no identity)
//   novelovia_access_exp readable unix seconds, Path=/, refresh
//                      TTL (when the access JWT expires, so the
//                      frontend refreshes BEFORE a request 401s
//                      instead of logging a console 401 every
//                      access-TTL cycle; carries no identity)
//
// Domain is the parent domain (dunianaskah.my.id, later
// novelovia.com) so root + studio + api all share one session:
// login anywhere is login everywhere, logout anywhere revokes the
// refresh family server-side AND clears the domain-wide cookies,
// so every subdomain is logged out. Tokens are never returned in
// JSON bodies and never travel in URLs; JS cannot read the access
// or refresh token (httpOnly), which removes the localStorage XSS
// exfiltration path.
//
// CSRF: SameSite=Lax (root/studio/api are same-site, so Lax still
// sends on fetch) + double-submit token (X-CSRF-Token header must
// equal the novelovia_csrf cookie on every cookie-authenticated
// mutation; the value is also returned in auth/me JSON for the
// client to hold in memory, because on studio.localhost the
// cookie itself is not JS-readable) + an Origin allowlist check
// on every mutating /api/v1 request that carries an Origin.
// Bearer-authenticated requests (legacy localStorage migration,
// non-browser clients, tests) present an explicit credential, not
// an ambient one, so they are not CSRF-able and skip the token
// check; the Origin check still applies to browsers.
//
// Localhost: browsers reject Domain=.localhost and a host-only
// localhost cookie is not JS-readable from studio.localhost, and
// studio.localhost -> localhost fetch counts as cross-site, so a
// Lax cookie would not even be sent. In dev on a loopback host the
// cookies therefore omit Domain (host-only for the API host,
// which is the fetch target from both frontends) and use
// SameSite=None; Secure (Chrome/Firefox treat localhost as a
// secure context; Safari does not, so local SSO there still needs
// a login per host — production domains are unaffected). The
// double-submit + Origin checks are what keep that safe; the
// None mode is loopback-dev only, never a public domain.

import (
	"crypto/subtle"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strconv"
	"strings"
	"time"
)

const (
	accessCookieName  = "novelovia_access"
	refreshCookieName = "novelovia_refresh"
	csrfCookieName    = "novelovia_csrf"
	sessionHintCookie = "novelovia_has_session"
	accessExpCookie   = "novelovia_access_exp"
	csrfHeaderName    = "X-CSRF-Token"
)

// allowedOrigins is the CORS allowlist plus the derived studio
// subdomain of each listed origin (see cors in middleware.go).
func (s *server) allowedOrigins() map[string]bool {
	allowed := map[string]bool{}
	for _, o := range s.cfg.CORSOrigins {
		allowed[o] = true
		if i := strings.Index(o, "://"); i >= 0 {
			allowed[o[:i+3]+"studio."+o[i+3:]] = true
		}
	}
	return allowed
}

// originAllowed reports whether a browser Origin may mutate via
// this API. No Origin (non-browser client) is allowed: CSRF is a
// browser-ambient-credential attack, and such clients present
// explicit credentials instead.
func (s *server) originAllowed(r *http.Request) bool {
	origin := r.Header.Get("Origin")
	if origin == "" {
		return true
	}
	return s.allowedOrigins()[origin]
}

// originGuard refuses mutating /api/v1 requests whose Origin is
// present but not allowlisted. This is the login-CSRF /
// refresh-CSRF / logout-CSRF layer (those endpoints have no
// session yet, or an ambient cookie, so double-submit alone
// cannot cover them) and a second layer behind double-submit
// everywhere else. Payment webhooks are provider-to-server and
// exempt: they carry their own signature checks.
func (s *server) originGuard(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if isMutatingMethod(r.Method) &&
			strings.HasPrefix(r.URL.Path, "/api/v1/") &&
			!strings.HasPrefix(r.URL.Path, "/api/v1/payments/webhook/") &&
			!s.originAllowed(r) {
			writeError(w, http.StatusForbidden, "forbidden_origin")
			return
		}
		next.ServeHTTP(w, r)
	})
}

func isMutatingMethod(method string) bool {
	switch method {
	case http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete:
		return true
	}
	return false
}

// cookieDomainFor derives the Domain attribute for session
// cookies on this request: SESSION_COOKIE_DOMAIN when configured,
// else the root frontend host from the CORS allowlist (studio./
// www. prefixes stripped). Empty means host-only (localhost, IP
// hosts, or a request Host the derived domain does not cover —
// setting a Domain the browser would reject must never silently
// break login, so we fall back to host-only instead).
func (s *server) cookieDomainFor(r *http.Request) string {
	domain := strings.ToLower(strings.TrimSpace(s.cfg.SessionCookieDomain))
	domain = strings.TrimPrefix(domain, ".")
	if domain == "" {
		for _, origin := range s.cfg.CORSOrigins {
			u, err := url.Parse(origin)
			if err != nil {
				continue
			}
			host := strings.ToLower(u.Hostname())
			host = strings.TrimPrefix(host, "studio.")
			host = strings.TrimPrefix(host, "www.")
			if host == "localhost" || strings.HasSuffix(host, ".localhost") {
				return ""
			}
			if _, err := netip.ParseAddr(host); err == nil {
				continue
			}
			if strings.Contains(host, ".") {
				domain = host
				break
			}
		}
	}
	if domain == "" || domain == "localhost" {
		return ""
	}
	host := requestHostname(r)
	if host != domain && !strings.HasSuffix(host, "."+domain) {
		return ""
	}
	return domain
}

func requestHostname(r *http.Request) string {
	host := r.Host
	if h, _, err := net.SplitHostPort(host); err == nil {
		host = h
	}
	return strings.ToLower(strings.Trim(host, "[]"))
}

func isLoopbackHostname(host string) bool {
	if host == "localhost" || strings.HasSuffix(host, ".localhost") {
		return true
	}
	addr, err := netip.ParseAddr(host)
	return err == nil && addr.Unmap().IsLoopback()
}

// sessionCookieAttrs is the shared attribute set. Public parent
// domains are https-only in production (CORS validation refuses
// plain-http non-loopback origins outside dev), so Secure is set
// whenever a public Domain is used, and on any https request.
func (s *server) sessionCookieAttrs(r *http.Request) (domain string, secure bool, sameSite http.SameSite) {
	domain = s.cookieDomainFor(r)
	secure = domain != "" || requestIsHTTPS(r)
	sameSite = http.SameSiteLaxMode
	if domain == "" && s.cfg.IsDev() && isLoopbackHostname(requestHostname(r)) {
		// Local studio.localhost -> localhost fetch is
		// cross-site; Lax would withhold the cookie and local
		// SSO could never work. Loopback-dev only (see header).
		sameSite = http.SameSiteNoneMode
		secure = true
	}
	return domain, secure, sameSite
}

func (s *server) setSessionCookie(w http.ResponseWriter, r *http.Request,
	name, value, path string, maxAge int, httpOnly bool) {
	domain, secure, sameSite := s.sessionCookieAttrs(r)
	http.SetCookie(w, &http.Cookie{
		Name:     name,
		Value:    value,
		Path:     path,
		Domain:   domain,
		MaxAge:   maxAge,
		HttpOnly: httpOnly,
		Secure:   secure,
		SameSite: sameSite,
	})
}

func (s *server) clearSessionCookie(w http.ResponseWriter, r *http.Request,
	name, path string, httpOnly bool) {
	domain, secure, sameSite := s.sessionCookieAttrs(r)
	http.SetCookie(w, &http.Cookie{
		Name:     name,
		Value:    "",
		Path:     path,
		Domain:   domain,
		MaxAge:   -1,
		Expires:  time.Unix(0, 0),
		HttpOnly: httpOnly,
		Secure:   secure,
		SameSite: sameSite,
	})
}

// writeAuthResponse sets the SSO cookies for a fresh/rotated
// session and writes the JSON body. The access/refresh tokens
// themselves are json:"-" on authResponse: they exist only in
// the httpOnly cookies. The CSRF token is returned in the body
// (and set as a readable cookie) for the double-submit header.
func (s *server) writeAuthResponse(w http.ResponseWriter, r *http.Request,
	status int, resp authResponse) {
	csrf, _, err := newRefreshToken()
	if err != nil {
		s.serverError(w, err)
		return
	}
	refreshMaxAge := int(refreshTTLForRole(resp.User.Role).Seconds())
	s.setSessionCookie(w, r, accessCookieName, resp.AccessToken,
		"/api/v1", int(accessTokenTTL.Seconds()), true)
	s.setSessionCookie(w, r, refreshCookieName, resp.RefreshToken,
		"/api/v1/auth", refreshMaxAge, true)
	s.setSessionCookie(w, r, csrfCookieName, csrf,
		"/", refreshMaxAge, false)
	s.setSessionCookie(w, r, sessionHintCookie, "1",
		"/", refreshMaxAge, false)
	s.setSessionCookie(w, r, accessExpCookie,
		strconv.FormatInt(time.Now().Add(accessTokenTTL).Unix(), 10),
		"/", refreshMaxAge, false)
	resp.CSRFToken = csrf
	writeJSON(w, status, resp)
}

// clearSessionCookies expires every session cookie domain-wide:
// logout on one subdomain logs out everywhere.
func (s *server) clearSessionCookies(w http.ResponseWriter, r *http.Request) {
	s.clearSessionCookie(w, r, accessCookieName, "/api/v1", true)
	s.clearSessionCookie(w, r, refreshCookieName, "/api/v1/auth", true)
	s.clearSessionCookie(w, r, csrfCookieName, "/", false)
	s.clearSessionCookie(w, r, sessionHintCookie, "/", false)
	s.clearSessionCookie(w, r, accessExpCookie, "/", false)
}

func cookieValue(r *http.Request, name string) string {
	c, err := r.Cookie(name)
	if err != nil {
		return ""
	}
	return c.Value
}

// requestAccessToken returns the access token and whether it came
// from the ambient cookie (true) or an explicit Bearer header
// (false). Bearer wins when both are present: a legacy-migration
// or API client presenting its own credential must not be
// silently re-identified as whoever the cookie belongs to.
func requestAccessToken(r *http.Request) (token string, viaCookie bool) {
	if bearer, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer "); ok &&
		bearer != "" {
		return bearer, false
	}
	if v := cookieValue(r, accessCookieName); v != "" {
		return v, true
	}
	return "", false
}

// csrfOK is the double-submit check for cookie-authenticated
// mutations: header must equal the csrf cookie, both present.
func csrfOK(r *http.Request) bool {
	header := r.Header.Get(csrfHeaderName)
	cookie := cookieValue(r, csrfCookieName)
	if header == "" || cookie == "" || len(header) != len(cookie) {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(header), []byte(cookie)) == 1
}

// csrfOKForSessionEndpoint covers refresh/logout: the client may
// legitimately not hold the CSRF token yet (page reload after the
// access cookie expired, csrf cookie not JS-readable on
// studio.localhost). A presented token must match; an absent one
// falls back to the Origin allowlist (enforced by originGuard for
// every mutation, re-checked here so the handler is safe even if
// routing changes). Cross-site attackers always send a foreign
// Origin, so they are refused either way.
func (s *server) csrfOKForSessionEndpoint(r *http.Request) bool {
	if r.Header.Get(csrfHeaderName) != "" {
		return csrfOK(r)
	}
	return s.originAllowed(r)
}
