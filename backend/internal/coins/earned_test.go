package coins_test

// Earned-bucket integration (000054): unlock income is cashable
// only when the reader paid with purchased coins; free-coin
// unlocks earn spendable-but-not-cashable coins. Escrow releases
// trace the employer's funding composition the same way.

import (
	"context"
	"testing"

	"novelovia/backend/internal/coins"
)

func earnedBalance(t *testing.T, userID string) int64 {
	t.Helper()
	_, _, _, earned, err := coins.BalanceSplitEarned(
		context.Background(), testDB, userID)
	if err != nil {
		t.Fatalf("earned balance: %v", err)
	}
	return earned
}

func TestUnlockEarnedTracing(t *testing.T) {
	ctx := context.Background()
	author := newUser(t)

	// Reader 1 pays with FREE coins (adjustment): author earns
	// coins but ZERO earned — free coins cannot become money.
	freeReader := newUser(t)
	_, chapter1 := lockedChapter(t, author, 100)
	grant(t, freeReader, 100, "free-seed-"+freeReader)
	if _, err := coins.UnlockChapterWithEntitlement(ctx, testDB, freeReader, chapter1); err != nil {
		t.Fatalf("free unlock: %v", err)
	}
	if got := earnedBalance(t, author); got != 0 {
		t.Fatalf("author earned after free unlock = %d, want 0", got)
	}
	if got := ledgerBalance(t, author); got != 70 {
		t.Fatalf("author balance after free unlock = %d, want 70 (spendable)", got)
	}

	// Reader 2 pays with PURCHASED coins: author share is earned.
	paidReader := newUser(t)
	_, chapter2 := lockedChapter(t, author, 100)
	if _, _, err := coins.GrantCoins(ctx, testDB, coins.Grant{
		UserID: paidReader, Amount: 100, Kind: coins.KindPurchase,
		IdempotencyKey: "purchase-" + paidReader,
	}); err != nil {
		t.Fatalf("purchase grant: %v", err)
	}
	if _, err := coins.UnlockChapterWithEntitlement(ctx, testDB, paidReader, chapter2); err != nil {
		t.Fatalf("paid unlock: %v", err)
	}
	if got := earnedBalance(t, author); got != 70 {
		t.Fatalf("author earned after paid unlock = %d, want 70", got)
	}
	// Platform fee is never earned.
	if got := earnedBalance(t, coins.PlatformUserID); got != 0 {
		t.Fatalf("platform earned = %d, want 0", got)
	}

	// Mixed reader: 50 free + 50 purchased, unlock 100 spends
	// free first then purchased -> half the share is earned.
	mixedReader := newUser(t)
	_, chapter3 := lockedChapter(t, author, 100)
	grant(t, mixedReader, 50, "mixed-free-"+mixedReader)
	if _, _, err := coins.GrantCoins(ctx, testDB, coins.Grant{
		UserID: mixedReader, Amount: 50, Kind: coins.KindPurchase,
		IdempotencyKey: "mixed-purchase-" + mixedReader,
	}); err != nil {
		t.Fatalf("mixed purchase: %v", err)
	}
	if _, err := coins.UnlockChapterWithEntitlement(ctx, testDB, mixedReader, chapter3); err != nil {
		t.Fatalf("mixed unlock: %v", err)
	}
	// Writer 70: paid-funded part = 35.
	if got := earnedBalance(t, author); got != 105 {
		t.Fatalf("author earned after mixed unlock = %d, want 105", got)
	}
}

func TestEscrowEarnedTracing(t *testing.T) {
	ctx := context.Background()
	employer, worker := newUser(t), newUser(t)
	// Employer funds escrow with FREE coins only.
	grant(t, employer, 1000, "escrow-free-"+employer)
	tx, err := testDB.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	contractID := "00000000-0000-4000-8000-" + employer[:12]
	// ref_id is text; use a uuid-shaped unique value per employer.
	if _, _, err := coins.GrantCoinsTx(ctx, tx, coins.Grant{
		UserID: employer, Amount: -1000, Kind: coins.KindEscrowHold,
		IdempotencyKey: "test-escrow-hold-" + employer,
		RefType:        "contract", RefID: contractID,
	}); err != nil {
		t.Fatalf("escrow hold: %v", err)
	}
	if err := coins.EscrowReleaseTx(ctx, tx, coins.EscrowRelease{
		RefType: "contract", RefID: contractID, Gross: 1000,
		WorkerID: worker, WorkerAmt: 700, FeeAmt: 300,
		WorkerKey: "test-escrow-release-" + employer,
		FeeKey:    "test-escrow-fee-" + employer,
	}); err != nil {
		t.Fatalf("escrow release: %v", err)
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	if got := earnedBalance(t, worker); got != 0 {
		t.Fatalf("worker earned from free-funded escrow = %d, want 0", got)
	}
	if got := ledgerBalance(t, worker); got != 700 {
		t.Fatalf("worker balance = %d, want 700", got)
	}

	// Purchased-funded escrow: worker share is earned; a refund of
	// the remainder returns purchased (not earned) to the employer.
	employer2, worker2 := newUser(t), newUser(t)
	if _, _, err := coins.GrantCoins(ctx, testDB, coins.Grant{
		UserID: employer2, Amount: 1000, Kind: coins.KindPurchase,
		IdempotencyKey: "escrow-purchase-" + employer2,
	}); err != nil {
		t.Fatal(err)
	}
	contract2 := "00000000-0000-4000-8000-" + employer2[:12]
	tx, err = testDB.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := coins.GrantCoinsTx(ctx, tx, coins.Grant{
		UserID: employer2, Amount: -1000, Kind: coins.KindEscrowHold,
		IdempotencyKey: "test-escrow-hold-" + employer2,
		RefType:        "contract", RefID: contract2,
	}); err != nil {
		t.Fatalf("escrow hold 2: %v", err)
	}
	if err := coins.EscrowReleaseTx(ctx, tx, coins.EscrowRelease{
		RefType: "contract", RefID: contract2, Gross: 500,
		WorkerID: worker2, WorkerAmt: 350, FeeAmt: 150,
		WorkerKey: "test-escrow-release-" + employer2,
		FeeKey:    "test-escrow-fee-" + employer2,
	}); err != nil {
		t.Fatalf("escrow release 2: %v", err)
	}
	if err := coins.EscrowRefundTx(ctx, tx, coins.EscrowRefund{
		RefType: "contract", RefID: contract2, EmployerID: employer2,
		Amount: 500, Key: "test-escrow-refund-" + employer2,
	}); err != nil {
		t.Fatalf("escrow refund: %v", err)
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	if got := earnedBalance(t, worker2); got != 350 {
		t.Fatalf("worker2 earned = %d, want 350", got)
	}
	// Buy -> escrow -> cancel must not mint earned for employer.
	if got := earnedBalance(t, employer2); got != 0 {
		t.Fatalf("employer2 earned after refund = %d, want 0", got)
	}
	if got := ledgerBalance(t, employer2); got != 500 {
		t.Fatalf("employer2 balance = %d, want 500", got)
	}
}
