// Package coins implements the Novelovia coin ledger from COIN_SPEC.md §7.
//
// Rules enforced here (never trust the frontend):
//   - No endpoint ever accepts an amount from the client; every movement
//     goes through GrantCoins with a server-chosen amount.
//   - Balance is the result of the coin_ledger, not a number the client
//     sends. The ledger insert and the coin_balances update happen in one
//     transaction; a failure anywhere rolls everything back.
//   - Every grant carries an idempotency key: replaying the same key
//     returns the original balance_after and grants nothing twice.
//   - A spend that would make the balance negative fails inside the
//     transaction (row locked with FOR UPDATE first, so two concurrent
//     spends cannot both pass the check).
//   - A read reward honours the daily cap (default 50/day, COIN_SPEC §2):
//     once the cap is reached the call returns granted=false and writes
//     no ledger row — it is not an error and it is not flagged.
//
// The caller owns the *sql.DB (register the pgx stdlib driver, e.g.
// _ "github.com/jackc/pgx/v5/stdlib", and open with sql.Open("pgx", dsn)).
// Migrations 000001_init + 000002_seed + 000003_coin must already be applied.
// Copied from workspace/aksara-coin/go (tested ledger, logic unchanged);
// Fase 1 adds UnlockChapterWithEntitlement below, which reuses the same
// transaction core so the chapter_unlocks entitlement and the coin spend
// commit or roll back together.
package coins

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"
)

// Coin kinds, mirroring the CHECK constraints in 000003_coin.up.sql and
// 000004_marketplace.up.sql.
const (
	KindCheckin       = "checkin"
	KindReadReward    = "read_reward"
	KindPurchase      = "purchase"
	KindUnlockSpend   = "unlock_spend"
	KindRefund        = "refund"
	KindAdjustment    = "adjustment"
	KindPenalty       = "penalty"
	KindEscrowHold    = "escrow_hold"
	KindEscrowRelease = "escrow_release"
	KindEscrowRefund  = "escrow_refund"
	KindRevenueShare  = "revenue_share"
	KindPlatformFee   = "platform_fee"
	KindRetainer      = "retainer"
	// Dispute holds (000021): a disputed contract's revenue share is
	// credited to the platform user as dispute_hold instead of falling
	// through to the writer; dispute_release is the matching platform
	// debit when the hold is released after resolution (split.go).
	KindDisputeHold    = "dispute_hold"
	KindDisputeRelease = "dispute_release"
	// Payout (000054): requesting a withdrawal debits earned coins
	// as payout_hold (a real reservation); rejecting returns them
	// as payout_return. Marking paid moves no coins — they already
	// left the balance at request time — and records the manual
	// transfer proof on the payout request instead.
	KindPayoutHold   = "payout_hold"
	KindPayoutReturn = "payout_return"
	// Reader -> author gifts (000058): gift_send debit,
	// gift_receive credit with source-traced earned bucket.
	KindGiftSend    = "gift_send"
	KindGiftReceive = "gift_receive"
	// AdMob rewarded ads (000068, reserved): free-bucket credit,
	// source=ADMOB_REWARD. No endpoint grants it yet; the kind
	// exists so the future SSV handler needs no schema change.
	KindAdReward = "ad_reward"
)

// PlatformUserID is the system user (created by 000004_marketplace) that
// receives platform-fee credits, so fee income is a real auditable
// balance instead of coins vanishing. It has no password, cannot log in.
const PlatformUserID = "00000000-0000-4000-8000-000000000001"

// DefaultPlatformFeePercent is taken from marketplace payments (escrow
// releases, retainers) and from chapter-unlock revenue splits.
// Set by Maulana 2026-12-14: 30% (supersedes the earlier 10%
// assumption). Contracts snapshot the fee they were agreed under
// (contracts.platform_fee_percent, 000021: pre-existing contracts keep
// 10, new contracts default to this value), so changing this constant
// only affects new agreements and contract-less unlock splits.
const DefaultPlatformFeePercent = 30

// Defaults from COIN_SPEC.md §2 (changeable by Maulana's §0 decisions,
// but they are numbers here — never a schema change).
const (
	DefaultCheckinAmount = 10 // +10 per calendar day (WIB)
	DefaultReadReward    = 5  // +5 per finished chapter
	DefaultDailyReadCap  = 50 // max read_reward per day
	DefaultUnlockCost    = 10 // -10 per locked chapter
	WIB                  = "Asia/Jakarta"
)

var (
	// ErrInvalidAmount is returned when Amount == 0 (the DB CHECK
	// amount <> 0 would reject it too — fail fast instead).
	ErrInvalidAmount = errors.New("coins: amount must not be 0")
	// ErrInvalidKind is returned for a kind outside the ledger CHECK.
	ErrInvalidKind = errors.New("coins: unknown kind")
	// ErrInvalidIdempotencyKey is returned for an empty key.
	ErrInvalidIdempotencyKey = errors.New("coins: idempotency key must not be empty")
	// ErrInsufficientBalance is returned when a spend would take the
	// balance below zero. No ledger row is written in that case.
	ErrInsufficientBalance = errors.New("coins: insufficient balance")
	// ErrIdempotencyMismatch is returned when a key is replayed with a
	// different amount or kind than the original (COIN_SPEC §6: replay).
	// The original grant is left untouched.
	ErrIdempotencyMismatch = errors.New("coins: idempotency key reused with different amount/kind")
)

var validKinds = map[string]bool{
	KindCheckin: true, KindReadReward: true, KindPurchase: true,
	KindUnlockSpend: true, KindRefund: true, KindAdjustment: true,
	KindPenalty: true, KindEscrowHold: true, KindEscrowRelease: true,
	KindEscrowRefund: true, KindRevenueShare: true,
	KindPlatformFee: true, KindRetainer: true,
	KindDisputeHold: true, KindDisputeRelease: true,
	KindPayoutHold: true, KindPayoutReturn: true,
	KindGiftSend: true, KindGiftReceive: true, KindAdReward: true,
	"event_reward": true, "referral_reward": true, "streak_bonus": true,
}

// Grant is one coin movement. Amount > 0 grants, Amount < 0 spends.
// DailyCap applies only to KindReadReward: the total read_reward granted
// on the calendar day starting at DayStart (WIB) may not exceed it.
// Use 0 for DailyCap to disable the cap.
type Grant struct {
	UserID         string
	Amount         int64
	Kind           string
	IdempotencyKey string
	DailyCap       int64
	DayStart       time.Time
	// RefType/RefID/Metadata are audit context written to the ledger row
	// (e.g. ref_type='contract', ref_id=<contract id>). Optional.
	RefType  string
	RefID    string
	Metadata string // JSON object; empty means {}
	// Bucket, when set, is the explicit source-traced paid/free/
	// earned split (see buckets.go). Revenue credits MUST set it
	// from the payer's spend composition; without it a credit
	// defaults to earned = 0 (fail closed, never cashable).
	Bucket *BucketDelta
	// Source, when set, is the explicit coin-credit origin
	// (QRIS, VA, GOOGLE_PLAY, ADMOB_REWARD, ...; see source.go).
	// It pins the kind and bucket class: ValidateSourceGrant
	// rejects mismatches and the split is forced to the source's
	// required bucket. Empty = origin not recorded (legacy rows,
	// kinds that name their own origin).
	Source Source
}

// GrantCoins applies one grant and returns the balance after it.
// granted=false means the call changed nothing: either the idempotency
// key was already seen (a replay — balanceAfter is the ORIGINAL
// balance_after, not an error) or a read reward hit the daily cap.
func GrantCoins(ctx context.Context, db *sql.DB, g Grant) (balanceAfter int64, granted bool, err error) {
	if err := validateGrant(g); err != nil {
		return 0, false, err
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return 0, false, err
	}
	defer func() { _ = tx.Rollback() }() // no-op after a successful Commit
	balanceAfter, granted, err = grantCoinsTx(ctx, tx, g)
	if err != nil {
		return 0, false, err
	}
	if err := tx.Commit(); err != nil {
		return 0, false, err
	}
	return balanceAfter, granted, nil
}

func validateGrant(g Grant) error {
	if g.Amount == 0 {
		return ErrInvalidAmount
	}
	if !validKinds[g.Kind] {
		return fmt.Errorf("%w: %q", ErrInvalidKind, g.Kind)
	}
	if g.IdempotencyKey == "" {
		return ErrInvalidIdempotencyKey
	}
	return ValidateSourceGrant(g.Source, g.Kind, g.Amount, g.Bucket)
}

// grantCoinsTx is the GrantCoins transaction core. It never commits or
// rolls back: the caller owns the transaction, so extra writes (e.g. the
// chapter_unlocks entitlement) can commit atomically with the spend.
// On error the caller MUST roll back — in particular ErrInsufficientBalance
// is returned after the ledger row was inserted, and only the rollback
// removes it.
func grantCoinsTx(ctx context.Context, tx *sql.Tx, g Grant) (balanceAfter int64, granted bool, err error) {
	balanceAfter, granted, _, err = grantCoinsTxDelta(ctx, tx, g)
	return balanceAfter, granted, err
}

// grantCoinsTxDelta is grantCoinsTx plus the bucket split that was
// actually applied (zero on replay / cap). Source-tracing callers
// (unlock split, retainer) read the payer's spend composition from
// it to credit receivers' earned bucket proportionally.
func grantCoinsTxDelta(ctx context.Context, tx *sql.Tx, g Grant) (balanceAfter int64, granted bool, delta BucketDelta, err error) {

	// 1. Ensure the balance row exists, then lock it — this serialises
	//    concurrent grants for the same user, so the check in step 2
	//    cannot race.
	if _, err := tx.ExecContext(ctx,
		`INSERT INTO coin_balances (user_id, balance) VALUES ($1, 0)
		 ON CONFLICT (user_id) DO NOTHING`, g.UserID); err != nil {
		return 0, false, BucketDelta{}, err
	}
	// Lock the cache row (serialises grants per user), but derive
	// the balance from the LEDGER, the single source of truth: if
	// the coin_balances cache ever diverges (manual edits, partial
	// restores, seed data), spends/grants self-heal instead of the
	// header showing one number while unlock judges another.
	var cached int64
	if err := tx.QueryRowContext(ctx,
		`SELECT balance FROM coin_balances WHERE user_id = $1 FOR UPDATE`,
		g.UserID).Scan(&cached); err != nil {
		return 0, false, BucketDelta{}, err
	}
	var balance, paidBalance, freeBalance, earnedBalance int64
	if err := tx.QueryRowContext(ctx, LedgerBucketSumsSQL,
		g.UserID).Scan(&balance, &paidBalance, &freeBalance, &earnedBalance); err != nil {
		return 0, false, BucketDelta{}, err
	}

	// 2. Replay first, before any balance or cap check: a retried request
	//    must get its ORIGINAL balance_after, even if the balance has
	//    since moved (e.g. a double-click unlock after the first charge
	//    emptied the balance). Checking the balance first would mistake
	//    that retry for an overspend.
	if prev, ok, err := lookupLedger(ctx, tx, g.UserID, g.IdempotencyKey); err != nil {
		return 0, false, BucketDelta{}, err
	} else if ok {
		if prev.amount != g.Amount || prev.kind != g.Kind ||
			sourceReplayMismatch(prev.source, g.Source) {
			return 0, false, BucketDelta{}, ErrIdempotencyMismatch
		}
		return prev.balanceAfter, false, BucketDelta{}, nil
	}

	// 3. Daily cap for read rewards (COIN_SPEC §6: hitting the cap is
	//    normal behaviour — reward 0, no flag, no ledger row).
	if g.Kind == KindReadReward && g.DailyCap > 0 {
		var today int64
		if err := tx.QueryRowContext(ctx,
			`SELECT COALESCE(SUM(amount), 0) FROM coin_ledger
			  WHERE user_id = $1 AND kind = 'read_reward' AND created_at >= $2`,
			g.UserID, g.DayStart).Scan(&today); err != nil {
			return 0, false, BucketDelta{}, err
		}
		if today+g.Amount > g.DailyCap {
			return balance, false, BucketDelta{}, nil
		}
	}

	// 4. Insert the ledger row first: balance_after is computed here,
	//    inside the transaction. ON CONFLICT DO NOTHING makes a concurrent
	//    replay (same key inserted between step 2 and here) return zero
	//    rows instead of an error.
	newBalance := balance + g.Amount
	if newBalance < 0 {
		// Checked BEFORE the insert: the ledger CHECK constraint
		// would otherwise turn an ordinary insufficient-balance
		// into a 500.
		return 0, false, BucketDelta{}, ErrInsufficientBalance
	}
	// Bucket split (000044 + earned 000054): free spent first,
	// then purchased, earned last; a refund claws paid only. An
	// explicit source-traced split (revenue credits) is validated
	// against the same invariants instead.
	if g.Bucket != nil {
		delta = *g.Bucket
		if err := ValidateBucketDelta(g.Amount, delta,
			paidBalance, freeBalance, earnedBalance); err != nil {
			return 0, false, BucketDelta{}, err
		}
	} else if g.Source != "" {
		// Source-pinned split (source.go): paid sources credit
		// paid, ADMOB_REWARD credits free — never caller-chosen.
		info, _ := LookupSource(g.Source) // validated in validateGrant
		delta = info.RequiredBucket(g.Amount)
		if err := ValidateBucketDelta(g.Amount, delta,
			paidBalance, freeBalance, earnedBalance); err != nil {
			return 0, false, BucketDelta{}, err
		}
	} else {
		var err error
		delta, err = BucketSplitEarned(g.Kind, g.Amount,
			paidBalance, freeBalance, earnedBalance)
		if err != nil {
			return 0, false, BucketDelta{}, err
		}
	}
	var insertedAfter int64
	metadata := g.Metadata
	if metadata == "" {
		metadata = "{}"
	}
	var refType, refID, sourceArg any
	if g.RefType != "" {
		refType = g.RefType
	}
	if g.RefID != "" {
		refID = g.RefID
	}
	if g.Source != "" {
		sourceArg = string(g.Source)
	}
	err = tx.QueryRowContext(ctx,
		`INSERT INTO coin_ledger (user_id, amount, kind, idempotency_key, balance_after, ref_type, ref_id, metadata, paid_amount, free_amount, paid_balance_after, free_balance_after, earned_amount, earned_balance_after, source)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12, $13, $14, $15)
		 ON CONFLICT (user_id, idempotency_key) DO NOTHING
		 RETURNING balance_after`,
		g.UserID, g.Amount, g.Kind, g.IdempotencyKey, newBalance,
		refType, refID, metadata, delta.Paid, delta.Free,
		paidBalance+delta.Paid, freeBalance+delta.Free,
		delta.Earned, earnedBalance+delta.Earned, sourceArg).Scan(&insertedAfter)
	if err != nil {
		if !errors.Is(err, sql.ErrNoRows) {
			return 0, false, BucketDelta{}, err
		}
		// Concurrent replay: the key appeared after step 2. Return the
		// ORIGINAL balance_after; grant nothing, change nothing.
		prev, ok, err := lookupLedger(ctx, tx, g.UserID, g.IdempotencyKey)
		if err != nil {
			return 0, false, BucketDelta{}, err
		}
		if !ok {
			return 0, false, BucketDelta{}, errors.New("coins: idempotency conflict without a ledger row")
		}
		if prev.amount != g.Amount || prev.kind != g.Kind ||
			sourceReplayMismatch(prev.source, g.Source) {
			return 0, false, BucketDelta{}, ErrIdempotencyMismatch
		}
		return prev.balanceAfter, false, BucketDelta{}, nil
	}

	// 5. Only now — the ledger row was really inserted — update the
	//    cached balance to the same balance_after. The update is guarded
	//    (balance + amount >= 0) instead of trusting the Go-side check:
	//    if the spend would go negative, zero rows update, the whole
	//    transaction (ledger row included) rolls back, and the caller
	//    gets ErrInsufficientBalance.
	res, err := tx.ExecContext(ctx,
		`UPDATE coin_balances SET balance = $1, paid_balance = $3,
		        free_balance = $4, earned_balance = $5, updated_at = now()
		  WHERE user_id = $2`,
		insertedAfter, g.UserID, paidBalance+delta.Paid,
		freeBalance+delta.Free, earnedBalance+delta.Earned)
	if err != nil {
		return 0, false, BucketDelta{}, err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return 0, false, BucketDelta{}, err
	}
	if n == 0 {
		return 0, false, BucketDelta{}, ErrInsufficientBalance
	}
	return insertedAfter, true, delta, nil
}

// ledgerRow is one row of coin_ledger as needed for replay detection.
type ledgerRow struct {
	amount       int64
	kind         string
	balanceAfter int64
	source       Source
}

// sourceReplayMismatch: a replay under a different recorded source
// is a key-reuse bug. A legacy row without a source replayed with
// one (or vice versa) is the same grant — the origin simply was
// not recorded when the row was written.
func sourceReplayMismatch(prev, next Source) bool {
	return prev != "" && next != "" && prev != next
}

// lookupLedger returns the ledger row for an idempotency key, if any.
// Keys are bound to the user (000021: UNIQUE(user_id, idempotency_key)):
// the same key under a different user is a different grant, and a replay
// can only ever return the caller's own balance_after.
func lookupLedger(ctx context.Context, tx *sql.Tx, userID, key string) (ledgerRow, bool, error) {
	var row ledgerRow
	var source sql.NullString
	err := tx.QueryRowContext(ctx,
		`SELECT amount, kind, balance_after, source FROM coin_ledger
		  WHERE user_id = $1 AND idempotency_key = $2`, userID, key).
		Scan(&row.amount, &row.kind, &row.balanceAfter, &source)
	row.source = Source(source.String)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ledgerRow{}, false, nil
		}
		return ledgerRow{}, false, err
	}
	return row, true, nil
}

// dayStartWIB returns 00:00 today in Asia/Jakarta, for the daily cap.
func dayStartWIB() time.Time {
	loc, err := time.LoadLocation(WIB)
	if err != nil {
		loc = time.UTC
	}
	now := time.Now().In(loc)
	return time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, loc)
}

// CheckIn grants the daily check-in reward. The key is per user per
// calendar day (WIB), so a second check-in the same day is a replay:
// it returns granted=false and the balance does not move.
func CheckIn(ctx context.Context, db *sql.DB, userID string, amount int64) (int64, bool, error) {
	loc, err := time.LoadLocation(WIB)
	if err != nil {
		loc = time.UTC
	}
	day := time.Now().In(loc).Format("2006-01-02")
	return GrantCoins(ctx, db, Grant{
		UserID:         userID,
		Amount:         amount,
		Kind:           KindCheckin,
		IdempotencyKey: "checkin:" + userID + ":" + day,
	})
}

// GrantReadReward grants the finished-chapter reward for one chapter.
// The key is per user per chapter, so re-reading never pays twice, and
// the daily cap (default 50) stops farming via many chapters in a day.
// Callers must already have verified the heartbeat proof (COIN_SPEC §3:
// >= 2 heartbeats, minimum read time, scroll >= 80%) before calling.
func GrantReadReward(ctx context.Context, db *sql.DB, userID, chapterID string, amount, dailyCap int64) (int64, bool, error) {
	return GrantCoins(ctx, db, Grant{
		UserID:         userID,
		Amount:         amount,
		Kind:           KindReadReward,
		IdempotencyKey: "read:" + userID + ":" + chapterID,
		DailyCap:       dailyCap,
		DayStart:       dayStartWIB(),
	})
}

// UnlockChapter spends the unlock cost for one locked chapter. The key
// is per user per chapter, so re-opening an unlocked chapter is free
// (a replay) and two concurrent unlocks of the same chapter charge once.
// unlocked=false with a nil error means the chapter was already unlocked.
func UnlockChapter(ctx context.Context, db *sql.DB, userID, chapterID string, cost int64) (int64, bool, error) {
	if cost <= 0 {
		return 0, false, ErrInvalidAmount
	}
	return GrantCoins(ctx, db, Grant{
		UserID:         userID,
		Amount:         -cost,
		Kind:           KindUnlockSpend,
		IdempotencyKey: "unlock:" + userID + ":" + chapterID,
	})
}

// ErrChapterNotFound is returned by UnlockChapterWithEntitlement when the
// chapter does not exist or is not published (unpublished chapters are
// indistinguishable from missing ones — no existence leak for drafts).
var ErrChapterNotFound = errors.New("coins: chapter not found")

// ErrPriceChanged is returned when the caller supplied an expected_price
// that no longer matches the chapter's current unlock price: nothing is
// charged, and UnlockResult.Cost carries the current price so the client
// can re-confirm with the reader instead of silently charging more.
var ErrPriceChanged = errors.New("coins: unlock price changed")

// ErrEmailVerificationRequired is returned when a fresh (< 24h),
// email-unverified account tries to unlock a paid chapter (sybil
// mitigation, 000021). Check-in/read rewards still accrue; spending
// them on paid chapters waits for verification or account age 24h.
var ErrEmailVerificationRequired = errors.New("coins: email verification required for paid unlock")

// UnlockResult describes an unlock attempt. Cost is the server-side price
// actually charged (0 for a free chapter); it is set even when the error
// is ErrInsufficientBalance / ErrPriceChanged /
// ErrEmailVerificationRequired so the handler can report it.
type UnlockResult struct {
	Balance         int64
	Cost            int64
	Charged         bool // coins were spent by this call
	AlreadyUnlocked bool // access already existed; nothing was charged
}

// UnlockChapterWithEntitlement is UnlockChapterWithEntitlementExpected
// without a client-side price expectation.
func UnlockChapterWithEntitlement(ctx context.Context, db *sql.DB, userID, chapterID string) (UnlockResult, error) {
	return UnlockChapterWithEntitlementExpected(ctx, db, userID, chapterID, nil)
}

// UnlockChapterWithEntitlementExpected unlocks one chapter for one user,
// atomically: the chapter_unlocks entitlement row and the unlock_spend
// ledger row commit in the same transaction, or neither does.
//
//   - Chapter missing/unpublished -> ErrChapterNotFound. The chapter row
//     is locked FOR UPDATE first, so a concurrent unpublish/schedule/
//     price change either commits before this transaction reads the
//     chapter (and the unlock then sees the new state and charges
//     nothing) or waits until the unlock has committed.
//   - expectedPrice (when non-nil) is the price the reader confirmed in
//     the UI. If the chapter would now charge a different amount,
//     ErrPriceChanged and no charge. No-charge paths (free, entitled,
//     author, admin) never reject on price: nothing is being charged.
//   - Fresh unverified accounts (< 24h, email_verified_at NULL) cannot
//     unlock paid chapters: ErrEmailVerificationRequired, no charge.
//   - Free chapter, the novel's author, an admin, or an existing
//     entitlement -> no charge, AlreadyUnlocked=true.
//   - Locked chapter -> spends the chapter's own unlock_cost_coins
//     (server-side price, never client-supplied) via the ledger core.
//     A replayed unlock (ledger key already present but entitlement row
//     missing, e.g. legacy data) re-creates the entitlement for free.
//   - Insufficient balance -> ErrInsufficientBalance, no entitlement.
func UnlockChapterWithEntitlementExpected(ctx context.Context, db *sql.DB, userID, chapterID string, expectedPrice *int64) (UnlockResult, error) {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return UnlockResult{}, err
	}
	defer func() { _ = tx.Rollback() }()

	var (
		locked, published, entitled, freshUnverified bool
		cost                                         int64
		authorID, role, novelID                      string
	)
	// FOR UPDATE OF c serialises against chapter edits (unpublish,
	// bulk schedule, price/lock change) that take the same row lock:
	// if an unpublish commits first, this SELECT re-reads the row
	// after the lock wait and published=false, so no charge happens
	// for a chapter that just vanished.
	err = tx.QueryRowContext(ctx,
		`SELECT c.is_locked, c.unlock_cost_coins,
		        c.is_published
		          -- Moderation/deletion/adult gates mirror the
		          -- reader: no paying for, or earning read
		          -- rewards on, hidden or 18+-gated chapters.
		          AND c.deleted_at IS NULL AND n.deleted_at IS NULL
		          AND (n.takedown_at IS NULL OR n.author_id = $2
		               OR u.role IN ('admin', 'super_admin'))
		          AND (c.moderation_hidden_at IS NULL OR n.author_id = $2
		               OR u.role IN ('admin', 'super_admin'))
		          AND (u.show_adult_content OR n.author_id = $2
		               OR u.role IN ('admin', 'super_admin')
		               OR NOT EXISTS (SELECT 1 FROM novel_tags nt
		                               JOIN tags t ON t.id = nt.tag_id
		                              WHERE nt.novel_id = n.id
		                                AND t.facet = 'age_rating'
		                                AND (t.slug = 'age-18' OR t.label_id = '18+')))
		          AND (c.scheduled_at IS NULL OR c.scheduled_at <= now()
		               OR n.author_id = $2
		               OR u.role IN ('admin', 'super_admin'))
		          AND ((n.is_public AND (n.fanfic_of_novel_id IS NULL
		               OR n.fanfic_status = 'accepted'))
		               OR n.author_id = $2
		               OR fo.author_id = $2
		               OR u.role IN ('admin', 'super_admin')),
		        n.author_id, u.role, n.id::text,
		        EXISTS (SELECT 1 FROM chapter_unlocks cu
		                 WHERE cu.user_id = $2 AND cu.chapter_id = c.id),
		        u.email_verified_at IS NULL
		          AND u.created_at > now() - interval '24 hours'
		   FROM chapters c
		   JOIN novels n ON n.id = c.novel_id
		   LEFT JOIN novels fo ON fo.id = n.fanfic_of_novel_id
		   JOIN users u ON u.id = $2
		  WHERE c.id = $1
		  FOR UPDATE OF c`, chapterID, userID).
		Scan(&locked, &cost, &published, &authorID, &role, &novelID, &entitled, &freshUnverified)
	if err != nil {
		// Includes malformed UUIDs — not found, not a 500.
		return UnlockResult{}, ErrChapterNotFound
	}
	if !published {
		return UnlockResult{}, ErrChapterNotFound
	}
	// Fail-closed: a priced chapter is paywalled even if a legacy/
	// buggy row lost is_locked (free chapters carry price 0 since
	// migration 000024, so cost > 0 is an unambiguous signal).
	locked = locked || cost > 0
	res := UnlockResult{Cost: cost}
	if !locked {
		res.Cost = 0
	}

	// Current balance (creating the cache row if needed) for no-charge paths.
	if _, err := tx.ExecContext(ctx,
		`INSERT INTO coin_balances (user_id, balance) VALUES ($1, 0)
		 ON CONFLICT (user_id) DO NOTHING`, userID); err != nil {
		return UnlockResult{}, err
	}
	if err := tx.QueryRowContext(ctx,
		`SELECT COALESCE(SUM(amount), 0) FROM coin_ledger WHERE user_id = $1`, userID).
		Scan(&res.Balance); err != nil {
		return UnlockResult{}, err
	}

	if !locked || entitled || authorID == userID || (role == "admin" || role == "super_admin") {
		res.AlreadyUnlocked = true
		res.Cost = 0 // nothing is charged on this path
		if err := tx.Commit(); err != nil {
			return UnlockResult{}, err
		}
		return res, nil
	}
	if cost <= 0 {
		// Locked but priced at 0: grant the entitlement, charge nothing.
		if _, err := tx.ExecContext(ctx,
			`INSERT INTO chapter_unlocks (user_id, chapter_id, price_paid_coins)
			 VALUES ($1, $2, 0)
			 ON CONFLICT (user_id, chapter_id) DO NOTHING`, userID, chapterID); err != nil {
			return UnlockResult{}, err
		}
		if err := tx.Commit(); err != nil {
			return UnlockResult{}, err
		}
		return res, nil
	}
	// From here the unlock would charge `cost` coins.
	if expectedPrice != nil && *expectedPrice != cost {
		return res, ErrPriceChanged
	}
	if freshUnverified {
		return res, ErrEmailVerificationRequired
	}

	balance, charged, spendDelta, err := grantCoinsTxDelta(ctx, tx, Grant{
		UserID:         userID,
		Amount:         -cost,
		Kind:           KindUnlockSpend,
		IdempotencyKey: "unlock:" + userID + ":" + chapterID,
	})
	if err != nil {
		// Rollback via defer removes any ledger row; no entitlement.
		return res, err
	}
	if _, err := tx.ExecContext(ctx,
		`INSERT INTO chapter_unlocks (user_id, chapter_id, price_paid_coins)
		 VALUES ($1, $2, $3)
		 ON CONFLICT (user_id, chapter_id) DO NOTHING`, userID, chapterID, cost); err != nil {
		return UnlockResult{}, err
	}
	// Fase 2: the spend is income for the book's parties. Split it in the
	// same transaction (writer/translator/editor/platform, see split.go).
	// Only when this call actually charged — a replay already split.
	if charged {
		if err := distributeUnlockSplit(ctx, tx, userID, chapterID, novelID, authorID, cost, -spendDelta.Paid); err != nil {
			return UnlockResult{}, err
		}
	}
	if err := tx.Commit(); err != nil {
		return UnlockResult{}, err
	}
	res.Balance = balance
	res.Charged = charged
	res.AlreadyUnlocked = !charged
	return res, nil
}
