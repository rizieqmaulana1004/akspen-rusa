package app

// Coin-credit sources (000068): Midtrans payment_type mapping,
// fail-closed reserved-source seams, and DB integration for
// settlement recording + Google Play (paid) / AdMob (free) credit
// semantics. DB tests need TEST_DATABASE_URL, own schema, and skip
// without it — same pattern as reader_features_internal_test.go.
// Fake verifiers here prove bucket/idempotency behaviour only;
// they are NOT verification and no route uses them.

import (
	"context"
	"database/sql"
	"errors"
	"net/url"
	"os"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
	_ "github.com/jackc/pgx/v5/stdlib"

	"novelovia/backend/internal/coins"
	"novelovia/backend/internal/migrate"
)

func TestMidtransPaymentSourceMapping(t *testing.T) {
	va := func(bank string) midtransNotification {
		n := midtransNotification{PaymentType: "bank_transfer"}
		n.VANumbers = append(n.VANumbers, struct {
			Bank     string `json:"bank"`
			VANumber string `json:"va_number"`
		}{Bank: bank, VANumber: "123"})
		return n
	}
	cases := []struct {
		name   string
		notif  midtransNotification
		source coins.Source
		detail string
	}{
		{"qris", midtransNotification{PaymentType: "qris", Acquirer: "gopay"},
			coins.SourceQRIS, "gopay"},
		{"va bca", va("bca"), coins.SourceVA, "bca"},
		{"va permata", midtransNotification{PaymentType: "bank_transfer",
			PermataVANumber: "999"}, coins.SourceVA, "permata"},
		{"echannel mandiri", midtransNotification{PaymentType: "echannel",
			BillKey: "1", BillerCode: "70012"}, coins.SourceVA, "mandiri"},
		{"gopay", midtransNotification{PaymentType: "gopay"},
			coins.SourceEWallet, "gopay"},
		{"card", midtransNotification{PaymentType: "credit_card", Bank: "bni"},
			coins.SourceCard, "bni"},
		{"cstore", midtransNotification{PaymentType: "cstore", Store: "alfamart"},
			coins.SourceConvenienceStore, "alfamart"},
		{"unknown future type", midtransNotification{PaymentType: "dana_qr"},
			coins.SourceOther, "dana_qr"},
		{"empty", midtransNotification{}, "", ""},
		{"hostile detail dropped", midtransNotification{PaymentType: "qris",
			Acquirer: "<script>"}, coins.SourceQRIS, ""},
	}
	for _, c := range cases {
		source, detail := midtransPaymentSource(c.notif)
		if source != c.source || detail != c.detail {
			t.Errorf("%s: (%q,%q), want (%q,%q)",
				c.name, source, detail, c.source, c.detail)
		}
		if source != "" {
			if _, ok := coins.LookupSource(source); !ok {
				t.Errorf("%s: source %q not in registry", c.name, source)
			}
		}
	}
}

// Without a verifier both reserved sources refuse to credit —
// there is no configuration in which they mint coins today.
func TestReservedCoinSourcesFailClosed(t *testing.T) {
	ctx := context.Background()
	gp := &googlePlayCreditService{s: &server{}}
	if _, _, _, err := gp.Redeem(ctx,
		"00000000-0000-4000-8000-000000000099", "coins-50", "token"); !errors.Is(err, errCoinSourceNotConfigured) {
		t.Errorf("google play redeem err = %v, want not configured", err)
	}
	ad := &admobRewardService{s: &server{}}
	if _, _, err := ad.Credit(ctx, url.Values{}); !errors.Is(err, errCoinSourceNotConfigured) {
		t.Errorf("admob credit err = %v, want not configured", err)
	}
}

func sourceTestPool(t *testing.T, schema string) *pgxpool.Pool {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set — skipping coin source DB tests")
	}
	ctx := context.Background()
	boot, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	if _, err := boot.Exec(ctx,
		`DROP SCHEMA IF EXISTS `+schema+` CASCADE; CREATE SCHEMA `+schema); err != nil {
		t.Fatalf("reset schema: %v", err)
	}
	boot.Close()
	parsed, err := url.Parse(dsn)
	if err != nil {
		t.Fatalf("parse dsn: %v", err)
	}
	q := parsed.Query()
	q.Set("search_path", schema+",public")
	parsed.RawQuery = q.Encode()
	pool, err := pgxpool.New(ctx, parsed.String())
	if err != nil {
		t.Fatalf("connect schema: %v", err)
	}
	t.Cleanup(pool.Close)
	if _, err := migrate.Up(ctx, pool); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	return pool
}

func seedSourceUser(t *testing.T, pool *pgxpool.Pool, email string) string {
	t.Helper()
	var id string
	err := pool.QueryRow(context.Background(),
		`INSERT INTO users (display_name, email, role, email_verified_at, created_at)
		 VALUES ('Tes Sumber', $1, 'reader', now(), now() - interval '2 days')
		 RETURNING id::text`, email).Scan(&id)
	if err != nil {
		t.Fatalf("seed user: %v", err)
	}
	return id
}

// Backfill honesty: sandbox history becomes SANDBOX, Midtrans
// history stays NULL (method was never recorded), and the down
// migration restores the old schema.
func TestCoinSourceMigrationBackfillAndDown(t *testing.T) {
	pool := sourceTestPool(t, "novelovia_source_mig_test")
	ctx := context.Background()
	// Later migrations sit on top of 000068; step over however
	// many there are (000090 at Area D) instead of pinning the list.
	for {
		v, err := migrate.Down(ctx, pool)
		if err != nil {
			t.Fatalf("down = %q, %v", v, err)
		}
		if v == "000068_coin_credit_sources" {
			break
		}
	}
	userID := seedSourceUser(t, pool, "backfill@test.novelovia.dev")
	var sandboxOrder, midtransOrder string
	if err := pool.QueryRow(ctx,
		`INSERT INTO coin_orders (user_id, coins, price_idr, provider, provider_ref, idempotency_key, status, paid_at)
		 VALUES ($1, 50, 15000, 'sandbox', 'sb-1', 'sb-1', 'paid', now()) RETURNING id::text`,
		userID).Scan(&sandboxOrder); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx,
		`INSERT INTO coin_orders (user_id, coins, price_idr, provider, provider_ref, idempotency_key, status, paid_at)
		 VALUES ($1, 50, 15000, 'midtrans', 'NVL-1', 'mt-1', 'paid', now()) RETURNING id::text`,
		userID).Scan(&midtransOrder); err != nil {
		t.Fatal(err)
	}
	for i, oid := range []string{sandboxOrder, midtransOrder} {
		if _, err := pool.Exec(ctx,
			`INSERT INTO coin_ledger (user_id, amount, kind, idempotency_key, balance_after, ref_type, ref_id, paid_amount, paid_balance_after)
			 VALUES ($1, 50, 'purchase', $2, $3, 'coin_order', $4, 50, $3)`,
			userID, "purchase:order:"+oid, 50*(i+1), oid); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := migrate.Up(ctx, pool); err != nil {
		t.Fatalf("re-up: %v", err)
	}
	var method, source *string
	if err := pool.QueryRow(ctx,
		`SELECT payment_method FROM coin_orders WHERE id = $1`, sandboxOrder).Scan(&method); err != nil {
		t.Fatal(err)
	}
	if method == nil || *method != "SANDBOX" {
		t.Errorf("sandbox order payment_method = %v, want SANDBOX", method)
	}
	if err := pool.QueryRow(ctx,
		`SELECT source FROM coin_ledger WHERE ref_id = $1`, sandboxOrder).Scan(&source); err != nil {
		t.Fatal(err)
	}
	if source == nil || *source != "SANDBOX" {
		t.Errorf("sandbox ledger source = %v, want SANDBOX", source)
	}
	method, source = nil, nil
	if err := pool.QueryRow(ctx,
		`SELECT payment_method FROM coin_orders WHERE id = $1`, midtransOrder).Scan(&method); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx,
		`SELECT source FROM coin_ledger WHERE ref_id = $1`, midtransOrder).Scan(&source); err != nil {
		t.Fatal(err)
	}
	if method != nil || source != nil {
		t.Errorf("legacy midtrans method/source = %v/%v, want NULL/NULL (never guessed)", method, source)
	}
	// DB invariants bite direct-SQL writers too.
	if _, err := pool.Exec(ctx,
		`INSERT INTO coin_ledger (user_id, amount, kind, idempotency_key, balance_after, paid_amount, free_amount, source)
		 VALUES ($1, 5, 'ad_reward', 'bad-admob', 105, 5, 0, 'ADMOB_REWARD')`, userID); err == nil {
		t.Error("ADMOB_REWARD into paid bucket accepted by DB")
	}
	if _, err := pool.Exec(ctx,
		`INSERT INTO coin_orders (user_id, coins, price_idr, provider, provider_ref, idempotency_key, payment_method)
		 VALUES ($1, 50, 15000, 'midtrans', 'NVL-2', 'mt-2', 'GOOGLE_PLAY')`, userID); err == nil {
		t.Error("GOOGLE_PLAY method on midtrans order accepted by DB")
	}
}

type fakePlayVerifier struct{ v verifiedGooglePlayPurchase }

func (f fakePlayVerifier) VerifyPurchase(_ context.Context, _, _ string) (verifiedGooglePlayPurchase, error) {
	return f.v, nil
}

type fakeAdMobVerifier struct{ v verifiedAdMobReward }

func (f fakeAdMobVerifier) VerifyReward(_ context.Context, _ url.Values) (verifiedAdMobReward, error) {
	return f.v, nil
}

func seedLockedChapter(t *testing.T, pool *pgxpool.Pool, authorID, slug string, cost int) string {
	t.Helper()
	ctx := context.Background()
	var novelID, chapterID string
	if err := pool.QueryRow(ctx,
		`INSERT INTO novels (slug, title, author_id, genre, is_public)
		 VALUES ($1, 'Tes Sumber', $2, 'romance', true) RETURNING id::text`,
		slug, authorID).Scan(&novelID); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx,
		`INSERT INTO chapters (novel_id, number, title, body, is_published, is_locked, unlock_cost_coins)
		 VALUES ($1, 1, 'Bab 1', 'isi', true, true, $2) RETURNING id::text`,
		novelID, cost).Scan(&chapterID); err != nil {
		t.Fatal(err)
	}
	return chapterID
}

func unlockWith(t *testing.T, userID, chapterID string) {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	parsed, err := url.Parse(dsn)
	if err != nil {
		t.Fatal(err)
	}
	q := parsed.Query()
	q.Set("search_path", "novelovia_source_test,public")
	parsed.RawQuery = q.Encode()
	db, err := sql.Open("pgx", parsed.String())
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	res, err := coins.UnlockChapterWithEntitlement(context.Background(), db, userID, chapterID)
	if err != nil || !res.Charged {
		t.Fatalf("unlock = %+v, %v", res, err)
	}
}

// End-to-end semantics: Midtrans VA pending records the method
// without granting, QRIS settlement grants paid + source and
// replays grant nothing; Google Play credits paid and its unlock
// spend becomes author earned; AdMob credits free and its unlock
// spend earns the author nothing cashable.
func TestCoinSourceSettlementAndReservedCredits(t *testing.T) {
	pool := sourceTestPool(t, "novelovia_source_test")
	ctx := context.Background()
	s := &server{pool: pool}
	buyer := seedSourceUser(t, pool, "buyer-source@test.novelovia.dev")

	// --- Midtrans: pending VA, then QRIS settlement. ---
	var orderID string
	if err := pool.QueryRow(ctx,
		`INSERT INTO coin_orders (user_id, coins, price_idr, provider, provider_ref, idempotency_key)
		 VALUES ($1, 50, 15000, 'midtrans', 'NVL-SRC-1', 'src-1') RETURNING id::text`,
		buyer).Scan(&orderID); err != nil {
		t.Fatal(err)
	}
	order, err := scanCoinOrder(pool.QueryRow(ctx,
		`SELECT `+coinOrderCols+` FROM coin_orders o WHERE o.id = $1`, orderID))
	if err != nil {
		t.Fatal(err)
	}
	if order.PaymentMethod != nil {
		t.Fatalf("pending order method = %v, want NULL until chosen", order.PaymentMethod)
	}
	vaNotif := midtransNotification{OrderID: "NVL-SRC-1",
		TransactionStatus: "pending", PaymentType: "bank_transfer"}
	vaNotif.VANumbers = append(vaNotif.VANumbers, struct {
		Bank     string `json:"bank"`
		VANumber string `json:"va_number"`
	}{Bank: "bca", VANumber: "123"})
	status, bal, granted, err := s.applyMidtransOutcome(ctx, order, vaNotif, "midtrans_webhook")
	if err != nil || status != "pending" || granted || bal != 0 {
		t.Fatalf("pending VA = %s bal=%d granted=%v err=%v", status, bal, granted, err)
	}
	var method, detail *string
	if err := pool.QueryRow(ctx,
		`SELECT payment_method, payment_method_detail FROM coin_orders WHERE id = $1`,
		orderID).Scan(&method, &detail); err != nil {
		t.Fatal(err)
	}
	if method == nil || *method != "VA" || detail == nil || *detail != "bca" {
		t.Fatalf("pending VA method = %v/%v, want VA/bca", method, detail)
	}
	// Buyer abandons the VA and pays QRIS on the same transaction:
	// settlement overwrites the method and grants paid coins once.
	qrisNotif := midtransNotification{OrderID: "NVL-SRC-1",
		TransactionStatus: "settlement", PaymentType: "qris", Acquirer: "gopay"}
	status, bal, granted, err = s.applyMidtransOutcome(ctx, order, qrisNotif, "midtrans_webhook")
	if err != nil || status != "paid" || !granted || bal != 50 {
		t.Fatalf("qris settlement = %s bal=%d granted=%v err=%v", status, bal, granted, err)
	}
	// Webhook replay: no second grant.
	if _, bal, granted, err = s.applyMidtransOutcome(ctx, order, qrisNotif, "midtrans_webhook"); err != nil || granted || bal != 50 {
		t.Fatalf("qris replay bal=%d granted=%v err=%v", bal, granted, err)
	}
	var src *string
	var paidAmt, freeAmt, earnedAmt int64
	if err := pool.QueryRow(ctx,
		`SELECT source, paid_amount, free_amount, earned_amount FROM coin_ledger
		  WHERE ref_type = 'coin_order' AND ref_id = $1 AND kind = 'purchase'`,
		orderID).Scan(&src, &paidAmt, &freeAmt, &earnedAmt); err != nil {
		t.Fatal(err)
	}
	if src == nil || *src != "QRIS" || paidAmt != 50 || freeAmt != 0 || earnedAmt != 0 {
		t.Errorf("ledger source/split = %v %d/%d/%d, want QRIS 50/0/0", src, paidAmt, freeAmt, earnedAmt)
	}
	if err := pool.QueryRow(ctx,
		`SELECT payment_method, payment_method_detail FROM coin_orders WHERE id = $1`,
		orderID).Scan(&method, &detail); err != nil {
		t.Fatal(err)
	}
	if method == nil || *method != "QRIS" || detail == nil || *detail != "gopay" {
		t.Errorf("settled method = %v/%v, want QRIS/gopay", method, detail)
	}

	// --- Google Play seam (fake verifier): paid + earned-eligible. ---
	playBuyer := seedSourceUser(t, pool, "play-buyer@test.novelovia.dev")
	author := seedSourceUser(t, pool, "play-author@test.novelovia.dev")
	gp := &googlePlayCreditService{s: s, verifier: fakePlayVerifier{
		v: verifiedGooglePlayPurchase{OrderID: "GPA.1234-5678",
			ProductID: "coins-50", PriceAmountMicros: 15000000000, Currency: "IDR"}}}
	playOrder, bal, granted, err := gp.Redeem(ctx, playBuyer, "coins-50", "fake-token")
	if err != nil || !granted || bal != 50 {
		t.Fatalf("play redeem bal=%d granted=%v err=%v", bal, granted, err)
	}
	if playOrder.Provider != "google_play" || playOrder.PaymentMethod == nil ||
		*playOrder.PaymentMethod != "GOOGLE_PLAY" {
		t.Errorf("play order = %+v", playOrder)
	}
	if _, bal, granted, err = gp.Redeem(ctx, playBuyer, "coins-50", "fake-token"); err != nil || granted || bal != 50 {
		t.Fatalf("play replay bal=%d granted=%v err=%v", bal, granted, err)
	}
	if _, _, _, err = gp.Redeem(ctx, buyer, "coins-50", "fake-token"); err == nil {
		t.Error("play order credited to a second user")
	}
	total, paid, free, earned, err := coinBalanceSplitEarned(ctx, pool, playBuyer)
	if err != nil || total != 50 || paid != 50 || free != 0 || earned != 0 {
		t.Fatalf("play split = %d/%d/%d/%d err=%v, want 50/50/0/0", total, paid, free, earned, err)
	}
	chapterID := seedLockedChapter(t, pool, author, "play-unlock-src", 10)
	unlockWith(t, playBuyer, chapterID)
	_, _, _, authorEarned, err := coinBalanceSplitEarned(ctx, pool, author)
	if err != nil || authorEarned != 7 {
		t.Errorf("author earned from google-play spend = %d err=%v, want 7 (70%% of 10)", authorEarned, err)
	}

	// --- AdMob seam (fake verifier): free, never earned. ---
	adViewer := seedSourceUser(t, pool, "ad-viewer@test.novelovia.dev")
	adAuthor := seedSourceUser(t, pool, "ad-author@test.novelovia.dev")
	ad := &admobRewardService{s: s, verifier: fakeAdMobVerifier{
		v: verifiedAdMobReward{TransactionID: "admob-tx-1", UserID: adViewer,
			RewardCoins: 10, AdUnitID: "ca-app-pub-test", RewardItem: "coins"}}}
	bal, granted, err = ad.Credit(ctx, url.Values{})
	if err != nil || !granted || bal != 10 {
		t.Fatalf("admob credit bal=%d granted=%v err=%v", bal, granted, err)
	}
	if bal, granted, err = ad.Credit(ctx, url.Values{}); err != nil || granted || bal != 10 {
		t.Fatalf("admob replay bal=%d granted=%v err=%v", bal, granted, err)
	}
	total, paid, free, earned, err = coinBalanceSplitEarned(ctx, pool, adViewer)
	if err != nil || total != 10 || paid != 0 || free != 10 || earned != 0 {
		t.Fatalf("admob split = %d/%d/%d/%d err=%v, want 10/0/10/0", total, paid, free, earned, err)
	}
	adChapter := seedLockedChapter(t, pool, adAuthor, "admob-unlock-src", 10)
	unlockWith(t, adViewer, adChapter)
	_, _, _, adAuthorEarned, err := coinBalanceSplitEarned(ctx, pool, adAuthor)
	if err != nil || adAuthorEarned != 0 {
		t.Errorf("author earned from admob spend = %d err=%v, want 0 (free coins never cashable)", adAuthorEarned, err)
	}
}

// Sandbox settlement labels itself SANDBOX on order + ledger.
func TestSandboxSettlementSource(t *testing.T) {
	pool := sourceTestPool(t, "novelovia_source_sandbox_test")
	ctx := context.Background()
	s := &server{pool: pool}
	userID := seedSourceUser(t, pool, "sandbox-source@test.novelovia.dev")
	var orderID string
	if err := pool.QueryRow(ctx,
		`INSERT INTO coin_orders (user_id, coins, price_idr, provider, provider_ref, idempotency_key, payment_method)
		 VALUES ($1, 50, 15000, 'sandbox', 'sb-src-1', 'sb-src-1', 'SANDBOX') RETURNING id::text`,
		userID).Scan(&orderID); err != nil {
		t.Fatal(err)
	}
	order, bal, granted, err := s.settleOrderPaid(ctx, orderID)
	if err != nil || !granted || bal != 50 {
		t.Fatalf("sandbox settle bal=%d granted=%v err=%v", bal, granted, err)
	}
	if order.PaymentMethod == nil || *order.PaymentMethod != "SANDBOX" {
		t.Errorf("sandbox order method = %v", order.PaymentMethod)
	}
	var src *string
	if err := pool.QueryRow(ctx,
		`SELECT source FROM coin_ledger WHERE ref_id = $1 AND kind = 'purchase'`,
		orderID).Scan(&src); err != nil {
		t.Fatal(err)
	}
	if src == nil || *src != "SANDBOX" {
		t.Errorf("sandbox ledger source = %v, want SANDBOX", src)
	}
}
