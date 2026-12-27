package app

// Panel admin Email AKSPEN RUSA: kirim lewat Cloudflare Email
// Sending, inbox dari webhook Cloudflare Email Worker, dan atur
// penerusan Email Routing lewat API Cloudflare. Kirim/inbox:
// izin email_manage (Super User + Admin Utama selalu, Admin
// biasa hanya bila diberi). Status/routing: Super User saja
// (route group). Webhook dijaga secret env.

import (
	"bytes"
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/mail"
	"os"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

type akspenEmail struct {
	ID        string    `json:"id"`
	Direction string    `json:"direction"`
	From      string    `json:"from_address"`
	To        string    `json:"to_address"`
	Subject   string    `json:"subject"`
	Body      string    `json:"body"`
	IsRead    bool      `json:"is_read"`
	Status    string    `json:"status"`
	Error     string    `json:"error"`
	CreatedAt time.Time `json:"created_at"`
}

const akspenEmailCols = `id::text,direction,from_address,to_address,subject,body,is_read,status,error,created_at`

func scanAkspenEmail(row pgx.Row) (akspenEmail, error) {
	var e akspenEmail
	err := row.Scan(&e.ID, &e.Direction, &e.From, &e.To, &e.Subject,
		&e.Body, &e.IsRead, &e.Status, &e.Error, &e.CreatedAt)
	return e, err
}

func validEmailAddress(v string) bool {
	a, err := mail.ParseAddress(strings.TrimSpace(v))
	return err == nil && a.Address == strings.TrimSpace(v) && strings.Contains(a.Address, "@")
}

func (s *server) adminEmailStatus(w http.ResponseWriter, r *http.Request) {
	cf, sending := loadCloudflareMailerConfig()
	if rs, ok := loadResendMailerConfig(); ok {
		cf.from, sending = rs.from, true
	}
	_, routing := loadCloudflareRoutingConfig()
	writeJSON(w, http.StatusOK, map[string]any{
		"from": cf.from, "sending_configured": sending,
		"routing_configured": routing,
		"inbox_configured":   strings.TrimSpace(os.Getenv("AKSPEN_EMAIL_WEBHOOK_SECRET")) != "",
	})
}

func (s *server) adminSendEmail(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionEmailManage) {
		return
	}
	var body struct {
		To      string `json:"to"`
		Subject string `json:"subject"`
		Body    string `json:"body"`
	}
	if !decodeStrict(w, r, &body, 262144, false) {
		return
	}
	body.To = strings.TrimSpace(body.To)
	body.Subject = mailHeaderValue(body.Subject)
	if !validEmailAddress(body.To) || body.Subject == "" || strings.TrimSpace(body.Body) == "" {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	// Pengiriman lewat rantai mailer yang sama dengan email
	// verifikasi: Resend, lalu Cloudflare, lalu SMTP.
	fromAddress := envelopeAddress(strings.TrimSpace(os.Getenv("EMAIL_FROM")))
	if rs, ok := loadResendMailerConfig(); ok {
		fromAddress = rs.from
	} else if cf, ok := loadCloudflareMailerConfig(); ok {
		fromAddress = cf.from
	}
	if fromAddress == "" {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{
			"error":   "email_not_configured",
			"message": "Pengiriman email belum diisi di backend/.env (RESEND_API_KEY atau CLOUDFLARE_EMAIL_API_TOKEN, plus EMAIL_FROM).",
		})
		return
	}
	sendErr := sendMail(r.Context(), body.To, body.Subject, body.Body)
	status, errText := "sent", ""
	if sendErr != nil {
		status, errText = "failed", sendErr.Error()
	}
	msg, err := scanAkspenEmail(s.pool.QueryRow(r.Context(),
		`INSERT INTO akspen_emails(direction,from_address,to_address,subject,body,is_read,status,error,created_by)
		 VALUES('out',$1,$2,$3,$4,true,$5,$6,$7) RETURNING `+akspenEmailCols,
		fromAddress, body.To, body.Subject, body.Body, status, errText, u.ID))
	if err != nil {
		s.serverError(w, err)
		return
	}
	if sendErr != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{
			"error": "email_send_failed", "message": errText, "message_record": msg,
		})
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"message": msg})
}

func (s *server) adminListEmails(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionEmailManage) {
		return
	}
	dir := r.URL.Query().Get("direction")
	if dir != "in" && dir != "out" {
		dir = "in"
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT `+akspenEmailCols+` FROM akspen_emails
		  WHERE direction=$1 ORDER BY created_at DESC LIMIT 200`, dir)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	messages := []akspenEmail{}
	for rows.Next() {
		e, err := scanAkspenEmail(rows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		messages = append(messages, e)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"messages": messages})
}

func (s *server) adminMarkEmailRead(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionEmailManage) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "not_found")
		return
	}
	var body struct {
		IsRead *bool `json:"is_read"`
	}
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	read := true
	if body.IsRead != nil {
		read = *body.IsRead
	}
	msg, err := scanAkspenEmail(s.pool.QueryRow(r.Context(),
		`UPDATE akspen_emails SET is_read=$2 WHERE id=$1 RETURNING `+akspenEmailCols,
		id, read))
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"message": msg})
}

// Webhook inbox: Cloudflare Email Worker POST JSON ke sini dengan
// header X-Akspen-Webhook-Secret = AKSPEN_EMAIL_WEBHOOK_SECRET.
func (s *server) akspenEmailWebhook(w http.ResponseWriter, r *http.Request) {
	secret := strings.TrimSpace(os.Getenv("AKSPEN_EMAIL_WEBHOOK_SECRET"))
	got := r.Header.Get("X-Akspen-Webhook-Secret")
	if secret == "" || subtle.ConstantTimeCompare([]byte(got), []byte(secret)) != 1 {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	var body struct {
		From      string `json:"from"`
		To        string `json:"to"`
		Subject   string `json:"subject"`
		Text      string `json:"text"`
		Body      string `json:"body"`
		MessageID string `json:"message_id"`
	}
	if !decodeStrict(w, r, &body, 1048576, false) {
		return
	}
	text := body.Text
	if text == "" {
		text = body.Body
	}
	if strings.TrimSpace(body.From) == "" || strings.TrimSpace(body.To) == "" {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	msg, err := scanAkspenEmail(s.pool.QueryRow(r.Context(),
		`INSERT INTO akspen_emails(direction,from_address,to_address,subject,body,status,message_id)
		 VALUES('in',$1,$2,$3,$4,'received',$5) RETURNING `+akspenEmailCols,
		mailHeaderValue(body.From), mailHeaderValue(body.To),
		mailHeaderValue(body.Subject), text, mailHeaderValue(body.MessageID)))
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"message": msg})
}

// --- Cloudflare Email Routing ---

type cloudflareRoutingConfig struct {
	accountID string
	zoneID    string
	token     string
	baseURL   string // test override
}

func loadCloudflareRoutingConfig() (cloudflareRoutingConfig, bool) {
	cfg := cloudflareRoutingConfig{
		accountID: strings.TrimSpace(os.Getenv("CLOUDFLARE_ACCOUNT_ID")),
		zoneID:    strings.TrimSpace(os.Getenv("CLOUDFLARE_ZONE_ID")),
		token:     strings.TrimSpace(os.Getenv("CLOUDFLARE_EMAIL_ROUTING_TOKEN")),
	}
	return cfg, cfg.accountID != "" && cfg.zoneID != "" && cfg.token != ""
}

var cloudflareRoutingBaseOverride string // test only

func (cfg cloudflareRoutingConfig) call(ctx context.Context, method, path string, payload any) (json.RawMessage, error) {
	base := cfg.baseURL
	if base == "" {
		base = cloudflareRoutingBaseOverride
	}
	if base == "" {
		base = "https://api.cloudflare.com/client/v4"
	}
	var reader io.Reader
	if payload != nil {
		raw, err := json.Marshal(payload)
		if err != nil {
			return nil, err
		}
		reader = bytes.NewReader(raw)
	}
	req, err := http.NewRequestWithContext(ctx, method, base+path, reader)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+cfg.token)
	req.Header.Set("Content-Type", "application/json")
	resp, err := (&http.Client{Timeout: 20 * time.Second}).Do(req)
	if err != nil {
		return nil, fmt.Errorf("cloudflare routing: %w", err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	var out struct {
		Success bool            `json:"success"`
		Result  json.RawMessage `json:"result"`
		Errors  []struct {
			Code    int    `json:"code"`
			Message string `json:"message"`
		} `json:"errors"`
	}
	_ = json.Unmarshal(raw, &out)
	if resp.StatusCode < 200 || resp.StatusCode >= 300 || !out.Success {
		msg := ""
		if len(out.Errors) > 0 {
			msg = fmt.Sprintf(" %d %s", out.Errors[0].Code, out.Errors[0].Message)
		}
		return nil, fmt.Errorf("cloudflare routing: status %d%s", resp.StatusCode, msg)
	}
	return out.Result, nil
}

type routingDestination struct {
	ID       string `json:"id"`
	Email    string `json:"email"`
	Verified bool   `json:"verified"`
}

type routingRule struct {
	ID            string `json:"id"`
	Name          string `json:"name"`
	CustomAddress string `json:"custom_address"`
	Destination   string `json:"destination"`
	Enabled       bool   `json:"enabled"`
}

func parseRoutingRules(raw json.RawMessage) []routingRule {
	var items []struct {
		ID      string `json:"id"`
		Name    string `json:"name"`
		Enabled bool   `json:"enabled"`
		Actions []struct {
			Type  string   `json:"type"`
			Value []string `json:"value"`
		} `json:"actions"`
		Matchers []struct {
			Type  string `json:"type"`
			Field string `json:"field"`
			Value string `json:"value"`
		} `json:"matchers"`
	}
	_ = json.Unmarshal(raw, &items)
	rules := []routingRule{}
	for _, it := range items {
		rule := routingRule{ID: it.ID, Name: it.Name, Enabled: it.Enabled}
		for _, m := range it.Matchers {
			if m.Type == "literal" && m.Field == "to" {
				rule.CustomAddress = m.Value
			}
		}
		for _, a := range it.Actions {
			if a.Type == "forward" && len(a.Value) > 0 {
				rule.Destination = a.Value[0]
			}
		}
		rules = append(rules, rule)
	}
	return rules
}

func routingRulePayload(custom, destination string, enabled bool) map[string]any {
	return map[string]any{
		"name":    "AKSPEN " + custom,
		"enabled": enabled,
		"matchers": []map[string]any{
			{"type": "literal", "field": "to", "value": custom},
		},
		"actions": []map[string]any{
			{"type": "forward", "value": []string{destination}},
		},
	}
}

func routingNotConfigured(w http.ResponseWriter) {
	writeJSON(w, http.StatusServiceUnavailable, map[string]any{
		"error":   "email_routing_not_configured",
		"message": "Penerusan email belum diisi di backend/.env (CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_ZONE_ID, CLOUDFLARE_EMAIL_ROUTING_TOKEN).",
	})
}

func (s *server) adminEmailRouting(w http.ResponseWriter, r *http.Request) {
	cfg, ok := loadCloudflareRoutingConfig()
	if !ok {
		writeJSON(w, http.StatusOK, map[string]any{
			"configured": false, "destinations": []any{}, "rules": []any{},
			"error": "CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_ZONE_ID, dan CLOUDFLARE_EMAIL_ROUTING_TOKEN belum diisi di backend/.env.",
		})
		return
	}
	destRaw, err := cfg.call(r.Context(), http.MethodGet,
		"/accounts/"+cfg.accountID+"/email/routing/addresses", nil)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{
			"configured": true, "destinations": []any{}, "rules": []any{}, "error": err.Error(),
		})
		return
	}
	var dests []struct {
		ID       string     `json:"id"`
		Email    string     `json:"email"`
		Verified *time.Time `json:"verified"`
	}
	_ = json.Unmarshal(destRaw, &dests)
	destinations := []routingDestination{}
	for _, d := range dests {
		destinations = append(destinations, routingDestination{
			ID: d.ID, Email: d.Email, Verified: d.Verified != nil,
		})
	}
	rulesRaw, err := cfg.call(r.Context(), http.MethodGet,
		"/zones/"+cfg.zoneID+"/email/routing/rules", nil)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{
			"configured": true, "destinations": destinations, "rules": []any{}, "error": err.Error(),
		})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"configured": true, "destinations": destinations,
		"rules": parseRoutingRules(rulesRaw),
	})
}

func (s *server) adminCreateRoutingDestination(w http.ResponseWriter, r *http.Request) {
	cfg, ok := loadCloudflareRoutingConfig()
	if !ok {
		routingNotConfigured(w)
		return
	}
	var body struct {
		Email string `json:"email"`
	}
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	body.Email = strings.TrimSpace(body.Email)
	if !validEmailAddress(body.Email) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	raw, err := cfg.call(r.Context(), http.MethodPost,
		"/accounts/"+cfg.accountID+"/email/routing/addresses",
		map[string]any{"email": body.Email})
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": "cloudflare_error", "message": err.Error()})
		return
	}
	var d struct {
		ID       string     `json:"id"`
		Email    string     `json:"email"`
		Verified *time.Time `json:"verified"`
	}
	_ = json.Unmarshal(raw, &d)
	writeJSON(w, http.StatusCreated, map[string]any{"destination": routingDestination{
		ID: d.ID, Email: d.Email, Verified: d.Verified != nil,
	}})
}

func (s *server) adminDeleteRoutingDestination(w http.ResponseWriter, r *http.Request) {
	cfg, ok := loadCloudflareRoutingConfig()
	if !ok {
		routingNotConfigured(w)
		return
	}
	_, err := cfg.call(r.Context(), http.MethodDelete,
		"/accounts/"+cfg.accountID+"/email/routing/addresses/"+chi.URLParam(r, "id"), nil)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": "cloudflare_error", "message": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

type routingRuleBody struct {
	CustomAddress string `json:"custom_address"`
	Destination   string `json:"destination"`
	Enabled       *bool  `json:"enabled"`
}

func (b *routingRuleBody) valid() bool {
	b.CustomAddress = strings.TrimSpace(b.CustomAddress)
	b.Destination = strings.TrimSpace(b.Destination)
	return validEmailAddress(b.CustomAddress) && validEmailAddress(b.Destination)
}

func (s *server) adminCreateRoutingRule(w http.ResponseWriter, r *http.Request) {
	cfg, ok := loadCloudflareRoutingConfig()
	if !ok {
		routingNotConfigured(w)
		return
	}
	var body routingRuleBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	if !body.valid() {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	enabled := true
	if body.Enabled != nil {
		enabled = *body.Enabled
	}
	raw, err := cfg.call(r.Context(), http.MethodPost,
		"/zones/"+cfg.zoneID+"/email/routing/rules",
		routingRulePayload(body.CustomAddress, body.Destination, enabled))
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": "cloudflare_error", "message": err.Error()})
		return
	}
	rules := parseRoutingRules(json.RawMessage("[" + string(raw) + "]"))
	writeJSON(w, http.StatusCreated, map[string]any{"rule": rules[0]})
}

func (s *server) adminUpdateRoutingRule(w http.ResponseWriter, r *http.Request) {
	cfg, ok := loadCloudflareRoutingConfig()
	if !ok {
		routingNotConfigured(w)
		return
	}
	var body routingRuleBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	if !body.valid() {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	enabled := true
	if body.Enabled != nil {
		enabled = *body.Enabled
	}
	raw, err := cfg.call(r.Context(), http.MethodPut,
		"/zones/"+cfg.zoneID+"/email/routing/rules/"+chi.URLParam(r, "id"),
		routingRulePayload(body.CustomAddress, body.Destination, enabled))
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": "cloudflare_error", "message": err.Error()})
		return
	}
	rules := parseRoutingRules(json.RawMessage("[" + string(raw) + "]"))
	writeJSON(w, http.StatusOK, map[string]any{"rule": rules[0]})
}

func (s *server) adminDeleteRoutingRule(w http.ResponseWriter, r *http.Request) {
	cfg, ok := loadCloudflareRoutingConfig()
	if !ok {
		routingNotConfigured(w)
		return
	}
	_, err := cfg.call(r.Context(), http.MethodDelete,
		"/zones/"+cfg.zoneID+"/email/routing/rules/"+chi.URLParam(r, "id"), nil)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": "cloudflare_error", "message": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}
