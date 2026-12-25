package app

// Pure-logic tests for moderation + reader audiobook (000039):
// no database. The DB-backed paths (report insert/unique index,
// resolve transaction, entitlement query, range streaming) need
// integration tests against real Postgres.

import (
	"net/http"
	"testing"
)

func TestAudioEntitlementFailClosed(t *testing.T) {
	cases := []struct {
		name string
		ent  audioEntitlement
		want bool
	}{
		{"free chapter", audioEntitlement{}, true},
		{"locked, not unlocked", audioEntitlement{IsLocked: true, UnlockCost: 10}, false},
		// Paywall invariant (000024): a priced chapter whose
		// is_locked flag was lost is still paywalled.
		{"priced but flag lost", audioEntitlement{UnlockCost: 5}, false},
		{"locked flag, zero price", audioEntitlement{IsLocked: true}, false},
		{"unlocked", audioEntitlement{IsLocked: true, UnlockCost: 10, Unlocked: true}, true},
		{"author", audioEntitlement{IsLocked: true, UnlockCost: 10, IsNovelAuthor: true}, true},
		{"staff", audioEntitlement{IsLocked: true, UnlockCost: 10, IsStaff: true}, true},
	}
	for _, tc := range cases {
		if got := tc.ent.entitled(); got != tc.want {
			t.Errorf("%s: entitled() = %v, want %v", tc.name, got, tc.want)
		}
	}
	if !(audioEntitlement{UnlockCost: 1}).locked() {
		t.Error("priced chapter must report locked")
	}
	if (audioEntitlement{}).locked() {
		t.Error("free chapter must not report locked")
	}
}

func TestCanSuspendUserHierarchy(t *testing.T) {
	const (
		admin  = "11111111-1111-4111-8111-111111111111"
		admin2 = "22222222-2222-4222-8222-222222222222"
		super  = "33333333-3333-4333-8333-333333333333"
		super2 = "44444444-4444-4444-8444-444444444444"
		reader = "55555555-5555-4555-8555-555555555555"
	)
	cases := []struct {
		name                 string
		actorID, actorRole   string
		targetID, targetRole string
		wantCode             string
	}{
		{"admin suspends reader", admin, "admin", reader, "reader", ""},
		{"admin suspends author", admin, "admin", reader, "author", ""},
		{"super suspends admin", super, "super_admin", admin, "admin", ""},
		{"super suspends super", super, "super_admin", super2, "super_admin", ""},
		{"admin cannot suspend admin", admin, "admin", admin2, "admin", "forbidden"},
		{"admin cannot suspend super", admin, "admin", super, "super_admin", "forbidden"},
		{"reader cannot suspend", reader, "reader", admin, "admin", "forbidden"},
		{"author cannot suspend reader", reader, "author", admin2, "reader", "forbidden"},
		{"self suspend admin", admin, "admin", admin, "admin", "cannot_suspend_self"},
		{"self suspend super", super, "super_admin", super, "super_admin", "cannot_suspend_self"},
	}
	for _, tc := range cases {
		got := canSuspendUser(tc.actorID, tc.actorRole, tc.targetID, tc.targetRole)
		if got != tc.wantCode {
			t.Errorf("%s: canSuspendUser = %q, want %q", tc.name, got, tc.wantCode)
		}
	}
}

func TestValidReportAction(t *testing.T) {
	cases := []struct {
		action, target string
		want           bool
	}{
		{"dismiss", "comment", true},
		{"dismiss", "novel", true},
		{"dismiss", "chapter", true},
		{"hide_comment", "comment", true},
		{"hide_comment", "novel", false},
		{"hide_comment", "chapter", false},
		{"takedown_novel", "novel", true},
		{"takedown_novel", "chapter", true},
		{"takedown_novel", "comment", false},
		{"delete_everything", "novel", false},
		{"dismiss", "user", true},
		{"", "novel", false},
	}
	for _, tc := range cases {
		if got := validReportAction(tc.action, tc.target); got != tc.want {
			t.Errorf("validReportAction(%q, %q) = %v, want %v",
				tc.action, tc.target, got, tc.want)
		}
	}
}

func TestModerationReasonAndSuspendedMethods(t *testing.T) {
	if validModerationReason("  ab ") {
		t.Error("2-rune reason must be invalid")
	}
	if !validModerationReason("spam berulang") {
		t.Error("normal reason must be valid")
	}
	long := make([]rune, 1001)
	for i := range long {
		long[i] = 'a'
	}
	if validModerationReason(string(long)) {
		t.Error("1001-rune reason must be invalid")
	}
	for _, m := range []string{http.MethodGet, http.MethodHead, http.MethodOptions} {
		if suspendedBlocksMethod(m) {
			t.Errorf("%s must not be blocked for suspended users", m)
		}
	}
	for _, m := range []string{http.MethodPost, http.MethodPatch,
		http.MethodPut, http.MethodDelete} {
		if !suspendedBlocksMethod(m) {
			t.Errorf("%s must be blocked for suspended users", m)
		}
	}
}
