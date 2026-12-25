package app_test

// Integration tests for the hardening + anti-abuse round against
// real PostgreSQL: weak-password rejection, logout revoking the
// whole refresh family, suspended refresh refusal, staff-login
// audit, the new detectors (impossible reading, chapter
// sequence, like burst, check-in device chain, account cluster),
// the full queue-action set (warn/throttle/temporary suspension/
// permanent ban/takedown/clawback + granular permission), and
// the abuse stats endpoint. Detectors must only flag — every
// punishment below is an explicit staff call.

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"
)

func flagExists(t *testing.T, userID, reason, detector string) bool {
	t.Helper()
	var n int
	err := testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM coin_abuse_flags
		  WHERE user_id = $1 AND reason = $2
		    AND evidence->>'detector' = $3`, userID, reason, detector).Scan(&n)
	if err != nil {
		t.Fatal(err)
	}
	return n > 0
}

func insertFlag(t *testing.T, userID, reason string) string {
	t.Helper()
	var id string
	if err := testPool.QueryRow(context.Background(),
		`INSERT INTO coin_abuse_flags (user_id, reason, risk_score, status, evidence)
		 VALUES ($1, $2, 70, 'open', '{"detector":"test"}'::jsonb)
		 RETURNING id::text`, userID, reason).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}

func TestAuthHardeningFlows(t *testing.T) {
	setup(t)
	// Weak password rejected with its own code.
	weakBody := registerBodyFor("reader")
	weakBody["full_name"] = "Lemah Sekali"
	weakBody["password"] = "password123"
	weakBody["password_confirmation"] = "password123"
	res := do(t, "POST", "/api/v1/auth/register", "", weakBody)
	if res.status != 400 || !strings.Contains(res.raw, "password_too_weak") {
		t.Fatalf("weak register: %d %s", res.status, res.raw)
	}
	// Logout revokes the whole family: refresh after logout fails
	// even though only the presented token was handed over.
	_, refresh, user := register(t, "reader", "id")
	_ = user
	res = do(t, "POST", "/api/v1/auth/refresh", "", map[string]any{
		"refresh_token": refresh})
	if res.status != 200 {
		t.Fatalf("refresh: %d %s", res.status, res.raw)
	}
	refresh2, _ := res.body["refresh_token"].(string)
	res = do(t, "POST", "/api/v1/auth/logout", "", map[string]any{
		"refresh_token": refresh2})
	if res.status != 204 {
		t.Fatalf("logout: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/auth/refresh", "", map[string]any{
		"refresh_token": refresh2})
	if res.status != 401 {
		t.Fatalf("refresh after logout: %d, want 401", res.status)
	}
	// Suspended account cannot refresh its way back in.
	_, refresh3, user3 := register(t, "reader", "id")
	if _, err := testPool.Exec(context.Background(),
		`UPDATE users SET suspended_at = now(), suspend_reason = 'uji'
		  WHERE id = $1`, user3["id"]); err != nil {
		t.Fatal(err)
	}
	res = do(t, "POST", "/api/v1/auth/refresh", "", map[string]any{
		"refresh_token": refresh3})
	if res.status != 401 {
		t.Fatalf("suspended refresh: %d, want 401 (%s)", res.status, res.raw)
	}
	// Staff login is audit-logged (success and failure).
	adminAccess, adminID := makeStaff(t, "admin")
	_ = adminAccess
	var email string
	if err := testPool.QueryRow(context.Background(),
		`SELECT email::text FROM users WHERE id = $1`, adminID).Scan(&email); err != nil {
		t.Fatal(err)
	}
	res = do(t, "POST", "/api/v1/auth/login", "", map[string]any{
		"email": email, "password": "salah-total-123"})
	if res.status != 401 {
		t.Fatalf("staff bad login: %d", res.status)
	}
	res = do(t, "POST", "/api/v1/auth/login", "", map[string]any{
		"email": email, "password": "password-tes-123"})
	if res.status != 200 {
		t.Fatalf("staff login: %d %s", res.status, res.raw)
	}
	var audits int
	if err := testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM admin_audit_log
		  WHERE actor_id = $1
		    AND action IN ('auth.staff_login', 'auth.staff_login_failed')`,
		adminID).Scan(&audits); err != nil {
		t.Fatal(err)
	}
	if audits != 2 {
		t.Fatalf("staff login audit rows = %d, want 2", audits)
	}
}

func TestAbuseDetectorsFlagOnly(t *testing.T) {
	setup(t)
	adminAccess, _ := makeStaff(t, "admin")
	suffix := fmt.Sprintf("%d", time.Now().UnixNano()%100000000)

	// --- Impossible reading: 3 rewarded 1000-word sessions in 30s.
	_, _, fast := register(t, "reader", "id")
	fastID := fast["id"].(string)
	authorAccess, _, author := register(t, "author", "id")
	slug := "novel-detektor-" + suffix
	res := do(t, "POST", "/api/v1/author/novels", authorAccess, map[string]any{
		"title": "Novel Detektor " + suffix, "slug": slug,
		"genre": "fantasy", "language": "id", "synopsis": "uji",
	})
	if res.status != 201 && res.status != 200 {
		t.Fatalf("create novel: %d %s", res.status, res.raw)
	}
	body := strings.Repeat("kata ", 1000)
	var chapterIDs []string
	for n := 1; n <= 3; n++ {
		res = do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters",
			authorAccess, map[string]any{
				"number": n, "title": fmt.Sprintf("Bab %d", n),
				"body": body, "is_published": true,
			})
		if res.status != 201 && res.status != 200 {
			t.Fatalf("create chapter: %d %s", res.status, res.raw)
		}
		var cid string
		if err := testPool.QueryRow(context.Background(),
			`SELECT c.id::text FROM chapters c JOIN novels nv ON nv.id = c.novel_id
			  WHERE nv.slug = $1 AND c.number = $2`, slug, n).Scan(&cid); err != nil {
			t.Fatal(err)
		}
		chapterIDs = append(chapterIDs, cid)
		if _, err := testPool.Exec(context.Background(),
			`INSERT INTO reading_sessions
			   (user_id, chapter_id, started_at, last_heartbeat_at,
			    heartbeat_count, max_scroll_percent, rewarded_at)
			 VALUES ($1, $2, now() - interval '30 seconds', now(), 3, 100, now())`,
			fastID, cid); err != nil {
			t.Fatal(err)
		}
	}

	// --- Chapter sequence: 24 sequential accesses, 2s apart.
	_, _, walker := register(t, "reader", "id")
	walkerID := walker["id"].(string)
	for n := 1; n <= 24; n++ {
		if _, err := testPool.Exec(context.Background(),
			`INSERT INTO chapter_access_events
			   (user_id, ip_hash, ua_bot, novel_slug, chapter_number, created_at)
			 VALUES ($1, repeat('c', 64), false, $2, $3,
			         now() - ($4 || ' seconds')::interval)`,
			walkerID, slug, n, fmt.Sprint((24-n)*2)); err != nil {
			t.Fatal(err)
		}
	}

	// --- Like burst: 30 likes inside an hour.
	_, _, liker := register(t, "reader", "id")
	likerID := liker["id"].(string)
	for i := 0; i < 30; i++ {
		var novelID string
		if err := testPool.QueryRow(context.Background(),
			`INSERT INTO novels (author_id, title, slug, genre, language, synopsis)
			 VALUES ($1, $2, $3, 'fantasy', 'id', 'uji') RETURNING id::text`,
			author["id"], fmt.Sprintf("Like Target %s %d", suffix, i),
			fmt.Sprintf("like-target-%s-%d", suffix, i)).Scan(&novelID); err != nil {
			t.Fatal(err)
		}
		if _, err := testPool.Exec(context.Background(),
			`INSERT INTO novel_likes (user_id, novel_id) VALUES ($1, $2)`,
			likerID, novelID); err != nil {
			t.Fatal(err)
		}
	}

	// --- Check-in device chain + account cluster: 4 fresh
	// accounts on one device, each with 3 check-in days.
	deviceHash := strings.Repeat("d", 64)
	clusterIDs := []string{}
	for i := 0; i < 4; i++ {
		_, _, member := register(t, "reader", "id")
		mid := member["id"].(string)
		clusterIDs = append(clusterIDs, mid)
		if _, err := testPool.Exec(context.Background(),
			`INSERT INTO user_signals (user_id, signal_type, signal_hash)
			 VALUES ($1, 'device', $2) ON CONFLICT DO NOTHING`,
			mid, deviceHash); err != nil {
			t.Fatal(err)
		}
		for d := 0; d < 3; d++ {
			if _, err := testPool.Exec(context.Background(),
				`INSERT INTO coin_ledger
				   (user_id, amount, kind, idempotency_key, balance_after,
				    free_amount, free_balance_after, created_at)
				 VALUES ($1, 10, 'checkin', $2, 10, 10, 10,
				         now() - ($3 || ' days')::interval)`,
				mid, fmt.Sprintf("test-checkin-%s-%d-%d", suffix, i, d), fmt.Sprint(d)); err != nil {
				t.Fatal(err)
			}
		}
	}

	res = do(t, "POST", "/api/v1/admin/abuse/scan", adminAccess, map[string]any{})
	if res.status != 200 {
		t.Fatalf("scan: %d %s", res.status, res.raw)
	}
	if !flagExists(t, fastID, "impossible_reading", "rewarded_reading_speed") {
		t.Error("impossible_reading flag missing")
	}
	if !flagExists(t, walkerID, "scraper_bot", "chapter_sequence") {
		t.Error("chapter_sequence flag missing")
	}
	if !flagExists(t, likerID, "like_manipulation", "like_burst") {
		t.Error("like_burst flag missing")
	}
	if !flagExists(t, clusterIDs[0], "coin_farming", "checkin_device_chain") {
		t.Error("checkin_device_chain flag missing")
	}
	if !flagExists(t, clusterIDs[0], "account_cluster", "account_creation_burst") {
		t.Error("account_creation_burst flag missing")
	}
	// Flag-only: nobody got suspended by the scan itself.
	var suspended int
	if err := testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM users
		  WHERE id = ANY($1::uuid[]) AND suspended_at IS NOT NULL`,
		append(clusterIDs, fastID, walkerID, likerID)).Scan(&suspended); err != nil {
		t.Fatal(err)
	}
	if suspended != 0 {
		t.Fatal("scan auto-suspended accounts; detectors must only flag")
	}
}

func TestAbuseQueueActions(t *testing.T) {
	setup(t)
	superAccess, _ := makeStaff(t, "super_admin")
	adminAccess, adminID := makeStaff(t, "admin")
	suffix := fmt.Sprintf("%d", time.Now().UnixNano()%100000000)

	// --- warn: notification + audit, flag reviewed, no hold.
	_, _, warned := register(t, "reader", "id")
	warnedID := warned["id"].(string)
	flagID := insertFlag(t, warnedID, "behavior")
	res := do(t, "POST", "/api/v1/admin/abuse/flags/"+flagID+"/action",
		adminAccess, map[string]any{"action": "warn", "reason": "Berhenti farming ya"})
	if res.status != 200 || res.body["status"] != "reviewed" {
		t.Fatalf("warn: %d %s", res.status, res.raw)
	}
	var notifs, audits int
	if err := testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM notifications
		  WHERE user_id = $1 AND kind = 'abuse_warning'`, warnedID).Scan(&notifs); err != nil {
		t.Fatal(err)
	}
	if err := testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM admin_audit_log
		  WHERE action = 'abuse_flag.warn' AND target_id = $1`, flagID).Scan(&audits); err != nil {
		t.Fatal(err)
	}
	if notifs != 1 || audits != 1 {
		t.Fatalf("warn notif/audit = %d/%d, want 1/1", notifs, audits)
	}

	// --- reviewed: one-click queue hygiene, no reason needed.
	flagID = insertFlag(t, warnedID, "behavior")
	res = do(t, "POST", "/api/v1/admin/abuse/flags/"+flagID+"/action",
		adminAccess, map[string]any{"action": "reviewed"})
	if res.status != 200 || res.body["status"] != "reviewed" {
		t.Fatalf("reviewed: %d %s", res.status, res.raw)
	}
	// --- dismiss still needs a real reason (>= 3 chars).
	res = do(t, "POST", "/api/v1/admin/abuse/flags/"+flagID+"/action",
		adminAccess, map[string]any{"action": "dismiss", "reason": "ok"})
	if res.status != 400 {
		t.Fatalf("dismiss short reason: %d, want 400 (%s)", res.status, res.raw)
	}

	// --- throttle with duration. Without an ip/device signal on
	// record it must fail honestly (409 no_throttle_signal, flag
	// untouched) instead of the old silent no-op success.
	flagID = insertFlag(t, warnedID, "scraper_bot")
	res = do(t, "POST", "/api/v1/admin/abuse/flags/"+flagID+"/action",
		adminAccess, map[string]any{
			"action": "throttle", "reason": "scraping bab", "duration_hours": 48})
	if res.status != 409 || res.body["error"] != "no_throttle_signal" {
		t.Fatalf("throttle without signal: %d %s, want 409 no_throttle_signal", res.status, res.raw)
	}
	if _, err := testPool.Exec(context.Background(),
		`INSERT INTO user_signals (user_id, signal_type, signal_hash)
		 VALUES ($1, 'device', $2) ON CONFLICT DO NOTHING`,
		warnedID, strings.Repeat("e", 64)); err != nil {
		t.Fatal(err)
	}
	res = do(t, "POST", "/api/v1/admin/abuse/flags/"+flagID+"/action",
		adminAccess, map[string]any{
			"action": "throttle", "reason": "scraping bab", "duration_hours": 48})
	if res.status != 200 {
		t.Fatalf("throttle: %d %s", res.status, res.raw)
	}

	// --- temporary suspension lapses: login works after expiry.
	_, _, tempUser := register(t, "reader", "id")
	tempID := tempUser["id"].(string)
	var tempEmail string
	if err := testPool.QueryRow(context.Background(),
		`SELECT email::text FROM users WHERE id = $1`, tempID).Scan(&tempEmail); err != nil {
		t.Fatal(err)
	}
	flagID = insertFlag(t, tempID, "coin_farming")
	res = do(t, "POST", "/api/v1/admin/abuse/flags/"+flagID+"/action",
		adminAccess, map[string]any{
			"action": "suspend_temporary", "reason": "nuyul koin",
			"duration_hours": 24})
	if res.status != 200 || res.body["suspended_until"] == nil {
		t.Fatalf("suspend_temporary: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/auth/login", "", map[string]any{
		"email": tempEmail, "password": "password-tes-123"})
	if res.status != 403 {
		t.Fatalf("login during suspension: %d, want 403", res.status)
	}
	if _, err := testPool.Exec(context.Background(),
		`UPDATE users SET suspended_until = now() - interval '1 minute'
		  WHERE id = $1`, tempID); err != nil {
		t.Fatal(err)
	}
	res = do(t, "POST", "/api/v1/auth/login", "", map[string]any{
		"email": tempEmail, "password": "password-tes-123"})
	if res.status != 200 {
		t.Fatalf("login after suspension lapse: %d %s", res.status, res.raw)
	}

	// --- permanent ban needs a reason; alias "ban" still works.
	_, _, banned := register(t, "reader", "id")
	bannedID := banned["id"].(string)
	flagID = insertFlag(t, bannedID, "multi_account")
	res = do(t, "POST", "/api/v1/admin/abuse/flags/"+flagID+"/action",
		adminAccess, map[string]any{"action": "ban_permanent"})
	if res.status != 400 {
		t.Fatalf("ban without reason: %d, want 400", res.status)
	}
	res = do(t, "POST", "/api/v1/admin/abuse/flags/"+flagID+"/action",
		adminAccess, map[string]any{"action": "ban", "reason": "multi akun farming"})
	if res.status != 200 || res.body["status"] != "confirmed" {
		t.Fatalf("ban: %d %s", res.status, res.raw)
	}
	var untilSet bool
	if err := testPool.QueryRow(context.Background(),
		`SELECT suspended_at IS NOT NULL AND suspended_until IS NULL
		   FROM users WHERE id = $1`, bannedID).Scan(&untilSet); err != nil {
		t.Fatal(err)
	}
	if !untilSet {
		t.Fatal("permanent ban must set suspended_at with no expiry")
	}

	// --- takedown own novel via queue; other author's novel refused.
	authorAccess, _, author := register(t, "author", "id")
	slug := "novel-takedown-" + suffix
	res = do(t, "POST", "/api/v1/author/novels", authorAccess, map[string]any{
		"title": "Novel Takedown " + suffix, "slug": slug,
		"genre": "fantasy", "language": "id", "synopsis": "uji",
	})
	if res.status != 201 && res.status != 200 {
		t.Fatalf("create novel: %d %s", res.status, res.raw)
	}
	if _, err := testPool.Exec(context.Background(),
		`UPDATE novels SET is_public = true WHERE slug = $1`, slug); err != nil {
		t.Fatal(err)
	}
	flagID = insertFlag(t, author["id"].(string), "like_manipulation")
	res = do(t, "POST", "/api/v1/admin/abuse/flags/"+flagID+"/action",
		adminAccess, map[string]any{
			"action": "takedown_content", "reason": "manipulasi like",
			"target_type": "novel", "target_id": slug})
	if res.status != 200 {
		t.Fatalf("takedown: %d %s", res.status, res.raw)
	}
	var isPublic bool
	if err := testPool.QueryRow(context.Background(),
		`SELECT is_public FROM novels WHERE slug = $1`, slug).Scan(&isPublic); err != nil {
		t.Fatal(err)
	}
	if isPublic {
		t.Fatal("novel still public after takedown")
	}

	// --- clawback: ledger penalty, idempotent per flag, capped
	// by balance, reason mandatory.
	_, _, farmer := register(t, "reader", "id")
	farmerID := farmer["id"].(string)
	res = do(t, "POST", "/api/v1/admin/coins/adjust", superAccess, map[string]any{
		"user_id": farmerID, "amount": 100, "reason": "saldo uji",
		"idempotency_key": "test-grant-" + suffix})
	if res.status != 200 {
		t.Fatalf("grant: %d %s", res.status, res.raw)
	}
	flagID = insertFlag(t, farmerID, "coin_farming")
	res = do(t, "POST", "/api/v1/admin/abuse/flags/"+flagID+"/action",
		adminAccess, map[string]any{
			"action": "clawback_coins", "reason": "koin hasil nuyul", "amount": 500})
	if res.status != 409 {
		t.Fatalf("clawback over balance: %d, want 409 (%s)", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/admin/abuse/flags/"+flagID+"/action",
		adminAccess, map[string]any{
			"action": "clawback_coins", "reason": "koin hasil nuyul", "amount": 60})
	if res.status != 200 || res.body["balance"] != float64(40) {
		t.Fatalf("clawback: %d %s", res.status, res.raw)
	}
	var penaltyRows int
	var penaltyAmount int64
	if err := testPool.QueryRow(context.Background(),
		`SELECT COUNT(*), COALESCE(SUM(amount),0) FROM coin_ledger
		  WHERE user_id = $1 AND kind = 'penalty'
		    AND idempotency_key = $2`,
		farmerID, "abuse-clawback:"+flagID).Scan(&penaltyRows, &penaltyAmount); err != nil {
		t.Fatal(err)
	}
	if penaltyRows != 1 || penaltyAmount != -60 {
		t.Fatalf("penalty ledger rows/amount = %d/%d, want 1/-60", penaltyRows, penaltyAmount)
	}
	if err := testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM admin_audit_log
		  WHERE action = 'abuse_flag.clawback_coins' AND target_id = $1`,
		flagID).Scan(&audits); err != nil {
		t.Fatal(err)
	}
	if audits != 1 {
		t.Fatalf("clawback audit rows = %d, want 1", audits)
	}

	// --- granular permission: flags-only admin cannot claw back
	// or ban, even though the queue itself is open to them.
	if _, err := testPool.Exec(context.Background(),
		`INSERT INTO admin_permissions (user_id, permission)
		 VALUES ($1, 'custom_set'), ($1, 'flags_resolve')
		 ON CONFLICT DO NOTHING`, adminID); err != nil {
		t.Fatal(err)
	}
	_, _, victim := register(t, "reader", "id")
	flagID = insertFlag(t, victim["id"].(string), "coin_farming")
	res = do(t, "POST", "/api/v1/admin/abuse/flags/"+flagID+"/action",
		adminAccess, map[string]any{
			"action": "clawback_coins", "reason": "nuyul", "amount": 10})
	if res.status != 403 {
		t.Fatalf("flags-only clawback: %d, want 403 (%s)", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/admin/abuse/flags/"+flagID+"/action",
		adminAccess, map[string]any{
			"action": "ban_permanent", "reason": "nuyul berat"})
	if res.status != 403 {
		t.Fatalf("flags-only ban: %d, want 403 (%s)", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/admin/abuse/flags/"+flagID+"/action",
		adminAccess, map[string]any{"action": "warn", "reason": "peringatan"})
	if res.status != 200 {
		t.Fatalf("flags-only warn: %d %s", res.status, res.raw)
	}
	// Restore default grants for later tests sharing this admin.
	if _, err := testPool.Exec(context.Background(),
		`DELETE FROM admin_permissions WHERE user_id = $1`, adminID); err != nil {
		t.Fatal(err)
	}

	// --- release_hold: confirmed flag can be released by staff.
	flagID = insertFlag(t, victim["id"].(string), "behavior")
	if _, err := testPool.Exec(context.Background(),
		`UPDATE coin_abuse_flags SET status = 'confirmed' WHERE id = $1`,
		flagID); err != nil {
		t.Fatal(err)
	}
	res = do(t, "POST", "/api/v1/admin/abuse/flags/"+flagID+"/action",
		superAccess, map[string]any{
			"action": "release_hold", "reason": "sudah klarifikasi"})
	if res.status != 200 || res.body["status"] != "dismissed" {
		t.Fatalf("release_hold: %d %s", res.status, res.raw)
	}

	// --- stats endpoint shape.
	res = do(t, "GET", "/api/v1/admin/abuse/stats?days=7", superAccess, nil)
	if res.status != 200 {
		t.Fatalf("stats: %d %s", res.status, res.raw)
	}
	trend, _ := res.body["trend"].([]any)
	if len(trend) != 7 {
		t.Fatalf("stats trend days = %d, want 7 (%s)", len(trend), res.raw)
	}
	if res.body["by_status"] == nil || res.body["open_by_reason"] == nil ||
		res.body["top_detectors"] == nil {
		t.Fatalf("stats missing sections: %s", res.raw)
	}
	res = do(t, "GET", "/api/v1/admin/abuse/stats?days=999", superAccess, nil)
	if res.status != 400 {
		t.Fatalf("stats days bound: %d, want 400", res.status)
	}
}

// TestAbuseFlagSelfAction (Maulana 2026-12-16): detectors flag
// the owner's own account too (shared device with his reader
// account), and the owner must be able to clear that flag —
// reviewed/dismiss/release_hold only, audit-logged as a
// self-action. Punitive self-actions stay forbidden even for
// super_admin, and a regular admin still cannot act on any
// staff flag, including their own, on either endpoint.
func TestAbuseFlagSelfAction(t *testing.T) {
	setup(t)
	superAccess, superID := makeStaff(t, "super_admin")
	adminAccess, adminID := makeStaff(t, "admin")

	// Owner marks own flag reviewed, then dismisses it.
	flagID := insertFlag(t, superID, "multi_account")
	res := do(t, "POST", "/api/v1/admin/abuse/flags/"+flagID+"/action",
		superAccess, map[string]any{"action": "reviewed"})
	if res.status != 200 || res.body["status"] != "reviewed" {
		t.Fatalf("super reviewed own flag: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/admin/abuse/flags/"+flagID+"/action",
		superAccess, map[string]any{
			"action": "dismiss", "reason": "perangkat saya sendiri"})
	if res.status != 200 || res.body["status"] != "dismissed" {
		t.Fatalf("super dismiss own flag: %d %s", res.status, res.raw)
	}
	var selfAudits int
	if err := testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM admin_audit_log
		  WHERE target_id = $1
		    AND details->>'self_action' = 'true'`, flagID).Scan(&selfAudits); err != nil {
		t.Fatal(err)
	}
	if selfAudits != 2 {
		t.Fatalf("self-action audit rows = %d, want 2", selfAudits)
	}

	// Owner releasing a confirmed hold on own flag also works.
	flagID = insertFlag(t, superID, "multi_account")
	if _, err := testPool.Exec(context.Background(),
		`UPDATE coin_abuse_flags SET status = 'confirmed' WHERE id = $1`,
		flagID); err != nil {
		t.Fatal(err)
	}
	res = do(t, "POST", "/api/v1/admin/abuse/flags/"+flagID+"/action",
		superAccess, map[string]any{
			"action": "release_hold", "reason": "flag perangkat sendiri"})
	if res.status != 200 || res.body["status"] != "dismissed" {
		t.Fatalf("super release_hold own flag: %d %s", res.status, res.raw)
	}

	// Punitive self-actions stay forbidden for the owner.
	flagID = insertFlag(t, superID, "multi_account")
	for _, action := range []map[string]any{
		{"action": "ban_permanent", "reason": "uji ban diri"},
		{"action": "confirm_hold", "reason": "uji tahan diri"},
		{"action": "clawback_coins", "reason": "uji clawback diri", "amount": 1},
	} {
		res = do(t, "POST", "/api/v1/admin/abuse/flags/"+flagID+"/action",
			superAccess, action)
		if res.status != 403 {
			t.Fatalf("super self %v: %d, want 403 (%s)",
				action["action"], res.status, res.raw)
		}
	}
	var suspended bool
	if err := testPool.QueryRow(context.Background(),
		`SELECT suspended_at IS NOT NULL FROM users WHERE id = $1`,
		superID).Scan(&suspended); err != nil {
		t.Fatal(err)
	}
	if suspended {
		t.Fatal("owner got suspended by self-action attempt")
	}

	// Regular admin: own flag and the owner's flag are both
	// off-limits, queue action and legacy resolve alike.
	ownFlag := insertFlag(t, adminID, "multi_account")
	res = do(t, "POST", "/api/v1/admin/abuse/flags/"+ownFlag+"/action",
		adminAccess, map[string]any{"action": "reviewed"})
	if res.status != 403 {
		t.Fatalf("admin reviewed own flag: %d, want 403 (%s)", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/admin/abuse/flags/"+ownFlag+"/action",
		adminAccess, map[string]any{
			"action": "dismiss", "reason": "perangkat saya sendiri"})
	if res.status != 403 {
		t.Fatalf("admin dismiss own flag: %d, want 403 (%s)", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/admin/coin-abuse-flags/"+ownFlag+"/resolve",
		adminAccess, map[string]any{"status": "dismissed"})
	if res.status != 403 {
		t.Fatalf("admin resolve own flag: %d, want 403 (%s)", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/admin/abuse/flags/"+flagID+"/action",
		adminAccess, map[string]any{
			"action": "dismiss", "reason": "flag pemilik"})
	if res.status != 403 {
		t.Fatalf("admin dismiss super flag: %d, want 403 (%s)", res.status, res.raw)
	}

	// Legacy resolve: owner dismisses own flag there too, but
	// cannot confirm it.
	res = do(t, "POST", "/api/v1/admin/coin-abuse-flags/"+flagID+"/resolve",
		superAccess, map[string]any{"status": "confirmed"})
	if res.status != 403 {
		t.Fatalf("super confirm own flag: %d, want 403 (%s)", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/admin/coin-abuse-flags/"+flagID+"/resolve",
		superAccess, map[string]any{"status": "dismissed"})
	if res.status != 200 || res.body["status"] != "dismissed" {
		t.Fatalf("super resolve own flag: %d %s", res.status, res.raw)
	}
}
