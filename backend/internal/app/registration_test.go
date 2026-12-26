package app_test

// AKSPEN registration contract: access-code-gated member
// registration (pembaca + penulis), full name + username,
// password confirmation, and admin full-name correction. Access-code
// cases themselves live in akspen_access_codes_test.go.

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"
)

// assertMemberShape checks the AKSPEN member result: pembaca +
// penulis (account_type reader, primary role author, roles
// [author reader]) whatever door the account came through.
func assertMemberShape(t *testing.T, where string, u map[string]any) {
	t.Helper()
	roles, _ := u["roles"].([]any)
	if u["account_type"] != "reader" ||
		u["classification"] != "creator" ||
		u["role"] != "author" ||
		len(roles) != 2 || roles[0] != "author" || roles[1] != "reader" {
		t.Fatalf("%s member shape: %v", where, u)
	}
}

func TestRegisterFlowContract(t *testing.T) {
	setup(t)
	ctx := context.Background()

	// Reader door: member result, no payout destination row.
	readerBody := registerBodyFor("reader")
	readerBody["full_name"] = "  Pembaca   Setia "
	res := do(t, "POST", "/api/v1/auth/register", "", readerBody)
	if res.status != 201 {
		t.Fatalf("reader register: %d %s", res.status, res.raw)
	}
	reader := res.body["user"].(map[string]any)
	assertMemberShape(t, "reader door", reader)
	if reader["full_name"] != "Pembaca Setia" ||
		reader["display_name"] != "Pembaca Setia" ||
		reader["username"] != readerBody["username"] {
		t.Fatalf("reader user shape: %v", reader)
	}
	var destCount int
	if err := testPool.QueryRow(ctx,
		`SELECT COUNT(*) FROM payout_destinations WHERE user_id = $1`,
		reader["id"]).Scan(&destCount); err != nil || destCount != 0 {
		t.Fatalf("member destination rows = %d err=%v, want 0", destCount, err)
	}

	// Creator door (legacy client): same member, payment payload
	// ignored and never stored (AKSPEN has no payouts).
	creatorBody := registerBodyFor("creator")
	creatorBody["full_name"] = "Kreator Hebat"
	creatorBody["payment"] = map[string]any{
		"method": "BCA", "destination": "1234567890",
		"account_name": "  kreator   HEBAT ",
	}
	res = do(t, "POST", "/api/v1/auth/register", "", creatorBody)
	if res.status != 201 {
		t.Fatalf("creator register: %d %s", res.status, res.raw)
	}
	creator := res.body["user"].(map[string]any)
	creatorAccess := res.body["access_token"].(string)
	assertMemberShape(t, "creator door", creator)
	if err := testPool.QueryRow(ctx,
		`SELECT COUNT(*) FROM payout_destinations WHERE user_id = $1`,
		creator["id"]).Scan(&destCount); err != nil || destCount != 0 {
		t.Fatalf("creator-door destination rows = %d err=%v, want 0",
			destCount, err)
	}
	if strings.Contains(res.raw, "1234567890") {
		t.Fatalf("payment payload echoed: %s", res.raw)
	}
	// /me carries the member shape too.
	res = do(t, "GET", "/api/v1/me", creatorAccess, nil)
	me := res.body["user"].(map[string]any)
	assertMemberShape(t, "/me", me)
	if me["full_name"] != "Kreator Hebat" {
		t.Fatalf("/me shape: %v", me)
	}

	// No account_type at all (AKSPEN member form): defaults to
	// member instead of demanding a reader/creator choice.
	b := registerBodyFor("reader")
	delete(b, "account_type")
	res = do(t, "POST", "/api/v1/auth/register", "", b)
	if res.status != 201 {
		t.Fatalf("register without account_type: %d %s", res.status, res.raw)
	}
	assertMemberShape(t, "no account_type",
		res.body["user"].(map[string]any))

	// Specific failures.
	for name, tc := range map[string]struct {
		mutate func(map[string]any)
		status int
		code   string
	}{
		"username taken": {func(b map[string]any) {
			b["username"] = creatorBody["username"]
		}, 409, "username_taken"},
		"email taken": {func(b map[string]any) {
			b["email"] = creatorBody["email"]
		}, 409, "email_taken"},
		"confirmation mismatch": {func(b map[string]any) {
			b["password_confirmation"] = "password-lain-123"
		}, 400, "password_confirmation_mismatch"},
		"full name too long": {func(b map[string]any) {
			b["full_name"] = strings.Repeat("A", 81)
		}, 400, "full_name_too_long"},
	} {
		b := registerBodyFor("reader")
		tc.mutate(b)
		res = do(t, "POST", "/api/v1/auth/register", "", b)
		if res.status != tc.status || res.body["error"] != tc.code {
			t.Fatalf("%s: %d %s, want %d %s", name, res.status, res.raw,
				tc.status, tc.code)
		}
	}
	// display_name legacy alias still works as the full name.
	b = registerBodyFor("reader")
	delete(b, "full_name")
	b["display_name"] = "Nama Alias"
	res = do(t, "POST", "/api/v1/auth/register", "", b)
	if res.status != 201 ||
		res.body["user"].(map[string]any)["full_name"] != "Nama Alias" {
		t.Fatalf("display_name alias: %d %s", res.status, res.raw)
	}

	// Public username availability.
	res = do(t, "GET", "/api/v1/auth/username-available?username="+
		creatorBody["username"].(string), "", nil)
	if res.status != 200 || res.body["available"] != false ||
		res.body["reason"] != "taken" {
		t.Fatalf("username taken check: %d %s", res.status, res.raw)
	}
	free := fmt.Sprintf("bebas_%d", time.Now().UnixNano()%100000000)
	res = do(t, "GET", "/api/v1/auth/username-available?username=@"+free, "", nil)
	if res.status != 200 || res.body["available"] != true ||
		res.body["username"] != free {
		t.Fatalf("username free check: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/auth/username-available?username=admin", "", nil)
	if res.body["available"] != false || res.body["reason"] != "invalid" {
		t.Fatalf("username reserved check: %d %s", res.status, res.raw)
	}

	// Admin list shows the member with username + derived roles.
	adminAccess, _ := makeStaff(t, "admin")
	res = do(t, "GET", "/api/v1/admin/users?limit=200", adminAccess, nil)
	if res.status != 200 {
		t.Fatalf("admin users: %d %s", res.status, res.raw)
	}
	found := map[string]map[string]any{}
	for _, raw := range res.body["users"].([]any) {
		u := raw.(map[string]any)
		found[u["id"].(string)] = u
	}
	for _, want := range []map[string]any{reader, creator} {
		u := found[want["id"].(string)]
		roles, _ := u["roles"].([]any)
		if u == nil || u["account_type"] != "reader" ||
			u["stored_role"] != "author" || u["role"] != "author" ||
			u["username"] != want["username"] ||
			len(roles) != 2 || roles[0] != "author" || roles[1] != "reader" {
			t.Fatalf("admin list member row: %v", u)
		}
	}
}

// Admin full-name correction (the payout-name lock it used to
// feed is gone with AKSPEN payouts; the correction + audit stay).
func TestAdminFullNameCorrection(t *testing.T) {
	setup(t)
	ctx := context.Background()
	memberAccess, _, member := register(t, "author", "id")
	memberID := member["id"].(string) // full_name "Penulis Tes"

	// The user cannot change full_name through the profile patch.
	res := do(t, "PATCH", "/api/v1/me/profile", memberAccess,
		map[string]any{"full_name": "Nama Baru"})
	if res.status != 400 {
		t.Fatalf("profile full_name patch: %d %s, want 400", res.status, res.raw)
	}

	adminAccess, _ := makeStaff(t, "admin")
	res = do(t, "PATCH", "/api/v1/admin/users/"+memberID+"/full-name",
		adminAccess, map[string]any{"full_name": "Penulis Terkoreksi"})
	if res.status != 200 ||
		res.body["user"].(map[string]any)["full_name"] != "Penulis Terkoreksi" {
		t.Fatalf("admin full-name: %d %s", res.status, res.raw)
	}
	var auditCount int
	if err := testPool.QueryRow(ctx,
		`SELECT COUNT(*) FROM admin_audit_log
		  WHERE action = 'user.full_name_change' AND target_id = $1`,
		memberID).Scan(&auditCount); err != nil || auditCount != 1 {
		t.Fatalf("full_name audit rows = %d err=%v, want 1", auditCount, err)
	}
	// Non-staff cannot use the endpoint; employees cannot target staff.
	res = do(t, "PATCH", "/api/v1/admin/users/"+memberID+"/full-name",
		memberAccess, map[string]any{"full_name": "Coba Coba"})
	if res.status != 403 {
		t.Fatalf("member admin full-name: %d, want 403", res.status)
	}
	_, staffID := makeStaff(t, "admin")
	res = do(t, "PATCH", "/api/v1/admin/users/"+staffID+"/full-name",
		adminAccess, map[string]any{"full_name": "Coba Coba"})
	if res.status != 403 {
		t.Fatalf("employee targeting staff: %d %s, want 403", res.status, res.raw)
	}
	res = do(t, "PATCH", "/api/v1/admin/users/"+memberID+"/full-name",
		adminAccess, map[string]any{"full_name": "x"})
	if res.status != 400 || res.body["error"] != "invalid_full_name" {
		t.Fatalf("admin invalid full-name: %d %s", res.status, res.raw)
	}
}

func TestThirdPartyLoginRoutesRemoved(t *testing.T) {
	setup(t)
	for _, path := range []string{
		"/api/v1/auth/google/config",
		"/api/v1/auth/google/start",
		"/api/v1/auth/google/callback",
		"/api/v1/auth/google/pending",
	} {
		res := do(t, "GET", path, "", nil)
		if res.status != 404 {
			t.Fatalf("removed route %s: %d %s", path, res.status, res.raw)
		}
	}
	for _, path := range []string{
		"/api/v1/auth/google/complete",
		"/api/v1/auth/google/exchange",
	} {
		res := do(t, "POST", path, "", map[string]any{})
		if res.status != 404 {
			t.Fatalf("removed route %s: %d %s", path, res.status, res.raw)
		}
	}
}
