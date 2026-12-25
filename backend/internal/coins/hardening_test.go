package coins_test

// Economy-hardening tests (000021): user-bound idempotency keys,
// expected_price unlock guard, fresh-unverified sybil gate, disputed
// contract share holds + release, and the platform-fee snapshot.

import (
	"context"
	"errors"
	"fmt"
	"testing"

	"novelovia/backend/internal/coins"
)

func newUnverifiedUser(t *testing.T) string {
	t.Helper()
	setupDB(t)
	var id string
	err := testDB.QueryRowContext(context.Background(),
		`INSERT INTO users (display_name, email, role)
		 VALUES ('Tes Belum Verif', 'tes-unverif-' || gen_random_uuid() || '@novelovia.dev', 'reader')
		 RETURNING id`).Scan(&id)
	if err != nil {
		t.Fatalf("create unverified user: %v", err)
	}
	return id
}

func grant(t *testing.T, userID string, amount int64, key string) {
	t.Helper()
	if _, granted, err := coins.GrantCoins(context.Background(), testDB, coins.Grant{
		UserID: userID, Amount: amount, Kind: coins.KindAdjustment,
		IdempotencyKey: key,
	}); err != nil || !granted {
		t.Fatalf("grant %d to %s: granted=%v err=%v", amount, userID, granted, err)
	}
}

// lockedChapter creates a novel by author with one published locked
// chapter at the given price; returns novel and chapter IDs.
func lockedChapter(t *testing.T, author string, cost int) (string, string) {
	t.Helper()
	ctx := context.Background()
	var novelID, chapterID string
	if err := testDB.QueryRowContext(ctx,
		`INSERT INTO novels (slug, title, author_id, genre, is_public)
		 VALUES ('tes-' || gen_random_uuid(), 'Tes', $1, 'romance', true)
		 RETURNING id`, author).Scan(&novelID); err != nil {
		t.Fatalf("create novel: %v", err)
	}
	if err := testDB.QueryRowContext(ctx,
		`INSERT INTO chapters (novel_id, number, title, body, is_published, is_locked, unlock_cost_coins)
		 VALUES ($1, 1, 'Bab 1', 'isi bab untuk tes hardening', true, true, $2)
		 RETURNING id`, novelID, cost).Scan(&chapterID); err != nil {
		t.Fatalf("create chapter: %v", err)
	}
	return novelID, chapterID
}

func ledgerBalance(t *testing.T, userID string) int64 {
	t.Helper()
	var b int64
	if err := testDB.QueryRowContext(context.Background(),
		`SELECT COALESCE(SUM(amount),0) FROM coin_ledger WHERE user_id = $1`,
		userID).Scan(&b); err != nil {
		t.Fatalf("ledger balance: %v", err)
	}
	return b
}

// The same idempotency key under two users is two distinct grants;
// a replay returns only the caller's own balance_after.
func TestIdempotencyKeyBoundToUser(t *testing.T) {
	ctx := context.Background()
	a, b := newUser(t), newUser(t)
	key := fmt.Sprintf("shared-key-%s", a)

	balA, granted, err := coins.GrantCoins(ctx, testDB, coins.Grant{
		UserID: a, Amount: 50, Kind: coins.KindAdjustment, IdempotencyKey: key})
	if err != nil || !granted || balA != 50 {
		t.Fatalf("grant A: bal=%d granted=%v err=%v", balA, granted, err)
	}
	balB, granted, err := coins.GrantCoins(ctx, testDB, coins.Grant{
		UserID: b, Amount: 50, Kind: coins.KindAdjustment, IdempotencyKey: key})
	if err != nil || !granted || balB != 50 {
		t.Fatalf("grant B same key: bal=%d granted=%v err=%v (want distinct grant)", balB, granted, err)
	}
	// Replay for A still returns A's original balance, grants nothing.
	balA2, granted, err := coins.GrantCoins(ctx, testDB, coins.Grant{
		UserID: a, Amount: 50, Kind: coins.KindAdjustment, IdempotencyKey: key})
	if err != nil || granted || balA2 != 50 || ledgerBalance(t, a) != 50 {
		t.Fatalf("replay A: bal=%d granted=%v err=%v ledger=%d", balA2, granted, err, ledgerBalance(t, a))
	}
}

// expected_price mismatch: 409-equivalent error, no charge, no
// entitlement; matching expectation unlocks and records price paid.
func TestUnlockExpectedPrice(t *testing.T) {
	ctx := context.Background()
	author, reader := newUser(t), newUser(t)
	_, chapterID := lockedChapter(t, author, 25)
	grant(t, reader, 100, "seed-"+reader)

	stale := int64(10)
	res, err := coins.UnlockChapterWithEntitlementExpected(ctx, testDB, reader, chapterID, &stale)
	if !errors.Is(err, coins.ErrPriceChanged) {
		t.Fatalf("stale expected_price: err=%v, want ErrPriceChanged", err)
	}
	if res.Cost != 25 || ledgerBalance(t, reader) != 100 {
		t.Fatalf("price_changed must not charge: cost=%d balance=%d", res.Cost, ledgerBalance(t, reader))
	}
	var entitled bool
	if err := testDB.QueryRowContext(ctx,
		`SELECT EXISTS (SELECT 1 FROM chapter_unlocks WHERE user_id=$1 AND chapter_id=$2)`,
		reader, chapterID).Scan(&entitled); err != nil || entitled {
		t.Fatalf("entitlement after price_changed: %v err=%v", entitled, err)
	}

	current := int64(25)
	res, err = coins.UnlockChapterWithEntitlementExpected(ctx, testDB, reader, chapterID, &current)
	if err != nil || !res.Charged || res.Balance != 75 {
		t.Fatalf("unlock at expected price: %+v err=%v", res, err)
	}
	var paid int
	if err := testDB.QueryRowContext(ctx,
		`SELECT price_paid_coins FROM chapter_unlocks WHERE user_id=$1 AND chapter_id=$2`,
		reader, chapterID).Scan(&paid); err != nil || paid != 25 {
		t.Fatalf("price_paid_coins=%d err=%v, want 25", paid, err)
	}
	// Already entitled: a stale expectation no longer matters (no charge).
	res, err = coins.UnlockChapterWithEntitlementExpected(ctx, testDB, reader, chapterID, &stale)
	if err != nil || !res.AlreadyUnlocked || res.Charged {
		t.Fatalf("entitled re-unlock: %+v err=%v", res, err)
	}
}

// Fresh unverified accounts earn but cannot unlock paid chapters until
// verified or 24h old.
func TestUnlockSybilGate(t *testing.T) {
	ctx := context.Background()
	author := newUser(t)
	_, chapterID := lockedChapter(t, author, 10)

	fresh := newUnverifiedUser(t)
	if _, granted, err := coins.CheckIn(ctx, testDB, fresh, 10); err != nil || !granted {
		t.Fatalf("fresh check-in should still grant: granted=%v err=%v", granted, err)
	}
	res, err := coins.UnlockChapterWithEntitlement(ctx, testDB, fresh, chapterID)
	if !errors.Is(err, coins.ErrEmailVerificationRequired) {
		t.Fatalf("fresh unverified unlock: err=%v, want ErrEmailVerificationRequired", err)
	}
	if res.Cost != 10 || ledgerBalance(t, fresh) != 10 {
		t.Fatalf("sybil gate must not charge: cost=%d balance=%d", res.Cost, ledgerBalance(t, fresh))
	}

	// Verified -> unlock works.
	if _, err := testDB.ExecContext(ctx,
		`UPDATE users SET email_verified_at = now() WHERE id = $1`, fresh); err != nil {
		t.Fatal(err)
	}
	if res, err := coins.UnlockChapterWithEntitlement(ctx, testDB, fresh, chapterID); err != nil || !res.Charged {
		t.Fatalf("verified unlock: %+v err=%v", res, err)
	}

	// Unverified but older than 24h -> unlock works.
	old := newUnverifiedUser(t)
	grant(t, old, 50, "seed-"+old)
	if _, err := testDB.ExecContext(ctx,
		`UPDATE users SET created_at = now() - interval '25 hours' WHERE id = $1`, old); err != nil {
		t.Fatal(err)
	}
	if res, err := coins.UnlockChapterWithEntitlement(ctx, testDB, old, chapterID); err != nil || !res.Charged {
		t.Fatalf("old unverified unlock: %+v err=%v", res, err)
	}
}

// A disputed editor contract's share is held by the platform (not paid
// to the editor, not absorbed by the writer), at the contract's
// snapshotted fee; releasing pays the worker, idempotently.
func TestDisputeShareHoldAndRelease(t *testing.T) {
	ctx := context.Background()
	author, editor, reader := newUser(t), newUser(t), newUser(t)
	novelID, chapterID := lockedChapter(t, author, 100)
	grant(t, reader, 100, "seed-"+reader)

	var contractID string
	if err := testDB.QueryRowContext(ctx,
		`INSERT INTO contracts (type, scheme, writer_id, worker_id, novel_id,
		   source_language, revenue_share_percent, status, platform_fee_percent)
		 VALUES ('editor', 'revenue_share', $1, $2, $3, 'id', 20, 'disputed', 10)
		 RETURNING id`, author, editor, novelID).Scan(&contractID); err != nil {
		t.Fatalf("create disputed contract: %v", err)
	}

	platformBefore := ledgerBalance(t, coins.PlatformUserID)
	if _, err := coins.UnlockChapterWithEntitlement(ctx, testDB, reader, chapterID); err != nil {
		t.Fatalf("unlock: %v", err)
	}
	// Gross 100, fee snapshot 10% (not current 30%), editor 20% held,
	// writer remainder 70. Editor gets nothing yet; platform holds
	// 10 fee + 20 dispute hold.
	if got := ledgerBalance(t, author); got != 70 {
		t.Fatalf("writer = %d, want 70 (disputed share must not fall to writer)", got)
	}
	if got := ledgerBalance(t, editor); got != 0 {
		t.Fatalf("editor = %d, want 0 while disputed", got)
	}
	if got := ledgerBalance(t, coins.PlatformUserID) - platformBefore; got != 30 {
		t.Fatalf("platform delta = %d, want 30 (10 fee + 20 hold)", got)
	}
	var holdKind string
	if err := testDB.QueryRowContext(ctx,
		`SELECT kind FROM coin_ledger
		  WHERE ref_type='contract' AND ref_id=$1 AND amount=20`, contractID).
		Scan(&holdKind); err != nil || holdKind != coins.KindDisputeHold {
		t.Fatalf("hold row kind=%q err=%v, want dispute_hold", holdKind, err)
	}

	// Resolve in the worker's favour and release.
	tx, err := testDB.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	released, total, err := coins.ReleaseDisputeHoldsTx(ctx, tx, contractID, "worker")
	if err != nil || released != 1 || total != 20 {
		t.Fatalf("release: released=%d total=%d err=%v", released, total, err)
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	if got := ledgerBalance(t, editor); got != 20 {
		t.Fatalf("editor after release = %d, want 20", got)
	}
	if got := ledgerBalance(t, coins.PlatformUserID) - platformBefore; got != 10 {
		t.Fatalf("platform after release delta = %d, want 10 (fee only)", got)
	}

	// Re-release is a no-op.
	tx, err = testDB.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	released, total, err = coins.ReleaseDisputeHoldsTx(ctx, tx, contractID, "worker")
	if err != nil || released != 0 || total != 0 {
		t.Fatalf("re-release: released=%d total=%d err=%v", released, total, err)
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	if got := ledgerBalance(t, editor); got != 20 {
		t.Fatalf("editor after re-release = %d, want 20", got)
	}
}

// Without a share contract the unlock split uses the current 30% fee.
func TestUnlockSplitCurrentFee(t *testing.T) {
	ctx := context.Background()
	author, reader := newUser(t), newUser(t)
	_, chapterID := lockedChapter(t, author, 100)
	grant(t, reader, 100, "seed-"+reader)
	platformBefore := ledgerBalance(t, coins.PlatformUserID)
	if _, err := coins.UnlockChapterWithEntitlement(ctx, testDB, reader, chapterID); err != nil {
		t.Fatalf("unlock: %v", err)
	}
	if got := ledgerBalance(t, author); got != 70 {
		t.Fatalf("writer = %d, want 70 (100 - 30%% fee)", got)
	}
	if got := ledgerBalance(t, coins.PlatformUserID) - platformBefore; got != 30 {
		t.Fatalf("platform delta = %d, want 30", got)
	}
}
