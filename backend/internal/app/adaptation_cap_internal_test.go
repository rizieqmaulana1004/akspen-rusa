package app

import "testing"

// Adaptation caps (Rizieq 2026-12-24): fanfic author share 0..20,
// translation author remainder <= 50 (translator percent floor),
// editor work-contract percent untouched.

func intPtr(v int) *int { return &v }

func TestValidFanficAuthorShareCap(t *testing.T) {
	for _, tc := range []struct {
		percent *int
		want    bool
	}{
		{nil, false},
		{intPtr(-1), false},
		{intPtr(0), true}, // public license
		{intPtr(10), true},
		{intPtr(20), true}, // cap
		{intPtr(21), false},
		{intPtr(70), false}, // old cap
	} {
		if got := validFanficAuthorShare(tc.percent); got != tc.want {
			t.Errorf("validFanficAuthorShare(%v) = %v, want %v",
				tc.percent, got, tc.want)
		}
	}
	if fanficAuthorShareDefaultPercent != 20 {
		t.Errorf("default fanfic author share = %d, want 20",
			fanficAuthorShareDefaultPercent)
	}
}

func TestClampFanficAuthorShare(t *testing.T) {
	for in, want := range map[int]int{-5: 0, 0: 0, 15: 15, 20: 20, 25: 20, 70: 20} {
		if got := clampFanficAuthorShare(in); got != want {
			t.Errorf("clampFanficAuthorShare(%d) = %d, want %d", in, got, want)
		}
	}
}

func TestValidTranslationSharePercentCap(t *testing.T) {
	// Platform fee 30: author remainder = 70 - translator, so
	// author <= 50 means translator >= 20, author >= 0 means
	// translator <= 70.
	for _, tc := range []struct {
		percent *int
		fee     int
		want    bool
	}{
		{nil, 30, false},
		{intPtr(0), 30, false},
		{intPtr(10), 30, false}, // author would keep 60
		{intPtr(19), 30, false},
		{intPtr(20), 30, true}, // author exactly 50
		{intPtr(50), 30, true}, // author 20
		{intPtr(70), 30, true}, // author 0
		{intPtr(71), 30, false},
		// Fee-aware: at a 10% fee the floor rises to 40.
		{intPtr(39), 10, false},
		{intPtr(40), 10, true},
		{intPtr(90), 10, true},
		{intPtr(91), 10, false},
	} {
		if got := validTranslationSharePercent(tc.percent, tc.fee); got != tc.want {
			t.Errorf("validTranslationSharePercent(%v, fee %d) = %v, want %v",
				tc.percent, tc.fee, got, tc.want)
		}
	}
}

func TestEditorPercentRuleUnchangedByAdaptationCaps(t *testing.T) {
	// Editor stays a work contract: small percents remain valid.
	for _, tc := range []struct {
		percent *int
		want    bool
	}{
		{nil, false},
		{intPtr(0), false},
		{intPtr(5), true},
		{intPtr(80), true},
		{intPtr(81), false},
	} {
		if got := validPercent(tc.percent); got != tc.want {
			t.Errorf("validPercent(%v) = %v, want %v", tc.percent, got, tc.want)
		}
	}
}
