package coins

import "testing"

// Earned bucket rules (000054): revenue without source tracing is
// never cashable, spends eat free -> purchased -> earned, refunds
// claw purchased before earned, payout_hold is earned-only.
func TestBucketSplitEarned(t *testing.T) {
	cases := []struct {
		kind               string
		amount             int64
		paid, free, earned int64
		want               BucketDelta
		wantErr            bool
	}{
		// Credits: purchase/revenue default earned = 0.
		{KindPurchase, 100, 0, 0, 0, BucketDelta{Paid: 100}, false},
		{KindRevenueShare, 70, 0, 0, 0, BucketDelta{Paid: 70}, false},
		{KindEscrowRelease, 70, 0, 0, 0, BucketDelta{Paid: 70}, false},
		{"event_reward", 50, 0, 0, 0, BucketDelta{Free: 50}, false},
		{KindPayoutReturn, 70, 0, 0, 0, BucketDelta{Paid: 70, Earned: 70}, false},
		// Spend: free first, then purchased, earned last.
		// paid=100 (earned 60, purchased 40), free=10.
		{KindUnlockSpend, -10, 100, 10, 60, BucketDelta{Free: -10}, false},
		{KindUnlockSpend, -30, 100, 10, 60, BucketDelta{Paid: -20, Free: -10}, false},
		{KindUnlockSpend, -60, 100, 10, 60, BucketDelta{Paid: -50, Free: -10, Earned: -10}, false},
		{KindUnlockSpend, -111, 100, 10, 60, BucketDelta{}, true},
		// Refund: paid only, purchased before earned.
		{KindRefund, -40, 100, 500, 60, BucketDelta{Paid: -40}, false},
		{KindRefund, -70, 100, 500, 60, BucketDelta{Paid: -70, Earned: -30}, false},
		{KindRefund, -101, 100, 500, 60, BucketDelta{}, true},
		// Payout hold: earned only.
		{KindPayoutHold, -60, 100, 500, 60, BucketDelta{Paid: -60, Earned: -60}, false},
		{KindPayoutHold, -61, 100, 500, 60, BucketDelta{}, true},
	}
	for _, tc := range cases {
		got, err := BucketSplitEarned(tc.kind, tc.amount, tc.paid, tc.free, tc.earned)
		if tc.wantErr {
			if err == nil {
				t.Errorf("%s %d: want error, got %+v", tc.kind, tc.amount, got)
			}
			continue
		}
		if err != nil || got != tc.want {
			t.Errorf("%s %d (paid %d free %d earned %d): got %+v err %v, want %+v",
				tc.kind, tc.amount, tc.paid, tc.free, tc.earned, got, err, tc.want)
		}
	}
}

// SplitSourceComposition conserves exactly and never creates
// earned beyond the paid-funded part.
func TestSplitSourceComposition(t *testing.T) {
	// Gross 10, reader paid 4 / free 6; writer 7, platform 3.
	comps := SplitSourceComposition([]int64{7, 3}, 10, 4)
	if comps[0].Paid+comps[1].Paid != 4 {
		t.Fatalf("paid parts sum %d, want 4 (%+v)", comps[0].Paid+comps[1].Paid, comps)
	}
	for i, c := range comps {
		if c.Earned != c.Paid || c.Paid+c.Free != []int64{7, 3}[i] {
			t.Fatalf("comp %d = %+v", i, c)
		}
	}
	// All free: nothing earned (anti-laundering core).
	for _, c := range SplitSourceComposition([]int64{70, 30}, 100, 0) {
		if c.Earned != 0 || c.Paid != 0 {
			t.Fatalf("free-funded comp = %+v, want all free", c)
		}
	}
	// All paid: everything earned.
	comps = SplitSourceComposition([]int64{70, 30}, 100, 100)
	if comps[0].Earned != 70 || comps[1].Earned != 30 {
		t.Fatalf("paid-funded comps = %+v", comps)
	}
	// Awkward rounding still conserves.
	comps = SplitSourceComposition([]int64{1, 1, 1}, 3, 2)
	var paid int64
	for _, c := range comps {
		paid += c.Paid
	}
	if paid != 2 {
		t.Fatalf("rounding paid sum %d, want 2 (%+v)", paid, comps)
	}
}

func TestValidateBucketDelta(t *testing.T) {
	if err := ValidateBucketDelta(70, BucketDelta{Paid: 40, Free: 30, Earned: 40}, 0, 0, 0); err != nil {
		t.Fatalf("valid delta rejected: %v", err)
	}
	// Earned exceeding paid is the laundering shape: refuse.
	if err := ValidateBucketDelta(70, BucketDelta{Paid: 40, Free: 30, Earned: 70}, 0, 0, 0); err == nil {
		t.Fatal("earned > paid accepted")
	}
	// Debit beyond earned balance refuses.
	if err := ValidateBucketDelta(-70, BucketDelta{Paid: -70, Earned: -70}, 100, 0, 60); err == nil {
		t.Fatal("earned overdraft accepted")
	}
}

// Escrow draw composition: proportional, cumulative, clamped.
func TestEscrowDrawComposition(t *testing.T) {
	// Pool 1000: paid 400, earned-part 100. First draw 100.
	paid, earnedPart := escrowDrawComposition(1000, 400, 100, 0, 0, 0, 100)
	if paid != 40 || earnedPart != 10 {
		t.Fatalf("first draw paid=%d earnedPart=%d, want 40/10", paid, earnedPart)
	}
	// Second draw 900 (rest): totals must land exactly on pool.
	paid, earnedPart = escrowDrawComposition(1000, 400, 100, 100, 40, 10, 900)
	if paid != 360 || earnedPart != 90 {
		t.Fatalf("second draw paid=%d earnedPart=%d, want 360/90", paid, earnedPart)
	}
	// No pool traced: nothing paid/earned (fail closed).
	paid, earnedPart = escrowDrawComposition(0, 0, 0, 0, 0, 0, 100)
	if paid != 0 || earnedPart != 0 {
		t.Fatalf("untraced pool paid=%d earnedPart=%d", paid, earnedPart)
	}
}
