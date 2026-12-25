package app

// Pure-logic tests for the 000042 economy: streak transitions and
// bonuses, referral qualification/caps, event windows, timezone and
// referral-code validation, and the Midtrans signature/outcome
// mapping. No DB — handlers are covered by the integration suite.

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestNextStreak(t *testing.T) {
	cases := []struct {
		name        string
		current     int
		last, today string
		want        int
		wantAlready bool
	}{
		{"first ever", 0, "", "2026-12-15", 1, false},
		{"next day extends", 3, "2026-12-14", "2026-12-15", 4, false},
		{"month boundary extends", 6, "2026-11-30", "2026-12-01", 7, false},
		{"leap day extends", 1, "2028-02-28", "2028-02-29", 2, false},
		{"same day replay", 5, "2026-12-15", "2026-12-15", 5, true},
		{"timezone hop backwards", 5, "2026-12-15", "2026-12-14", 5, true},
		{"one missed day resets", 9, "2026-12-13", "2026-12-15", 1, false},
		{"long gap resets", 30, "2026-11-01", "2026-12-15", 1, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, already := nextStreak(tc.current, tc.last, tc.today)
			if got != tc.want || already != tc.wantAlready {
				t.Errorf("nextStreak(%d,%q,%q) = (%d,%v), want (%d,%v)",
					tc.current, tc.last, tc.today, got, already, tc.want, tc.wantAlready)
			}
		})
	}
}

func TestEffectiveStreak(t *testing.T) {
	if got := effectiveStreak(5, "2026-12-15", "2026-12-15"); got != 5 {
		t.Errorf("today: got %d, want 5", got)
	}
	if got := effectiveStreak(5, "2026-12-14", "2026-12-15"); got != 5 {
		t.Errorf("yesterday (still alive): got %d, want 5", got)
	}
	if got := effectiveStreak(5, "2026-12-13", "2026-12-15"); got != 0 {
		t.Errorf("lapsed: got %d, want 0", got)
	}
	if got := effectiveStreak(0, "", "2026-12-15"); got != 0 {
		t.Errorf("never: got %d, want 0", got)
	}
}

func TestStreakBonus(t *testing.T) {
	cases := map[int]int64{0: 0, 1: 0, 6: 0, 7: 20, 8: 0, 29: 0, 30: 100, 31: 0, 60: 100, 90: 100}
	for day, want := range cases {
		if got := streakBonus(day); got != want {
			t.Errorf("streakBonus(%d) = %d, want %d", day, got, want)
		}
	}
}

func TestNextStreakBonus(t *testing.T) {
	cases := []struct {
		current, wantDay int
		wantCoins        int64
	}{
		{0, 7, 20}, {6, 7, 20}, {7, 30, 100}, {29, 30, 100},
		{30, 60, 100}, {59, 60, 100},
	}
	for _, tc := range cases {
		day, coins := nextStreakBonus(tc.current)
		if day != tc.wantDay || coins != tc.wantCoins {
			t.Errorf("nextStreakBonus(%d) = (%d,%d), want (%d,%d)",
				tc.current, day, coins, tc.wantDay, tc.wantCoins)
		}
	}
}

func TestReferralQualifies(t *testing.T) {
	old := 48 * time.Hour
	young := 12 * time.Hour
	cases := []struct {
		name     string
		verified bool
		age      time.Duration
		chapters int
		checkins int
		want     bool
	}{
		{"verified+old+3 chapters", true, old, 3, 0, true},
		{"verified+old+2 checkin days", true, old, 0, 2, true},
		{"exactly 24h", true, 24 * time.Hour, 3, 0, true},
		{"unverified never", false, old, 10, 10, false},
		{"under 24h never", true, young, 10, 10, false},
		{"no activity", true, old, 2, 1, false},
		{"just under both", true, old, 2, 1, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := referralQualifies(tc.verified, tc.age, tc.chapters, tc.checkins); got != tc.want {
				t.Errorf("referralQualifies(%v,%v,%d,%d) = %v, want %v",
					tc.verified, tc.age, tc.chapters, tc.checkins, got, tc.want)
			}
		})
	}
}

func TestReferralRewardAllowed(t *testing.T) {
	cases := []struct {
		today, total int
		want         bool
	}{
		{0, 0, true}, {4, 49, true}, {5, 10, false},
		{0, 50, false}, {5, 50, false}, {6, 60, false},
	}
	for _, tc := range cases {
		if got := referralRewardAllowed(tc.today, tc.total); got != tc.want {
			t.Errorf("referralRewardAllowed(%d,%d) = %v, want %v",
				tc.today, tc.total, got, tc.want)
		}
	}
}

func TestEventWindowState(t *testing.T) {
	start := time.Date(2026, 12, 15, 0, 0, 0, 0, time.UTC)
	end := start.Add(7 * 24 * time.Hour)
	if got := eventWindowState(true, start, end, start.Add(time.Hour)); got != "open" {
		t.Errorf("inside: %q, want open", got)
	}
	if got := eventWindowState(true, start, end, start.Add(-time.Hour)); got != "not_started" {
		t.Errorf("before: %q, want not_started", got)
	}
	if got := eventWindowState(true, start, end, end.Add(time.Hour)); got != "ended" {
		t.Errorf("after: %q, want ended", got)
	}
	if got := eventWindowState(false, start, end, start.Add(time.Hour)); got != "inactive" {
		t.Errorf("inactive: %q, want inactive", got)
	}
}

func TestValidTimezoneName(t *testing.T) {
	for _, ok := range []string{"Asia/Jakarta", "UTC", "America/New_York", "Asia/Makassar"} {
		if !validTimezoneName(ok) {
			t.Errorf("validTimezoneName(%q) = false, want true", ok)
		}
	}
	for _, bad := range []string{"", "Local", "WIB", "Asia/Nowhere", "../etc/passwd", "GMT+7"} {
		if validTimezoneName(bad) {
			t.Errorf("validTimezoneName(%q) = true, want false", bad)
		}
	}
}

func TestReferralCodeShape(t *testing.T) {
	code, err := newReferralCode()
	if err != nil {
		t.Fatalf("newReferralCode: %v", err)
	}
	if !strings.HasPrefix(code, "NVL-") || len(code) != 10 {
		t.Errorf("code %q: want NVL-XXXXXX", code)
	}
	if normalized, ok := normalizeReferralCode("  " + strings.ToLower(code) + " "); !ok || normalized != code {
		t.Errorf("normalize(%q) = (%q,%v), want (%q,true)", code, normalized, ok, code)
	}
	for _, bad := range []string{"", "ab", "NVL_1234", "code with spaces", strings.Repeat("A", 33)} {
		if _, ok := normalizeReferralCode(bad); ok {
			t.Errorf("normalizeReferralCode(%q) ok, want invalid", bad)
		}
	}
}

func TestMidtransSignature(t *testing.T) {
	// SHA512("NVL-abc" + "200" + "15000.00" + "test-server-key"),
	// computed independently of this package.
	const want = "b4c0dfbc34e012fda4d342a399e1b81e7d32b8640def30046fd515467aef029" +
		"c35dfd8dfffb5bc70bd5c49786f7799d5aff25a82420d981018edbdcbd28d36aa"
	sig := midtransSignature("NVL-abc", "200", "15000.00", "test-server-key")
	if sig != want {
		t.Fatalf("signature = %s, want %s", sig, want)
	}
	if !verifyMidtransSignature("NVL-abc", "200", "15000.00", "test-server-key", sig) {
		t.Error("valid signature rejected")
	}
	if verifyMidtransSignature("NVL-abc", "200", "15000.00", "wrong-key", sig) {
		t.Error("signature accepted with wrong server key")
	}
	if verifyMidtransSignature("NVL-abc", "200", "99999.00", "test-server-key", sig) {
		t.Error("signature accepted for tampered gross_amount")
	}
	if verifyMidtransSignature("NVL-abc", "200", "15000.00", "", sig) {
		t.Error("signature accepted with empty server key")
	}
	if verifyMidtransSignature("NVL-abc", "200", "15000.00", "test-server-key", "") {
		t.Error("empty signature accepted")
	}
}

func TestMidtransOutcome(t *testing.T) {
	cases := []struct{ tx, fraud, want string }{
		{"settlement", "", "paid"},
		{"capture", "accept", "paid"},
		{"capture", "challenge", "pending"},
		{"capture", "deny", "failed"},
		{"capture", "", "pending"},
		{"pending", "", "pending"},
		{"deny", "", "failed"},
		{"cancel", "", "failed"},
		{"expire", "", "expired"},
		{"refund", "", "refunded"},
		{"partial_refund", "", "refunded"},
		{"something_new", "", "ignore"},
	}
	for _, tc := range cases {
		if got := midtransOutcome(tc.tx, tc.fraud); got != tc.want {
			t.Errorf("midtransOutcome(%q,%q) = %q, want %q", tc.tx, tc.fraud, got, tc.want)
		}
	}
}

func TestParseGrossAmountIDR(t *testing.T) {
	if got, ok := parseGrossAmountIDR("15000.00"); !ok || got != 15000 {
		t.Errorf("15000.00 -> (%d,%v), want (15000,true)", got, ok)
	}
	if got, ok := parseGrossAmountIDR("169000"); !ok || got != 169000 {
		t.Errorf("169000 -> (%d,%v), want (169000,true)", got, ok)
	}
	for _, bad := range []string{"", "abc", "-5.00", "NaN"} {
		if _, ok := parseGrossAmountIDR(bad); ok {
			t.Errorf("parseGrossAmountIDR(%q) ok, want invalid", bad)
		}
	}
}

func TestValidateMidtransStatus(t *testing.T) {
	order := coinOrder{ProviderRef: "NVL-abc", PriceIDR: 15000}
	good := midtransNotification{
		OrderID: "NVL-abc", StatusCode: "200", GrossAmount: "15000.00",
		TransactionStatus: "settlement",
	}
	good.SignatureKey = midtransSignature(good.OrderID, good.StatusCode, good.GrossAmount, "test-server-key")
	if err := validateMidtransStatus(good, order, "test-server-key"); err != nil {
		t.Errorf("valid status rejected: %v", err)
	}
	noSig := good
	noSig.SignatureKey = ""
	if err := validateMidtransStatus(noSig, order, "test-server-key"); err != nil {
		t.Errorf("status without signature rejected: %v", err)
	}
	badSig := good
	badSig.SignatureKey = strings.Repeat("0", 128)
	if err := validateMidtransStatus(badSig, order, "test-server-key"); err == nil {
		t.Error("status with wrong signature accepted")
	}
	wrongOrder := good
	wrongOrder.OrderID = "NVL-other"
	if err := validateMidtransStatus(wrongOrder, order, "test-server-key"); err == nil {
		t.Error("status for another order accepted")
	}
	wrongAmount := noSig
	wrongAmount.GrossAmount = "99999.00"
	if err := validateMidtransStatus(wrongAmount, order, "test-server-key"); err == nil {
		t.Error("status with wrong gross_amount accepted")
	}
}

func TestFetchMidtransTransactionStatus(t *testing.T) {
	var gotPath, gotAuth string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath, gotAuth = r.URL.Path, r.Header.Get("Authorization")
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"order_id":"NVL-abc","status_code":"200","gross_amount":"15000.00","transaction_status":"settlement","fraud_status":"accept"}`))
	}))
	defer srv.Close()
	p := &midtransProvider{serverKey: "test-server-key", client: srv.Client(), apiBaseURL: srv.URL}
	notif, err := p.fetchTransactionStatus(context.Background(), "NVL-abc")
	if err != nil {
		t.Fatalf("fetch: %v", err)
	}
	if gotPath != "/v2/NVL-abc/status" {
		t.Errorf("path = %s, want /v2/NVL-abc/status", gotPath)
	}
	wantAuth := "Basic " + base64.StdEncoding.EncodeToString([]byte("test-server-key:"))
	if gotAuth != wantAuth {
		t.Errorf("auth = %s, want %s", gotAuth, wantAuth)
	}
	if midtransOutcome(notif.TransactionStatus, notif.FraudStatus) != "paid" {
		t.Errorf("settlement did not map to paid: %+v", notif)
	}

	// Unknown transaction (Snap opened, nothing chosen yet).
	srv404 := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"status_code":"404","status_message":"Transaction doesn't exist."}`))
	}))
	defer srv404.Close()
	p.apiBaseURL = srv404.URL
	if _, err := p.fetchTransactionStatus(context.Background(), "NVL-abc"); !errors.Is(err, errMidtransNotFound) {
		t.Errorf("404 body err = %v, want errMidtransNotFound", err)
	}
	if (&midtransProvider{}).apiBase() != midtransAPISandboxBase {
		t.Error("sandbox apiBase wrong")
	}
	if (&midtransProvider{production: true}).apiBase() != midtransAPIProductionBase {
		t.Error("production apiBase wrong")
	}
}

// Snap return URLs must always be sent per transaction: without
// callbacks Midtrans falls back to the dashboard Finish Redirect
// URL, whose sandbox default sent buyers to example.com after
// paying (Maulana, 2026-12-15).
func TestCoinReturnURL(t *testing.T) {
	cases := []struct{ base, want string }{
		{"", "http://localhost:3000/coins"},
		{"  ", "http://localhost:3000/coins"},
		{"https://novelovia.com", "https://novelovia.com/coins"},
		{"https://novelovia.com/", "https://novelovia.com/coins"},
		{"http://localhost:3000", "http://localhost:3000/coins"},
		// The dashboard placeholder copied into env is never a
		// real frontend.
		{"https://example.com", "http://localhost:3000/coins"},
		{"https://example.com/", "http://localhost:3000/coins"},
	}
	for _, c := range cases {
		if got := coinReturnURL(c.base); got != c.want {
			t.Errorf("coinReturnURL(%q) = %q, want %q", c.base, got, c.want)
		}
		if strings.Contains(coinReturnURL(c.base), "example.com") {
			t.Errorf("coinReturnURL(%q) must never point at example.com", c.base)
		}
	}
}

func TestMidtransCreateCheckoutCallbacks(t *testing.T) {
	var gotPayload map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/snap/v1/transactions" {
			t.Errorf("path = %s, want /snap/v1/transactions", r.URL.Path)
		}
		raw, _ := io.ReadAll(r.Body)
		if err := json.Unmarshal(raw, &gotPayload); err != nil {
			t.Errorf("payload decode: %v", err)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"token":"snap-tok","redirect_url":"https://app.sandbox.midtrans.com/snap/v4/redirection/abc"}`))
	}))
	defer srv.Close()

	order := coinOrder{ProviderRef: "NVL-abc", PriceIDR: 15000, Coins: 50}
	for _, c := range []struct{ base, want string }{
		{"", "http://localhost:3000/coins"},
		{"https://novelovia.com/", "https://novelovia.com/coins"},
	} {
		p := &midtransProvider{
			serverKey: "test-server-key", client: srv.Client(),
			baseURL: srv.URL, frontendBaseURL: c.base,
		}
		res, err := p.CreateCheckout(context.Background(), order, "Pembeli", "pembeli@example.org")
		if err != nil {
			t.Fatalf("CreateCheckout(base=%q): %v", c.base, err)
		}
		if res.SnapToken != "snap-tok" {
			t.Errorf("snap token = %q, want snap-tok", res.SnapToken)
		}
		callbacks, ok := gotPayload["callbacks"].(map[string]any)
		if !ok {
			t.Fatalf("base=%q: payload has no callbacks object: %v", c.base, gotPayload)
		}
		for _, key := range []string{"finish", "unfinish", "error"} {
			if callbacks[key] != c.want {
				t.Errorf("base=%q callbacks.%s = %v, want %s",
					c.base, key, callbacks[key], c.want)
			}
		}
	}
}
