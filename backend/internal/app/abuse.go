package app

// Anti-abuse / fraud / scraper / plagiarism detection (Maulana
// 2026-12-15, "penting banget").
//
// Honest limits, stated plainly:
//   - IMEI is NOT available to websites. Device identity here is a
//     client-computed fingerprint HASH (weak signal, spoofable).
//   - VPN/proxy cannot be reliably detected without a commercial
//     IP-intelligence provider; we only record CDN-provided country
//     and suspicion headers when present. No provider = no claim.
//   - Ad-watch farming: there is no ad system yet, so there is
//     nothing to farm; the signal plumbing (adblock suspicion) is
//     recorded for when ads exist.
//   - Plagiarism similarity only compares works ON this platform.
// Everything is a FLAG for staff review with a risk score — never
// an automatic ban. Staff confirm (reward hold), ban, throttle,
// or dismiss from the queue, all audit-logged. Privacy: matching
// uses SHA-256 hashes; raw IP/UA/device values are additionally
// stored AES-256-GCM-encrypted (000057, staff-only detail) so
// staff can see which IP/device a flag came from. Pre-000057 rows
// are hash-only and reported as such.

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"novelovia/backend/internal/coins"
)

// signalHash hashes a signal value for storage/comparison.
func signalHash(kind, value string) string {
	sum := sha256.Sum256([]byte("novelovia-signal:" + kind + ":" + value))
	return hex.EncodeToString(sum[:])
}

// botUARe matches automation user-agents. "bot" needs a word
// boundary on at least one side: the old substring match flagged
// CUBOT phones (a real Android brand) as bots. A spoofed browser
// UA evades this entirely — it is one weak signal among several,
// never a verdict on its own.
var botUARe = regexp.MustCompile(`(?i)googlebot|bingbot|duckduckbot|baiduspider|yandexbot|facebookexternalhit|twitterbot|linkedinbot|slackbot|discordbot|telegrambot|applebot|semrushbot|ahrefsbot|mj12bot|dotbot|petalbot|bytespider|gptbot|claudebot|ccbot|amazonbot|meta-externalagent|(^|[^a-z])bot([^a-z]|$)|crawler|spider|scraper|scrapy|httrack|curl/|wget|python-requests|python-urllib|aiohttp|go-http-client|java/|okhttp|dart/|libwww|httpclient|axios|node-fetch|postman|insomnia|headless|phantom|selenium|puppeteer|playwright|masscan|zgrab|nikto|sqlmap|nmap`)

func isBotUA(ua string) bool {
	return strings.TrimSpace(ua) == "" || botUARe.MatchString(ua)
}

// normalizeEmailAlias folds a mailbox to its canonical alias form
// for multi-account clustering: plus-tags removed everywhere,
// dots removed in the local part for providers that ignore them
// (Gmail/Googlemail). Returns "" for a malformed address. Only
// the hash of this is ever stored (signal_type email_alias).
func normalizeEmailAlias(email string) string {
	local, domain, ok := strings.Cut(strings.ToLower(strings.TrimSpace(email)), "@")
	if !ok || local == "" || domain == "" {
		return ""
	}
	if i := strings.Index(local, "+"); i >= 0 {
		local = local[:i]
	}
	if domain == "gmail.com" || domain == "googlemail.com" {
		local = strings.ReplaceAll(local, ".", "")
		domain = "gmail.com"
	}
	if local == "" {
		return ""
	}
	return local + "@" + domain
}

// requestCountry reads CDN geo headers when present (Cloudflare /
// Vercel). Empty when unknown — never guessed.
func requestCountry(r *http.Request) string {
	for _, h := range []string{"CF-IPCountry", "X-Vercel-IP-Country", "X-Country-Code"} {
		v := strings.ToUpper(strings.TrimSpace(r.Header.Get(h)))
		if len(v) == 2 && v != "XX" && v != "T1" {
			return v
		}
	}
	return ""
}

// vpnSuspected: only when an upstream CDN/proxy explicitly signals
// it. Without IP intelligence this stays false — honest, not fake.
func vpnSuspected(r *http.Request) bool {
	for _, h := range []string{"X-VPN-Suspected", "CF-VPN", "X-Proxy-Suspected"} {
		if strings.EqualFold(strings.TrimSpace(r.Header.Get(h)), "1") ||
			strings.EqualFold(strings.TrimSpace(r.Header.Get(h)), "true") {
			return true
		}
	}
	return false
}

// signalRecorder throttles signal writes per user+hash in memory.
type signalRecorder struct {
	mu   sync.Mutex
	seen map[string]time.Time
}

var signalsSeen = &signalRecorder{seen: map[string]time.Time{}}

func (sr *signalRecorder) shouldRecord(key string) bool {
	sr.mu.Lock()
	defer sr.mu.Unlock()
	if len(sr.seen) > 50000 {
		// Evict only stale entries; wiping the whole map (the
		// old behaviour) let a flood reset everyone's throttle
		// and hammer user_signals writes.
		cutoff := time.Now().Add(-10 * time.Minute)
		for k, last := range sr.seen {
			if last.Before(cutoff) {
				delete(sr.seen, k)
			}
		}
	}
	if last, ok := sr.seen[key]; ok && time.Since(last) < 10*time.Minute {
		return false
	}
	sr.seen[key] = time.Now()
	return true
}

// signalEncryptionKey mirrors payoutEncryptionKey: console config
// key when set, else derived from the JWT secret, so raw signals
// are never stored plaintext. Rotating either makes old raw values
// undecryptable; hashes (matching) keep working and the UI then
// honestly reports the raw value as unavailable.
func (s *server) signalEncryptionKey() string {
	if k := s.configEncryptionKey(); k != "" {
		return k
	}
	return "novelovia-user-signal:" + s.cfg.JWTSecret
}

// rawSignalKinds are the kinds whose raw value staff may inspect.
// Identity-ish kinds (email alias, pen name, payout/payment) stay
// hash-only.
func rawSignalKind(kind string) bool {
	switch kind {
	case "ip", "user_agent", "device":
		return true
	}
	return false
}

// recordSignal upserts one hashed signal for a user, plus the
// encrypted raw value for ip/user_agent/device (staff detail).
func (s *server) recordSignal(ctx context.Context, userID, kind, rawValue, country string, vpn, adblock bool) {
	if userID == "" || rawValue == "" {
		return
	}
	hash := signalHash(kind, rawValue)
	var rawEncrypted any
	if rawSignalKind(kind) {
		if enc, err := encryptPaymentSecret(s.signalEncryptionKey(), "signal:"+kind, rawValue); err == nil {
			rawEncrypted = enc
		}
	}
	_, _ = s.pool.Exec(ctx,
		`INSERT INTO user_signals
		   (user_id, signal_type, signal_hash, country, vpn_suspected,
		    adblock_suspected, raw_value_encrypted)
		 VALUES ($1,$2,$3,$4,$5,$6,$7)
		 ON CONFLICT (user_id, signal_type, signal_hash) DO UPDATE
		   SET seen_count = user_signals.seen_count + 1,
		       last_seen_at = now(),
		       raw_value_encrypted = COALESCE(EXCLUDED.raw_value_encrypted, user_signals.raw_value_encrypted),
		       country = CASE WHEN EXCLUDED.country <> ''
		                      THEN EXCLUDED.country ELSE user_signals.country END,
		       vpn_suspected = user_signals.vpn_suspected OR EXCLUDED.vpn_suspected,
		       adblock_suspected = user_signals.adblock_suspected OR EXCLUDED.adblock_suspected`,
		userID, kind, hash, country, vpn, adblock, rawEncrypted)
}

// decryptRawSignal returns "" for hash-only rows / rotated keys.
func (s *server) decryptRawSignal(kind string, encrypted *string) string {
	if encrypted == nil || *encrypted == "" || !rawSignalKind(kind) {
		return ""
	}
	plain, err := decryptPaymentSecret(s.signalEncryptionKey(), "signal:"+kind, *encrypted)
	if err != nil {
		return ""
	}
	return plain
}

// parseUserAgent extracts a human device/browser/OS summary.
// Honest best-effort from the UA string; unknown stays "Tidak
// diketahui" via empty fields the UI labels.
func parseUserAgent(ua string) (device, browser, os string) {
	// No UA stored (hash-only flag) is NOT a bot: isBotUA("")
	// is true for traffic classification, but labelling an
	// unstored device "Bot / alat otomatis" misleads staff.
	// Empty in, empty out — the UI says "tidak tersimpan".
	if strings.TrimSpace(ua) == "" {
		return "", "", ""
	}
	lower := strings.ToLower(ua)
	switch {
	case strings.Contains(lower, "iphone"):
		device, os = "iPhone", "iOS"
	case strings.Contains(lower, "ipad"):
		device, os = "iPad", "iPadOS"
	case strings.Contains(lower, "android"):
		os = "Android"
		device = "Android"
		if m := regexp.MustCompile(`(?i)android[^;]*;\s*([^;)]+)`).FindStringSubmatch(ua); m != nil {
			model := strings.TrimSpace(strings.TrimSuffix(m[1], "Build"))
			if model != "" && len(model) <= 40 {
				device = model
			}
		}
		if strings.Contains(lower, "mobile") {
			device += " (HP)"
		} else {
			device += " (tablet)"
		}
	case strings.Contains(lower, "windows"):
		device, os = "PC Windows", "Windows"
	case strings.Contains(lower, "macintosh") || strings.Contains(lower, "mac os"):
		device, os = "Mac", "macOS"
	case strings.Contains(lower, "linux"):
		device, os = "Linux", "Linux"
	case strings.Contains(lower, "cros"):
		device, os = "Chromebook", "ChromeOS"
	}
	switch {
	case strings.Contains(lower, "edg/"):
		browser = "Microsoft Edge"
	case strings.Contains(lower, "opr/") || strings.Contains(lower, "opera"):
		browser = "Opera"
	case strings.Contains(lower, "samsungbrowser"):
		browser = "Samsung Internet"
	case strings.Contains(lower, "firefox/"):
		browser = "Firefox"
	case strings.Contains(lower, "crios/") || strings.Contains(lower, "chrome/"):
		browser = "Chrome"
	case strings.Contains(lower, "safari/"):
		browser = "Safari"
	case isBotUA(ua):
		browser = "Bot / alat otomatis"
	}
	versionRe := `(?i)(?:chrome|crios|firefox|edg|opr)/([0-9]+)`
	if browser == "Safari" {
		versionRe = `(?i)version/([0-9]+)`
	}
	if m := regexp.MustCompile(versionRe).FindStringSubmatch(ua); m != nil && browser != "" {
		browser += " " + m[1]
	}
	return device, browser, os
}

// userDeviceDetail: latest staff-visible IP / UA / fingerprint for
// a user. raw_available=false means only hashes exist (flag/user
// predates encrypted raw storage, or the key rotated).
func (s *server) userDeviceDetail(ctx context.Context, userID string) map[string]any {
	out := map[string]any{"raw_available": false}
	rows, err := s.pool.Query(ctx,
		`SELECT DISTINCT ON (signal_type) signal_type, signal_hash,
		        raw_value_encrypted, country, vpn_suspected,
		        adblock_suspected, last_seen_at
		   FROM user_signals
		  WHERE user_id = $1
		    AND signal_type IN ('ip','user_agent','device')
		  ORDER BY signal_type, last_seen_at DESC`, userID)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var kind, hash, country string
		var rawEnc *string
		var vpn, adblock bool
		var lastSeen time.Time
		if err := rows.Scan(&kind, &hash, &rawEnc, &country, &vpn, &adblock, &lastSeen); err != nil {
			continue
		}
		raw := s.decryptRawSignal(kind, rawEnc)
		switch kind {
		case "ip":
			out["ip"] = raw
			out["ip_hash_prefix"] = hash[:min(12, len(hash))]
			out["country"] = country
			out["vpn_suspected"] = vpn
			out["ip_last_seen_at"] = lastSeen
		case "user_agent":
			out["user_agent"] = raw
			device, browser, osName := parseUserAgent(raw)
			out["device"] = device
			out["browser"] = browser
			out["os"] = osName
			out["adblock_suspected"] = adblock
		case "device":
			out["fingerprint"] = raw
			out["fingerprint_hash_prefix"] = hash[:min(12, len(hash))]
		}
		if raw != "" {
			out["raw_available"] = true
		}
	}
	return out
}

// staffDisplayNameSQL (alias u = users) is the name staff see for
// a flagged account: display name, then username / pen name, then
// the email local part — never a bare UUID or an empty header
// when display_name is blank-ish.
const staffDisplayNameSQL = `COALESCE(NULLIF(btrim(u.display_name), ''),
	        NULLIF(u.username::text, ''),
	        NULLIF(btrim(COALESCE(u.pen_name, '')), ''),
	        split_part(u.email::text, '@', 1))`

// relatedAccountsForEvidence resolves every user-id array in flag
// evidence to names (staff UI never shows bare UUIDs).
func (s *server) relatedAccountsForEvidence(ctx context.Context, evidence []byte, excludeUserID string) []map[string]any {
	out := []map[string]any{}
	var ev map[string]json.RawMessage
	if json.Unmarshal(evidence, &ev) != nil {
		return out
	}
	seen := map[string]bool{excludeUserID: true}
	var want []string
	for _, key := range []string{"related_user_ids", "cluster_likers", "cluster_raters", "cluster_unlockers"} {
		var ids []string
		if json.Unmarshal(ev[key], &ids) != nil {
			continue
		}
		for _, rid := range ids {
			if seen[rid] || !uuidRe.MatchString(rid) {
				continue
			}
			seen[rid] = true
			want = append(want, rid)
		}
	}
	if len(want) == 0 {
		return out
	}
	// One batched lookup (was one query per related account per
	// flag — a cluster flag could mean dozens of round trips).
	rows, err := s.pool.Query(ctx,
		`SELECT u.id::text, `+staffDisplayNameSQL+`, u.email::text
		   FROM users u WHERE u.id = ANY($1::uuid[])`, want)
	if err != nil {
		return out
	}
	defer rows.Close()
	found := map[string]map[string]any{}
	for rows.Next() {
		var id, name, email string
		if err := rows.Scan(&id, &name, &email); err != nil {
			continue
		}
		found[id] = map[string]any{"id": id, "display_name": name, "email": email}
	}
	for _, rid := range want {
		if entry, ok := found[rid]; ok {
			out = append(out, entry)
		}
	}
	return out
}

// recordRequestSignals captures IP/UA/device hashes for an
// authenticated request (throttled, async-friendly). Called from
// requireAuth via goroutine so it never slows the request.
func (s *server) recordRequestSignals(r *http.Request, u user) {
	ip := clientIP(r, trustedProxies())
	ua := r.UserAgent()
	device := strings.TrimSpace(r.Header.Get("X-Device-Fingerprint"))
	deviceID := strings.TrimSpace(r.Header.Get("X-Device-Id"))
	adblock := r.Header.Get("X-Adblock-Suspected") == "1"
	devtools := r.Header.Get("X-DevTools-Suspected") == "1"
	country := requestCountry(r)
	vpn := vpnSuspected(r)
	key := u.ID + "|" + signalHash("ip", ip) + "|" + signalHash("device", device)
	if devtools {
		// Distinct throttle key so the first DevTools signal is
		// not swallowed by the ordinary 10-minute signal throttle.
		key += "|devtools"
	}
	if !signalsSeen.shouldRecord(key) {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	s.recordSignal(ctx, u.ID, "ip", ip, country, vpn, adblock)
	if ua != "" {
		s.recordSignal(ctx, u.ID, "user_agent", ua, country, vpn, adblock)
		// Same IP *and* exact UA across accounts is a much
		// stronger cluster signal than a shared NAT IP alone.
		s.recordSignal(ctx, u.ID, "ip_ua", ip+"|"+ua, country, vpn, adblock)
	}
	if alias := normalizeEmailAlias(u.Email); alias != "" {
		s.recordSignal(ctx, u.ID, "email_alias", alias, country, false, false)
	}
	if len(device) >= 16 && len(device) <= 128 {
		s.recordSignal(ctx, u.ID, "device", device, country, vpn, adblock)
	}
	if len(deviceID) >= 16 && len(deviceID) <= 128 {
		s.recordSignal(ctx, u.ID, "device_id", deviceID, country, vpn, adblock)
	}
	// DevTools-open deterrent signal (public reading surfaces
	// only; Studio/admin exempt client-side). Evidence for admin
	// review alongside other signals — never a ban by itself.
	// Value is device-scoped so the shared-signal summary does
	// not read as one giant cluster.
	if devtools {
		value := device
		if value == "" {
			value = ua
		}
		if value != "" {
			s.recordSignal(ctx, u.ID, "devtools", value, country, vpn, adblock)
		}
	}
	// Pen-name signal: normalized display name.
	s.recordSignal(ctx, u.ID, "pen_name",
		normalizeName(u.DisplayName), country, false, false)
}

// normalizeName folds a display/pen name for duplicate detection.
func normalizeName(name string) string {
	var b strings.Builder
	for _, c := range strings.ToLower(name) {
		if (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') {
			b.WriteRune(c)
		}
	}
	return b.String()
}

// levenshtein distance (small strings only).
func levenshtein(a, b string) int {
	ra, rb := []rune(a), []rune(b)
	if len(ra) > 64 || len(rb) > 64 {
		return 99
	}
	prev := make([]int, len(rb)+1)
	for j := range prev {
		prev[j] = j
	}
	for i := 1; i <= len(ra); i++ {
		cur := make([]int, len(rb)+1)
		cur[0] = i
		for j := 1; j <= len(rb); j++ {
			cost := 1
			if ra[i-1] == rb[j-1] {
				cost = 0
			}
			cur[j] = min(cur[j-1]+1, prev[j]+1, prev[j-1]+cost)
		}
		prev = cur
	}
	return prev[len(rb)]
}

// createAbuseFlag inserts a deduped open flag (one per user+reason
// per 24h) with risk score + evidence. Returns true when created.
func createAbuseFlag(ctx context.Context, q interface {
	Exec(context.Context, string, ...any) (pgxCommandTag, error)
}, userID, reason string, score int, evidence map[string]any) bool {
	raw, _ := json.Marshal(evidence)
	tag, err := q.Exec(ctx,
		`INSERT INTO coin_abuse_flags (user_id, reason, evidence, risk_score)
		 SELECT $1, $2, $3::jsonb, $4
		  WHERE NOT EXISTS (
		    SELECT 1 FROM coin_abuse_flags
		     WHERE user_id = $1 AND reason = $2 AND status = 'open'
		       AND created_at > now() - interval '24 hours')`,
		userID, reason, string(raw), score)
	return err == nil && tag.RowsAffected() > 0
}

type pgxCommandTag interface{ RowsAffected() int64 }

// poolExec adapts pgxpool to createAbuseFlag's exec shape.
type poolExec struct{ s *server }

func (p poolExec) Exec(ctx context.Context, sql string, args ...any) (pgxCommandTag, error) {
	return p.s.pool.Exec(ctx, sql, args...)
}

// riskScoreForShared computes a 0-100 score from shared-account
// counts per signal type (device strongest, IP weakest — shared
// IPs are normal: campus, family, carrier NAT).
func riskScoreForShared(shared map[string]int) int {
	score := 0
	if n := shared["device_id"]; n >= 2 {
		score += 30 + min((n-2)*10, 30)
	}
	if n := shared["device"]; n >= 2 {
		score += 25 + min((n-2)*10, 30)
	}
	if n := shared["payout_destination"]; n >= 2 {
		score += 35
	}
	if n := shared["payment_account"]; n >= 2 {
		score += 35
	}
	if n := shared["email_alias"]; n >= 2 {
		score += 30
	}
	if n := shared["ip_ua"]; n >= 3 {
		score += 15 + min((n-3)*5, 15)
	}
	if n := shared["ip"]; n >= 3 {
		score += 10 + min((n-3)*5, 20)
	}
	if n := shared["user_agent"]; n >= 5 {
		score += 5
	}
	if shared["device"] < 2 && shared["device_id"] < 2 &&
		shared["payout_destination"] < 2 &&
		shared["payment_account"] < 2 && shared["email_alias"] < 2 &&
		score > 20 {
		score = 20
	}
	if score > 100 {
		score = 100
	}
	return score
}

// runAbuseScan executes all detectors under an advisory lock and
// returns flags created. Called by staff (POST /admin/abuse/scan,
// audit-logged by the handler) and by the scheduled monitor
// (startAbuseMonitor). skipped=true when another instance or a
// manual scan already holds the lock: flag creation dedups with a
// NOT EXISTS check that has no unique index behind it, so two
// overlapping scans could double-flag the same account — the lock
// is what makes scheduling this safe.
func (s *server) runAbuseScan(ctx context.Context) (created int, skipped bool, err error) {
	release, locked, err := s.tryAdvisoryLock(ctx, "novelovia-abuse-scan")
	if err != nil {
		return 0, false, err
	}
	if !locked {
		return 0, true, nil
	}
	defer release()
	created, err = s.scanAbuseDetectors(ctx)
	return created, false, err
}

// scanAbuseDetectors is the detector pass itself; callers hold the
// abuse-scan advisory lock (runAbuseScan).
func (s *server) scanAbuseDetectors(ctx context.Context) (int, error) {
	created := 0
	// Purge old access events (privacy retention).
	_, _ = s.pool.Exec(ctx,
		`DELETE FROM chapter_access_events
		  WHERE created_at < now() - interval '7 days'`)

	// 1. Shared signals: device/payout/payment/ip multi-account.
	rows, err := s.pool.Query(ctx,
		`SELECT signal_type, signal_hash,
		        array_agg(DISTINCT user_id::text) AS users
		   FROM user_signals
		  WHERE last_seen_at > now() - interval '30 days'
		    AND signal_type IN ('device','device_id','payout_destination',
		                        'payment_account','ip','user_agent',
		                        'ip_ua','email_alias')
		  GROUP BY signal_type, signal_hash
		 HAVING COUNT(DISTINCT user_id) >= 2`)
	if err != nil {
		return created, err
	}
	type sharedGroup struct {
		kind  string
		hash  string
		users []string
	}
	groups := []sharedGroup{}
	for rows.Next() {
		var g sharedGroup
		if err := rows.Scan(&g.kind, &g.hash, &g.users); err != nil {
			rows.Close()
			return created, err
		}
		groups = append(groups, g)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return created, err
	}
	// Aggregate per user across groups.
	perUser := map[string]map[string]int{}
	perUserRelated := map[string]map[string]bool{}
	for _, g := range groups {
		threshold := 2
		if g.kind == "ip" || g.kind == "ip_ua" {
			threshold = 3
		}
		if g.kind == "user_agent" {
			threshold = 5
		}
		if len(g.users) < threshold {
			continue
		}
		for _, uid := range g.users {
			if perUser[uid] == nil {
				perUser[uid] = map[string]int{}
				perUserRelated[uid] = map[string]bool{}
			}
			if len(g.users) > perUser[uid][g.kind] {
				perUser[uid][g.kind] = len(g.users)
			}
			for _, other := range g.users {
				if other != uid {
					perUserRelated[uid][other] = true
				}
			}
		}
	}
	for uid, shared := range perUser {
		score := riskScoreForShared(shared)
		if score < 25 {
			continue
		}
		reason := "multi_account"
		if shared["device"] >= 2 || shared["device_id"] >= 2 {
			reason = "device_sharing"
		}
		if shared["payout_destination"] >= 2 || shared["payment_account"] >= 2 ||
			shared["email_alias"] >= 2 {
			reason = "identity_match"
		}
		related := []string{}
		for id := range perUserRelated[uid] {
			related = append(related, id)
		}
		sort.Strings(related)
		if len(related) > 20 {
			related = related[:20]
		}
		if createAbuseFlag(ctx, poolExec{s}, uid, reason, score, map[string]any{
			"shared_signals": shared, "related_user_ids": related,
			"detector": "shared_signals",
		}) {
			created++
		}
	}

	// 2. Similar pen names among accounts sharing a device/IP.
	created += s.scanSimilarNames(ctx)

	// 3. Referral farming: referrer whose referees share signals
	// with the referrer, or many rewarded referrals quickly.
	created += s.scanReferralFarming(ctx)

	// 4. Behavior: maxing free-coin rewards daily for many days
	// (check-in + reading cap) — farming pattern, weak alone.
	created += s.scanRewardFarming(ctx)

	// 5. Scraper/bot chapter access patterns (per IP), then the
	// per-account sequence/bot-UA view of the same events.
	created += s.scanScrapers(ctx)
	created += s.scanChapterSequence(ctx)

	// 6. Impossible reading speed / parallel rewarded sessions.
	created += s.scanImpossibleReading(ctx)

	// 7. Like + rating manipulation (burst likers, new-account
	// like/read bursts on one novel, self-like clusters,
	// shared-signal contract/studio ratings).
	created += s.scanLikeManipulation(ctx)
	created += s.scanRatingManipulation(ctx)

	// 8. Coin-farming chains (nuyul): check-in/event/unlock
	// clusters on one device, referral velocity/bursts.
	created += s.scanCoinFarming(ctx)

	// 9. Account-creation bursts sharing one device/IP.
	created += s.scanAccountClusters(ctx)

	created += s.scanTuyulClusters(ctx)

	// 9b. Anti-tuba: audience/income dominated by other creators
	// + reciprocal reading pairs (abuse_reciprocal.go). Flag
	// with ratio evidence only — staff decide, never auto-ban.
	created += s.scanReciprocalReading(ctx)

	// 10. Plagiarism similarity between chapters of different authors
	// (opens review cases, plagiarism.go). Runs under the scan lock:
	// if the plagiarism monitor/manual scan is already doing this
	// pass, skip it here instead of racing its flag creation.
	if release, locked, err := s.tryAdvisoryLock(ctx, "novelovia-plagiarism-scan"); err == nil && locked {
		plagCases, plagFlags := s.scanPlagiarism(ctx)
		created += plagCases + plagFlags
		release()
	}

	return created, nil
}

func (s *server) scanSimilarNames(ctx context.Context) int {
	rows, err := s.pool.Query(ctx,
		`SELECT DISTINCT a.user_id::text, b.user_id::text,
		        ua.display_name, ub.display_name
		   FROM user_signals a
		   JOIN user_signals b
		     ON a.signal_type = b.signal_type
		    AND a.signal_hash = b.signal_hash
		    AND a.user_id < b.user_id
		   JOIN users ua ON ua.id = a.user_id
		   JOIN users ub ON ub.id = b.user_id
		  WHERE a.signal_type = 'device'
		    AND a.last_seen_at > now() - interval '30 days'
		  LIMIT 500`)
	if err != nil {
		return 0
	}
	defer rows.Close()
	created := 0
	seen := map[string]bool{}
	for rows.Next() {
		var aID, bID, aName, bName string
		if err := rows.Scan(&aID, &bID, &aName, &bName); err != nil {
			continue
		}
		na, nb := normalizeName(aName), normalizeName(bName)
		if len(na) < 4 || len(nb) < 4 {
			continue
		}
		dist := levenshtein(na, nb)
		if dist > 2 {
			continue
		}
		for _, pair := range [][2]string{{aID, bID}, {bID, aID}} {
			if seen[pair[0]] {
				continue
			}
			seen[pair[0]] = true
			if createAbuseFlag(ctx, poolExec{s}, pair[0], "identity_match", 45,
				map[string]any{
					"detector": "similar_pen_name", "name_distance": dist,
					"related_user_ids": []string{pair[1]},
				}) {
				created++
			}
		}
	}
	return created
}

func (s *server) scanReferralFarming(ctx context.Context) int {
	// Referees sharing device/IP with their referrer.
	rows, err := s.pool.Query(ctx,
		`SELECT r.referrer_id::text, COUNT(DISTINCT r.referee_id)
		   FROM referrals r
		   JOIN user_signals a ON a.user_id = r.referrer_id
		   JOIN user_signals b ON b.user_id = r.referee_id
		     AND a.signal_type = b.signal_type
		     AND a.signal_hash = b.signal_hash
		  WHERE a.signal_type IN ('device','device_id')
		  GROUP BY r.referrer_id
		 HAVING COUNT(DISTINCT r.referee_id) >= 2`)
	if err != nil {
		return 0
	}
	defer rows.Close()
	created := 0
	for rows.Next() {
		var referrerID string
		var n int
		if err := rows.Scan(&referrerID, &n); err != nil {
			continue
		}
		if createAbuseFlag(ctx, poolExec{s}, referrerID, "referral_farming",
			min(40+n*10, 90), map[string]any{
				"detector": "referral_shared_signal", "referees_sharing": n,
			}) {
			created++
		}
	}
	return created
}

func (s *server) scanRewardFarming(ctx context.Context) int {
	// >= 7 distinct days in last 14 with both check-in and read
	// rewards at/near cap: systematic farming pattern.
	rates := s.loadCoinRates(ctx)
	threshold := int64(rates.ReadingDailyCapCoins) * 8 / 10
	if threshold <= 0 {
		return 0
	}
	rows, err := s.pool.Query(ctx,
		`SELECT user_id::text, COUNT(*) FROM (
		   SELECT user_id, created_at::date AS d
		     FROM coin_ledger
		    WHERE kind = 'read_reward'
		      AND created_at > now() - interval '14 days'
		    GROUP BY user_id, created_at::date
		   HAVING SUM(amount) >= $1
		 ) days GROUP BY user_id HAVING COUNT(*) >= 7`, threshold)
	if err != nil {
		return 0
	}
	defer rows.Close()
	created := 0
	for rows.Next() {
		var uid string
		var days int
		if err := rows.Scan(&uid, &days); err != nil {
			continue
		}
		if createAbuseFlag(ctx, poolExec{s}, uid, "behavior", 35,
			map[string]any{
				"detector": "reading_cap_farming", "days_at_cap": days,
			}) {
			created++
		}
	}
	return created
}

func (s *server) scanScrapers(ctx context.Context) int {
	// Mass chapter access per IP in the last hour. Thresholds are
	// set far above normal reading — binge + infinite-scroll
	// prefetch (excluded here), several tabs, a shared household
	// NAT — and a throttle needs corroboration: >=120 distinct
	// chapters/hour outright, or >=60 with a mostly-bot UA. The
	// old >=30/hour rule throttled normal readers for 24h.
	rows, err := s.pool.Query(ctx,
		`SELECT ip_hash,
		        COUNT(DISTINCT (novel_slug, chapter_number)) AS chapters,
		        COUNT(*) AS hits,
		        COUNT(*) FILTER (WHERE ua_bot) AS bot_hits,
		        array_agg(DISTINCT user_id::text)
		          FILTER (WHERE user_id IS NOT NULL) AS users
		   FROM chapter_access_events
		  WHERE created_at > now() - interval '1 hour'
		    AND NOT prefetch
		  GROUP BY ip_hash
		 HAVING COUNT(DISTINCT (novel_slug, chapter_number)) >= 120
		     OR (COUNT(DISTINCT (novel_slug, chapter_number)) >= 60
		         AND COUNT(*) FILTER (WHERE ua_bot) * 2 >= COUNT(*))`)
	if err != nil {
		return 0
	}
	defer rows.Close()
	created := 0
	for rows.Next() {
		var ipHash string
		var chapters, hits, botHits int
		var users []string
		if err := rows.Scan(&ipHash, &chapters, &hits, &botHits, &users); err != nil {
			continue
		}
		score := 50
		if botHits > 0 {
			score += 25
		}
		if chapters >= 200 {
			score += 20
		}
		if score > 100 {
			score = 100
		}
		evidence := map[string]any{
			"detector": "chapter_access_velocity", "ip_hash": ipHash,
			"distinct_chapters_1h": chapters, "hits_1h": hits,
			"bot_ua_hits": botHits,
		}
		if len(users) == 0 {
			// Anonymous scraper: throttle the IP hash for 2h
			// (no account to flag; a shared IP must not punish
			// the household for a day). Authenticated non-bot
			// readers are exempt from IP-only auto-throttles in
			// throttledFor, so this only stops the anonymous
			// mass-fetch itself.
			_, _ = s.pool.Exec(ctx,
				`INSERT INTO abuse_throttles
				   (signal_type, signal_hash, reason, expires_at)
				 VALUES ('ip', $1, 'scraper_velocity', now() + interval '2 hours')
				 ON CONFLICT (signal_type, signal_hash) DO UPDATE
				   SET expires_at = EXCLUDED.expires_at`,
				ipHash)
			created++
			continue
		}
		for _, uid := range users {
			if createAbuseFlag(ctx, poolExec{s}, uid, "scraper_bot", score, evidence) {
				created++
			}
		}
	}
	return created
}

// --- Behaviour detectors (000053) ----------------------------------------
//
// Every detector below only creates a review flag with evidence.
// Nothing here bans, suspends, throttles an account, or touches a
// balance: staff decide from the queue (abuseFlagAction), per
// Maulana's flow — system presents evidence, admin decides.
// Thresholds are deliberately conservative for a small platform:
// a flag is cheap to dismiss, a false accusation is not. All
// windows are rolling; createAbuseFlag dedupes one open flag per
// user+reason per 24h so a script cannot flood the queue.

// scanChapterSequence is the per-account view of chapter access:
// fast sequential chapter walking (scraper order), high distinct-
// chapter velocity from one account (rotating IPs evade the
// per-IP scan), and authenticated bot user-agents.
func (s *server) scanChapterSequence(ctx context.Context) int {
	created := 0
	// Sequential walk: >=20 distinct chapters in 6h, median gap
	// <=4s, most steps chapter n -> n+1. Prefetch hits and repeat
	// opens of the same chapter are collapsed away first, so
	// infinite scroll / re-opening / several tabs cannot fake a
	// script's page-turning; a human cannot read 20 chapters at
	// a 4-second median. Flag only, never a throttle.
	rows, err := s.pool.Query(ctx,
		`WITH dedup AS (
		   SELECT user_id, novel_slug, chapter_number,
		          MIN(created_at) AS created_at
		     FROM chapter_access_events
		    WHERE user_id IS NOT NULL AND NOT prefetch
		      AND created_at > now() - interval '6 hours'
		    GROUP BY user_id, novel_slug, chapter_number
		 ), ev AS (
		   SELECT user_id, novel_slug, chapter_number, created_at,
		          LAG(created_at) OVER w AS prev_at,
		          LAG(novel_slug) OVER w AS prev_slug,
		          LAG(chapter_number) OVER w AS prev_num
		     FROM dedup
		    WINDOW w AS (PARTITION BY user_id ORDER BY created_at)
		 )
		 SELECT user_id::text, COUNT(*),
		        percentile_cont(0.5) WITHIN GROUP
		          (ORDER BY EXTRACT(EPOCH FROM (created_at - prev_at))),
		        COUNT(*) FILTER (WHERE novel_slug = prev_slug
		                           AND chapter_number = prev_num + 1),
		        COUNT(DISTINCT (novel_slug, chapter_number))
		   FROM ev WHERE prev_at IS NOT NULL
		  GROUP BY user_id
		 HAVING COUNT(*) >= 20
		    AND percentile_cont(0.5) WITHIN GROUP
		          (ORDER BY EXTRACT(EPOCH FROM (created_at - prev_at))) <= 4
		    AND COUNT(*) FILTER (WHERE novel_slug = prev_slug
		                           AND chapter_number = prev_num + 1)::float
		        / COUNT(*) >= 0.7`)
	if err == nil {
		for rows.Next() {
			var uid string
			var accesses, sequential, distinct int
			var medianGap float64
			if err := rows.Scan(&uid, &accesses, &medianGap, &sequential, &distinct); err != nil {
				continue
			}
			if createAbuseFlag(ctx, poolExec{s}, uid, "scraper_bot", 70, map[string]any{
				"detector": "chapter_sequence", "accesses_6h": accesses,
				"median_gap_seconds": medianGap, "sequential_steps": sequential,
				"distinct_chapters": distinct,
			}) {
				created++
			}
		}
		rows.Close()
	}
	// Per-account velocity in the last hour (any order).
	rows, err = s.pool.Query(ctx,
		`SELECT user_id::text,
		        COUNT(DISTINCT (novel_slug, chapter_number)),
		        COUNT(*) FILTER (WHERE ua_bot), COUNT(*)
		   FROM chapter_access_events
		  WHERE user_id IS NOT NULL AND NOT prefetch
		    AND created_at > now() - interval '1 hour'
		  GROUP BY user_id
		 HAVING COUNT(DISTINCT (novel_slug, chapter_number)) >= 80
		     OR (COUNT(DISTINCT (novel_slug, chapter_number)) >= 40
		         AND COUNT(*) FILTER (WHERE ua_bot) * 2 >= COUNT(*))`)
	if err == nil {
		for rows.Next() {
			var uid string
			var distinct, botHits, hits int
			if err := rows.Scan(&uid, &distinct, &botHits, &hits); err != nil {
				continue
			}
			score := 60
			if botHits > 0 {
				score += 20
			}
			if createAbuseFlag(ctx, poolExec{s}, uid, "scraper_bot", min(score, 95),
				map[string]any{
					"detector":             "account_chapter_velocity",
					"distinct_chapters_1h": distinct, "hits_1h": hits,
					"bot_ua_hits": botHits,
				}) {
				created++
			}
		}
		rows.Close()
	}
	// Authenticated bot UA: an account whose chapter reads mostly
	// arrive with an automation user-agent. Weak alone (a legit
	// API client looks like this), hence bot_activity, not a ban.
	rows, err = s.pool.Query(ctx,
		`SELECT user_id::text, COUNT(*) FILTER (WHERE ua_bot), COUNT(*)
		   FROM chapter_access_events
		  WHERE user_id IS NOT NULL AND NOT prefetch
		    AND created_at > now() - interval '24 hours'
		  GROUP BY user_id
		 HAVING COUNT(*) FILTER (WHERE ua_bot) >= 10
		    AND COUNT(*) FILTER (WHERE ua_bot)::float / COUNT(*) >= 0.5`)
	if err == nil {
		for rows.Next() {
			var uid string
			var botHits, hits int
			if err := rows.Scan(&uid, &botHits, &hits); err != nil {
				continue
			}
			if createAbuseFlag(ctx, poolExec{s}, uid, "bot_activity", 55,
				map[string]any{
					"detector": "bot_user_agent", "bot_ua_hits_24h": botHits,
					"hits_24h": hits,
				}) {
				created++
			}
		}
		rows.Close()
	}
	return created
}

// scanImpossibleReading: rewarded reading sessions completed at
// speeds no human sustains, and parallel rewarded sessions (one
// account "reading" several chapters at once). The reward gate
// itself allows ~1000wpm on a 1,000-word chapter (60s floor), so
// this detector is the review layer above that floor.
func (s *server) scanImpossibleReading(ctx context.Context) int {
	created := 0
	type evidence struct {
		fastSessions int
		maxWPM       float64
		parallel     int
	}
	perUser := map[string]*evidence{}
	rows, err := s.pool.Query(ctx,
		`SELECT user_id, fast_sessions, max_wpm FROM (
		   SELECT rs.user_id::text AS user_id,
		          COUNT(*) FILTER (
		            WHERE c.word_count >= 500
		              AND EXTRACT(EPOCH FROM (rs.rewarded_at - rs.started_at)) > 0
		              AND c.word_count * 60.0 /
		                  EXTRACT(EPOCH FROM (rs.rewarded_at - rs.started_at)) > 700
		          ) AS fast_sessions,
		          COALESCE(MAX(c.word_count * 60.0 / NULLIF(
		            EXTRACT(EPOCH FROM (rs.rewarded_at - rs.started_at)), 0)), 0)
		            AS max_wpm
		     FROM reading_sessions rs
		     JOIN chapters c ON c.id = rs.chapter_id
		    WHERE rs.rewarded_at > now() - interval '7 days'
		      AND c.word_count > 0
		    GROUP BY rs.user_id
		 ) t WHERE fast_sessions >= 3`)
	if err == nil {
		for rows.Next() {
			var uid string
			var fast int
			var maxWPM float64
			if err := rows.Scan(&uid, &fast, &maxWPM); err != nil {
				continue
			}
			perUser[uid] = &evidence{fastSessions: fast, maxWPM: maxWPM}
		}
		rows.Close()
	}
	rows, err = s.pool.Query(ctx,
		`SELECT a.user_id::text, COUNT(*)
		   FROM reading_sessions a
		   JOIN reading_sessions b
		     ON b.user_id = a.user_id AND b.id > a.id
		    AND b.chapter_id <> a.chapter_id
		    AND b.rewarded_at IS NOT NULL
		    AND b.started_at < a.rewarded_at
		    AND a.started_at < b.rewarded_at
		  WHERE a.rewarded_at > now() - interval '7 days'
		  GROUP BY a.user_id
		 HAVING COUNT(*) >= 3`)
	if err == nil {
		for rows.Next() {
			var uid string
			var pairs int
			if err := rows.Scan(&uid, &pairs); err != nil {
				continue
			}
			if perUser[uid] == nil {
				perUser[uid] = &evidence{}
			}
			perUser[uid].parallel = pairs
		}
		rows.Close()
	}
	for uid, ev := range perUser {
		score := 50
		if ev.fastSessions >= 5 || ev.parallel >= 5 {
			score = 70
		}
		if ev.maxWPM > 1500 {
			score += 15
		}
		if createAbuseFlag(ctx, poolExec{s}, uid, "impossible_reading",
			min(score, 95), map[string]any{
				"detector":         "rewarded_reading_speed",
				"fast_sessions_7d": ev.fastSessions, "max_wpm": int(ev.maxWPM),
				"parallel_session_pairs_7d": ev.parallel,
			}) {
			created++
		}
	}
	return created
}

// scanLikeManipulation: burst likers, one novel collecting a
// burst of likes mostly from brand-new accounts, and likers who
// share a device/mailbox/IP+UA signal with the novel's author
// (self-like farm). The beneficiary author is flagged for the
// novel-level patterns, with liker ids as evidence — flagging
// every liker would flood the queue and accuse possibly-real
// new readers.
func (s *server) scanLikeManipulation(ctx context.Context) int {
	created := 0
	rows, err := s.pool.Query(ctx,
		`SELECT user_id, likes_1h, likes_24h, account_age_days FROM (
		   SELECT l.user_id::text AS user_id,
		          COUNT(*) FILTER (WHERE l.created_at > now() - interval '1 hour')
		            AS likes_1h,
		          COUNT(*) AS likes_24h,
		          EXTRACT(EPOCH FROM (now() - u.created_at)) / 86400
		            AS account_age_days
		     FROM novel_likes l JOIN users u ON u.id = l.user_id
		    WHERE l.created_at > now() - interval '24 hours'
		    GROUP BY l.user_id, u.created_at
		 ) t WHERE likes_1h >= 25 OR likes_24h >= 60`)
	if err == nil {
		for rows.Next() {
			var uid string
			var h1, d1 int
			var ageDays float64
			if err := rows.Scan(&uid, &h1, &d1, &ageDays); err != nil {
				continue
			}
			score := 55
			if ageDays < 7 {
				score += 20
			}
			if createAbuseFlag(ctx, poolExec{s}, uid, "like_manipulation",
				min(score, 95), map[string]any{
					"detector": "like_burst", "likes_1h": h1, "likes_24h": d1,
					"account_age_days": int(ageDays),
				}) {
				created++
			}
		}
		rows.Close()
	}
	rows, err = s.pool.Query(ctx,
		`SELECT author_id, slug, likes_24h, new_account_likes, likers FROM (
		   SELECT n.author_id::text AS author_id, n.slug,
		          COUNT(*) AS likes_24h,
		          COUNT(*) FILTER (
		            WHERE u.created_at > l.created_at - interval '7 days')
		            AS new_account_likes,
		          (array_agg(l.user_id::text))[1:20] AS likers
		     FROM novel_likes l
		     JOIN novels n ON n.id = l.novel_id
		     JOIN users u ON u.id = l.user_id
		    WHERE l.created_at > now() - interval '24 hours'
		      AND l.user_id <> n.author_id
		    GROUP BY n.author_id, n.slug
		 ) t WHERE likes_24h >= 10
		    AND new_account_likes::float / likes_24h >= 0.7`)
	if err == nil {
		for rows.Next() {
			var authorID, slug string
			var likes, newLikes int
			var likers []string
			if err := rows.Scan(&authorID, &slug, &likes, &newLikes, &likers); err != nil {
				continue
			}
			if createAbuseFlag(ctx, poolExec{s}, authorID, "like_manipulation", 65,
				map[string]any{
					"detector":   "novel_like_burst_new_accounts",
					"novel_slug": slug, "likes_24h": likes,
					"new_account_likes": newLikes, "related_user_ids": likers,
				}) {
				created++
			}
		}
		rows.Close()
	}
	rows, err = s.pool.Query(ctx,
		`SELECT n.author_id::text, n.slug, a.signal_type,
		        COUNT(DISTINCT l.user_id)
		   FROM novel_likes l
		   JOIN novels n ON n.id = l.novel_id
		   JOIN user_signals a ON a.user_id = n.author_id
		     AND a.signal_type IN ('device', 'ip_ua', 'email_alias')
		   JOIN user_signals b ON b.user_id = l.user_id
		     AND b.signal_type = a.signal_type
		     AND b.signal_hash = a.signal_hash
		  WHERE l.user_id <> n.author_id
		    AND l.created_at > now() - interval '30 days'
		    AND a.last_seen_at > now() - interval '30 days'
		  GROUP BY n.author_id, n.slug, a.signal_type
		 HAVING COUNT(DISTINCT l.user_id) >= 3`)
	if err == nil {
		for rows.Next() {
			var authorID, slug, signalType string
			var likers int
			if err := rows.Scan(&authorID, &slug, &signalType, &likers); err != nil {
				continue
			}
			if createAbuseFlag(ctx, poolExec{s}, authorID, "like_manipulation", 80,
				map[string]any{
					"detector": "self_like_cluster", "novel_slug": slug,
					"shared_signal": signalType, "cluster_likers": likers,
				}) {
				created++
			}
		}
		rows.Close()
	}
	return created
}

// scanRatingManipulation: the displayed rating is likes/reads, so
// inflating either side moves it. Reads side: one novel gaining
// many first-reads in a day mostly from brand-new accounts.
// Marketplace side: 5-star contract/studio ratings from raters
// who share a device/mailbox/IP+UA signal with the ratee.
func (s *server) scanRatingManipulation(ctx context.Context) int {
	created := 0
	rows, err := s.pool.Query(ctx,
		`SELECT author_id, slug, reads_24h, new_account_reads, readers FROM (
		   SELECT n.author_id::text AS author_id, n.slug,
		          COUNT(*) AS reads_24h,
		          COUNT(*) FILTER (
		            WHERE u.created_at > r.created_at - interval '7 days')
		            AS new_account_reads,
		          (array_agg(r.user_id::text))[1:20] AS readers
		     FROM novel_reads r
		     JOIN novels n ON n.id = r.novel_id
		     JOIN users u ON u.id = r.user_id
		    WHERE r.created_at > now() - interval '24 hours'
		      AND r.user_id <> n.author_id
		    GROUP BY n.author_id, n.slug
		 ) t WHERE reads_24h >= 15
		    AND new_account_reads::float / reads_24h >= 0.7`)
	if err == nil {
		for rows.Next() {
			var authorID, slug string
			var reads, newReads int
			var readers []string
			if err := rows.Scan(&authorID, &slug, &reads, &newReads, &readers); err != nil {
				continue
			}
			if createAbuseFlag(ctx, poolExec{s}, authorID, "rating_manipulation", 60,
				map[string]any{
					"detector":   "novel_read_burst_new_accounts",
					"novel_slug": slug, "reads_24h": reads,
					"new_account_reads": newReads, "related_user_ids": readers,
				}) {
				created++
			}
		}
		rows.Close()
	}
	for _, table := range []string{"contract_ratings", "studio_ratings"} {
		rows, err := s.pool.Query(ctx,
			`SELECT rt.ratee_id::text, a.signal_type, COUNT(DISTINCT rt.rater_id)
			   FROM `+table+` rt
			   JOIN user_signals a ON a.user_id = rt.ratee_id
			     AND a.signal_type IN ('device', 'ip_ua', 'email_alias')
			   JOIN user_signals b ON b.user_id = rt.rater_id
			     AND b.signal_type = a.signal_type
			     AND b.signal_hash = a.signal_hash
			  WHERE rt.stars = 5
			    AND rt.created_at > now() - interval '90 days'
			  GROUP BY rt.ratee_id, a.signal_type
			 HAVING COUNT(DISTINCT rt.rater_id) >= 3`)
		if err != nil {
			continue
		}
		for rows.Next() {
			var rateeID, signalType string
			var raters int
			if err := rows.Scan(&rateeID, &signalType, &raters); err != nil {
				continue
			}
			if createAbuseFlag(ctx, poolExec{s}, rateeID, "rating_manipulation", 75,
				map[string]any{
					"detector": "shared_signal_five_star", "source": table,
					"shared_signal": signalType, "cluster_raters": raters,
				}) {
				created++
			}
		}
		rows.Close()
	}
	return created
}

// scanCoinFarming catches extraction chains, not mere sharing
// (the shared-signal scan already flags that): clusters on one
// device that actually harvest check-ins / event rewards /
// unlocks, plus referral velocity. This is the nuyul pattern:
// many accounts, one device, free coins flowing in (or unlocking
// one author's chapters so revenue-share flows back).
func (s *server) scanCoinFarming(ctx context.Context) int {
	created := 0
	// Check-in chain: >=3 accounts on one device each checking in
	// on >=3 distinct days in the last week.
	rows, err := s.pool.Query(ctx,
		`SELECT s.signal_hash, array_agg(DISTINCT s.user_id::text),
		        COUNT(DISTINCT s.user_id)
		   FROM user_signals s
		   JOIN (
		     SELECT user_id FROM coin_ledger
		      WHERE kind IN ('checkin', 'streak_bonus')
		        AND created_at > now() - interval '7 days'
		      GROUP BY user_id
		     HAVING COUNT(DISTINCT created_at::date) >= 3
		   ) active ON active.user_id = s.user_id
		  WHERE s.signal_type = 'device'
		    AND s.last_seen_at > now() - interval '30 days'
		  GROUP BY s.signal_hash
		 HAVING COUNT(DISTINCT s.user_id) >= 3`)
	if err == nil {
		for rows.Next() {
			var hash string
			var users []string
			var n int
			if err := rows.Scan(&hash, &users, &n); err != nil {
				continue
			}
			for _, uid := range users {
				if createAbuseFlag(ctx, poolExec{s}, uid, "coin_farming", 70,
					map[string]any{
						"detector":         "checkin_device_chain",
						"cluster_accounts": n, "related_user_ids": users,
					}) {
					created++
				}
			}
		}
		rows.Close()
	}
	// Event-claim chain: one event claimed by >=3 accounts on one
	// device (each account legitimately claims once; the cluster
	// is the abuse).
	rows, err = s.pool.Query(ctx,
		`SELECT c.event_id::text, array_agg(DISTINCT c.user_id::text),
		        COUNT(DISTINCT c.user_id), SUM(c.reward_coins)
		   FROM coin_event_claims c
		   JOIN user_signals s ON s.user_id = c.user_id
		     AND s.signal_type = 'device'
		  WHERE c.claimed_at > now() - interval '30 days'
		  GROUP BY c.event_id, s.signal_hash
		 HAVING COUNT(DISTINCT c.user_id) >= 3`)
	if err == nil {
		for rows.Next() {
			var eventID string
			var users []string
			var n int
			var coins int64
			if err := rows.Scan(&eventID, &users, &n, &coins); err != nil {
				continue
			}
			for _, uid := range users {
				if createAbuseFlag(ctx, poolExec{s}, uid, "coin_farming", 75,
					map[string]any{
						"detector": "event_claim_device_chain",
						"event_id": eventID, "cluster_accounts": n,
						"cluster_reward_coins": coins,
						"related_user_ids":     users,
					}) {
					created++
				}
			}
		}
		rows.Close()
	}
	// Unlock chain into one novel: >=3 unlockers sharing a device
	// with the author (alt accounts converting free coins into
	// the author's revenue share), or >=4 sharing a device with
	// each other on the same novel.
	rows, err = s.pool.Query(ctx,
		`SELECT n.author_id::text, n.slug, COUNT(DISTINCT cu.user_id),
		        COUNT(*)
		   FROM chapter_unlocks cu
		   JOIN chapters c ON c.id = cu.chapter_id
		   JOIN novels n ON n.id = c.novel_id
		   JOIN user_signals a ON a.user_id = n.author_id
		     AND a.signal_type IN ('device', 'email_alias')
		   JOIN user_signals b ON b.user_id = cu.user_id
		     AND b.signal_type = a.signal_type
		     AND b.signal_hash = a.signal_hash
		  WHERE cu.user_id <> n.author_id
		    AND cu.created_at > now() - interval '30 days'
		  GROUP BY n.author_id, n.slug
		 HAVING COUNT(DISTINCT cu.user_id) >= 3`)
	if err == nil {
		for rows.Next() {
			var authorID, slug string
			var unlockers, unlocks int
			if err := rows.Scan(&authorID, &slug, &unlockers, &unlocks); err != nil {
				continue
			}
			if createAbuseFlag(ctx, poolExec{s}, authorID, "coin_farming", 85,
				map[string]any{
					"detector": "unlock_alt_cluster", "novel_slug": slug,
					"cluster_unlockers": unlockers, "cluster_unlocks": unlocks,
				}) {
				created++
			}
		}
		rows.Close()
	}
	// Referral velocity + creation burst: many referees quickly,
	// especially referees created in a tight cluster (one person
	// registering alts in a sitting). Shared-signal referral
	// farming is covered by scanReferralFarming.
	rows, err = s.pool.Query(ctx,
		`SELECT referrer_id, referees_7d, referees_24h FROM (
		   SELECT r.referrer_id::text AS referrer_id,
		          COUNT(*) AS referees_7d,
		          COUNT(*) FILTER (
		            WHERE r.created_at > now() - interval '24 hours')
		            AS referees_24h
		     FROM referrals r
		    WHERE r.created_at > now() - interval '7 days'
		    GROUP BY r.referrer_id
		 ) t WHERE referees_7d >= 10 OR referees_24h >= 5`)
	if err == nil {
		for rows.Next() {
			var referrerID string
			var d7, d1 int
			if err := rows.Scan(&referrerID, &d7, &d1); err != nil {
				continue
			}
			if createAbuseFlag(ctx, poolExec{s}, referrerID, "referral_farming", 60,
				map[string]any{
					"detector":    "referral_velocity",
					"referees_7d": d7, "referees_24h": d1,
				}) {
				created++
			}
		}
		rows.Close()
	}
	return created
}

// scanAccountClusters: bursts of brand-new accounts sharing one
// device (or IP+UA / mailbox alias) — the registration side of
// multi-account farming, before any coins move. Sharing a device
// over months (family) is the shared-signal scan's job; creating
// 4+ accounts on it within a day is not a family pattern.
func (s *server) scanAccountClusters(ctx context.Context) int {
	created := 0
	rows, err := s.pool.Query(ctx,
		`SELECT s.signal_type, array_agg(DISTINCT s.user_id::text),
		        COUNT(DISTINCT s.user_id)
		   FROM user_signals s
		   JOIN users u ON u.id = s.user_id
		  WHERE s.signal_type IN ('device', 'ip_ua', 'email_alias')
		    AND u.created_at > now() - interval '24 hours'
		    AND s.first_seen_at > now() - interval '48 hours'
		  GROUP BY s.signal_type, s.signal_hash
		 HAVING COUNT(DISTINCT s.user_id) >= 4`)
	if err == nil {
		for rows.Next() {
			var signalType string
			var users []string
			var n int
			if err := rows.Scan(&signalType, &users, &n); err != nil {
				continue
			}
			score := 65
			if signalType == "email_alias" {
				score = 80
			}
			for _, uid := range users {
				if createAbuseFlag(ctx, poolExec{s}, uid, "account_cluster",
					score, map[string]any{
						"detector":             "account_creation_burst",
						"shared_signal":        signalType,
						"cluster_accounts_24h": n,
						"related_user_ids":     users,
					}) {
					created++
				}
			}
		}
		rows.Close()
	}
	// Burst di IP polos TIDAK ditandai: wifi kos/kantor wajar.
	return created
}

// --- Plagiarism fingerprints -------------------------------------------------

// chapterShingles returns sampled 8-word shingle hashes of a text:
// every shingle whose hash starts with 0 (1/16 sample) plus the
// first shingle, bounding storage while keeping overlap detectable.
func chapterShingles(body string) []string {
	words := strings.Fields(strings.ToLower(body))
	if len(words) < 8 {
		return nil
	}
	seen := map[string]bool{}
	out := []string{}
	for i := 0; i+8 <= len(words); i++ {
		sum := sha256.Sum256([]byte(strings.Join(words[i:i+8], " ")))
		h := hex.EncodeToString(sum[:16])
		if i > 0 && h[0] != '0' {
			continue
		}
		if !seen[h] {
			seen[h] = true
			out = append(out, h)
		}
	}
	return out
}

// fingerprintChapter (re)stores a chapter's shingle hashes.
func (s *server) fingerprintChapter(ctx context.Context, chapterID, body string) {
	shingles := chapterShingles(body)
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx,
		`DELETE FROM chapter_fingerprints WHERE chapter_id = $1`, chapterID); err != nil {
		return
	}
	if len(shingles) > 0 {
		if _, err := tx.Exec(ctx,
			`INSERT INTO chapter_fingerprints (chapter_id, shingle_hash)
			 SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING`,
			chapterID, shingles); err != nil {
			return
		}
	}
	_ = tx.Commit(ctx)
}

// scanPlagiarism compares every fingerprinted chapter pair of
// different authors and opens a plagiarism review case (+ abuse
// flag) for each pair above threshold (plagiarism.go). The LATER
// chapter is the accused one; the earlier work is evidence. Cases
// dedupe per chapter pair, so the scheduled monitor, this scan, and
// the publish hook can never double-open a pair. Returns counts of
// newly created cases and flags.
func (s *server) scanPlagiarism(ctx context.Context) (casesCreated, flagsCreated int) {
	// Backfill fingerprints for published chapters that lack them
	// (covers every publish path without hooking each one).
	if rows, err := s.pool.Query(ctx,
		`SELECT c.id::text, c.body FROM chapters c
		  WHERE c.is_published AND c.deleted_at IS NULL
		    AND NOT EXISTS (SELECT 1 FROM chapter_fingerprints f
		                     WHERE f.chapter_id = c.id)
		  LIMIT 500`); err == nil {
		type ch struct{ id, body string }
		pending := []ch{}
		for rows.Next() {
			var c ch
			if err := rows.Scan(&c.id, &c.body); err == nil {
				pending = append(pending, c)
			}
		}
		rows.Close()
		for _, c := range pending {
			s.fingerprintChapter(ctx, c.id, c.body)
		}
	}
	// Chapter pairs (different authors) sharing many shingles.
	// na/nb alias the two novels for the shared exclusion fragment;
	// direction (who is accused) is decided by chapter age below.
	rows, err := s.pool.Query(ctx,
		`WITH counts AS (
		   SELECT chapter_id, COUNT(*) AS n FROM chapter_fingerprints
		    GROUP BY chapter_id HAVING COUNT(*) >= $1
		 )
		 SELECT a.chapter_id::text, b.chapter_id::text,
		        COUNT(*) AS shared,
		        (SELECT n FROM counts WHERE chapter_id = a.chapter_id),
		        (SELECT n FROM counts WHERE chapter_id = b.chapter_id),
		        na.id::text, nb.id::text,
		        na.author_id::text, nb.author_id::text,
		        na.slug, nb.slug, ca.number, cb.number,
		        COALESCE(ca.published_at, ca.created_at),
		        COALESCE(cb.published_at, cb.created_at)
		   FROM chapter_fingerprints a
		   JOIN chapter_fingerprints b
		     ON a.shingle_hash = b.shingle_hash AND a.chapter_id < b.chapter_id
		   JOIN chapters ca ON ca.id = a.chapter_id
		   JOIN chapters cb ON cb.id = b.chapter_id
		   JOIN novels na ON na.id = ca.novel_id
		   JOIN novels nb ON nb.id = cb.novel_id
		  WHERE ca.is_published AND cb.is_published
		    AND ca.deleted_at IS NULL AND cb.deleted_at IS NULL`+
			plagiarismPairExclusions+`
		  GROUP BY a.chapter_id, b.chapter_id, na.id, nb.id,
		           na.author_id, nb.author_id, na.slug, nb.slug,
		           ca.number, cb.number,
		           ca.published_at, cb.published_at,
		           ca.created_at, cb.created_at
		 HAVING COUNT(*) >= $2
		  LIMIT 200`,
		plagiarismMinSampled, plagiarismMinSharedShingles)
	if err != nil {
		return 0, 0
	}
	defer rows.Close()
	matches := []plagiarismMatch{}
	for rows.Next() {
		var aCh, bCh, aNovel, bNovel, aAuthor, bAuthor string
		var aSlug, bSlug string
		var shared, aN, bN, aNum, bNum int
		var aAt, bAt time.Time
		if err := rows.Scan(&aCh, &bCh, &shared, &aN, &bN,
			&aNovel, &bNovel, &aAuthor, &bAuthor, &aSlug, &bSlug,
			&aNum, &bNum, &aAt, &bAt); err != nil {
			continue
		}
		similarity := float64(shared) / float64(min(aN, bN))
		if similarity < plagiarismMinSimilarity {
			continue
		}
		// Accuse the LATER chapter's author (possible copier); the
		// earlier work is evidence, not accused. Staff decide.
		m := plagiarismMatch{
			source: "auto_scan", sharedShingles: shared,
			similarity:     similarity,
			accusedNovelID: bNovel, accusedChapterID: bCh,
			accusedAuthorID: bAuthor, accusedSlug: bSlug,
			accusedNumber: bNum, accusedSampled: bN,
			sourceNovelID: aNovel, sourceChapterID: aCh,
			sourceAuthorID: aAuthor, sourceSlug: aSlug,
			sourceNumber: aNum, sourceSampled: aN,
		}
		if aAt.After(bAt) {
			m.accusedNovelID, m.sourceNovelID = aNovel, bNovel
			m.accusedChapterID, m.sourceChapterID = aCh, bCh
			m.accusedAuthorID, m.sourceAuthorID = aAuthor, bAuthor
			m.accusedSlug, m.sourceSlug = aSlug, bSlug
			m.accusedNumber, m.sourceNumber = aNum, bNum
			m.accusedSampled, m.sourceSampled = aN, bN
		}
		matches = append(matches, m)
	}
	if err := rows.Err(); err != nil {
		return 0, 0
	}
	for _, m := range matches {
		// Bodies only for above-threshold pairs (excerpt evidence),
		// never dragged through the pair aggregation.
		_ = s.pool.QueryRow(ctx,
			`SELECT body FROM chapters WHERE id = $1`,
			m.accusedChapterID).Scan(&m.accusedBody)
		_ = s.pool.QueryRow(ctx,
			`SELECT body FROM chapters WHERE id = $1`,
			m.sourceChapterID).Scan(&m.sourceBody)
		caseCreated, flagCreated := s.recordPlagiarismMatch(ctx, m)
		if caseCreated {
			casesCreated++
		}
		if flagCreated {
			flagsCreated++
		}
	}
	return casesCreated, flagsCreated
}

// --- Review queue ------------------------------------------------------------

type abuseQueueFlag struct {
	ID              string           `json:"id"`
	UserID          string           `json:"user_id"`
	DisplayName     string           `json:"display_name"`
	Email           string           `json:"email"`
	Reason          string           `json:"reason"`
	ReasonLabel     string           `json:"reason_label"`
	Explanation     string           `json:"explanation,omitempty"`
	RiskScore       int              `json:"risk_score"`
	Evidence        json.RawMessage  `json:"evidence"`
	Status          string           `json:"status"`
	CreatedAt       time.Time        `json:"created_at"`
	RelatedAccounts []map[string]any `json:"related_accounts"`
	Signals         []map[string]any `json:"signals"`
	DeviceDetail    map[string]any   `json:"device_detail"`
}

// listAbuseQueue: GET /admin/abuse/queue?status=open
func (s *server) listAbuseQueue(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionFlagsResolve) {
		return
	}
	status := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("status")))
	if status == "" {
		status = "open"
	}
	switch status {
	case "open", "reviewed", "dismissed", "confirmed", "all":
	default:
		writeError(w, http.StatusBadRequest, "invalid_query")
		return
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT f.id::text, f.user_id::text, `+staffDisplayNameSQL+`, u.email::text,
		        f.reason, f.risk_score, f.evidence, f.status, f.created_at
		   FROM coin_abuse_flags f JOIN users u ON u.id = f.user_id
		  WHERE ($1 = 'all' OR f.status = $1)
		  ORDER BY f.risk_score DESC, f.created_at DESC LIMIT 100`, status)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	flags := []abuseQueueFlag{}
	for rows.Next() {
		var f abuseQueueFlag
		if err := rows.Scan(&f.ID, &f.UserID, &f.DisplayName, &f.Email,
			&f.Reason, &f.RiskScore, &f.Evidence, &f.Status, &f.CreatedAt); err != nil {
			s.serverError(w, err)
			return
		}
		f.ReasonLabel = flagReasonLabelID(f.Reason)
		f.Explanation = flagExplanationID(f.Evidence)
		f.RelatedAccounts = []map[string]any{}
		f.Signals = []map[string]any{}
		flags = append(flags, f)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	// Enrichment deduped per account: a farming cluster puts many
	// flags on the same user, and re-querying signals/device per
	// flag made the queue (and every status-filter change) crawl
	// past the client's read deadline, so the filter looked dead.
	type enrichment struct {
		signals []map[string]any
		device  map[string]any
	}
	byUser := map[string]enrichment{}
	for i := range flags {
		e, ok := byUser[flags[i].UserID]
		if !ok {
			e = enrichment{
				signals: s.userSignalSummary(r.Context(), flags[i].UserID),
				device:  s.userDeviceDetail(r.Context(), flags[i].UserID),
			}
			byUser[flags[i].UserID] = e
		}
		flags[i].Signals = e.signals
		flags[i].DeviceDetail = e.device
		flags[i].RelatedAccounts = s.relatedAccountsForEvidence(r.Context(), flags[i].Evidence, flags[i].UserID)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"flags": flags,
		"limits": map[string]any{
			"imei_available": false,
			"note": "IMEI tidak tersedia di web; perangkat dideteksi " +
				"melalui hash sidik perangkat. VPN hanya terdeteksi bila " +
				"CDN/proxy memberi sinyal. Tanpa penyedia data IP, " +
				"tidak ada klaim deteksi VPN.",
		},
	})
}

func (s *server) userSignalSummary(ctx context.Context, userID string) []map[string]any {
	rows, err := s.pool.Query(ctx,
		`SELECT us.signal_type, us.raw_value_encrypted,
		        (SELECT COUNT(DISTINCT other.user_id) FROM user_signals other
		          WHERE other.signal_type = us.signal_type
		            AND other.signal_hash = us.signal_hash
		            AND other.user_id <> us.user_id),
		        us.country, us.vpn_suspected, us.adblock_suspected,
		        us.last_seen_at
		   FROM user_signals us WHERE us.user_id = $1
		  ORDER BY us.last_seen_at DESC LIMIT 20`, userID)
	if err != nil {
		return []map[string]any{}
	}
	defer rows.Close()
	out := []map[string]any{}
	for rows.Next() {
		var typ, country string
		var rawEnc *string
		var shared int
		var vpn, adblock bool
		var lastSeen time.Time
		if err := rows.Scan(&typ, &rawEnc, &shared, &country, &vpn, &adblock, &lastSeen); err != nil {
			continue
		}
		raw := s.decryptRawSignal(typ, rawEnc)
		entry := map[string]any{
			"type": typ, "raw_value": raw, "shared_users": shared, "country": country,
			"vpn_suspected": vpn, "adblock_suspected": adblock,
			"last_seen": lastSeen,
		}
		if typ == "user_agent" && raw != "" {
			device, browser, osName := parseUserAgent(raw)
			entry["device"], entry["browser"], entry["os"] = device, browser, osName
		}
		out = append(out, entry)
	}
	return out
}

type abuseActionBody struct {
	// dismiss | warn | confirm_hold (alias hold_rewards) |
	// release_hold | throttle | suspend_temporary |
	// ban_permanent (alias ban) | takedown_content | clawback_coins
	Action string `json:"action"`
	Reason string `json:"reason"`
	// DurationHours: throttle (default 24, max 720) and
	// suspend_temporary (required, 1..2160 = 90 days).
	DurationHours int `json:"duration_hours"`
	// Amount: clawback_coins only, coins to revoke (1..10000,
	// same cap as a manual coin adjustment).
	Amount int64 `json:"amount"`
	// TargetType/TargetID: takedown_content only —
	// "novel" + slug, or "comment" + comment UUID. The content
	// must belong to the flagged user.
	TargetType string `json:"target_type"`
	TargetID   string `json:"target_id"`
}

// abuseActionPermission maps each queue action to the granular
// staff permission it needs ON TOP of flags_resolve, following
// the existing matrix (Maulana 2026-12-15 loosened ban + coin
// adjustment to admin+super_admin, so neither is owner-only
// here; but an admin whose custom grant set lacks coin_adjust /
// suspend_user / content_moderation cannot use the queue as a
// side door around that restriction).
func abuseActionPermission(action string) (adminAction, bool) {
	switch action {
	case "reviewed", "dismiss", "warn", "confirm_hold", "release_hold", "throttle":
		return actionFlagsResolve, true
	case "suspend_temporary", "ban_permanent":
		return actionSuspendUser, true
	case "takedown_content":
		return actionContentModeration, true
	case "clawback_coins":
		return actionCoinAdjust, true
	}
	return "", false
}

// abuseFlagSelfActionAllowed: the owner (super_admin) may clear
// a flag the detectors raised on their OWN account — queue
// hygiene only (reviewed / dismiss / release_hold), audit-logged
// like every other decision, so a false-positive flag on the
// owner is not stuck forever waiting for another super_admin
// (Maulana 2026-12-16: "masa superadmin gak punya akses buat
// hilangin flag dirinya sendiri"). Punitive self-actions stay
// forbidden even for the owner (no self-ban lockout, no
// self-clawback), and a regular admin still may not act on any
// staff account, including their own flag — that goes to the
// owner.
func abuseFlagSelfActionAllowed(actorRole, action string) bool {
	if actorRole != "super_admin" {
		return false
	}
	switch action {
	case "reviewed", "dismiss", "release_hold":
		return true
	}
	return false
}

// normalizeAbuseAction folds aliases to canonical action names.
func normalizeAbuseAction(action string) string {
	switch strings.ToLower(strings.TrimSpace(action)) {
	case "hold_rewards":
		return "confirm_hold"
	case "ban":
		return "ban_permanent"
	case "suspend":
		return "suspend_temporary"
	case "clawback":
		return "clawback_coins"
	case "takedown":
		return "takedown_content"
	default:
		return strings.ToLower(strings.TrimSpace(action))
	}
}

// abuseFlagAction: POST /admin/abuse/flags/{id}/action
//
// Maulana's flow: detectors present evidence, staff decide the
// punishment. Every action is a deliberate staff call, audit-
// logged in the same transaction as its effect; no detector
// outcome auto-bans, auto-suspends, or auto-claws-back.
func (s *server) abuseFlagAction(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionFlagsResolve) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "flag_not_found")
		return
	}
	var body abuseActionBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	body.Action = normalizeAbuseAction(body.Action)
	body.Reason = strings.TrimSpace(body.Reason)
	permission, known := abuseActionPermission(body.Action)
	if !known {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if !requireStaffAction(w, u, permission) {
		return
	}
	if utf8.RuneCountInString(body.Reason) > 1000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	// Reason is mandatory (>= 3 chars) for every decision except
	// the non-punitive "reviewed" marker: dismiss/warn included,
	// so the audit log always says WHY (Maulana 2026-12-16) and
	// the UI rule matches the API rule exactly.
	if body.Action != "reviewed" && !validModerationReason(body.Reason) {
		writeError(w, http.StatusBadRequest, "moderation_reason_required")
		return
	}
	switch body.Action {
	case "throttle":
		if body.DurationHours == 0 {
			body.DurationHours = 24
		}
		if body.DurationHours < 1 || body.DurationHours > 720 {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
	case "suspend_temporary":
		if body.DurationHours < 1 || body.DurationHours > 2160 {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
	case "clawback_coins":
		if body.Amount < 1 || body.Amount > maxAdminCoinAdjust {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
	case "takedown_content":
		body.TargetType = strings.ToLower(strings.TrimSpace(body.TargetType))
		body.TargetID = strings.TrimSpace(body.TargetID)
		if (body.TargetType != "novel" && body.TargetType != "comment") ||
			body.TargetID == "" || len(body.TargetID) > 200 ||
			(body.TargetType == "comment" && !uuidRe.MatchString(body.TargetID)) {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
	}
	if body.Action == "clawback_coins" {
		s.abuseClawbackCoins(w, r, u, id, body)
		return
	}

	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var flaggedUserID, flaggedRole, flagReason, flagStatus string
	err = tx.QueryRow(ctx,
		`SELECT f.user_id::text, u.role, f.reason, f.status
		   FROM coin_abuse_flags f JOIN users u ON u.id = f.user_id
		  WHERE f.id = $1 FOR UPDATE OF f`, id).
		Scan(&flaggedUserID, &flaggedRole, &flagReason, &flagStatus)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "flag_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	// release_hold is the one action allowed on a confirmed flag:
	// staff who held rewards can release them from the same queue
	// (status dismissed ends the reward hold). Every other action
	// needs an open/reviewed flag so a decided case is not
	// silently re-punished.
	if flagStatus != "open" && flagStatus != "reviewed" &&
		!(body.Action == "release_hold" && flagStatus == "confirmed") {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	if !employeeMayTargetAccount(u.Role, flaggedRole) ||
		(flaggedUserID == u.ID &&
			!abuseFlagSelfActionAllowed(u.Role, body.Action)) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	newStatus := "reviewed"
	details := map[string]any{
		"flagged_user_id": flaggedUserID, "flag_reason": flagReason,
		"reason": body.Reason,
	}
	if flaggedUserID == u.ID {
		// Owner clearing their own flag: say so in the audit
		// log, never silently.
		details["self_action"] = true
	}
	var suspendedUntil *time.Time
	switch body.Action {
	case "reviewed":
		// Queue hygiene only: no punishment, no reason needed.
		newStatus = "reviewed"
	case "dismiss":
		newStatus = "dismissed"
	case "warn":
		// Notification + audit note are the record; the flag
		// stays reviewed (not confirmed) so a warning alone
		// never holds rewards.
		newStatus = "reviewed"
	case "confirm_hold":
		// Confirmed flags hold free-coin rewards (check-in +
		// reading) in checkin.go / coins.rewardHeld.
		newStatus = "confirmed"
	case "release_hold":
		newStatus = "dismissed"
	case "throttle":
		newStatus = "reviewed"
		details["duration_hours"] = body.DurationHours
		tag, err := tx.Exec(ctx,
			`INSERT INTO abuse_throttles
			   (signal_type, signal_hash, reason, expires_at, created_by)
			 SELECT signal_type, signal_hash, $2,
			        now() + ($4 * interval '1 hour'), $3
			   FROM user_signals
			  WHERE user_id = $1 AND signal_type IN ('ip','device')
			 ON CONFLICT (signal_type, signal_hash) DO UPDATE
			   SET expires_at = EXCLUDED.expires_at,
			       reason = EXCLUDED.reason, created_by = EXCLUDED.created_by`,
			flaggedUserID, body.Reason, u.ID, body.DurationHours)
		if err != nil {
			s.serverError(w, err)
			return
		}
		if tag.RowsAffected() == 0 {
			// No ip/device signal on record: the INSERT...SELECT
			// throttled NOTHING, yet the old code reported success
			// and closed the flag as reviewed — a silent no-op
			// staff read as "Batasi tidak bisa". Fail honestly,
			// flag stays as it was (tx rolls back).
			writeError(w, http.StatusConflict, "no_throttle_signal")
			return
		}
		details["throttled_signals"] = tag.RowsAffected()
	case "suspend_temporary", "ban_permanent":
		newStatus = "confirmed"
		if body.Action == "suspend_temporary" {
			until := time.Now().Add(time.Duration(body.DurationHours) * time.Hour)
			suspendedUntil = &until
			details["duration_hours"] = body.DurationHours
			details["suspended_until"] = until
		} else {
			details["permanent"] = true
		}
		if _, err := tx.Exec(ctx,
			`UPDATE users SET suspended_at = now(), suspended_until = $3,
			   suspend_reason = $2, updated_at = now() WHERE id = $1`,
			flaggedUserID, body.Reason, suspendedUntil); err != nil {
			s.serverError(w, err)
			return
		}
		if _, err := tx.Exec(ctx,
			`UPDATE refresh_tokens SET revoked_at = now()
			  WHERE user_id = $1 AND revoked_at IS NULL`, flaggedUserID); err != nil {
			s.serverError(w, err)
			return
		}
	case "takedown_content":
		newStatus = "confirmed"
		details["target_type"] = body.TargetType
		details["target_id"] = body.TargetID
		if !s.abuseTakedownContent(w, ctx, tx, flaggedUserID, body) {
			return
		}
	}
	// resolved_at only for terminal decisions (dismissed /
	// confirmed); reviewed/warn/throttle keep the case open for
	// the next decision instead of stamping it resolved.
	if _, err := tx.Exec(ctx,
		`UPDATE coin_abuse_flags SET status = $2,
		   resolved_at = CASE WHEN $2 IN ('dismissed','confirmed')
		                      THEN now() ELSE NULL END,
		   reviewed_by = $3 WHERE id = $1`, id, newStatus, u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	details["new_status"] = newStatus
	// Audit action names keep the legacy "ban" spelling so
	// existing audit-log filters/history stay continuous.
	auditAction := body.Action
	if auditAction == "ban_permanent" {
		auditAction = "ban"
	}
	if err := auditAdminTx(ctx, tx, u.ID, "abuse_flag."+auditAction,
		"coin_abuse_flag", id, details); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	// User-facing notification after commit (best-effort, like
	// every notify): warning is the mandated one; takedown and
	// suspension tell the user what happened and why.
	switch body.Action {
	case "warn":
		s.notify(ctx, flaggedUserID, u.ID, "abuse_warning", "system", "",
			map[string]any{"message": body.Reason, "flag_reason": flagReason})
	case "takedown_content":
		s.notify(ctx, flaggedUserID, u.ID, "content_takedown", "system", "",
			map[string]any{"message": body.Reason,
				"target_type": body.TargetType, "target_id": body.TargetID})
	case "suspend_temporary":
		s.notify(ctx, flaggedUserID, u.ID, "account_suspended", "system", "",
			map[string]any{"message": body.Reason,
				"suspended_until": suspendedUntil})
	}
	resp := map[string]any{
		"ok": true, "action": body.Action, "status": newStatus}
	if suspendedUntil != nil {
		resp["suspended_until"] = suspendedUntil
	}
	writeJSON(w, http.StatusOK, resp)
}

// abuseTakedownContent hides one novel (slug) or comment (UUID)
// owned by the flagged user, inside the action transaction.
// Mirrors adminNovelVisibility/comment-hide semantics: prior
// visibility is stored so restore never publishes a private
// novel. Returns false after writing the error response.
func (s *server) abuseTakedownContent(w http.ResponseWriter, ctx context.Context,
	tx pgx.Tx, flaggedUserID string, body abuseActionBody) bool {
	if body.TargetType == "novel" {
		var novelID, authorID string
		var isPublic bool
		var takedownAt *time.Time
		err := tx.QueryRow(ctx,
			`SELECT id::text, author_id::text, is_public, takedown_at
			   FROM novels WHERE slug = $1 AND deleted_at IS NULL
			   FOR UPDATE`, body.TargetID).
			Scan(&novelID, &authorID, &isPublic, &takedownAt)
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, "novel_not_found")
			return false
		}
		if err != nil {
			s.serverError(w, err)
			return false
		}
		if authorID != flaggedUserID {
			writeError(w, http.StatusBadRequest, "target_mismatch")
			return false
		}
		if takedownAt == nil {
			if _, err := tx.Exec(ctx,
				`UPDATE novels SET is_public = false, takedown_at = now(),
				        takedown_was_public = $2, updated_at = now()
				  WHERE id = $1`, novelID, isPublic); err != nil {
				s.serverError(w, err)
				return false
			}
		}
		return true
	}
	var authorID string
	var hiddenAt *time.Time
	err := tx.QueryRow(ctx,
		`SELECT user_id::text, hidden_at FROM comments
		  WHERE id = $1 FOR UPDATE`, body.TargetID).
		Scan(&authorID, &hiddenAt)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "comment_not_found")
		return false
	}
	if err != nil {
		s.serverError(w, err)
		return false
	}
	if authorID != flaggedUserID {
		writeError(w, http.StatusBadRequest, "target_mismatch")
		return false
	}
	if hiddenAt == nil {
		if _, err := tx.Exec(ctx,
			`UPDATE comments SET hidden_at = now() WHERE id = $1`,
			body.TargetID); err != nil {
			s.serverError(w, err)
			return false
		}
	}
	return true
}

// abuseClawbackCoins revokes farmed coins through the ledger:
// one penalty row (kind='penalty', negative amount) via the same
// GrantCoinsTx path as a manual adjustment, so buckets and
// balance_after stay consistent. Idempotency key is bound to the
// flag: one clawback per flag, ever — a double-click or retry
// replays instead of debiting twice; a further clawback needs a
// new flag or the manual adjust endpoint, each separately
// audited. Amount above the current balance is refused (409),
// never a negative balance or silent partial debit: staff lower
// the amount deliberately. Bucket debit order is the ledger's
// penalty rule (free/reward bucket first, then paid).
func (s *server) abuseClawbackCoins(w http.ResponseWriter, r *http.Request,
	u user, flagID string, body abuseActionBody) {
	ctx := r.Context()
	tx, err := s.sqlDB.BeginTx(ctx, nil)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback() }()
	var flaggedUserID, flaggedRole, flagReason, flagStatus string
	err = tx.QueryRowContext(ctx,
		`SELECT f.user_id::text, u.role, f.reason, f.status
		   FROM coin_abuse_flags f JOIN users u ON u.id = f.user_id
		  WHERE f.id = $1 FOR UPDATE OF f`, flagID).
		Scan(&flaggedUserID, &flaggedRole, &flagReason, &flagStatus)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "flag_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if flagStatus != "open" && flagStatus != "reviewed" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	if !employeeMayTargetAccount(u.Role, flaggedRole) ||
		flaggedUserID == u.ID ||
		strings.EqualFold(flaggedUserID, coins.PlatformUserID) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	meta, _ := json.Marshal(map[string]any{
		"reason": body.Reason, "admin_id": u.ID, "flag_id": flagID,
		"flag_reason": flagReason,
	})
	balance, granted, err := coins.GrantCoinsTx(ctx, tx, coins.Grant{
		UserID:         flaggedUserID,
		Amount:         -body.Amount,
		Kind:           coins.KindPenalty,
		IdempotencyKey: "abuse-clawback:" + flagID,
		RefType:        "coin_abuse_flag",
		RefID:          flagID,
		Metadata:       string(meta),
	})
	if errors.Is(err, coins.ErrInsufficientBalance) {
		writeError(w, http.StatusConflict, "insufficient_balance")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if granted {
		if _, err := tx.ExecContext(ctx,
			`UPDATE coin_abuse_flags SET status = 'confirmed',
			   resolved_at = now(), reviewed_by = $2 WHERE id = $1`,
			flagID, u.ID); err != nil {
			s.serverError(w, err)
			return
		}
		if err := auditAdminSQLTx(ctx, tx, u.ID, "abuse_flag.clawback_coins",
			"coin_abuse_flag", flagID, map[string]any{
				"flagged_user_id": flaggedUserID, "flag_reason": flagReason,
				"reason": body.Reason, "amount": -body.Amount,
				"balance_after": balance, "new_status": "confirmed",
			}); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if err := tx.Commit(); err != nil {
		s.serverError(w, err)
		return
	}
	if granted {
		s.notify(ctx, flaggedUserID, u.ID, "coins_clawed_back", "system", "",
			map[string]any{"message": body.Reason, "amount": body.Amount,
				"balance_after": balance})
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok": true, "action": "clawback_coins", "status": "confirmed",
		"balance": balance, "granted": granted,
	})
}

// abuseScan: POST /admin/abuse/scan (admin + super_admin).
func (s *server) abuseScan(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionFlagsResolve) {
		return
	}
	// WithoutCancel: a full scan outlives the 15s request deadline;
	// it completes even if the staff client disconnects (same as
	// the plagiarism manual scan).
	ctx, cancel := context.WithTimeout(
		context.WithoutCancel(r.Context()), 15*time.Minute)
	defer cancel()
	created, skipped, err := s.runAbuseScan(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	_ = auditAdmin(r.Context(), s.pool, u.ID, "abuse.scan",
		"coin_abuse_flags", "", map[string]any{
			"flags_created": created, "skipped_locked": skipped})
	writeJSON(w, http.StatusOK, map[string]any{
		"ok": true, "flags_created": created, "skipped_locked": skipped})
}

// --- Scheduled abuse monitor -------------------------------------------------
//
// Detection must actually run, not wait for a staff click (same
// reasoning as the plagiarism monitor): a background ticker runs
// the full detector pass periodically. Detectors only create
// review flags — scheduling changes WHEN evidence is collected,
// never what happens to an account; every punishment stays a
// deliberate staff decision in the queue.
//
// Configuration (environment, read once at startup):
//   ABUSE_SCAN_INTERVAL  Go duration, default 6h, clamped to
//                        [1m, 7d]. "0"/"off"/"disabled" turns the
//                        scheduled scan off.
//   ABUSE_SCAN_DISABLED  "1"/"true"/"yes" turns it off.
// First run 5 minutes after startup (offset from the plagiarism
// monitor's 2 minutes so the two passes do not start together),
// then every interval. Advisory locks (runAbuseScan) make
// concurrent instances and manual scans safe. The monitor never
// starts without a database pool or in tests (RateLimitDisabled
// is test-only and never set from the environment).

const abuseScanInitialDelay = 5 * time.Minute

func loadAbuseMonitorSettings() plagiarismMonitorSettings {
	return loadScanMonitorSettings("ABUSE")
}

// startAbuseMonitor launches the scheduled abuse-scan goroutine.
// Called once from New(); safe to call when disabled (logs and
// returns). The goroutine lives for the process lifetime.
func (s *server) startAbuseMonitor() {
	if s == nil || s.pool == nil {
		return // New(nil, nil, ...) in tests: no database, no monitor
	}
	if s.cfg.RateLimitDisabled {
		return // tests drive scans explicitly
	}
	settings := loadAbuseMonitorSettings()
	if !settings.Enabled {
		log.Printf("akspen-rusa: abuse scheduled scan disabled " +
			"(ABUSE_SCAN_DISABLED / ABUSE_SCAN_INTERVAL=off); " +
			"manual scan still active")
		return
	}
	log.Printf("akspen-rusa: abuse scheduled scan every %s "+
		"(first run in %s)", settings.Interval, abuseScanInitialDelay)
	go func() {
		timer := time.NewTimer(abuseScanInitialDelay)
		defer timer.Stop()
		for {
			<-timer.C
			ctx, cancel := context.WithTimeout(
				context.Background(), 15*time.Minute)
			created, skipped, err := s.runAbuseScan(ctx)
			cancel()
			if err != nil {
				log.Printf("akspen-rusa: abuse scheduled scan: %v", err)
			} else if !skipped {
				log.Printf("akspen-rusa: abuse scheduled scan: "+
					"%d flags created", created)
			}
			timer.Reset(settings.Interval)
		}
	}()
}

// abuseStats: GET /admin/abuse/stats?days=30 — combined
// monitoring for the review queue: flag trend per reason per
// day, open/confirmed totals, top detectors, active throttles,
// and bot-UA chapter traffic. Staff-only (flags_resolve), read-
// only. Days bounded 1..90 (default 30).
func (s *server) abuseStats(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionFlagsResolve) {
		return
	}
	days := 30
	if raw := r.URL.Query().Get("days"); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 1 || n > 90 {
			writeError(w, http.StatusBadRequest, "invalid_query")
			return
		}
		days = n
	}
	ctx := r.Context()
	// Daily trend per reason, zero-filled by generate_series so
	// the dashboard chart has no gaps to guess at.
	rows, err := s.pool.Query(ctx,
		`SELECT d::date, f.reason, COUNT(f.id)
		   FROM generate_series(
		          (now() - ($1 || ' days')::interval)::date,
		          now()::date, interval '1 day') d
		   LEFT JOIN coin_abuse_flags f
		     ON f.created_at::date = d::date
		  GROUP BY d, f.reason
		  ORDER BY d, f.reason`, strconv.Itoa(days-1))
	if err != nil {
		s.serverError(w, err)
		return
	}
	type dayTrend struct {
		Date     string         `json:"date"`
		Total    int            `json:"total"`
		ByReason map[string]int `json:"by_reason"`
	}
	trendByDate := map[string]*dayTrend{}
	trendOrder := []string{}
	for rows.Next() {
		var date time.Time
		var reason *string
		var count int
		if err := rows.Scan(&date, &reason, &count); err != nil {
			rows.Close()
			s.serverError(w, err)
			return
		}
		key := date.Format("2006-01-02")
		day := trendByDate[key]
		if day == nil {
			day = &dayTrend{Date: key, ByReason: map[string]int{}}
			trendByDate[key] = day
			trendOrder = append(trendOrder, key)
		}
		if reason != nil && count > 0 {
			day.ByReason[*reason] = count
			day.Total += count
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	trend := []dayTrend{}
	for _, key := range trendOrder {
		trend = append(trend, *trendByDate[key])
	}
	// Totals by status + open by reason.
	byStatus := map[string]int{}
	rows, err = s.pool.Query(ctx,
		`SELECT status, COUNT(*) FROM coin_abuse_flags GROUP BY status`)
	if err == nil {
		for rows.Next() {
			var status string
			var count int
			if err := rows.Scan(&status, &count); err == nil {
				byStatus[status] = count
			}
		}
		rows.Close()
	}
	openByReason := map[string]int{}
	rows, err = s.pool.Query(ctx,
		`SELECT reason, COUNT(*) FROM coin_abuse_flags
		  WHERE status = 'open' GROUP BY reason ORDER BY COUNT(*) DESC`)
	if err == nil {
		for rows.Next() {
			var reason string
			var count int
			if err := rows.Scan(&reason, &count); err == nil {
				openByReason[reason] = count
			}
		}
		rows.Close()
	}
	// Top detectors in the window (evidence.detector).
	topDetectors := []map[string]any{}
	rows, err = s.pool.Query(ctx,
		`SELECT COALESCE(evidence->>'detector', 'unknown'), COUNT(*)
		   FROM coin_abuse_flags
		  WHERE created_at > now() - ($1 || ' days')::interval
		  GROUP BY 1 ORDER BY COUNT(*) DESC LIMIT 15`, strconv.Itoa(days))
	if err == nil {
		for rows.Next() {
			var detector string
			var count int
			if err := rows.Scan(&detector, &count); err == nil {
				topDetectors = append(topDetectors, map[string]any{
					"detector": detector, "flags": count})
			}
		}
		rows.Close()
	}
	var activeThrottles, botHits24h, chapterHits24h, sharedDevices int
	_ = s.pool.QueryRow(ctx,
		`SELECT COUNT(*) FROM abuse_throttles WHERE expires_at > now()`).
		Scan(&activeThrottles)
	_ = s.pool.QueryRow(ctx,
		`SELECT COUNT(*) FILTER (WHERE ua_bot), COUNT(*)
		   FROM chapter_access_events
		  WHERE created_at > now() - interval '24 hours'`).
		Scan(&botHits24h, &chapterHits24h)
	_ = s.pool.QueryRow(ctx,
		`SELECT COUNT(*) FROM (
		   SELECT signal_hash FROM user_signals
		    WHERE signal_type = 'device'
		      AND last_seen_at > now() - interval '30 days'
		    GROUP BY signal_hash
		   HAVING COUNT(DISTINCT user_id) >= 2) t`).
		Scan(&sharedDevices)
	writeJSON(w, http.StatusOK, map[string]any{
		"days":               days,
		"trend":              trend,
		"by_status":          byStatus,
		"open_by_reason":     openByReason,
		"top_detectors":      topDetectors,
		"active_throttles":   activeThrottles,
		"chapter_hits_24h":   chapterHits24h,
		"bot_ua_hits_24h":    botHits24h,
		"shared_devices_30d": sharedDevices,
		"monitor": func() map[string]any {
			settings := loadAbuseMonitorSettings()
			return map[string]any{
				"enabled":          settings.Enabled,
				"interval_seconds": int(settings.Interval.Seconds()),
				"initial_delay_seconds": int(
					abuseScanInitialDelay.Seconds()),
				"env": "ABUSE_SCAN_INTERVAL (default 6h, " +
					"\"off\" disables) / ABUSE_SCAN_DISABLED=1",
			}
		}(),
		"limits": map[string]any{
			"imei_available": false,
			"note": "Detektor hanya membuat tanda untuk ditinjau staff; " +
				"tidak ada penangguhan otomatis. IMEI tidak tersedia di web. " +
				"Sidik perangkat berupa hash dari klien dan dapat " +
				"dipalsukan atau diganti. VPN hanya terdeteksi bila " +
				"CDN memberi sinyal.",
		},
	})
}

// sameSiteHost compares two hosts ignoring the well-known
// api./studio./www. subdomains this platform serves from, so a
// Referer from the site itself matches the API host.
func sameSiteHost(a, b string) bool {
	strip := func(h string) string {
		h = strings.ToLower(strings.TrimSpace(h))
		if i := strings.LastIndex(h, ":"); i > 0 {
			h = h[:i]
		}
		for _, prefix := range []string{"api.", "studio.", "www."} {
			h = strings.TrimPrefix(h, prefix)
		}
		return h
	}
	return strip(a) != "" && strip(a) == strip(b)
}

// honeypotShouldPunish reports whether a hit on the hidden
// "Full export" canary may flag/throttle the caller. The route
// itself never exports anything (plain 404), but punishing
// every hit is abusable: any site can embed the URL as an
// <img>/iframe and get a visitor's IP throttled for 24h, and
// link scanners/prefetchers fetch hidden links innocently.
// Only navigation-like hits count — a crawler following the
// hidden footer link, or a script fetching the route directly:
//   - prefetch/prerender: never;
//   - Sec-Fetch-Dest other than document/empty (image, iframe,
//     script, ...): an embed, not a crawler following a link;
//   - Sec-Fetch-Site cross-site, or a Referer from another
//     site: the visitor was sent here by a third party.
func honeypotShouldPunish(r *http.Request) bool {
	if isPrefetchRequest(r) {
		return false
	}
	switch dest := strings.ToLower(strings.TrimSpace(r.Header.Get("Sec-Fetch-Dest"))); dest {
	case "", "document", "empty":
	default:
		return false
	}
	if strings.EqualFold(strings.TrimSpace(r.Header.Get("Sec-Fetch-Site")), "cross-site") {
		return false
	}
	if referer := strings.TrimSpace(r.Header.Get("Referer")); referer != "" {
		if parsed, err := url.Parse(referer); err == nil && parsed.Host != "" &&
			!sameSiteHost(parsed.Host, r.Host) {
			return false
		}
	}
	return true
}

// honeypotCatalog: GET /internal/full-catalog-export — a canary
// route no human UI links to (hidden, nofollow). A
// navigation-like hit is a strong scraper signal: flag the
// account (if any), throttle the IP hash, answer 404. Embeds,
// prefetches, and cross-site sends get the same 404 with no
// flag/throttle (honeypotShouldPunish).
func (s *server) honeypotCatalog(w http.ResponseWriter, r *http.Request) {
	if !honeypotShouldPunish(r) {
		writeError(w, http.StatusNotFound, "not_found")
		return
	}
	ip := clientIP(r, trustedProxies())
	ipHash := signalHash("ip", ip)
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	_, _ = s.pool.Exec(ctx,
		`INSERT INTO abuse_throttles
		   (signal_type, signal_hash, reason, expires_at)
		 VALUES ('ip', $1, 'honeypot', now() + interval '24 hours')
		 ON CONFLICT (signal_type, signal_hash) DO UPDATE
		   SET expires_at = EXCLUDED.expires_at`, ipHash)
	if device := strings.TrimSpace(r.Header.Get("X-Device-Fingerprint")); len(device) >= 16 && len(device) <= 128 {
		_, _ = s.pool.Exec(ctx,
			`INSERT INTO abuse_throttles
			   (signal_type, signal_hash, reason, expires_at)
			 VALUES ('device', $1, 'honeypot', now() + interval '24 hours')
			 ON CONFLICT (signal_type, signal_hash) DO UPDATE
			   SET expires_at = EXCLUDED.expires_at`,
			signalHash("device", device))
	}
	if u, ok := userFromContext(r.Context()); ok {
		createAbuseFlag(ctx, poolExec{s}, u.ID, "scraper_bot", 90,
			map[string]any{"detector": "honeypot", "ip_hash": ipHash,
				"bot_ua": isBotUA(r.UserAgent())})
	}
	writeError(w, http.StatusNotFound, "not_found")
}

// isPrefetchRequest reports a next-chapter prefetch (infinite
// scroll warming the cache), via the headers browsers/clients use
// for it. Prefetch is recorded separately and never counts as
// reading velocity in the scraper detectors.
func isPrefetchRequest(r *http.Request) bool {
	for _, h := range []string{"X-Prefetch", "Purpose", "Sec-Purpose", "X-Purpose"} {
		v := strings.ToLower(strings.TrimSpace(r.Header.Get(h)))
		if v == "1" || v == "true" || strings.Contains(v, "prefetch") {
			return true
		}
	}
	return false
}

// throttledFor reports whether this request is throttled and for
// how many more seconds (Retry-After). Fairness rules so normal
// readers are not collateral damage:
//   - a device throttle always applies (that device hit the
//     honeypot or staff throttled it);
//   - a staff-created throttle (created_by set) always applies;
//   - an AUTOMATIC ip-only throttle (scraper velocity / honeypot)
//     does not block an authenticated reader with a normal UA —
//     shared NAT / tunnel IPs must not lock out the household
//     because one anonymous scraper shared the address. Anonymous
//     and bot-UA requests stay throttled.
func (s *server) throttledFor(r *http.Request) (bool, int) {
	ipHash := signalHash("ip", clientIP(r, trustedProxies()))
	device := strings.TrimSpace(r.Header.Get("X-Device-Fingerprint"))
	deviceHash := ""
	if device != "" {
		deviceHash = signalHash("device", device)
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT signal_type, reason, created_by IS NOT NULL,
		        CEIL(EXTRACT(EPOCH FROM (expires_at - now())))::bigint
		   FROM abuse_throttles
		  WHERE expires_at > now()
		    AND ((signal_type = 'ip' AND signal_hash = $1)
		         OR (signal_type = 'device' AND signal_hash = $2))`,
		ipHash, deviceHash)
	if err != nil {
		return false, 0
	}
	defer rows.Close()
	_, loggedIn := userFromContext(r.Context())
	botUA := isBotUA(r.UserAgent())
	retry := 0
	for rows.Next() {
		var signalType, reason string
		var staffCreated bool
		var secs int64
		if err := rows.Scan(&signalType, &reason, &staffCreated, &secs); err != nil {
			continue
		}
		applies := signalType == "device" || staffCreated ||
			!loggedIn || botUA
		if applies && int(secs) > retry {
			retry = int(secs)
		}
	}
	if retry <= 0 {
		return false, 0
	}
	if retry > 86400 {
		retry = 86400
	}
	return true, retry
}

// recordChapterAccess logs a chapter-content hit for scraper
// pattern detection (hashes only, 7-day retention via scan purge).
func (s *server) recordChapterAccess(r *http.Request, userID, slug string, number int, prefetch bool) {
	ipHash := signalHash("ip", clientIP(r, trustedProxies()))
	var uid any
	if userID != "" {
		uid = userID
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	_, _ = s.pool.Exec(ctx,
		`INSERT INTO chapter_access_events
		   (user_id, ip_hash, ua_bot, novel_slug, chapter_number, prefetch)
		 VALUES ($1,$2,$3,$4,$5,$6)`,
		uid, ipHash, isBotUA(r.UserAgent()), slug, number, prefetch)
}
