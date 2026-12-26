// Package config loads backend configuration from environment variables,
// falling back to a local .env file (./.env or backend/.env) for values
// not set in the real environment. No secret has a default:
// DATABASE_URL and JWT_SECRET must be provided.
package config

import (
	"errors"
	"fmt"
	"net/netip"
	"net/url"
	"os"
	"strconv"
	"strings"
)

type Config struct {
	DatabaseURL string
	JWTSecret   string
	Port        int
	// CORSOrigins is the exact allowlist for browser origins.
	CORSOrigins []string
	// SessionCookieDomain (SESSION_COOKIE_DOMAIN, e.g.
	// dunianaskah.my.id) is the parent Domain for the SSO
	// session cookies, shared by root + studio + api subdomains.
	// Empty derives it from the first CORS origin's host
	// (studio./www. stripped); localhost/IP hosts get host-only
	// cookies instead. See app/session_cookie.go.
	SessionCookieDomain string
	AutoMigrate         bool
	// UploadDir holds user uploads (novel covers) on disk. Full-VPS
	// deployment mounts a volume here; object storage (R2) later.
	UploadDir string
	// RateLimitDisabled turns off the in-memory rate limiter.
	// Test-only: never set from the environment.
	RateLimitDisabled bool
	// MinChapterWords is the minimum word count a published
	// chapter needs (Maulana, 2026-12-15: Novelovia is a novel
	// platform; floor lowered 1,000 -> 700 words per chapter on
	// 2026-12-16). Drafts may be shorter; editing a live or
	// scheduled chapter under the floor is rejected on every
	// path. Load() sets the default; only tests lower it (short
	// fixture chapters), never the environment.
	MinChapterWords int
	// AppEnv is APP_ENV verbatim (lower-cased). Only the exact
	// value "dev" enables local-only behaviour (the sandbox
	// payment provider below); unset/staging/production/anything
	// else fails closed, matching exposeDevTokens in the app.
	AppEnv string
	// PaymentProvider selects the coin-purchase provider:
	// "sandbox" (local, no real money — checkout is a frontend
	// page that calls the sandbox-pay endpoint), "midtrans"
	// (Snap), "xendit" (stub), or "disabled" (payments off).
	// Fail-closed (Batch A): the local sandbox exists ONLY when
	// APP_ENV=dev is set explicitly. Without a Midtrans key in
	// any other environment payments are disabled — a deploy that
	// forgot its keys must never mint free coins through
	// sandbox-pay. PAYMENT_PROVIDER=sandbox outside dev resolves
	// to "disabled", not to sandbox. A provider selected without
	// its key fails loudly at order time instead of pretending
	// to charge (payments.go).
	PaymentProvider string
	// Midtrans keys come ONLY from the environment, never from
	// code or the repo. ServerKey authenticates Snap transaction
	// creation + webhook signature verification; ClientKey is
	// the public key the frontend needs for Snap.js.
	// MidtransIsProduction picks app.midtrans.com (true) vs
	// app.sandbox.midtrans.com (false).
	MidtransServerKey    string
	MidtransClientKey    string
	MidtransIsProduction bool
	// XenditSecretKey: empty = Xendit not configured (stub).
	XenditSecretKey string
	// PaymentWebhookSecret verifies provider webhooks
	// (HMAC-SHA256 hex of the raw body, X-Webhook-Signature).
	// Empty = webhooks are refused (fail closed), never trusted.
	PaymentWebhookSecret string
	// FrontendBaseURL (FRONTEND_BASE_URL, e.g. https://novelovia.com)
	// prefixes relative checkout paths and is the base of the
	// Midtrans Snap finish/unfinish/error return URL
	// (FrontendBaseURL + "/coins"). Empty keeps checkout paths
	// relative and defaults the Snap return to
	// http://localhost:3000/coins — never the Midtrans dashboard
	// default (example.com).
	FrontendBaseURL string
	// ConfigEncryptionKey (PLATFORM_CONFIG_ENCRYPTION_KEY, >= 32
	// chars) encrypts secrets staged from the admin panels
	// (AES-256-GCM): payment gateway/SMTP/WhatsApp
	// (platform_settings 000045) and the AKSPEN AI provider API
	// keys (akspen_settings, akspen_ai_security.go). Empty/short
	// = payment/SMTP/WhatsApp secret storage refused (fail
	// closed); AI keys then fall back to a JWT-derived key so an
	// admin-panel save never writes them plaintext. Env keys
	// keep working without it either way.
	ConfigEncryptionKey string
	// PaymentProviderFromEnv / MidtransIsProductionFromEnv record
	// whether the operator set those env vars explicitly: env
	// always wins over console-staged payment config, field by
	// field (applyStoredPaymentConfig).
	PaymentProviderFromEnv      bool
	MidtransIsProductionFromEnv bool
	// TrustedProxies is TRUSTED_PROXY parsed strictly (see
	// ParseTrustedProxies): the only peers whose X-Forwarded-For /
	// X-Forwarded-Proto headers are honoured for rate-limit keys,
	// abuse signals, and HSTS. Empty (the default) trusts nobody:
	// behind Caddy/Cloudflare Tunnel that means every visitor
	// shares the proxy's IP bucket, so production MUST set it to
	// the proxy's address/range (e.g. 127.0.0.1 for a same-host
	// cloudflared, the compose network CIDR for Caddy) — and the
	// backend port must not be reachable except through that
	// proxy, or anyone can spoof X-Forwarded-For.
	TrustedProxies []netip.Prefix
	// Google OAuth (authorization-code flow, google_auth.go).
	// All three env vars must be set for the flow to enable;
	// none set = Google sign-in off (config endpoint reports
	// enabled=false, start answers 503). A partial set is a
	// Load error: silently disabling Google because one var was
	// typo'd is exactly the failure that goes unnoticed.
	// GoogleRedirectURL must match the authorized redirect URI
	// in Google Cloud Console byte for byte, e.g.
	// https://api.dunianaskah.my.id/api/v1/auth/google/callback
	GoogleClientID     string
	GoogleClientSecret string
	GoogleRedirectURL  string
	// GoogleAuthBaseURL / GoogleTokenBaseURL override the Google
	// endpoints. Test-only (httptest stub): never set from the
	// environment, empty = the real Google hosts.
	GoogleAuthBaseURL  string
	GoogleTokenBaseURL string
	// Tanya AI AKSPEN (akspen_ai.go): proxy ke Gemini API.
	// GeminiAPIKey (GEMINI_API_KEY) kosong = fitur mati, endpoint
	// menjawab 503 ai_not_configured (fail closed, tidak pernah
	// mengarang jawaban). GeminiModel (GEMINI_MODEL) default
	// DefaultGeminiModel. AkspenAIDailyLimit
	// (AKSPEN_AI_DAILY_LIMIT) = batas pesan member per hari
	// (Asia/Jakarta), default DefaultAkspenAIDailyLimit.
	GeminiAPIKey       string
	GeminiModel        string
	AkspenAIDailyLimit int
	// GeminiBaseURL override endpoint Gemini. Test-only
	// (httptest mock): never set from the environment, empty =
	// host Gemini asli.
	GeminiBaseURL string
}

// DefaultGeminiModel dipakai bila GEMINI_MODEL tidak diset.
const DefaultGeminiModel = "gemini-2.0-flash"

// DefaultAkspenAIDailyLimit dipakai bila AKSPEN_AI_DAILY_LIMIT
// tidak diset: 20 pesan per member per hari.
const DefaultAkspenAIDailyLimit = 20

// ParseAkspenAIDailyLimit memvalidasi AKSPEN_AI_DAILY_LIMIT:
// kosong = default, selain itu bilangan bulat 1..10000. Nilai
// rusak adalah error Load (bukan diam-diam default) supaya typo
// operator tidak membuka batas tanpa sadar.
func ParseAkspenAIDailyLimit(raw string) (int, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return DefaultAkspenAIDailyLimit, nil
	}
	n, err := strconv.Atoi(raw)
	if err != nil || n < 1 || n > 10000 {
		return 0, fmt.Errorf(
			"AKSPEN_AI_DAILY_LIMIT must be an integer between 1 and 10000, got %q", raw)
	}
	return n, nil
}

// DefaultMinChapterWords is the publish/schedule word floor.
const DefaultMinChapterWords = 700

// DatabaseURL returns DATABASE_URL or an error (used by cmd/migrate,
// which does not need the JWT secret).
func DatabaseURL() (string, error) {
	if err := LoadDotEnv(); err != nil {
		return "", err
	}
	u := strings.TrimSpace(os.Getenv("DATABASE_URL"))
	if u == "" {
		return "", errors.New("DATABASE_URL is required")
	}
	return u, nil
}

func Load() (Config, error) {
	if err := LoadDotEnv(); err != nil {
		return Config{}, err
	}
	var cfg Config
	var err error
	if cfg.DatabaseURL, err = DatabaseURL(); err != nil {
		return cfg, err
	}
	// APP_ENV first: several validations below are strict outside
	// explicit dev (fail closed, same rule as sandbox payments
	// and dev verification tokens). Unknown values are refused so
	// a typo ("prodution") cannot silently change the posture.
	cfg.AppEnv = strings.ToLower(strings.TrimSpace(os.Getenv("APP_ENV")))
	switch cfg.AppEnv {
	case "", "dev", "development", "local", "test",
		"staging", "production", "prod":
	default:
		return cfg, fmt.Errorf("APP_ENV must be dev, staging, or production, got %q",
			os.Getenv("APP_ENV"))
	}
	cfg.JWTSecret = os.Getenv("JWT_SECRET")
	if err := validateJWTSecret(cfg.JWTSecret); err != nil {
		return cfg, err
	}
	cfg.Port = 8080
	if v := strings.TrimSpace(os.Getenv("PORT")); v != "" {
		p, err := strconv.Atoi(v)
		if err != nil || p < 1 || p > 65535 {
			return cfg, fmt.Errorf("PORT must be a valid port number, got %q", v)
		}
		cfg.Port = p
	}
	cfg.CORSOrigins = []string{"http://localhost:3000"}
	if v := strings.TrimSpace(os.Getenv("CORS_ALLOWED_ORIGINS")); v != "" {
		cfg.CORSOrigins = nil
		for _, o := range strings.Split(v, ",") {
			if o = strings.TrimSpace(o); o != "" {
				cfg.CORSOrigins = append(cfg.CORSOrigins, o)
			}
		}
		if len(cfg.CORSOrigins) == 0 {
			return cfg, errors.New("CORS_ALLOWED_ORIGINS must list at least one origin")
		}
	}
	for _, origin := range cfg.CORSOrigins {
		if err := validateCORSOrigin(origin, cfg.IsDev()); err != nil {
			return cfg, err
		}
	}
	cfg.SessionCookieDomain = strings.ToLower(strings.TrimSpace(
		os.Getenv("SESSION_COOKIE_DOMAIN")))
	cfg.SessionCookieDomain = strings.TrimPrefix(cfg.SessionCookieDomain, ".")
	if cfg.SessionCookieDomain != "" {
		if err := validateSessionCookieDomain(cfg.SessionCookieDomain); err != nil {
			return cfg, err
		}
	}
	if v := strings.TrimSpace(os.Getenv("AUTO_MIGRATE")); v != "" {
		b, err := strconv.ParseBool(v)
		if err != nil {
			return cfg, fmt.Errorf("AUTO_MIGRATE must be true or false, got %q", v)
		}
		cfg.AutoMigrate = b
	}
	cfg.MinChapterWords = DefaultMinChapterWords
	cfg.UploadDir = "uploads"
	if v := strings.TrimSpace(os.Getenv("UPLOAD_DIR")); v != "" {
		cfg.UploadDir = v
	}
	cfg.MidtransServerKey = strings.TrimSpace(os.Getenv("MIDTRANS_SERVER_KEY"))
	cfg.MidtransClientKey = strings.TrimSpace(os.Getenv("MIDTRANS_CLIENT_KEY"))
	if v := strings.TrimSpace(os.Getenv("MIDTRANS_IS_PRODUCTION")); v != "" {
		cfg.MidtransIsProductionFromEnv = true
		b, err := strconv.ParseBool(v)
		if err != nil {
			return cfg, fmt.Errorf("MIDTRANS_IS_PRODUCTION must be true or false, got %q", v)
		}
		cfg.MidtransIsProduction = b
	}
	cfg.PaymentProvider = ResolvePaymentProvider(
		cfg.AppEnv, os.Getenv("PAYMENT_PROVIDER"), cfg.MidtransServerKey)
	if cfg.PaymentProvider == "" {
		return cfg, fmt.Errorf("PAYMENT_PROVIDER must be sandbox, midtrans, xendit, or disabled, got %q",
			strings.TrimSpace(os.Getenv("PAYMENT_PROVIDER")))
	}
	cfg.XenditSecretKey = strings.TrimSpace(os.Getenv("XENDIT_SECRET_KEY"))
	cfg.PaymentWebhookSecret = strings.TrimSpace(os.Getenv("PAYMENT_WEBHOOK_SECRET"))
	cfg.ConfigEncryptionKey = strings.TrimSpace(os.Getenv("PLATFORM_CONFIG_ENCRYPTION_KEY"))
	cfg.FrontendBaseURL = strings.TrimSuffix(
		strings.TrimSpace(os.Getenv("FRONTEND_BASE_URL")), "/")
	if cfg.FrontendBaseURL != "" {
		if err := validateFrontendBaseURL(cfg.FrontendBaseURL, cfg.IsDev()); err != nil {
			return cfg, err
		}
	}
	proxies, err := ParseTrustedProxies(os.Getenv("TRUSTED_PROXY"))
	if err != nil {
		return cfg, err
	}
	if !cfg.IsDev() {
		for _, p := range proxies {
			// A wildcard / near-wildcard trust list means any
			// directly-connected client may spoof its IP and
			// dodge every rate limit. Only explicit dev (local
			// tunnel experiments) may do that.
			if (p.Addr().Is4() && p.Bits() < 8) ||
				(p.Addr().Is6() && p.Bits() < 16) {
				return cfg, fmt.Errorf(
					"TRUSTED_PROXY %s is too broad outside APP_ENV=dev: "+
						"list the proxy's own IP/CIDR (e.g. 127.0.0.1 for cloudflared)", p)
			}
		}
	}
	cfg.TrustedProxies = proxies
	cfg.GoogleClientID = strings.TrimSpace(os.Getenv("GOOGLE_CLIENT_ID"))
	cfg.GoogleClientSecret = strings.TrimSpace(os.Getenv("GOOGLE_CLIENT_SECRET"))
	cfg.GoogleRedirectURL = strings.TrimSpace(os.Getenv("GOOGLE_REDIRECT_URL"))
	googleSet := 0
	for _, v := range []string{cfg.GoogleClientID, cfg.GoogleClientSecret,
		cfg.GoogleRedirectURL} {
		if v != "" {
			googleSet++
		}
	}
	if googleSet != 0 && googleSet != 3 {
		return cfg, errors.New("GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and " +
			"GOOGLE_REDIRECT_URL must be set together (or all left empty " +
			"to disable Google sign-in)")
	}
	if cfg.GoogleRedirectURL != "" {
		if err := validateGoogleRedirectURL(cfg.GoogleRedirectURL,
			cfg.IsDev()); err != nil {
			return cfg, err
		}
	}
	// Tanya AI AKSPEN: key kosong sah (fitur mati, 503 di
	// endpoint); model dan batas harian selalu terisi default.
	cfg.GeminiAPIKey = strings.TrimSpace(os.Getenv("GEMINI_API_KEY"))
	cfg.GeminiModel = strings.TrimSpace(os.Getenv("GEMINI_MODEL"))
	if cfg.GeminiModel == "" {
		cfg.GeminiModel = DefaultGeminiModel
	}
	if cfg.AkspenAIDailyLimit, err = ParseAkspenAIDailyLimit(
		os.Getenv("AKSPEN_AI_DAILY_LIMIT")); err != nil {
		return cfg, err
	}
	return cfg, nil
}

// GoogleEnabled reports whether the Google OAuth flow is fully
// configured.
func (c Config) GoogleEnabled() bool {
	return c.GoogleClientID != "" && c.GoogleClientSecret != "" &&
		c.GoogleRedirectURL != ""
}

// validateGoogleRedirectURL: the authorization code lands on this
// URL, so cleartext http to a non-loopback host would put it on
// the wire outside dev.
func validateGoogleRedirectURL(raw string, dev bool) error {
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" || u.User != nil ||
		u.RawQuery != "" || u.Fragment != "" {
		return fmt.Errorf("GOOGLE_REDIRECT_URL %q is not a valid redirect URL", raw)
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return fmt.Errorf("GOOGLE_REDIRECT_URL %q must use http or https", raw)
	}
	if u.Scheme == "http" && !dev && !isLoopbackHost(u.Hostname()) {
		return fmt.Errorf("GOOGLE_REDIRECT_URL %q uses plain http outside APP_ENV=dev; the authorization code must travel over https", raw)
	}
	return nil
}

// validateJWTSecret: length alone is not entropy — a 32-char
// placeholder copied from an example ("change-me-...") signs
// forgeable tokens. Reject known placeholders and near-constant
// strings; a real random secret passes trivially.
func validateJWTSecret(secret string) error {
	if len(secret) < 32 {
		return errors.New("JWT_SECRET is required and must be at least 32 characters")
	}
	lower := strings.ToLower(secret)
	for _, placeholder := range []string{
		"change-me", "changeme", "change_me", "your-secret",
		"your_secret", "placeholder", "example-secret",
		"default-secret", "jwt-secret-here", "insert-secret",
	} {
		if strings.Contains(lower, placeholder) {
			return errors.New("JWT_SECRET looks like a placeholder; generate a random secret (e.g. openssl rand -hex 32)")
		}
	}
	distinct := map[byte]bool{}
	for i := 0; i < len(secret); i++ {
		distinct[secret[i]] = true
	}
	if len(distinct) < 8 {
		return errors.New("JWT_SECRET has too little entropy; generate a random secret (e.g. openssl rand -hex 32)")
	}
	return nil
}

// isLoopbackHost reports whether host (no port) is localhost or a
// loopback IP — the only hosts allowed plain http outside dev.
func isLoopbackHost(host string) bool {
	if strings.EqualFold(host, "localhost") ||
		strings.HasSuffix(strings.ToLower(host), ".localhost") {
		return true
	}
	addr, err := netip.ParseAddr(host)
	return err == nil && addr.IsLoopback()
}

// validateCORSOrigin enforces exact-origin shape: scheme://host[:port]
// with no path/query/fragment/userinfo and no wildcard. A malformed
// entry previously never matched any Origin header, so CORS was
// silently broken (or, for "*", silently trusted by nobody) until
// someone debugged it in production. Plain http to a non-loopback
// origin is refused outside dev: session tokens would cross the
// network in cleartext from that origin.
func validateCORSOrigin(origin string, dev bool) error {
	u, err := url.Parse(origin)
	if err != nil || u.Host == "" || u.User != nil ||
		u.Path != "" || u.RawQuery != "" ||
		u.Fragment != "" || strings.Contains(origin, "*") {
		return fmt.Errorf("CORS_ALLOWED_ORIGINS entry %q is not an exact origin (want scheme://host[:port], no wildcard/path)", origin)
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return fmt.Errorf("CORS_ALLOWED_ORIGINS entry %q must use http or https", origin)
	}
	if u.Scheme == "http" && !dev && !isLoopbackHost(u.Hostname()) {
		return fmt.Errorf("CORS_ALLOWED_ORIGINS entry %q uses plain http outside APP_ENV=dev; use https (or set APP_ENV=dev for local work)", origin)
	}
	return nil
}

// validateFrontendBaseURL guards the base of password-reset /
// verification links and payment return URLs: a javascript: or
// cleartext-http base would put account-takeover links on the wire
// (or worse) in mail we send.
func validateFrontendBaseURL(raw string, dev bool) error {
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" || u.User != nil ||
		u.RawQuery != "" || u.Fragment != "" {
		return fmt.Errorf("FRONTEND_BASE_URL %q is not a valid base URL", raw)
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return fmt.Errorf("FRONTEND_BASE_URL %q must use http or https", raw)
	}
	if u.Scheme == "http" && !dev && !isLoopbackHost(u.Hostname()) {
		return fmt.Errorf("FRONTEND_BASE_URL %q uses plain http outside APP_ENV=dev; reset links must be https", raw)
	}
	return nil
}

// ParseTrustedProxies parses TRUSTED_PROXY strictly: a
// comma-separated list of proxy IPs or CIDRs. Unlike the old
// lenient parse, an unparseable entry is an error — silently
// ignoring "localhost" or a typo left every visitor sharing the
// proxy's rate-limit bucket with no signal why. "*" / "true"
// expand to wildcard prefixes; Load refuses those outside dev.
// "false"/empty trust nobody.
func ParseTrustedProxies(raw string) ([]netip.Prefix, error) {
	var out []netip.Prefix
	for _, part := range strings.Split(raw, ",") {
		part = strings.TrimSpace(part)
		if part == "" || strings.EqualFold(part, "false") {
			continue
		}
		if part == "*" || strings.EqualFold(part, "true") {
			out = append(out,
				netip.MustParsePrefix("0.0.0.0/0"),
				netip.MustParsePrefix("::/0"))
			continue
		}
		if prefix, err := netip.ParsePrefix(part); err == nil {
			out = append(out, prefix.Masked())
			continue
		}
		if addr, err := netip.ParseAddr(part); err == nil {
			addr = addr.Unmap()
			out = append(out, netip.PrefixFrom(addr, addr.BitLen()))
			continue
		}
		return nil, fmt.Errorf("TRUSTED_PROXY entry %q is not an IP or CIDR (e.g. 127.0.0.1 or 172.16.0.0/12)", part)
	}
	return out, nil
}

// IsDev reports whether APP_ENV is explicitly "dev" — the only
// environment where local-only behaviour (sandbox payments) runs.
func (c Config) IsDev() bool {
	return strings.EqualFold(strings.TrimSpace(c.AppEnv), "dev")
}

// ResolvePaymentProvider is the fail-closed provider selection,
// pure for unit tests. Returns "" for an unknown PAYMENT_PROVIDER.
//
//   - Explicit midtrans/xendit/disabled: honoured as-is (a missing
//     key then fails at order time, never silently downgrades to
//     the free sandbox).
//   - Explicit sandbox: honoured ONLY in APP_ENV=dev; anywhere
//     else it resolves to "disabled".
//   - Unset: midtrans when a server key is configured, sandbox in
//     dev without one, otherwise "disabled" (payments off rather
//     than free coins).
func ResolvePaymentProvider(appEnv, requested, midtransServerKey string) string {
	dev := strings.EqualFold(strings.TrimSpace(appEnv), "dev")
	switch strings.ToLower(strings.TrimSpace(requested)) {
	case "midtrans", "xendit", "disabled":
		return strings.ToLower(strings.TrimSpace(requested))
	case "sandbox":
		if dev {
			return "sandbox"
		}
		return "disabled"
	case "":
		if strings.TrimSpace(midtransServerKey) != "" {
			return "midtrans"
		}
		if dev {
			return "sandbox"
		}
		return "disabled"
	}
	return ""
}

// validateSessionCookieDomain: a bare parent hostname only — no
// scheme/port/path, no wildcard, and never a single label other
// than localhost (Domain=com would share the session with the
// whole TLD if a browser ever accepted it; they refuse public
// suffixes, but fail loudly here instead of silently not logging
// anyone in).
func validateSessionCookieDomain(domain string) error {
	if strings.ContainsAny(domain, "/*:?#@_ ") || strings.Contains(domain, "..") ||
		strings.HasPrefix(domain, "-") || strings.HasSuffix(domain, "-") ||
		strings.HasPrefix(domain, ".") || strings.HasSuffix(domain, ".") {
		return fmt.Errorf("SESSION_COOKIE_DOMAIN %q is not a bare parent hostname (e.g. dunianaskah.my.id)", domain)
	}
	if domain != "localhost" && !strings.Contains(domain, ".") {
		return fmt.Errorf("SESSION_COOKIE_DOMAIN %q must be a parent domain with a dot (e.g. dunianaskah.my.id), or left empty to derive it from CORS_ALLOWED_ORIGINS", domain)
	}
	if _, err := netip.ParseAddr(domain); err == nil {
		return fmt.Errorf("SESSION_COOKIE_DOMAIN %q is an IP address; leave it empty for host-only cookies", domain)
	}
	return nil
}
