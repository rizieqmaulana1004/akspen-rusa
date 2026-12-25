package app

// Reserved coin-credit sources: GOOGLE_PLAY and ADMOB_REWARD
// (migration 000068, registry in internal/coins/source.go).
//
// NOTHING here is reachable from HTTP. There is deliberately no
// route, no config flag and no verifier implementation for either
// source yet, because crediting coins without real verification
// would be a free-coin faucet:
//
//   - Google Play purchases must be verified server-side against
//     the Play Developer API (purchases.products.get with a service
//     account): purchaseState = purchased, productId matches the
//     package, orderId is the idempotency anchor, then acknowledge
//     (and consume for repeatable coin packs). Voided purchases /
//     RTDN notifications must route into refundOrderAmount so the
//     existing clawback collects from buyer + recipients.
//   - AdMob rewarded ads must use Server-Side Verification: verify
//     the ECDSA signature over the callback query with Google's
//     published keys (fetch + cache + rotate), check ad_unit_id is
//     ours, custom_data carries the user id, transaction_id is the
//     idempotency anchor. The reward amount is a server-side
//     decision (config), capped per day like read rewards, before
//     the first real callback is accepted.
//
// What DOES exist is everything downstream of verification, so
// enabling a source later is "implement the verifier + add the
// handler", not a schema/ledger redesign:
//
//   - googlePlayCreditService.Redeem: verified purchase -> paid
//     coin_orders row (provider=google_play,
//     payment_method=GOOGLE_PLAY) + purchase ledger grant with
//     source=GOOGLE_PLAY in the PAID bucket. Spending those coins
//     on unlocks source-traces into author earned exactly like
//     Midtrans-paid coins; refundOrderAmount clawback works
//     unchanged because it keys off the order.
//   - admobRewardService.Credit: verified SSV reward -> ad_reward
//     ledger grant with source=ADMOB_REWARD in the FREE bucket,
//     earned = 0. Spendable, never cashable, and unlock income it
//     funds stays non-earned (anti-laundering).
//
// Both services fail closed (errCoinSourceNotConfigured) while
// their verifier is nil, which is the only state production code
// constructs today. Tests inject fake verifiers to prove the
// bucket/idempotency semantics; that is not verification and must
// never be wired to a route.

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"net/url"
	"strings"

	"github.com/jackc/pgx/v5"

	"novelovia/backend/internal/coins"
)

var errCoinSourceNotConfigured = errors.New(
	"payments: coin source verifier not configured")

// maxAdMobRewardCoins is a sanity ceiling for one rewarded-ad
// credit (same order as maxEventRewardCoins). The real per-reward
// amount and daily cap are config decisions to make when AdMob is
// enabled; this only stops a verifier bug minting a fortune.
const maxAdMobRewardCoins = 1000

// --- Google Play (reserved) -----------------------------------------------

// verifiedGooglePlayPurchase is what a real Play Developer API
// verifier must establish before any coin moves. The purchase
// token itself is never stored — only its SHA-256, for support /
// fraud lookups.
type verifiedGooglePlayPurchase struct {
	OrderID   string // Play orderId: idempotency anchor
	ProductID string // must resolve to an active coin_packages.code
	// Price actually charged by Play (regional pricing), for the
	// order record; coins/price snapshot still come from the
	// package row, never from the client.
	PriceAmountMicros int64
	Currency          string // ISO-4217, may be "" if unknown
}

// googlePlayVerifier verifies a purchase token against Google.
// Implementations must return an error for anything that is not a
// completed purchase of productID; there is no "probably paid".
type googlePlayVerifier interface {
	VerifyPurchase(ctx context.Context, productID, purchaseToken string) (verifiedGooglePlayPurchase, error)
}

type googlePlayCreditService struct {
	s        *server
	verifier googlePlayVerifier // nil = disabled, fail closed
}

// Redeem verifies then credits one Google Play coin purchase.
// granted=false means this Play order was already credited (replay
// / RTDN redelivery / client retry): balance is current, nothing
// moved. A Play order first credited to a DIFFERENT user is an
// error, never a second grant (purchase-token sharing). The future
// handler must apply the same gates as createCoinOrder first
// (authenticated, not suspended, staff console-only, rate limit).
func (g *googlePlayCreditService) Redeem(ctx context.Context, userID, productID, purchaseToken string) (order coinOrder, balance int64, granted bool, err error) {
	if g.verifier == nil {
		return coinOrder{}, 0, false, fmt.Errorf(
			"%w: google play", errCoinSourceNotConfigured)
	}
	if !uuidRe.MatchString(userID) || productID == "" || purchaseToken == "" {
		return coinOrder{}, 0, false, errors.New("payments: invalid google play redeem")
	}
	verified, err := g.verifier.VerifyPurchase(ctx, productID, purchaseToken)
	if err != nil {
		return coinOrder{}, 0, false, err
	}
	if verified.OrderID == "" || verified.ProductID != productID {
		return coinOrder{}, 0, false, errors.New(
			"payments: google play verification mismatch")
	}
	tokenHash := sha256.Sum256([]byte(purchaseToken))
	return g.s.creditVerifiedGooglePlayPurchase(ctx, userID, verified,
		hex.EncodeToString(tokenHash[:]))
}

// creditVerifiedGooglePlayPurchase is the post-verification credit:
// package snapshot -> paid order -> source-tagged paid grant, one
// transaction, idempotent on the Play orderId. Only Redeem (after
// real verification) may call it.
func (s *server) creditVerifiedGooglePlayPurchase(ctx context.Context, userID string, verified verifiedGooglePlayPurchase, purchaseTokenSHA256 string) (coinOrder, int64, bool, error) {
	var pkg coinPackage
	err := s.pool.QueryRow(ctx,
		`SELECT id::text, code, name_id, name_en, coins, price_idr, currency, sort_order
		   FROM coin_packages WHERE code = $1 AND is_active`, verified.ProductID).
		Scan(&pkg.ID, &pkg.Code, &pkg.NameID, &pkg.NameEN, &pkg.Coins,
			&pkg.PriceIDR, &pkg.Currency, &pkg.SortOrder)
	if errors.Is(err, pgx.ErrNoRows) {
		return coinOrder{}, 0, false, fmt.Errorf(
			"payments: unknown google play product %q", verified.ProductID)
	}
	if err != nil {
		return coinOrder{}, 0, false, err
	}
	currency := strings.ToUpper(strings.TrimSpace(verified.Currency))
	if len(currency) != 3 {
		currency = pkg.Currency
	}

	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return coinOrder{}, 0, false, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	orderID, err := newFamilyID()
	if err != nil {
		return coinOrder{}, 0, false, err
	}
	// price_idr is the package's IDR snapshot (the clawback /
	// refund-proportion anchor, like Midtrans orders); the amount
	// Play actually charged rides in metadata + currency.
	order, err := scanCoinOrder(tx.QueryRow(ctx,
		`INSERT INTO coin_orders
		   (id, user_id, package_id, coins, price_idr, currency,
		    provider, provider_ref, idempotency_key, status, paid_at,
		    payment_method, metadata)
		 VALUES ($1,$2,$3,$4,$5,$6,'google_play',$7,$8,'paid',now(),
		         'GOOGLE_PLAY',
		         jsonb_build_object(
		           'product_id', $9::text,
		           'purchase_token_sha256', $10::text,
		           'price_amount_micros', $11::bigint,
		           'charged_currency', $6::text))
		 ON CONFLICT (provider, provider_ref) DO NOTHING
		 RETURNING id::text, user_id::text, package_id::text, coins,
		   price_idr, currency, provider, provider_ref,
		   payment_method, payment_method_detail, status,
		   refunded_idr, refunded_coins, paid_at,
		   refunded_at, created_at, updated_at, metadata`,
		orderID, userID, pkg.ID, pkg.Coins, pkg.PriceIDR, currency,
		verified.OrderID, "google_play:"+verified.OrderID,
		verified.ProductID, purchaseTokenSHA256,
		verified.PriceAmountMicros))
	if errors.Is(err, pgx.ErrNoRows) {
		// Replay: this Play order already credited someone.
		existing, ferr := scanCoinOrder(tx.QueryRow(ctx,
			`SELECT `+coinOrderCols+` FROM coin_orders o
			  WHERE o.provider = 'google_play' AND o.provider_ref = $1`,
			verified.OrderID))
		if ferr != nil {
			return coinOrder{}, 0, false, ferr
		}
		if existing.UserID != userID {
			return coinOrder{}, 0, false, errors.New(
				"payments: google play order already credited to another user")
		}
		balance, berr := coinBalance(ctx, tx, userID)
		if berr != nil {
			return coinOrder{}, 0, false, berr
		}
		return existing, balance, false, tx.Commit(ctx)
	}
	if err != nil {
		return coinOrder{}, 0, false, err
	}
	balance, granted, err := grantCoinsTxSource(ctx, tx, userID,
		int64(order.Coins), coins.KindPurchase,
		"purchase:order:"+order.ID, "coin_order", order.ID,
		map[string]any{"provider": "google_play",
			"provider_ref":   verified.OrderID,
			"product_id":     verified.ProductID,
			"price_idr":      order.PriceIDR,
			"payment_method": string(coins.SourceGooglePlay)},
		coins.SourceGooglePlay)
	if err != nil {
		return coinOrder{}, 0, false, err
	}
	if err := tx.Commit(ctx); err != nil {
		return coinOrder{}, 0, false, err
	}
	return order, balance, granted, nil
}

// --- AdMob rewarded ads (reserved) ----------------------------------------

// verifiedAdMobReward is what a real SSV verifier must establish:
// signature valid, ad unit ours, user from signed custom_data.
// RewardCoins is decided server-side by the verifier/config, not
// trusted from the callback's reward_amount alone.
type verifiedAdMobReward struct {
	TransactionID string // SSV transaction_id: idempotency anchor
	UserID        string // from signed custom_data
	RewardCoins   int64
	AdUnitID      string
	RewardItem    string
}

// admobRewardVerifier verifies one SSV callback query string.
// Implementations must check the ECDSA signature before returning
// anything; an unsigned or badly signed callback is an error.
type admobRewardVerifier interface {
	VerifyReward(ctx context.Context, query url.Values) (verifiedAdMobReward, error)
}

type admobRewardService struct {
	s        *server
	verifier admobRewardVerifier // nil = disabled, fail closed
}

// Credit verifies then grants one rewarded-ad reward as FREE coins
// (source=ADMOB_REWARD, earned = 0: spendable, never cashable).
// granted=false is an SSV redelivery of the same transaction_id.
func (a *admobRewardService) Credit(ctx context.Context, query url.Values) (balance int64, granted bool, err error) {
	if a.verifier == nil {
		return 0, false, fmt.Errorf(
			"%w: admob reward", errCoinSourceNotConfigured)
	}
	verified, err := a.verifier.VerifyReward(ctx, query)
	if err != nil {
		return 0, false, err
	}
	if verified.TransactionID == "" ||
		!uuidRe.MatchString(verified.UserID) ||
		verified.RewardCoins <= 0 ||
		verified.RewardCoins > maxAdMobRewardCoins {
		return 0, false, errors.New("payments: invalid admob reward")
	}
	tx, err := a.s.pool.Begin(ctx)
	if err != nil {
		return 0, false, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	balance, granted, err = grantCoinsTxSource(ctx, tx, verified.UserID,
		verified.RewardCoins, coins.KindAdReward,
		"admob_reward:"+verified.TransactionID,
		"admob_reward", verified.TransactionID,
		map[string]any{"ad_unit_id": verified.AdUnitID,
			"reward_item": verified.RewardItem},
		coins.SourceAdMobReward)
	if err != nil {
		return 0, false, err
	}
	if err := tx.Commit(ctx); err != nil {
		return 0, false, err
	}
	return balance, granted, nil
}
