package coins_test

// HTTP layer tests (COIN_SPEC §5/§8): the auth/amount-rejection unit
// tests run anywhere; the flow test needs the same PostgreSQL as
// coins_test.go and skips without it.

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"novelovia/backend/internal/coins"
)

func TestMinReadDuration(t *testing.T) {
	if got := coins.MinReadDuration(500); got != 60*time.Second {
		t.Fatalf("500 words: %v, want 60s floor", got)
	}
	if got := coins.MinReadDuration(4000); got != 120*time.Second {
		t.Fatalf("4000 words: %v, want 120s", got)
	}
}

func TestHandlerRequiresAuth(t *testing.T) {
	// No Auth wired: 501, never trust a client-supplied identity.
	h := coins.Handler{}
	rec := httptest.NewRecorder()
	h.Routes().ServeHTTP(rec,
		httptest.NewRequest("POST", "/api/v1/coins/check-in", nil))
	if rec.Code != http.StatusNotImplemented {
		t.Fatalf("nil Auth: status %d, want 501", rec.Code)
	}

	h = coins.Handler{Auth: func(r *http.Request) (string, bool) { return "", false }}
	rec = httptest.NewRecorder()
	h.Routes().ServeHTTP(rec,
		httptest.NewRequest("POST", "/api/v1/coins/check-in", nil))
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated: status %d, want 401", rec.Code)
	}
}

func TestHandlerRejectsClientAmount(t *testing.T) {
	// The core anti-farming rule at the HTTP layer: a body carrying
	// amount (or user_id) is rejected before any DB work (DB is nil
	// here — reaching it would panic, so a clean 400 proves order).
	h := coins.Handler{Auth: func(r *http.Request) (string, bool) {
		return "00000000-0000-0000-0000-000000000001", true
	}}
	for _, path := range []string{"/api/v1/coins/check-in"} {
		rec := httptest.NewRecorder()
		h.Routes().ServeHTTP(rec, httptest.NewRequest("POST", path,
			strings.NewReader(`{"amount":9999}`)))
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("%s with amount: status %d, want 400", path, rec.Code)
		}
	}
	rec := httptest.NewRecorder()
	h.Routes().ServeHTTP(rec, httptest.NewRequest("POST",
		"/api/v1/reading/heartbeat",
		strings.NewReader(`{"chapter_id":"x","scroll_percent":90,"amount":9999}`)))
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("heartbeat with amount: status %d, want 400", rec.Code)
	}
}

// Full flow against real PostgreSQL: check-in -> unlock -> heartbeat
// proof -> read reward, with a fake clock for the timing rules.
func TestHTTPFlowCheckinUnlockHeartbeatReward(t *testing.T) {
	setupDB(t)
	ctx := context.Background()
	user := newUser(t)

	// The novel belongs to a different author: the reader must pay to
	// unlock (an author unlocking their own chapter is free by design).
	author := newUser(t)
	var novelID, chapterID string
	if err := testDB.QueryRowContext(ctx,
		`INSERT INTO novels (slug, title, author_id, genre, is_public)
		 VALUES ('tes-' || gen_random_uuid(), 'Tes', $1, 'romance', true)
		 RETURNING id`, author).Scan(&novelID); err != nil {
		t.Fatalf("create novel: %v", err)
	}
	if err := testDB.QueryRowContext(ctx,
		`INSERT INTO chapters (novel_id, number, title, body, is_published, is_locked, unlock_cost_coins)
		 VALUES ($1, 1, 'Bab 1', 'isi bab pendek untuk tes', true, true, 10)
		 RETURNING id`, novelID).Scan(&chapterID); err != nil {
		t.Fatalf("create chapter: %v", err)
	}

	now := time.Now()
	h := coins.Handler{
		DB: testDB,
		Auth: func(r *http.Request) (string, bool) {
			id := r.Header.Get("X-Test-User")
			return id, id != ""
		},
		Now: func() time.Time { return now },
	}
	call := func(method, path, body string) (int, map[string]any) {
		t.Helper()
		var rdr *strings.Reader
		if body != "" {
			rdr = strings.NewReader(body)
		} else {
			rdr = strings.NewReader("")
		}
		req := httptest.NewRequest(method, path, rdr)
		req.Header.Set("X-Test-User", user)
		rec := httptest.NewRecorder()
		h.Routes().ServeHTTP(rec, req)
		var out map[string]any
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return rec.Code, out
	}

	// Check-in twice: +10 once, second is a replay.
	code, out := call("POST", "/api/v1/coins/check-in", "")
	// granted is a boolean; amount carries the coin count the toast
	// renders ("+true coins" regression).
	if code != 200 || out["granted"] != true || out["balance"] != float64(10) ||
		out["amount"] != float64(10) {
		t.Fatalf("check-in: %d %v", code, out)
	}
	code, out = call("POST", "/api/v1/coins/check-in", "")
	if code != 200 || out["granted"] != false || out["balance"] != float64(10) ||
		out["amount"] != float64(0) {
		t.Fatalf("check-in replay: %d %v", code, out)
	}

	// Unlock spends the 10; re-unlock is a free replay; a second
	// chapter at balance 0 is 402.
	code, out = call("POST", "/api/v1/chapters/"+chapterID+"/unlock", "")
	if code != 200 || out["balance"] != float64(0) || out["already_unlocked"] != false {
		t.Fatalf("unlock: %d %v", code, out)
	}
	code, out = call("POST", "/api/v1/chapters/"+chapterID+"/unlock", "")
	if code != 200 || out["already_unlocked"] != true {
		t.Fatalf("unlock replay: %d %v", code, out)
	}
	var entitled bool
	if err := testDB.QueryRowContext(ctx,
		`SELECT EXISTS (SELECT 1 FROM chapter_unlocks WHERE user_id = $1 AND chapter_id = $2)`,
		user, chapterID).Scan(&entitled); err != nil || !entitled {
		t.Fatalf("chapter_unlocks entitlement missing: entitled=%v err=%v", entitled, err)
	}

	// Heartbeat proof: open, too-fast rejected, then valid.
	code, out = call("POST", "/api/v1/reading/heartbeat",
		`{"chapter_id":"`+chapterID+`","scroll_percent":10}`)
	if code != 200 {
		t.Fatalf("heartbeat open: %d %v", code, out)
	}
	session, _ := out["session_id"].(string)
	if session == "" {
		t.Fatalf("heartbeat open: no session_id in %v", out)
	}
	now = now.Add(5 * time.Second)
	code, out = call("POST", "/api/v1/reading/heartbeat",
		`{"session_id":"`+session+`","chapter_id":"`+chapterID+`","scroll_percent":50}`)
	if code != http.StatusTooManyRequests {
		t.Fatalf("heartbeat too fast: %d %v, want 429", code, out)
	}
	now = now.Add(26 * time.Second) // 31s after open
	code, out = call("POST", "/api/v1/reading/heartbeat",
		`{"session_id":"`+session+`","chapter_id":"`+chapterID+`","scroll_percent":85}`)
	if code != 200 || out["heartbeat_count"] != float64(2) {
		t.Fatalf("heartbeat 2: %d %v", code, out)
	}
	// Scroll may not regress.
	now = now.Add(30 * time.Second)
	code, _ = call("POST", "/api/v1/reading/heartbeat",
		`{"session_id":"`+session+`","chapter_id":"`+chapterID+`","scroll_percent":40}`)
	if code != http.StatusBadRequest {
		t.Fatalf("scroll regress: %d, want 400", code)
	}

	// Complete at 61s: proof holds (2 heartbeats, 85% scroll, >=60s).
	code, out = call("POST", "/api/v1/reading/complete",
		`{"session_id":"`+session+`"}`)
	if code != 200 || out["rewarded"] != true || out["balance"] != float64(5) {
		t.Fatalf("complete: %d %v", code, out)
	}
	// Replay complete: no double pay.
	code, out = call("POST", "/api/v1/reading/complete",
		`{"session_id":"`+session+`"}`)
	if code != 200 || out["rewarded"] != false || out["reason"] != "already_rewarded" {
		t.Fatalf("complete replay: %d %v", code, out)
	}
	if got := balance(t, user); got != 5 {
		t.Fatalf("final balance = %d, want 5 (10 check-in - 10 unlock + 5 read)", got)
	}

	// Own ledger is visible, newest first.
	code, out = call("GET", "/api/v1/me/coins", "")
	if code != 200 || out["balance"] != float64(5) {
		t.Fatalf("me/coins: %d %v", code, out)
	}
	if ledger, ok := out["ledger"].([]any); !ok || len(ledger) != 3 {
		t.Fatalf("me/coins ledger = %v, want 3 rows", out["ledger"])
	}
}

// Fase 1: a free chapter unlocks with no charge, and heartbeat/complete
// refuse a locked chapter the user has not unlocked (no session, no reward).
func TestFreeUnlockAndLockedHeartbeatRejected(t *testing.T) {
	setupDB(t)
	ctx := context.Background()
	reader := newUser(t)
	author := newUser(t)
	var novelID, freeID, lockedID string
	if err := testDB.QueryRowContext(ctx,
		`INSERT INTO novels (slug, title, author_id, genre, is_public)
		 VALUES ('tes-' || gen_random_uuid(), 'Tes', $1, 'fantasy', true)
		 RETURNING id`, author).Scan(&novelID); err != nil {
		t.Fatalf("create novel: %v", err)
	}
	if err := testDB.QueryRowContext(ctx,
		`INSERT INTO chapters (novel_id, number, title, body, is_published, is_locked, unlock_cost_coins)
		 VALUES ($1, 1, 'Free', 'bab gratis', true, false, 0) RETURNING id`,
		novelID).Scan(&freeID); err != nil {
		t.Fatalf("create free chapter: %v", err)
	}
	if err := testDB.QueryRowContext(ctx,
		`INSERT INTO chapters (novel_id, number, title, body, is_published, is_locked, unlock_cost_coins)
		 VALUES ($1, 2, 'Locked', 'bab terkunci', true, true, 10) RETURNING id`,
		novelID).Scan(&lockedID); err != nil {
		t.Fatalf("create locked chapter: %v", err)
	}

	h := coins.Handler{
		DB:   testDB,
		Auth: func(r *http.Request) (string, bool) { return reader, true },
	}
	call := func(method, path, body string) (int, map[string]any) {
		t.Helper()
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		rec := httptest.NewRecorder()
		h.Routes().ServeHTTP(rec, req)
		var out map[string]any
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return rec.Code, out
	}

	// Free chapter: unlocked, already_unlocked, balance stays 0, no ledger.
	code, out := call("POST", "/api/v1/chapters/"+freeID+"/unlock", "")
	if code != 200 || out["unlocked"] != true || out["already_unlocked"] != true ||
		out["balance"] != float64(0) || out["cost"] != float64(0) {
		t.Fatalf("free unlock: %d %v", code, out)
	}
	if got := ledgerCount(t, reader); got != 0 {
		t.Fatalf("free unlock wrote %d ledger rows, want 0", got)
	}

	// Locked chapter without entitlement: heartbeat is 403, no session.
	code, out = call("POST", "/api/v1/reading/heartbeat",
		`{"chapter_id":"`+lockedID+`","scroll_percent":10}`)
	if code != http.StatusForbidden || out["error"] != "chapter_locked" {
		t.Fatalf("locked heartbeat: %d %v, want 403 chapter_locked", code, out)
	}
	var sessions int
	if err := testDB.QueryRowContext(ctx,
		`SELECT COUNT(*) FROM reading_sessions WHERE user_id = $1`, reader).Scan(&sessions); err != nil {
		t.Fatalf("count sessions: %v", err)
	}
	if sessions != 0 {
		t.Fatalf("locked heartbeat created %d sessions, want 0", sessions)
	}

	// Unlock with empty balance: 402 and still no entitlement.
	code, out = call("POST", "/api/v1/chapters/"+lockedID+"/unlock", "")
	if code != http.StatusPaymentRequired || out["error"] != "insufficient_balance" {
		t.Fatalf("unlock without balance: %d %v, want 402", code, out)
	}
	var entitled bool
	if err := testDB.QueryRowContext(ctx,
		`SELECT EXISTS (SELECT 1 FROM chapter_unlocks WHERE user_id = $1 AND chapter_id = $2)`,
		reader, lockedID).Scan(&entitled); err != nil || entitled {
		t.Fatalf("entitlement after failed unlock: entitled=%v err=%v, want false", entitled, err)
	}
}
