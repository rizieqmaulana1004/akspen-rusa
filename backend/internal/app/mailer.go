package app

// Transactional mail over plain SMTP (no provider lock-in): any
// relay that speaks SMTP works. Configuration comes from the
// environment, read per send so ops can rotate credentials without
// a code change:
//
//	SMTP_HOST      relay host; empty = mailer unconfigured
//	SMTP_PORT      default 587 (STARTTLS); 465 = implicit TLS
//	SMTP_USERNAME  optional; when set, AUTH PLAIN is used
//	SMTP_PASSWORD  password for SMTP_USERNAME
//	SMTP_FROM      envelope/header sender, e.g. "AKSPEN RUSA <no-reply@example.com>"
//	APP_BASE_URL   public frontend origin for links in mail,
//	               default http://localhost:3000
//
// Mail is best-effort by contract: an unconfigured mailer or a
// failed send is logged and NEVER fails the request that caused
// it (register / resend / forgot-password must succeed even when
// the relay is down). Raw tokens travel only inside the email
// body to the account's own address — never in logs.

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/mail"
	"net/smtp"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
)

type mailerConfig struct {
	host     string
	port     int
	username string
	password string
	from     string
}

// loadMailerConfig reads SMTP_* from the environment. configured
// is false when SMTP_HOST or SMTP_FROM is missing or SMTP_PORT is
// not a valid port — the caller then logs and skips sending.
func loadMailerConfig() (cfg mailerConfig, configured bool) {
	cfg.host = strings.TrimSpace(os.Getenv("SMTP_HOST"))
	cfg.from = strings.TrimSpace(os.Getenv("SMTP_FROM"))
	cfg.username = os.Getenv("SMTP_USERNAME")
	cfg.password = os.Getenv("SMTP_PASSWORD")
	cfg.port = 587
	if raw := strings.TrimSpace(os.Getenv("SMTP_PORT")); raw != "" {
		port, err := strconv.Atoi(raw)
		if err != nil || port < 1 || port > 65535 {
			return cfg, false
		}
		cfg.port = port
	}
	return cfg, cfg.host != "" && cfg.from != ""
}

// appBaseURL is the public frontend origin used for links in
// transactional mail (APP_BASE_URL). Di luar APP_ENV=dev nilai
// kosong/localhost tidak pernah dipakai: tautan verifikasi/reset
// di email produksi tidak boleh menunjuk localhost pembaca.
func appBaseURL() string {
	base := strings.TrimRight(strings.TrimSpace(os.Getenv("APP_BASE_URL")), "/")
	dev := strings.EqualFold(strings.TrimSpace(os.Getenv("APP_ENV")), "dev")
	if base != "" && (dev || !isLocalhostBase(base)) {
		return base
	}
	if dev {
		return "http://localhost:3000"
	}
	return akspenPublicBaseURL
}

// mailHeaderValue strips CR/LF so a display name or address can
// never inject extra headers.
func mailHeaderValue(v string) string {
	return strings.TrimSpace(strings.NewReplacer("\r", " ", "\n", " ").Replace(v))
}

// buildMailMessage renders one plain-text UTF-8 message.
func buildMailMessage(from, to, subject, body string) []byte {
	var b strings.Builder
	fmt.Fprintf(&b, "From: %s\r\n", mailHeaderValue(from))
	fmt.Fprintf(&b, "To: %s\r\n", mailHeaderValue(to))
	fmt.Fprintf(&b, "Subject: %s\r\n", mailHeaderValue(subject))
	b.WriteString("MIME-Version: 1.0\r\n")
	b.WriteString("Content-Type: text/plain; charset=UTF-8\r\n")
	b.WriteString("\r\n")
	b.WriteString(strings.ReplaceAll(body, "\n", "\r\n"))
	return []byte(b.String())
}

// envelopeAddress extracts the bare address from a possibly
// display-name-formatted sender ("AKSPEN RUSA <no-reply@x>").
func envelopeAddress(from string) string {
	if addr, err := mail.ParseAddress(from); err == nil {
		return addr.Address
	}
	return mailHeaderValue(from)
}

// sendMail delivers one message. An unconfigured mailer is not an
// error (logged, nil) so callers never fail a request over mail;
// a configured-but-failing relay returns the error for the caller
// to log. The recipient address and token are never logged.
// mailerServer gives sendMail access to the console-stored SMTP
// config (000047). Set once in New; nil in unit tests, where the
// env-only path applies.
var mailerServer *server

// Cloudflare Email Sending (REST) is the preferred mailer when its
// env is filled; SMTP below stays the fallback.
//
//	CLOUDFLARE_ACCOUNT_ID       Cloudflare account id
//	CLOUDFLARE_EMAIL_API_TOKEN  API token, permission Email Sending: Edit
//	EMAIL_FROM                  sender, e.g. rizz@admin.akspenrusa.my.id
//	EMAIL_FROM_NAME             display name, e.g. AKSPEN RUSA
type cloudflareMailerConfig struct {
	accountID string
	token     string
	from      string
	fromName  string
	baseURL   string // test override; empty = api.cloudflare.com
}

func loadCloudflareMailerConfig() (cloudflareMailerConfig, bool) {
	cfg := cloudflareMailerConfig{
		accountID: strings.TrimSpace(os.Getenv("CLOUDFLARE_ACCOUNT_ID")),
		token:     strings.TrimSpace(os.Getenv("CLOUDFLARE_EMAIL_API_TOKEN")),
		from:      envelopeAddress(strings.TrimSpace(os.Getenv("EMAIL_FROM"))),
		fromName:  mailHeaderValue(os.Getenv("EMAIL_FROM_NAME")),
	}
	return cfg, cfg.accountID != "" && cfg.token != "" && cfg.from != ""
}

func sendMailCloudflare(ctx context.Context, cfg cloudflareMailerConfig, to, subject, body string) error {
	base := cfg.baseURL
	if base == "" {
		base = "https://api.cloudflare.com/client/v4"
	}
	payload := map[string]any{
		"to":      mailHeaderValue(to),
		"subject": mailHeaderValue(subject),
		"text":    body,
	}
	if cfg.fromName != "" {
		payload["from"] = map[string]string{"address": cfg.from, "name": cfg.fromName}
	} else {
		payload["from"] = cfg.from
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	url := base + "/accounts/" + cfg.accountID + "/email/sending/send"
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(raw))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+cfg.token)
	req.Header.Set("Content-Type", "application/json")
	resp, err := (&http.Client{Timeout: 20 * time.Second}).Do(req)
	if err != nil {
		return fmt.Errorf("cloudflare email: %w", err)
	}
	defer resp.Body.Close()
	respRaw, _ := io.ReadAll(io.LimitReader(resp.Body, 64<<10))
	var out struct {
		Success bool `json:"success"`
		Errors  []struct {
			Code    int    `json:"code"`
			Message string `json:"message"`
		} `json:"errors"`
	}
	_ = json.Unmarshal(respRaw, &out)
	if resp.StatusCode < 200 || resp.StatusCode >= 300 || !out.Success {
		msg := ""
		if len(out.Errors) > 0 {
			msg = fmt.Sprintf(" %d %s", out.Errors[0].Code, out.Errors[0].Message)
		}
		return fmt.Errorf("cloudflare email: status %d%s", resp.StatusCode, msg)
	}
	return nil
}

// Resend (REST) is the preferred mailer when RESEND_API_KEY is
// filled; Cloudflare Email Sending and SMTP stay fallbacks, tried
// in order when Resend rejects (e.g. sender domain not verified
// yet), so flipping providers needs no code change.
//
//	RESEND_API_KEY  API key, send-only permission is enough
//	RESEND_FROM     sender override; empty = EMAIL_FROM
//	EMAIL_FROM      sender, e.g. no-reply@akspenrusa.my.id
//	EMAIL_FROM_NAME display name, e.g. AKSPEN RUSA
type resendMailerConfig struct {
	apiKey   string
	from     string
	fromName string
	baseURL  string // test override; empty = api.resend.com
}

func loadResendMailerConfig() (resendMailerConfig, bool) {
	from := strings.TrimSpace(os.Getenv("RESEND_FROM"))
	if from == "" {
		from = strings.TrimSpace(os.Getenv("EMAIL_FROM"))
	}
	cfg := resendMailerConfig{
		apiKey:   strings.TrimSpace(os.Getenv("RESEND_API_KEY")),
		from:     envelopeAddress(from),
		fromName: mailHeaderValue(os.Getenv("EMAIL_FROM_NAME")),
	}
	return cfg, cfg.apiKey != "" && cfg.from != ""
}

func sendMailResend(ctx context.Context, cfg resendMailerConfig, to, subject, body string) error {
	base := cfg.baseURL
	if base == "" {
		base = "https://api.resend.com"
	}
	from := cfg.from
	if cfg.fromName != "" {
		from = cfg.fromName + " <" + cfg.from + ">"
	}
	payload := map[string]any{
		"from":    from,
		"to":      []string{mailHeaderValue(to)},
		"subject": mailHeaderValue(subject),
		"text":    body,
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, base+"/emails", bytes.NewReader(raw))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+cfg.apiKey)
	req.Header.Set("Content-Type", "application/json")
	resp, err := (&http.Client{Timeout: 20 * time.Second}).Do(req)
	if err != nil {
		return fmt.Errorf("resend email: %w", err)
	}
	defer resp.Body.Close()
	respRaw, _ := io.ReadAll(io.LimitReader(resp.Body, 64<<10))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		var out struct {
			Name    string `json:"name"`
			Message string `json:"message"`
		}
		_ = json.Unmarshal(respRaw, &out)
		return fmt.Errorf("resend email: status %d %s %s", resp.StatusCode, out.Name, out.Message)
	}
	return nil
}

func sendMail(ctx context.Context, to, subject, body string) error {
	if rsCfg, ok := loadResendMailerConfig(); ok {
		if err := sendMailResend(ctx, rsCfg, to, subject, body); err == nil {
			return nil
		} else {
			// Fall through to Cloudflare/SMTP: a Resend-side
			// rejection (unverified domain, quota) must not
			// silently drop verification/reset mail while a
			// fallback provider is configured.
			log.Printf("akspen-rusa: resend email %q failed, trying fallback: %v", subject, err)
		}
	}
	if cfCfg, ok := loadCloudflareMailerConfig(); ok {
		return sendMailCloudflare(ctx, cfCfg, to, subject, body)
	}
	var cfg mailerConfig
	var configured bool
	if mailerServer != nil {
		cfg, configured = mailerServer.effectiveMailerConfig(ctx)
	} else {
		cfg, configured = loadMailerConfig()
	}
	if !configured {
		log.Printf("akspen-rusa: mailer not configured (SMTP_HOST/SMTP_FROM or console), skipping email %q", subject)
		return nil
	}
	return sendMailWithConfig(ctx, cfg, to, subject, body)
}

func sendMailWithConfig(ctx context.Context, cfg mailerConfig, to, subject, body string) error {
	addr := net.JoinHostPort(cfg.host, strconv.Itoa(cfg.port))
	dialer := &net.Dialer{Timeout: 10 * time.Second}
	var conn net.Conn
	var err error
	if cfg.port == 465 {
		// Implicit TLS (SMTPS).
		conn, err = tls.DialWithDialer(dialer, "tcp", addr,
			&tls.Config{ServerName: cfg.host, MinVersion: tls.VersionTLS12})
	} else {
		conn, err = dialer.DialContext(ctx, "tcp", addr)
	}
	if err != nil {
		return fmt.Errorf("smtp dial: %w", err)
	}
	// One deadline for the whole conversation so a hung relay
	// cannot pin the goroutine.
	_ = conn.SetDeadline(time.Now().Add(30 * time.Second))
	client, err := smtp.NewClient(conn, cfg.host)
	if err != nil {
		_ = conn.Close()
		return fmt.Errorf("smtp handshake: %w", err)
	}
	defer func() { _ = client.Close() }()
	if cfg.port == 587 {
		// Submission port: upgrade before AUTH so credentials
		// never cross the wire in clear text. Fail closed if
		// the relay does not offer STARTTLS.
		if ok, _ := client.Extension("STARTTLS"); !ok {
			return fmt.Errorf("smtp relay on port 587 does not offer STARTTLS")
		}
		if err := client.StartTLS(&tls.Config{
			ServerName: cfg.host, MinVersion: tls.VersionTLS12,
		}); err != nil {
			return fmt.Errorf("smtp starttls: %w", err)
		}
	}
	if cfg.username != "" {
		auth := smtp.PlainAuth("", cfg.username, cfg.password, cfg.host)
		if err := client.Auth(auth); err != nil {
			return fmt.Errorf("smtp auth: %w", err)
		}
	}
	if err := client.Mail(envelopeAddress(cfg.from)); err != nil {
		return fmt.Errorf("smtp mail from: %w", err)
	}
	if err := client.Rcpt(mailHeaderValue(to)); err != nil {
		return fmt.Errorf("smtp rcpt: %w", err)
	}
	w, err := client.Data()
	if err != nil {
		return fmt.Errorf("smtp data: %w", err)
	}
	if _, err := w.Write(buildMailMessage(cfg.from, to, subject, body)); err != nil {
		return fmt.Errorf("smtp write: %w", err)
	}
	if err := w.Close(); err != nil {
		return fmt.Errorf("smtp send: %w", err)
	}
	return client.Quit()
}

// sendMailAsync fires sendMail in the background with its own
// timeout: mail latency (or a dead relay) must never slow or fail
// the HTTP request that triggered it.
func sendMailAsync(to, subject, body string) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
		defer cancel()
		if err := sendMail(ctx, to, subject, body); err != nil {
			log.Printf("akspen-rusa: sending email %q failed: %v", subject, err)
		}
	}()
}

// sendVerificationEmail mails the raw verification token as a
// frontend link. The frontend page reads ?token= and posts it to
// POST /api/v1/auth/verify-email.
func sendVerificationEmail(email, rawToken, base string) {
	if base == "" {
		base = appBaseURL()
	}
	link := base + "/verify-email?token=" + url.QueryEscape(rawToken)
	sendMailAsync(email, "Verifikasi email akun AKSPEN RUSA",
		"Halo,\n\n"+
			"Buka tautan berikut untuk memverifikasi email akun AKSPEN RUSA:\n\n"+
			link+"\n\n"+
			"Tautan berlaku 24 jam dan hanya dapat digunakan satu kali.\n"+
			"Jika tidak merasa mendaftar, abaikan email ini.\n\n"+
			"— AKSPEN RUSA\n")
}

// sendPasswordResetEmail mails the raw reset token as a frontend
// link. The frontend page reads ?token= and posts it with the new
// password to POST /api/v1/auth/reset-password.
func sendPasswordResetEmail(email, rawToken, base string) {
	if base == "" {
		base = appBaseURL()
	}
	link := base + "/reset-password?token=" + url.QueryEscape(rawToken)
	sendMailAsync(email, "Atur ulang kata sandi akun AKSPEN RUSA",
		"Halo,\n\n"+
			"Ada permintaan mengatur ulang kata sandi akun AKSPEN RUSA.\n"+
			"Buka tautan berikut untuk membuat kata sandi baru:\n\n"+
			link+"\n\n"+
			"Tautan berlaku 1 jam dan hanya dapat digunakan satu kali.\n"+
			"Jika tidak meminta ini, abaikan email ini. Kata sandi tidak berubah.\n\n"+
			"— AKSPEN RUSA\n")
}
