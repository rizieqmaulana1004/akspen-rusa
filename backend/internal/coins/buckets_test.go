package coins

import (
	"errors"
	"testing"
)

// Paid/free bucket rules (000044): rewards are free, purchases and
// revenue are paid, spends eat free first, refunds claw paid only.
func TestBucketSplit(t *testing.T) {
	cases := []struct {
		kind             string
		amount           int64
		paidBal, freeBal int64
		wantPaid         int64
		wantFree         int64
		wantErr          bool
	}{
		{KindPurchase, 100, 0, 0, 100, 0, false},
		{KindCheckin, 10, 0, 0, 0, 10, false},
		{"event_reward", 50, 0, 0, 0, 50, false},
		{"referral_reward", 30, 0, 0, 0, 30, false},
		{KindRevenueShare, 7, 0, 0, 7, 0, false},
		{KindAdjustment, 20, 0, 0, 0, 20, false},
		// Unlock spends free first, then paid.
		{KindUnlockSpend, -10, 100, 6, -4, -6, false},
		{KindUnlockSpend, -10, 100, 50, 0, -10, false},
		{KindUnlockSpend, -10, 3, 6, 0, 0, true},
		// Refund claws paid only, even when free would cover it.
		{KindRefund, -40, 100, 50, -40, 0, false},
		{KindRefund, -40, 30, 500, 0, 0, true},
		// Penalty/adjustment debits may eat both, free first.
		{KindPenalty, -15, 100, 10, -5, -10, false},
	}
	for _, tc := range cases {
		paid, free, err := BucketSplit(tc.kind, tc.amount, tc.paidBal, tc.freeBal)
		if tc.wantErr {
			if !errors.Is(err, ErrInsufficientBalance) {
				t.Errorf("%s %d (paid %d free %d): err=%v, want insufficient",
					tc.kind, tc.amount, tc.paidBal, tc.freeBal, err)
			}
			continue
		}
		if err != nil || paid != tc.wantPaid || free != tc.wantFree {
			t.Errorf("%s %d (paid %d free %d): got (%d,%d,%v), want (%d,%d)",
				tc.kind, tc.amount, tc.paidBal, tc.freeBal,
				paid, free, err, tc.wantPaid, tc.wantFree)
		}
		if err := ValidateBucketSplit(tc.amount, paid, free); err != nil {
			t.Error(err)
		}
	}
}
