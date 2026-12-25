package coins_test

import (
	"testing"

	"novelovia/backend/internal/coins"
)

// Fanfic split math (Fase 3): gross 100, platform 30% (Maulana
// 2026-12-14), original author 20%, translator 20%, editor 5% ->
// fanfic writer keeps 25. Shares sum to 100%.
func TestComputeSplitFanfic(t *testing.T) {
	shares := coins.ComputeSplitFanfic(100, "writer",
		&coins.SplitShare{UserID: "translator", Role: "translator", Percent: 20},
		&coins.SplitShare{UserID: "editor", Role: "editor", Percent: 5},
		&coins.SplitShare{UserID: "original", Role: "original_author", Percent: 20})
	want := map[string]int64{
		"writer": 25, "translator": 20, "editor": 5,
		"original_author": 20, "platform": 30,
	}
	var sum int64
	for _, s := range shares {
		sum += s.Amount
		if want[s.Role] != s.Amount {
			t.Fatalf("share %s = %d, want %d (%+v)", s.Role, s.Amount, want[s.Role], shares)
		}
		delete(want, s.Role)
	}
	if sum != 100 || len(want) != 0 {
		t.Fatalf("shares sum %d missing %v (%+v)", sum, want, shares)
	}
}

// Over-promised percents (translator 50 + editor 30 + original 30 =
// 110 > 70 available after the 30% platform fee) scale down
// proportionally; writer never negative and shares still sum exactly
// to gross, platform keeps its full 30%.
func TestComputeSplitFanficOverPromised(t *testing.T) {
	shares := coins.ComputeSplitFanfic(1000, "writer",
		&coins.SplitShare{UserID: "translator", Role: "translator", Percent: 50},
		&coins.SplitShare{UserID: "editor", Role: "editor", Percent: 30},
		&coins.SplitShare{UserID: "original", Role: "original_author", Percent: 30})
	var sum int64
	for _, s := range shares {
		if s.Amount < 0 {
			t.Fatalf("negative share %+v", s)
		}
		sum += s.Amount
	}
	if sum != 1000 {
		t.Fatalf("shares sum %d, want 1000 (%+v)", sum, shares)
	}
	for _, s := range shares {
		if s.Role == "platform" && s.Amount != 300 {
			t.Fatalf("platform share = %d, want 300 (30%% of 1000)", s.Amount)
		}
	}
}

// Current split at the 30% platform fee: writer 45 + translator 20 +
// editor 5 + platform 30 = 100. Worker percents are of gross and do
// not move when the fee changes; the writer remainder absorbs it.
func TestComputeSplitLegacy(t *testing.T) {
	shares := coins.ComputeSplit(100, "writer",
		&coins.SplitShare{UserID: "translator", Role: "translator", Percent: 20},
		&coins.SplitShare{UserID: "editor", Role: "editor", Percent: 5})
	want := map[string]int64{"writer": 45, "translator": 20, "editor": 5, "platform": 30}
	for _, s := range shares {
		if want[s.Role] != s.Amount {
			t.Fatalf("share %s = %d, want %d", s.Role, s.Amount, want[s.Role])
		}
	}
}

// A contract agreed under the old 10% fee keeps it via the snapshot
// (contracts.platform_fee_percent): same worker shares, writer keeps
// the old remainder, total still 100%.
func TestComputeSplitWithFeeSnapshot(t *testing.T) {
	shares := coins.ComputeSplitWithFee(100, "writer", 10,
		&coins.SplitShare{UserID: "translator", Role: "translator", Percent: 20},
		&coins.SplitShare{UserID: "editor", Role: "editor", Percent: 5})
	want := map[string]int64{"writer": 65, "translator": 20, "editor": 5, "platform": 10}
	var sum int64
	for _, s := range shares {
		sum += s.Amount
		if want[s.Role] != s.Amount {
			t.Fatalf("share %s = %d, want %d", s.Role, s.Amount, want[s.Role])
		}
	}
	if sum != 100 {
		t.Fatalf("shares sum %d, want 100", sum)
	}
	if coins.DefaultPlatformFeePercent != 30 {
		t.Fatalf("DefaultPlatformFeePercent = %d, want 30 (Maulana 2026-12-14)",
			coins.DefaultPlatformFeePercent)
	}
}
