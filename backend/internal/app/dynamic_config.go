package app

// Dynamic dashboard config (Maulana 2026-12-15): coin rates and
// integration credentials (SMTP, WhatsApp Business) are managed by
// the super_admin from the console, stored in platform_settings
// (000047), secrets AES-256-GCM-encrypted + masked exactly like the
// payment secret, environment always wins field by field. Rates
// and integrations are read live per request/send — no restart.
// (Payment gateway config stays staged-until-restart by design:
// swapping the live gateway mid-flight is a money risk.)

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"novelovia/backend/internal/coins"
)

// coinRates is the live economy rate set. Defaults mirror the old
// compile-time constants so a missing row/table never breaks grants.
type coinRates struct {
	PlatformFeePercent   int `json:"platform_fee_percent"`
	CheckinRewardCoins   int `json:"checkin_reward_coins"`
	ReadingRewardCoins   int `json:"reading_reward_coins"`
	ReadingDailyCapCoins int `json:"reading_daily_cap_coins"`
	ReferralInviterCoins int `json:"referral_inviter_coins"`
	ReferralInviteeCoins int `json:"referral_invitee_coins"`
	StreakDay7BonusCoins int `json:"streak_day7_bonus_coins"`
	StreakDay30Bonus     int `json:"streak_day30_bonus_coins"`
	UnlockDefaultCost    int `json:"unlock_default_cost_coins"`
	EventRewardMaxCoins  int `json:"event_reward_max_coins"`
	// FansartAuthorSharePercent: bagian penulis novel asal dari
	// gift fansart/cosplay (000078); platform memakai
	// PlatformFeePercent, pembuat fansart menerima sisanya.
	FansartAuthorSharePercent int `json:"fansart_author_share_percent"`
	// Toggle campaign bawaan (000079): admin menghentikan/
	// mengadakan lagi tanpa ngoding; hadiah di atas tetap.
	CheckinEnabled  bool `json:"checkin_enabled"`
	ReferralEnabled bool `json:"referral_enabled"`
	StreakEnabled   bool `json:"streak_enabled"`
}

func defaultCoinRates() coinRates {
	return coinRates{
		PlatformFeePercent:        defaultPlatformFeePercent,
		CheckinRewardCoins:        coins.DefaultCheckinAmount,
		ReadingRewardCoins:        coins.DefaultReadReward,
		ReadingDailyCapCoins:      coins.DefaultDailyReadCap,
		ReferralInviterCoins:      referralReferrerReward,
		ReferralInviteeCoins:      referralRefereeReward,
		StreakDay7BonusCoins:      streakDay7Bonus,
		StreakDay30Bonus:          streakDay30Bonus,
		UnlockDefaultCost:         coins.DefaultUnlockCost,
		EventRewardMaxCoins:       maxEventRewardCoins,
		FansartAuthorSharePercent: defaultFansartAuthorSharePercent,
		CheckinEnabled:            true,
		ReferralEnabled:           true,
		StreakEnabled:             true,
	}
}

// loadCoinRates reads the live rates; any failure returns defaults.
func (s *server) loadCoinRates(ctx context.Context) coinRates {
	r := defaultCoinRates()
	if s.pool == nil {
		return r
	}
	err := s.pool.QueryRow(ctx,
		`SELECT platform_fee_percent, checkin_reward_coins,
		        reading_reward_coins, reading_daily_cap_coins,
		        referral_inviter_coins, referral_invitee_coins,
		        streak_day7_bonus_coins, streak_day30_bonus_coins,
		        unlock_default_cost_coins, event_reward_max_coins,
		        fansart_author_share_percent,
		        checkin_enabled, referral_enabled, streak_enabled
		   FROM platform_settings WHERE id = 1`).
		Scan(&r.PlatformFeePercent, &r.CheckinRewardCoins,
			&r.ReadingRewardCoins, &r.ReadingDailyCapCoins,
			&r.ReferralInviterCoins, &r.ReferralInviteeCoins,
			&r.StreakDay7BonusCoins, &r.StreakDay30Bonus,
			&r.UnlockDefaultCost, &r.EventRewardMaxCoins,
			&r.FansartAuthorSharePercent, &r.CheckinEnabled,
			&r.ReferralEnabled, &r.StreakEnabled)
	if err != nil {
		return defaultCoinRates()
	}
	return r
}

// streakBonusFor is streakBonus with console rates.
func streakBonusFor(day int, r coinRates) int64 {
	if !r.StreakEnabled {
		return 0
	}
	if day == 7 {
		return int64(r.StreakDay7BonusCoins)
	}
	if day > 0 && day%30 == 0 {
		return int64(r.StreakDay30Bonus)
	}
	return 0
}

// --- Integrations (SMTP + WhatsApp Business) -------------------------------

type integrationSettings struct {
	SMTPHost        string
	SMTPPort        int
	SMTPUsername    string
	SMTPFrom        string
	SMTPPasswordCt  string
	SMTPPasswordL4  string
	WAPhoneNumberID string
	WABusinessID    string
	WATokenCt       string
	WATokenL4       string
	WAVerifyCt      string
	WAVerifyL4      string
	UpdatedBy       *string
	UpdatedAt       time.Time
}

const integrationCols = `smtp_host, smtp_port, smtp_username, smtp_from,
	smtp_password_ciphertext, smtp_password_last4,
	whatsapp_phone_number_id, whatsapp_business_account_id,
	whatsapp_access_token_ciphertext, whatsapp_access_token_last4,
	whatsapp_verify_token_ciphertext, whatsapp_verify_token_last4,
	updated_by::text, updated_at`

func (s *server) loadIntegrations(ctx context.Context) (integrationSettings, error) {
	var in integrationSettings
	err := s.pool.QueryRow(ctx,
		`SELECT `+integrationCols+` FROM platform_settings WHERE id = 1`).
		Scan(&in.SMTPHost, &in.SMTPPort, &in.SMTPUsername, &in.SMTPFrom,
			&in.SMTPPasswordCt, &in.SMTPPasswordL4,
			&in.WAPhoneNumberID, &in.WABusinessID,
			&in.WATokenCt, &in.WATokenL4, &in.WAVerifyCt, &in.WAVerifyL4,
			&in.UpdatedBy, &in.UpdatedAt)
	return in, err
}

// decryptStoredSecret decrypts a console-stored secret; "" on any
// failure (missing key/ciphertext) so callers fall back honestly.
func (s *server) decryptStoredSecret(kind, ciphertext string) string {
	if ciphertext == "" {
		return ""
	}
	key := s.configEncryptionKey()
	if key == "" {
		return ""
	}
	plain, err := decryptPaymentSecret(key, kind, ciphertext)
	if err != nil {
		return ""
	}
	return plain
}

func (s *server) encryptStoredSecret(kind, secret string) (string, error) {
	return encryptPaymentSecret(s.configEncryptionKey(), kind, secret)
}

// effectiveMailerConfig: env wins field by field over the console
// row. Read per send, so a console edit applies immediately.
func (s *server) effectiveMailerConfig(ctx context.Context) (mailerConfig, bool) {
	cfg, _ := loadMailerConfig()
	if s.pool == nil {
		return cfg, cfg.host != "" && cfg.from != ""
	}
	in, err := s.loadIntegrations(ctx)
	if err != nil {
		return cfg, cfg.host != "" && cfg.from != ""
	}
	if strings.TrimSpace(os.Getenv("SMTP_HOST")) == "" && in.SMTPHost != "" {
		cfg.host = in.SMTPHost
	}
	if strings.TrimSpace(os.Getenv("SMTP_PORT")) == "" && in.SMTPPort > 0 {
		cfg.port = in.SMTPPort
	}
	if os.Getenv("SMTP_USERNAME") == "" && in.SMTPUsername != "" {
		cfg.username = in.SMTPUsername
	}
	if strings.TrimSpace(os.Getenv("SMTP_FROM")) == "" && in.SMTPFrom != "" {
		cfg.from = in.SMTPFrom
	}
	if os.Getenv("SMTP_PASSWORD") == "" {
		if pw := s.decryptStoredSecret("smtp", in.SMTPPasswordCt); pw != "" {
			cfg.password = pw
		}
	}
	return cfg, cfg.host != "" && cfg.from != ""
}

// effectiveWhatsApp: env (WHATSAPP_*) wins over the console row.
func (s *server) effectiveWhatsApp(ctx context.Context) (phoneNumberID, token string) {
	phoneNumberID = strings.TrimSpace(os.Getenv("WHATSAPP_PHONE_NUMBER_ID"))
	token = strings.TrimSpace(os.Getenv("WHATSAPP_ACCESS_TOKEN"))
	if phoneNumberID != "" && token != "" {
		return phoneNumberID, token
	}
	in, err := s.loadIntegrations(ctx)
	if err != nil {
		return phoneNumberID, token
	}
	if phoneNumberID == "" {
		phoneNumberID = in.WAPhoneNumberID
	}
	if token == "" {
		token = s.decryptStoredSecret("whatsapp", in.WATokenCt)
	}
	return phoneNumberID, token
}

func envOverridesFor(pairs map[string]string) []string {
	out := []string{}
	for field, env := range pairs {
		if strings.TrimSpace(os.Getenv(env)) != "" {
			out = append(out, field)
		}
	}
	return out
}

func (s *server) integrationsView(in integrationSettings) map[string]any {
	smtpPasswordConfigured := os.Getenv("SMTP_PASSWORD") != "" || in.SMTPPasswordCt != ""
	smtpMasked := maskedSecret(in.SMTPPasswordL4)
	if os.Getenv("SMTP_PASSWORD") != "" {
		smtpMasked = maskedSecret(secretLast4(os.Getenv("SMTP_PASSWORD")))
	}
	waTokenConfigured := strings.TrimSpace(os.Getenv("WHATSAPP_ACCESS_TOKEN")) != "" || in.WATokenCt != ""
	waMasked := maskedSecret(in.WATokenL4)
	if v := strings.TrimSpace(os.Getenv("WHATSAPP_ACCESS_TOKEN")); v != "" {
		waMasked = maskedSecret(secretLast4(v))
	}
	host := in.SMTPHost
	if v := strings.TrimSpace(os.Getenv("SMTP_HOST")); v != "" {
		host = v
	}
	port := in.SMTPPort
	if v := strings.TrimSpace(os.Getenv("SMTP_PORT")); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			port = n
		}
	}
	username := in.SMTPUsername
	if v := os.Getenv("SMTP_USERNAME"); v != "" {
		username = v
	}
	from := in.SMTPFrom
	if v := strings.TrimSpace(os.Getenv("SMTP_FROM")); v != "" {
		from = v
	}
	phoneID := in.WAPhoneNumberID
	if v := strings.TrimSpace(os.Getenv("WHATSAPP_PHONE_NUMBER_ID")); v != "" {
		phoneID = v
	}
	bizID := in.WABusinessID
	if v := strings.TrimSpace(os.Getenv("WHATSAPP_BUSINESS_ACCOUNT_ID")); v != "" {
		bizID = v
	}
	return map[string]any{
		"smtp": map[string]any{
			"host": host, "port": port, "username": username, "from": from,
			"password_configured": smtpPasswordConfigured,
			"password_masked":     smtpMasked,
			"configured":          host != "" && from != "",
			"env_overrides": envOverridesFor(map[string]string{
				"host": "SMTP_HOST", "port": "SMTP_PORT",
				"username": "SMTP_USERNAME", "from": "SMTP_FROM",
				"password": "SMTP_PASSWORD",
			}),
		},
		"whatsapp": map[string]any{
			"phone_number_id":         phoneID,
			"business_account_id":     bizID,
			"access_token_configured": waTokenConfigured,
			"access_token_masked":     waMasked,
			"verify_token_configured": in.WAVerifyCt != "",
			"verify_token_masked":     maskedSecret(in.WAVerifyL4),
			"configured":              phoneID != "" && waTokenConfigured,
			"env_overrides": envOverridesFor(map[string]string{
				"phone_number_id":     "WHATSAPP_PHONE_NUMBER_ID",
				"business_account_id": "WHATSAPP_BUSINESS_ACCOUNT_ID",
				"access_token":        "WHATSAPP_ACCESS_TOKEN",
			}),
		},
		"encryption_configured": s.configEncryptionKey() != "",
		"applies_immediately":   true,
		"updated_by":            in.UpdatedBy,
		"updated_at":            in.UpdatedAt,
	}
}

// getIntegrations: GET /admin/integrations (super_admin only).
func (s *server) getIntegrations(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionIntegrationsManage) {
		return
	}
	in, err := s.loadIntegrations(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, s.integrationsView(in))
}

type patchIntegrationsBody struct {
	SMTPHost          *string `json:"smtp_host"`
	SMTPPort          *int    `json:"smtp_port"`
	SMTPUsername      *string `json:"smtp_username"`
	SMTPFrom          *string `json:"smtp_from"`
	SMTPPassword      *string `json:"smtp_password"`
	ClearSMTPPassword *bool   `json:"clear_smtp_password"`
	WAPhoneNumberID   *string `json:"whatsapp_phone_number_id"`
	WABusinessID      *string `json:"whatsapp_business_account_id"`
	WAAccessToken     *string `json:"whatsapp_access_token"`
	ClearWAToken      *bool   `json:"clear_whatsapp_access_token"`
	WAVerifyToken     *string `json:"whatsapp_verify_token"`
	ClearWAVerify     *bool   `json:"clear_whatsapp_verify_token"`
}

func validSecretInput(v string) bool {
	return len(v) >= 4 && len(v) <= 2000 && !strings.ContainsAny(v, " \t\r\n")
}

// patchIntegrations: PATCH /admin/integrations (super_admin only).
// Secrets are write-only, encrypted at rest, never audited by value.
func (s *server) patchIntegrations(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionIntegrationsManage) {
		return
	}
	var body patchIntegrationsBody
	if !decodeStrict(w, r, &body, 16384, false) {
		return
	}
	trim := func(p *string, max int) bool {
		if p == nil {
			return true
		}
		*p = strings.TrimSpace(*p)
		return utf8.RuneCountInString(*p) <= max && !strings.ContainsAny(*p, "\r\n")
	}
	if !trim(body.SMTPHost, 255) || !trim(body.SMTPUsername, 255) ||
		!trim(body.SMTPFrom, 320) || !trim(body.WAPhoneNumberID, 64) ||
		!trim(body.WABusinessID, 64) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if body.SMTPPort != nil && (*body.SMTPPort < 1 || *body.SMTPPort > 65535) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	type secretField struct {
		kind  string
		value *string
		clear *bool
	}
	secrets := []secretField{
		{"smtp", body.SMTPPassword, body.ClearSMTPPassword},
		{"whatsapp", body.WAAccessToken, body.ClearWAToken},
		{"whatsapp-verify", body.WAVerifyToken, body.ClearWAVerify},
	}
	for _, sf := range secrets {
		if sf.value != nil && sf.clear != nil && *sf.clear {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
		if sf.value != nil {
			v := strings.TrimSpace(*sf.value)
			if !validSecretInput(v) {
				writeError(w, http.StatusBadRequest, "invalid_body")
				return
			}
			*sf.value = v
			if s.configEncryptionKey() == "" {
				writeError(w, http.StatusBadRequest, "config_encryption_not_configured")
				return
			}
		}
	}

	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var in integrationSettings
	err = tx.QueryRow(ctx,
		`SELECT `+integrationCols+` FROM platform_settings WHERE id = 1 FOR UPDATE`).
		Scan(&in.SMTPHost, &in.SMTPPort, &in.SMTPUsername, &in.SMTPFrom,
			&in.SMTPPasswordCt, &in.SMTPPasswordL4,
			&in.WAPhoneNumberID, &in.WABusinessID,
			&in.WATokenCt, &in.WATokenL4, &in.WAVerifyCt, &in.WAVerifyL4,
			&in.UpdatedBy, &in.UpdatedAt)
	if err != nil {
		s.serverError(w, err)
		return
	}
	changed := []string{}
	if body.SMTPHost != nil {
		in.SMTPHost = *body.SMTPHost
		changed = append(changed, "smtp_host")
	}
	if body.SMTPPort != nil {
		in.SMTPPort = *body.SMTPPort
		changed = append(changed, "smtp_port")
	}
	if body.SMTPUsername != nil {
		in.SMTPUsername = *body.SMTPUsername
		changed = append(changed, "smtp_username")
	}
	if body.SMTPFrom != nil {
		in.SMTPFrom = *body.SMTPFrom
		changed = append(changed, "smtp_from")
	}
	if body.WAPhoneNumberID != nil {
		in.WAPhoneNumberID = *body.WAPhoneNumberID
		changed = append(changed, "whatsapp_phone_number_id")
	}
	if body.WABusinessID != nil {
		in.WABusinessID = *body.WABusinessID
		changed = append(changed, "whatsapp_business_account_id")
	}
	applySecret := func(sf secretField, ct, l4 *string) error {
		if sf.clear != nil && *sf.clear {
			*ct, *l4 = "", ""
			changed = append(changed, sf.kind+"_secret_cleared")
			return nil
		}
		if sf.value != nil {
			enc, err := s.encryptStoredSecret(sf.kind, *sf.value)
			if err != nil {
				return err
			}
			*ct, *l4 = enc, secretLast4(*sf.value)
			changed = append(changed, sf.kind+"_secret_changed")
		}
		return nil
	}
	if err := applySecret(secrets[0], &in.SMTPPasswordCt, &in.SMTPPasswordL4); err != nil {
		s.serverError(w, err)
		return
	}
	if err := applySecret(secrets[1], &in.WATokenCt, &in.WATokenL4); err != nil {
		s.serverError(w, err)
		return
	}
	if err := applySecret(secrets[2], &in.WAVerifyCt, &in.WAVerifyL4); err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.Exec(ctx,
		`UPDATE platform_settings SET smtp_host=$1, smtp_port=$2,
		   smtp_username=$3, smtp_from=$4, smtp_password_ciphertext=$5,
		   smtp_password_last4=$6, whatsapp_phone_number_id=$7,
		   whatsapp_business_account_id=$8,
		   whatsapp_access_token_ciphertext=$9,
		   whatsapp_access_token_last4=$10,
		   whatsapp_verify_token_ciphertext=$11,
		   whatsapp_verify_token_last4=$12,
		   updated_by=$13, updated_at=now() WHERE id = 1`,
		in.SMTPHost, in.SMTPPort, in.SMTPUsername, in.SMTPFrom,
		in.SMTPPasswordCt, in.SMTPPasswordL4, in.WAPhoneNumberID,
		in.WABusinessID, in.WATokenCt, in.WATokenL4,
		in.WAVerifyCt, in.WAVerifyL4, u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "integrations.update",
		"platform_settings", "1", map[string]any{"changed": changed}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	in.UpdatedBy = &u.ID
	in.UpdatedAt = time.Now()
	writeJSON(w, http.StatusOK, s.integrationsView(in))
}

type smtpTestBody struct {
	To string `json:"to"`
}

// testSMTP: POST /admin/integrations/smtp/test (super_admin).
func (s *server) testSMTP(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionIntegrationsManage) {
		return
	}
	var body smtpTestBody
	if !decodeStrict(w, r, &body, 4096, true) {
		return
	}
	to := strings.TrimSpace(body.To)
	if to == "" {
		to = u.Email
	}
	if !emailRe.MatchString(to) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	cfg, configured := s.effectiveMailerConfig(r.Context())
	if !configured {
		writeError(w, http.StatusBadRequest, "smtp_not_configured")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
	defer cancel()
	if err := sendMailWithConfig(ctx, cfg, to,
		"Tes SMTP AKSPEN RUSA",
		"Email pengujian dari konsol AKSPEN RUSA. Konfigurasi SMTP berfungsi."); err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{
			"ok": false, "error": "smtp_send_failed",
			"message": errorMessagesID["smtp_send_failed"],
		})
		return
	}
	_ = auditAdmin(r.Context(), s.pool, u.ID, "integrations.smtp_test",
		"platform_settings", "1", map[string]any{"to": to})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "to": to})
}

type whatsappTestBody struct {
	To           string `json:"to"`
	TemplateName string `json:"template_name"`
	LanguageCode string `json:"language_code"`
}

// testWhatsApp: POST /admin/integrations/whatsapp/test
// (super_admin) — sends a Meta Cloud API template message.
func (s *server) testWhatsApp(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionIntegrationsManage) {
		return
	}
	var body whatsappTestBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	to := strings.TrimSpace(body.To)
	tmpl := strings.TrimSpace(body.TemplateName)
	lang := strings.TrimSpace(body.LanguageCode)
	if lang == "" {
		lang = "id"
	}
	digits := 0
	for _, c := range to {
		if c >= '0' && c <= '9' {
			digits++
		}
	}
	if digits < 8 || digits > 15 || tmpl == "" || len(tmpl) > 128 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	phoneID, token := s.effectiveWhatsApp(r.Context())
	if phoneID == "" || token == "" {
		writeError(w, http.StatusBadRequest, "whatsapp_not_configured")
		return
	}
	payload, _ := json.Marshal(map[string]any{
		"messaging_product": "whatsapp",
		"to":                to,
		"type":              "template",
		"template": map[string]any{
			"name":     tmpl,
			"language": map[string]any{"code": lang},
		},
	})
	ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
	defer cancel()
	url := fmt.Sprintf("https://graph.facebook.com/v21.0/%s/messages", phoneID)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url,
		strings.NewReader(string(payload)))
	if err != nil {
		s.serverError(w, err)
		return
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{
			"ok": false, "error": "whatsapp_send_failed",
			"message": errorMessagesID["whatsapp_send_failed"]})
		return
	}
	defer resp.Body.Close()
	respBody, _ := io.ReadAll(io.LimitReader(resp.Body, 8192))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		var metaErr struct {
			Error struct {
				Message string `json:"message"`
				Code    int    `json:"code"`
			} `json:"error"`
		}
		_ = json.Unmarshal(respBody, &metaErr)
		writeJSON(w, http.StatusBadGateway, map[string]any{
			"ok": false, "error": "whatsapp_send_failed",
			"provider_status":  resp.StatusCode,
			"provider_message": metaErr.Error.Message,
			"provider_code":    metaErr.Error.Code,
		})
		return
	}
	_ = auditAdmin(r.Context(), s.pool, u.ID, "integrations.whatsapp_test",
		"platform_settings", "1", map[string]any{"template": tmpl})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

var errRateRange = errors.New("rate out of range")

// rateFieldRanges bounds each console rate (mirrors DB CHECKs).
var rateFieldRanges = map[string][2]int{
	"platform_fee_percent":         {0, 90},
	"checkin_reward_coins":         {0, 10000},
	"reading_reward_coins":         {0, 10000},
	"reading_daily_cap_coins":      {0, 100000},
	"referral_inviter_coins":       {0, 100000},
	"referral_invitee_coins":       {0, 100000},
	"streak_day7_bonus_coins":      {0, 100000},
	"streak_day30_bonus_coins":     {0, 100000},
	"unlock_default_cost_coins":    {1, 1000},
	"event_reward_max_coins":       {1, 100000},
	"fansart_author_share_percent": {0, 70},
}
