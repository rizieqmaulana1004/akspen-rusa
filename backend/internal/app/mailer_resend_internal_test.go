package app

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestSendMailResend(t *testing.T) {
	var gotPath, gotAuth string
	var payload map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath, gotAuth = r.URL.Path, r.Header.Get("Authorization")
		_ = json.NewDecoder(r.Body).Decode(&payload)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"id":"email_123"}`))
	}))
	defer srv.Close()
	cfg := resendMailerConfig{apiKey: "re_test", from: "no-reply@akspenrusa.my.id", fromName: "AKSPEN RUSA", baseURL: srv.URL}
	if err := sendMailResend(context.Background(), cfg, "a@b.id", "Halo", "isi"); err != nil {
		t.Fatal(err)
	}
	if gotPath != "/emails" || gotAuth != "Bearer re_test" {
		t.Fatalf("path/auth: %s %s", gotPath, gotAuth)
	}
	to, _ := payload["to"].([]any)
	if payload["from"] != "AKSPEN RUSA <no-reply@akspenrusa.my.id>" || len(to) != 1 || to[0] != "a@b.id" || payload["text"] != "isi" {
		t.Fatalf("payload: %v", payload)
	}
}

func TestSendMailResendError(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(403)
		_, _ = w.Write([]byte(`{"message":"The akspenrusa.my.id domain is not verified.","name":"validation_error","statusCode":403}`))
	}))
	defer srv.Close()
	cfg := resendMailerConfig{apiKey: "re_test", from: "no-reply@akspenrusa.my.id", baseURL: srv.URL}
	err := sendMailResend(context.Background(), cfg, "a@b.id", "Halo", "isi")
	if err == nil || !strings.Contains(err.Error(), "403") || !strings.Contains(err.Error(), "not verified") {
		t.Fatalf("err: %v", err)
	}
}

func TestLoadResendMailerConfigFromOverride(t *testing.T) {
	t.Setenv("RESEND_API_KEY", "re_test")
	t.Setenv("EMAIL_FROM", "rizz@admin.akspenrusa.my.id")
	t.Setenv("RESEND_FROM", "no-reply@akspenrusa.my.id")
	cfg, ok := loadResendMailerConfig()
	if !ok || cfg.from != "no-reply@akspenrusa.my.id" {
		t.Fatalf("cfg: %+v ok=%v", cfg, ok)
	}
	t.Setenv("RESEND_FROM", "")
	cfg, ok = loadResendMailerConfig()
	if !ok || cfg.from != "rizz@admin.akspenrusa.my.id" {
		t.Fatalf("cfg fallback: %+v ok=%v", cfg, ok)
	}
}
