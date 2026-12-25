package app

import "testing"

// Granular per-admin permissions (000047): custom set replaces the
// default, overview always lands, owner-only never grantable.
func TestUserCanGranularPermissions(t *testing.T) {
	def := user{ID: "a", Role: "admin"}
	if !userCan(def, actionCoinAdjust) || !userCan(def, actionTaxonomyManage) ||
		!userCan(def, actionPayoutsManage) || userCan(def, actionFinanceRead) {
		t.Error("default employee set wrong")
	}
	custom := user{ID: "a", Role: "admin", Permissions: []string{"reports_read"}}
	if !userCan(custom, actionReportsRead) || !userCan(custom, actionAdminOverview) {
		t.Error("custom set must allow granted + overview")
	}
	if userCan(custom, actionCoinAdjust) || userCan(custom, actionUsersList) {
		t.Error("custom set must deny ungranted")
	}
	empty := user{ID: "a", Role: "admin", Permissions: []string{}}
	if userCan(empty, actionReportsRead) || !userCan(empty, actionAdminOverview) {
		t.Error("empty custom set: overview only")
	}
	// Even if a row somehow contains an owner-only key, userCan
	// refuses it (defense in depth behind validateGrantSet).
	poisoned := user{ID: "a", Role: "admin",
		Permissions: []string{"finance_read", "admins_manage"}}
	if userCan(poisoned, actionFinanceRead) || userCan(poisoned, actionAdminsManage) {
		t.Error("owner-only actions must never pass for employee")
	}
	owner := user{ID: "o", Role: "super_admin"}
	for _, a := range allAdminActionsList {
		if !userCan(owner, a) {
			t.Errorf("owner denied %s", a)
		}
	}
	if userCan(owner, adminAction("nonsense")) {
		t.Error("unknown action denied even for owner")
	}
}

func TestValidateGrantSet(t *testing.T) {
	perms, ok := validateGrantSet([]string{"coin_adjust", "reports_read", "coin_adjust", " "})
	if !ok || len(perms) != 2 {
		t.Fatalf("valid set rejected: %v %v", perms, ok)
	}
	for _, bad := range [][]string{
		{"finance_read"}, {"admins_manage"}, {"integrations_manage"},
		{"role_change"}, {"nonsense"}, {"custom_set"},
	} {
		if _, ok := validateGrantSet(bad); ok {
			t.Errorf("grant set %v must be rejected", bad)
		}
	}
}

func TestStreakBonusForRates(t *testing.T) {
	r := defaultCoinRates()
	if streakBonusFor(7, r) != 20 || streakBonusFor(30, r) != 100 ||
		streakBonusFor(60, r) != 100 || streakBonusFor(8, r) != 0 {
		t.Error("default streak bonuses changed")
	}
	r.StreakDay7BonusCoins = 3
	r.StreakDay30Bonus = 9
	if streakBonusFor(7, r) != 3 || streakBonusFor(30, r) != 9 {
		t.Error("console streak rates not applied")
	}
}
