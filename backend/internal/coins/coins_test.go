// Integration tests for the coin ledger (COIN_SPEC.md §8).
//
// They need a real PostgreSQL (the rules they check — row locking,
// UNIQUE idempotency, CHECK constraints — only exist in the DB).
// Run:  TEST_DATABASE_URL=postgres://user:pass@localhost:5432/db?sslmode=disable
//
//	go test -race -count=1 ./...
//
// Without a reachable DB the tests skip with a clear message instead of
// failing — CI without Postgres should not go red for that reason alone.
package coins_test

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"sync"
	"testing"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib"

	"novelovia/backend/internal/coins"
)

var (
	testDB   *sql.DB
	testSkip string
	testOnce sync.Once
)

func migrationPath(rel string) string {
	_, file, _, _ := runtime.Caller(0)
	return filepath.Join(filepath.Dir(file), rel)
}

func execFile(t *testing.T, ctx context.Context, path string) {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read %s: %v", path, err)
	}
	if _, err := testDB.ExecContext(ctx, string(b)); err != nil {
		t.Fatalf("exec %s: %v", path, err)
	}
}

// setupDB connects once and rebuilds the schema from the real backend
// migration files: 000001_init + 000002_seed + 000003_coin +
// 000004_marketplace (unlock revenue split reads contracts). If
// TEST_DATABASE_URL is unset or unreachable the tests skip.
func setupDB(t *testing.T) {
	t.Helper()
	testOnce.Do(func() {
		dsn := os.Getenv("TEST_DATABASE_URL")
		if dsn == "" {
			dsn = os.Getenv("AKSA_COINS_TEST_DSN")
		}
		if dsn == "" {
			testSkip = "TEST_DATABASE_URL not set — skipping coin DB tests"
			return
		}
		db, err := sql.Open("pgx", dsn)
		if err != nil {
			testSkip = fmt.Sprintf("cannot open test DB: %v", err)
			return
		}
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if err := db.PingContext(ctx); err != nil {
			testSkip = fmt.Sprintf("test DB unreachable: %v — start Postgres and set TEST_DATABASE_URL", err)
			return
		}
		testDB = db
		ctx2 := context.Background()
		// Clean slate, then the real migrations in order.
		if _, err := testDB.ExecContext(ctx2, `DROP TABLE IF EXISTS payout_destinations, audiobook_deliveries, audiobook_projects, audiobook_applications, audiobook_jobs, voice_profiles, admin_audit_log, email_verification_tokens, cover_contracts, cover_bids, cover_jobs, illustrator_profiles, bible_entries, fanfic_offers, fanfic_licenses, contract_ratings, retainer_charges, contract_milestones, contracts, job_bids, marketplace_jobs, user_capabilities, chapter_unlocks, coin_abuse_flags, reading_sessions, coin_ledger, coin_balances, reading_progress, library_entries, chapters, novels, refresh_tokens, schema_migrations, users CASCADE`); err != nil {
			testSkip = fmt.Sprintf("cannot reset test schema: %v", err)
			return
		}
		for _, p := range []string{
			migrationPath("../../migrations/000001_init.up.sql"),
			migrationPath("../../migrations/000002_seed.up.sql"),
			migrationPath("../../migrations/000003_coin.up.sql"),
			migrationPath("../../migrations/000004_marketplace.up.sql"),
			// Unlock visibility reads scheduled_at (000012); the
			// unlock split reads the fanfic snapshot columns (000014).
			migrationPath("../../migrations/000012_story_bible.up.sql"),
			migrationPath("../../migrations/000014_fanfic_licensing.up.sql"),
			// 000021 adds the
			// economy-hardening columns the ledger now requires
			// (user-bound idempotency, dispute kinds, fee snapshot).
			migrationPath("../../migrations/000008_illustrator.up.sql"),
			migrationPath("../../migrations/000021_economy_hardening.up.sql"),
			// 000024 is the paywall invariant (free => price 0,
			// locked => price 1..1000); unlock/heartbeat predicates
			// are fail-closed on price, so the test schema must
			// carry the same invariant as production.
			migrationPath("../../migrations/000024_paywall_invariant.up.sql"),
			// 000025 novel visibility: unlock/heartbeat require public.
			migrationPath("../../migrations/000025_novel_visibility.up.sql"),
			// Unlock split reads audiobook_projects (000007) incl. its
			// fee snapshot column (000031).
			migrationPath("../../migrations/000007_studio.up.sql"),
			migrationPath("../../migrations/000031_voice_escrow_audio.up.sql"),
			// 000044 paid/free buckets: the ledger core writes
			// paid_amount/free_amount on every grant.
			migrationPath("../../migrations/000044_coin_buckets.up.sql"),
			// 000054 earned bucket: ledger core writes earned_amount.
			migrationPath("../../migrations/000054_payout_engine.up.sql"),
			// Unlock/heartbeat moderation gates (2026-12-16 audit):
			// takedown (000040), deleted_at + moderation_hidden_at
			// + taxonomy tags (000047), adult opt-in (000050).
			migrationPath("../../migrations/000040_novel_takedown.up.sql"),
			migrationPath("../../migrations/000047_dynamic_dashboard.up.sql"),
			migrationPath("../../migrations/000050_adult_content.up.sql"),
		} {
			b, err := os.ReadFile(p)
			if err != nil {
				testSkip = fmt.Sprintf("cannot read %s: %v", p, err)
				return
			}
			if _, err := testDB.ExecContext(ctx2, string(b)); err != nil {
				testSkip = fmt.Sprintf("cannot apply %s: %v", p, err)
				return
			}
		}
	})
	if testSkip != "" {
		t.Skip(testSkip)
	}
}

// newUser creates a verified reader: fresh unverified accounts are
// sybil-gated from paid unlocks (000021), which is tested separately
// with newUnverifiedUser.
func newUser(t *testing.T) string {
	t.Helper()
	setupDB(t)
	var id string
	err := testDB.QueryRowContext(context.Background(),
		`INSERT INTO users (display_name, email, role, email_verified_at)
		 VALUES ('Tes Koin', 'tes-koin-' || gen_random_uuid() || '@novelovia.dev', 'reader', now())
		 RETURNING id`).Scan(&id)
	if err != nil {
		t.Fatalf("create test user: %v", err)
	}
	return id
}

func balance(t *testing.T, userID string) int64 {
	t.Helper()
	var b int64
	if err := testDB.QueryRowContext(context.Background(),
		`SELECT balance FROM coin_balances WHERE user_id = $1`, userID).Scan(&b); err != nil {
		t.Fatalf("read balance: %v", err)
	}
	return b
}

func ledgerCount(t *testing.T, userID string) int {
	t.Helper()
	var n int
	if err := testDB.QueryRowContext(context.Background(),
		`SELECT COUNT(*) FROM coin_ledger WHERE user_id = $1`, userID).Scan(&n); err != nil {
		t.Fatalf("count ledger: %v", err)
	}
	return n
}

func ledgerSum(t *testing.T, userID string) int64 {
	t.Helper()
	var s int64
	if err := testDB.QueryRowContext(context.Background(),
		`SELECT COALESCE(SUM(amount), 0) FROM coin_ledger WHERE user_id = $1`, userID).Scan(&s); err != nil {
		t.Fatalf("sum ledger: %v", err)
	}
	return s
}

func TestCheckinTwiceSameDay(t *testing.T) {
	ctx := context.Background()
	u := newUser(t)
	after, granted, err := coins.CheckIn(ctx, testDB, u, coins.DefaultCheckinAmount)
	if err != nil || !granted || after != 10 {
		t.Fatalf("first check-in: after=%d granted=%v err=%v (want 10, true, nil)", after, granted, err)
	}
	after, granted, err = coins.CheckIn(ctx, testDB, u, coins.DefaultCheckinAmount)
	if err != nil || granted || after != 10 {
		t.Fatalf("second check-in same day: after=%d granted=%v err=%v (want 10, false, nil)", after, granted, err)
	}
	if got := ledgerCount(t, u); got != 1 {
		t.Fatalf("ledger rows = %d, want 1", got)
	}
}

func TestReplay100Times(t *testing.T) {
	ctx := context.Background()
	u := newUser(t)
	for i := 0; i < 100; i++ {
		after, _, err := coins.CheckIn(ctx, testDB, u, coins.DefaultCheckinAmount)
		if err != nil {
			t.Fatalf("replay %d: err=%v", i, err)
		}
		if after != 10 {
			t.Fatalf("replay %d: balance after=%d, want 10", i, after)
		}
	}
	if got := balance(t, u); got != 10 {
		t.Fatalf("balance=%d, want 10", got)
	}
	if got := ledgerCount(t, u); got != 1 {
		t.Fatalf("ledger rows=%d, want 1", got)
	}
}

func TestReplayDifferentPayloadRejected(t *testing.T) {
	ctx := context.Background()
	u := newUser(t)
	if _, _, err := coins.CheckIn(ctx, testDB, u, 10); err != nil {
		t.Fatalf("check-in: %v", err)
	}
	loc, _ := time.LoadLocation("Asia/Jakarta")
	day := time.Now().In(loc).Format("2006-01-02")
	_, _, err := coins.GrantCoins(ctx, testDB, coins.Grant{
		UserID:         u,
		Amount:         20, // same key, different amount
		Kind:           coins.KindCheckin,
		IdempotencyKey: "checkin:" + u + ":" + day,
	})
	if !errors.Is(err, coins.ErrIdempotencyMismatch) {
		t.Fatalf("replay with different amount: err=%v, want ErrIdempotencyMismatch", err)
	}
	if got := balance(t, u); got != 10 {
		t.Fatalf("balance=%d, want 10 (original grant untouched)", got)
	}
}

func TestConcurrentUnlockDifferentChapters(t *testing.T) {
	ctx := context.Background()
	u := newUser(t)
	if _, _, err := coins.CheckIn(ctx, testDB, u, 10); err != nil {
		t.Fatalf("check-in: %v", err)
	}
	// Balance is 10; two concurrent unlocks of DIFFERENT chapters at -10
	// each must leave exactly one winner and a final balance of 0.
	var wg sync.WaitGroup
	results := make([]error, 2)
	granted := make([]bool, 2)
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			_, granted[i], results[i] = coins.UnlockChapter(ctx, testDB, u,
				fmt.Sprintf("chapter-concurrent-%d", i), coins.DefaultUnlockCost)
		}(i)
	}
	wg.Wait()
	winners := 0
	for i := 0; i < 2; i++ {
		if granted[i] {
			winners++
		}
		if results[i] != nil && !errors.Is(results[i], coins.ErrInsufficientBalance) {
			t.Fatalf("unlock %d: unexpected err=%v", i, results[i])
		}
	}
	if winners != 1 {
		t.Fatalf("winners=%d, want exactly 1", winners)
	}
	if got := balance(t, u); got != 0 {
		t.Fatalf("final balance=%d, want 0 (never negative)", got)
	}
	if got := ledgerCount(t, u); got != 2 { // 1 check-in + 1 unlock
		t.Fatalf("ledger rows=%d, want 2", got)
	}
}

func TestDoubleClickSameChapter(t *testing.T) {
	ctx := context.Background()
	u := newUser(t)
	if _, _, err := coins.CheckIn(ctx, testDB, u, 10); err != nil {
		t.Fatalf("check-in: %v", err)
	}
	var wg sync.WaitGroup
	granted := make([]bool, 2)
	errs := make([]error, 2)
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			_, granted[i], errs[i] = coins.UnlockChapter(ctx, testDB, u, "chapter-same", coins.DefaultUnlockCost)
		}(i)
	}
	wg.Wait()
	winners := 0
	for i := 0; i < 2; i++ {
		if errs[i] != nil {
			t.Fatalf("unlock %d: err=%v", i, errs[i])
		}
		if granted[i] {
			winners++
		}
	}
	if winners != 1 {
		t.Fatalf("winners=%d, want exactly 1 (double-click charges once)", winners)
	}
	if got := balance(t, u); got != 0 {
		t.Fatalf("final balance=%d, want 0", got)
	}
}

func TestSpendMoreThanBalance(t *testing.T) {
	ctx := context.Background()
	u := newUser(t)
	if _, _, err := coins.CheckIn(ctx, testDB, u, 10); err != nil {
		t.Fatalf("check-in: %v", err)
	}
	_, _, err := coins.UnlockChapter(ctx, testDB, u, "chapter-expensive", 20)
	if !errors.Is(err, coins.ErrInsufficientBalance) {
		t.Fatalf("overspend: err=%v, want ErrInsufficientBalance", err)
	}
	if got := balance(t, u); got != 10 {
		t.Fatalf("balance=%d, want 10", got)
	}
	if got := ledgerCount(t, u); got != 1 {
		t.Fatalf("ledger rows=%d, want 1 (failed spend writes nothing)", got)
	}
}

func TestZeroAmountRejected(t *testing.T) {
	ctx := context.Background()
	u := newUser(t)
	_, _, err := coins.GrantCoins(ctx, testDB, coins.Grant{
		UserID: u, Amount: 0, Kind: coins.KindCheckin, IdempotencyKey: "zero-test",
	})
	if !errors.Is(err, coins.ErrInvalidAmount) {
		t.Fatalf("zero amount: err=%v, want ErrInvalidAmount", err)
	}
}

func TestDailyReadCap(t *testing.T) {
	ctx := context.Background()
	u := newUser(t)
	for i := 1; i <= 10; i++ {
		after, granted, err := coins.GrantReadReward(ctx, testDB, u,
			fmt.Sprintf("chapter-cap-%d", i), coins.DefaultReadReward, coins.DefaultDailyReadCap)
		if err != nil || !granted || after != int64(i*5) {
			t.Fatalf("read reward %d: after=%d granted=%v err=%v (want %d, true, nil)", i, after, granted, err, i*5)
		}
	}
	// 11th chapter the same day: cap reached — no reward, no error, no row.
	after, granted, err := coins.GrantReadReward(ctx, testDB, u,
		"chapter-cap-11", coins.DefaultReadReward, coins.DefaultDailyReadCap)
	if err != nil || granted || after != 50 {
		t.Fatalf("11th read: after=%d granted=%v err=%v (want 50, false, nil)", after, granted, err)
	}
	if got := ledgerCount(t, u); got != 10 {
		t.Fatalf("ledger rows=%d, want 10", got)
	}
}

func TestLedgerMatchesBalance(t *testing.T) {
	ctx := context.Background()
	u := newUser(t)
	if _, _, err := coins.CheckIn(ctx, testDB, u, 10); err != nil {
		t.Fatalf("check-in: %v", err)
	}
	if _, _, err := coins.GrantReadReward(ctx, testDB, u, "chapter-audit-1", 5, 50); err != nil {
		t.Fatalf("read reward: %v", err)
	}
	if _, _, err := coins.UnlockChapter(ctx, testDB, u, "chapter-audit-1", 10); err != nil {
		t.Fatalf("unlock: %v", err)
	}
	// +10 +5 -10 = 5, and SUM(ledger) must equal the cached balance.
	if got := balance(t, u); got != 5 {
		t.Fatalf("balance=%d, want 5", got)
	}
	if got := ledgerSum(t, u); got != 5 {
		t.Fatalf("SUM(ledger)=%d, want 5 (ledger is the source of truth)", got)
	}
}
