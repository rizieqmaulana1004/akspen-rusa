package app

// Unit tests (no DB) for the mailer, fail-closed dev-token
// exposure, password-reset token rules, and the strict
// mark-notifications-read body validation.

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestExposeDevTokensFailClosed(t *testing.T) {
	cases := []struct {
		env  string
		want bool
	}{
		{"dev", true},
		{"DEV", true},
		{" dev ", true},
		{"", false},            // unset must NOT leak tokens
		{"production", false},  //
		{"staging", false},     // non-dev deploys stay closed
		{"development", false}, // only the exact dev value opens
		{"prod", false},
	}
	for _, tc := range cases {
		t.Setenv("APP_ENV", tc.env)
		if got := exposeDevTokens(); got != tc.want {
			t.Errorf("APP_ENV=%q: exposeDevTokens() = %v, want %v", tc.env, got, tc.want)
		}
	}
}

func TestMailerUnconfiguredDoesNotError(t *testing.T) {
	t.Setenv("SMTP_HOST", "")
	t.Setenv("SMTP_FROM", "")
	t.Setenv("SMTP_PORT", "")
	if _, configured := loadMailerConfig(); configured {
		t.Fatal("mailer reported configured without SMTP_HOST/SMTP_FROM")
	}
	if err := sendMail(context.Background(), "reader@example.com", "Halo", "isi"); err != nil {
		t.Fatalf("unconfigured sendMail error = %v, want nil", err)
	}
	// Host without From (and vice versa) is still unconfigured.
	t.Setenv("SMTP_HOST", "smtp.example.com")
	if _, configured := loadMailerConfig(); configured {
		t.Fatal("mailer configured with host but no SMTP_FROM")
	}
	t.Setenv("SMTP_FROM", "no-reply@example.com")
	cfg, configured := loadMailerConfig()
	if !configured {
		t.Fatal("mailer not configured with host+from set")
	}
	if cfg.port != 587 {
		t.Fatalf("default SMTP port = %d, want 587", cfg.port)
	}
	// A garbage port disables the mailer instead of guessing.
	t.Setenv("SMTP_PORT", "bukan-angka")
	if _, configured := loadMailerConfig(); configured {
		t.Fatal("mailer configured with invalid SMTP_PORT")
	}
}

func TestAppBaseURL(t *testing.T) {
	t.Setenv("APP_BASE_URL", "")
	t.Setenv("APP_ENV", "dev")
	if got := appBaseURL(); got != "http://localhost:3000" {
		t.Fatalf("default appBaseURL = %q", got)
	}
	// Di luar dev: kosong/localhost tidak pernah jadi tautan email.
	t.Setenv("APP_ENV", "production")
	if got := appBaseURL(); got != akspenPublicBaseURL {
		t.Fatalf("prod appBaseURL = %q, want %q", got, akspenPublicBaseURL)
	}
	t.Setenv("APP_BASE_URL", "http://localhost:3000")
	if got := appBaseURL(); got != akspenPublicBaseURL {
		t.Fatalf("prod localhost appBaseURL = %q, want %q", got, akspenPublicBaseURL)
	}
	t.Setenv("APP_BASE_URL", "https://novelovia.example/")
	if got := appBaseURL(); got != "https://novelovia.example" {
		t.Fatalf("appBaseURL = %q, want trailing slash trimmed", got)
	}
}

func TestBuildMailMessageNoHeaderInjection(t *testing.T) {
	msg := string(buildMailMessage(
		"AKSPEN RUSA <no-reply@example.com>",
		"reader@example.com\r\nBcc: victim@example.com",
		"Subjek\r\nX-Injected: 1",
		"baris satu\nbaris dua"))
	if strings.Contains(msg, "\r\nBcc:") || strings.Contains(msg, "\r\nX-Injected:") {
		t.Fatalf("header injection survived:\n%s", msg)
	}
	if !strings.Contains(msg, "baris satu\r\nbaris dua") {
		t.Fatalf("body not CRLF-normalised:\n%q", msg)
	}
	if got := envelopeAddress("AKSPEN RUSA <no-reply@example.com>"); got != "no-reply@example.com" {
		t.Fatalf("envelopeAddress = %q", got)
	}
}

func TestPasswordResetTokenRules(t *testing.T) {
	raw, hash, err := newRefreshToken()
	if err != nil {
		t.Fatal(err)
	}
	if raw == "" || hash == raw {
		t.Fatal("stored hash must differ from the raw token")
	}
	if hashRefreshToken(raw) != hash {
		t.Fatal("token hash is not deterministic")
	}
	if len(hash) != 64 {
		t.Fatalf("hash length = %d, want 64 hex chars (SHA-256)", len(hash))
	}

	now := time.Date(2026, 12, 14, 21, 0, 0, 0, time.UTC)
	expires := passwordResetExpiry(now)
	if !expires.Equal(now.Add(time.Hour)) {
		t.Fatalf("reset expiry = %v, want exactly +1h", expires)
	}
	if !passwordResetTokenUsable(nil, expires, now) {
		t.Fatal("fresh unused token must be usable")
	}
	if passwordResetTokenUsable(nil, expires, expires) {
		t.Fatal("token must be dead at its expiry instant")
	}
	if passwordResetTokenUsable(nil, expires, now.Add(2*time.Hour)) {
		t.Fatal("expired token must not be usable")
	}
	used := now.Add(time.Minute)
	if passwordResetTokenUsable(&used, expires, now.Add(2*time.Minute)) {
		t.Fatal("used token must not be usable again (single-use)")
	}
}

func TestValidNewPasswordMirrorsRegister(t *testing.T) {
	if validNewPassword("1234567") {
		t.Fatal("7-char password accepted")
	}
	if !validNewPassword("12345678") {
		t.Fatal("8-char password rejected")
	}
	if !validNewPassword(strings.Repeat("a", 72)) {
		t.Fatal("72-byte password rejected")
	}
	if validNewPassword(strings.Repeat("a", 73)) {
		t.Fatal("73-byte password accepted (over bcrypt ceiling)")
	}
}

func TestMarkNotificationsReadRejectsEmptyOrInvalidBody(t *testing.T) {
	s := &server{} // validation must reject before any DB access
	for _, body := range []string{
		"",                 // empty: was implicit mark-all, now 400
		"{}",               // neither ids nor all
		`{"all":false}`,    //
		`{"ids":[]}`,       //
		"not json",         //
		`{"ids":"x"}`,      // wrong type
		`{"unknown":true}`, // unknown field
	} {
		req := httptest.NewRequest(http.MethodPost,
			"/api/v1/me/notifications/read", strings.NewReader(body))
		rec := httptest.NewRecorder()
		s.markNotificationsRead(rec, req)
		if rec.Code != http.StatusBadRequest {
			t.Errorf("body %q: status = %d, want 400", body, rec.Code)
		}
	}
}

func TestChaptersNotificationCategory(t *testing.T) {
	if !validNotificationCategory("chapters") {
		t.Fatal("chapters category not registered")
	}
}
