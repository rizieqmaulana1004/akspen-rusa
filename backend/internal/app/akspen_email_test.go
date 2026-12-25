package app

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestCloudflareRoutingMock(t *testing.T) {
	var gotPath, gotAuth string
	var gotBody map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath, gotAuth = r.URL.Path, r.Header.Get("Authorization")
		_ = json.NewDecoder(r.Body).Decode(&gotBody)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"success":true,"result":{"id":"rule1","name":"AKSPEN rizz@admin.akspenrusa.my.id","enabled":true,"matchers":[{"type":"literal","field":"to","value":"rizz@admin.akspenrusa.my.id"}],"actions":[{"type":"forward","value":["rizz@gmail.com"]}]}}`))
	}))
	defer srv.Close()
	cfg := cloudflareRoutingConfig{accountID: "acc", zoneID: "zone", token: "tok", baseURL: srv.URL}
	raw, err := cfg.call(context.Background(), http.MethodPost,
		"/zones/zone/email/routing/rules",
		routingRulePayload("rizz@admin.akspenrusa.my.id", "rizz@gmail.com", true))
	if err != nil {
		t.Fatal(err)
	}
	if gotPath != "/zones/zone/email/routing/rules" || gotAuth != "Bearer tok" {
		t.Fatalf("path/auth %s %s", gotPath, gotAuth)
	}
	if gotBody["enabled"] != true {
		t.Fatalf("body %+v", gotBody)
	}
	rules := parseRoutingRules(json.RawMessage("[" + string(raw) + "]"))
	if len(rules) != 1 || rules[0].CustomAddress != "rizz@admin.akspenrusa.my.id" || rules[0].Destination != "rizz@gmail.com" {
		t.Fatalf("rules %+v", rules)
	}
}

func TestAkspenEmailWebhookSecret(t *testing.T) {
	t.Setenv("AKSPEN_EMAIL_WEBHOOK_SECRET", "s3cret")
	s := &server{}
	req := httptest.NewRequest(http.MethodPost, "/webhooks/akspen-email",
		strings.NewReader(`{"from":"a@b.com","to":"rizz@admin.akspenrusa.my.id","subject":"Halo","text":"isi"}`))
	rec := httptest.NewRecorder()
	s.akspenEmailWebhook(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("tanpa secret harus 401, dapat %d", rec.Code)
	}
}
