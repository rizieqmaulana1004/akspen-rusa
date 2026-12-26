package app_test

// Integration tests against real PostgreSQL (TEST_DATABASE_URL). They run
// in a dedicated schema (novelovia_app_test) so `go test ./...` can run this
// package in parallel with internal/coins against the same database.
// Without TEST_DATABASE_URL they skip with a clear message.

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
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	_ "github.com/jackc/pgx/v5/stdlib"

	"novelovia/backend/internal/app"
	"novelovia/backend/internal/config"
	"novelovia/backend/internal/migrate"
)

// testAccessCode is the unlimited invite code seeded by setup()
// for register helpers (see akspen_access_codes_test.go for the
// negative cases, which use their own codes).
const testAccessCode = "TEST-ACCESS-CODE"

var (
	testOnce   sync.Once
	testSkip   string
	testServer *httptest.Server
	testPool   *pgxpool.Pool
	emailSeq   atomic.Int64
)

func setup(t *testing.T) {
	t.Helper()
	testOnce.Do(func() {
		dsn := os.Getenv("TEST_DATABASE_URL")
		if dsn == "" {
			testSkip = "TEST_DATABASE_URL not set — skipping app integration tests"
			return
		}
		ctx := context.Background()
		boot, err := pgxpool.New(ctx, dsn)
		if err != nil {
			testSkip = fmt.Sprintf("connect test DB: %v", err)
			return
		}
		if _, err := boot.Exec(ctx,
			`DROP SCHEMA IF EXISTS novelovia_app_test CASCADE;
			 CREATE SCHEMA novelovia_app_test`); err != nil {
			testSkip = fmt.Sprintf("reset test schema: %v", err)
			boot.Close()
			return
		}
		boot.Close()

		parsed, err := url.Parse(dsn)
		if err != nil {
			testSkip = fmt.Sprintf("parse TEST_DATABASE_URL: %v", err)
			return
		}
		q := parsed.Query()
		q.Set("search_path", "novelovia_app_test,public")
		parsed.RawQuery = q.Encode()
		schemaDSN := parsed.String()

		pool, err := pgxpool.New(ctx, schemaDSN)
		if err != nil {
			testSkip = fmt.Sprintf("connect schema DB: %v", err)
			return
		}
		if _, err := migrate.Up(ctx, pool); err != nil {
			testSkip = fmt.Sprintf("migrate test DB: %v", err)
			return
		}
		sqlDB, err := sql.Open("pgx", schemaDSN)
		if err != nil {
			testSkip = fmt.Sprintf("open coin DB: %v", err)
			return
		}
		testPool = pool
		// AKSPEN registration is invite-only (000098): one shared
		// unlimited test code so every register helper/body below
		// passes the gate. Negative access-code cases insert
		// their own codes (akspen_access_codes_test.go). This row
		// exists only in the throwaway test schema.
		if _, err := pool.Exec(ctx,
			`INSERT INTO akspen_access_codes (code, label, max_uses)
			 VALUES ($1, 'test helper', NULL)
			 ON CONFLICT (code) DO NOTHING`, testAccessCode); err != nil {
			testSkip = fmt.Sprintf("seed test access code: %v", err)
			return
		}
		uploadDir, err := os.MkdirTemp("", "novelovia-test-uploads")
		if err != nil {
			testSkip = fmt.Sprintf("upload temp dir: %v", err)
			return
		}
		testServer = httptest.NewServer(app.New(pool, sqlDB, config.Config{
			JWTSecret:         "test-only-jwt-secret-at-least-32-chars",
			CORSOrigins:       []string{"http://localhost:3000"},
			RateLimitDisabled: true,
			// Fixture chapters are a few words long; the real
			// 700-word publish floor is covered by unit tests
			// (chapter_guard_test.go) and config.Load defaults.
			MinChapterWords: 1,
			UploadDir:       uploadDir,
			// Sandbox payments exist only in APP_ENV=dev
			// (fail-closed); the integration suite opts in
			// explicitly like a local dev machine.
			AppEnv:          "dev",
			PaymentProvider: "sandbox",
		}))
	})
	if testSkip != "" {
		t.Skip(testSkip)
	}
}

type response struct {
	status  int
	body    map[string]any
	raw     string
	headers http.Header
}

func do(t *testing.T, method, path, token string, payload any) response {
	t.Helper()
	var reader io.Reader
	if payload != nil {
		b, err := json.Marshal(payload)
		if err != nil {
			t.Fatalf("marshal payload: %v", err)
		}
		reader = bytes.NewReader(b)
	}
	req, err := http.NewRequest(method, testServer.URL+path, reader)
	if err != nil {
		t.Fatalf("new request: %v", err)
	}
	if payload != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("%s %s: %v", method, path, err)
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	out := response{status: res.StatusCode, raw: string(raw), headers: res.Header}
	_ = json.Unmarshal(raw, &out.body)
	// SSO: auth responses carry tokens only in httpOnly cookies,
	// never in JSON. Surface the cookie values under the old body
	// keys in the test harness only, so the many tests that pass
	// Bearer/body-refresh credentials keep exercising those paths.
	// out.raw stays the real body; shape tests assert on it.
	if out.body != nil {
		for _, c := range res.Cookies() {
			switch c.Name {
			case "novelovia_access":
				if c.Value != "" {
					out.body["access_token"] = c.Value
				}
			case "novelovia_refresh":
				if c.Value != "" {
					out.body["refresh_token"] = c.Value
				}
			}
		}
	}
	return out
}

func uniqueEmail(prefix string) string {
	return fmt.Sprintf("%s-%d-%d@test.novelovia.dev", prefix,
		time.Now().UnixNano(), emailSeq.Add(1))
}

// register creates an account through the AKSPEN registration
// contract: valid access code (testAccessCode), result is always
// a member (pembaca + penulis: account_type reader, stored role
// author, roles [author reader]) whatever role the caller asks
// for — "reader"/"author" only select the account_type/payment
// fields sent, proving both doors land on the same member.
// Full name is "Penulis Tes"; username is unique per call.
func register(t *testing.T, role, language string) (access, refresh string, user map[string]any) {
	t.Helper()
	seq := emailSeq.Add(1)
	accountType := "reader"
	body := map[string]any{
		"account_type": accountType, "full_name": "Penulis Tes",
		"username":              fmt.Sprintf("pengguna_%d_%d", time.Now().UnixNano()%100000000, seq),
		"email":                 uniqueEmail(role),
		"password":              "password-tes-123",
		"password_confirmation": "password-tes-123",
		"preferred_language":    language,
		"access_code":           testAccessCode,
	}
	if role == "author" {
		accountType = "creator"
		body["account_type"] = accountType
		body["payment"] = map[string]any{
			"method": "DANA", "destination": fmt.Sprintf("08%010d", seq),
		}
	}
	res := do(t, "POST", "/api/v1/auth/register", "", body)
	if res.status != http.StatusCreated {
		t.Fatalf("register %s: %d %s", role, res.status, res.raw)
	}
	access, _ = res.body["access_token"].(string)
	refresh, _ = res.body["refresh_token"].(string)
	user, _ = res.body["user"].(map[string]any)
	if access == "" || refresh == "" || user == nil {
		t.Fatalf("register response shape: %s", res.raw)
	}
	if res.body["token_type"] != "Bearer" || res.body["expires_in"] != float64(900) {
		t.Fatalf("register token fields: %s", res.raw)
	}
	roles, _ := user["roles"].([]any)
	if user["account_type"] != "reader" ||
		user["classification"] != "creator" ||
		user["role"] != "author" ||
		len(roles) != 2 || roles[0] != "author" || roles[1] != "reader" ||
		user["full_name"] != "Penulis Tes" {
		t.Fatalf("register member shape: %s", res.raw)
	}
	return access, refresh, user
}

// registerBodyFor builds a valid AKSPEN register payload
// (including the shared test access code) for direct-call tests;
// mutate the returned map per case.
func registerBodyFor(accountType string) map[string]any {
	seq := emailSeq.Add(1)
	body := map[string]any{
		"account_type":          accountType,
		"full_name":             "Penulis Tes",
		"username":              fmt.Sprintf("pengguna_%d_%d", time.Now().UnixNano()%100000000, seq),
		"email":                 uniqueEmail(accountType),
		"password":              "password-tes-123",
		"password_confirmation": "password-tes-123",
		"preferred_language":    "id",
		"access_code":           testAccessCode,
	}
	if accountType == "creator" {
		body["payment"] = map[string]any{
			"method": "DANA", "destination": fmt.Sprintf("08%010d", seq),
		}
	}
	return body
}

func novelsOf(t *testing.T, res response) []map[string]any {
	t.Helper()
	if res.status != 200 {
		t.Fatalf("list novels: %d %s", res.status, res.raw)
	}
	raw, ok := res.body["novels"].([]any)
	if !ok {
		t.Fatalf("novels field: %s", res.raw)
	}
	out := make([]map[string]any, 0, len(raw))
	for _, item := range raw {
		out = append(out, item.(map[string]any))
	}
	return out
}

func TestHealthAndSeedCatalogue(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	res := do(t, "GET", "/health", "", nil)
	if res.status != 200 || res.body["status"] != "ok" {
		t.Fatalf("health: %d %s", res.status, res.raw)
	}
	if res.headers.Get("X-Content-Type-Options") != "nosniff" {
		t.Fatalf("security headers missing: %v", res.headers)
	}

	popular := novelsOf(t, do(t, "GET", "/api/v1/novels?sort=popular", "", nil))
	if len(popular) != 7 {
		t.Fatalf("seed novels = %d, want 7", len(popular))
	}
	if popular[0]["slug"] != "senja-di-pelabuhan-sunda" {
		t.Fatalf("most popular = %v, want senja", popular[0]["slug"])
	}
	updated := novelsOf(t, do(t, "GET", "/api/v1/novels?sort=updated", "", nil))
	if updated[0]["slug"] != "peron-terakhir-pukul-enam" {
		t.Fatalf("most recently updated = %v, want peron", updated[0]["slug"])
	}

	// Filters: genre (canonical), language, search, invalid values.
	if got := novelsOf(t, do(t, "GET", "/api/v1/novels?genre=romance", "", nil)); len(got) != 2 {
		t.Fatalf("genre=romance: %d novels, want 2", len(got))
	}
	if got := novelsOf(t, do(t, "GET", "/api/v1/novels?genre=historical", "", nil)); len(got) != 2 {
		t.Fatalf("genre=historical: %d novels, want 2", len(got))
	}
	if got := novelsOf(t, do(t, "GET", "/api/v1/novels?language=id", "", nil)); len(got) != 7 {
		t.Fatalf("language=id: %d novels, want 7", len(got))
	}
	if got := novelsOf(t, do(t, "GET", "/api/v1/novels?language=en", "", nil)); len(got) != 0 {
		t.Fatalf("language=en before any en novel: %d, want 0", len(got))
	}
	if got := novelsOf(t, do(t, "GET", "/api/v1/novels?q=nirmala", "", nil)); len(got) != 1 {
		t.Fatalf("q=nirmala: %d novels, want 1", len(got))
	}
	// 000047 dynamic genre: unknown slug filters to empty, not 400 —
	// admin-added genres must work without a code list.
	if got := novelsOf(t, do(t, "GET", "/api/v1/novels?genre=romansa", "", nil)); len(got) != 0 {
		t.Fatalf("unknown genre slug: %d novels, want 0", len(got))
	}
	if res := do(t, "GET", "/api/v1/novels?sort=newest", "", nil); res.status != 400 {
		t.Fatalf("bad sort: %d, want 400", res.status)
	}

	// Detail: latest chapter is real (number + title), totals correct.
	res = do(t, "GET", "/api/v1/novels/senja-di-pelabuhan-sunda", "", nil)
	novel, _ := res.body["novel"].(map[string]any)
	if res.status != 200 || novel["latest_chapter_number"] != float64(3) ||
		novel["latest_chapter_title"] != "Juru Arsip" ||
		novel["total_chapters"] != float64(3) || novel["genre"] != "historical" ||
		novel["language"] != "id" {
		t.Fatalf("senja detail: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/novels/tidak-ada", "", nil); res.status != 404 {
		t.Fatalf("missing novel: %d, want 404", res.status)
	}

	// Chapter list: metadata only, chapter 3 locked at 10 coins.
	res = do(t, "GET", "/api/v1/novels/senja-di-pelabuhan-sunda/chapters", "", nil)
	chapters, _ := res.body["chapters"].([]any)
	if res.status != 200 || len(chapters) != 3 {
		t.Fatalf("senja chapters: %d %s", res.status, res.raw)
	}
	if strings.Contains(res.raw, `"body"`) {
		t.Fatalf("chapter list leaks body field: %s", res.raw)
	}
	third := chapters[2].(map[string]any)
	if third["is_locked"] != true || third["unlock_cost_coins"] != float64(10) {
		t.Fatalf("chapter 3 must be locked at 10: %v", third)
	}
	if chapters[0].(map[string]any)["is_locked"] != false {
		t.Fatalf("chapter 1 must be free: %v", chapters[0])
	}

	// Latest-chapter correctness beyond the seed: insert chapter 19 and
	// assert number/title/total all move (the old "Bab 3" limitation).
	if _, err := testPool.Exec(context.Background(),
		`INSERT INTO chapters (novel_id, number, title, body, is_published, published_at, word_count)
		 SELECT id, 19, 'Bab Sembilan Belas', 'Isi bab sembilan belas.', true, now(), 4
		   FROM novels WHERE slug = 'peron-terakhir-pukul-enam'`); err != nil {
		t.Fatalf("insert chapter 19: %v", err)
	}
	res = do(t, "GET", "/api/v1/novels/peron-terakhir-pukul-enam", "", nil)
	novel, _ = res.body["novel"].(map[string]any)
	if novel["latest_chapter_number"] != float64(19) ||
		novel["latest_chapter_title"] != "Bab Sembilan Belas" ||
		novel["total_chapters"] != float64(4) {
		t.Fatalf("peron after chapter 19: %s", res.raw)
	}
}

func TestAuthFlowAndRefreshReuse(t *testing.T) {
	setup(t)

	// Staff account types are never self-assignable, and the old
	// role field is rejected outright (strict decode).
	body := registerBodyFor("reader")
	body["account_type"] = "admin"
	res := do(t, "POST", "/api/v1/auth/register", "", body)
	if res.status != 400 || res.body["error"] != "invalid_account_type" {
		t.Fatalf("register account_type=admin: %d %s, want 400 invalid_account_type", res.status, res.raw)
	}
	body = registerBodyFor("reader")
	body["role"] = "reader"
	if res := do(t, "POST", "/api/v1/auth/register", "", body); res.status != 400 {
		t.Fatalf("register legacy role field: %d, want 400", res.status)
	}
	// Unknown fields and short passwords are rejected.
	body = registerBodyFor("reader")
	body["is_admin"] = true
	if res := do(t, "POST", "/api/v1/auth/register", "", body); res.status != 400 {
		t.Fatalf("register unknown field: %d, want 400", res.status)
	}
	body = registerBodyFor("reader")
	body["password"] = "short"
	body["password_confirmation"] = "short"
	res = do(t, "POST", "/api/v1/auth/register", "", body)
	if res.status != 400 || res.body["error"] != "password_too_short" {
		t.Fatalf("register short password: %d %s, want 400 password_too_short", res.status, res.raw)
	}
	// Each validation failure names its field, never a generic code.
	for name, tc := range map[string]struct {
		mutate func(map[string]any)
		code   string
	}{
		"bad email": {func(b map[string]any) { b["email"] = "bukan-email" },
			"invalid_email"},
		"long password": {func(b map[string]any) {
			b["password"] = "password-yang-sangat-panjang-sekali-melebihi-tujuh-puluh-dua-karakter-1234567890"
			b["password_confirmation"] = b["password"]
		}, "password_too_long"},
		"empty name": {func(b map[string]any) { b["full_name"] = "  " },
			"invalid_full_name"},
		"bad language": {func(b map[string]any) { b["preferred_language"] = "fr" },
			"invalid_language"},
		"bad username": {func(b map[string]any) { b["username"] = "1abc" },
			"invalid_username"},
		"reserved username": {func(b map[string]any) { b["username"] = "admin" },
			"invalid_username"},
		"confirmation mismatch": {func(b map[string]any) {
			b["password_confirmation"] = "password-lain-123"
		}, "password_confirmation_mismatch"},
	} {
		b := registerBodyFor("reader")
		tc.mutate(b)
		res = do(t, "POST", "/api/v1/auth/register", "", b)
		if res.status != 400 || res.body["error"] != tc.code {
			t.Fatalf("register %s: %d %s, want 400 %s", name, res.status, res.raw, tc.code)
		}
	}

	email := uniqueEmail("reader")
	body = registerBodyFor("reader")
	body["full_name"] = "Pembaca Tes"
	body["email"] = email
	body["preferred_language"] = "en"
	res = do(t, "POST", "/api/v1/auth/register", "", body)
	if res.status != 201 {
		t.Fatalf("register: %d %s", res.status, res.raw)
	}
	access, _ := res.body["access_token"].(string)

	// Duplicate email -> 409 email_taken; wrong password -> generic 401.
	dup := registerBodyFor("reader")
	dup["email"] = email
	res = do(t, "POST", "/api/v1/auth/register", "", dup)
	if res.status != 409 || res.body["error"] != "email_taken" {
		t.Fatalf("duplicate email: %d %s, want 409 email_taken", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/auth/login", "", map[string]any{
		"email": email, "password": "password-salah-123",
	})
	if res.status != 401 || res.body["error"] != "invalid_credentials" {
		t.Fatalf("wrong password: %d %s", res.status, res.raw)
	}
	// Seed authors have no password and cannot log in.
	res = do(t, "POST", "/api/v1/auth/login", "", map[string]any{
		"email": "ratna.kumala@novelovia.dev", "password": "password-tes-123",
	})
	if res.status != 401 {
		t.Fatalf("seed author login: %d, want 401", res.status)
	}

	// /me with and without a token.
	res = do(t, "GET", "/api/v1/me", access, nil)
	me, _ := res.body["user"].(map[string]any)
	if res.status != 200 || me["email"] != email || me["role"] != "author" ||
		me["preferred_language"] != "en" {
		t.Fatalf("me: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/me", "", nil); res.status != 401 {
		t.Fatalf("me without token: %d, want 401", res.status)
	}
	if res := do(t, "GET", "/api/v1/me", "token-palsu", nil); res.status != 401 {
		t.Fatalf("me with garbage token: %d, want 401", res.status)
	}

	// Login, rotate refresh. Reusing the OLD token inside the
	// grace window redeems once (parallel tabs); after the window
	// it is reuse and the family is revoked.
	res = do(t, "POST", "/api/v1/auth/login", "", map[string]any{
		"email": email, "password": "password-tes-123",
	})
	if res.status != 200 {
		t.Fatalf("login: %d %s", res.status, res.raw)
	}
	oldRefresh, _ := res.body["refresh_token"].(string)
	res = do(t, "POST", "/api/v1/auth/refresh", "", map[string]any{
		"refresh_token": oldRefresh,
	})
	if res.status != 200 {
		t.Fatalf("refresh: %d %s", res.status, res.raw)
	}
	newRefresh, _ := res.body["refresh_token"].(string)
	if newRefresh == "" || newRefresh == oldRefresh {
		t.Fatalf("refresh did not rotate: %s", res.raw)
	}
	res = do(t, "POST", "/api/v1/auth/refresh", "", map[string]any{
		"refresh_token": oldRefresh,
	})
	if res.status != 200 {
		t.Fatalf("grace reuse of rotated token: %d, want 200", res.status)
	}
	// Backdate the rotation beyond the grace window: now reuse.
	if _, err := testPool.Exec(context.Background(),
		`UPDATE refresh_tokens SET revoked_at = now() - interval '5 minutes'
		  WHERE revoked_reason = 'rotated' AND grace_redeemed_at IS NOT NULL
		    AND user_id = (SELECT id FROM users WHERE email = $1)`,
		email); err != nil {
		t.Fatalf("backdate rotation: %v", err)
	}
	res = do(t, "POST", "/api/v1/auth/refresh", "", map[string]any{
		"refresh_token": oldRefresh,
	})
	if res.status != 401 {
		t.Fatalf("reuse after grace: %d, want 401", res.status)
	}
	res = do(t, "POST", "/api/v1/auth/refresh", "", map[string]any{
		"refresh_token": newRefresh,
	})
	if res.status != 401 {
		t.Fatalf("family must be revoked after reuse: %d, want 401", res.status)
	}

	// Fresh login -> logout -> refresh fails.
	res = do(t, "POST", "/api/v1/auth/login", "", map[string]any{
		"email": email, "password": "password-tes-123",
	})
	refresh, _ := res.body["refresh_token"].(string)
	res = do(t, "POST", "/api/v1/auth/logout", "", map[string]any{
		"refresh_token": refresh,
	})
	if res.status != 204 {
		t.Fatalf("logout: %d, want 204", res.status)
	}
	res = do(t, "POST", "/api/v1/auth/refresh", "", map[string]any{
		"refresh_token": refresh,
	})
	if res.status != 401 {
		t.Fatalf("refresh after logout: %d, want 401", res.status)
	}
}

func chapterIDByNumber(t *testing.T, slug string, number float64) string {
	t.Helper()
	res := do(t, "GET", "/api/v1/novels/"+slug+"/chapters", "", nil)
	chapters, _ := res.body["chapters"].([]any)
	for _, item := range chapters {
		c := item.(map[string]any)
		if c["number"] == number {
			id, _ := c["id"].(string)
			return id
		}
	}
	t.Fatalf("chapter %v of %s not found in %s", number, slug, res.raw)
	return ""
}

func TestLockedChapterUnlockFlow(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	access, _, readerUser := register(t, "reader", "id")
	verifyEmail(t, readerUser["id"].(string))
	lockedID := chapterIDByNumber(t, "senja-di-pelabuhan-sunda", 3)
	freeID := chapterIDByNumber(t, "senja-di-pelabuhan-sunda", 1)

	// Locked chapter: 403, identifiers only, zero content.
	res := do(t, "GET", "/api/v1/novels/senja-di-pelabuhan-sunda/chapters/3", access, nil)
	if res.status != 403 || res.body["error"] != "chapter_locked" ||
		res.body["chapter_id"] != lockedID || res.body["unlock_cost_coins"] != float64(10) {
		t.Fatalf("locked chapter: %d %s", res.status, res.raw)
	}
	if strings.Contains(res.raw, "chunks") || strings.Contains(res.raw, "Kakeknya") {
		t.Fatalf("locked chapter leaked content: %s", res.raw)
	}
	if res.headers.Get("Cache-Control") != "no-store" {
		t.Fatalf("chapter content must be no-store, got %q", res.headers.Get("Cache-Control"))
	}
	// Content requires auth at all.
	if res := do(t, "GET", "/api/v1/novels/senja-di-pelabuhan-sunda/chapters/1", "", nil); res.status != 401 {
		t.Fatalf("chapter content without token: %d, want 401", res.status)
	}

	// Free chapter: chunks, no single body field.
	res = do(t, "GET", "/api/v1/novels/senja-di-pelabuhan-sunda/chapters/1", access, nil)
	chunks, _ := res.body["chunks"].([]any)
	if res.status != 200 || len(chunks) == 0 || res.body["chunk_count"] != float64(len(chunks)) {
		t.Fatalf("free chapter: %d %s", res.status, res.raw)
	}
	if _, hasBody := res.body["body"]; hasBody {
		t.Fatalf("chapter content must not have a body field: %s", res.raw)
	}

	// Client-supplied amount is rejected; check-in grants +10 once.
	res = do(t, "POST", "/api/v1/coins/check-in", access, map[string]any{"amount": 9999})
	if res.status != 400 {
		t.Fatalf("check-in with amount: %d, want 400", res.status)
	}
	res = do(t, "POST", "/api/v1/coins/check-in", access, map[string]any{})
	// Contract the toast relies on: granted is a boolean, amount is
	// the coin count. Interpolating granted gave "+true coins".
	if res.status != 200 || res.body["balance"] != float64(10) || res.body["granted"] != true ||
		res.body["amount"] != float64(10) {
		t.Fatalf("check-in: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/coins/check-in", access, map[string]any{})
	if res.body["balance"] != float64(10) || res.body["granted"] != false ||
		res.body["amount"] != float64(0) {
		t.Fatalf("check-in replay: %s", res.raw)
	}

	// Unlock: -10, balance 0, then content opens; re-unlock is free.
	res = do(t, "POST", "/api/v1/chapters/"+lockedID+"/unlock", access, map[string]any{})
	if res.status != 200 || res.body["balance"] != float64(0) ||
		res.body["unlocked"] != true || res.body["already_unlocked"] != false {
		t.Fatalf("unlock: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/novels/senja-di-pelabuhan-sunda/chapters/3", access, nil)
	if res.status != 200 || !strings.Contains(res.raw, "Kakeknya") {
		t.Fatalf("unlocked chapter content: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/chapters/"+lockedID+"/unlock", access, map[string]any{})
	if res.body["balance"] != float64(0) || res.body["already_unlocked"] != true {
		t.Fatalf("re-unlock must be free: %s", res.raw)
	}
	// Free chapter unlock: no charge.
	res = do(t, "POST", "/api/v1/chapters/"+freeID+"/unlock", access, map[string]any{})
	if res.status != 200 || res.body["balance"] != float64(0) || res.body["cost"] != float64(0) {
		t.Fatalf("free unlock: %d %s", res.status, res.raw)
	}
	// Balance + ledger reflect exactly check-in and unlock.
	res = do(t, "GET", "/api/v1/me/coins", access, nil)
	ledger, _ := res.body["ledger"].([]any)
	if res.body["balance"] != float64(0) || len(ledger) != 2 {
		t.Fatalf("me/coins: %s", res.raw)
	}

	// Heartbeat on another locked chapter (not unlocked): 403.
	otherLocked := chapterIDByNumber(t, "tinta-di-tengah-malam", 3)
	res = do(t, "POST", "/api/v1/reading/heartbeat", access, map[string]any{
		"chapter_id": otherLocked, "scroll_percent": 10,
	})
	if res.status != 403 || res.body["error"] != "chapter_locked" {
		t.Fatalf("heartbeat on locked chapter: %d %s", res.status, res.raw)
	}
	// Unlocking it at balance 0: 402.
	res = do(t, "POST", "/api/v1/chapters/"+otherLocked+"/unlock", access, map[string]any{})
	if res.status != 402 || res.body["error"] != "insufficient_balance" {
		t.Fatalf("unlock at balance 0: %d %s", res.status, res.raw)
	}
}

func TestAuthorFlowAndForbidden(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	readerAccess, _, _ := register(t, "reader", "en")
	authorAccess, _, author := register(t, "author", "en")
	otherAuthorAccess, _, _ := register(t, "author", "id")

	// Roles are automatic: a reader writing a first book succeeds and
	// becomes a writer (ownership checks still guard others' books).
	res := do(t, "POST", "/api/v1/author/novels", readerAccess, map[string]any{
		"title": "Reader Novel", "genre": "fantasy", "language": "en", "synopsis": "x",
	})
	if res.status != 201 {
		t.Fatalf("reader first novel (auto writer): %d %s", res.status, res.raw)
	}

	// Author creates an English fantasy novel (slug auto-generated).
	title := fmt.Sprintf("The Clockwork Sea %d", time.Now().UnixNano()%1000000)
	res = do(t, "POST", "/api/v1/author/novels", authorAccess, map[string]any{
		"title": title, "genre": "fantasy", "language": "en",
		"synopsis": "A sea that ticks.", "status": "ongoing",
	})
	novel, _ := res.body["novel"].(map[string]any)
	if res.status != 201 || novel["language"] != "en" || novel["genre"] != "fantasy" {
		t.Fatalf("create novel: %d %s", res.status, res.raw)
	}
	slug, _ := novel["slug"].(string)
	if slug == "" || !strings.HasPrefix(slug, "the-clockwork-sea") {
		t.Fatalf("auto slug: %q", slug)
	}
	if novelAuthor, _ := novel["author"].(map[string]any); novelAuthor["id"] != author["id"] {
		t.Fatalf("novel author must be token user: %s", res.raw)
	}
	// Duplicate slug -> 409; invalid genre -> 400.
	res = do(t, "POST", "/api/v1/author/novels", authorAccess, map[string]any{
		"title": "Copy", "slug": slug, "genre": "fantasy", "language": "en", "synopsis": "x",
	})
	if res.status != 409 {
		t.Fatalf("duplicate slug: %d, want 409", res.status)
	}
	res = do(t, "POST", "/api/v1/author/novels", authorAccess, map[string]any{
		"title": "Bad Genre", "genre": "romansa", "language": "en", "synopsis": "x",
	})
	if res.status != 400 {
		t.Fatalf("invalid genre: %d, want 400", res.status)
	}

	// Draft novels are private (000025); explicit toggle publishes.
	if res := do(t, "PATCH", "/api/v1/author/novels/"+slug, authorAccess,
		map[string]any{"is_public": true}); res.status != 200 {
		t.Fatalf("toggle public: %d %s", res.status, res.raw)
	}
	// Language/genre filters now find the English novel.
	en := novelsOf(t, do(t, "GET", "/api/v1/novels?language=en&genre=fantasy", "", nil))
	found := false
	for _, n := range en {
		if n["slug"] == slug {
			found = true
		}
	}
	if !found {
		t.Fatalf("language=en&genre=fantasy missing %s: %v", slug, en)
	}

	// Author adds a published locked chapter; another author may not.
	res = do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters", authorAccess, map[string]any{
		"number": 1, "title": "First Tick", "body": "The sea ticked once.\n\nThen it tocked.",
		"is_locked": true, "is_published": true,
	})
	chapter, _ := res.body["chapter"].(map[string]any)
	if res.status != 201 || chapter["is_locked"] != true ||
		chapter["unlock_cost_coins"] != float64(10) || chapter["word_count"] != float64(7) {
		t.Fatalf("create chapter: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters", otherAuthorAccess, map[string]any{
		"number": 2, "title": "Hijack", "body": "nope", "is_published": true,
	})
	if res.status != 403 {
		t.Fatalf("other author add chapter: %d, want 403", res.status)
	}
	res = do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters", readerAccess, map[string]any{
		"number": 2, "title": "Reader Chapter", "body": "nope", "is_published": true,
	})
	if res.status != 403 {
		t.Fatalf("reader add chapter: %d, want 403", res.status)
	}
	// Duplicate chapter number -> 409.
	res = do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters", authorAccess, map[string]any{
		"number": 1, "title": "Again", "body": "dup", "is_published": true,
	})
	if res.status != 409 {
		t.Fatalf("duplicate chapter: %d, want 409", res.status)
	}

	// The author reads their own locked chapter for free; a reader cannot.
	res = do(t, "GET", "/api/v1/novels/"+slug+"/chapters/1", authorAccess, nil)
	chunks, _ := res.body["chunks"].([]any)
	if res.status != 200 || len(chunks) != 2 {
		t.Fatalf("author reads own locked chapter: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/novels/"+slug+"/chapters/1", readerAccess, nil)
	if res.status != 403 {
		t.Fatalf("reader reads locked author chapter: %d, want 403", res.status)
	}

	// Draft chapters stay invisible in the public list and content.
	res = do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters", authorAccess, map[string]any{
		"number": 2, "title": "Draft", "body": "secret draft",
	})
	if res.status != 201 {
		t.Fatalf("create draft: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/novels/"+slug+"/chapters", "", nil)
	if chapters, _ := res.body["chapters"].([]any); len(chapters) != 1 {
		t.Fatalf("public chapter list must hide drafts: %s", res.raw)
	}
	res = do(t, "GET", "/api/v1/novels/"+slug+"/chapters/2", authorAccess, nil)
	if res.status != 404 {
		t.Fatalf("draft content: %d, want 404", res.status)
	}
}
