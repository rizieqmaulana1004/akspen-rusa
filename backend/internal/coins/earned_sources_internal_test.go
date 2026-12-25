package coins

import "testing"

// Withdrawable earned ONLY from other users' paid coins: every
// non-other-user source defaults earned = 0.
func TestEarnedOnlyFromOtherUsersPaidCoins(t *testing.T) {
	nonEarned := []string{
		KindPurchase, KindCheckin, KindReadReward, KindAdjustment,
		"event_reward", "referral_reward", "streak_bonus",
		KindRevenueShare, KindEscrowRelease, KindRetainer,
		KindGiftReceive,
	}
	for _, kind := range nonEarned {
		d, err := BucketSplitEarned(kind, 100, 0, 0, 0)
		if err != nil {
			t.Fatalf("%s: %v", kind, err)
		}
		if d.Earned != 0 {
			t.Errorf("%s default earned = %d, want 0 (untraced)", kind, d.Earned)
		}
	}
	// Free-funded income (check-in/event/referral coins spent by
	// another user) never becomes earned.
	for _, c := range SplitSourceComposition([]int64{50, 20, 30}, 100, 0) {
		if c.Earned != 0 {
			t.Errorf("free-funded comp earned = %d, want 0", c.Earned)
		}
	}
	// Paid-funded income from another user is earned.
	comps := SplitSourceComposition([]int64{50, 20, 30}, 100, 100)
	if comps[0].Earned != 50 || comps[1].Earned != 20 {
		t.Errorf("paid-funded comps = %+v", comps)
	}
	// Payout can only debit earned, never purchased/free.
	if _, err := BucketSplitEarned(KindPayoutHold, -50, 1000, 1000, 0); err == nil {
		t.Error("payout_hold with zero earned must fail")
	}
}
