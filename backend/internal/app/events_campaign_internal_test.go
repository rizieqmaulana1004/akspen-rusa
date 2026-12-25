package app

import (
	"testing"
	"time"
)

func TestEventClaimWindowRecurring(t *testing.T) {
	loc := loadTimezone("Asia/Jakarta")
	ev := coinEvent{
		StartsAt: time.Date(2026, 12, 1, 0, 0, 0, 0, loc),
		EndsAt:   time.Date(2027, 1, 31, 23, 59, 0, 0, loc),
	}
	now := time.Date(2026, 12, 20, 8, 30, 0, 0, loc) // Minggu

	ev.Recurrence = "none"
	if _, _, period := eventClaimWindow(ev, "Asia/Jakarta", now); period != "" {
		t.Fatalf("none period = %q, want empty", period)
	}
	ev.Recurrence = "daily"
	start, _, period := eventClaimWindow(ev, "Asia/Jakarta", now)
	if period != "2026-12-20" || start.Day() != 20 {
		t.Fatalf("daily = %v %q", start, period)
	}
	ev.Recurrence = "weekly"
	start, _, period = eventClaimWindow(ev, "Asia/Jakarta", now)
	// Minggu 20 Des 2026: minggu ISO mulai Senin 14 Des.
	if period != "2026-W51" || start.Day() != 14 {
		t.Fatalf("weekly = %v %q", start, period)
	}
	ev.Recurrence = "monthly"
	start, _, period = eventClaimWindow(ev, "Asia/Jakarta", now)
	if period != "2026-12" || start.Day() != 1 {
		t.Fatalf("monthly = %v %q", start, period)
	}
	// Periode berikutnya beda kunci: klaim bisa lagi.
	ev.Recurrence = "daily"
	_, _, next := eventClaimWindow(ev, "Asia/Jakarta", now.AddDate(0, 0, 1))
	if next == "2026-12-20" {
		t.Fatalf("next daily period must differ, got %q", next)
	}
}

func TestValidCoinEventCampaign(t *testing.T) {
	loc := loadTimezone("Asia/Jakarta")
	base := coinEvent{
		TitleID: "Kontes", TitleEN: "Contest",
		EventType: "fansart_contest", Category: "lomba",
		Audience: "creator", Template: "banner", Recurrence: "none",
		ContestMetric: "likes", WinnerCount: 3,
		Target: 1, RewardCoins: 100,
		StartsAt: time.Date(2026, 12, 20, 0, 0, 0, 0, loc),
		EndsAt:   time.Date(2026, 12, 27, 0, 0, 0, 0, loc),
	}
	if !validCoinEvent(base) {
		t.Fatal("valid fansart contest rejected")
	}
	bad := base
	bad.ContestMetric = ""
	if validCoinEvent(bad) {
		t.Fatal("contest without metric accepted")
	}
	bad = base
	bad.Recurrence = "daily"
	if validCoinEvent(bad) {
		t.Fatal("recurring contest accepted")
	}
	for _, typ := range []string{"streak_days", "give_likes",
		"write_comments", "post_fanwork", "invite_friends",
		"checkin_days", "read_chapters"} {
		ev := base
		ev.EventType = typ
		ev.ContestMetric = ""
		ev.Audience = "reader"
		ev.Template = "card"
		if !validCoinEvent(ev) {
			t.Fatalf("campaign type %s rejected", typ)
		}
	}
	withTerms := base
	withTerms.TermsID = "1. Karya asli."
	withTerms.TermsEN = "1. Original work."
	if !validCoinEvent(withTerms) {
		t.Fatal("event with terms rejected")
	}
	bad = base
	bad.TermsID = string(make([]byte, 10001))
	if validCoinEvent(bad) {
		t.Fatal("oversized terms accepted")
	}
	bad = base
	bad.Audience = "semua"
	if validCoinEvent(bad) {
		t.Fatal("unknown audience accepted")
	}
}
