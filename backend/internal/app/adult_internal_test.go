package app

import "testing"

// adultBlockedFor is the pure 18+ gate: blocked only when the novel
// is adult, the viewer has not opted in, and the viewer is neither
// the author nor staff. Guests arrive as optedIn=false.
func TestAdultBlockedFor(t *testing.T) {
	cases := []struct {
		isAdult, optedIn, isAuthor, isStaff, want bool
	}{
		{false, false, false, false, false},
		{false, true, false, false, false},
		{true, false, false, false, true}, // guest / default off
		{true, true, false, false, false}, // opted in
		{true, false, true, false, false}, // author sees own work
		{true, false, false, true, false}, // staff console/moderation
		{true, true, true, true, false},
	}
	for _, c := range cases {
		if got := adultBlockedFor(c.isAdult, c.optedIn, c.isAuthor, c.isStaff); got != c.want {
			t.Errorf("adultBlockedFor(%v,%v,%v,%v) = %v, want %v",
				c.isAdult, c.optedIn, c.isAuthor, c.isStaff, got, c.want)
		}
	}
}
