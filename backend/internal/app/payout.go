package app

// Creator payout engine (migration 000054).
//
// Only EARNED coins (income traced to a payer's paid coins — see
// internal/coins buckets.go) can be withdrawn. Free coins
// (check-in/read/event/referral/streak/admin adjust) and purchased
// coins are never cashable.
//
// Flow: creator requests -> earned coins are debited immediately
// as kind payout_hold (a real reservation; balance drops, the same
// coins cannot be spent or requested twice) with rate/minimum/
// hold-days snapshotted from platform_settings -> super_admin
// approves -> super_admin transfers manually (bank/e-wallet) and
// marks paid with the transfer reference as proof. Rejection (or
// creator cancel while pending) returns the coins as
// payout_return. Every step is ledger + audit-logged in one
// transaction; approve/reject/mark-paid are idempotent replays.
//
// Hold period: earned lots mature FIFO — matured available =
// earned credits older than hold_days minus all earned debits
// (oldest lots consumed first). Plagiarism redirect debt is swept
// before a request/approval and any remainder blocks/reduces the
// payout. Destination account numbers are AES-256-GCM encrypted
// at rest + HMAC-hashed for anti-abuse matching; responses only
// ever carry the masked form, except the super_admin-only,
// audit-logged reveal used to make the manual transfer.
//
// Honest limits: transfer is manual (no disbursement API), and
// there is no full KYC/tax flow yet — account name + destination
// + verified email are required, identity verification is a
// separate decision before real-money launch at scale.

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"novelovia/backend/internal/coins"
)

// payoutSettings is the dynamic console configuration. Defaults
// (Rp200/coin, min 500, hold 14d) are assumptions from the
// 2026-12-15 brief, awaiting Maulana — changeable in the console
// without a deploy; running requests keep their snapshot.
type payoutSettings struct {
	Enabled        bool  `json:"enabled"`
	RateIDRPerCoin int64 `json:"rate_idr_per_coin"`
	MinCoins       int64 `json:"min_coins"`
	HoldDays       int   `json:"hold_days"`
}

func defaultPayoutSettings() payoutSettings {
	return payoutSettings{Enabled: true, RateIDRPerCoin: 200,
		MinCoins: 500, HoldDays: 14}
}

func loadPayoutSettings(ctx context.Context, q querier) payoutSettings {
	st := defaultPayoutSettings()
	if q == nil {
		return st
	}
	err := q.QueryRow(ctx,
		`SELECT payout_enabled, payout_rate_idr_per_coin,
		        payout_min_coins, payout_hold_days
		   FROM platform_settings WHERE id = 1`).
		Scan(&st.Enabled, &st.RateIDRPerCoin, &st.MinCoins, &st.HoldDays)
	if err != nil {
		return defaultPayoutSettings()
	}
	return st
}

// payoutSummary is the creator-facing earned position.
type payoutSummary struct {
	Settings       payoutSettings `json:"settings"`
	EarnedBalance  int64          `json:"earned_balance"`
	MaturedCoins   int64          `json:"matured_coins"`
	HoldingCoins   int64          `json:"holding_coins"`
	PlagiarismDebt int64          `json:"plagiarism_debt_coins"`
	ChargebackDebt int64          `json:"chargeback_debt_coins"`
	AvailableCoins int64          `json:"available_coins"`
	HeldInPayouts  int64          `json:"held_in_payouts_coins"`
	AvailableIDR   int64          `json:"available_idr"`
	NextMatureAt   *time.Time     `json:"next_mature_at,omitempty"`
	// Held beyond the hold period: event claims pending admin
	// review (not yet credited) and a frozen earned balance
	// (auto-suspend). Shown separately from available coins.
	PendingReviewCoins int64 `json:"pending_review_coins"`
	EarnedFrozen       bool  `json:"earned_frozen"`
}

// computePayoutSummary derives the summary from the ledger (FIFO
// lot maturity) inside q (pool or tx). payout_return credits are
// matured immediately: those coins were already matured when held,
// so a rejection must not restart their hold clock.
func computePayoutSummary(ctx context.Context, q querier,
	userID string, st payoutSettings) (payoutSummary, error) {
	sum := payoutSummary{Settings: st}
	_, _, _, earned, err := coinBalanceSplitEarned(ctx, q, userID)
	if err != nil {
		return sum, err
	}
	sum.EarnedBalance = earned
	var maturedCredits, earnedDebits int64
	err = q.QueryRow(ctx,
		`SELECT COALESCE(SUM(earned_amount) FILTER (
		          WHERE earned_amount > 0
		            AND (kind = 'payout_return'
		                 OR created_at <= now() - make_interval(days => $2))), 0),
		        COALESCE(-SUM(earned_amount) FILTER (
		          WHERE earned_amount < 0), 0)
		   FROM coin_ledger WHERE user_id = $1`,
		userID, st.HoldDays).Scan(&maturedCredits, &earnedDebits)
	if err != nil {
		return sum, err
	}
	matured := maturedCredits - earnedDebits
	if matured < 0 {
		matured = 0
	}
	if matured > earned {
		matured = earned
	}
	sum.MaturedCoins = matured
	sum.HoldingCoins = earned - matured
	if sum.HoldingCoins > 0 {
		var next *time.Time
		_ = q.QueryRow(ctx,
			`SELECT MIN(created_at) + make_interval(days => $2)
			   FROM coin_ledger
			  WHERE user_id = $1 AND earned_amount > 0
			    AND kind <> 'payout_return'
			    AND created_at > now() - make_interval(days => $2)`,
			userID, st.HoldDays).Scan(&next)
		sum.NextMatureAt = next
	}
	_ = q.QueryRow(ctx,
		`SELECT COALESCE(SUM(redirect_debt_coins), 0)
		   FROM plagiarism_cases
		  WHERE accused_author_id = $1 AND status = 'confirmed'`,
		userID).Scan(&sum.PlagiarismDebt)
	sum.ChargebackDebt = chargebackDebtCoins(ctx, q, userID)
	sum.AvailableCoins = matured - sum.PlagiarismDebt - sum.ChargebackDebt
	if sum.AvailableCoins < 0 {
		sum.AvailableCoins = 0
	}
	_ = q.QueryRow(ctx,
		`SELECT COALESCE(SUM(coins), 0) FROM payout_requests
		  WHERE user_id = $1 AND status IN ('pending', 'approved')`,
		userID).Scan(&sum.HeldInPayouts)
	// Reciprocal-gift taint: earned from a gift whose sender
	// received a similar gift back within 30 days is held for
	// admin review, never withdrawable (gift-exchange laundering).
	var tainted int64
	_ = q.QueryRow(ctx, `
		SELECT COALESCE(SUM(a.earned_amount), 0) FROM coin_ledger a
		 WHERE a.kind = 'gift_receive' AND a.user_id = $1::uuid
		   AND a.earned_amount > 0
		   AND EXISTS (SELECT 1 FROM coin_ledger b
		                WHERE b.kind = 'gift_receive'
		                  AND b.user_id::text = a.ref_id
		                  AND b.ref_id = $1::text
		                  AND b.amount >= a.amount / 2
		                  AND b.amount <= a.amount * 2
		                  AND b.created_at BETWEEN a.created_at - interval '30 days'
		                                       AND a.created_at + interval '30 days')`,
		userID).Scan(&tainted)
	if tainted > 0 {
		sum.PendingReviewCoins += tainted
		sum.AvailableCoins -= tainted
		if sum.AvailableCoins < 0 {
			sum.AvailableCoins = 0
		}
	}
	sum.AvailableIDR = sum.AvailableCoins * st.RateIDRPerCoin
	var pendingReview int64
	_ = q.QueryRow(ctx,
		`SELECT COALESCE(SUM(reward_coins), 0) FROM coin_event_claims
		  WHERE user_id = $1 AND status = 'pending_review'`,
		userID).Scan(&pendingReview)
	sum.PendingReviewCoins += pendingReview
	_ = q.QueryRow(ctx,
		`SELECT earned_frozen_at IS NOT NULL FROM users WHERE id = $1`,
		userID).Scan(&sum.EarnedFrozen)
	return sum, nil
}

// --- Destination storage ----------------------------------------------------

// payoutEncryptionKey: the console config key when configured,
// else derived from the JWT secret (always present) so destinations
// are never stored plaintext. Rotating either secret makes stored
// destinations undecryptable — creators then re-save them; the
// hash/masked form keep working.
func (s *server) payoutEncryptionKey() string {
	if k := s.configEncryptionKey(); k != "" {
		return k
	}
	return "novelovia-payout-destination:" + s.cfg.JWTSecret
}

func normalizeDestination(method, destination string) string {
	d := strings.ToLower(strings.TrimSpace(destination))
	d = strings.NewReplacer(" ", "", "-", "", ".", "").Replace(d)
	return strings.ToLower(strings.TrimSpace(method)) + "|" + d
}

// destinationHash is an HMAC (not a bare hash — account numbers
// are low-entropy) for anti-abuse matching across accounts.
func (s *server) destinationHash(method, destination string) string {
	key := sha256.Sum256([]byte(s.payoutEncryptionKey() + "|hash"))
	mac := hmac.New(sha256.New, key[:])
	mac.Write([]byte(normalizeDestination(method, destination)))
	return hex.EncodeToString(mac.Sum(nil))
}

func destinationLast4(destination string) string {
	d := strings.NewReplacer(" ", "", "-", "").Replace(
		strings.TrimSpace(destination))
	r := []rune(d)
	if len(r) <= 4 {
		return d
	}
	return string(r[len(r)-4:])
}

func maskedDestination(method, last4 string) string {
	if last4 == "" {
		return method
	}
	return method + " ••••" + last4
}

type payoutDestinationView struct {
	Method      string `json:"method"`
	AccountName string `json:"account_name"`
	Masked      string `json:"masked_destination"`
	Last4       string `json:"destination_last4"`
	UpdatedAt   string `json:"updated_at,omitempty"`
}

func validPayoutDestination(method, accountName, destination string) bool {
	if utf8.RuneCountInString(method) < 2 ||
		utf8.RuneCountInString(method) > 60 {
		return false
	}
	if utf8.RuneCountInString(accountName) < 3 ||
		utf8.RuneCountInString(accountName) > 120 {
		return false
	}
	n := utf8.RuneCountInString(destination)
	if n < 5 || n > 64 {
		return false
	}
	for _, r := range destination {
		ok := r >= '0' && r <= '9' || r >= 'a' && r <= 'z' ||
			r >= 'A' && r <= 'Z' || strings.ContainsRune("@.+ -", r)
		if !ok {
			return false
		}
	}
	return true
}

// resolvePayoutAccountName enforces the full-name lock (000059):
// when the account has a full name, the destination account name
// must equal it (spacing/case normalised) and the stored name is
// the full name itself; an empty account_name means "use my full
// name". Legacy accounts without a full name keep the old free
// behaviour until staff fills full_name in. Returns the name to
// store, or errCode payment_name_mismatch.
func (s *server) resolvePayoutAccountName(ctx context.Context,
	q querier, userID, provided string) (string, string, error) {
	var fullName string
	if err := q.QueryRow(ctx,
		`SELECT full_name FROM users WHERE id = $1`, userID).
		Scan(&fullName); err != nil {
		return "", "", err
	}
	if strings.TrimSpace(fullName) == "" {
		return normalizePersonName(provided), "", nil
	}
	if strings.TrimSpace(provided) != "" &&
		personNameKey(provided) != personNameKey(fullName) {
		return "", "payment_name_mismatch", nil
	}
	return fullName, "", nil
}

// savePayoutDestinationTx upserts the creator's saved destination
// (encrypted + hash + last4) inside tx and returns the stored row
// fields for snapshotting onto a request.
func (s *server) savePayoutDestinationTx(ctx context.Context, tx pgx.Tx,
	userID, method, accountName, destination string) (
	ciphertext, hash, last4 string, err error) {
	ciphertext, err = encryptPaymentSecret(s.payoutEncryptionKey(),
		"payout-destination", destination)
	if err != nil {
		return "", "", "", err
	}
	hash = s.destinationHash(method, destination)
	last4 = destinationLast4(destination)
	_, err = tx.Exec(ctx,
		`INSERT INTO payout_destinations
		   (user_id, method, account_name, destination_ciphertext,
		    destination_hash, destination_last4)
		 VALUES ($1,$2,$3,$4,$5,$6)
		 ON CONFLICT (user_id) DO UPDATE SET
		   method = EXCLUDED.method,
		   account_name = EXCLUDED.account_name,
		   destination_ciphertext = EXCLUDED.destination_ciphertext,
		   destination_hash = EXCLUDED.destination_hash,
		   destination_last4 = EXCLUDED.destination_last4,
		   updated_at = now()`,
		userID, method, accountName, ciphertext, hash, last4)
	return ciphertext, hash, last4, err
}

func (s *server) loadSavedDestination(ctx context.Context, q querier,
	userID string) (view *payoutDestinationView, ciphertext, hash string) {
	var v payoutDestinationView
	var updated time.Time
	err := q.QueryRow(ctx,
		`SELECT method, account_name, destination_ciphertext,
		        destination_hash, destination_last4, updated_at
		   FROM payout_destinations WHERE user_id = $1`, userID).
		Scan(&v.Method, &v.AccountName, &ciphertext, &hash,
			&v.Last4, &updated)
	if err != nil {
		return nil, "", ""
	}
	v.Masked = maskedDestination(v.Method, v.Last4)
	v.UpdatedAt = updated.UTC().Format(time.RFC3339)
	return &v, ciphertext, hash
}

// putMyPayoutDestination: PUT /me/payout-destination.
func (s *server) putMyPayoutDestination(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if s.rejectIfSuspended(w, r, u) {
		return
	}
	var body struct {
		Method      string `json:"method"`
		AccountName string `json:"account_name"`
		Destination string `json:"destination"`
	}
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	body.Method = strings.TrimSpace(body.Method)
	body.AccountName = strings.TrimSpace(body.AccountName)
	body.Destination = strings.TrimSpace(body.Destination)
	ctx := r.Context()
	resolvedName, nameCode, err := s.resolvePayoutAccountName(
		ctx, s.pool, u.ID, body.AccountName)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if nameCode != "" {
		writeError(w, http.StatusBadRequest, nameCode)
		return
	}
	body.AccountName = resolvedName
	if !validPayoutDestination(body.Method, body.AccountName, body.Destination) {
		writeError(w, http.StatusBadRequest, "invalid_destination")
		return
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	_, hash, last4, err := s.savePayoutDestinationTx(ctx, tx, u.ID,
		body.Method, body.AccountName, body.Destination)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "payout.destination_update",
		"user", u.ID, map[string]any{
			"method": body.Method, "destination_last4": last4,
			"destination_hash": hash,
		}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	s.recordSignal(ctx, u.ID, "payout_destination",
		normalizeDestination(body.Method, body.Destination),
		requestCountry(r), false, false)
	writeJSON(w, http.StatusOK, map[string]any{
		"destination": payoutDestinationView{
			Method: body.Method, AccountName: body.AccountName,
			Masked: maskedDestination(body.Method, last4), Last4: last4,
		},
	})
}

// --- Payout requests --------------------------------------------------------

type payoutRequest struct {
	ID             string     `json:"id"`
	UserID         string     `json:"user_id"`
	DisplayName    string     `json:"display_name,omitempty"`
	Email          string     `json:"email,omitempty"`
	Coins          int64      `json:"coins"`
	AmountIDR      *int64     `json:"amount_idr"`
	RateIDRPerCoin *int64     `json:"rate_idr_per_coin,omitempty"`
	HoldDays       *int       `json:"hold_days,omitempty"`
	Method         string     `json:"method"`
	AccountName    string     `json:"account_name,omitempty"`
	Destination    string     `json:"destination"` // masked only
	Status         string     `json:"status"`
	Note           string     `json:"note"`
	TransferRef    string     `json:"transfer_reference,omitempty"`
	ReviewedBy     *string    `json:"reviewed_by"`
	ReviewedAt     *time.Time `json:"reviewed_at"`
	PaidAt         *time.Time `json:"paid_at,omitempty"`
	CreatedAt      time.Time  `json:"created_at"`
	PlagiarismDebt int64      `json:"plagiarism_debt_coins,omitempty"`
	ChargebackDebt int64      `json:"chargeback_debt_coins,omitempty"`
}

const payoutCols = `p.id::text, p.user_id::text, u.display_name,
	u.email::text, p.coins, p.amount_idr, p.rate_idr_per_coin,
	p.hold_days, p.method, p.destination_account_name,
	p.destination, p.status, p.note, p.transfer_reference,
	p.reviewed_by::text, p.reviewed_at, p.paid_at, p.created_at`

func scanPayout(row pgx.Row) (payoutRequest, error) {
	var p payoutRequest
	err := row.Scan(&p.ID, &p.UserID, &p.DisplayName, &p.Email, &p.Coins,
		&p.AmountIDR, &p.RateIDRPerCoin, &p.HoldDays, &p.Method,
		&p.AccountName, &p.Destination, &p.Status, &p.Note,
		&p.TransferRef, &p.ReviewedBy, &p.ReviewedAt, &p.PaidAt,
		&p.CreatedAt)
	return p, err
}

func (s *server) loadPayout(ctx context.Context, q querier, id string) (payoutRequest, error) {
	return scanPayout(q.QueryRow(ctx,
		`SELECT `+payoutCols+` FROM payout_requests p
		   JOIN users u ON u.id = p.user_id WHERE p.id = $1`, id))
}

// sweepUserPlagiarismDebt runs redirect sweeps for the user's
// confirmed cases (own tx per case, same lock order as staff
// decisions) so debt is collected from balance before payout.
func (s *server) sweepUserPlagiarismDebt(ctx context.Context, userID string) {
	rows, err := s.pool.Query(ctx,
		`SELECT id::text FROM plagiarism_cases
		  WHERE accused_author_id = $1 AND status = 'confirmed'
		    AND redirect_debt_coins > 0 AND original_author_id IS NOT NULL
		  ORDER BY created_at LIMIT 20`, userID)
	if err != nil {
		return
	}
	ids := []string{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()
	for _, id := range ids {
		_, _ = s.sweepPlagiarismCase(ctx, id)
	}
}

type createPayoutBody struct {
	Coins          int64  `json:"coins"`
	Method         string `json:"method"`
	AccountName    string `json:"account_name"`
	Destination    string `json:"destination"`
	IdempotencyKey string `json:"idempotency_key"`
}

// createMyPayout: POST /me/payouts — request withdrawal of earned
// coins. Debits payout_hold immediately; snapshot rate/hold.
func (s *server) createMyPayout(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if s.rejectIfSuspended(w, r, u) {
		return
	}
	var body createPayoutBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	body.Method = strings.TrimSpace(body.Method)
	body.AccountName = strings.TrimSpace(body.AccountName)
	body.Destination = strings.TrimSpace(body.Destination)
	body.IdempotencyKey = strings.TrimSpace(body.IdempotencyKey)
	if body.Coins < 0 || body.Coins > 10_000_000 ||
		(body.IdempotencyKey != "" &&
			(len(body.IdempotencyKey) < 8 || len(body.IdempotencyKey) > 128)) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	ctx := r.Context()
	// Collect plagiarism + chargeback debt from balance first;
	// any remainder reduces available earned below.
	s.sweepUserPlagiarismDebt(ctx, u.ID)
	s.sweepChargebackDebt(ctx, u.ID)

	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()

	// Idempotent replay: same key returns the original request.
	if body.IdempotencyKey != "" {
		var existingID string
		err := tx.QueryRow(ctx,
			`SELECT id::text FROM payout_requests
			  WHERE user_id = $1 AND idempotency_key = $2`,
			u.ID, body.IdempotencyKey).Scan(&existingID)
		if err == nil {
			p, lerr := s.loadPayout(ctx, tx, existingID)
			if lerr != nil {
				s.serverError(w, lerr)
				return
			}
			if p.Coins != body.Coins {
				writeError(w, http.StatusConflict, "idempotency_mismatch")
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{
				"payout": p, "payout_engine_live": true, "replay": true})
			return
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			s.serverError(w, err)
			return
		}
	}

	var earnedFrozen bool
	_ = tx.QueryRow(ctx,
		`SELECT earned_frozen_at IS NOT NULL FROM users WHERE id = $1`,
		u.ID).Scan(&earnedFrozen)
	if earnedFrozen {
		writeError(w, http.StatusForbidden, "earned_frozen")
		return
	}
	var emailVerified bool
	if err := tx.QueryRow(ctx,
		`SELECT email_verified_at IS NOT NULL FROM users WHERE id = $1`,
		u.ID).Scan(&emailVerified); err != nil {
		s.serverError(w, err)
		return
	}
	if !emailVerified {
		writeError(w, http.StatusForbidden, "email_verification_required")
		return
	}

	// Lock settings row so the snapshot cannot race a console edit.
	st := defaultPayoutSettings()
	if err := tx.QueryRow(ctx,
		`SELECT payout_enabled, payout_rate_idr_per_coin,
		        payout_min_coins, payout_hold_days
		   FROM platform_settings WHERE id = 1 FOR UPDATE`).
		Scan(&st.Enabled, &st.RateIDRPerCoin, &st.MinCoins,
			&st.HoldDays); err != nil && !errors.Is(err, pgx.ErrNoRows) {
		s.serverError(w, err)
		return
	}
	if !st.Enabled {
		writeError(w, http.StatusConflict, "payout_disabled")
		return
	}
	if body.Coins < st.MinCoins {
		// Numbers, not just a code: the creator panel renders
		// "you asked for X, minimum is Y, short by Z" (ID/EN)
		// from these fields (re-audit HP 91a1212).
		writeErrorFields(w, http.StatusBadRequest, "below_minimum",
			map[string]any{
				"min_coins":       st.MinCoins,
				"requested_coins": body.Coins,
				"shortfall_coins": st.MinCoins - body.Coins,
			})
		return
	}

	// Destination: explicit (saved for next time) or saved.
	method, accountName := body.Method, body.AccountName
	var ciphertext, hash, last4 string
	if body.Destination != "" {
		resolvedName, nameCode, err := s.resolvePayoutAccountName(
			ctx, tx, u.ID, accountName)
		if err != nil {
			s.serverError(w, err)
			return
		}
		if nameCode != "" {
			writeError(w, http.StatusBadRequest, nameCode)
			return
		}
		accountName = resolvedName
		if !validPayoutDestination(method, accountName, body.Destination) {
			writeError(w, http.StatusBadRequest, "invalid_destination")
			return
		}
		ciphertext, hash, last4, err = s.savePayoutDestinationTx(ctx, tx,
			u.ID, method, accountName, body.Destination)
		if err != nil {
			s.serverError(w, err)
			return
		}
	} else {
		view, ct, h := s.loadSavedDestination(ctx, tx, u.ID)
		if view == nil {
			writeError(w, http.StatusBadRequest, "destination_required")
			return
		}
		method, accountName = view.Method, view.AccountName
		ciphertext, hash, last4 = ct, h, view.Last4
	}

	// Serialize against concurrent grants/spends for this user.
	if _, err := tx.Exec(ctx,
		`INSERT INTO coin_balances (user_id, balance) VALUES ($1, 0)
		 ON CONFLICT (user_id) DO NOTHING`, u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.Exec(ctx,
		`SELECT balance FROM coin_balances WHERE user_id = $1 FOR UPDATE`,
		u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	sum, err := computePayoutSummary(ctx, tx, u.ID, st)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if body.Coins > sum.AvailableCoins {
		// requested/shortfall + both debt figures let the panel
		// say exactly why available is low — in particular when
		// outstanding chargeback debt is eating the matured
		// balance — instead of a generic failure.
		writeErrorFields(w, http.StatusBadRequest, "insufficient_earned",
			map[string]any{
				"earned_balance":        sum.EarnedBalance,
				"matured_coins":         sum.MaturedCoins,
				"holding_coins":         sum.HoldingCoins,
				"plagiarism_debt_coins": sum.PlagiarismDebt,
				"chargeback_debt_coins": sum.ChargebackDebt,
				"available_coins":       sum.AvailableCoins,
				"requested_coins":       body.Coins,
				"shortfall_coins":       body.Coins - sum.AvailableCoins,
				"min_coins":             st.MinCoins,
				"hold_days":             st.HoldDays,
			})
		return
	}

	amountIDR := body.Coins * st.RateIDRPerCoin
	var idemArg any
	if body.IdempotencyKey != "" {
		idemArg = body.IdempotencyKey
	}
	var payoutID string
	err = tx.QueryRow(ctx,
		`INSERT INTO payout_requests
		   (user_id, coins, amount_idr, rate_idr_per_coin, hold_days,
		    method, destination, destination_account_name,
		    destination_ciphertext, destination_hash,
		    destination_last4, idempotency_key)
		 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
		 RETURNING id::text`,
		u.ID, body.Coins, amountIDR, st.RateIDRPerCoin, st.HoldDays,
		method, maskedDestination(method, last4), accountName,
		ciphertext, hash, last4, idemArg).Scan(&payoutID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	// Reserve: debit earned coins now (anti double-spend).
	hold := coins.BucketDelta{Paid: -body.Coins, Earned: -body.Coins}
	if _, _, _, err := grantCoinsTxBucket(ctx, tx, u.ID, -body.Coins,
		coins.KindPayoutHold, "payout-hold:"+payoutID,
		"payout_request", payoutID,
		map[string]any{"rate_idr_per_coin": st.RateIDRPerCoin,
			"amount_idr": amountIDR, "method": method,
			"destination_last4": last4}, &hold); err != nil {
		if errors.Is(err, coins.ErrInsufficientBalance) {
			// Race path (balance moved under us): same specific
			// fields as the pre-check above, never a bare code.
			writeErrorFields(w, http.StatusBadRequest, "insufficient_earned",
				map[string]any{
					"earned_balance":        sum.EarnedBalance,
					"matured_coins":         sum.MaturedCoins,
					"holding_coins":         sum.HoldingCoins,
					"plagiarism_debt_coins": sum.PlagiarismDebt,
					"chargeback_debt_coins": sum.ChargebackDebt,
					"available_coins":       sum.AvailableCoins,
					"requested_coins":       body.Coins,
					"min_coins":             st.MinCoins,
					"hold_days":             st.HoldDays,
				})
			return
		}
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "payout.request",
		"payout_request", payoutID, map[string]any{
			"coins": body.Coins, "amount_idr": amountIDR,
			"rate_idr_per_coin": st.RateIDRPerCoin,
			"hold_days":         st.HoldDays, "method": method,
			"destination_last4": last4, "destination_hash": hash,
		}); err != nil {
		s.serverError(w, err)
		return
	}
	p, err := s.loadPayout(ctx, tx, payoutID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	if body.Destination != "" {
		s.recordSignal(ctx, u.ID, "payout_destination",
			normalizeDestination(method, body.Destination),
			requestCountry(r), false, false)
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"payout": p, "payout_engine_live": true})
}

// myPayouts: GET /me/payouts — history + earned summary + saved
// destination (masked).
func (s *server) myPayouts(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	ctx := r.Context()
	rows, err := s.pool.Query(ctx,
		`SELECT `+payoutCols+` FROM payout_requests p
		   JOIN users u ON u.id = p.user_id
		  WHERE p.user_id = $1 ORDER BY p.created_at DESC LIMIT 50`, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	payouts := []payoutRequest{}
	for rows.Next() {
		p, err := scanPayout(rows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		payouts = append(payouts, p)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	st := loadPayoutSettings(ctx, s.pool)
	sum, err := computePayoutSummary(ctx, s.pool, u.ID, st)
	if err != nil {
		s.serverError(w, err)
		return
	}
	dest, _, _ := s.loadSavedDestination(ctx, s.pool, u.ID)
	writeJSON(w, http.StatusOK, map[string]any{
		"payouts": payouts, "payout_engine_live": true,
		"summary": sum, "destination": dest,
	})
}

// cancelMyPayout: POST /me/payouts/{id}/cancel — pending only,
// held coins return.
func (s *server) cancelMyPayout(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "payout_not_found")
		return
	}
	var body struct {
		Note string `json:"note"`
	}
	if !decodeStrict(w, r, &body, 4096, true) {
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var status, ownerID string
	var coinsAmt int64
	var rate *int64
	err = tx.QueryRow(ctx,
		`SELECT status, user_id::text, coins, rate_idr_per_coin
		   FROM payout_requests WHERE id = $1 FOR UPDATE`, id).
		Scan(&status, &ownerID, &coinsAmt, &rate)
	if errors.Is(err, pgx.ErrNoRows) || ownerID != u.ID {
		writeError(w, http.StatusNotFound, "payout_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if status == "cancelled" {
		p, lerr := s.loadPayout(ctx, tx, id)
		if lerr != nil {
			s.serverError(w, lerr)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"payout": p, "payout_engine_live": true, "replay": true})
		return
	}
	if status != "pending" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	if err := returnPayoutHoldTx(ctx, tx, id, ownerID, coinsAmt, rate); err != nil {
		s.serverError(w, err)
		return
	}
	// Returned hold is collectable chargeback debt first.
	if _, err := sweepChargebackDebtTx(ctx, tx, ownerID); err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.Exec(ctx,
		`UPDATE payout_requests SET status = 'cancelled',
		        note = $2, updated_at = now() WHERE id = $1`,
		id, strings.TrimSpace(body.Note)); err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "payout.cancelled",
		"payout_request", id, map[string]any{"coins": coinsAmt}); err != nil {
		s.serverError(w, err)
		return
	}
	p, err := s.loadPayout(ctx, tx, id)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"payout": p, "payout_engine_live": true})
}

// returnPayoutHoldTx credits held earned coins back (idempotent
// ledger key). Legacy pre-engine requests have no hold row and no
// rate snapshot: nothing to return.
func returnPayoutHoldTx(ctx context.Context, tx pgx.Tx,
	payoutID, ownerID string, coinsAmt int64, rate *int64) error {
	if rate == nil {
		return nil
	}
	back := coins.BucketDelta{Paid: coinsAmt, Earned: coinsAmt}
	_, _, _, err := grantCoinsTxBucket(ctx, tx, ownerID, coinsAmt,
		coins.KindPayoutReturn, "payout-return:"+payoutID,
		"payout_request", payoutID, map[string]any{}, &back)
	return err
}

// --- Admin queue ------------------------------------------------------------

// listAdminPayouts: GET /admin/payouts?status= (admin + super;
// destinations masked for everyone here).
func (s *server) listAdminPayouts(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionPayoutsManage) {
		return
	}
	status := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("status")))
	if status == "" {
		status = "pending"
	}
	switch status {
	case "pending", "approved", "rejected", "paid", "cancelled", "all":
	default:
		writeError(w, http.StatusBadRequest, "invalid_query")
		return
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT `+payoutCols+`,
		        COALESCE((SELECT SUM(redirect_debt_coins)
		                    FROM plagiarism_cases
		                   WHERE accused_author_id = p.user_id
		                     AND status = 'confirmed'), 0),
		        COALESCE((SELECT SUM(debt_coins)
		                    FROM payment_clawback_allocations
		                   WHERE user_id = p.user_id), 0)
		   FROM payout_requests p
		   JOIN users u ON u.id = p.user_id
		  WHERE ($1 = 'all' OR p.status = $1)
		  ORDER BY p.created_at DESC LIMIT 200`, status)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	payouts := []payoutRequest{}
	for rows.Next() {
		var p payoutRequest
		err := rows.Scan(&p.ID, &p.UserID, &p.DisplayName, &p.Email,
			&p.Coins, &p.AmountIDR, &p.RateIDRPerCoin, &p.HoldDays,
			&p.Method, &p.AccountName, &p.Destination, &p.Status,
			&p.Note, &p.TransferRef, &p.ReviewedBy, &p.ReviewedAt,
			&p.PaidAt, &p.CreatedAt, &p.PlagiarismDebt,
			&p.ChargebackDebt)
		if err != nil {
			s.serverError(w, err)
			return
		}
		payouts = append(payouts, p)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"payouts": payouts, "payout_engine_live": true,
		"settings":   loadPayoutSettings(r.Context(), s.pool),
		"can_decide": isSuperAdmin(u),
	})
}

type reviewPayoutBody struct {
	Note              string `json:"note"`
	AmountIDR         *int64 `json:"amount_idr"`
	TransferReference string `json:"transfer_reference"`
}

// reviewPayout: POST /admin/payouts/{id}/approve|reject|mark-paid.
// Money decisions are super_admin (owner) only; employees may view
// the queue. State machine: pending -> approved|rejected|cancelled;
// approved -> paid|rejected. Replays of the same decision return
// the current row (anti double-pay); reject returns held coins.
func (s *server) reviewPayout(w http.ResponseWriter, r *http.Request, decision string) {
	u, _ := userFromContext(r.Context())
	if !isSuperAdmin(u) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "payout_not_found")
		return
	}
	var body reviewPayoutBody
	if !decodeStrict(w, r, &body, 4096, true) {
		return
	}
	body.Note = strings.TrimSpace(body.Note)
	body.TransferReference = strings.TrimSpace(body.TransferReference)
	if utf8.RuneCountInString(body.Note) > 1000 ||
		utf8.RuneCountInString(body.TransferReference) > 200 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if decision == "rejected" && utf8.RuneCountInString(body.Note) < 3 {
		writeError(w, http.StatusBadRequest, "reject_reason_required")
		return
	}
	if decision == "paid" && utf8.RuneCountInString(body.TransferReference) < 3 {
		writeError(w, http.StatusBadRequest, "transfer_reference_required")
		return
	}
	ctx := r.Context()

	// Peek owner for the pre-decision debt sweep (approve/paid).
	var ownerID string
	_ = s.pool.QueryRow(ctx,
		`SELECT user_id::text FROM payout_requests WHERE id = $1`, id).
		Scan(&ownerID)
	if ownerID != "" && decision != "rejected" {
		s.sweepUserPlagiarismDebt(ctx, ownerID)
		s.sweepChargebackDebt(ctx, ownerID)
	}

	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var status string
	var coinsAmt int64
	var rate, amountIDR *int64
	var existingRef, existingNote string
	err = tx.QueryRow(ctx,
		`SELECT status, user_id::text, coins, rate_idr_per_coin,
		        amount_idr, transfer_reference, note
		   FROM payout_requests WHERE id = $1 FOR UPDATE`, id).
		Scan(&status, &ownerID, &coinsAmt, &rate, &amountIDR, &existingRef,
			&existingNote)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "payout_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	// Idempotent replays.
	replay := (decision == "approved" && status == "approved") ||
		(decision == "rejected" && status == "rejected") ||
		(decision == "paid" && status == "paid" &&
			existingRef == body.TransferReference)
	if replay {
		p, lerr := s.loadPayout(ctx, tx, id)
		if lerr != nil {
			s.serverError(w, lerr)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"payout": p, "payout_engine_live": true, "replay": true})
		return
	}
	if status == "cancelled" &&
		strings.Contains(existingNote, "chargeback_clawback") &&
		decision != "rejected" {
		// The hold was consumed by a chargeback clawback.
		writeErrorFields(w, http.StatusConflict, "chargeback_debt",
			map[string]any{
				"chargeback_debt_coins": chargebackDebtCoins(ctx, tx, ownerID),
				"status":                status,
			})
		return
	}
	allowed := (decision == "approved" && status == "pending") ||
		(decision == "rejected" &&
			(status == "pending" || status == "approved")) ||
		(decision == "paid" && status == "approved")
	if !allowed {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	if body.AmountIDR != nil &&
		(amountIDR == nil || *body.AmountIDR != *amountIDR) {
		// The snapshot amount can never be overridden by hand.
		writeError(w, http.StatusBadRequest, "amount_snapshot_mismatch")
		return
	}
	if rate == nil && decision != "rejected" {
		// Pre-engine request: no coins were held, no rate snapshot.
		// Reject it and ask the creator to re-request.
		writeError(w, http.StatusConflict, "legacy_payout_request")
		return
	}
	if decision == "approved" || decision == "paid" {
		var debt int64
		_ = tx.QueryRow(ctx,
			`SELECT COALESCE(SUM(redirect_debt_coins), 0)
			   FROM plagiarism_cases
			  WHERE accused_author_id = $1 AND status = 'confirmed'`,
			ownerID).Scan(&debt)
		if debt > 0 {
			writeErrorFields(w, http.StatusConflict, "plagiarism_debt",
				map[string]any{"plagiarism_debt_coins": debt})
			return
		}
		if cbDebt := chargebackDebtCoins(ctx, tx, ownerID); cbDebt > 0 {
			writeErrorFields(w, http.StatusConflict, "chargeback_debt",
				map[string]any{"chargeback_debt_coins": cbDebt})
			return
		}
	}
	if decision == "rejected" {
		if err := returnPayoutHoldTx(ctx, tx, id, ownerID, coinsAmt, rate); err != nil {
			s.serverError(w, err)
			return
		}
		// Returned hold is collectable chargeback debt first.
		if _, err := sweepChargebackDebtTx(ctx, tx, ownerID); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if decision == "paid" {
		_, err = tx.Exec(ctx,
			`UPDATE payout_requests SET status = 'paid', note = $2,
			        transfer_reference = $3, paid_by = $4, paid_at = now(),
			        reviewed_by = $4, reviewed_at = now(),
			        updated_at = now()
			  WHERE id = $1`, id, body.Note, body.TransferReference, u.ID)
	} else {
		_, err = tx.Exec(ctx,
			`UPDATE payout_requests SET status = $2, note = $3,
			        reviewed_by = $4, reviewed_at = now(),
			        updated_at = now()
			  WHERE id = $1`, id, decision, body.Note, u.ID)
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "payout."+decision,
		"payout_request", id, map[string]any{
			"user_id": ownerID, "coins": coinsAmt,
			"amount_idr": amountIDR, "note": body.Note,
			"transfer_reference": body.TransferReference,
		}); err != nil {
		s.serverError(w, err)
		return
	}
	p, err := s.loadPayout(ctx, tx, id)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"payout": p, "payout_engine_live": true})
}

func (s *server) approvePayout(w http.ResponseWriter, r *http.Request) {
	s.reviewPayout(w, r, "approved")
}
func (s *server) rejectPayout(w http.ResponseWriter, r *http.Request) {
	s.reviewPayout(w, r, "rejected")
}
func (s *server) markPayoutPaid(w http.ResponseWriter, r *http.Request) {
	s.reviewPayout(w, r, "paid")
}

// revealPayoutDestination: POST /admin/payouts/{id}/reveal-destination
// — super_admin only, audit-logged; the one place the plaintext
// account number leaves the server (to make the manual transfer).
func (s *server) revealPayoutDestination(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !isSuperAdmin(u) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "payout_not_found")
		return
	}
	var body struct{}
	if !decodeStrict(w, r, &body, 1024, true) {
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var method, accountName, ciphertext, status string
	err = tx.QueryRow(ctx,
		`SELECT method, destination_account_name,
		        destination_ciphertext, status
		   FROM payout_requests WHERE id = $1`, id).
		Scan(&method, &accountName, &ciphertext, &status)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "payout_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if ciphertext == "" {
		writeError(w, http.StatusConflict, "destination_unavailable")
		return
	}
	plain, err := decryptPaymentSecret(s.payoutEncryptionKey(),
		"payout-destination", ciphertext)
	if err != nil {
		writeError(w, http.StatusConflict, "destination_undecryptable")
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "payout.destination_reveal",
		"payout_request", id, map[string]any{
			"method": method, "status": status,
		}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"method": method, "account_name": accountName,
		"destination": plain,
	})
}

// --- Admin settings ---------------------------------------------------------

// getPayoutSettings: GET /admin/payout-settings (staff read).
func (s *server) getPayoutSettings(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionPlatformSettingsRead) {
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"settings":   loadPayoutSettings(r.Context(), s.pool),
		"can_manage": isSuperAdmin(u),
	})
}

// patchPayoutSettings: PATCH /admin/payout-settings (super_admin).
func (s *server) patchPayoutSettings(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !isSuperAdmin(u) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	var body struct {
		Enabled        *bool  `json:"enabled"`
		RateIDRPerCoin *int64 `json:"rate_idr_per_coin"`
		MinCoins       *int64 `json:"min_coins"`
		HoldDays       *int   `json:"hold_days"`
	}
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	if body.RateIDRPerCoin != nil &&
		(*body.RateIDRPerCoin < 1 || *body.RateIDRPerCoin > 100000) ||
		body.MinCoins != nil &&
			(*body.MinCoins < 1 || *body.MinCoins > 1000000) ||
		body.HoldDays != nil &&
			(*body.HoldDays < 0 || *body.HoldDays > 365) {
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
	before := loadPayoutSettings(ctx, tx)
	after := before
	if body.Enabled != nil {
		after.Enabled = *body.Enabled
	}
	if body.RateIDRPerCoin != nil {
		after.RateIDRPerCoin = *body.RateIDRPerCoin
	}
	if body.MinCoins != nil {
		after.MinCoins = *body.MinCoins
	}
	if body.HoldDays != nil {
		after.HoldDays = *body.HoldDays
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO platform_settings (id) VALUES (1)
		 ON CONFLICT (id) DO NOTHING`); err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.Exec(ctx,
		`UPDATE platform_settings SET payout_enabled = $1,
		        payout_rate_idr_per_coin = $2, payout_min_coins = $3,
		        payout_hold_days = $4, updated_by = $5,
		        updated_at = now()
		  WHERE id = 1`,
		after.Enabled, after.RateIDRPerCoin, after.MinCoins,
		after.HoldDays, u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "payout.settings_update",
		"platform_settings", "1", map[string]any{
			"before": before, "after": after,
		}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"settings": after})
}
