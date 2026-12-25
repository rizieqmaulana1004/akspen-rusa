package coins

// Coin buckets: paid / free (000044) + earned (000054).
//
// Every ledger row carries paid_amount + free_amount = amount, and
// earned_amount as a SUBSET of paid_amount (|earned| <= |paid|,
// same sign). coin_balances caches paid/free/earned with
// earned_balance <= paid_balance and paid + free = balance.
//
//   - free: check-in, read/event/referral/streak rewards, admin
//     adjustments, ad_reward (ADMOB_REWARD, reserved). Spendable,
//     never cashable. Purchase credits (incl. GOOGLE_PLAY,
//     reserved) are paid; see source.go for the source registry
//     that pins kind + bucket per credit origin.
//   - paid: bought coins plus revenue-like credits. The purchased
//     part is paid - earned.
//   - earned: ONLY income traced to a payer's paid coins — unlock
//     revenue share (writer/translator/editor/voice/original
//     author), escrow release, retainer, plagiarism redirect of
//     earned coins. This is the only cashable bucket. A revenue
//     credit WITHOUT source tracing defaults to earned = 0
//     (fail closed): free coins can never be laundered into money
//     and purchased coins can never be withdrawn.
//
// Spend order: free first, then purchased, earned LAST (income is
// not spent by accident). Refunds claw purchased first, then
// earned, and still fail when the paid bucket cannot cover them.
// payout_hold debits earned only (withdrawal reservation);
// payout_return credits it back.
//
// Rows written before 000044/000054, or inserted directly in SQL
// (test seeds), may carry zero bucket columns; balance derivation
// classifies an unbucketed row by its kind for paid/free and
// always earned = 0 (untraced history is not cashable).

import (
	"context"
	"database/sql"
	"fmt"
)

// BucketDelta is one movement's paid/free/earned split.
type BucketDelta struct {
	Paid   int64
	Free   int64
	Earned int64
}

// BucketKindPaid reports whether a credit of this kind lands in the
// paid bucket by default. Unknown kinds are free (fail towards
// "given away", never towards refundable/cashable value).
func BucketKindPaid(kind string) bool {
	switch kind {
	case KindPurchase, KindRevenueShare, KindEscrowRelease,
		KindEscrowRefund, KindRetainer, KindPlatformFee,
		KindDisputeHold, KindDisputeRelease, KindEscrowHold,
		KindPayoutHold, KindPayoutReturn:
		return true
	}
	return false
}

// BucketSplit is the paid/free view kept for existing callers and
// tests; earned is assumed 0.
func BucketSplit(kind string, amount, paidBalance, freeBalance int64) (paidDelta, freeDelta int64, err error) {
	d, err := BucketSplitEarned(kind, amount, paidBalance, freeBalance, 0)
	return d.Paid, d.Free, err
}

// BucketSplitEarned splits one movement into paid/free/earned
// deltas given current bucket balances, under the rules above.
// Explicit source-traced splits (Grant.Bucket) bypass this and are
// checked by ValidateBucketDelta instead.
func BucketSplitEarned(kind string, amount, paidBalance, freeBalance, earnedBalance int64) (BucketDelta, error) {
	if amount == 0 {
		return BucketDelta{}, ErrInvalidAmount
	}
	if earnedBalance < 0 {
		earnedBalance = 0
	}
	if earnedBalance > paidBalance {
		earnedBalance = paidBalance
	}
	if amount > 0 {
		if kind == KindPayoutReturn {
			// Returning a held withdrawal: the coins were earned
			// when held, they are earned again now.
			return BucketDelta{Paid: amount, Earned: amount}, nil
		}
		if BucketKindPaid(kind) {
			return BucketDelta{Paid: amount}, nil
		}
		return BucketDelta{Free: amount}, nil
	}
	need := -amount
	switch kind {
	case KindRefund:
		// Paid only; purchased first so earned income survives a
		// chargeback as long as bought coins can cover it.
		if paidBalance < need {
			return BucketDelta{}, ErrInsufficientBalance
		}
		earnedUse := need - (paidBalance - earnedBalance)
		if earnedUse < 0 {
			earnedUse = 0
		}
		if earnedUse > earnedBalance {
			earnedUse = earnedBalance
		}
		return BucketDelta{Paid: amount, Earned: -earnedUse}, nil
	case KindPayoutHold:
		if earnedBalance < need {
			return BucketDelta{}, ErrInsufficientBalance
		}
		return BucketDelta{Paid: amount, Earned: amount}, nil
	}
	if paidBalance+freeBalance < need {
		return BucketDelta{}, ErrInsufficientBalance
	}
	freeUse := min(need, max(freeBalance, 0))
	rest := need - freeUse
	purchasedUse := min(rest, max(paidBalance-earnedBalance, 0))
	earnedUse := rest - purchasedUse
	return BucketDelta{
		Paid:   -(purchasedUse + earnedUse),
		Free:   -freeUse,
		Earned: -earnedUse,
	}, nil
}

// ValidateBucketDelta checks an explicit source-traced split:
// parts sum to the amount, signs agree, earned is a subset of
// paid, and no resulting bucket goes negative or earned > paid.
func ValidateBucketDelta(amount int64, d BucketDelta,
	paidBalance, freeBalance, earnedBalance int64) error {
	if d.Paid+d.Free != amount {
		return fmt.Errorf("coins: bucket split %d+%d != amount %d",
			d.Paid, d.Free, amount)
	}
	signOK := func(v int64) bool {
		return v == 0 || (v > 0) == (amount > 0)
	}
	if !signOK(d.Paid) || !signOK(d.Free) || !signOK(d.Earned) {
		return fmt.Errorf("coins: bucket split sign mismatch for amount %d", amount)
	}
	if abs64(d.Earned) > abs64(d.Paid) {
		return fmt.Errorf("coins: earned %d exceeds paid %d", d.Earned, d.Paid)
	}
	if paidBalance+d.Paid < 0 || freeBalance+d.Free < 0 ||
		earnedBalance+d.Earned < 0 {
		return ErrInsufficientBalance
	}
	if earnedBalance+d.Earned > paidBalance+d.Paid {
		return fmt.Errorf("coins: earned balance would exceed paid balance")
	}
	return nil
}

func abs64(v int64) int64 {
	if v < 0 {
		return -v
	}
	return v
}

// ProportionalEarned returns the earned part of a credit of
// `amount` paid out of a gross source spend of `gross` whose
// paid/earned composition is known: the payer's paid coins fund
// the credit proportionally, and only the payer's earned-or-
// purchased (i.e. paid) share becomes the receiver's earned.
// Callers that split one gross into several credits should use
// SplitSourceComposition so the parts conserve exactly.
func ProportionalEarned(amount, gross, sourcePaid int64) int64 {
	if amount <= 0 || gross <= 0 || sourcePaid <= 0 {
		return 0
	}
	if sourcePaid > gross {
		sourcePaid = gross
	}
	return amount * sourcePaid / gross
}

// SplitSourceComposition divides a source spend composition
// (sourcePaid of gross was paid coins, the rest free) across
// credit amounts that sum to gross, returning each credit's
// BucketDelta with Earned = its paid part (income traced to paid
// coins). Cumulative rounding conserves exactly: the paid parts
// sum to sourcePaid, never more. The platform-fee credit is just
// another part — callers zero its Earned afterwards if the
// platform must not hold cashable coins (the absorbed earned is
// then simply not cashable by anyone, which is correct: it is
// platform revenue).
func SplitSourceComposition(amounts []int64, gross, sourcePaid int64) []BucketDelta {
	out := make([]BucketDelta, len(amounts))
	if gross <= 0 {
		return out
	}
	if sourcePaid < 0 {
		sourcePaid = 0
	}
	if sourcePaid > gross {
		sourcePaid = gross
	}
	var cumAmount, cumPaid int64
	for i, amt := range amounts {
		cumAmount += amt
		target := cumAmount * sourcePaid / gross
		paid := target - cumPaid
		cumPaid = target
		if paid < 0 {
			paid = 0
		}
		if paid > amt {
			paid = amt
		}
		out[i] = BucketDelta{Paid: paid, Free: amt - paid, Earned: paid}
	}
	return out
}

// LedgerBucketSumsSQL is the bucket-derivation aggregate over
// coin_ledger for one user ($1), shared by both grant cores so the
// paid/free/earned definition can never drift between them.
// Unbucketed rows (paid = free = 0, e.g. direct SQL seeds) count
// wholly towards the bucket their kind implies, earned = 0.
const LedgerBucketSumsSQL = `
	SELECT COALESCE(SUM(amount), 0),
	       COALESCE(SUM(CASE
	         WHEN paid_amount <> 0 OR free_amount <> 0 THEN paid_amount
	         WHEN kind IN ('purchase','revenue_share','escrow_release',
	                       'escrow_refund','retainer','platform_fee',
	                       'dispute_hold','dispute_release','escrow_hold',
	                       'payout_hold','payout_return')
	         THEN amount ELSE 0 END), 0),
	       COALESCE(SUM(CASE
	         WHEN paid_amount <> 0 OR free_amount <> 0 THEN free_amount
	         WHEN kind IN ('purchase','revenue_share','escrow_release',
	                       'escrow_refund','retainer','platform_fee',
	                       'dispute_hold','dispute_release','escrow_hold',
	                       'payout_hold','payout_return')
	         THEN 0 ELSE amount END), 0),
	       COALESCE(SUM(earned_amount), 0)
	  FROM coin_ledger WHERE user_id = $1`

// ValidateBucketSplit is a defensive invariant check used by tests.
func ValidateBucketSplit(amount, paidDelta, freeDelta int64) error {
	if paidDelta+freeDelta != amount {
		return fmt.Errorf("coins: bucket split %d+%d != amount %d",
			paidDelta, freeDelta, amount)
	}
	if amount > 0 && (paidDelta < 0 || freeDelta < 0) ||
		amount < 0 && (paidDelta > 0 || freeDelta > 0) {
		return fmt.Errorf("coins: bucket split sign mismatch for amount %d", amount)
	}
	return nil
}

// BalanceSplit reads the ledger-derived total/paid/free balances.
// The ledger is the source of truth; coin_balances is only a cache.
func BalanceSplit(ctx context.Context, db *sql.DB, userID string) (total, paid, free int64, err error) {
	var earned int64
	err = db.QueryRowContext(ctx, LedgerBucketSumsSQL, userID).
		Scan(&total, &paid, &free, &earned)
	return total, paid, free, err
}

// BalanceSplitEarned is BalanceSplit plus the earned (cashable)
// balance.
func BalanceSplitEarned(ctx context.Context, db *sql.DB, userID string) (total, paid, free, earned int64, err error) {
	err = db.QueryRowContext(ctx, LedgerBucketSumsSQL, userID).
		Scan(&total, &paid, &free, &earned)
	return total, paid, free, earned, err
}
