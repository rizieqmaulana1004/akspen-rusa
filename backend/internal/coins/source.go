package coins

// Coin credit sources (migration 000068): WHERE a coin addition came
// from, explicitly, on top of the ledger kind that says WHAT it was.
//
//   - kind=purchase + source=QRIS|VA|... : money paid through
//     Midtrans Snap; the method is only known once the buyer picks
//     one, so it is recorded from the (signature-verified) webhook /
//     status-sync notification, never from the client.
//   - kind=purchase + source=GOOGLE_PLAY : RESERVED for the future
//     Android app. Paid bucket, exactly like a Midtrans purchase:
//     when the buyer spends these coins on an unlock, the paid part
//     of the spend becomes the author's earned (cashable) share via
//     the existing source-traced split. No endpoint credits this
//     source yet — see internal/app/coin_sources.go for the
//     fail-closed verifier seam that must be implemented first.
//   - kind=ad_reward + source=ADMOB_REWARD : RESERVED for rewarded
//     ads. FREE bucket, earned = 0: spendable, never cashable, and
//     unlock income funded by it stays non-earned for the author
//     (anti-laundering, same rule as check-in/read rewards).
//   - kind=purchase + source=SANDBOX : the local no-money checkout
//     (APP_ENV=dev only), labelled honestly instead of pretending to
//     be a real payment method.
//
// The registry below is the single place that binds a source to its
// ledger kind and bucket class. Both grant cores (this package and
// app.grantCoinsTx) validate through ValidateSourceGrant and force
// the bucket split from RequiredBucket, so a caller cannot credit
// AdMob coins into the paid bucket or Google Play coins into free
// by passing a creative BucketDelta. The DB repeats the key
// invariants as CHECK constraints (000068) for direct-SQL writers.
//
// Adding a future source = one registry entry here (+ its verifier
// and handler). The columns are plain TEXT with a format check, so
// no schema change is needed; unknown sources fail closed here.

import (
	"errors"
	"fmt"
)

// Source is a coin-credit origin code, stored in coin_ledger.source
// and (for purchases) coin_orders.payment_method. Empty means "not
// recorded" — legacy rows and non-purchase kinds whose kind already
// names the origin (checkin, read_reward, ...).
type Source string

const (
	// Active Midtrans methods (QRIS and VA are the ones offered
	// today; the rest are mapped truthfully if Snap's dashboard
	// configuration ever lets a buyer pay with them, instead of
	// mislabelling the row or dropping the information).
	SourceQRIS             Source = "QRIS"
	SourceVA               Source = "VA" // virtual account / bank transfer
	SourceEWallet          Source = "EWALLET"
	SourceCard             Source = "CARD"
	SourceConvenienceStore Source = "CONVENIENCE_STORE"
	SourcePaylater         Source = "PAYLATER"
	// SourceOther is a Midtrans payment_type this build does not
	// know yet; the raw type is kept in payment_method_detail.
	// Still a paid purchase — money really moved.
	SourceOther Source = "OTHER"

	// Reserved: schema + bucket semantics exist, crediting does
	// not. Enabling either requires real verification first
	// (Play Developer API / AdMob SSV signature), see
	// internal/app/coin_sources.go.
	SourceGooglePlay  Source = "GOOGLE_PLAY"
	SourceAdMobReward Source = "ADMOB_REWARD"

	// SourceSandbox labels local simulated purchases.
	SourceSandbox Source = "SANDBOX"
)

// SourceClass is the bucket class a source credits into.
type SourceClass int

const (
	// SourceClassPaid: purchased coins (paid bucket, earned = 0
	// for the buyer; earned-eligible for receivers when spent).
	SourceClassPaid SourceClass = iota
	// SourceClassFree: given-away coins (free bucket, earned = 0,
	// never cashable by anyone).
	SourceClassFree
)

// SourceInfo binds one source to its provider, ledger kind and
// bucket class.
type SourceInfo struct {
	Code     Source
	Provider string // coin_orders.provider value, "" when no order exists
	Kind     string // the only ledger kind this source may credit
	Class    SourceClass
	// Reserved sources have schema/bucket semantics but no live
	// crediting path yet.
	Reserved bool
}

var sourceRegistry = map[Source]SourceInfo{
	SourceQRIS:             {Code: SourceQRIS, Provider: "midtrans", Kind: KindPurchase, Class: SourceClassPaid},
	SourceVA:               {Code: SourceVA, Provider: "midtrans", Kind: KindPurchase, Class: SourceClassPaid},
	SourceEWallet:          {Code: SourceEWallet, Provider: "midtrans", Kind: KindPurchase, Class: SourceClassPaid},
	SourceCard:             {Code: SourceCard, Provider: "midtrans", Kind: KindPurchase, Class: SourceClassPaid},
	SourceConvenienceStore: {Code: SourceConvenienceStore, Provider: "midtrans", Kind: KindPurchase, Class: SourceClassPaid},
	SourcePaylater:         {Code: SourcePaylater, Provider: "midtrans", Kind: KindPurchase, Class: SourceClassPaid},
	SourceOther:            {Code: SourceOther, Provider: "midtrans", Kind: KindPurchase, Class: SourceClassPaid},
	SourceGooglePlay:       {Code: SourceGooglePlay, Provider: "google_play", Kind: KindPurchase, Class: SourceClassPaid, Reserved: true},
	SourceAdMobReward:      {Code: SourceAdMobReward, Provider: "", Kind: KindAdReward, Class: SourceClassFree, Reserved: true},
	SourceSandbox:          {Code: SourceSandbox, Provider: "sandbox", Kind: KindPurchase, Class: SourceClassPaid},
}

var (
	// ErrUnknownSource is returned for a source outside the
	// registry: fail closed instead of storing an unclassified
	// origin whose bucket semantics nobody decided.
	ErrUnknownSource = errors.New("coins: unknown coin source")
	// ErrSourceKindMismatch is returned when a source is credited
	// under the wrong kind, with a non-positive amount, or with a
	// bucket split that contradicts its class.
	ErrSourceKindMismatch = errors.New("coins: source/kind/bucket mismatch")
)

// LookupSource returns the registry entry for a source code.
func LookupSource(s Source) (SourceInfo, bool) {
	info, ok := sourceRegistry[s]
	return info, ok
}

// RequiredBucket is the only bucket split a credit from this source
// may carry: paid sources land wholly in paid (earned = 0 — buying
// coins never makes the buyer able to withdraw them), free sources
// wholly in free. Earned only ever appears later, when paid coins
// are spent and the receiver's share is source-traced (split.go).
func (info SourceInfo) RequiredBucket(amount int64) BucketDelta {
	if info.Class == SourceClassFree {
		return BucketDelta{Free: amount}
	}
	return BucketDelta{Paid: amount}
}

// ValidateSourceGrant checks one sourced credit: known source,
// amount > 0 (sources describe additions; clawbacks keep their own
// kind/source rules in clawback.go), the source's ledger kind, and
// — when the caller supplied an explicit split — exactly the
// required bucket. Empty source is allowed (legacy / kind-named
// origins) and validates nothing.
func ValidateSourceGrant(source Source, kind string, amount int64, bucket *BucketDelta) error {
	if source == "" {
		return nil
	}
	info, ok := LookupSource(source)
	if !ok {
		return fmt.Errorf("%w: %q", ErrUnknownSource, string(source))
	}
	if amount <= 0 {
		return fmt.Errorf("%w: source %s amount %d must be positive",
			ErrSourceKindMismatch, source, amount)
	}
	if kind != info.Kind {
		return fmt.Errorf("%w: source %s credits kind %q, not %q",
			ErrSourceKindMismatch, source, info.Kind, kind)
	}
	if bucket != nil && *bucket != info.RequiredBucket(amount) {
		return fmt.Errorf("%w: source %s bucket %+v, want %+v",
			ErrSourceKindMismatch, source, *bucket, info.RequiredBucket(amount))
	}
	return nil
}
