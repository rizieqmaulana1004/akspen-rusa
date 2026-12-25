package app

// Batch A+C pure-logic tests: sandbox fail-closed at the provider
// switch, chargeback mapping, proportional partial-refund math,
// event reward cap, and the published-chapter word gate.

import (
	"strings"
	"testing"
	"time"

	"novelovia/backend/internal/config"
)

func TestSandboxProviderFailClosed(t *testing.T) {
	cases := []struct {
		cfg  config.Config
		want string
	}{
		{config.Config{AppEnv: "dev", PaymentProvider: "sandbox"}, "sandbox"},
		{config.Config{PaymentProvider: "sandbox"}, "disabled"},
		{config.Config{AppEnv: "production", PaymentProvider: "sandbox"}, "disabled"},
		{config.Config{}, "disabled"},
		{config.Config{AppEnv: "dev"}, "disabled"},
		{config.Config{PaymentProvider: "midtrans"}, "midtrans"},
	}
	for _, tc := range cases {
		s := &server{cfg: tc.cfg}
		if got := s.paymentProvider().Name(); got != tc.want {
			t.Errorf("cfg %+v: provider=%q, want %q", tc.cfg, got, tc.want)
		}
		if s.sandboxEnabled() != (tc.want == "sandbox") {
			t.Errorf("cfg %+v: sandboxEnabled mismatch", tc.cfg)
		}
	}
}

func TestMidtransChargebackOutcome(t *testing.T) {
	for _, status := range []string{"refund", "partial_refund",
		"chargeback", "partial_chargeback"} {
		if got := midtransOutcome(status, ""); got != "refunded" {
			t.Errorf("midtransOutcome(%q) = %q, want refunded", status, got)
		}
	}
}

func TestRefundCoinsProportional(t *testing.T) {
	cases := []struct {
		coins         int
		price, refund int64
		want          int
	}{
		{100, 50000, 0, 0},
		{100, 50000, 50000, 100},
		{100, 50000, 25000, 50},
		{50, 15000, 5000, 17},  // 16.67 rounds to 17
		{50, 15000, 10000, 33}, // cumulative, no drift
		{50, 15000, 999999, 50},
	}
	for _, tc := range cases {
		if got := refundCoinsForIDR(tc.coins, tc.price, tc.refund); got != tc.want {
			t.Errorf("refundCoinsForIDR(%d,%d,%d) = %d, want %d",
				tc.coins, tc.price, tc.refund, got, tc.want)
		}
	}
}

func TestRefundAmountIDR(t *testing.T) {
	order := coinOrder{Coins: 100, PriceIDR: 50000}
	// Webhook partial: gross is the slice, an increment.
	amt, cum := refundAmountIDR(midtransNotification{
		TransactionStatus: "partial_refund", GrossAmount: "10000.00"}, order)
	if amt != 10000 || cum {
		t.Errorf("partial webhook: (%d,%v), want (10000,false)", amt, cum)
	}
	// Full chargeback: whole price, cumulative.
	amt, cum = refundAmountIDR(midtransNotification{
		TransactionStatus: "chargeback", GrossAmount: "50000.00"}, order)
	if amt != 50000 || !cum {
		t.Errorf("chargeback: (%d,%v), want (50000,true)", amt, cum)
	}
	// Status API refunds[] sum is cumulative.
	n := midtransNotification{TransactionStatus: "partial_refund",
		GrossAmount: "50000.00"}
	n.Refunds = append(n.Refunds,
		struct {
			RefundAmount string `json:"refund_amount"`
		}{"10000.00"},
		struct {
			RefundAmount string `json:"refund_amount"`
		}{"5000.00"})
	amt, cum = refundAmountIDR(n, order)
	if amt != 15000 || !cum {
		t.Errorf("status refunds: (%d,%v), want (15000,true)", amt, cum)
	}
}

func TestCoinEventRewardCap(t *testing.T) {
	ev := coinEvent{
		TitleID: "Event", TitleEN: "Event", EventType: "read_chapters",
		Category: "koin",
		Target:   3, RewardCoins: maxEventRewardCoins,
		StartsAt: time.Now(), EndsAt: time.Now().Add(time.Hour),
	}
	if !validCoinEvent(ev) {
		t.Error("reward at cap must be valid")
	}
	ev.RewardCoins = maxEventRewardCoins + 1
	if validCoinEvent(ev) {
		t.Error("reward above cap must be invalid")
	}
	ev.RewardCoins = 10
	ev.Category = ""
	if validCoinEvent(ev) {
		t.Error("empty category must be invalid")
	}
	ev.Category = "lomba!"
	if validCoinEvent(ev) {
		t.Error("non-slug category must be invalid")
	}
	ev.Category = "lomba"
	ev.Genre = "sci fi"
	if validCoinEvent(ev) {
		t.Error("unnormalised genre must be invalid")
	}
	ev.Genre = ""
	if !validCoinEvent(ev) {
		t.Error("empty genre (not genre-bound) must be valid")
	}
}

// Category/genre slugs (000061): admin input is normalised
// (trim/lowercase, space/underscore -> '-') before validation, so
// spelling variants cannot split one catalogue group.
func TestEventSlugNormalize(t *testing.T) {
	for raw, want := range map[string]string{
		"koin":          "koin",
		" Lomba Genre ": "lomba-genre",
		"SCI_FI":        "sci-fi",
		"":              "",
		"  ":            "",
	} {
		if got := normalizeEventSlug(raw); got != want {
			t.Errorf("normalizeEventSlug(%q) = %q, want %q", raw, got, want)
		}
	}
	if validEventSlug(strings.Repeat("a", 61), false) {
		t.Error("61-char slug must be invalid")
	}
	if !validEventSlug(strings.Repeat("a", 60), false) {
		t.Error("60-char slug must be valid")
	}
}

// Published-chapter word gate: restore / find & replace /
// suggestion paths (publishedChapterEditWordsOK) and the direct
// edit transitions (chapterEditWordsOK). A live chapter edited
// under 700 words blocks on every path; drafts stay short-able.
func TestPublishedChapterWordGate(t *testing.T) {
	s := &server{cfg: config.Config{MinChapterWords: 700}}
	short := strings.Repeat("kata ", 100)
	otherShort := strings.Repeat("lain ", 100)
	long := strings.Repeat("kata ", 700)
	if words, min, ok := s.publishedChapterEditWordsOK(true, long, short); ok ||
		words != 100 || min != 700 {
		t.Errorf("live chapter shrunk below floor: (%d,%d,%v), want block 100/700",
			words, min, ok)
	}
	if _, _, ok := s.publishedChapterEditWordsOK(true, long, long+"lagi"); !ok {
		t.Error("published chapter at/above floor must pass")
	}
	if _, _, ok := s.publishedChapterEditWordsOK(true, short, otherShort); ok {
		t.Error("legacy short live chapter body edit under floor must block")
	}
	if _, _, ok := s.publishedChapterEditWordsOK(true, short, short); !ok {
		t.Error("no-op rewrite of legacy short live chapter must pass")
	}
	if _, _, ok := s.publishedChapterEditWordsOK(false, long, short); !ok {
		t.Error("draft may be short")
	}
}

func TestChapterEditWordGateTransitions(t *testing.T) {
	s := &server{cfg: config.Config{MinChapterWords: 700}}
	now := time.Now()
	future := now.Add(24 * time.Hour)
	past := now.Add(-time.Hour)
	short := strings.Repeat("kata ", 100)
	otherShort := strings.Repeat("lain ", 100)
	long := strings.Repeat("kata ", 700)
	draft := chapterSchedule{}
	live := chapterSchedule{published: true, publishedAt: &past}
	scheduled := chapterSchedule{
		published: true, scheduledAt: &future, publishedAt: &future}
	cases := []struct {
		name       string
		cur, res   chapterSchedule
		curB, resB string
		wantOK     bool
	}{
		{"live body shrink", live, live, long, short, false},
		{"live body edit at floor", live, live, long, long + "lagi", true},
		{"live non-body edit legacy short", live, live, short, short, true},
		{"live body edit legacy short", live, live, short, otherShort, false},
		{"live pushed to schedule short", live, scheduled, short, short, false},
		{"live pushed to schedule long", live, scheduled, long, long, true},
		{"live unpublish and shrink", live, draft, long, short, true},
		{"draft edit short", draft, draft, long, short, true},
		{"draft publish short", draft, live, short, short, false},
		{"draft schedule short", draft, scheduled, short, short, false},
		{"scheduled edit short", scheduled, scheduled, long, short, false},
		{"scheduled title-only legacy short", scheduled, scheduled, short, short, false},
		{"scheduled goes live short", scheduled, live, short, short, false},
		{"scheduled unpublish shrink", scheduled, draft, long, short, true},
	}
	for _, tc := range cases {
		if _, _, ok := s.chapterEditWordsOK(tc.cur, tc.res,
			tc.curB, tc.resB, now); ok != tc.wantOK {
			t.Errorf("%s: ok = %v, want %v", tc.name, ok, tc.wantOK)
		}
	}
}
