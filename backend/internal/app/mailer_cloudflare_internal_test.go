package app

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestSendMailCloudflare(t *testing.T) {
	var gotPath, gotAuth string
	var payload map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath, gotAuth = r.URL.Path, r.Header.Get("Authorization")
		_ = json.NewDecoder(r.Body).Decode(&payload)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"success":true,"errors":[],"result":{"message_id":"<x@y>","delivered":["a@b.id"]}}`))
	}))
	defer srv.Close()
	cfg := cloudflareMailerConfig{accountID: "acc1", token: "tok", from: "rizz@admin.akspenrusa.my.id", fromName: "AKSPEN RUSA", baseURL: srv.URL}
	if err := sendMailCloudflare(context.Background(), cfg, "a@b.id", "Halo", "isi"); err != nil {
		t.Fatal(err)
	}
	if gotPath != "/accounts/acc1/email/sending/send" || gotAuth != "Bearer tok" {
		t.Fatalf("path/auth: %s %s", gotPath, gotAuth)
	}
	from, _ := payload["from"].(map[string]any)
	if from["address"] != "rizz@admin.akspenrusa.my.id" || payload["to"] != "a@b.id" || payload["text"] != "isi" {
		t.Fatalf("payload: %v", payload)
	}
}

func TestSendMailCloudflareError(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(403)
		_, _ = w.Write([]byte(`{"success":false,"errors":[{"code":10204,"message":"email.sending.error.email.sender_not_configured"}]}`))
	}))
	defer srv.Close()
	cfg := cloudflareMailerConfig{accountID: "acc1", token: "tok", from: "rizz@admin.akspenrusa.my.id", baseURL: srv.URL}
	err := sendMailCloudflare(context.Background(), cfg, "a@b.id", "Halo", "isi")
	if err == nil || !strings.Contains(err.Error(), "10204") {
		t.Fatalf("err: %v", err)
	}
}
