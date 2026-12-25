package app

// Staff console (Batch B, Maulana 2026-12-15): admin/super_admin
// accounts are CONSOLE-ONLY. They land on /admin after login
// (landing_path in every auth response + /me) and the ordinary-user
// surface — catalogue/detail/reader, library, marketplace,
// contracts, coins/check-in/purchase, author & role studios — is
// closed to them on the server (rejectStaff in server.go), not just
// hidden in the UI. Staff functions that live outside /admin stay
// reachable: marketplace dispute resolve, retainer batch, profile
// security settings, notifications, timezone.
//
// Console management added here: coin-package pricing, the platform
// fee rate (platform_settings, 000045), payment-gateway config
// (secret AES-256-GCM-encrypted at rest, masked on read, env always
// wins, applied at process start), a finance summary, user detail,
// and event deactivation. Revenue IDR and the order list are
// super_admin-only: /admin/coin-orders moved to the owner group in
// server.go and the dashboard strips every revenue/order field for
// employee admins (adminDashboardConsole).

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"net/http/httptest"
	"os"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"novelovia/backend/internal/coins"
	"novelovia/backend/internal/config"
)

// --- Console-only account shape -------------------------------------------

const staffLandingPath = "/admin"
const userLandingPath = "/"

// landingPathForRole is where the client must send the account right
// after login/refresh: staff to the console, everyone else home.
func landingPathForRole(role string) string {
	if role == "admin" || role == "super_admin" {
		return staffLandingPath
	}
	return userLandingPath
}

// classificationForUser is the reader/creator/staff grouping on
// user JSON (000059): staff first, then any creator role (the
// primary/display role may be a capability — editor, translator,
// illustrator, voice_over, partner — once presentSelfUser
// derives it, including reader accounts that took creator work),
// then the account_type chosen at registration, which also covers
// legacy rows whose backfill left it NULL.
func classificationForUser(u user) string {
	if isAdmin(u) {
		// Same labels classifyUser (admin list) and the client
		// classification type use: admin vs super_admin, not a
		// third "staff" value nothing else understands.
		return u.Role
	}
	switch u.Role {
	case "creator", "author", "editor", "translator", "illustrator", "voice_over", "partner":
		return "creator"
	}
	for _, r := range u.Roles {
		if r != "reader" {
			return "creator"
		}
	}
	if u.AccountType != nil &&
		(*u.AccountType == "reader" || *u.AccountType == "creator") {
		return *u.AccountType
	}
	return "reader"
}

// decorateUser fills the console-only flags on a user payload. Every
// user loaded by requireAuth/optionalAuth passes through here, so
// is_staff/console_only/landing_path are never stale defaults.
func decorateUser(u user) user {
	u.IsStaff = isAdmin(u)
	u.ConsoleOnly = u.IsStaff
	u.LandingPath = landingPathForRole(u.Role)
	u.Classification = classificationForUser(u)
	return u
}

// rejectStaff closes an ordinary-user surface to staff accounts.
// Anonymous requests pass (public catalogue); a staff token gets a
// machine-readable 403 pointing at the console.
func rejectStaff(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if u, ok := userFromContext(r.Context()); ok && isAdmin(u) {
			writeErrorFields(w, http.StatusForbidden, "staff_console_only",
				map[string]any{
					"is_staff": true, "console_only": true,
					"landing_path": staffLandingPath,
				})
			return
		}
		next.ServeHTTP(w, r)
	})
}

// adminDashboardConsole wraps adminDashboard (economy.go): the owner
// sees it unchanged; an employee admin gets the same operational
// counts with every revenue-IDR and order field removed — totals,
// the 14-day series, and recent_orders — plus revenue_visible=false
// so the UI can hide the cards instead of rendering zeroes.
func (s *server) adminDashboardConsole(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if isSuperAdmin(u) {
		s.adminDashboard(w, r)
		return
	}
	rec := httptest.NewRecorder()
	s.adminDashboard(rec, r)
	if rec.Code != http.StatusOK {
		for k, vs := range rec.Header() {
			for _, v := range vs {
				w.Header().Add(k, v)
			}
		}
		w.WriteHeader(rec.Code)
		_, _ = w.Write(rec.Body.Bytes())
		return
	}
	var body map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		s.serverError(w, err)
		return
	}
	stripDashboardRevenue(body)
	writeJSON(w, http.StatusOK, body)
}

// stripDashboardRevenue removes revenue/order data in place (pure,
// unit-tested).
func stripDashboardRevenue(body map[string]any) {
	if totals, ok := body["totals"].(map[string]any); ok {
		delete(totals, "orders_paid")
		delete(totals, "orders_paid_idr")
	}
	if series, ok := body["series_14d"].([]any); ok {
		for _, item := range series {
			if day, ok := item.(map[string]any); ok {
				delete(day, "orders_paid")
				delete(day, "revenue_idr")
			}
		}
	}
	delete(body, "recent_orders")
	body["revenue_visible"] = false
}

// --- Platform settings (fee) ----------------------------------------------

type platformSettings struct {
	FeePercent       int
	PaymentProvider  *string
	PaymentIsProd    *bool
	PaymentClientKey string
	SecretProvider   *string
	SecretCiphertext string
	SecretLast4      string
	UpdatedBy        *string
	UpdatedAt        time.Time
}

const platformSettingsCols = `platform_fee_percent, payment_provider,
	payment_is_production, payment_client_key, payment_secret_provider,
	payment_secret_ciphertext, payment_secret_last4, updated_by::text,
	updated_at`

func scanPlatformSettings(row pgx.Row) (platformSettings, error) {
	var st platformSettings
	err := row.Scan(&st.FeePercent, &st.PaymentProvider, &st.PaymentIsProd,
		&st.PaymentClientKey, &st.SecretProvider, &st.SecretCiphertext,
		&st.SecretLast4, &st.UpdatedBy, &st.UpdatedAt)
	return st, err
}

func (s *server) loadPlatformSettings(ctx context.Context) (platformSettings, error) {
	return scanPlatformSettings(s.pool.QueryRow(ctx,
		`SELECT `+platformSettingsCols+` FROM platform_settings WHERE id = 1`))
}

// currentPlatformFeePercent is the fee for NEW agreements. Any read
// failure (settings row/table not migrated yet) falls back to the
// compiled-in default rather than breaking contract creation.
func (s *server) currentPlatformFeePercent(ctx context.Context) int {
	st, err := s.loadPlatformSettings(ctx)
	if err != nil || st.FeePercent < 0 || st.FeePercent > 90 {
		return defaultPlatformFeePercent
	}
	return st.FeePercent
}

// feePercentTx is currentPlatformFeePercent inside a database/sql
// transaction (cover/audiobook contract creation), so the snapshot
// reads the same committed settings the insert commits with.
func feePercentTx(ctx context.Context, tx *sql.Tx) int {
	var fee int
	err := tx.QueryRowContext(ctx,
		`SELECT CASE WHEN to_regclass('platform_settings') IS NULL
		             THEN $1
		             ELSE COALESCE((SELECT platform_fee_percent
		                              FROM platform_settings WHERE id = 1), $1)
		        END`, defaultPlatformFeePercent).Scan(&fee)
	if err != nil || fee < 0 || fee > 90 {
		return defaultPlatformFeePercent
	}
	return fee
}

// getPlatformSettings: GET /admin/rates (admin + super_admin; rates
// are not secret). All coin rates are console-managed (000047) and
// read live by check-in/reading/referral/streak/unlock-default/
// event-cap paths — a PATCH applies to the next grant, no restart.
func (s *server) getPlatformSettings(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionPlatformSettingsRead) {
		return
	}
	rates := s.loadCoinRates(r.Context())
	st, err := s.loadPlatformSettings(r.Context())
	var updatedBy *string
	var updatedAt time.Time
	if err == nil {
		updatedBy, updatedAt = st.UpdatedBy, st.UpdatedAt
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"rates":                rates,
		"platform_fee_percent": rates.PlatformFeePercent,
		"applies_to": "kontrak baru dan split unlock tanpa kontrak " +
			"(fee); grant berikutnya (check-in/reading/referral/streak); " +
			"bab terkunci baru tanpa harga eksplisit (unlock default); " +
			"event baru (cap reward). Kontrak berjalan memakai snapshot fee-nya",
		"applies_immediately": true,
		"updated_by":          updatedBy,
		"updated_at":          updatedAt,
	})
}

type patchPlatformSettingsBody struct {
	PlatformFeePercent        *int  `json:"platform_fee_percent"`
	UnlockCostCoins           *int  `json:"unlock_cost_coins"`
	UnlockDefaultCost         *int  `json:"unlock_default_cost_coins"`
	CheckinRewardCoins        *int  `json:"checkin_reward_coins"`
	ReadingRewardCoins        *int  `json:"reading_reward_coins"`
	ReadingDailyCapCoins      *int  `json:"reading_daily_cap_coins"`
	ReferralInviterCoins      *int  `json:"referral_inviter_coins"`
	ReferralInviteeCoins      *int  `json:"referral_invitee_coins"`
	StreakDay7BonusCoins      *int  `json:"streak_day7_bonus_coins"`
	StreakDay30Bonus          *int  `json:"streak_day30_bonus_coins"`
	EventRewardMaxCoins       *int  `json:"event_reward_max_coins"`
	FansartAuthorSharePercent *int  `json:"fansart_author_share_percent"`
	CheckinEnabled            *bool `json:"checkin_enabled"`
	ReferralEnabled           *bool `json:"referral_enabled"`
	StreakEnabled             *bool `json:"streak_enabled"`
}

// patchPlatformSettings: PATCH /admin/rates (super_admin only —
// rates are money policy). Partial: only sent fields change.
func (s *server) patchPlatformSettings(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionPlatformSettingsManage) {
		return
	}
	var body patchPlatformSettingsBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	if body.UnlockDefaultCost == nil {
		body.UnlockDefaultCost = body.UnlockCostCoins
	}
	fields := map[string]*int{
		"platform_fee_percent":         body.PlatformFeePercent,
		"checkin_reward_coins":         body.CheckinRewardCoins,
		"reading_reward_coins":         body.ReadingRewardCoins,
		"reading_daily_cap_coins":      body.ReadingDailyCapCoins,
		"referral_inviter_coins":       body.ReferralInviterCoins,
		"referral_invitee_coins":       body.ReferralInviteeCoins,
		"streak_day7_bonus_coins":      body.StreakDay7BonusCoins,
		"streak_day30_bonus_coins":     body.StreakDay30Bonus,
		"unlock_default_cost_coins":    body.UnlockDefaultCost,
		"event_reward_max_coins":       body.EventRewardMaxCoins,
		"fansart_author_share_percent": body.FansartAuthorSharePercent,
	}
	changed := map[string]any{}
	for name, v := range fields {
		if v == nil {
			continue
		}
		rng := rateFieldRanges[name]
		if *v < rng[0] || *v > rng[1] {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
		changed[name] = *v
	}
	boolFields := map[string]*bool{
		"checkin_enabled":  body.CheckinEnabled,
		"referral_enabled": body.ReferralEnabled,
		"streak_enabled":   body.StreakEnabled,
	}
	for name, v := range boolFields {
		if v != nil {
			changed[name] = *v
		}
	}
	if len(changed) == 0 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	// Lock the singleton, then update only the sent columns. Column
	// names come from the fixed fields map above, never the client.
	var lockID int
	if err := tx.QueryRow(ctx,
		`SELECT id FROM platform_settings WHERE id = 1 FOR UPDATE`).Scan(&lockID); err != nil {
		s.serverError(w, err)
		return
	}
	for name, v := range fields {
		if v == nil {
			continue
		}
		if _, err := tx.Exec(ctx,
			`UPDATE platform_settings SET `+name+` = $1 WHERE id = 1`, *v); err != nil {
			s.serverError(w, err)
			return
		}
	}
	for name, v := range boolFields {
		if v == nil {
			continue
		}
		if _, err := tx.Exec(ctx,
			`UPDATE platform_settings SET `+name+` = $1 WHERE id = 1`, *v); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if _, err := tx.Exec(ctx,
		`UPDATE platform_settings SET updated_by = $1, updated_at = now()
		  WHERE id = 1`, u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "platform_settings.rates_change",
		"platform_settings", "1", changed); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	rates := s.loadCoinRates(ctx)
	writeJSON(w, http.StatusOK, map[string]any{
		"rates":                rates,
		"platform_fee_percent": rates.PlatformFeePercent,
		"applies_immediately":  true,
	})
}

// --- Coin package pricing ---------------------------------------------------

// adminCoinPackage is the console shape. Coins is the BASE amount
// and BonusCoins the bonus part; the buyer receives Coins+BonusCoins
// (coin_packages.coins stores that total, see 000045). Active is
// the frontend field name; IsActive mirrors it.
type adminCoinPackage struct {
	ID         string    `json:"id"`
	Code       string    `json:"code"`
	NameID     string    `json:"name_id"`
	NameEN     string    `json:"name_en"`
	Coins      int       `json:"coins"`
	BonusCoins int       `json:"bonus_coins"`
	TotalCoins int       `json:"total_coins"`
	PriceIDR   int64     `json:"price_idr"`
	Currency   string    `json:"currency"`
	IsActive   bool      `json:"is_active"`
	Active     bool      `json:"active"`
	SortOrder  int       `json:"sort_order"`
	CreatedAt  time.Time `json:"created_at"`
	UpdatedAt  time.Time `json:"updated_at"`
}

const adminCoinPackageCols = `id::text, code, name_id, name_en, coins,
	bonus_coins, price_idr, currency, is_active, sort_order,
	created_at, updated_at`

func scanAdminCoinPackage(row pgx.Row) (adminCoinPackage, error) {
	var p adminCoinPackage
	var total int
	err := row.Scan(&p.ID, &p.Code, &p.NameID, &p.NameEN, &total,
		&p.BonusCoins, &p.PriceIDR, &p.Currency, &p.IsActive,
		&p.SortOrder, &p.CreatedAt, &p.UpdatedAt)
	p.TotalCoins = total
	p.Coins = total - p.BonusCoins
	p.Active = p.IsActive
	return p, err
}

var coinPackageCodeRe = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{1,63}$`)

func validCoinPackage(p adminCoinPackage) bool {
	return coinPackageCodeRe.MatchString(p.Code) &&
		utf8.RuneCountInString(p.NameID) >= 1 &&
		utf8.RuneCountInString(p.NameID) <= 120 &&
		utf8.RuneCountInString(p.NameEN) >= 1 &&
		utf8.RuneCountInString(p.NameEN) <= 120 &&
		p.Coins >= 1 && p.Coins <= 1_000_000 &&
		p.BonusCoins >= 0 && p.BonusCoins <= 1_000_000 &&
		p.PriceIDR >= 100 && p.PriceIDR <= 100_000_000 &&
		p.SortOrder >= -1000 && p.SortOrder <= 1000
}

// listAdminCoinPackages: GET /admin/coin-packages (admin +
// super_admin, inactive included — the public list stays active-only).
func (s *server) listAdminCoinPackages(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionCoinPackagesRead) {
		return
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT `+adminCoinPackageCols+` FROM coin_packages
		  ORDER BY sort_order ASC, price_idr ASC, code ASC`)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	packages := []adminCoinPackage{}
	for rows.Next() {
		p, err := scanAdminCoinPackage(rows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		packages = append(packages, p)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"packages": packages})
}

type coinPackageBody struct {
	Code       *string `json:"code"`
	NameID     *string `json:"name_id"`
	NameEN     *string `json:"name_en"`
	Coins      *int    `json:"coins"`
	BonusCoins *int    `json:"bonus_coins"`
	PriceIDR   *int64  `json:"price_idr"`
	IsActive   *bool   `json:"is_active"`
	// Active is the frontend console's field name for is_active.
	Active    *bool `json:"active"`
	SortOrder *int  `json:"sort_order"`
}

func (b coinPackageBody) applyTo(p *adminCoinPackage) {
	if b.Code != nil {
		p.Code = strings.ToLower(strings.TrimSpace(*b.Code))
	}
	if b.NameID != nil {
		p.NameID = strings.TrimSpace(*b.NameID)
	}
	if b.NameEN != nil {
		p.NameEN = strings.TrimSpace(*b.NameEN)
	}
	if b.Coins != nil {
		p.Coins = *b.Coins
	}
	if b.BonusCoins != nil {
		p.BonusCoins = *b.BonusCoins
	}
	if b.PriceIDR != nil {
		p.PriceIDR = *b.PriceIDR
	}
	if b.IsActive != nil {
		p.IsActive = *b.IsActive
	}
	if b.Active != nil {
		p.IsActive = *b.Active
	}
	p.Active = p.IsActive
	if b.SortOrder != nil {
		p.SortOrder = *b.SortOrder
	}
}

// createAdminCoinPackage: POST /admin/coin-packages (super_admin
// only — pricing is money policy). Orders snapshot coins/price, so
// repricing never rewrites history.
func (s *server) createAdminCoinPackage(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionCoinPackagesManage) {
		return
	}
	var body coinPackageBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	p := adminCoinPackage{IsActive: true}
	body.applyTo(&p)
	total := p.Coins + p.BonusCoins
	if p.Code == "" && total > 0 {
		// Frontend pricing form sends no code/name: derive a
		// unique code from the total + a time suffix.
		p.Code = "coins-" + itoa(total) + "-" +
			itoa(int(time.Now().UnixNano()%1000000))
	}
	if p.NameID == "" && total > 0 {
		p.NameID = itoa(total) + " Koin"
	}
	if p.NameEN == "" {
		if total > 0 && body.NameID == nil {
			p.NameEN = itoa(total) + " Coins"
		} else {
			p.NameEN = p.NameID
		}
	}
	if !validCoinPackage(p) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	created, err := scanAdminCoinPackage(tx.QueryRow(ctx,
		`INSERT INTO coin_packages
		   (code, name_id, name_en, coins, bonus_coins, price_idr,
		    is_active, sort_order)
		 VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
		 RETURNING `+adminCoinPackageCols,
		p.Code, p.NameID, p.NameEN, p.Coins+p.BonusCoins, p.BonusCoins,
		p.PriceIDR, p.IsActive, p.SortOrder))
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			writeError(w, http.StatusConflict, "package_code_taken")
			return
		}
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "coin_package.create",
		"coin_package", created.ID, map[string]any{
			"code": created.Code, "coins": created.TotalCoins,
			"bonus_coins": created.BonusCoins,
			"price_idr":   created.PriceIDR,
		}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"package": created})
}

// patchAdminCoinPackage: PATCH /admin/coin-packages/{id}
// (super_admin only). Code is immutable after creation (orders and
// support references key off it); sending a different code is a 400.
func (s *server) patchAdminCoinPackage(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionCoinPackagesManage) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "package_not_found")
		return
	}
	var body coinPackageBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	p, err := scanAdminCoinPackage(tx.QueryRow(ctx,
		`SELECT `+adminCoinPackageCols+` FROM coin_packages
		  WHERE id = $1 FOR UPDATE`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "package_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	oldCoins, oldPrice := p.TotalCoins, p.PriceIDR
	if body.Code != nil &&
		strings.ToLower(strings.TrimSpace(*body.Code)) != p.Code {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	body.Code = nil
	body.applyTo(&p)
	if !validCoinPackage(p) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	updated, err := scanAdminCoinPackage(tx.QueryRow(ctx,
		`UPDATE coin_packages SET name_id=$2, name_en=$3, coins=$4,
		   bonus_coins=$5, price_idr=$6, is_active=$7, sort_order=$8,
		   updated_at=now()
		  WHERE id=$1 RETURNING `+adminCoinPackageCols,
		id, p.NameID, p.NameEN, p.Coins+p.BonusCoins, p.BonusCoins,
		p.PriceIDR, p.IsActive, p.SortOrder))
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "coin_package.update",
		"coin_package", id, map[string]any{
			"code":       updated.Code,
			"coins_from": oldCoins, "coins_to": updated.TotalCoins,
			"price_idr_from": oldPrice, "price_idr_to": updated.PriceIDR,
			"is_active": updated.IsActive,
		}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"package": updated})
}

// deleteAdminCoinPackage: DELETE /admin/coin-packages/{id}
// (super_admin only) deactivates instead of deleting: past orders
// keep their package reference and snapshot.
func (s *server) deleteAdminCoinPackage(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionCoinPackagesManage) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "package_not_found")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var code string
	err = tx.QueryRow(ctx,
		`UPDATE coin_packages SET is_active = false, updated_at = now()
		  WHERE id = $1 RETURNING code`, id).Scan(&code)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "package_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "coin_package.deactivate",
		"coin_package", id, map[string]any{"code": code}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// --- Payment gateway config -------------------------------------------------

// configEncryptionKey resolves PLATFORM_CONFIG_ENCRYPTION_KEY: the
// loaded config first, the live environment as fallback (so rotating
// the env var + restart is the whole procedure). Empty/short means
// secret storage is refused — fail closed, never plaintext.
func (s *server) configEncryptionKey() string {
	if len(s.cfg.ConfigEncryptionKey) >= 32 {
		return s.cfg.ConfigEncryptionKey
	}
	if v := strings.TrimSpace(os.Getenv("PLATFORM_CONFIG_ENCRYPTION_KEY")); len(v) >= 32 {
		return v
	}
	return ""
}

func paymentSecretAAD(provider string) []byte {
	return []byte("novelovia:payment-secret:v1:" + provider)
}

// encryptPaymentSecret AES-256-GCM-encrypts a gateway secret. The
// stored form is base64(nonce || ciphertext); the key is
// SHA-256(PLATFORM_CONFIG_ENCRYPTION_KEY) and never touches the DB.
func encryptPaymentSecret(key, provider, secret string) (string, error) {
	sum := sha256.Sum256([]byte(key))
	block, err := aes.NewCipher(sum[:])
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return "", err
	}
	sealed := gcm.Seal(nonce, nonce, []byte(secret), paymentSecretAAD(provider))
	return base64.StdEncoding.EncodeToString(sealed), nil
}

func decryptPaymentSecret(key, provider, stored string) (string, error) {
	raw, err := base64.StdEncoding.DecodeString(stored)
	if err != nil {
		return "", err
	}
	sum := sha256.Sum256([]byte(key))
	block, err := aes.NewCipher(sum[:])
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	if len(raw) < gcm.NonceSize() {
		return "", errors.New("payment secret ciphertext too short")
	}
	plain, err := gcm.Open(nil, raw[:gcm.NonceSize()],
		raw[gcm.NonceSize():], paymentSecretAAD(provider))
	if err != nil {
		return "", err
	}
	return string(plain), nil
}

// maskedSecret is the only secret shape any response may carry.
func maskedSecret(last4 string) string {
	if last4 == "" {
		return ""
	}
	return "••••" + last4
}

func secretLast4(secret string) string {
	r := []rune(secret)
	if len(r) <= 4 {
		return string(r)
	}
	return string(r[len(r)-4:])
}

// applyStoredPaymentConfig fills payment fields the environment left
// unset from the console-staged row, at process start (app.New).
// Environment always wins, field by field; a missing table/row or an
// undecryptable secret leaves cfg untouched (logged, never fatal —
// checkout then fails loudly as not-configured, as before).
func applyStoredPaymentConfig(pool *pgxpool.Pool, cfg config.Config) config.Config {
	if pool == nil {
		return cfg
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	st, err := scanPlatformSettings(pool.QueryRow(ctx,
		`SELECT `+platformSettingsCols+` FROM platform_settings WHERE id = 1`))
	if err != nil {
		return cfg
	}
	if !cfg.PaymentProviderFromEnv && st.PaymentProvider != nil {
		// An env gateway key implies its provider: a staged
		// provider that contradicts it does not win (env utama).
		envImplies := ""
		if cfg.MidtransServerKey != "" {
			envImplies = "midtrans"
		} else if cfg.XenditSecretKey != "" {
			envImplies = "xendit"
		}
		if envImplies == "" || *st.PaymentProvider == envImplies {
			cfg.PaymentProvider = *st.PaymentProvider
		}
	}
	if !cfg.MidtransIsProductionFromEnv && st.PaymentIsProd != nil {
		cfg.MidtransIsProduction = *st.PaymentIsProd
	}
	if cfg.MidtransClientKey == "" && st.PaymentClientKey != "" {
		cfg.MidtransClientKey = st.PaymentClientKey
	}
	if st.SecretCiphertext != "" && st.SecretProvider != nil {
		key := cfg.ConfigEncryptionKey
		if len(key) < 32 {
			key = strings.TrimSpace(os.Getenv("PLATFORM_CONFIG_ENCRYPTION_KEY"))
		}
		already := (st.SecretProvider != nil && *st.SecretProvider == "midtrans" &&
			cfg.MidtransServerKey != "") ||
			(*st.SecretProvider == "xendit" && cfg.XenditSecretKey != "")
		if !already {
			if len(key) < 32 {
				log.Printf("novelovia: stored payment secret ignored: " +
					"PLATFORM_CONFIG_ENCRYPTION_KEY unset/short")
			} else if secret, err := decryptPaymentSecret(
				key, *st.SecretProvider, st.SecretCiphertext); err != nil {
				log.Printf("novelovia: stored payment secret ignored: decrypt failed")
			} else if *st.SecretProvider == "midtrans" {
				cfg.MidtransServerKey = secret
			} else {
				cfg.XenditSecretKey = secret
			}
		}
	}
	return cfg
}

// paymentConfigView renders effective (boot) vs stored (console)
// config. Secrets appear only masked, with their source.
func (s *server) paymentConfigView(st platformSettings) map[string]any {
	effectiveSecret, effectiveLast4 := "", ""
	switch s.cfg.PaymentProvider {
	case "midtrans":
		effectiveSecret = s.cfg.MidtransServerKey
	case "xendit":
		effectiveSecret = s.cfg.XenditSecretKey
	}
	if effectiveSecret != "" {
		effectiveLast4 = secretLast4(effectiveSecret)
	}
	secretSource := "none"
	if effectiveSecret != "" {
		// Boot applied env first, then stored: if the effective
		// last4 matches the stored hint and no env key exists for
		// that provider, it came from the console row.
		envKey := ""
		switch s.cfg.PaymentProvider {
		case "midtrans":
			envKey = strings.TrimSpace(os.Getenv("MIDTRANS_SERVER_KEY"))
		case "xendit":
			envKey = strings.TrimSpace(os.Getenv("XENDIT_SECRET_KEY"))
		}
		if envKey != "" {
			secretSource = "env"
		} else {
			secretSource = "stored"
		}
	}
	envOverrides := []string{}
	if s.cfg.PaymentProviderFromEnv {
		envOverrides = append(envOverrides, "provider")
	}
	if s.cfg.MidtransIsProductionFromEnv {
		envOverrides = append(envOverrides, "is_production")
	}
	if strings.TrimSpace(os.Getenv("MIDTRANS_CLIENT_KEY")) != "" {
		envOverrides = append(envOverrides, "client_key")
	}
	if strings.TrimSpace(os.Getenv("MIDTRANS_SERVER_KEY")) != "" ||
		strings.TrimSpace(os.Getenv("XENDIT_SECRET_KEY")) != "" {
		envOverrides = append(envOverrides, "secret_key")
	}
	// requires_restart: a stored value that differs from the
	// effective one AND is not shadowed by env will apply at the
	// next process start.
	requiresRestart := false
	if !s.cfg.PaymentProviderFromEnv && st.PaymentProvider != nil &&
		*st.PaymentProvider != s.cfg.PaymentProvider {
		requiresRestart = true
	}
	if !s.cfg.MidtransIsProductionFromEnv && st.PaymentIsProd != nil &&
		*st.PaymentIsProd != s.cfg.MidtransIsProduction {
		requiresRestart = true
	}
	if st.PaymentClientKey != "" &&
		st.PaymentClientKey != s.cfg.MidtransClientKey &&
		strings.TrimSpace(os.Getenv("MIDTRANS_CLIENT_KEY")) == "" {
		requiresRestart = true
	}
	if st.SecretCiphertext != "" && st.SecretLast4 != effectiveLast4 &&
		secretSource != "env" {
		requiresRestart = true
	}
	storedProvider := ""
	if st.PaymentProvider != nil {
		storedProvider = *st.PaymentProvider
	}
	mode := "sandbox"
	if s.cfg.PaymentProvider == "xendit" ||
		(s.cfg.PaymentProvider == "midtrans" && s.cfg.MidtransIsProduction) {
		mode = "live"
	}
	return map[string]any{
		"provider":              s.cfg.PaymentProvider,
		"mode":                  mode,
		"is_production":         s.cfg.MidtransIsProduction,
		"client_key":            s.cfg.MidtransClientKey,
		"secret_configured":     effectiveSecret != "",
		"server_key_configured": effectiveSecret != "",
		"secret_masked":         maskedSecret(effectiveLast4),
		"server_key_masked":     maskedSecret(effectiveLast4),
		"secret_source":         secretSource,
		"encryption_configured": s.configEncryptionKey() != "",
		"env_overrides":         envOverrides,
		"requires_restart":      requiresRestart,
		"stored": map[string]any{
			"provider":          storedProvider,
			"is_production":     st.PaymentIsProd,
			"client_key":        st.PaymentClientKey,
			"secret_configured": st.SecretCiphertext != "",
			"secret_masked":     maskedSecret(st.SecretLast4),
			"secret_provider":   st.SecretProvider,
		},
		"updated_by": st.UpdatedBy,
		"updated_at": st.UpdatedAt,
	}
}

// getPaymentConfig: GET /admin/payment-config (super_admin only —
// even the masked secret hint is owner-only).
func (s *server) getPaymentConfig(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionPaymentConfigManage) {
		return
	}
	st, err := s.loadPlatformSettings(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, s.paymentConfigView(st))
}

type patchPaymentConfigBody struct {
	Provider     *string `json:"provider"`
	IsProduction *bool   `json:"is_production"`
	// Mode is the frontend field: "sandbox" | "live".
	Mode      *string `json:"mode"`
	ClientKey *string `json:"client_key"`
	// SecretKey (alias server_key) is write-only: accepted here,
	// stored encrypted, never returned (only masked).
	// ClearSecret removes it.
	SecretKey   *string `json:"secret_key"`
	ServerKey   *string `json:"server_key"`
	ClearSecret *bool   `json:"clear_secret"`
}

// patchPaymentConfig: PATCH /admin/payment-config (super_admin
// only). Stages config in platform_settings; env vars keep winning
// and staged values apply at next process start (requires_restart
// in the response says so plainly). The audit row never contains
// the secret or its ciphertext.
func (s *server) patchPaymentConfig(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionPaymentConfigManage) {
		return
	}
	var body patchPaymentConfigBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	if body.Provider != nil {
		p := strings.ToLower(strings.TrimSpace(*body.Provider))
		if p != "sandbox" && p != "midtrans" && p != "xendit" {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
		body.Provider = &p
	}
	if body.ClientKey != nil {
		ck := strings.TrimSpace(*body.ClientKey)
		if len(ck) > 200 || strings.ContainsAny(ck, " \t\r\n") {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
		body.ClientKey = &ck
	}
	if body.Mode != nil {
		switch strings.ToLower(strings.TrimSpace(*body.Mode)) {
		case "live", "production":
			prod := true
			body.IsProduction = &prod
		case "sandbox":
			prod := false
			body.IsProduction = &prod
		default:
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
	}
	if body.SecretKey == nil {
		body.SecretKey = body.ServerKey
	}
	clearSecret := body.ClearSecret != nil && *body.ClearSecret
	if body.SecretKey != nil && clearSecret {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	secret := ""
	if body.SecretKey != nil {
		secret = strings.TrimSpace(*body.SecretKey)
		if len(secret) < 8 || len(secret) > 500 ||
			strings.ContainsAny(secret, " \t\r\n") {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
		if s.configEncryptionKey() == "" {
			writeError(w, http.StatusBadRequest,
				"config_encryption_not_configured")
			return
		}
	}

	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	st, err := scanPlatformSettings(tx.QueryRow(ctx,
		`SELECT `+platformSettingsCols+` FROM platform_settings
		  WHERE id = 1 FOR UPDATE`))
	if err != nil {
		s.serverError(w, err)
		return
	}
	if body.Provider != nil {
		st.PaymentProvider = body.Provider
	}
	if body.IsProduction != nil {
		st.PaymentIsProd = body.IsProduction
	}
	if body.ClientKey != nil {
		st.PaymentClientKey = *body.ClientKey
	}
	secretChanged := false
	if clearSecret {
		st.SecretProvider, st.SecretCiphertext, st.SecretLast4 = nil, "", ""
		secretChanged = true
	}
	if secret != "" {
		provider := ""
		if st.PaymentProvider != nil {
			provider = *st.PaymentProvider
		}
		if provider != "midtrans" && provider != "xendit" {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
		ciphertext, err := encryptPaymentSecret(
			s.configEncryptionKey(), provider, secret)
		if err != nil {
			s.serverError(w, err)
			return
		}
		st.SecretProvider = &provider
		st.SecretCiphertext = ciphertext
		st.SecretLast4 = secretLast4(secret)
		secretChanged = true
	}
	if _, err := tx.Exec(ctx,
		`UPDATE platform_settings SET payment_provider=$1,
		   payment_is_production=$2, payment_client_key=$3,
		   payment_secret_provider=$4, payment_secret_ciphertext=$5,
		   payment_secret_last4=$6, updated_by=$7, updated_at=now()
		  WHERE id = 1`,
		st.PaymentProvider, st.PaymentIsProd, st.PaymentClientKey,
		st.SecretProvider, st.SecretCiphertext, st.SecretLast4, u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	storedProvider := ""
	if st.PaymentProvider != nil {
		storedProvider = *st.PaymentProvider
	}
	if err := auditAdminTx(ctx, tx, u.ID, "payment_config.update",
		"platform_settings", "1", map[string]any{
			"provider": storedProvider, "secret_changed": secretChanged,
			"secret_cleared": clearSecret,
		}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	st.UpdatedBy = &u.ID
	st.UpdatedAt = time.Now()
	writeJSON(w, http.StatusOK, s.paymentConfigView(st))
}

// --- Finance (super_admin only) ---------------------------------------------

// adminFinance: GET /admin/finance — revenue IDR, order aggregates,
// platform-fee coins, circulation. Owner-only: an employee admin
// gets 403 here and a revenue-stripped dashboard.
func (s *server) adminFinance(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionFinanceRead) {
		return
	}
	ctx := r.Context()
	var f struct {
		RevenuePaidIDR     int64 `json:"revenue_paid_idr"`
		Revenue30dIDR      int64 `json:"revenue_30d_idr"`
		RefundedIDR        int64 `json:"refunded_idr"`
		OrdersPaid         int64 `json:"orders_paid"`
		OrdersPending      int64 `json:"orders_pending"`
		OrdersFailed       int64 `json:"orders_failed"`
		OrdersExpired      int64 `json:"orders_expired"`
		OrdersRefunded     int64 `json:"orders_refunded"`
		CoinsSold          int64 `json:"coins_sold"`
		PlatformFeeCoins   int64 `json:"platform_fee_coins"`
		PlatformBalance    int64 `json:"platform_balance_coins"`
		CoinsInCirculation int64 `json:"coins_in_circulation"`
		// Frontend aliases + paid/free circulation split (000044).
		RevenueIDR  int64 `json:"revenue_idr"`
		Refunds     int64 `json:"refunds"`
		PaidBalance int64 `json:"paid_balance"`
		FreeBalance int64 `json:"free_balance"`
	}
	err := s.pool.QueryRow(ctx,
		`SELECT
		   (SELECT COALESCE(SUM(price_idr),0) FROM coin_orders
		     WHERE status = 'paid'),
		   (SELECT COALESCE(SUM(price_idr),0) FROM coin_orders
		     WHERE status = 'paid' AND paid_at >= now() - interval '30 days'),
		   (SELECT COALESCE(SUM(price_idr),0) FROM coin_orders
		     WHERE status = 'refunded'),
		   (SELECT COUNT(*) FROM coin_orders WHERE status = 'paid'),
		   (SELECT COUNT(*) FROM coin_orders WHERE status = 'pending'),
		   (SELECT COUNT(*) FROM coin_orders WHERE status = 'failed'),
		   (SELECT COUNT(*) FROM coin_orders WHERE status = 'expired'),
		   (SELECT COUNT(*) FROM coin_orders WHERE status = 'refunded'),
		   (SELECT COALESCE(SUM(coins),0) FROM coin_orders
		     WHERE status = 'paid'),
		   (SELECT COALESCE(SUM(amount),0) FROM coin_ledger
		     WHERE kind = 'platform_fee'),
		   COALESCE((SELECT balance FROM coin_balances
		              WHERE user_id = $1), 0),
		   (SELECT COALESCE(SUM(balance),0) FROM coin_balances
		     WHERE user_id <> $1),
		   (SELECT COALESCE(SUM(paid_balance),0) FROM coin_balances
		     WHERE user_id <> $1),
		   (SELECT COALESCE(SUM(free_balance),0) FROM coin_balances
		     WHERE user_id <> $1)`, coins.PlatformUserID).
		Scan(&f.RevenuePaidIDR, &f.Revenue30dIDR, &f.RefundedIDR,
			&f.OrdersPaid, &f.OrdersPending, &f.OrdersFailed,
			&f.OrdersExpired, &f.OrdersRefunded, &f.CoinsSold,
			&f.PlatformFeeCoins, &f.PlatformBalance, &f.CoinsInCirculation,
			&f.PaidBalance, &f.FreeBalance)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		s.serverError(w, err)
		return
	}
	f.RevenueIDR = f.RevenuePaidIDR
	f.Refunds = f.OrdersRefunded
	writeJSON(w, http.StatusOK, map[string]any{"finance": f})
}

// --- User detail ------------------------------------------------------------

// adminUserDetail: GET /admin/users/{id} — the list row plus
// suspension, verification, coin balance, novel/chapter counts, and
// the anti-abuse device panel Maulana asked for (2026-12-15):
// stored signals, accounts sharing a device/IP, login sessions, and
// open flags. Honest privacy limit: raw IP / user-agent / device
// fingerprint are NEVER stored (migration 000048) — only SHA-256
// hashes — so the panel shows a short hash prefix, first/last seen,
// country (CDN header only), and VPN/adblock suspicion. There is no
// raw IP to show and none is invented. Viewing the panel is
// audit-logged (user.detail_view) because it exposes device signals.
func (s *server) adminUserDetail(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionUsersList) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "user_not_found")
		return
	}
	ctx := r.Context()
	var usr adminUser
	var suspendedAt, verifiedAt, deletedAt *time.Time
	var suspendReason string
	var coinBalance, paidBalance, freeBalance int64
	var novelsCount, chaptersCount, publishedChapters int64
	err := s.pool.QueryRow(ctx,
		`SELECT `+adminUserCols+`, u.suspended_at, u.suspend_reason,
		        u.email_verified_at, u.deleted_at,
		        COALESCE((SELECT balance FROM coin_balances
		                   WHERE user_id = u.id), 0),
		        COALESCE((SELECT paid_balance FROM coin_balances
		                   WHERE user_id = u.id), 0),
		        COALESCE((SELECT free_balance FROM coin_balances
		                   WHERE user_id = u.id), 0),
		        (SELECT COUNT(*) FROM novels WHERE author_id = u.id),
		        (SELECT COUNT(*) FROM chapters c
		           JOIN novels n ON n.id = c.novel_id
		          WHERE n.author_id = u.id),
		        (SELECT COUNT(*) FROM chapters c
		           JOIN novels n ON n.id = c.novel_id
		          WHERE n.author_id = u.id AND c.is_published)
		   FROM users u WHERE u.id = $1 AND u.id <> $2`,
		id, coins.PlatformUserID).
		Scan(&usr.ID, &usr.DisplayName, &usr.FullName, &usr.AccountType,
			&usr.Email, &usr.Role,
			&usr.Capabilities, &usr.CreatedAt, &suspendedAt, &suspendReason,
			&verifiedAt, &deletedAt, &coinBalance, &paidBalance, &freeBalance,
			&novelsCount, &chaptersCount, &publishedChapters)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "user_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	finalizeAdminUser(&usr)

	signals, err := s.adminUserSignals(ctx, id)
	if err != nil {
		s.serverError(w, err)
		return
	}
	related, err := s.adminUserRelatedAccounts(ctx, id)
	if err != nil {
		s.serverError(w, err)
		return
	}
	sessions, activeSessions, lastSessionAt, err := s.adminUserSessions(ctx, id)
	if err != nil {
		s.serverError(w, err)
		return
	}
	flags, err := s.adminUserFlags(ctx, id)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdmin(ctx, s.pool, u.ID, "user.detail_view", "user", id,
		map[string]any{"signals": len(signals),
			"related_accounts": len(related)}); err != nil {
		s.serverError(w, err)
		return
	}
	detail := map[string]any{
		"id": usr.ID, "display_name": usr.DisplayName,
		"full_name": usr.FullName, "account_type": usr.AccountType,
		"email": usr.Email,
		"role": usr.Role, "roles": usr.Roles,
		"stored_role":    usr.StoredRole,
		"classification": usr.Classification,
		"capabilities": usr.Capabilities,
		"created_at":   usr.CreatedAt, "suspended_at": suspendedAt,
		"suspend_reason": suspendReason, "email_verified": verifiedAt != nil,
		"email_verified_at": verifiedAt, "deleted_at": deletedAt,
		"coin_balance": coinBalance, "paid_balance": paidBalance,
		"free_balance": freeBalance, "novels_count": novelsCount,
		"chapters_count":           chaptersCount,
		"published_chapters_count": publishedChapters,
		"is_staff":                 usr.StoredRole == "admin" || usr.StoredRole == "super_admin",
		"signals":                  signals,
		"device_detail":            s.userDeviceDetail(ctx, id),
		"related_accounts":         related,
		"sessions":                 sessions,
		"active_sessions":          activeSessions,
		"last_session_at":          lastSessionAt,
		"flags":                    flags,
		// Raw IP/UA/device: AES-256-GCM at rest (000057),
		// staff-only detail. Older rows are hash-only.
		"privacy": map[string]any{
			"raw_ip_stored":         true,
			"raw_user_agent_stored": true,
			"raw_encrypted":         true,
			"imei_available":        false,
		},
	}
	// Owner privacy (audit HP P1-3): an employee admin keeps the
	// dynamic coin-adjust/suspend powers Maulana granted, but the
	// owner's (super_admin) coin balance and session activity are
	// not employee-visible. Keys are omitted entirely, not zeroed,
	// so no client can mistake hidden for empty. The owner viewing
	// any account (including their own) sees everything.
	if usr.Role == "super_admin" && !isSuperAdmin(u) {
		for _, key := range []string{
			"coin_balance", "paid_balance", "free_balance",
			"active_sessions", "sessions", "last_session_at",
		} {
			delete(detail, key)
		}
		detail["owner_details_hidden"] = true
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": detail})
}

// adminUserSignals lists anti-abuse signals for a user
// (user_signals). Staff see the decrypted raw IP/UA/device value
// when stored (000057, encrypted at rest); older rows carry only
// the 12-char hash prefix and raw_value stays empty.
func (s *server) adminUserSignals(ctx context.Context, userID string) ([]map[string]any, error) {
	rows, err := s.pool.Query(ctx,
		`SELECT us.signal_type, left(us.signal_hash, 12), us.raw_value_encrypted, us.country,
		        us.vpn_suspected, us.adblock_suspected, us.seen_count,
		        us.first_seen_at, us.last_seen_at,
		        (SELECT COUNT(DISTINCT other.user_id) FROM user_signals other
		          WHERE other.signal_type = us.signal_type
		            AND other.signal_hash = us.signal_hash
		            AND other.user_id <> us.user_id)
		   FROM user_signals us WHERE us.user_id = $1
		  ORDER BY us.last_seen_at DESC LIMIT 50`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []map[string]any{}
	for rows.Next() {
		var typ, hashPrefix, country string
		var rawEnc *string
		var vpn, adblock bool
		var seenCount, shared int64
		var firstSeen, lastSeen time.Time
		if err := rows.Scan(&typ, &hashPrefix, &rawEnc, &country, &vpn, &adblock,
			&seenCount, &firstSeen, &lastSeen, &shared); err != nil {
			return nil, err
		}
		raw := s.decryptRawSignal(typ, rawEnc)
		entry := map[string]any{
			"type": typ, "hash_prefix": hashPrefix, "raw_value": raw, "country": country,
			"vpn_suspected": vpn, "adblock_suspected": adblock,
			"seen_count": seenCount, "first_seen_at": firstSeen,
			"last_seen_at": lastSeen, "shared_users": shared,
		}
		if typ == "user_agent" && raw != "" {
			device, browser, osName := parseUserAgent(raw)
			entry["device"], entry["browser"], entry["os"] = device, browser, osName
		}
		out = append(out, entry)
	}
	return out, rows.Err()
}

// adminUserRelatedAccounts: other accounts sharing a device/IP/UA/
// payout/payment signal hash with this user — the multi-account view.
// Pen-name matches are excluded (too weak to call "related").
func (s *server) adminUserRelatedAccounts(ctx context.Context, userID string) ([]map[string]any, error) {
	rows, err := s.pool.Query(ctx,
		`SELECT u.id::text, u.display_name, u.email::text, u.role,
		        u.account_type, `+adminCapabilitiesExpr+`,
		        u.suspended_at IS NOT NULL, u.created_at,
		        array_agg(DISTINCT mine.signal_type ORDER BY mine.signal_type),
		        MAX(other.last_seen_at)
		   FROM user_signals mine
		   JOIN user_signals other
		     ON other.signal_type = mine.signal_type
		    AND other.signal_hash = mine.signal_hash
		    AND other.user_id <> mine.user_id
		   JOIN users u ON u.id = other.user_id
		  WHERE mine.user_id = $1
		    AND mine.signal_type IN ('device','ip','user_agent',
		                             'payout_destination','payment_account')
		    AND u.id <> $2 AND u.deleted_at IS NULL
		  GROUP BY u.id, u.display_name, u.email, u.role,
		           u.account_type, u.suspended_at, u.created_at
		  ORDER BY MAX(other.last_seen_at) DESC LIMIT 50`,
		userID, coins.PlatformUserID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []map[string]any{}
	for rows.Next() {
		var id, name, email, role string
		var accountType *string
		var caps []string
		var suspended bool
		var createdAt, lastShared time.Time
		var via []string
		if err := rows.Scan(&id, &name, &email, &role, &accountType,
			&caps, &suspended, &createdAt, &via, &lastShared); err != nil {
			return nil, err
		}
		// Derived like the user list: fresh creator reads
		// "creator", never stored "author".
		rel := adminUser{Role: role, AccountType: accountType,
			Capabilities: caps}
		finalizeAdminUser(&rel)
		out = append(out, map[string]any{
			"id": id, "display_name": name, "email": email,
			"role": rel.Role, "roles": rel.Roles,
			"classification": rel.Classification,
			"suspended": suspended, "created_at": createdAt,
			"shared_via": via, "last_shared_at": lastShared,
		})
	}
	return out, rows.Err()
}

// adminUserSessions: recent refresh-token rows as the login-session
// history that actually exists. Rotation writes a new row per
// refresh, so created_at is "session activity", not a pure login
// timestamp — the UI labels it that way. Token hashes never leave.
func (s *server) adminUserSessions(ctx context.Context, userID string) ([]map[string]any, int64, *time.Time, error) {
	rows, err := s.pool.Query(ctx,
		`SELECT created_at, expires_at, revoked_at,
		        COALESCE(revoked_reason, '')
		   FROM refresh_tokens WHERE user_id = $1
		  ORDER BY created_at DESC LIMIT 10`, userID)
	if err != nil {
		return nil, 0, nil, err
	}
	defer rows.Close()
	out := []map[string]any{}
	var last *time.Time
	for rows.Next() {
		var createdAt, expiresAt time.Time
		var revokedAt *time.Time
		var reason string
		if err := rows.Scan(&createdAt, &expiresAt, &revokedAt, &reason); err != nil {
			return nil, 0, nil, err
		}
		if last == nil {
			c := createdAt
			last = &c
		}
		out = append(out, map[string]any{
			"created_at": createdAt, "expires_at": expiresAt,
			"revoked_at": revokedAt, "revoked_reason": reason,
			"active": revokedAt == nil && expiresAt.After(time.Now()),
		})
	}
	if err := rows.Err(); err != nil {
		return nil, 0, nil, err
	}
	var active int64
	if err := s.pool.QueryRow(ctx,
		`SELECT COUNT(*) FROM refresh_tokens
		  WHERE user_id = $1 AND revoked_at IS NULL
		    AND expires_at > now()`, userID).Scan(&active); err != nil {
		return nil, 0, nil, err
	}
	return out, active, last, nil
}

// adminUserFlags: recent anti-abuse flags for the account.
func (s *server) adminUserFlags(ctx context.Context, userID string) ([]map[string]any, error) {
	rows, err := s.pool.Query(ctx,
		`SELECT id::text, reason, risk_score, status, created_at, resolved_at
		   FROM coin_abuse_flags WHERE user_id = $1
		  ORDER BY created_at DESC LIMIT 10`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []map[string]any{}
	for rows.Next() {
		var id, reason, status string
		var risk int
		var createdAt time.Time
		var resolvedAt *time.Time
		if err := rows.Scan(&id, &reason, &risk, &status, &createdAt,
			&resolvedAt); err != nil {
			return nil, err
		}
		out = append(out, map[string]any{
			"id": id, "reason": reason, "risk_score": risk,
			"status": status, "created_at": createdAt,
			"resolved_at": resolvedAt,
		})
	}
	return out, rows.Err()
}

// --- Event deactivation -----------------------------------------------------

// deleteAdminCoinEvent: DELETE /admin/coin-events/{id}
// (super_admin only, like event create/patch — an event mints
// coins). Campaign reusable: event yang belum pernah diklaim/
// membayar pemenang dihapus permanen; yang sudah punya riwayat
// klaim/pemenang hanya dinonaktifkan supaya bukti ledger utuh.
// Response {deleted: bool, deactivated: bool}.
func (s *server) deleteAdminCoinEvent(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !isSuperAdmin(u) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if s.rejectIfSuspended(w, r, u) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "event_not_found")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var title string
	err = tx.QueryRow(ctx,
		`SELECT title_id FROM coin_events WHERE id = $1 FOR UPDATE`,
		id).Scan(&title)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "event_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	var history int64
	if err := tx.QueryRow(ctx,
		`SELECT (SELECT COUNT(*) FROM coin_event_claims WHERE event_id = $1)
		      + (SELECT COUNT(*) FROM coin_event_winners WHERE event_id = $1)`,
		id).Scan(&history); err != nil {
		s.serverError(w, err)
		return
	}
	deleted := history == 0
	if deleted {
		if _, err := tx.Exec(ctx,
			`DELETE FROM coin_events WHERE id = $1`, id); err != nil {
			s.serverError(w, err)
			return
		}
	} else if _, err := tx.Exec(ctx,
		`UPDATE coin_events SET is_active = false, updated_at = now()
		  WHERE id = $1`, id); err != nil {
		s.serverError(w, err)
		return
	}
	action := "coin_event.deactivate"
	if deleted {
		action = "coin_event.delete"
	}
	if err := auditAdminTx(ctx, tx, u.ID, action,
		"coin_event", id, map[string]any{"title_id": title,
			"deleted": deleted}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"deleted": deleted, "deactivated": !deleted,
	})
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	neg := n < 0
	if neg {
		n = -n
	}
	var buf [20]byte
	i := len(buf)
	for n > 0 {
		i--
		buf[i] = byte('0' + n%10)
		n /= 10
	}
	if neg {
		i--
		buf[i] = '-'
	}
	return string(buf[i:])
}
