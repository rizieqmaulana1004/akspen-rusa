package app

// Coin purchases (migration 000042): packages -> order -> provider
// checkout -> webhook/sandbox settlement -> ledger grant.
//
// Providers:
//   - midtrans: real Snap integration. Transaction creation is
//     server-side (POST /snap/v1/transactions, Basic auth with the
//     server key from MIDTRANS_SERVER_KEY — env only, never in code
//     or the repo); the snap_token/redirect_url are stored on the
//     order. Webhook notifications are verified with Midtrans'
//     SHA512(order_id+status_code+gross_amount+server_key)
//     signature, and coins are granted ONLY on settlement, or
//     capture with fraud_status=accept. pending/deny/expire/cancel
//     update the order status without granting.
//   - sandbox: local no-money mode, ONLY when APP_ENV=dev is set
//     explicitly (config.ResolvePaymentProvider). Checkout is a
//     frontend page that calls POST /coins/orders/{id}/sandbox-pay.
//     Responses carry provider="sandbox", mode="sandbox" so the UI
//     can label it clearly as a simulation.
//   - disabled: payments off (non-dev without a Midtrans key, or
//     PAYMENT_PROVIDER=disabled). Package listing still answers
//     with provider/mode "disabled"; order creation is 503 and
//     sandbox-pay is refused — fail closed, never free coins.
//   - xendit: stub. Selecting it without a key (or at all, until
//     the integration lands) errors clearly instead of pretending.
//
// Settlement is idempotent per order: the purchase ledger grant key
// is purchase:order:{id} and the order row is locked, so replayed
// webhooks / double sandbox-pay grant exactly once. The client only
// ever sends a package_id — coins and price are snapshotted from
// coin_packages server-side.
//
// The payment METHOD is explicit since 000068: the verified
// notification's payment_type is normalized to a coin source
// (QRIS, VA, EWALLET, ..., see coins/source.go) and stored on
// coin_orders.payment_method (+ detail: bank/acquirer) and on the
// purchase ledger row's source. It is never taken from the client —
// Snap buyers choose the method inside the hosted checkout, so a
// pending order legitimately has payment_method NULL until the
// first notification names one. GOOGLE_PLAY / ADMOB_REWARD are
// reserved sources with no crediting endpoint yet
// (coin_sources.go).

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"crypto/sha512"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"novelovia/backend/internal/coins"
)

var (
	errPaymentNotConfigured = errors.New("payments: provider not configured")
	errOrderNotPayable      = errors.New("payments: order is not payable")
)

// --- Provider abstraction -------------------------------------------------

type checkoutResult struct {
	CheckoutURL  string
	SnapToken    string
	Instructions string
}

type paymentProvider interface {
	Name() string
	// Mode is "sandbox" or "live" for UI labelling.
	Mode() string
	CreateCheckout(ctx context.Context, order coinOrder, buyerName, buyerEmail string) (checkoutResult, error)
}

func (s *server) paymentProvider() paymentProvider {
	return s.paymentProviderForBase(s.configuredFrontendBase())
}

// paymentProviderForRequest binds checkout/return URLs to the
// origin the buyer came from, so a public-host buyer never lands
// on localhost:3000 after paying.
func (s *server) paymentProviderForRequest(r *http.Request) paymentProvider {
	return s.paymentProviderForBase(s.frontendOriginForRequest(r))
}

func (s *server) paymentProviderForBase(frontendBase string) paymentProvider {
	switch s.cfg.PaymentProvider {
	case "midtrans":
		return &midtransProvider{
			serverKey:       s.cfg.MidtransServerKey,
			production:      s.cfg.MidtransIsProduction,
			frontendBaseURL: frontendBase,
			client:          &http.Client{Timeout: 15 * time.Second},
		}
	case "xendit":
		return &xenditStubProvider{secretKey: s.cfg.XenditSecretKey}
	case "sandbox":
		// Defence in depth: config already resolves sandbox to
		// disabled outside APP_ENV=dev, but a hand-built Config
		// (tests, future callers) must not reopen the free-coin
		// path either.
		if s.cfg.IsDev() {
			return &sandboxProvider{frontendBaseURL: frontendBase}
		}
		return &disabledProvider{}
	default:
		// "disabled", "" (zero-value config), or anything unknown:
		// payments off. The old default was sandbox, which meant
		// a deploy without keys minted free coins.
		return &disabledProvider{}
	}
}

// sandboxEnabled is the single gate for every local-sandbox path.
func (s *server) sandboxEnabled() bool {
	return s.cfg.PaymentProvider == "sandbox" && s.cfg.IsDev()
}

// disabledProvider: payments are off; checkout creation fails
// loudly instead of pretending to charge.
type disabledProvider struct{}

func (p *disabledProvider) Name() string { return "disabled" }
func (p *disabledProvider) Mode() string { return "disabled" }
func (p *disabledProvider) CreateCheckout(_ context.Context, _ coinOrder, _, _ string) (checkoutResult, error) {
	return checkoutResult{}, fmt.Errorf("%w: payments are disabled", errPaymentNotConfigured)
}

// sandboxProvider: local simulation, no external calls.
type sandboxProvider struct{ frontendBaseURL string }

func (p *sandboxProvider) Name() string { return "sandbox" }
func (p *sandboxProvider) Mode() string { return "sandbox" }
func (p *sandboxProvider) CreateCheckout(_ context.Context, order coinOrder, _, _ string) (checkoutResult, error) {
	return checkoutResult{
		CheckoutURL:  p.frontendBaseURL + "/coins/checkout/" + order.ID,
		Instructions: "Mode sandbox: pembayaran ini simulasi dan tidak menggunakan uang asli. Selesaikan pembayaran di halaman checkout.",
	}, nil
}

// xenditStubProvider fails loudly: no fake checkout, ever.
type xenditStubProvider struct{ secretKey string }

func (p *xenditStubProvider) Name() string { return "xendit" }
func (p *xenditStubProvider) Mode() string { return "live" }
func (p *xenditStubProvider) CreateCheckout(_ context.Context, _ coinOrder, _, _ string) (checkoutResult, error) {
	if p.secretKey == "" {
		return checkoutResult{}, fmt.Errorf("%w: XENDIT_SECRET_KEY is empty", errPaymentNotConfigured)
	}
	return checkoutResult{}, fmt.Errorf("%w: xendit checkout is not integrated yet", errPaymentNotConfigured)
}

// --- Midtrans Snap --------------------------------------------------------

const (
	midtransSnapSandboxBase    = "https://app.sandbox.midtrans.com"
	midtransSnapProductionBase = "https://app.midtrans.com"
	// Core API hosts for GET /v2/{order_id}/status (status sync).
	midtransAPISandboxBase    = "https://api.sandbox.midtrans.com"
	midtransAPIProductionBase = "https://api.midtrans.com"
)

type midtransProvider struct {
	serverKey  string
	production bool
	// frontendBaseURL (FRONTEND_BASE_URL) is where Snap sends the
	// buyer after paying; empty defaults to the local dev frontend
	// (see coinReturnURL).
	frontendBaseURL string
	client          *http.Client
	// baseURL overrides the Snap host (tests); empty = by production.
	baseURL string
	// apiBaseURL overrides the Core API host (tests).
	apiBaseURL string
}

func (p *midtransProvider) Name() string { return "midtrans" }
func (p *midtransProvider) Mode() string {
	if p.production {
		return "live"
	}
	return "sandbox"
}

func (p *midtransProvider) apiBase() string {
	if p.apiBaseURL != "" {
		return p.apiBaseURL
	}
	if p.production {
		return midtransAPIProductionBase
	}
	return midtransAPISandboxBase
}

func (p *midtransProvider) snapBase() string {
	if p.baseURL != "" {
		return p.baseURL
	}
	if p.production {
		return midtransSnapProductionBase
	}
	return midtransSnapSandboxBase
}

// coinReturnURL is where Midtrans Snap sends the buyer when the
// hosted checkout finishes, is left unfinished, or errors. It must
// ALWAYS be sent in the transaction's callbacks: without them Snap
// falls back to the dashboard's Finish Redirect URL, whose sandbox
// default is example.com — buyers landed there after paying
// (Maulana, 2026-12-15). FRONTEND_BASE_URL wins; empty (local dev)
// defaults to the local frontend's coin page, where pending orders
// auto-sync. A base URL pointing at example.com is the dashboard
// placeholder copied by mistake, never a real frontend, so it is
// treated as unset rather than honoured.
func coinReturnURL(frontendBaseURL string) string {
	base := strings.TrimSuffix(strings.TrimSpace(frontendBaseURL), "/")
	if base == "" || strings.Contains(base, "example.com") {
		return "http://localhost:3000/coins"
	}
	return base + "/coins"
}

// CreateCheckout creates a Snap transaction server-side and returns
// its token + redirect URL. gross_amount is the order's snapshotted
// IDR price; order_id is our provider_ref (unique, <= 50 chars).
func (p *midtransProvider) CreateCheckout(ctx context.Context, order coinOrder, buyerName, buyerEmail string) (checkoutResult, error) {
	if p.serverKey == "" {
		return checkoutResult{}, fmt.Errorf("%w: MIDTRANS_SERVER_KEY is empty", errPaymentNotConfigured)
	}
	payload := map[string]any{
		"transaction_details": map[string]any{
			"order_id":     order.ProviderRef,
			"gross_amount": order.PriceIDR,
		},
		"item_details": []map[string]any{{
			"id":       "akspen-rusa-coins",
			"price":    order.PriceIDR,
			"quantity": 1,
			"name":     fmt.Sprintf("%d Koin AKSPEN RUSA", order.Coins),
		}},
		"customer_details": map[string]any{
			"first_name": buyerName,
			"email":      buyerEmail,
		},
		// Return URLs are per-transaction so they never depend on
		// the Midtrans dashboard setting (sandbox default:
		// example.com). All three land on the coin page, which
		// syncs the pending order's status on arrival.
		"callbacks": map[string]any{
			"finish":   coinReturnURL(p.frontendBaseURL),
			"unfinish": coinReturnURL(p.frontendBaseURL),
			"error":    coinReturnURL(p.frontendBaseURL),
		},
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return checkoutResult{}, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost,
		p.snapBase()+"/snap/v1/transactions", bytes.NewReader(raw))
	if err != nil {
		return checkoutResult{}, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Authorization", "Basic "+
		base64.StdEncoding.EncodeToString([]byte(p.serverKey+":")))

	resp, err := p.client.Do(req)
	if err != nil {
		return checkoutResult{}, fmt.Errorf("midtrans snap create: %w", err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 64<<10))
	if err != nil {
		return checkoutResult{}, err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		// Body may echo request details; log server-side only,
		// the client gets a generic provider error.
		log.Printf("akspen-rusa: midtrans snap create failed: status=%d body=%s",
			resp.StatusCode, truncateForLog(body))
		return checkoutResult{}, fmt.Errorf("midtrans snap create: HTTP %d", resp.StatusCode)
	}
	var snap struct {
		Token       string `json:"token"`
		RedirectURL string `json:"redirect_url"`
	}
	if err := json.Unmarshal(body, &snap); err != nil {
		return checkoutResult{}, fmt.Errorf("midtrans snap create: decode: %w", err)
	}
	if snap.Token == "" || snap.RedirectURL == "" {
		return checkoutResult{}, errors.New("midtrans snap create: empty token/redirect_url")
	}
	return checkoutResult{
		CheckoutURL:  snap.RedirectURL,
		SnapToken:    snap.Token,
		Instructions: "Selesaikan pembayaran di halaman Midtrans. Koin ditambahkan otomatis setelah pembayaran terkonfirmasi.",
	}, nil
}

func truncateForLog(b []byte) string {
	const max = 512
	if len(b) > max {
		return string(b[:max]) + "…"
	}
	return string(b)
}

// midtransSignature is Midtrans' notification signature:
// SHA512(order_id + status_code + gross_amount + server_key), hex.
// gross_amount must be the exact string from the notification
// (e.g. "15000.00"), never a reformatted number.
func midtransSignature(orderID, statusCode, grossAmount, serverKey string) string {
	sum := sha512.Sum512([]byte(orderID + statusCode + grossAmount + serverKey))
	return hex.EncodeToString(sum[:])
}

func verifyMidtransSignature(orderID, statusCode, grossAmount, serverKey, signature string) bool {
	if serverKey == "" || signature == "" {
		return false
	}
	expected := midtransSignature(orderID, statusCode, grossAmount, serverKey)
	return subtle.ConstantTimeCompare(
		[]byte(strings.ToLower(signature)), []byte(expected)) == 1
}

// midtransOutcome maps a notification to an order outcome. Coins are
// granted ONLY for "paid": settlement, or capture accepted by fraud
// screening. Everything else is a status update without a grant.
func midtransOutcome(transactionStatus, fraudStatus string) string {
	switch transactionStatus {
	case "settlement":
		return "paid"
	case "capture":
		if fraudStatus == "accept" {
			return "paid"
		}
		if fraudStatus == "deny" {
			return "failed"
		}
		return "pending" // challenge: awaiting review
	case "pending", "authorize":
		return "pending"
	case "deny", "cancel", "failure":
		return "failed"
	case "expire":
		return "expired"
	case "refund", "partial_refund", "chargeback", "partial_chargeback":
		// Chargebacks claw back like refunds (Batch A): the money
		// left the platform either way. Partial variants claw a
		// proportional share (see refundAmountIDR).
		return "refunded"
	}
	return "ignore"
}

var errMidtransNotFound = errors.New("payments: midtrans transaction not found")

// fetchTransactionStatus calls Midtrans Core API
// GET /v2/{order_id}/status with Basic auth (server key). This is
// the pull counterpart of the webhook: on localhost the webhook
// can never arrive, so the owner's browser asks us to sync.
// A transaction Midtrans does not know yet (Snap opened, no payment
// method chosen) is errMidtransNotFound, not a failure.
func (p *midtransProvider) fetchTransactionStatus(ctx context.Context, providerRef string) (midtransNotification, error) {
	var notif midtransNotification
	if p.serverKey == "" {
		return notif, fmt.Errorf("%w: MIDTRANS_SERVER_KEY is empty", errPaymentNotConfigured)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet,
		p.apiBase()+"/v2/"+providerRef+"/status", nil)
	if err != nil {
		return notif, err
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Authorization", "Basic "+
		base64.StdEncoding.EncodeToString([]byte(p.serverKey+":")))
	resp, err := p.client.Do(req)
	if err != nil {
		return notif, fmt.Errorf("midtrans status: %w", err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 64<<10))
	if err != nil {
		return notif, err
	}
	if resp.StatusCode == http.StatusNotFound {
		return notif, errMidtransNotFound
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		log.Printf("akspen-rusa: midtrans status failed: status=%d body=%s",
			resp.StatusCode, truncateForLog(body))
		return notif, fmt.Errorf("midtrans status: HTTP %d", resp.StatusCode)
	}
	if err := json.Unmarshal(body, &notif); err != nil {
		return notif, fmt.Errorf("midtrans status: decode: %w", err)
	}
	// Midtrans also reports unknown transactions as HTTP 200 with
	// status_code 404 in the body.
	if notif.StatusCode == "404" || notif.TransactionStatus == "" {
		return notif, errMidtransNotFound
	}
	return notif, nil
}

// validateMidtransStatus checks a status-API response against the
// order snapshot before any state change: same order_id, signature
// valid when present (the direct TLS+Basic-auth call is already
// trusted, but a present signature must never be wrong), and
// gross_amount equal to the snapshotted price.
func validateMidtransStatus(notif midtransNotification, order coinOrder, serverKey string) error {
	if notif.OrderID != order.ProviderRef {
		return errors.New("payments: midtrans status order_id mismatch")
	}
	if notif.SignatureKey != "" &&
		!verifyMidtransSignature(notif.OrderID, notif.StatusCode,
			notif.GrossAmount, serverKey, notif.SignatureKey) {
		return errors.New("payments: midtrans status signature mismatch")
	}
	amount, ok := parseGrossAmountIDR(notif.GrossAmount)
	if !ok {
		return errors.New("payments: midtrans status amount mismatch")
	}
	if isPartialRefundStatus(notif.TransactionStatus) {
		// gross_amount may be the refunded slice (webhook shape)
		// or the original total (status API, with refunds[]).
		if amount <= 0 || amount > order.PriceIDR {
			return errors.New("payments: midtrans status amount mismatch")
		}
		return nil
	}
	if amount != order.PriceIDR {
		return errors.New("payments: midtrans status amount mismatch")
	}
	return nil
}

// parseGrossAmountIDR parses Midtrans' gross_amount ("15000.00")
// into whole rupiah for comparison with the order snapshot.
func parseGrossAmountIDR(raw string) (int64, bool) {
	f, err := strconv.ParseFloat(strings.TrimSpace(raw), 64)
	if err != nil || f < 0 || math.IsNaN(f) || math.IsInf(f, 0) {
		return 0, false
	}
	return int64(math.Round(f)), true
}

// --- Packages & orders ----------------------------------------------------

type coinPackage struct {
	ID        string `json:"id"`
	Code      string `json:"code"`
	NameID    string `json:"name_id"`
	NameEN    string `json:"name_en"`
	Coins     int    `json:"coins"`
	PriceIDR  int64  `json:"price_idr"`
	Currency  string `json:"currency"`
	SortOrder int    `json:"sort_order"`
}

type coinOrder struct {
	ID          string  `json:"id"`
	UserID      string  `json:"user_id,omitempty"`
	UserName    string  `json:"user_name,omitempty"`
	PackageID   *string `json:"package_id"`
	Coins       int     `json:"coins"`
	PriceIDR    int64   `json:"price_idr"`
	Currency    string  `json:"currency"`
	Provider    string  `json:"provider"`
	ProviderRef string  `json:"provider_ref"`
	// PaymentMethod is the normalized coin source (QRIS, VA, ...;
	// 000068), NULL until known. PaymentMethodDetail is the bank /
	// acquirer / raw payment_type behind it.
	PaymentMethod       *string         `json:"payment_method"`
	PaymentMethodDetail *string         `json:"payment_method_detail"`
	Status              string          `json:"status"`
	RefundedIDR         int64           `json:"refunded_idr"`
	RefundedCoins       int             `json:"refunded_coins"`
	PaidAt              *time.Time      `json:"paid_at"`
	RefundedAt          *time.Time      `json:"refunded_at"`
	CreatedAt           time.Time       `json:"created_at"`
	UpdatedAt           time.Time       `json:"updated_at"`
	// RedirectURL is not a column: myCoinOrders fills it from the
	// stored checkout metadata for the owner's own still-payable
	// Midtrans order so "Lanjut Bayar" can resume the payment
	// instead of landing on a check-status-only dead end. Empty
	// (omitted) everywhere else, including the admin list.
	RedirectURL string          `json:"redirect_url,omitempty"`
	metadata    json.RawMessage `json:"-"`
}

// checkoutFields extracts the stored Snap token / redirect URL.
func (o coinOrder) checkoutFields() (snapToken, redirectURL string) {
	var meta struct {
		SnapToken   string `json:"snap_token"`
		RedirectURL string `json:"redirect_url"`
	}
	_ = json.Unmarshal(o.metadata, &meta)
	return meta.SnapToken, meta.RedirectURL
}

const coinOrderCols = `o.id::text, o.user_id::text, o.package_id::text,
	o.coins, o.price_idr, o.currency, o.provider, o.provider_ref,
	o.payment_method, o.payment_method_detail,
	o.status, o.refunded_idr, o.refunded_coins,
	o.paid_at, o.refunded_at, o.created_at, o.updated_at, o.metadata`

func scanCoinOrder(row pgx.Row) (coinOrder, error) {
	var o coinOrder
	err := row.Scan(&o.ID, &o.UserID, &o.PackageID, &o.Coins, &o.PriceIDR,
		&o.Currency, &o.Provider, &o.ProviderRef,
		&o.PaymentMethod, &o.PaymentMethodDetail, &o.Status,
		&o.RefundedIDR, &o.RefundedCoins, &o.PaidAt,
		&o.RefundedAt, &o.CreatedAt, &o.UpdatedAt, &o.metadata)
	return o, err
}

// listCoinPackages: GET /coins/packages (public). Includes the
// active provider/mode so the UI can label sandbox mode clearly and
// load Snap.js with the public client key when Midtrans is on.
func (s *server) listCoinPackages(w http.ResponseWriter, r *http.Request) {
	rows, err := s.pool.Query(r.Context(),
		`SELECT id::text, code, name_id, name_en, coins, price_idr, currency, sort_order
		   FROM coin_packages WHERE is_active
		  ORDER BY sort_order ASC, price_idr ASC`)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	packages := []coinPackage{}
	for rows.Next() {
		var p coinPackage
		if err := rows.Scan(&p.ID, &p.Code, &p.NameID, &p.NameEN, &p.Coins,
			&p.PriceIDR, &p.Currency, &p.SortOrder); err != nil {
			s.serverError(w, err)
			return
		}
		packages = append(packages, p)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	provider := s.paymentProvider()
	body := map[string]any{
		"packages":         packages,
		"provider":         provider.Name(),
		"mode":             provider.Mode(),
		"sandbox":          provider.Mode() == "sandbox",
		"payments_enabled": provider.Name() != "disabled",
	}
	if provider.Name() == "midtrans" && s.cfg.MidtransClientKey != "" {
		body["midtrans_client_key"] = s.cfg.MidtransClientKey
	}
	writeJSON(w, http.StatusOK, body)
}

type createCoinOrderBody struct {
	PackageID      string `json:"package_id"`
	IdempotencyKey string `json:"idempotency_key"`
}

// createCoinOrder: POST /coins/orders {package_id, idempotency_key?}.
// Creates a pending order snapshotting the package, then asks the
// provider for a checkout. A replayed idempotency_key returns the
// original order (with its stored checkout) instead of a second one.
func (s *server) createCoinOrder(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if s.rejectIfSuspended(w, r, u) {
		return
	}
	var body createCoinOrderBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	if !uuidRe.MatchString(body.PackageID) ||
		len(body.IdempotencyKey) > 200 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	provider := s.paymentProviderForRequest(r)
	// Fail before creating anything when the provider cannot charge:
	// a pending order that can never be paid is worse than an error.
	if provider.Name() == "midtrans" && s.cfg.MidtransServerKey == "" {
		writeError(w, http.StatusServiceUnavailable, "payment_not_configured")
		return
	}
	if provider.Name() == "xendit" || provider.Name() == "disabled" {
		writeError(w, http.StatusServiceUnavailable, "payment_not_configured")
		return
	}
	ctx := r.Context()

	// replayOrder renders an existing order for a repeated
	// idempotency key. The same key with a DIFFERENT package is a
	// client bug, not a replay: 409 instead of silently returning
	// an order for another package. A concurrent creator may not
	// have stored its Snap checkout yet; poll briefly so the
	// replay carries the same checkout_url/token as the original.
	replayOrder := func(existing coinOrder) {
		if existing.PackageID == nil || *existing.PackageID != body.PackageID {
			writeError(w, http.StatusConflict, "idempotency_mismatch")
			return
		}
		for i := 0; i < 20 && existing.Provider == "midtrans" &&
			existing.Status == "pending"; i++ {
			if tok, _ := existing.checkoutFields(); tok != "" {
				break
			}
			select {
			case <-ctx.Done():
				return
			case <-time.After(100 * time.Millisecond):
			}
			fresh, err := scanCoinOrder(s.pool.QueryRow(ctx,
				`SELECT `+coinOrderCols+` FROM coin_orders o WHERE o.id = $1`,
				existing.ID))
			if err != nil {
				break
			}
			existing = fresh
		}
		s.writeOrderCheckout(w, existing, http.StatusOK)
	}

	if body.IdempotencyKey != "" {
		existing, err := scanCoinOrder(s.pool.QueryRow(ctx,
			`SELECT `+coinOrderCols+` FROM coin_orders o
			  WHERE o.user_id = $1 AND o.idempotency_key = $2`,
			u.ID, body.IdempotencyKey))
		if err == nil {
			replayOrder(existing)
			return
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			s.serverError(w, err)
			return
		}
	}

	var pkg coinPackage
	err := s.pool.QueryRow(ctx,
		`SELECT id::text, code, name_id, name_en, coins, price_idr, currency, sort_order
		   FROM coin_packages WHERE id = $1 AND is_active`, body.PackageID).
		Scan(&pkg.ID, &pkg.Code, &pkg.NameID, &pkg.NameEN, &pkg.Coins,
			&pkg.PriceIDR, &pkg.Currency, &pkg.SortOrder)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "package_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}

	orderID, err := newFamilyID() // UUIDv4, same helper as auth families
	if err != nil {
		s.serverError(w, err)
		return
	}
	providerRef := orderID
	if provider.Name() == "midtrans" {
		// Midtrans order_id: unique, max 50 chars.
		providerRef = "NVL-" + strings.ReplaceAll(orderID, "-", "")
	}
	idempotencyKey := body.IdempotencyKey
	if idempotencyKey == "" {
		idempotencyKey = "order:" + orderID
	}
	// payment_method (000068): only the sandbox simulation knows
	// its "method" up front; a Midtrans buyer picks QRIS/VA/etc.
	// inside Snap, so it stays NULL until a verified notification
	// names it. Never accepted from the client.
	var paymentMethod any
	if provider.Name() == "sandbox" {
		paymentMethod = string(coins.SourceSandbox)
	}
	order, err := scanCoinOrder(s.pool.QueryRow(ctx,
		`INSERT INTO coin_orders
		   (id, user_id, package_id, coins, price_idr, currency,
		    provider, provider_ref, idempotency_key, payment_method)
		 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
		 RETURNING id::text, user_id::text, package_id::text, coins,
		   price_idr, currency, provider, provider_ref,
		   payment_method, payment_method_detail, status,
		   refunded_idr, refunded_coins, paid_at,
		   refunded_at, created_at, updated_at, metadata`,
		orderID, u.ID, pkg.ID, pkg.Coins, pkg.PriceIDR, pkg.Currency,
		provider.Name(), providerRef, idempotencyKey, paymentMethod))
	if err != nil {
		// Race (Batch A): two concurrent creates with the same
		// idempotency key both passed the lookup above; the loser
		// hits UNIQUE(user_id, idempotency_key). That is a replay,
		// not a 500 — return the winner's order.
		var pgErr *pgconn.PgError
		if body.IdempotencyKey != "" && errors.As(err, &pgErr) &&
			pgErr.Code == "23505" {
			existing, ferr := scanCoinOrder(s.pool.QueryRow(ctx,
				`SELECT `+coinOrderCols+` FROM coin_orders o
				  WHERE o.user_id = $1 AND o.idempotency_key = $2`,
				u.ID, body.IdempotencyKey))
			if ferr == nil {
				replayOrder(existing)
				return
			}
		}
		s.serverError(w, err)
		return
	}

	checkout, err := provider.CreateCheckout(ctx, order, u.DisplayName, u.Email)
	if err != nil {
		// The order can never be paid through this checkout; close
		// it so it does not linger as a payable pending row.
		_, _ = s.pool.Exec(ctx,
			`UPDATE coin_orders SET status = 'failed', updated_at = now()
			  WHERE id = $1 AND status = 'pending'`, order.ID)
		if errors.Is(err, errPaymentNotConfigured) {
			writeError(w, http.StatusServiceUnavailable, "payment_not_configured")
			return
		}
		log.Printf("akspen-rusa: payment checkout failed: provider=%s order=%s err=%v",
			provider.Name(), order.ID, err)
		writeError(w, http.StatusBadGateway, "payment_provider_error")
		return
	}
	if checkout.SnapToken != "" || checkout.CheckoutURL != "" {
		meta, _ := json.Marshal(map[string]any{
			"snap_token": checkout.SnapToken, "redirect_url": checkout.CheckoutURL,
		})
		if _, err := s.pool.Exec(ctx,
			`UPDATE coin_orders SET metadata = $2::jsonb, updated_at = now()
			  WHERE id = $1`, order.ID, string(meta)); err != nil {
			s.serverError(w, err)
			return
		}
		order.metadata = meta
	}
	s.writeOrderCheckout(w, order, http.StatusCreated)
}

// writeOrderCheckout renders the create/replay order response.
func (s *server) writeOrderCheckout(w http.ResponseWriter, order coinOrder, status int) {
	snapToken, redirectURL := order.checkoutFields()
	checkoutURL := redirectURL
	instructions := ""
	switch order.Provider {
	case "sandbox":
		checkoutURL = s.cfg.FrontendBaseURL + "/coins/checkout/" + order.ID
		instructions = "Mode sandbox: pembayaran ini simulasi dan tidak menggunakan uang asli. Selesaikan pembayaran di halaman checkout."
	case "midtrans":
		instructions = "Selesaikan pembayaran di halaman Midtrans. Koin ditambahkan otomatis setelah pembayaran terkonfirmasi."
	}
	// Mode follows the ORDER's provider, not today's config: an
	// idempotent replay after a config change must not relabel a
	// sandbox order as live (or vice versa).
	mode := "sandbox"
	if order.Provider == "midtrans" && s.cfg.MidtransIsProduction {
		mode = "live"
	}
	body := map[string]any{
		"order_id":     order.ID,
		"order":        order,
		"provider":     order.Provider,
		"mode":         mode,
		"sandbox":      mode == "sandbox",
		"checkout_url": checkoutURL,
		"instructions": instructions,
	}
	if snapToken != "" {
		body["snap_token"] = snapToken
	}
	writeJSON(w, status, body)
}

// settleOrderPaid is settleOrderPaidSource with the source derived
// from the order row itself (sandbox simulation, or a method an
// earlier pending notification already recorded).
func (s *server) settleOrderPaid(ctx context.Context, orderID string) (coinOrder, int64, bool, error) {
	return s.settleOrderPaidSource(ctx, orderID, "", "")
}

// settleOrderPaidSource marks an order paid and grants its coins
// exactly once (order row lock + purchase:order:{id} ledger key),
// recording the payment method (000068) on the order and as the
// ledger row's source in the same transaction. source/detail come
// from the verified provider notification ("" = derive from the
// order row; a sandbox order settles as SANDBOX). Already
// paid/refunded orders return granted=false with the current
// balance; failed/expired orders are errOrderNotPayable.
func (s *server) settleOrderPaidSource(ctx context.Context, orderID string, source coins.Source, detail string) (order coinOrder, balance int64, granted bool, err error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return order, 0, false, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	order, err = scanCoinOrder(tx.QueryRow(ctx,
		`SELECT `+coinOrderCols+` FROM coin_orders o WHERE o.id = $1 FOR UPDATE`, orderID))
	if err != nil {
		return order, 0, false, err
	}
	switch order.Status {
	case "paid", "refunded", "partially_refunded":
		// Replay: no grant, but a settlement notification may be
		// the first to name the method (e.g. the order settled via
		// status sync, or pre-000068). Record it; money already
		// moved exactly once either way.
		if source != "" {
			if _, err := tx.Exec(ctx,
				`UPDATE coin_orders SET payment_method = $2,
				        payment_method_detail = COALESCE($3, payment_method_detail),
				        updated_at = now()
				  WHERE id = $1`, order.ID, string(source),
				nullableDetail(detail)); err != nil {
				return order, 0, false, err
			}
			m := string(source)
			order.PaymentMethod = &m
			if detail != "" {
				order.PaymentMethodDetail = &detail
			}
		}
		balance, err = coinBalance(ctx, tx, order.UserID)
		if err != nil {
			return order, 0, false, err
		}
		return order, balance, false, tx.Commit(ctx)
	case "pending":
		// fall through to settlement
	default:
		return order, 0, false, errOrderNotPayable
	}
	source, detail = orderSettlementSource(order, source, detail)
	if _, err := tx.Exec(ctx,
		`UPDATE coin_orders SET status = 'paid', paid_at = now(), updated_at = now(),
		        payment_method = COALESCE($2, payment_method),
		        payment_method_detail = COALESCE($3, payment_method_detail)
		  WHERE id = $1`, order.ID,
		nullableSource(source), nullableDetail(detail)); err != nil {
		return order, 0, false, err
	}
	balance, granted, err = grantCoinsTxSource(ctx, tx, order.UserID, int64(order.Coins),
		coins.KindPurchase, "purchase:order:"+order.ID, "coin_order", order.ID,
		map[string]any{"provider": order.Provider, "provider_ref": order.ProviderRef,
			"price_idr": order.PriceIDR, "payment_method": string(source),
			"payment_method_detail": detail}, source)
	if err != nil {
		return order, 0, false, err
	}
	if err := tx.Commit(ctx); err != nil {
		return order, 0, false, err
	}
	order.Status = "paid"
	if source != "" {
		m := string(source)
		order.PaymentMethod = &m
	}
	if detail != "" {
		order.PaymentMethodDetail = &detail
	}
	return order, balance, granted, nil
}

// orderSettlementSource resolves the method a settlement records:
// the verified notification's source wins, then a method recorded
// by an earlier pending notification, then SANDBOX for simulated
// orders. Anything else stays "" (unknown, e.g. xendit stub) rather
// than inventing a method.
func orderSettlementSource(order coinOrder, source coins.Source, detail string) (coins.Source, string) {
	if source != "" {
		return source, detail
	}
	if order.PaymentMethod != nil && *order.PaymentMethod != "" {
		detail = ""
		if order.PaymentMethodDetail != nil {
			detail = *order.PaymentMethodDetail
		}
		return coins.Source(*order.PaymentMethod), detail
	}
	if order.Provider == "sandbox" {
		return coins.SourceSandbox, ""
	}
	return "", ""
}

func nullableSource(source coins.Source) any {
	if source == "" {
		return nil
	}
	return string(source)
}

func nullableDetail(detail string) any {
	if detail == "" {
		return nil
	}
	return detail
}

// recordOrderPaymentMethod stores the method a verified
// notification named (000068). overwrite=false keeps the first
// recorded method (pending/failed notifications); settlement and
// refund notifications overwrite, because the method that actually
// moved money is the truth even if the buyer first opened a VA and
// then paid by QRIS on the same Snap transaction.
func (s *server) recordOrderPaymentMethod(ctx context.Context, orderID string, source coins.Source, detail string, overwrite bool) error {
	if source == "" {
		return nil
	}
	if overwrite {
		_, err := s.pool.Exec(ctx,
			`UPDATE coin_orders SET payment_method = $2,
			        payment_method_detail = COALESCE($3, payment_method_detail),
			        updated_at = now()
			  WHERE id = $1`, orderID, string(source), nullableDetail(detail))
		return err
	}
	_, err := s.pool.Exec(ctx,
		`UPDATE coin_orders SET payment_method = $2,
		        payment_method_detail = COALESCE($3, payment_method_detail),
		        updated_at = now()
		  WHERE id = $1 AND payment_method IS NULL`,
		orderID, string(source), nullableDetail(detail))
	return err
}

// sandboxPayCoinOrder: POST /coins/orders/{id}/sandbox-pay. Only in
// local sandbox mode, only the order's owner. Idempotent.
func (s *server) sandboxPayCoinOrder(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !s.sandboxEnabled() {
		// Fail closed (Batch A): sandbox-pay exists only in
		// APP_ENV=dev with the sandbox provider selected.
		writeError(w, http.StatusForbidden, "sandbox_disabled")
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "order_not_found")
		return
	}
	var ownerID, provider string
	err := s.pool.QueryRow(r.Context(),
		`SELECT user_id::text, provider FROM coin_orders WHERE id = $1`, id).
		Scan(&ownerID, &provider)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && ownerID != u.ID) {
		writeError(w, http.StatusNotFound, "order_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if provider != "sandbox" {
		writeError(w, http.StatusForbidden, "sandbox_disabled")
		return
	}
	order, balance, granted, err := s.settleOrderPaid(r.Context(), id)
	if errors.Is(err, errOrderNotPayable) {
		writeError(w, http.StatusConflict, "order_not_payable")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	_, paid, free, err := coinBalanceSplit(r.Context(), s.pool, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"order": order, "balance": balance, "granted": granted,
		"paid_balance": paid, "free_balance": free,
		"provider": "sandbox", "mode": "sandbox", "sandbox": true,
	})
}

// myCoinOrders: GET /me/coin-orders — own purchase history.
func (s *server) myCoinOrders(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	limit, ok := parseAdminLimit(w, r, 50, 200)
	if !ok {
		return
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT `+coinOrderCols+` FROM coin_orders o
		  WHERE o.user_id = $1 ORDER BY o.created_at DESC LIMIT $2`, u.ID, limit)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	orders := []coinOrder{}
	for rows.Next() {
		o, err := scanCoinOrder(rows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		o.UserID = "" // own history; no need to echo it back
		if o.Provider == "midtrans" &&
			(o.Status == "pending" || o.Status == "unpaid") {
			_, o.RedirectURL = o.checkoutFields()
		}
		orders = append(orders, o)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"orders": orders})
}

// --- Webhooks -------------------------------------------------------------

// paymentWebhook: POST /payments/webhook/{provider}. Unauthenticated
// by session; authenticity comes from the provider signature only,
// verified before any state change. Always idempotent: Midtrans
// retries notifications, and replays must neither double-grant nor
// downgrade a settled order.
func (s *server) paymentWebhook(w http.ResponseWriter, r *http.Request) {
	provider := chi.URLParam(r, "provider")
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 64<<10))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	switch provider {
	case "midtrans":
		s.midtransWebhook(w, r, body)
	case "xendit":
		s.genericPaymentWebhook(w, r, body)
	default:
		// Includes "sandbox": local mode settles via sandbox-pay,
		// never via an unauthenticated webhook.
		writeError(w, http.StatusNotFound, "not_found")
	}
}

type midtransNotification struct {
	OrderID           string `json:"order_id"`
	StatusCode        string `json:"status_code"`
	GrossAmount       string `json:"gross_amount"`
	SignatureKey      string `json:"signature_key"`
	TransactionStatus string `json:"transaction_status"`
	FraudStatus       string `json:"fraud_status"`
	PaymentType       string `json:"payment_type"`
	TransactionID     string `json:"transaction_id"`
	TransactionTime   string `json:"transaction_time"`
	// RefundAmount is present on some refund notifications; the
	// status API instead lists Refunds. Either way the refunded
	// rupiah drives the proportional coin clawback.
	RefundAmount string `json:"refund_amount"`
	Refunds      []struct {
		RefundAmount string `json:"refund_amount"`
	} `json:"refunds"`
	// Method detail fields (000068): which bank's VA, which QRIS
	// acquirer, which store. Only read after signature
	// verification, like everything else in the notification.
	VANumbers []struct {
		Bank     string `json:"bank"`
		VANumber string `json:"va_number"`
	} `json:"va_numbers"`
	PermataVANumber string `json:"permata_va_number"`
	BillKey         string `json:"bill_key"`    // echannel (Mandiri)
	BillerCode      string `json:"biller_code"` // echannel (Mandiri)
	Acquirer        string `json:"acquirer"`    // qris
	Store           string `json:"store"`       // cstore
	Bank            string `json:"bank"`        // credit_card
}

// midtransPaymentSource normalizes a verified notification's
// payment_type to a coin source + detail (000068). QRIS and VA are
// the methods offered today; other Snap methods map truthfully so
// a dashboard change can never mislabel revenue, and an unknown
// future payment_type lands in OTHER with the raw type as detail
// (still a paid purchase — settlement rules are unchanged).
// Returns "" when the notification names no method.
func midtransPaymentSource(notif midtransNotification) (coins.Source, string) {
	switch strings.ToLower(strings.TrimSpace(notif.PaymentType)) {
	case "":
		return "", ""
	case "qris":
		return coins.SourceQRIS, sanitizeMethodDetail(notif.Acquirer)
	case "bank_transfer":
		if len(notif.VANumbers) > 0 {
			return coins.SourceVA, sanitizeMethodDetail(notif.VANumbers[0].Bank)
		}
		if notif.PermataVANumber != "" {
			return coins.SourceVA, "permata"
		}
		return coins.SourceVA, ""
	case "echannel":
		// Mandiri bill payment: a virtual-account-style code.
		return coins.SourceVA, "mandiri"
	case "gopay", "shopeepay", "dana", "ovo", "linkaja", "qris_gopay":
		return coins.SourceEWallet,
			sanitizeMethodDetail(strings.ToLower(notif.PaymentType))
	case "credit_card":
		return coins.SourceCard, sanitizeMethodDetail(notif.Bank)
	case "cstore":
		return coins.SourceConvenienceStore, sanitizeMethodDetail(notif.Store)
	case "akulaku", "kredivo":
		return coins.SourcePaylater,
			sanitizeMethodDetail(strings.ToLower(notif.PaymentType))
	default:
		return coins.SourceOther,
			sanitizeMethodDetail(strings.ToLower(notif.PaymentType))
	}
}

// sanitizeMethodDetail keeps a provider-supplied detail token
// (bank/acquirer/store name) to a short lowercase slug; anything
// else is dropped rather than stored.
func sanitizeMethodDetail(raw string) string {
	raw = strings.ToLower(strings.TrimSpace(raw))
	if len(raw) > 64 {
		raw = raw[:64]
	}
	for _, r := range raw {
		if (r < 'a' || r > 'z') && (r < '0' || r > '9') && r != '_' && r != '-' {
			return ""
		}
	}
	return raw
}

// isPartialRefundStatus reports the partial refund/chargeback
// statuses, whose gross_amount is the refunded amount rather than
// the order total.
func isPartialRefundStatus(status string) bool {
	return status == "partial_refund" || status == "partial_chargeback"
}

// refundAmountIDR extracts how many rupiah a refund/chargeback
// notification returns: explicit refund_amount, else the status
// API's refunds[] sum (cumulative there), else gross_amount for
// partial statuses, else the full order price. cumulative=true
// means the amount is the total refunded so far (status API),
// false means this event's increment (webhook).
func refundAmountIDR(notif midtransNotification, order coinOrder) (amount int64, cumulative bool) {
	if v, ok := parseGrossAmountIDR(notif.RefundAmount); ok && v > 0 {
		return v, false
	}
	if len(notif.Refunds) > 0 {
		var total int64
		for _, rf := range notif.Refunds {
			if v, ok := parseGrossAmountIDR(rf.RefundAmount); ok {
				total += v
			}
		}
		if total > 0 {
			return total, true
		}
	}
	if isPartialRefundStatus(notif.TransactionStatus) {
		if v, ok := parseGrossAmountIDR(notif.GrossAmount); ok && v > 0 {
			return v, false
		}
	}
	return order.PriceIDR, true
}

// refundCoinsForIDR is the proportional coin clawback target for a
// cumulative refunded amount: round(coins * refunded / price), so
// refunding the full price claws exactly all coins and partial
// refunds converge without drift.
func refundCoinsForIDR(coins int, priceIDR, refundedIDR int64) int {
	if coins <= 0 || priceIDR <= 0 || refundedIDR <= 0 {
		return 0
	}
	if refundedIDR >= priceIDR {
		return coins
	}
	return int((int64(coins)*refundedIDR + priceIDR/2) / priceIDR)
}

func (s *server) midtransWebhook(w http.ResponseWriter, r *http.Request, body []byte) {
	if s.cfg.MidtransServerKey == "" {
		// Fail closed: without the server key no signature can be
		// verified, so no notification can be trusted.
		writeError(w, http.StatusServiceUnavailable, "payment_not_configured")
		return
	}
	var notif midtransNotification
	if err := json.Unmarshal(body, &notif); err != nil || notif.OrderID == "" {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if !verifyMidtransSignature(notif.OrderID, notif.StatusCode,
		notif.GrossAmount, s.cfg.MidtransServerKey, notif.SignatureKey) {
		log.Printf("akspen-rusa: midtrans webhook signature mismatch: order_id=%s", notif.OrderID)
		writeError(w, http.StatusForbidden, "invalid_signature")
		return
	}
	ctx := r.Context()
	order, err := scanCoinOrder(s.pool.QueryRow(ctx,
		`SELECT `+coinOrderCols+` FROM coin_orders o
		  WHERE o.provider = 'midtrans' AND o.provider_ref = $1`, notif.OrderID))
	if errors.Is(err, pgx.ErrNoRows) {
		// Signature is valid, so this really is Midtrans (e.g. a
		// dashboard test notification, or another app's order on a
		// shared account). Acknowledge so it stops retrying.
		log.Printf("akspen-rusa: midtrans webhook for unknown order_id=%s (ignored)", notif.OrderID)
		writeJSON(w, http.StatusOK, map[string]any{"ignored": true})
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	// The amount Midtrans settled must equal the order snapshot; a
	// mismatch means the notification is not for this order's price.
	// Partial refund/chargeback notifications are the exception:
	// their gross_amount is the refunded slice, so it must be a
	// positive amount no larger than the snapshot.
	amount, amountOK := parseGrossAmountIDR(notif.GrossAmount)
	amountValid := amountOK && amount == order.PriceIDR
	if isPartialRefundStatus(notif.TransactionStatus) {
		amountValid = amountOK && amount > 0 && amount <= order.PriceIDR
	}
	if !amountValid {
		log.Printf("akspen-rusa: midtrans webhook amount mismatch: order=%s gross=%s snapshot=%d",
			order.ID, notif.GrossAmount, order.PriceIDR)
		writeError(w, http.StatusBadRequest, "amount_mismatch")
		return
	}

	status, _, _, err := s.applyMidtransOutcome(ctx, order, notif, "midtrans_webhook")
	if errors.Is(err, coins.ErrInsufficientBalance) {
		// Refund/chargeback clawback could not be covered by the
		// paid bucket; refundOrderAmount already flagged the order
		// for staff. Ack (200) so Midtrans stops retrying — a 500
		// retry loop cannot mint the missing coins (Batch A).
		log.Printf("akspen-rusa: midtrans refund clawback flagged: order=%s status=%s",
			order.ID, status)
		writeJSON(w, http.StatusOK, map[string]any{
			"status": status, "clawback_flagged": true,
		})
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if status == "" {
		writeJSON(w, http.StatusOK, map[string]any{"ignored": true})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"status": status})
}

// applyMidtransOutcome is the single settlement path shared by the
// webhook (push) and the owner status sync (pull): paid settles via
// settleOrderPaid (order lock + purchase:order:{id} ledger key, so
// grants happen exactly once however often either path runs),
// refunded claws back, pending/failed/expired only update a pending
// order and never downgrade a settled one. status "" = ignored.
func (s *server) applyMidtransOutcome(ctx context.Context, order coinOrder, notif midtransNotification, source string) (status string, balance int64, granted bool, err error) {
	method, methodDetail := midtransPaymentSource(notif)
	switch midtransOutcome(notif.TransactionStatus, notif.FraudStatus) {
	case "paid":
		// Settlement records the method atomically with the grant
		// (settleOrderPaidSource), overwriting any method a
		// pending notification recorded earlier.
		settled, bal, gr, err := s.settleOrderPaidSource(ctx, order.ID, method, methodDetail)
		if errors.Is(err, errOrderNotPayable) {
			// Paid for a failed/expired order (e.g. expired
			// locally, settled at Midtrans anyway): money
			// moved, so resurrect to paid and grant — refusing
			// would keep the user's money without coins.
			settled, err = s.forceSettleOrderPaidSource(ctx, order.ID, method, methodDetail)
			if err == nil {
				bal, err = coinBalance(ctx, s.pool, order.UserID)
			}
		}
		if err != nil {
			return "", 0, false, err
		}
		return settled.Status, bal, gr, nil
	case "refunded":
		// The refund notification names the method that moved the
		// money back; record it (overwrite) for attribution. The
		// clawback itself is unchanged.
		if err := s.recordOrderPaymentMethod(ctx, order.ID, method, methodDetail, true); err != nil {
			return "", 0, false, err
		}
		amountIDR, cumulative := refundAmountIDR(notif, order)
		// Dedupe key for webhook replays: identical notifications
		// (same transaction, status, amount, time) claw once.
		dedupe := ""
		if source == "midtrans_webhook" {
			dedupe = notif.TransactionID + "|" + notif.TransactionStatus +
				"|" + notif.GrossAmount + "|" + notif.TransactionTime
		}
		status, err := s.refundOrderAmount(ctx, order.ID, amountIDR,
			cumulative, dedupe, "", source)
		if err != nil {
			return status, 0, false, err
		}
		bal, err := coinBalance(ctx, s.pool, order.UserID)
		return status, bal, false, err
	case "pending", "failed", "expired":
		// A pending VA/QRIS notification already names the method
		// the buyer chose; record the first one seen (settlement
		// may still overwrite it). No coins move here.
		if err := s.recordOrderPaymentMethod(ctx, order.ID, method, methodDetail, false); err != nil {
			return "", 0, false, err
		}
		outcome := midtransOutcome(notif.TransactionStatus, notif.FraudStatus)
		if _, err := s.pool.Exec(ctx,
			`UPDATE coin_orders SET status = $2, updated_at = now()
			  WHERE id = $1 AND status = 'pending'`, order.ID, outcome); err != nil {
			return "", 0, false, err
		}
		// Report the stored status, not the outcome: a settled
		// order must not be reported downgraded.
		var stored string
		if err := s.pool.QueryRow(ctx,
			`SELECT status FROM coin_orders WHERE id = $1`, order.ID).Scan(&stored); err != nil {
			return "", 0, false, err
		}
		bal, err := coinBalance(ctx, s.pool, order.UserID)
		return stored, bal, false, err
	default:
		return "", 0, false, nil
	}
}

// syncCoinOrderStatus: POST /coins/orders/{id}/sync-status (own
// order only). Pulls the transaction status from Midtrans and runs
// it through the exact webhook settlement path — this is what makes
// coins land on localhost, where Midtrans cannot reach the webhook.
// Without a Midtrans key (local sandbox orders) it answers clearly
// that this is sandbox mode and nothing was synced.
func (s *server) syncCoinOrderStatus(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "order_not_found")
		return
	}
	ctx := r.Context()
	order, err := scanCoinOrder(s.pool.QueryRow(ctx,
		`SELECT `+coinOrderCols+` FROM coin_orders o WHERE o.id = $1`, id))
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && order.UserID != u.ID) {
		writeError(w, http.StatusNotFound, "order_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	balance, err := coinBalance(ctx, s.pool, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if order.Provider != "midtrans" || s.cfg.MidtransServerKey == "" {
		order.UserID = ""
		writeJSON(w, http.StatusOK, map[string]any{
			"order": order, "status": order.Status, "balance": balance,
			"granted": false, "synced": false,
			"provider": order.Provider, "mode": "sandbox", "sandbox": true,
			"message": "Mode sandbox: pembayaran asli belum aktif, status pesanan tidak disinkronkan ke Midtrans.",
		})
		return
	}
	mode := "sandbox"
	if s.cfg.MidtransIsProduction {
		mode = "live"
	}
	respond := func(status string, bal int64, granted, synced bool, txStatus string) {
		order.Status = status
		order.UserID = ""
		writeJSON(w, http.StatusOK, map[string]any{
			"order": order, "status": status, "balance": bal,
			"granted": granted, "synced": synced,
			"provider": "midtrans", "mode": mode, "sandbox": mode == "sandbox",
			"transaction_status": txStatus,
		})
	}
	// Already settled: the ledger grant is final, no API call needed.
	if order.Status == "paid" || order.Status == "refunded" {
		respond(order.Status, balance, false, false, "")
		return
	}
	provider := &midtransProvider{
		serverKey:  s.cfg.MidtransServerKey,
		production: s.cfg.MidtransIsProduction,
		client:     &http.Client{Timeout: 15 * time.Second},
	}
	notif, err := provider.fetchTransactionStatus(ctx, order.ProviderRef)
	if errors.Is(err, errMidtransNotFound) {
		// Snap opened but no payment chosen yet: still pending.
		respond(order.Status, balance, false, true, "not_found")
		return
	}
	if err != nil {
		log.Printf("akspen-rusa: midtrans status sync failed: order=%s err=%v", order.ID, err)
		writeError(w, http.StatusBadGateway, "payment_provider_error")
		return
	}
	if err := validateMidtransStatus(notif, order, s.cfg.MidtransServerKey); err != nil {
		log.Printf("akspen-rusa: midtrans status sync rejected: order=%s err=%v", order.ID, err)
		writeError(w, http.StatusBadGateway, "payment_provider_error")
		return
	}
	status, bal, granted, err := s.applyMidtransOutcome(ctx, order, notif, "midtrans_status_sync")
	if errors.Is(err, coins.ErrInsufficientBalance) {
		// Refund clawback blocked; order stays paid (flagged for
		// staff in refundOrder). Not the owner's error to retry.
		respond(status, balance, false, true, notif.TransactionStatus)
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if status == "" {
		status, bal = order.Status, balance
	}
	respond(status, bal, granted, true, notif.TransactionStatus)
}

// forceSettleOrderPaidSource settles a failed/expired order whose
// payment nevertheless arrived (see midtransWebhook), recording
// the verified method like settleOrderPaidSource. Same idempotent
// grant.
func (s *server) forceSettleOrderPaidSource(ctx context.Context, orderID string, source coins.Source, detail string) (coinOrder, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return coinOrder{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	order, err := scanCoinOrder(tx.QueryRow(ctx,
		`SELECT `+coinOrderCols+` FROM coin_orders o WHERE o.id = $1 FOR UPDATE`, orderID))
	if err != nil {
		return order, err
	}
	if order.Status == "paid" || order.Status == "refunded" ||
		order.Status == "partially_refunded" {
		return order, tx.Commit(ctx)
	}
	source, detail = orderSettlementSource(order, source, detail)
	if _, err := tx.Exec(ctx,
		`UPDATE coin_orders SET status = 'paid', paid_at = COALESCE(paid_at, now()),
		        payment_method = COALESCE($2, payment_method),
		        payment_method_detail = COALESCE($3, payment_method_detail),
		        updated_at = now() WHERE id = $1`, order.ID,
		nullableSource(source), nullableDetail(detail)); err != nil {
		return order, err
	}
	if _, _, err := grantCoinsTxSource(ctx, tx, order.UserID, int64(order.Coins),
		coins.KindPurchase, "purchase:order:"+order.ID, "coin_order", order.ID,
		map[string]any{"provider": order.Provider, "provider_ref": order.ProviderRef,
			"price_idr": order.PriceIDR, "resurrected": true,
			"payment_method":        string(source),
			"payment_method_detail": detail}, source); err != nil {
		return order, err
	}
	if err := tx.Commit(ctx); err != nil {
		return order, err
	}
	order.Status = "paid"
	return order, nil
}

// refundOrder refunds whatever remains of a paid order in full
// (admin path). See refundOrderAmount.
func (s *server) refundOrder(ctx context.Context, orderID, actorID, source string) (string, error) {
	return s.refundOrderAmount(ctx, orderID, 0, true, "", actorID, source)
}

// refundOrderAmount claws back coins for a (partial) refund or
// chargeback of amountIDR rupiah — cumulative=true when amountIDR
// is the total refunded so far (status API, admin full refund),
// false for one webhook increment. amountIDR <= 0 means the full
// price. The coin target is proportional to the cumulative
// refunded share (refundCoinsForIDR).
//
// The claw is NOT limited to the buyer's paid bucket (clawback.go):
// the order's coins are attributed FIFO to where they ended up —
// buyer unspent balance, unlock revenue recipients, escrow pools
// and releases, retainer recipients, platform fees — and each
// allocation is clawed proportionally from balance, then pending
// payout holds, with any remainder kept as debt that blocks payout
// until swept. The provider refund is always recorded (status
// refunded / partially_refunded, refunded_coins = target);
// metadata pending_clawback_coins is the outstanding debt and
// ErrInsufficientBalance is returned AFTER committing when debt
// remains, so webhook callers ack instead of 500ing into a retry
// loop and admin callers answer 409 with the status. A later refund
// event or admin refund on a refunded order retries collection
// against fresh balances/attribution — idempotently, only
// target - collected per allocation.
//
// dedupeKey (webhook replays) is remembered in metadata; a repeat
// is a no-op. actorID "" = provider webhook (audit actor is the
// platform system user). Returns the resulting order status.
func (s *server) refundOrderAmount(ctx context.Context, orderID string,
	amountIDR int64, cumulative bool, dedupeKey, actorID, source string) (string, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return "", err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	order, err := scanCoinOrder(tx.QueryRow(ctx,
		`SELECT `+coinOrderCols+` FROM coin_orders o WHERE o.id = $1 FOR UPDATE`, orderID))
	if err != nil {
		return "", err
	}
	if order.Status != "paid" && order.Status != "partially_refunded" &&
		order.Status != "refunded" {
		return order.Status, errOrderNotPayable
	}

	meta := map[string]any{}
	_ = json.Unmarshal(order.metadata, &meta)
	events, _ := meta["refund_events"].([]any)
	if dedupeKey != "" {
		for _, e := range events {
			if e == dedupeKey {
				return order.Status, tx.Commit(ctx) // webhook replay
			}
		}
		events = append(events, dedupeKey)
		meta["refund_events"] = events
	}

	targetIDR := order.PriceIDR
	if amountIDR > 0 {
		if cumulative {
			targetIDR = amountIDR
			if targetIDR < order.RefundedIDR {
				targetIDR = order.RefundedIDR
			}
		} else {
			targetIDR = order.RefundedIDR + amountIDR
		}
		if targetIDR > order.PriceIDR {
			targetIDR = order.PriceIDR
		}
	}
	if order.Status == "refunded" {
		targetIDR = order.PriceIDR // retry collection at full target
	}
	targetCoins := int64(refundCoinsForIDR(order.Coins, order.PriceIDR, targetIDR))
	full := targetIDR >= order.PriceIDR
	statusAfter := "partially_refunded"
	if full {
		statusAfter = "refunded"
	}

	// Lock the buyer's balance row before attribution so a
	// concurrent spend cannot move the coins mid-simulation
	// (spends lock the same row first).
	if _, err := tx.Exec(ctx,
		`INSERT INTO coin_balances (user_id, balance) VALUES ($1, 0)
		 ON CONFLICT (user_id) DO NOTHING`, order.UserID); err != nil {
		return "", err
	}
	if _, err := tx.Exec(ctx,
		`SELECT balance FROM coin_balances WHERE user_id = $1 FOR UPDATE`,
		order.UserID); err != nil {
		return "", err
	}

	allocs, err := attributeOrderCoins(ctx, tx, order)
	if err != nil {
		return "", err
	}
	// Merge collection history: existing allocations keep their
	// collected total; a legacy pre-000056 refund debit against the
	// buyer counts as collected on the buyer allocation.
	existing := map[string]*clawAllocation{}
	{
		rows, err := tx.Query(ctx,
			`SELECT id::text, user_id::text, source_key,
			        source_ledger_id::text, kind, attributed_coins,
			        attributed_earned_coins, gross_coins,
			        target_coins, collected_coins, debt_coins, metadata
			   FROM payment_clawback_allocations
			  WHERE order_id = $1 FOR UPDATE`, order.ID)
		if err != nil {
			return "", err
		}
		for rows.Next() {
			a := &clawAllocation{OrderID: order.ID}
			var raw json.RawMessage
			if err := rows.Scan(&a.ID, &a.UserID, &a.SourceKey,
				&a.SourceLedgerID, &a.Kind, &a.Attributed,
				&a.AttributedEarned, &a.Gross, &a.Target,
				&a.Collected, &a.Debt, &raw); err != nil {
				rows.Close()
				return "", err
			}
			a.Metadata = map[string]any{}
			_ = json.Unmarshal(raw, &a.Metadata)
			existing[a.SourceKey] = a
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return "", err
		}
	}
	var legacyCollected int64
	if _, ok := existing["buyer_unspent"]; !ok {
		_ = tx.QueryRow(ctx,
			`SELECT COALESCE(-SUM(amount), 0) FROM coin_ledger
			  WHERE user_id = $1 AND kind = 'refund' AND amount < 0
			    AND idempotency_key LIKE $2`,
			order.UserID, "refund:order:"+order.ID+":%").
			Scan(&legacyCollected)
	}
	var totalCollectedBefore int64
	for _, a := range allocs {
		if prev, ok := existing[a.SourceKey]; ok {
			a.ID = prev.ID
			a.Collected = prev.Collected
			// Preserve pool gross-collection bookkeeping.
			if a.Kind == "escrow_pool" {
				if a.Metadata == nil {
					a.Metadata = map[string]any{}
				}
				a.Metadata["gross_collected"] = prev.metaInt("gross_collected")
				// Attribution is remaining pool + already
				// collected slice (conservation, clawback.go).
				a.Attributed += prev.Collected
				a.Gross += prev.metaInt("gross_collected")
			}
		}
		if a.SourceKey == "buyer_unspent" && legacyCollected > 0 {
			a.Collected += legacyCollected
		}
		totalCollectedBefore += a.Collected
	}
	// Allocations that existed before but no longer appear in
	// attribution (e.g. a pool fully drawn since) keep their row;
	// their collected total still counts against the target.
	for key, prev := range existing {
		found := false
		for _, a := range allocs {
			if a.SourceKey == key {
				found = true
				break
			}
		}
		if !found {
			prev.collectDelta = 0
			allocs = append(allocs, prev)
			totalCollectedBefore += prev.Collected
		}
	}
	sortAllocations(allocs)

	// Cumulative-proportional target per allocation, then cap the
	// total collectible delta at targetCoins - already collected
	// (attribution shifts between partial and full refunds must
	// never double-collect).
	var cumAttributed int64
	desired := make([]int64, len(allocs))
	var desiredTotal int64
	for i, a := range allocs {
		cumAttributed += a.Attributed
		target := int64(0)
		if order.Coins > 0 {
			target = (cumAttributed*targetCoins + int64(order.Coins)/2) /
				int64(order.Coins)
		}
		// Convert cumulative target to this allocation's share.
		prevCum := cumAttributed - a.Attributed
		prevTarget := int64(0)
		if order.Coins > 0 {
			prevTarget = (prevCum*targetCoins + int64(order.Coins)/2) /
				int64(order.Coins)
		}
		a.Target = target - prevTarget
		if a.Target < a.Collected {
			a.Target = a.Collected
		}
		desired[i] = a.Target - a.Collected
		desiredTotal += desired[i]
	}
	collectible := targetCoins - totalCollectedBefore
	if collectible < 0 {
		collectible = 0
	}
	if desiredTotal > collectible {
		desired = allocateProportional(collectible, desired)
	}
	for i, a := range allocs {
		a.collectDelta = desired[i]
		a.Target = a.Collected + a.collectDelta
		a.Debt = a.collectDelta
	}

	// Persist allocations before collecting so ledger rows and
	// debt always have their allocation row, even if collection
	// only partially succeeds.
	for _, a := range allocs {
		metaRaw, _ := json.Marshal(a.Metadata)
		var sourceLedgerID any
		if a.SourceLedgerID != nil {
			sourceLedgerID = *a.SourceLedgerID
		}
		err := tx.QueryRow(ctx,
			`INSERT INTO payment_clawback_allocations
			   (order_id, user_id, source_key, source_ledger_id, kind,
			    attributed_coins, attributed_earned_coins, gross_coins,
			    target_coins, collected_coins, debt_coins, metadata)
			 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb)
			 ON CONFLICT (order_id, source_key) DO UPDATE SET
			   user_id = EXCLUDED.user_id,
			   source_ledger_id = EXCLUDED.source_ledger_id,
			   kind = EXCLUDED.kind,
			   attributed_coins = EXCLUDED.attributed_coins,
			   attributed_earned_coins = EXCLUDED.attributed_earned_coins,
			   gross_coins = EXCLUDED.gross_coins,
			   target_coins = EXCLUDED.target_coins,
			   collected_coins = EXCLUDED.collected_coins,
			   debt_coins = EXCLUDED.debt_coins,
			   metadata = EXCLUDED.metadata,
			   updated_at = now()
			 RETURNING id::text`,
			order.ID, a.UserID, a.SourceKey, sourceLedgerID, a.Kind,
			a.Attributed, a.AttributedEarned, a.Gross,
			a.Target, a.Collected, a.Debt, string(metaRaw)).Scan(&a.ID)
		if err != nil {
			return "", err
		}
	}

	// Collect. sortAllocations already ordered pool -> buyer ->
	// recipients -> destroyed/unattributed.
	auditDetails := []map[string]any{}
	var totalDebt, totalCollected int64
	for _, a := range allocs {
		got, err := collectAllocationTx(ctx, tx, order, a,
			a.collectDelta, source, actorID)
		if err != nil {
			return "", err
		}
		a.Collected += got
		a.Debt = a.Target - a.Collected
		metaRaw, _ := json.Marshal(a.Metadata)
		if _, err := tx.Exec(ctx,
			`UPDATE payment_clawback_allocations
			    SET collected_coins = $2, debt_coins = $3,
			        metadata = $4::jsonb, updated_at = now()
			  WHERE id = $1`,
			a.ID, a.Collected, a.Debt, string(metaRaw)); err != nil {
			return "", err
		}
		totalDebt += a.Debt
		totalCollected += a.Collected
		auditDetails = append(auditDetails, map[string]any{
			"user_id": a.UserID, "kind": a.Kind,
			"source_key": a.SourceKey,
			"attributed": a.Attributed, "target": a.Target,
			"collected": a.Collected, "debt": a.Debt,
		})
	}

	meta["refund_clawback_failed"] = totalDebt > 0
	meta["pending_clawback_coins"] = totalDebt
	meta["clawback_target_coins"] = targetCoins
	meta["clawback_collected_coins"] = totalCollected
	metaRaw, err := json.Marshal(meta)
	if err != nil {
		return "", err
	}
	if _, err := tx.Exec(ctx,
		`UPDATE coin_orders
		    SET status = $2, refunded_idr = $3, refunded_coins = $4,
		        refunded_at = CASE WHEN $2 = 'refunded'
		                           THEN COALESCE(refunded_at, now())
		                           ELSE NULL END,
		        metadata = $5::jsonb, updated_at = now()
		  WHERE id = $1`,
		order.ID, statusAfter, targetIDR, targetCoins,
		string(metaRaw)); err != nil {
		return "", err
	}
	auditActor := actorID
	if auditActor == "" {
		auditActor = coins.PlatformUserID
	}
	action := "coin_order.refund"
	if totalDebt > 0 {
		action = "coin_order.refund_clawback_debt"
	}
	if err := auditAdminTx(ctx, tx, auditActor, action,
		"coin_order", order.ID,
		map[string]any{
			"source": source, "provider": order.Provider,
			"refunded_idr": targetIDR, "price_idr": order.PriceIDR,
			"target_coins":           targetCoins,
			"collected_coins":        totalCollected,
			"pending_clawback_coins": totalDebt,
			"user_id":                order.UserID, "status": statusAfter,
			"allocations": auditDetails,
		}); err != nil {
		return "", err
	}
	if err := tx.Commit(ctx); err != nil {
		return "", err
	}
	if totalDebt > 0 {
		return statusAfter, coins.ErrInsufficientBalance
	}
	return statusAfter, nil
}

// genericPaymentWebhook is the Xendit stub's webhook: HMAC-SHA256
// (hex, X-Webhook-Signature) over the raw body with
// PAYMENT_WEBHOOK_SECRET, fail-closed without a secret. No Xendit
// orders can be created yet, so this only ever acknowledges.
func (s *server) genericPaymentWebhook(w http.ResponseWriter, r *http.Request, body []byte) {
	secret := s.cfg.PaymentWebhookSecret
	if secret == "" {
		writeError(w, http.StatusServiceUnavailable, "payment_not_configured")
		return
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(body)
	expected := hex.EncodeToString(mac.Sum(nil))
	given := strings.ToLower(strings.TrimSpace(r.Header.Get("X-Webhook-Signature")))
	if subtle.ConstantTimeCompare([]byte(given), []byte(expected)) != 1 {
		writeError(w, http.StatusForbidden, "invalid_signature")
		return
	}
	var payload struct {
		ProviderRef string `json:"provider_ref"`
		Status      string `json:"status"`
	}
	if err := json.Unmarshal(body, &payload); err != nil || payload.ProviderRef == "" {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	ctx := r.Context()
	order, err := scanCoinOrder(s.pool.QueryRow(ctx,
		`SELECT `+coinOrderCols+` FROM coin_orders o
		  WHERE o.provider = 'xendit' AND o.provider_ref = $1`, payload.ProviderRef))
	if errors.Is(err, pgx.ErrNoRows) {
		writeJSON(w, http.StatusOK, map[string]any{"ignored": true})
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	switch payload.Status {
	case "paid":
		settled, _, _, err := s.settleOrderPaid(ctx, order.ID)
		if err != nil {
			s.serverError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"status": settled.Status})
	case "failed", "expired":
		if _, err := s.pool.Exec(ctx,
			`UPDATE coin_orders SET status = $2, updated_at = now()
			  WHERE id = $1 AND status = 'pending'`, order.ID, payload.Status); err != nil {
			s.serverError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"status": payload.Status})
	default:
		writeJSON(w, http.StatusOK, map[string]any{"ignored": true})
	}
}

// --- Admin orders / refund / ledger ---------------------------------------

// listAdminCoinOrders: GET /admin/coin-orders?status=&user_id=
// (admin + super_admin). Display names only — account emails stay
// owner-only, like /admin/users.
func (s *server) listAdminCoinOrders(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaff(w, u) {
		return
	}
	limit, ok := parseAdminLimit(w, r, 50, 200)
	if !ok {
		return
	}
	status := r.URL.Query().Get("status")
	switch status {
	case "", "pending", "paid", "failed", "expired", "refunded", "partially_refunded":
	default:
		writeError(w, http.StatusBadRequest, "invalid_query")
		return
	}
	userID := r.URL.Query().Get("user_id")
	if userID != "" && !uuidRe.MatchString(userID) {
		writeError(w, http.StatusBadRequest, "invalid_query")
		return
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT `+coinOrderCols+`, u.display_name
		   FROM coin_orders o JOIN users u ON u.id = o.user_id
		  WHERE ($1 = '' OR o.status = $1)
		    AND ($2 = '' OR o.user_id = $2::uuid)
		  ORDER BY o.created_at DESC LIMIT $3`, status, userID, limit)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	orders := []coinOrder{}
	for rows.Next() {
		var o coinOrder
		if err := rows.Scan(&o.ID, &o.UserID, &o.PackageID, &o.Coins, &o.PriceIDR,
			&o.Currency, &o.Provider, &o.ProviderRef,
			&o.PaymentMethod, &o.PaymentMethodDetail, &o.Status,
			&o.RefundedIDR, &o.RefundedCoins, &o.PaidAt,
			&o.RefundedAt, &o.CreatedAt, &o.UpdatedAt, &o.metadata, &o.UserName); err != nil {
			s.serverError(w, err)
			return
		}
		orders = append(orders, o)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"orders": orders})
}

// refundAdminCoinOrder: POST /admin/coin-orders/{id}/refund
// (super_admin only — it moves balances). Claws the buyer and every
// recipient the bought coins paid (clawback.go); uncollectable
// remainder stays as chargeback debt (409 + status, refund still
// recorded) and re-calling refund retries collection. Audited.
func (s *server) refundAdminCoinOrder(w http.ResponseWriter, r *http.Request) {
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
		writeError(w, http.StatusNotFound, "order_not_found")
		return
	}
	status, err := s.refundOrder(r.Context(), id, u.ID, "admin")
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "order_not_found")
		return
	}
	if errors.Is(err, errOrderNotPayable) {
		writeErrorFields(w, http.StatusConflict, "order_not_paid",
			map[string]any{"status": status})
		return
	}
	if errors.Is(err, coins.ErrInsufficientBalance) {
		// Refund recorded; clawback debt remains (see
		// payment_clawback_allocations). Status travels with the
		// error so the console does not claim nothing happened.
		writeErrorFields(w, http.StatusConflict, "chargeback_debt",
			map[string]any{"id": id, "status": status})
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"id": id, "status": status})
}

var coinLedgerKinds = map[string]bool{
	"checkin": true, "read_reward": true, "purchase": true,
	"unlock_spend": true, "refund": true, "adjustment": true,
	"penalty": true, "escrow_hold": true, "escrow_release": true,
	"escrow_refund": true, "revenue_share": true, "platform_fee": true,
	"retainer": true, "dispute_hold": true, "dispute_release": true,
	"event_reward": true, "referral_reward": true, "streak_bonus": true,
	"payout_hold": true, "payout_return": true,
	"gift_send": true, "gift_receive": true, "ad_reward": true,
}

type adminLedgerEntry struct {
	ID           string          `json:"id"`
	UserID       string          `json:"user_id"`
	UserName     string          `json:"user_name"`
	Amount       int64           `json:"amount"`
	PaidAmount   int64           `json:"paid_amount"`
	FreeAmount   int64           `json:"free_amount"`
	Kind         string          `json:"kind"`
	Source       *string         `json:"source"`
	RefType      *string         `json:"ref_type"`
	RefID        *string         `json:"ref_id"`
	BalanceAfter int64           `json:"balance_after"`
	Metadata     json.RawMessage `json:"metadata"`
	CreatedAt    time.Time       `json:"created_at"`
}

// listAdminCoinLedger: GET /admin/coin-ledger?user_id=&kind=
// (super_admin only — full money trail). The read itself is audited.
func (s *server) listAdminCoinLedger(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !isSuperAdmin(u) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	limit, ok := parseAdminLimit(w, r, 100, 500)
	if !ok {
		return
	}
	userID := r.URL.Query().Get("user_id")
	if userID != "" && !uuidRe.MatchString(userID) {
		writeError(w, http.StatusBadRequest, "invalid_query")
		return
	}
	kind := r.URL.Query().Get("kind")
	if kind != "" && !coinLedgerKinds[kind] {
		writeError(w, http.StatusBadRequest, "invalid_query")
		return
	}
	source := r.URL.Query().Get("source")
	if source != "" {
		if _, ok := coins.LookupSource(coins.Source(source)); !ok {
			writeError(w, http.StatusBadRequest, "invalid_query")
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
	if err := auditAdminTx(ctx, tx, u.ID, "coin_ledger.read", "coin_ledger", userID,
		map[string]any{"kind": kind, "source": source, "limit": limit}); err != nil {
		s.serverError(w, err)
		return
	}
	rows, err := tx.Query(ctx,
		`SELECT l.id::text, l.user_id::text, u.display_name, l.amount,
		        l.paid_amount, l.free_amount, l.kind, l.source,
		        l.ref_type, l.ref_id, l.balance_after, l.metadata, l.created_at
		   FROM coin_ledger l JOIN users u ON u.id = l.user_id
		  WHERE ($1 = '' OR l.user_id = $1::uuid)
		    AND ($2 = '' OR l.kind = $2)
		    AND ($3 = '' OR l.source = $3)
		  ORDER BY l.created_at DESC, l.id DESC LIMIT $4`, userID, kind, source, limit)
	if err != nil {
		s.serverError(w, err)
		return
	}
	entries := []adminLedgerEntry{}
	for rows.Next() {
		var e adminLedgerEntry
		if err := rows.Scan(&e.ID, &e.UserID, &e.UserName, &e.Amount,
			&e.PaidAmount, &e.FreeAmount, &e.Kind, &e.Source,
			&e.RefType, &e.RefID, &e.BalanceAfter, &e.Metadata, &e.CreatedAt); err != nil {
			rows.Close()
			s.serverError(w, err)
			return
		}
		entries = append(entries, e)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"entries": entries})
}
