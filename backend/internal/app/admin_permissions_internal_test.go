package app

// Pure permission-matrix tests for Clara's staff hierarchy
// (2026-12-14): super_admin is the website owner, admin is an
// employee whose powers are a strict subset. No DB needed; the
// HTTP-level behaviour (403s through real routes) is covered by
// TestEmployeeAdminPermissions in admin_test.go (integration).

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

var allAdminActions = allAdminActionsList

// Maulana 2026-12-15: user management, ban, coin adjust, taxonomy,
// content moderation, payout confirmation are employee work too.
var employeeActions = defaultEmployeeActions

func TestStaffCanMatrix(t *testing.T) {
	for _, action := range allAdminActions {
		if !staffCan("super_admin", action) {
			t.Errorf("owner must be allowed %s", action)
		}
		if got := staffCan("admin", action); got != employeeActions[action] {
			t.Errorf("employee %s = %v, want %v", action, got, employeeActions[action])
		}
		for _, role := range []string{"reader", "author", "translator", "", "moderator"} {
			if staffCan(role, action) {
				t.Errorf("non-staff role %q must be denied %s", role, action)
			}
		}
	}
	if staffCan("super_admin", adminAction("nonsense")) ||
		staffCan("admin", adminAction("nonsense")) {
		t.Error("unknown action must be denied for everyone")
	}
}

func TestRequireStaffActionWrites403(t *testing.T) {
	employee := user{ID: "e1", Role: "admin"}
	owner := user{ID: "o1", Role: "super_admin"}
	for _, action := range []adminAction{
		actionRoleChange, actionPartnerChange, actionRetainersBatch,
		actionAdminsManage, actionIntegrationsManage,
		actionCoinPackagesManage, actionPlatformSettingsManage,
		actionPaymentConfigManage, actionFinanceRead, actionOrdersRead,
	} {
		rec := httptest.NewRecorder()
		if requireStaffAction(rec, employee, action) {
			t.Errorf("employee %s must be refused", action)
		}
		if rec.Code != http.StatusForbidden {
			t.Errorf("employee %s status = %d, want 403", action, rec.Code)
		}
		rec = httptest.NewRecorder()
		if !requireStaffAction(rec, owner, action) {
			t.Errorf("owner %s must pass", action)
		}
	}
	for action := range employeeActions {
		rec := httptest.NewRecorder()
		if !requireStaffAction(rec, employee, action) {
			t.Errorf("employee %s must pass", action)
		}
	}
}

func TestEmployeeMayTargetAccount(t *testing.T) {
	cases := []struct {
		actorRole, targetRole string
		want                  bool
	}{
		{"admin", "reader", true},
		{"admin", "author", true},
		{"admin", "admin", false},       // another employee (or self)
		{"admin", "super_admin", false}, // the owner
		{"super_admin", "reader", true},
		{"super_admin", "admin", true},
		{"super_admin", "super_admin", true},
		{"reader", "reader", false},
		{"author", "admin", false},
		{"", "reader", false},
	}
	for _, tc := range cases {
		if got := employeeMayTargetAccount(tc.actorRole, tc.targetRole); got != tc.want {
			t.Errorf("employeeMayTargetAccount(%q, %q) = %v, want %v",
				tc.actorRole, tc.targetRole, got, tc.want)
		}
	}
}

func TestCanSuspendUserHierarchy2026(t *testing.T) {
	const (
		employee = "11111111-1111-4111-8111-111111111111"
		owner    = "33333333-3333-4333-8333-333333333333"
		owner2   = "44444444-4444-4444-8444-444444444444"
		reader   = "55555555-5555-4555-8555-555555555555"
	)
	cases := []struct {
		name                 string
		actorID, actorRole   string
		targetID, targetRole string
		wantCode             string
	}{
		{"employee suspends reader", employee, "admin", reader, "reader", ""},
		{"employee suspends author", employee, "admin", reader, "author", ""},
		{"employee cannot suspend employee", employee, "admin", owner2, "admin", "forbidden"},
		{"employee cannot suspend owner", employee, "admin", owner, "super_admin", "forbidden"},
		{"owner suspends reader", owner, "super_admin", reader, "reader", ""},
		{"owner suspends employee", owner, "super_admin", employee, "admin", ""},
		{"owner suspends other owner", owner, "super_admin", owner2, "super_admin", ""},
		{"owner cannot suspend self", owner, "super_admin", owner, "super_admin", "cannot_suspend_self"},
		{"employee cannot suspend self", employee, "admin", employee, "admin", "cannot_suspend_self"},
		{"reader cannot suspend", reader, "reader", employee, "admin", "forbidden"},
	}
	for _, tc := range cases {
		got := canSuspendUser(tc.actorID, tc.actorRole, tc.targetID, tc.targetRole)
		if got != tc.wantCode {
			t.Errorf("%s: canSuspendUser = %q, want %q", tc.name, got, tc.wantCode)
		}
	}
}

// Edit peran: Admin biasa tidak boleh jadi Admin Utama diam-diam.
// No rows = Admin Utama, sentinel/granular = Admin biasa.
func TestPlanPatchUserRoleSentinel(t *testing.T) {
	cases := []struct {
		name, old, req, stored, mode string
		custom                       bool
	}{
		{"member->admin biasa", "author", "admin", "admin", "sentinel", true},
		{"reader->admin biasa", "reader", "admin", "admin", "sentinel", true},
		{"super->admin biasa", "super_admin", "admin", "admin", "sentinel", true},
		{"admin->admin biasa", "admin", "admin", "admin", "ensure", true},
		{"member->admin utama", "author", "admin_utama", "admin", "clear", false},
		{"admin biasa->utama", "admin", "admin_utama", "admin", "clear", false},
		{"admin->member", "admin", "member", "author", "clear", false},
		{"admin->reader legacy", "admin", "reader", "reader", "clear", false},
		{"super->member", "super_admin", "member", "author", "clear", false},
	}
	for _, tc := range cases {
		plan, ok := planPatchUserRole(tc.old, tc.req)
		if !ok || plan.storedRole != tc.stored || plan.permMode != tc.mode ||
			plan.custom != tc.custom {
			t.Errorf("%s: plan=%+v ok=%v, want stored=%s mode=%s custom=%v",
				tc.name, plan, ok, tc.stored, tc.mode, tc.custom)
		}
	}
	for _, bad := range []string{"", "super_admin", "super_user", "moderator"} {
		if _, ok := planPatchUserRole("author", bad); ok {
			t.Errorf("requested %q must be rejected", bad)
		}
	}
}

// Area sensitif AKSPEN: Admin Utama + Super User penuh, Admin
// biasa hanya izin eksplisit yang relevan.
func TestSensitiveAreaGranularPermissions(t *testing.T) {
	sensitive := []adminAction{
		actionMaterialsWrite, actionExamsManage, actionBadgesManage,
		actionEmailManage, actionBankManage, actionDashboardRead,
		actionAccessCodesManage,
	}
	utama := user{ID: "u", Role: "admin"} // nil = Admin Utama
	superUser := user{ID: "s", Role: "super_admin"}
	biasaKosong := user{ID: "b", Role: "admin", Permissions: []string{}}
	for _, a := range sensitive {
		if !userCan(utama, a) || !userCan(superUser, a) {
			t.Errorf("utama/super must pass %s", a)
		}
		if userCan(biasaKosong, a) {
			t.Errorf("admin biasa tanpa izin must be denied %s", a)
		}
		if !grantableToEmployee(a) {
			t.Errorf("%s must be grantable to admin biasa", a)
		}
		biasa := user{ID: "b", Role: "admin", Permissions: []string{string(a)}}
		if !userCan(biasa, a) {
			t.Errorf("admin biasa berizin %s must pass", a)
		}
		for _, other := range sensitive {
			if other != a && userCan(biasa, other) {
				t.Errorf("izin %s must not open %s", a, other)
			}
		}
	}
	if _, ok := validateGrantSet([]string{
		"can_write_materials", "exams_manage", "badges_manage",
		"email_manage", "bank_manage", "dashboard_read",
	}); !ok {
		t.Error("sensitive permissions must validate as grant set")
	}
}
