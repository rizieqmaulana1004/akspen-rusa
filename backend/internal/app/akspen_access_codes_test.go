package app_test

// AKSPEN access codes (000098) + panel account creation:
// registration wajib kode akses (hilang/salah/nonaktif/
// kedaluwarsa/habis ditolak, akun tidak dibuat, kode tidak
// terkonsumsi untuk registrasi gagal), CRUD kode di admin,
// dan POST /admin/users dengan role member/admin/admin_utama/
// super_admin yang hanya Super User boleh membuat staff.

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"
)

// insertAccessCode menulis baris plaintext lama (code_hash NULL)
// seperti sebelum 000118: registrasi harus tetap menerimanya dan
// meng-upgrade-nya ke hash.
func insertAccessCode(t *testing.T, code string, maxUses *int,
	active bool, expiresAt *time.Time) string {
	t.Helper()
	var id string
	if err := testPool.QueryRow(context.Background(),
		`INSERT INTO akspen_access_codes
		   (code, label, max_uses, is_active, expires_at)
		 VALUES ($1, 'test', $2, $3, $4) RETURNING id::text`,
		code, maxUses, active, expiresAt).Scan(&id); err != nil {
		t.Fatalf("insert access code %s: %v", code, err)
	}
	return id
}

func accessCodeUsedCount(t *testing.T, code string) int {
	t.Helper()
	sum := sha256.Sum256([]byte("akspen-access-code:v1:" + code))
	var n int
	if err := testPool.QueryRow(context.Background(),
		`SELECT used_count FROM akspen_access_codes
		  WHERE code = $1 OR code_hash = $2`,
		code, hex.EncodeToString(sum[:])).Scan(&n); err != nil {
		t.Fatalf("used_count %s: %v", code, err)
	}
	return n
}

func userExistsByEmail(t *testing.T, email string) bool {
	t.Helper()
	var exists bool
	if err := testPool.QueryRow(context.Background(),
		`SELECT EXISTS (SELECT 1 FROM users WHERE email = $1)`,
		email).Scan(&exists); err != nil {
		t.Fatalf("user exists %s: %v", email, err)
	}
	return exists
}

func TestRegisterRequiresAccessCode(t *testing.T) {
	setup(t)
	suffix := fmt.Sprint(time.Now().UnixNano() % 100000000)
	one := 1
	past := time.Now().Add(-time.Hour)
	inactive := "NONAKTIF-" + suffix
	expired := "KEDALUWARSA-" + suffix
	once := "SEKALI-" + suffix
	insertAccessCode(t, inactive, nil, false, nil)
	insertAccessCode(t, expired, nil, true, &past)
	onceID := insertAccessCode(t, once, &one, true, nil)

	// Missing / wrong / inactive / expired: jelas ditolak dan
	// akun TIDAK dibuat.
	for name, tc := range map[string]struct {
		mutate func(map[string]any)
		status int
		code   string
	}{
		"missing": {func(b map[string]any) { delete(b, "access_code") },
			400, "access_code_required"},
		"empty": {func(b map[string]any) { b["access_code"] = "  " },
			400, "access_code_required"},
		"wrong": {func(b map[string]any) {
			b["access_code"] = "NGAWUR-" + suffix
		}, 403, "access_code_invalid"},
		"inactive": {func(b map[string]any) { b["access_code"] = inactive },
			403, "access_code_inactive"},
		"expired": {func(b map[string]any) { b["access_code"] = expired },
			403, "access_code_expired"},
	} {
		b := registerBodyFor("reader")
		tc.mutate(b)
		res := do(t, "POST", "/api/v1/auth/register", "", b)
		if res.status != tc.status || res.body["error"] != tc.code {
			t.Fatalf("%s: %d %s, want %d %s", name, res.status, res.raw,
				tc.status, tc.code)
		}
		if userExistsByEmail(t, b["email"].(string)) {
			t.Fatalf("%s: account was created despite rejection", name)
		}
	}

	// Valid once-code (typed lowercase, as from a group chat):
	// member created, use recorded.
	b := registerBodyFor("reader")
	b["access_code"] = strings.ToLower(once)
	res := do(t, "POST", "/api/v1/auth/register", "", b)
	if res.status != 201 {
		t.Fatalf("register with once code: %d %s", res.status, res.raw)
	}
	member := res.body["user"].(map[string]any)
	assertMemberShape(t, "access code register", member)
	if got := accessCodeUsedCount(t, once); got != 1 {
		t.Fatalf("used_count = %d, want 1", got)
	}
	var useUserID string
	if err := testPool.QueryRow(context.Background(),
		`SELECT user_id::text FROM akspen_access_code_uses
		  WHERE code_id = $1`, onceID).Scan(&useUserID); err != nil ||
		useUserID != member["id"] {
		t.Fatalf("uses row user = %q err=%v, want %v", useUserID, err,
			member["id"])
	}

	// Second use of the once-code: exhausted, no account.
	b = registerBodyFor("reader")
	b["access_code"] = once
	res = do(t, "POST", "/api/v1/auth/register", "", b)
	if res.status != 403 || res.body["error"] != "access_code_exhausted" {
		t.Fatalf("second use: %d %s, want 403 access_code_exhausted",
			res.status, res.raw)
	}
	if userExistsByEmail(t, b["email"].(string)) {
		t.Fatal("exhausted code created an account")
	}

	// A registration that fails for another reason (username
	// taken) must not burn the code.
	fresh := "SEGAR-" + suffix
	insertAccessCode(t, fresh, &one, true, nil)
	b = registerBodyFor("reader")
	b["access_code"] = fresh
	b["username"] = member["username"]
	res = do(t, "POST", "/api/v1/auth/register", "", b)
	if res.status != 409 || res.body["error"] != "username_taken" {
		t.Fatalf("taken username with code: %d %s", res.status, res.raw)
	}
	if got := accessCodeUsedCount(t, fresh); got != 0 {
		t.Fatalf("failed register burned code: used_count = %d", got)
	}
	b = registerBodyFor("reader")
	b["access_code"] = fresh
	if res = do(t, "POST", "/api/v1/auth/register", "", b); res.status != 201 {
		t.Fatalf("retry with unburned code: %d %s", res.status, res.raw)
	}
}

// Concurrent registrations on a once-code: exactly one wins.
func TestAccessCodeConcurrentOnce(t *testing.T) {
	setup(t)
	suffix := fmt.Sprint(time.Now().UnixNano() % 100000000)
	one := 1
	code := "BALAPAN-" + suffix
	insertAccessCode(t, code, &one, true, nil)

	const racers = 8
	statuses := make([]int, racers)
	var wg sync.WaitGroup
	for i := 0; i < racers; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			b := registerBodyFor("reader")
			b["access_code"] = code
			payload, _ := json.Marshal(b)
			resp, err := http.Post(testServer.URL+"/api/v1/auth/register",
				"application/json", bytes.NewReader(payload))
			if err != nil {
				statuses[i] = -1
				return
			}
			defer resp.Body.Close()
			statuses[i] = resp.StatusCode
		}(i)
	}
	wg.Wait()
	created, exhausted := 0, 0
	for _, st := range statuses {
		switch st {
		case 201:
			created++
		case 403:
			exhausted++
		default:
			t.Fatalf("unexpected racer status %d (all: %v)", st, statuses)
		}
	}
	if created != 1 || exhausted != racers-1 {
		t.Fatalf("created=%d exhausted=%d, want 1/%d (%v)",
			created, exhausted, racers-1, statuses)
	}
	if got := accessCodeUsedCount(t, code); got != 1 {
		t.Fatalf("used_count after race = %d, want 1", got)
	}
}

func TestAdminAccessCodesCRUD(t *testing.T) {
	setup(t)
	suffix := fmt.Sprint(time.Now().UnixNano() % 100000000)
	adminAccess, _ := makeStaff(t, "admin") // Admin Utama (default set)
	memberAccess, _, _ := register(t, "reader", "id")

	// Member cannot list or create codes.
	if res := do(t, "GET", "/api/v1/admin/akspen-access-codes",
		memberAccess, nil); res.status != 403 {
		t.Fatalf("member list codes: %d, want 403", res.status)
	}
	if res := do(t, "POST", "/api/v1/admin/akspen-access-codes",
		memberAccess, map[string]any{}); res.status != 403 {
		t.Fatalf("member create code: %d, want 403", res.status)
	}

	// Empty body: random AKSPEN-XXXXX-XXXXX, once-use default.
	res := do(t, "POST", "/api/v1/admin/akspen-access-codes",
		adminAccess, map[string]any{"label": "Batch grup " + suffix})
	if res.status != 201 {
		t.Fatalf("create generated code: %d %s", res.status, res.raw)
	}
	generated := res.body["code"].(map[string]any)
	if !strings.HasPrefix(generated["code"].(string), "AKSPEN-") ||
		generated["max_uses"] != float64(1) ||
		generated["remaining_uses"] != float64(1) ||
		generated["used_count"] != float64(0) ||
		generated["is_active"] != true ||
		generated["expires_at"] != nil {
		t.Fatalf("generated code shape: %v", generated)
	}

	// Tersimpan hanya hash: kolom code NULL, audit tanpa plaintext.
	var storedCode *string
	var storedHash, auditDetails string
	if err := testPool.QueryRow(context.Background(),
		`SELECT code, code_hash FROM akspen_access_codes WHERE id = $1`,
		generated["id"]).Scan(&storedCode, &storedHash); err != nil {
		t.Fatal(err)
	}
	genSum := sha256.Sum256([]byte(
		"akspen-access-code:v1:" + generated["code"].(string)))
	if storedCode != nil || storedHash != hex.EncodeToString(genSum[:]) {
		t.Fatalf("stored code=%v hash=%q, want NULL + hash", storedCode, storedHash)
	}
	if err := testPool.QueryRow(context.Background(),
		`SELECT details::text FROM admin_audit_log
		  WHERE action = 'access_code.create' AND target_id = $1`,
		generated["id"]).Scan(&auditDetails); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(auditDetails, generated["code"].(string)) {
		t.Fatalf("audit leaks plaintext code: %s", auditDetails)
	}

	// Custom unlimited code with expiry; duplicate + bad format.
	custom := "GRUP-" + suffix
	expires := time.Now().Add(48 * time.Hour).UTC().Format(time.RFC3339)
	res = do(t, "POST", "/api/v1/admin/akspen-access-codes", adminAccess,
		map[string]any{"code": strings.ToLower(custom), "label": "Grup WA",
			"max_uses": nil, "expires_at": expires})
	if res.status != 201 {
		t.Fatalf("create custom code: %d %s", res.status, res.raw)
	}
	created := res.body["code"].(map[string]any)
	if created["code"] != custom || created["max_uses"] != nil ||
		created["remaining_uses"] != nil || created["expires_at"] == nil {
		t.Fatalf("custom code shape: %v", created)
	}
	customID := created["id"].(string)
	res = do(t, "POST", "/api/v1/admin/akspen-access-codes", adminAccess,
		map[string]any{"code": custom})
	if res.status != 409 || res.body["error"] != "access_code_taken" {
		t.Fatalf("duplicate code: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/admin/akspen-access-codes", adminAccess,
		map[string]any{"code": "x!"})
	if res.status != 400 ||
		res.body["error"] != "invalid_access_code_format" {
		t.Fatalf("bad format code: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/admin/akspen-access-codes", adminAccess,
		map[string]any{"code": "PENDEK1"})
	if res.status != 400 ||
		res.body["error"] != "invalid_access_code_format" {
		t.Fatalf("short custom code: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/admin/akspen-access-codes", adminAccess,
		map[string]any{"max_uses": 0})
	if res.status != 400 || res.body["error"] != "invalid_max_uses" {
		t.Fatalf("max_uses 0: %d %s", res.status, res.raw)
	}

	// Someone registers with it; list shows who used it.
	b := registerBodyFor("reader")
	b["access_code"] = custom
	res = do(t, "POST", "/api/v1/auth/register", "", b)
	if res.status != 201 {
		t.Fatalf("register with custom code: %d %s", res.status, res.raw)
	}
	joined := res.body["user"].(map[string]any)
	res = do(t, "GET", "/api/v1/admin/akspen-access-codes", adminAccess, nil)
	if res.status != 200 {
		t.Fatalf("list codes: %d %s", res.status, res.raw)
	}
	var listed map[string]any
	for _, raw := range res.body["codes"].([]any) {
		c := raw.(map[string]any)
		if c["id"] == customID {
			listed = c
		}
	}
	if listed == nil || listed["used_count"] != float64(1) {
		t.Fatalf("listed custom code: %v", listed)
	}
	// Daftar tidak menampilkan plaintext lagi: termasker + hint.
	if strings.Contains(res.raw, custom) ||
		!strings.HasPrefix(listed["code"].(string), "••••") ||
		listed["code_hint"] != custom[len(custom)-4:] {
		t.Fatalf("listed code must be masked: %v", listed)
	}
	uses, _ := listed["uses"].([]any)
	if len(uses) != 1 {
		t.Fatalf("listed uses: %v", listed["uses"])
	}
	use := uses[0].(map[string]any)
	if use["user_id"] != joined["id"] ||
		use["username"] != joined["username"] ||
		use["email"] != joined["email"] || use["used_at"] == nil {
		t.Fatalf("use row: %v", use)
	}

	// PATCH: cap uses, then deactivate; max below used is refused.
	res = do(t, "PATCH", "/api/v1/admin/akspen-access-codes/"+customID,
		adminAccess, map[string]any{"max_uses": 5, "label": "Grup WA 2"})
	if res.status != 200 ||
		res.body["code"].(map[string]any)["remaining_uses"] != float64(4) {
		t.Fatalf("patch max_uses: %d %s", res.status, res.raw)
	}
	res = do(t, "PATCH", "/api/v1/admin/akspen-access-codes/"+customID,
		adminAccess, map[string]any{"max_uses": 0})
	if res.status != 400 || res.body["error"] != "invalid_max_uses" {
		t.Fatalf("patch max below used: %d %s", res.status, res.raw)
	}
	res = do(t, "PATCH", "/api/v1/admin/akspen-access-codes/"+customID,
		adminAccess, map[string]any{"is_active": false})
	if res.status != 200 ||
		res.body["code"].(map[string]any)["is_active"] != false {
		t.Fatalf("patch deactivate: %d %s", res.status, res.raw)
	}
	b = registerBodyFor("reader")
	b["access_code"] = custom
	res = do(t, "POST", "/api/v1/auth/register", "", b)
	if res.status != 403 || res.body["error"] != "access_code_inactive" {
		t.Fatalf("register with deactivated code: %d %s", res.status, res.raw)
	}

	// DELETE removes it (and its uses); second delete 404s.
	res = do(t, "DELETE", "/api/v1/admin/akspen-access-codes/"+customID,
		adminAccess, nil)
	if res.status != 200 || res.body["deleted"] != true {
		t.Fatalf("delete code: %d %s", res.status, res.raw)
	}
	res = do(t, "DELETE", "/api/v1/admin/akspen-access-codes/"+customID,
		adminAccess, nil)
	if res.status != 404 || res.body["error"] != "access_code_not_found" {
		t.Fatalf("delete again: %d %s", res.status, res.raw)
	}
}

// Admin biasa (custom grant set): access codes only with the
// manage_access_codes grant.
func TestAdminBiasaAccessCodePermission(t *testing.T) {
	setup(t)
	access, userID := makeStaff(t, "admin")
	ctx := context.Background()
	if _, err := testPool.Exec(ctx,
		`INSERT INTO admin_permissions (user_id, permission)
		 VALUES ($1, 'custom_set'), ($1, 'overview')`, userID); err != nil {
		t.Fatal(err)
	}
	if res := do(t, "GET", "/api/v1/admin/akspen-access-codes",
		access, nil); res.status != 403 {
		t.Fatalf("admin biasa without grant list: %d, want 403", res.status)
	}
	if _, err := testPool.Exec(ctx,
		`INSERT INTO admin_permissions (user_id, permission)
		 VALUES ($1, 'manage_access_codes')`, userID); err != nil {
		t.Fatal(err)
	}
	if res := do(t, "GET", "/api/v1/admin/akspen-access-codes",
		access, nil); res.status != 200 {
		t.Fatalf("admin biasa with grant list: %d %s", res.status, res.raw)
	}
}

func createUserBody(suffix, role string) map[string]any {
	return map[string]any{
		"full_name": "Akun Panel " + role,
		"username":  "panel_" + role + "_" + suffix,
		"email":     "panel-" + role + "-" + suffix + "@test.novelovia.dev",
		"password":  "password-panel-123",
		"role":      role,
	}
}

func TestAdminCreateUserRoles(t *testing.T) {
	setup(t)
	ctx := context.Background()
	suffix := fmt.Sprint(time.Now().UnixNano() % 100000000)
	superAccess, _ := makeStaff(t, "super_admin")
	utamaAccess, _ := makeStaff(t, "admin") // Admin Utama
	memberAccess, _, _ := register(t, "reader", "id")

	// Super User creates every AKSPEN role; email pre-verified,
	// login works with the panel password.
	created := map[string]map[string]any{}
	for _, role := range []string{"member", "admin", "admin_utama",
		"super_admin"} {
		res := do(t, "POST", "/api/v1/admin/users", superAccess,
			createUserBody(suffix, role))
		if res.status != 201 {
			t.Fatalf("super create %s: %d %s", role, res.status, res.raw)
		}
		u := res.body["user"].(map[string]any)
		created[role] = u
		if u["akspen_role"] != role || u["email_verified"] != true ||
			u["username"] != "panel_"+role+"_"+suffix {
			t.Fatalf("created %s shape: %v", role, u)
		}
		var verified bool
		if err := testPool.QueryRow(ctx,
			`SELECT email_verified_at IS NOT NULL FROM users WHERE id = $1`,
			u["id"]).Scan(&verified); err != nil || !verified {
			t.Fatalf("created %s email_verified=%v err=%v", role, verified, err)
		}
		login := do(t, "POST", "/api/v1/auth/login", "", map[string]any{
			"email":    u["email"],
			"password": "password-panel-123",
		})
		if login.status != 200 {
			t.Fatalf("created %s login: %d %s", role, login.status, login.raw)
		}
		// Akun buatan admin wajib ganti password awal (000119):
		// login membawa flag, endpoint lain 403 sampai diganti.
		loginUser, _ := login.body["user"].(map[string]any)
		if loginUser["must_change_password"] != true {
			t.Fatalf("created %s must_change_password: %v", role, loginUser)
		}
		access := login.body["access_token"].(string)
		if res := do(t, "GET", "/api/v1/me/notifications", access, nil); res.status != 403 ||
			res.body["error"] != "password_change_required" {
			t.Fatalf("created %s gated: %d %s", role, res.status, res.raw)
		}
		if res := do(t, "POST", "/api/v1/me/change-password", access,
			map[string]any{
				"current_password": "password-panel-123",
				"new_password":     "password-baru-panel-456",
			}); res.status != 200 {
			t.Fatalf("created %s change password: %d %s", role, res.status, res.raw)
		}
		created[role]["_access"] = access
	}
	// Stored mapping: member = author/reader, staff as themselves.
	if u := created["member"]; u["stored_role"] != "author" ||
		u["account_type"] != "reader" {
		t.Fatalf("member stored mapping: %v", u)
	}
	roles, _ := created["member"]["roles"].([]any)
	if len(roles) != 2 || roles[0] != "author" || roles[1] != "reader" {
		t.Fatalf("member roles: %v", created["member"]["roles"])
	}
	for role, stored := range map[string]string{
		"admin": "admin", "admin_utama": "admin",
		"super_admin": "super_admin",
	} {
		if created[role]["stored_role"] != stored {
			t.Fatalf("%s stored_role: %v", role, created[role])
		}
	}
	// Admin Utama (default set) can list users; Admin biasa
	// (empty custom set) cannot until granted.
	if res := do(t, "GET", "/api/v1/admin/users",
		created["admin_utama"]["_access"].(string), nil); res.status != 200 {
		t.Fatalf("created admin_utama list users: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/admin/users",
		created["admin"]["_access"].(string), nil); res.status != 403 {
		t.Fatalf("created admin biasa list users: %d, want 403", res.status)
	}
	// Admin biasa with explicit permissions at creation.
	body := createUserBody(suffix+"x", "admin")
	body["permissions"] = []string{"users_list"}
	res := do(t, "POST", "/api/v1/admin/users", superAccess, body)
	if res.status != 201 {
		t.Fatalf("super create admin with perms: %d %s", res.status, res.raw)
	}
	login := do(t, "POST", "/api/v1/auth/login", "", map[string]any{
		"email": body["email"], "password": "password-panel-123"})
	if res := do(t, "POST", "/api/v1/me/change-password",
		login.body["access_token"].(string), map[string]any{
			"current_password": "password-panel-123",
			"new_password":     "password-baru-panel-456",
		}); res.status != 200 {
		t.Fatalf("admin with perms change password: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/admin/users",
		login.body["access_token"].(string), nil); res.status != 200 {
		t.Fatalf("admin with users_list grant: %d %s", res.status, res.raw)
	}

	// Guard: only Super User creates staff. Admin Utama may
	// create a member but not admin/admin_utama/super_admin;
	// member creates nobody.
	res = do(t, "POST", "/api/v1/admin/users", utamaAccess,
		createUserBody(suffix+"u", "member"))
	if res.status != 201 {
		t.Fatalf("admin utama create member: %d %s", res.status, res.raw)
	}
	for _, role := range []string{"admin", "admin_utama", "super_admin"} {
		res = do(t, "POST", "/api/v1/admin/users", utamaAccess,
			createUserBody(suffix+"u", role))
		if res.status != 403 {
			t.Fatalf("admin utama create %s: %d %s, want 403",
				role, res.status, res.raw)
		}
		if userExistsByEmail(t,
			"panel-"+role+"-"+suffix+"u@test.novelovia.dev") {
			t.Fatalf("admin utama created %s despite 403", role)
		}
	}
	if res := do(t, "POST", "/api/v1/admin/users", memberAccess,
		createUserBody(suffix+"m", "member")); res.status != 403 {
		t.Fatalf("member create user: %d, want 403", res.status)
	}

	// Validation: bad role, duplicate username/email, permissions
	// on a non-admin role, weak password.
	body = createUserBody(suffix+"v", "member")
	body["role"] = "pengunjung"
	if res := do(t, "POST", "/api/v1/admin/users", superAccess,
		body); res.status != 400 || res.body["error"] != "invalid_role" {
		t.Fatalf("bad role: %d %s", res.status, res.raw)
	}
	body = createUserBody(suffix, "member") // same username+email
	if res := do(t, "POST", "/api/v1/admin/users", superAccess,
		body); res.status != 409 {
		t.Fatalf("duplicate create: %d %s, want 409", res.status, res.raw)
	}
	body = createUserBody(suffix+"v", "member")
	body["permissions"] = []string{"users_list"}
	if res := do(t, "POST", "/api/v1/admin/users", superAccess,
		body); res.status != 400 ||
		res.body["error"] != "invalid_permission" {
		t.Fatalf("permissions on member: %d %s", res.status, res.raw)
	}
	body = createUserBody(suffix+"v", "member")
	body["password"] = "pendek"
	if res := do(t, "POST", "/api/v1/admin/users", superAccess,
		body); res.status != 400 ||
		res.body["error"] != "password_too_short" {
		t.Fatalf("short password: %d %s", res.status, res.raw)
	}
}
