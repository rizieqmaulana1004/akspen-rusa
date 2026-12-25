package app_test

// Registration contract (000059): reader/creator account types,
// full name + username, password confirmation, creator payout
// destination locked to the full name, admin full-name correction,
// and the Google OAuth flow against a stub Google server.

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"novelovia/backend/internal/app"
	"novelovia/backend/internal/config"
)

func TestRegisterFlowContract(t *testing.T) {
	setup(t)
	ctx := context.Background()

	// Reader: no payment, classification reader, no destination row.
	readerBody := registerBodyFor("reader")
	readerBody["full_name"] = "  Pembaca   Setia "
	res := do(t, "POST", "/api/v1/auth/register", "", readerBody)
	if res.status != 201 {
		t.Fatalf("reader register: %d %s", res.status, res.raw)
	}
	reader := res.body["user"].(map[string]any)
	if reader["full_name"] != "Pembaca Setia" ||
		reader["display_name"] != "Pembaca Setia" ||
		reader["account_type"] != "reader" ||
		reader["classification"] != "reader" ||
		reader["role"] != "reader" ||
		reader["username"] != readerBody["username"] {
		t.Fatalf("reader user shape: %v", reader)
	}
	var destCount int
	if err := testPool.QueryRow(ctx,
		`SELECT COUNT(*) FROM payout_destinations WHERE user_id = $1`,
		reader["id"]).Scan(&destCount); err != nil || destCount != 0 {
		t.Fatalf("reader destination rows = %d err=%v, want 0", destCount, err)
	}

	// Creator: payment stored encrypted + masked, account name is
	// the full name even when sent with different case/spacing.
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
	if creator["account_type"] != "creator" ||
		creator["classification"] != "creator" ||
		creator["role"] != "creator" {
		t.Fatalf("creator user shape: %v", creator)
	}
	var accountName, ciphertext, last4 string
	if err := testPool.QueryRow(ctx,
		`SELECT account_name, destination_ciphertext, destination_last4
		   FROM payout_destinations WHERE user_id = $1`, creator["id"]).
		Scan(&accountName, &ciphertext, &last4); err != nil {
		t.Fatalf("creator destination row: %v", err)
	}
	if accountName != "Kreator Hebat" || last4 != "7890" ||
		ciphertext == "" || strings.Contains(ciphertext, "1234567890") {
		t.Fatalf("destination stored wrong: name=%q last4=%q cipher=%q",
			accountName, last4, ciphertext)
	}
	res = do(t, "GET", "/api/v1/me/payouts", creatorAccess, nil)
	dest, _ := res.body["destination"].(map[string]any)
	if res.status != 200 || dest == nil ||
		dest["account_name"] != "Kreator Hebat" ||
		!strings.Contains(dest["masked_destination"].(string), "7890") ||
		strings.Contains(res.raw, "1234567890") {
		t.Fatalf("masked destination view: %d %s", res.status, res.raw)
	}
	// /me carries the new fields too.
	res = do(t, "GET", "/api/v1/me", creatorAccess, nil)
	me := res.body["user"].(map[string]any)
	if me["full_name"] != "Kreator Hebat" ||
		me["account_type"] != "creator" ||
		me["classification"] != "creator" {
		t.Fatalf("/me shape: %v", me)
	}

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
	// Creator without payment / with mismatched name / bad destination.
	b := registerBodyFor("creator")
	delete(b, "payment")
	res = do(t, "POST", "/api/v1/auth/register", "", b)
	if res.status != 400 || res.body["error"] != "payment_required" {
		t.Fatalf("creator no payment: %d %s", res.status, res.raw)
	}
	b = registerBodyFor("creator")
	b["payment"] = map[string]any{
		"method": "BCA", "destination": "1234567890",
		"account_name": "Orang Lain",
	}
	res = do(t, "POST", "/api/v1/auth/register", "", b)
	if res.status != 400 || res.body["error"] != "payment_name_mismatch" {
		t.Fatalf("creator name mismatch: %d %s", res.status, res.raw)
	}
	b = registerBodyFor("creator")
	b["payment"] = map[string]any{"method": "BCA", "destination": "12"}
	res = do(t, "POST", "/api/v1/auth/register", "", b)
	if res.status != 400 || res.body["error"] != "invalid_destination" {
		t.Fatalf("creator bad destination: %d %s", res.status, res.raw)
	}
	// Reader sending payment is refused, not silently stored.
	b = registerBodyFor("reader")
	b["payment"] = map[string]any{"method": "BCA", "destination": "1234567890"}
	res = do(t, "POST", "/api/v1/auth/register", "", b)
	if res.status != 400 || res.body["error"] != "payment_not_allowed" {
		t.Fatalf("reader with payment: %d %s", res.status, res.raw)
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

	// Admin list classification follows account_type.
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
	if u := found[creator["id"].(string)]; u == nil ||
		u["classification"] != "creator" ||
		u["account_type"] != "creator" ||
		u["full_name"] != "Kreator Hebat" {
		t.Fatalf("admin list creator row: %v", u)
	}
	if u := found[reader["id"].(string)]; u == nil ||
		u["classification"] != "reader" || u["account_type"] != "reader" {
		t.Fatalf("admin list reader row: %v", u)
	}
}

func TestPayoutNameLockAndAdminFullName(t *testing.T) {
	setup(t)
	ctx := context.Background()
	creatorAccess, _, creator := register(t, "author", "id")
	creatorID := creator["id"].(string) // full_name "Penulis Tes"
	verifyEmail(t, creatorID)

	// PUT destination with someone else's name: refused.
	res := do(t, "PUT", "/api/v1/me/payout-destination", creatorAccess,
		map[string]any{"method": "BCA", "account_name": "Orang Lain",
			"destination": "9876543210"})
	if res.status != 400 || res.body["error"] != "payment_name_mismatch" {
		t.Fatalf("put destination mismatch: %d %s", res.status, res.raw)
	}
	// Empty account_name defaults to the full name.
	res = do(t, "PUT", "/api/v1/me/payout-destination", creatorAccess,
		map[string]any{"method": "BCA", "destination": "9876543210"})
	if res.status != 200 ||
		res.body["destination"].(map[string]any)["account_name"] != "Penulis Tes" {
		t.Fatalf("put destination default name: %d %s", res.status, res.raw)
	}
	// Create payout with a new destination under another name: refused.
	seedEarned(t, creatorID, 600, 20,
		fmt.Sprintf("lock-seed-%d", time.Now().UnixNano()))
	res = do(t, "POST", "/api/v1/me/payouts", creatorAccess, map[string]any{
		"coins": 500, "method": "BCA", "account_name": "Orang Lain",
		"destination":     "111122223333",
		"idempotency_key": fmt.Sprintf("lock-%d", time.Now().UnixNano()),
	})
	if res.status != 400 || res.body["error"] != "payment_name_mismatch" {
		t.Fatalf("create payout mismatch: %d %s", res.status, res.raw)
	}

	// The user cannot change full_name through the profile patch.
	res = do(t, "PATCH", "/api/v1/me/profile", creatorAccess,
		map[string]any{"full_name": "Nama Baru"})
	if res.status != 400 {
		t.Fatalf("profile full_name patch: %d %s, want 400", res.status, res.raw)
	}

	// Staff can: destination name syncs, audit row written.
	adminAccess, _ := makeStaff(t, "admin")
	res = do(t, "PATCH", "/api/v1/admin/users/"+creatorID+"/full-name",
		adminAccess, map[string]any{"full_name": "Penulis Terkoreksi"})
	if res.status != 200 ||
		res.body["user"].(map[string]any)["full_name"] != "Penulis Terkoreksi" {
		t.Fatalf("admin full-name: %d %s", res.status, res.raw)
	}
	var destName string
	if err := testPool.QueryRow(ctx,
		`SELECT account_name FROM payout_destinations WHERE user_id = $1`,
		creatorID).Scan(&destName); err != nil || destName != "Penulis Terkoreksi" {
		t.Fatalf("destination name after admin edit = %q err=%v", destName, err)
	}
	var auditCount int
	if err := testPool.QueryRow(ctx,
		`SELECT COUNT(*) FROM admin_audit_log
		  WHERE action = 'user.full_name_change' AND target_id = $1`,
		creatorID).Scan(&auditCount); err != nil || auditCount != 1 {
		t.Fatalf("full_name audit rows = %d err=%v, want 1", auditCount, err)
	}
	// Now the old name no longer passes the lock, the new one does.
	res = do(t, "PUT", "/api/v1/me/payout-destination", creatorAccess,
		map[string]any{"method": "BCA", "account_name": "Penulis Tes",
			"destination": "9876543210"})
	if res.status != 400 || res.body["error"] != "payment_name_mismatch" {
		t.Fatalf("old name after correction: %d %s", res.status, res.raw)
	}
	// Non-staff cannot use the endpoint; employees cannot target staff.
	res = do(t, "PATCH", "/api/v1/admin/users/"+creatorID+"/full-name",
		creatorAccess, map[string]any{"full_name": "Coba Coba"})
	if res.status != 403 {
		t.Fatalf("creator admin full-name: %d, want 403", res.status)
	}
	_, staffID := makeStaff(t, "admin")
	res = do(t, "PATCH", "/api/v1/admin/users/"+staffID+"/full-name",
		adminAccess, map[string]any{"full_name": "Coba Coba"})
	if res.status != 403 {
		t.Fatalf("employee targeting staff: %d %s, want 403", res.status, res.raw)
	}
	res = do(t, "PATCH", "/api/v1/admin/users/"+creatorID+"/full-name",
		adminAccess, map[string]any{"full_name": "x"})
	if res.status != 400 || res.body["error"] != "invalid_full_name" {
		t.Fatalf("admin invalid full-name: %d %s", res.status, res.raw)
	}
}

func TestGoogleDisabledByDefault(t *testing.T) {
	setup(t)
	res := do(t, "GET", "/api/v1/auth/google/config", "", nil)
	if res.status != 200 || res.body["enabled"] != false {
		t.Fatalf("google config disabled: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/auth/google/start?account_type=creator", "", nil)
	if res.status != 503 || res.body["error"] != "google_not_configured" {
		t.Fatalf("google start disabled: %d %s", res.status, res.raw)
	}
}

// --- Google stub flow -------------------------------------------------------

type googleStubIdentity struct {
	sub, email, name string
}

func googleTestServer(t *testing.T,
	identities map[string]googleStubIdentity) (base string) {
	t.Helper()
	setup(t)
	stub := httptest.NewServer(http.HandlerFunc(
		func(w http.ResponseWriter, r *http.Request) {
			switch r.URL.Path {
			case "/token":
				_ = r.ParseForm()
				code := r.Form.Get("code")
				if _, ok := identities[code]; !ok {
					http.Error(w, "bad code", http.StatusBadRequest)
					return
				}
				_ = json.NewEncoder(w).Encode(map[string]any{
					"id_token": "id-" + code, "access_token": "x",
				})
			case "/tokeninfo":
				code := strings.TrimPrefix(
					r.URL.Query().Get("id_token"), "id-")
				id, ok := identities[code]
				if !ok {
					http.Error(w, "bad token", http.StatusBadRequest)
					return
				}
				_ = json.NewEncoder(w).Encode(map[string]any{
					"iss": "https://accounts.google.com",
					"aud": "test-client-id",
					"sub": id.sub, "email": id.email, "name": id.name,
					"email_verified": "true",
					"exp":            fmt.Sprint(time.Now().Add(time.Hour).Unix()),
				})
			default:
				http.NotFound(w, r)
			}
		}))
	t.Cleanup(stub.Close)

	parsed, err := url.Parse(os.Getenv("TEST_DATABASE_URL"))
	if err != nil {
		t.Fatalf("parse TEST_DATABASE_URL: %v", err)
	}
	q := parsed.Query()
	q.Set("search_path", "novelovia_app_test,public")
	parsed.RawQuery = q.Encode()
	sqlDB, err := sql.Open("pgx", parsed.String())
	if err != nil {
		t.Fatalf("open coin DB: %v", err)
	}
	uploadDir, err := os.MkdirTemp("", "novelovia-google-uploads")
	if err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(app.New(testPool, sqlDB, config.Config{
		JWTSecret:          "test-only-jwt-secret-at-least-32-chars",
		CORSOrigins:        []string{"http://localhost:3000"},
		RateLimitDisabled:  true,
		MinChapterWords:    1,
		UploadDir:          uploadDir,
		AppEnv:             "dev",
		PaymentProvider:    "sandbox",
		FrontendBaseURL:    "https://frontend.test",
		GoogleClientID:     "test-client-id",
		GoogleClientSecret: "test-client-secret",
		GoogleRedirectURL:  "https://api.test/api/v1/auth/google/callback",
		GoogleAuthBaseURL:  stub.URL,
		GoogleTokenBaseURL: stub.URL,
	}))
	t.Cleanup(func() {
		srv.Close()
		_ = sqlDB.Close()
		_ = os.RemoveAll(uploadDir)
	})
	return srv.URL
}

var noRedirectClient = &http.Client{
	CheckRedirect: func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	},
}

func doAt(t *testing.T, base, method, path, token string,
	payload any) response {
	t.Helper()
	var reader io.Reader
	if payload != nil {
		b, err := json.Marshal(payload)
		if err != nil {
			t.Fatal(err)
		}
		reader = bytes.NewReader(b)
	}
	req, err := http.NewRequest(method, base+path, reader)
	if err != nil {
		t.Fatal(err)
	}
	if payload != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	res, err := noRedirectClient.Do(req)
	if err != nil {
		t.Fatalf("%s %s: %v", method, path, err)
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	out := response{status: res.StatusCode, raw: string(raw),
		headers: res.Header}
	_ = json.Unmarshal(raw, &out.body)
	return out
}

// googleStartState runs /start and returns the signed state from
// the redirect to Google.
func googleStartState(t *testing.T, base, query string) string {
	t.Helper()
	res := doAt(t, base, "GET", "/api/v1/auth/google/start?"+query, "", nil)
	if res.status != http.StatusFound {
		t.Fatalf("google start: %d %s", res.status, res.raw)
	}
	loc, err := url.Parse(res.headers.Get("Location"))
	if err != nil || loc.Query().Get("state") == "" ||
		loc.Query().Get("client_id") != "test-client-id" {
		t.Fatalf("google start redirect: %s", res.headers.Get("Location"))
	}
	return loc.Query().Get("state")
}

func TestGoogleOAuthFlow(t *testing.T) {
	suffix := fmt.Sprint(time.Now().UnixNano())
	creatorEmail := uniqueEmail("google-creator")
	readerEmail := uniqueEmail("google-reader")
	existingEmail := uniqueEmail("google-existing")
	base := googleTestServer(t, map[string]googleStubIdentity{
		"creator1": {"sub-creator-" + suffix, creatorEmail, "Google Kreator"},
		"reader1":  {"sub-reader-" + suffix, readerEmail, "Google Pembaca"},
		"exists1":  {"sub-exists-" + suffix, existingEmail, "Google Lama"},
	})

	res := doAt(t, base, "GET", "/api/v1/auth/google/config", "", nil)
	if res.body["enabled"] != true {
		t.Fatalf("google config enabled: %s", res.raw)
	}
	res = doAt(t, base, "GET",
		"/api/v1/auth/google/start?account_type=admin", "", nil)
	if res.status != 400 || res.body["error"] != "invalid_account_type" {
		t.Fatalf("google start bad type: %d %s", res.status, res.raw)
	}

	// New creator identity -> pending -> complete.
	state := googleStartState(t, base,
		"account_type=creator&next="+url.QueryEscape("/studio"))
	res = doAt(t, base, "GET",
		"/api/v1/auth/google/callback?code=creator1&state="+
			url.QueryEscape(state), "", nil)
	loc := res.headers.Get("Location")
	if res.status != http.StatusFound ||
		!strings.HasPrefix(loc, "https://frontend.test/register?google_token=") {
		t.Fatalf("callback new creator: %d %s", res.status, loc)
	}
	pendingToken := strings.TrimPrefix(loc,
		"https://frontend.test/register?google_token=")
	res = doAt(t, base, "GET",
		"/api/v1/auth/google/pending?token="+url.QueryEscape(pendingToken),
		"", nil)
	if res.status != 200 || res.body["email"] != creatorEmail ||
		res.body["full_name"] != "Google Kreator" ||
		res.body["account_type"] != "creator" ||
		res.body["next"] != "/studio" {
		t.Fatalf("pending info: %d %s", res.status, res.raw)
	}
	username := "google_" + suffix[len(suffix)-8:]
	// Creator completion without payment is refused, token survives.
	res = doAt(t, base, "POST", "/api/v1/auth/google/complete", "",
		map[string]any{"token": pendingToken, "username": username})
	if res.status != 400 || res.body["error"] != "payment_required" {
		t.Fatalf("complete no payment: %d %s", res.status, res.raw)
	}
	res = doAt(t, base, "POST", "/api/v1/auth/google/complete", "",
		map[string]any{
			"token": pendingToken, "username": username,
			"preferred_language": "id",
			"payment": map[string]any{
				"method": "DANA", "destination": "081234567890",
				"account_name": "google kreator",
			},
		})
	if res.status != 201 || res.body["email_verified"] != true ||
		res.body["next"] != "/studio" {
		t.Fatalf("complete creator: %d %s", res.status, res.raw)
	}
	gUser := res.body["user"].(map[string]any)
	if gUser["account_type"] != "creator" || gUser["role"] != "creator" ||
		gUser["classification"] != "creator" ||
		gUser["full_name"] != "Google Kreator" {
		t.Fatalf("google creator user: %v", gUser)
	}
	var passwordHash *string
	var verified bool
	if err := testPool.QueryRow(context.Background(),
		`SELECT password_hash, email_verified_at IS NOT NULL
		   FROM users WHERE id = $1`, gUser["id"]).
		Scan(&passwordHash, &verified); err != nil ||
		passwordHash != nil || !verified {
		t.Fatalf("google account password/verified: %v %v %v",
			passwordHash, verified, err)
	}
	// Pending token is single-use.
	res = doAt(t, base, "POST", "/api/v1/auth/google/complete", "",
		map[string]any{"token": pendingToken, "username": username + "x"})
	if res.status != 400 || res.body["error"] != "invalid_google_token" {
		t.Fatalf("complete replay: %d %s", res.status, res.raw)
	}

	// Returning identity -> one-time code -> exchange (single use).
	state = googleStartState(t, base, "next="+url.QueryEscape("/library"))
	res = doAt(t, base, "GET",
		"/api/v1/auth/google/callback?code=creator1&state="+
			url.QueryEscape(state), "", nil)
	loc = res.headers.Get("Location")
	parsedLoc, err := url.Parse(loc)
	if err != nil || parsedLoc.Path != "/auth/google" ||
		parsedLoc.Query().Get("code") == "" ||
		parsedLoc.Query().Get("next") != "/library" {
		t.Fatalf("callback returning: %d %s", res.status, loc)
	}
	loginCode := parsedLoc.Query().Get("code")
	res = doAt(t, base, "POST", "/api/v1/auth/google/exchange", "",
		map[string]any{"code": loginCode})
	if res.status != 200 || res.body["access_token"] == "" ||
		res.body["next"] != "/library" ||
		res.body["user"].(map[string]any)["id"] != gUser["id"] {
		t.Fatalf("exchange: %d %s", res.status, res.raw)
	}
	res = doAt(t, base, "POST", "/api/v1/auth/google/exchange", "",
		map[string]any{"code": loginCode})
	if res.status != 400 || res.body["error"] != "invalid_google_code" {
		t.Fatalf("exchange replay: %d %s", res.status, res.raw)
	}

	// Reader completion needs no payment; evil next collapses to /.
	state = googleStartState(t, base,
		"account_type=reader&next="+url.QueryEscape("https://evil.example/phish"))
	res = doAt(t, base, "GET",
		"/api/v1/auth/google/callback?code=reader1&state="+
			url.QueryEscape(state), "", nil)
	pendingToken = strings.TrimPrefix(res.headers.Get("Location"),
		"https://frontend.test/register?google_token=")
	res = doAt(t, base, "GET",
		"/api/v1/auth/google/pending?token="+url.QueryEscape(pendingToken),
		"", nil)
	if res.body["next"] != "/" || res.body["account_type"] != "reader" {
		t.Fatalf("reader pending next sanitised: %s", res.raw)
	}
	res = doAt(t, base, "POST", "/api/v1/auth/google/complete", "",
		map[string]any{"token": pendingToken,
			"username": "gpembaca_" + suffix[len(suffix)-8:]})
	if res.status != 201 ||
		res.body["user"].(map[string]any)["classification"] != "reader" {
		t.Fatalf("complete reader: %d %s", res.status, res.raw)
	}

	// Existing email account is never auto-linked.
	existing := registerBodyFor("reader")
	existing["email"] = existingEmail
	if res := do(t, "POST", "/api/v1/auth/register", "", existing); res.status != 201 {
		t.Fatalf("seed existing account: %d %s", res.status, res.raw)
	}
	state = googleStartState(t, base, "account_type=reader")
	res = doAt(t, base, "GET",
		"/api/v1/auth/google/callback?code=exists1&state="+
			url.QueryEscape(state), "", nil)
	if loc := res.headers.Get("Location"); loc !=
		"https://frontend.test/login?google_error=email_exists" {
		t.Fatalf("callback email exists: %d %s", res.status, loc)
	}
	// Tampered state never reaches Google exchange.
	res = doAt(t, base, "GET",
		"/api/v1/auth/google/callback?code=reader1&state=palsu.palsu", "", nil)
	if loc := res.headers.Get("Location"); !strings.Contains(loc,
		"google_error=invalid_state") {
		t.Fatalf("callback bad state: %d %s", res.status, loc)
	}
}
