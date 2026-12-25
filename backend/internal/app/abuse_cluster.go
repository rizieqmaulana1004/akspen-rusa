package app

// Deteksi akun tuyul / multi-akun satu perangkat dengan pembeda
// wifi bersama (Rizieq 2026-12-20).
//
// Aturan inti: IP sama saja BUKAN bukti nuyul. Kos, kantor, dan
// keluarga berbagi IP dengan perangkat berbeda-beda — klaster
// seperti itu skornya dibatasi rendah dan dicatat sebagai konteks
// wifi bersama. Skor hanya naik tinggi bila perangkat yang sama
// (device_id persisten per browser) dipakai banyak akun DAN ada
// perilaku terkoordinasi: pergantian akun cepat, klaim berurutan,
// gift melingkar, referral saling, baca heartbeat bersamaan.
//
// Bertingkat (keputusan Rizieq, khusus nuyul — detektor lain
// tetap bukti-untuk-admin):
//   - skor < 40        : rendah (wifi bersama/keluarga), tanpa flag.
//   - 40..84           : sedang — flag antrean + klaim campaign
//                        ditahan pending_review untuk admin.
//   - >= 85 + perangkat sama + >= 2 jenis perilaku terkoordinasi
//     + >= 3 akun      : sangat tinggi — akun tuyul di-suspend
//                        otomatis (akun tertua dikecualikan sebagai
//                        akun utama), sesi dicabut, earned dibekukan.
//                        Pengguna bisa banding (form di halaman
//                        login -> chat dukungan admin); admin bisa
//                        membatalkan + menandai wifi bersama.
// Wifi bersama beda perangkat tidak pernah mencapai tingkat
// auto-suspend karena syarat perangkat-sama tidak terpenuhi.
// Semua keputusan otomatis tercatat di flag + audit log.

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"golang.org/x/crypto/bcrypt"

	"novelovia/backend/internal/coins"
)

const (
	clusterFlagThreshold       = 40
	clusterAutoSuspendScore    = 85
	clusterAutoSuspendMinAccts = 3
	autoSuspendReasonPrefix    = "Suspend otomatis anti-nuyul: "
)

// clusterSignals adalah masukan penilaian satu klaster akun.
type clusterSignals struct {
	Accounts          int
	SameDeviceID      bool // device_id persisten sama (kuat)
	SameFingerprint   bool // fingerprint kasar sama (lemah, bisa tabrakan)
	SameIPOnly        bool // hanya IP yang sama
	DistinctDevices   int
	Switches24h       int // pergantian akun di perangkat sama / 24 jam
	RapidSwitches     int // pergantian < 5 menit antar akun berbeda
	CoordinatedClaims int // akun berbeda klaim event/check-in <= 10 menit
	CircularGifts     int // pasangan gift dua arah dalam klaster
	MutualReferrals   int // referral antar anggota klaster
	ClaimOnlyAccounts int // akun yang aktivitasnya hanya klaim/hadiah
	ParallelReading   int // pasangan sesi baca berhadiah bersamaan antar akun
	NewAccounts24h    int
}

// scoreAccountCluster menilai klaster 0..100 + alasan terbaca.
// Fungsi murni supaya aturan wifi-vs-nuyul bisa diuji langsung.
func scoreAccountCluster(in clusterSignals) (int, []string) {
	score := 0
	reasons := []string{}
	if in.Accounts < 2 {
		return 0, reasons
	}
	switch {
	case in.SameDeviceID:
		score += 20 + min((in.Accounts-2)*8, 24)
		reasons = append(reasons, "perangkat sama dipakai banyak akun")
	case in.SameFingerprint:
		score += 8
		reasons = append(reasons, "fingerprint perangkat mirip")
	case in.SameIPOnly:
		// IP bersama tanpa perangkat sama: konteks wifi
		// bersama, bukan bukti. Skor dasar 0.
		reasons = append(reasons, "IP sama, perangkat berbeda (konteks wifi bersama)")
	}
	if in.RapidSwitches >= 6 {
		score += 30
		reasons = append(reasons, "pergantian akun sangat cepat di perangkat sama")
	} else if in.RapidSwitches >= 3 {
		score += 20
		reasons = append(reasons, "pergantian akun cepat di perangkat sama")
	} else if in.Switches24h >= 5 {
		score += 10
		reasons = append(reasons, "sering berganti akun dalam sehari")
	}
	if in.CoordinatedClaims >= 5 {
		score += 35
		reasons = append(reasons, "klaim berurutan banyak akun")
	} else if in.CoordinatedClaims >= 3 {
		score += 25
		reasons = append(reasons, "klaim berurutan antar akun")
	}
	if in.CircularGifts >= 1 {
		score += 20
		reasons = append(reasons, "gift melingkar antar akun")
	}
	if in.MutualReferrals >= 1 {
		score += 20
		reasons = append(reasons, "referral antar akun klaster")
	}
	if in.ClaimOnlyAccounts >= 2 {
		score += 15
		reasons = append(reasons, "akun hanya muncul untuk klaim/hadiah")
	}
	if in.ParallelReading >= 3 {
		score += 15
		reasons = append(reasons, "sesi baca berhadiah bersamaan antar akun")
	}
	if in.NewAccounts24h >= 4 {
		score += 15
		reasons = append(reasons, "banyak akun baru dibuat berurutan")
	}
	// Pembeda wifi bersama: tanpa perangkat sama, skor dibatasi
	// di bawah ambang flag berapa pun ramai perilakunya — kos
	// yang kompak ikut event yang sama bukan nuyul. Perangkat
	// berbeda-beda memperkuat konteks itu.
	if !in.SameDeviceID {
		capScore := 35
		if in.DistinctDevices >= in.Accounts && in.Accounts >= 3 {
			capScore = 25
		}
		if score > capScore {
			score = capScore
		}
	}
	if score > 100 {
		score = 100
	}
	return score, reasons
}

// coordinatedKinds menghitung jenis perilaku terkoordinasi yang
// terbukti; auto-suspend butuh >= 2 jenis, bukan satu pola saja.
func coordinatedKinds(in clusterSignals) int {
	kinds := 0
	if in.RapidSwitches >= 3 {
		kinds++
	}
	if in.CoordinatedClaims >= 3 {
		kinds++
	}
	if in.CircularGifts >= 1 {
		kinds++
	}
	if in.MutualReferrals >= 1 {
		kinds++
	}
	if in.ParallelReading >= 3 {
		kinds++
	}
	return kinds
}

func clusterTier(score int, in clusterSignals) string {
	if score >= clusterAutoSuspendScore && in.SameDeviceID &&
		in.Accounts >= clusterAutoSuspendMinAccts && coordinatedKinds(in) >= 2 {
		return "auto_suspend"
	}
	if score >= clusterFlagThreshold {
		return "review"
	}
	return "low"
}

// recordAuthDeviceEvent mencatat login/register per perangkat
// (hash saja) untuk pola pergantian akun. Best-effort.
func (s *server) recordAuthDeviceEvent(r *http.Request, userID, kind string) {
	deviceID := strings.TrimSpace(r.Header.Get("X-Device-Id"))
	fingerprint := strings.TrimSpace(r.Header.Get("X-Device-Fingerprint"))
	ip := clientIP(r, trustedProxies())
	hashOrEmpty := func(kind, v string) string {
		if v == "" {
			return ""
		}
		return signalHash(kind, v)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_, _ = s.pool.Exec(ctx,
		`INSERT INTO auth_device_events
		   (user_id, kind, device_id_hash, fingerprint_hash, ip_hash)
		 VALUES ($1,$2,$3,$4,$5)`,
		userID, kind, hashOrEmpty("device_id", deviceID),
		hashOrEmpty("device", fingerprint), hashOrEmpty("ip", ip))
	// Sinyal device_id juga masuk user_signals supaya klaster
	// terbaca walau user belum login lagi.
	if len(deviceID) >= 16 && len(deviceID) <= 128 {
		s.recordSignal(ctx, userID, "device_id", deviceID,
			requestCountry(r), vpnSuspected(r), false)
	}
}

type accountCluster struct {
	Key        string           `json:"cluster_key"`
	Kind       string           `json:"kind"` // device_id | ip
	Accounts   []map[string]any `json:"accounts"`
	Signals    clusterSignals   `json:"-"`
	Score      int              `json:"risk_score"`
	Tier       string           `json:"tier"`
	Reasons    []string         `json:"reasons"`
	Evidence   map[string]any   `json:"evidence"`
	Review     string           `json:"review_verdict,omitempty"`
	accountIDs []string
}

// loadAccountClusters membangun klaster perangkat-sama dan
// IP-sama (30 hari) beserta metrik perilakunya. Klaster IP yang
// anggotanya sudah satu klaster perangkat tidak diduplikasi.
func (s *server) loadAccountClusters(ctx context.Context) []accountCluster {
	clusters := []accountCluster{}
	deviceMembers := map[string]bool{}
	for _, kind := range []string{"device_id", "ip"} {
		rows, err := s.pool.Query(ctx,
			`SELECT signal_hash, array_agg(DISTINCT user_id::text)
			   FROM user_signals
			  WHERE signal_type = $1
			    AND last_seen_at > now() - interval '30 days'
			  GROUP BY signal_hash
			 HAVING COUNT(DISTINCT user_id) >= 2
			  ORDER BY COUNT(DISTINCT user_id) DESC
			  LIMIT 60`, kind)
		if err != nil {
			continue
		}
		type group struct {
			hash  string
			users []string
		}
		groups := []group{}
		for rows.Next() {
			var g group
			if err := rows.Scan(&g.hash, &g.users); err == nil {
				groups = append(groups, g)
			}
		}
		rows.Close()
		for _, g := range groups {
			users := g.users
			sort.Strings(users)
			if kind == "ip" {
				// Semua anggota sudah satu perangkat: klaster
				// perangkatnya yang mewakili, IP cuma konteks.
				allDevice := true
				for _, uid := range users {
					if !deviceMembers[uid] {
						allDevice = false
						break
					}
				}
				if allDevice {
					continue
				}
			}
			c := s.buildCluster(ctx, kind, g.hash, users)
			if kind == "device_id" {
				for _, uid := range users {
					deviceMembers[uid] = true
				}
			}
			clusters = append(clusters, c)
		}
	}
	// Keputusan admin wifi bersama/aman ditempelkan.
	for i := range clusters {
		var verdict string
		var idsRaw []byte
		if err := s.pool.QueryRow(ctx,
			`SELECT verdict, account_ids FROM abuse_cluster_reviews
			  WHERE cluster_key = $1`, clusters[i].Key).Scan(&verdict, &idsRaw); err == nil {
			var reviewed []string
			_ = json.Unmarshal(idsRaw, &reviewed)
			if subsetIDs(clusters[i].accountIDs, reviewed) {
				clusters[i].Review = verdict
			}
		}
	}
	sort.Slice(clusters, func(i, j int) bool {
		return clusters[i].Score > clusters[j].Score
	})
	return clusters
}

func subsetIDs(ids, reviewed []string) bool {
	set := map[string]bool{}
	for _, id := range reviewed {
		set[id] = true
	}
	for _, id := range ids {
		if !set[id] {
			return false
		}
	}
	return len(ids) > 0
}

func (s *server) buildCluster(ctx context.Context, kind, hash string, users []string) accountCluster {
	in := clusterSignals{Accounts: len(users)}
	if kind == "device_id" {
		in.SameDeviceID = true
		in.DistinctDevices = 1
	} else {
		in.SameIPOnly = true
		_ = s.pool.QueryRow(ctx,
			`SELECT COUNT(DISTINCT signal_hash) FROM user_signals
			  WHERE signal_type = 'device_id' AND user_id = ANY($1::uuid[])
			    AND last_seen_at > now() - interval '30 days'`, users).
			Scan(&in.DistinctDevices)
		var fpShared int
		_ = s.pool.QueryRow(ctx,
			`SELECT COUNT(*) FROM (
			   SELECT signal_hash FROM user_signals
			    WHERE signal_type = 'device' AND user_id = ANY($1::uuid[])
			    GROUP BY signal_hash
			   HAVING COUNT(DISTINCT user_id) >= 2) t`, users).Scan(&fpShared)
		in.SameFingerprint = fpShared > 0 && in.DistinctDevices <= 1
	}
	// Pergantian akun di perangkat/IP ini (auth events).
	{
		col := "device_id_hash"
		if kind == "ip" {
			col = "ip_hash"
		}
		rows, err := s.pool.Query(ctx,
			`SELECT user_id::text, created_at FROM auth_device_events
			  WHERE `+col+` = $1 AND created_at > now() - interval '7 days'
			  ORDER BY created_at ASC LIMIT 500`, hash)
		if err == nil {
			var prevUser string
			var prevAt time.Time
			for rows.Next() {
				var uid string
				var at time.Time
				if err := rows.Scan(&uid, &at); err != nil {
					continue
				}
				if prevUser != "" && uid != prevUser {
					if at.After(time.Now().Add(-24 * time.Hour)) {
						in.Switches24h++
					}
					if at.Sub(prevAt) <= 5*time.Minute {
						in.RapidSwitches++
					}
				}
				prevUser, prevAt = uid, at
			}
			rows.Close()
		}
	}
	// Klaim terkoordinasi: akun berbeda klaim event sama atau
	// check-in dalam jendela 10 menit.
	in.CoordinatedClaims = s.coordinatedClaimAccounts(ctx, users)
	// Gift melingkar + referral antar anggota.
	_ = s.pool.QueryRow(ctx,
		`SELECT COUNT(*) FROM coin_ledger a
		  JOIN coin_ledger b
		    ON b.kind = 'gift_receive' AND b.user_id = ANY($1::uuid[])
		   AND b.metadata->>'from_user_id' = a.user_id::text
		   AND a.metadata->>'from_user_id' = b.user_id::text
		  WHERE a.kind = 'gift_receive' AND a.user_id = ANY($1::uuid[])
		    AND a.created_at > now() - interval '30 days'`, users).
		Scan(&in.CircularGifts)
	_ = s.pool.QueryRow(ctx,
		`SELECT COUNT(*) FROM referrals
		  WHERE referrer_id = ANY($1::uuid[])
		    AND referee_id = ANY($1::uuid[])`, users).
		Scan(&in.MutualReferrals)
	// Akun hanya-klaim: ada hadiah gratis tapi tidak pernah
	// membaca berkomentar/like/posting dalam 30 hari.
	_ = s.pool.QueryRow(ctx,
		`SELECT COUNT(*) FROM users u
		  WHERE u.id = ANY($1::uuid[])
		    AND EXISTS (SELECT 1 FROM coin_ledger l
		                 WHERE l.user_id = u.id AND l.amount > 0
		                   AND l.kind IN ('checkin','streak_bonus','event_reward','referral_reward')
		                   AND l.created_at > now() - interval '30 days')
		    AND NOT EXISTS (SELECT 1 FROM reading_sessions rs
		                     WHERE rs.user_id = u.id
		                       AND rs.created_at > now() - interval '30 days')
		    AND NOT EXISTS (SELECT 1 FROM comments c
		                     WHERE c.user_id = u.id
		                       AND c.created_at > now() - interval '30 days')
		    AND NOT EXISTS (SELECT 1 FROM posts p
		                     WHERE p.author_id = u.id
		                       AND p.created_at > now() - interval '30 days')`, users).
		Scan(&in.ClaimOnlyAccounts)
	// Baca berhadiah bersamaan antar akun klaster.
	_ = s.pool.QueryRow(ctx,
		`SELECT COUNT(*) FROM reading_sessions a
		  JOIN reading_sessions b
		    ON b.user_id = ANY($1::uuid[]) AND b.user_id <> a.user_id
		   AND b.rewarded_at IS NOT NULL
		   AND b.started_at < a.rewarded_at
		   AND a.started_at < b.rewarded_at
		  WHERE a.user_id = ANY($1::uuid[])
		    AND a.rewarded_at > now() - interval '7 days'`, users).
		Scan(&in.ParallelReading)
	_ = s.pool.QueryRow(ctx,
		`SELECT COUNT(*) FROM users
		  WHERE id = ANY($1::uuid[])
		    AND created_at > now() - interval '24 hours'`, users).
		Scan(&in.NewAccounts24h)

	score, reasons := scoreAccountCluster(in)
	accounts := []map[string]any{}
	rows, err := s.pool.Query(ctx,
		`SELECT u.id::text, `+staffDisplayNameSQL+`, u.email::text,
		        u.created_at, u.suspended_at IS NOT NULL,
		        u.auto_suspended_at IS NOT NULL,
		        u.earned_frozen_at IS NOT NULL
		   FROM users u WHERE u.id = ANY($1::uuid[])
		  ORDER BY u.created_at ASC`, users)
	if err == nil {
		for rows.Next() {
			var id, name, email string
			var created time.Time
			var suspended, autoSuspended, frozen bool
			if err := rows.Scan(&id, &name, &email, &created,
				&suspended, &autoSuspended, &frozen); err != nil {
				continue
			}
			accounts = append(accounts, map[string]any{
				"id": id, "display_name": name, "email": email,
				"created_at": created, "suspended": suspended,
				"auto_suspended": autoSuspended, "earned_frozen": frozen,
			})
		}
		rows.Close()
	}
	evidence := map[string]any{
		"detector": "tuyul_cluster", "cluster_kind": kind,
		"cluster_key": kind + ":" + hash[:min(16, len(hash))],
		"accounts":    in.Accounts, "distinct_devices": in.DistinctDevices,
		"switches_24h": in.Switches24h, "rapid_switches": in.RapidSwitches,
		"coordinated_claim_accounts": in.CoordinatedClaims,
		"circular_gifts":             in.CircularGifts,
		"mutual_referrals":           in.MutualReferrals,
		"claim_only_accounts":        in.ClaimOnlyAccounts,
		"parallel_reading_pairs":     in.ParallelReading,
		"new_accounts_24h":           in.NewAccounts24h,
		"reasons":                    reasons,
		"related_user_ids":           users,
		"shared_wifi_context":        kind == "ip" && !in.SameDeviceID,
	}
	return accountCluster{
		Key: kind + ":" + hash, Kind: kind, Accounts: accounts,
		Signals: in, Score: score, Tier: clusterTier(score, in),
		Reasons: reasons, Evidence: evidence, accountIDs: users,
	}
}

// coordinatedClaimAccounts: jumlah akun klaster terbanyak yang
// klaim event yang sama / check-in dalam jendela 10 menit.
func (s *server) coordinatedClaimAccounts(ctx context.Context, users []string) int {
	best := 0
	type claim struct {
		user string
		at   time.Time
	}
	byEvent := map[string][]claim{}
	rows, err := s.pool.Query(ctx,
		`SELECT event_id::text, user_id::text, claimed_at
		   FROM coin_event_claims
		  WHERE user_id = ANY($1::uuid[])
		    AND claimed_at > now() - interval '30 days'
		  ORDER BY claimed_at ASC LIMIT 1000`, users)
	if err == nil {
		for rows.Next() {
			var ev, uid string
			var at time.Time
			if err := rows.Scan(&ev, &uid, &at); err == nil {
				byEvent[ev] = append(byEvent[ev], claim{uid, at})
			}
		}
		rows.Close()
	}
	rows, err = s.pool.Query(ctx,
		`SELECT user_id::text, created_at FROM coin_ledger
		  WHERE user_id = ANY($1::uuid[]) AND kind IN ('checkin','streak_bonus')
		    AND created_at > now() - interval '30 days'
		  ORDER BY created_at ASC LIMIT 1000`, users)
	if err == nil {
		for rows.Next() {
			var uid string
			var at time.Time
			if err := rows.Scan(&uid, &at); err == nil {
				byEvent["checkin"] = append(byEvent["checkin"], claim{uid, at})
			}
		}
		rows.Close()
	}
	for _, claims := range byEvent {
		for i := range claims {
			seen := map[string]bool{}
			for j := i; j < len(claims) &&
				claims[j].at.Sub(claims[i].at) <= 10*time.Minute; j++ {
				seen[claims[j].user] = true
			}
			if len(seen) > best {
				best = len(seen)
			}
		}
	}
	return best
}

// scanTuyulClusters: detektor klaster dalam pemindaian anti-abuse.
// Sedang = flag; sangat tinggi = auto-suspend akun tuyul.
func (s *server) scanTuyulClusters(ctx context.Context) int {
	_, _ = s.pool.Exec(ctx,
		`DELETE FROM auth_device_events
		  WHERE created_at < now() - interval '90 days'`)
	created := 0
	for _, c := range s.loadAccountClusters(ctx) {
		if c.Review != "" || c.Tier == "low" {
			continue
		}
		if c.Tier == "auto_suspend" {
			created += s.autoSuspendCluster(ctx, c)
			continue
		}
		for _, uid := range c.accountIDs {
			if createAbuseFlag(ctx, poolExec{s}, uid, "device_sharing",
				c.Score, c.Evidence) {
				created++
			}
		}
	}
	return created
}

// autoSuspendCluster men-suspend akun tuyul (semua kecuali akun
// tertua = akun utama), mencabut sesi, membekukan earned, dan
// mencatat flag terkonfirmasi + audit untuk peninjauan admin.
func (s *server) autoSuspendCluster(ctx context.Context, c accountCluster) int {
	// Akun tertua dari daftar terurut created_at ASC.
	mainID := ""
	if len(c.Accounts) > 0 {
		mainID, _ = c.Accounts[0]["id"].(string)
	}
	reason := autoSuspendReasonPrefix +
		"klaster " + strconv.Itoa(c.Signals.Accounts) + " akun satu perangkat, " +
		strings.Join(c.Reasons, "; ") +
		". Hubungi admin lewat form banding di halaman masuk bila ini keliru (mis. perangkat/wifi bersama)."
	if len(reason) > 1000 {
		reason = reason[:1000]
	}
	created := 0
	for _, uid := range c.accountIDs {
		evidence := map[string]any{}
		for k, v := range c.Evidence {
			evidence[k] = v
		}
		evidence["tier"] = c.Tier
		evidence["main_account_id"] = mainID
		if uid == mainID {
			evidence["auto_action"] = "main_account_exempt"
			if createAbuseFlag(ctx, poolExec{s}, uid, "device_sharing",
				c.Score, evidence) {
				created++
			}
			continue
		}
		tx, err := s.pool.Begin(ctx)
		if err != nil {
			continue
		}
		tag, err := tx.Exec(ctx,
			`UPDATE users SET suspended_at = now(), suspended_until = NULL,
			        suspend_reason = $2, auto_suspended_at = now(),
			        earned_frozen_at = COALESCE(earned_frozen_at, now()),
			        updated_at = now()
			  WHERE id = $1 AND role NOT IN ('admin','super_admin')
			    AND deleted_at IS NULL
			    AND (suspended_at IS NULL OR auto_suspended_at IS NOT NULL)`,
			uid, reason)
		if err != nil || tag.RowsAffected() == 0 {
			_ = tx.Rollback(ctx)
			continue
		}
		_, _ = tx.Exec(ctx,
			`UPDATE refresh_tokens SET revoked_at = now()
			  WHERE user_id = $1 AND revoked_at IS NULL`, uid)
		evidence["auto_action"] = "auto_suspended_earned_frozen"
		raw, _ := json.Marshal(evidence)
		var flagID string
		err = tx.QueryRow(ctx,
			`INSERT INTO coin_abuse_flags
			   (user_id, reason, evidence, risk_score, status, resolved_at)
			 VALUES ($1,'device_sharing',$2::jsonb,$3,'confirmed',now())
			 RETURNING id::text`, uid, string(raw), c.Score).Scan(&flagID)
		if err != nil {
			_ = tx.Rollback(ctx)
			continue
		}
		_ = auditAdminTx(ctx, tx, coins.PlatformUserID,
			"abuse.auto_suspend", "user", uid, map[string]any{
				"cluster_key": c.Key, "risk_score": c.Score,
				"reasons": c.Reasons, "flag_id": flagID,
				"main_account_id": mainID,
			})
		if err := tx.Commit(ctx); err != nil {
			continue
		}
		created++
		s.notify(ctx, uid, coins.PlatformUserID, "account_suspended",
			"system", "", map[string]any{
				"message": reason, "auto_suspended": true,
				"appeal": "form banding di halaman masuk",
			})
	}
	return created
}

// clusterHoldForUser: klaim/gift/referral pengguna ini ditahan
// review bila ada flag klaster terbuka risiko sedang+ atau
// earned dibekukan. Wifi bersama (skor rendah, tanpa flag)
// tidak pernah ditahan.
func (s *server) clusterHoldForUser(ctx context.Context, userID string) (bool, map[string]any) {
	var frozen bool
	_ = s.pool.QueryRow(ctx,
		`SELECT earned_frozen_at IS NOT NULL FROM users WHERE id = $1`,
		userID).Scan(&frozen)
	if frozen {
		return true, map[string]any{"hold_reason": "earned_frozen"}
	}
	var score int
	var evidence []byte
	err := s.pool.QueryRow(ctx,
		`SELECT risk_score, evidence FROM coin_abuse_flags
		  WHERE user_id = $1 AND status = 'open'
		    AND evidence->>'detector' = 'tuyul_cluster'
		    AND risk_score >= $2
		  ORDER BY risk_score DESC LIMIT 1`,
		userID, clusterFlagThreshold).Scan(&score, &evidence)
	if err != nil {
		return false, nil
	}
	var ev map[string]any
	_ = json.Unmarshal(evidence, &ev)
	ev["hold_reason"] = "cluster_review"
	ev["risk_score"] = score
	return true, ev
}

// --- Dashboard admin: klaster + tandai wifi bersama/aman ---------

// listAbuseClusters: GET /admin/abuse/clusters
func (s *server) listAbuseClusters(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionFlagsResolve) {
		return
	}
	clusters := s.loadAccountClusters(r.Context())
	// Klaim campaign yang sedang ditahan review.
	pending := []map[string]any{}
	rows, err := s.pool.Query(r.Context(),
		`SELECT c.id::text, c.event_id::text, e.title_id,
		        c.user_id::text, `+staffDisplayNameSQL+`,
		        c.reward_coins, c.claimed_at, c.hold_evidence
		   FROM coin_event_claims c
		   JOIN coin_events e ON e.id = c.event_id
		   JOIN users u ON u.id = c.user_id
		  WHERE c.status = 'pending_review'
		  ORDER BY c.claimed_at DESC LIMIT 100`)
	if err == nil {
		for rows.Next() {
			var id, eventID, title, userID, name string
			var reward int
			var at time.Time
			var hold []byte
			if err := rows.Scan(&id, &eventID, &title, &userID, &name,
				&reward, &at, &hold); err != nil {
				continue
			}
			var holdMap map[string]any
			_ = json.Unmarshal(hold, &holdMap)
			pending = append(pending, map[string]any{
				"id": id, "event_id": eventID, "event_title": title,
				"user_id": userID, "display_name": name,
				"reward_coins": reward, "claimed_at": at,
				"hold_evidence": holdMap,
			})
		}
		rows.Close()
	}
	appeals := []map[string]any{}
	rows, err = s.pool.Query(r.Context(),
		`SELECT a.id::text, a.user_id::text, `+staffDisplayNameSQL+`,
		        u.email::text, a.message, a.created_at
		   FROM suspension_appeals a JOIN users u ON u.id = a.user_id
		  WHERE a.status = 'open'
		  ORDER BY a.created_at DESC LIMIT 100`)
	if err == nil {
		for rows.Next() {
			var id, userID, name, email, message string
			var at time.Time
			if err := rows.Scan(&id, &userID, &name, &email, &message, &at); err != nil {
				continue
			}
			appeals = append(appeals, map[string]any{
				"id": id, "user_id": userID, "display_name": name,
				"email": email, "message": message, "created_at": at,
			})
		}
		rows.Close()
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"clusters": clusters, "pending_claims": pending, "appeals": appeals,
		"rules": map[string]any{
			"flag_threshold":     clusterFlagThreshold,
			"auto_suspend_score": clusterAutoSuspendScore,
			"note": "IP sama saja bukan bukti nuyul (wifi bersama). " +
				"Auto-suspend hanya perangkat sama + perilaku terkoordinasi.",
		},
	})
}

type clusterReviewBody struct {
	ClusterKey string `json:"cluster_key"`
	Verdict    string `json:"verdict"` // shared_wifi | safe
	Note       string `json:"note"`
}

// reviewAbuseCluster: POST /admin/abuse/clusters/review — admin
// menandai wifi bersama/aman: klaster tidak ditandai ulang,
// auto-suspend anggota dibatalkan, earned dicairkan, flag
// klaster terbuka ditutup.
func (s *server) reviewAbuseCluster(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionFlagsResolve) {
		return
	}
	var body clusterReviewBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	body.Note = strings.TrimSpace(body.Note)
	if (body.Verdict != "shared_wifi" && body.Verdict != "safe") ||
		len(body.ClusterKey) > 200 || utf8.RuneCountInString(body.Note) < 3 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	var target *accountCluster
	for _, c := range s.loadAccountClusters(r.Context()) {
		if c.Key == body.ClusterKey {
			cc := c
			target = &cc
			break
		}
	}
	if target == nil {
		writeError(w, http.StatusNotFound, "cluster_not_found")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	idsRaw, _ := json.Marshal(target.accountIDs)
	if _, err := tx.Exec(ctx,
		`INSERT INTO abuse_cluster_reviews
		   (cluster_key, verdict, account_ids, note, reviewed_by, reviewed_at)
		 VALUES ($1,$2,$3::jsonb,$4,$5,now())
		 ON CONFLICT (cluster_key) DO UPDATE
		   SET verdict = EXCLUDED.verdict, account_ids = EXCLUDED.account_ids,
		       note = EXCLUDED.note, reviewed_by = EXCLUDED.reviewed_by,
		       reviewed_at = now()`,
		body.ClusterKey, body.Verdict, string(idsRaw), body.Note, u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	// Batalkan auto-suspend anggota (suspend manual admin tidak
	// disentuh: hanya yang auto_suspended_at terisi).
	tag, err := tx.Exec(ctx,
		`UPDATE users SET suspended_at = NULL, suspended_until = NULL,
		        suspend_reason = '', auto_suspended_at = NULL,
		        earned_frozen_at = NULL, updated_at = now()
		  WHERE id = ANY($1::uuid[]) AND auto_suspended_at IS NOT NULL`,
		target.accountIDs)
	if err != nil {
		s.serverError(w, err)
		return
	}
	unsuspended := tag.RowsAffected()
	_, _ = tx.Exec(ctx,
		`UPDATE coin_abuse_flags SET status = 'dismissed',
		        resolved_at = now(), reviewed_by = $2
		  WHERE user_id = ANY($1::uuid[]) AND status IN ('open','confirmed')
		    AND evidence->>'detector' = 'tuyul_cluster'`,
		target.accountIDs, u.ID)
	_, _ = tx.Exec(ctx,
		`UPDATE suspension_appeals SET status = 'accepted',
		        reviewed_by = $2, reviewed_at = now()
		  WHERE user_id = ANY($1::uuid[]) AND status = 'open'`,
		target.accountIDs, u.ID)
	if err := auditAdminTx(ctx, tx, u.ID, "abuse.cluster_review",
		"account_cluster", body.ClusterKey, map[string]any{
			"verdict": body.Verdict, "note": body.Note,
			"account_ids":            target.accountIDs,
			"auto_suspend_cancelled": unsuspended,
		}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok": true, "verdict": body.Verdict,
		"auto_suspend_cancelled": unsuspended,
	})
}

// decidePendingClaim: POST /admin/abuse/pending-claims/{id}/decide
// {decision: release|reject, reason} — melepas klaim yang ditahan
// (koin cair sekali, idempoten) atau menolaknya.
func (s *server) decidePendingClaim(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionFlagsResolve) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "claim_not_found")
		return
	}
	var body struct {
		Decision string `json:"decision"`
		Reason   string `json:"reason"`
	}
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	body.Reason = strings.TrimSpace(body.Reason)
	if (body.Decision != "release" && body.Decision != "reject") ||
		utf8.RuneCountInString(body.Reason) < 3 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var eventID, userID, claimPeriod string
	var reward int
	err = tx.QueryRow(ctx,
		`SELECT event_id::text, user_id::text, reward_coins, claim_period
		   FROM coin_event_claims
		  WHERE id = $1 AND status = 'pending_review' FOR UPDATE`, id).
		Scan(&eventID, &userID, &reward, &claimPeriod)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "claim_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	newStatus := "rejected"
	if body.Decision == "release" {
		newStatus = "paid"
		if _, _, err := grantCoinsTx(ctx, tx, userID, int64(reward),
			"event_reward", "event:"+eventID+":"+userID+":"+claimPeriod,
			"coin_event", eventID,
			map[string]any{"released_from_hold": true}); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if _, err := tx.Exec(ctx,
		`UPDATE coin_event_claims SET status = $2,
		        reviewed_by = $3, reviewed_at = now()
		  WHERE id = $1`, id, newStatus, u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "abuse.pending_claim_"+body.Decision,
		"coin_event_claim", id, map[string]any{
			"user_id": userID, "event_id": eventID,
			"reward_coins": reward, "reason": body.Reason,
		}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "status": newStatus})
}

// --- Banding suspend -------------------------------------------------

// suspensionAppeal: POST /auth/suspension-appeal {email, password,
// message} — pengguna tersuspend tidak bisa login, jadi banding
// diverifikasi dengan kata sandi akunnya lalu masuk chat dukungan
// admin + antrean banding. Jawaban generik untuk kredensial salah.
func (s *server) suspensionAppeal(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Email    string `json:"email"`
		Password string `json:"password"`
		Message  string `json:"message"`
	}
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	body.Email = strings.ToLower(strings.TrimSpace(body.Email))
	body.Message = strings.TrimSpace(body.Message)
	if body.Email == "" || body.Password == "" ||
		utf8.RuneCountInString(body.Message) < 10 ||
		utf8.RuneCountInString(body.Message) > 2000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	ctx := r.Context()
	var userID string
	var passwordHash *string
	var suspended bool
	err := s.pool.QueryRow(ctx,
		`SELECT id::text, password_hash, suspended_at IS NOT NULL
		   FROM users WHERE email = $1 AND deleted_at IS NULL`, body.Email).
		Scan(&userID, &passwordHash, &suspended)
	stored := dummyHash
	if err == nil && passwordHash != nil {
		stored = *passwordHash
	}
	if bcrypt.CompareHashAndPassword([]byte(stored), []byte(body.Password)) != nil ||
		err != nil || passwordHash == nil {
		writeError(w, http.StatusUnauthorized, "invalid_credentials")
		return
	}
	if !suspended {
		writeError(w, http.StatusConflict, "account_not_suspended")
		return
	}
	// Batasi banding terbuka per akun (anti-spam form publik).
	var openAppeals int
	_ = s.pool.QueryRow(ctx,
		`SELECT COUNT(*) FROM suspension_appeals
		  WHERE user_id = $1 AND status = 'open'
		    AND created_at > now() - interval '7 days'`, userID).
		Scan(&openAppeals)
	if openAppeals >= 3 {
		writeError(w, http.StatusTooManyRequests, "appeal_rate_limited")
		return
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var convID string
	if err := tx.QueryRow(ctx,
		`INSERT INTO chat_conversations (kind, participant_a)
		 VALUES ('support', $1)
		 ON CONFLICT (participant_a) WHERE kind = 'support'
		 DO UPDATE SET status = 'open'
		 RETURNING id::text`, userID).Scan(&convID); err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO chat_messages (conversation_id, sender_id, body)
		 VALUES ($1,$2,$3)`, convID, userID,
		"[Banding suspend] "+body.Message); err != nil {
		s.serverError(w, err)
		return
	}
	_, _ = tx.Exec(ctx,
		`UPDATE chat_conversations SET last_message_at = now()
		  WHERE id = $1`, convID)
	var appealID string
	if err := tx.QueryRow(ctx,
		`INSERT INTO suspension_appeals (user_id, message, conversation_id)
		 VALUES ($1,$2,$3) RETURNING id::text`,
		userID, body.Message, convID).Scan(&appealID); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"ok": true, "appeal_id": appealID,
		"message": "Banding terkirim ke admin. Admin akan meninjau dan membalas lewat chat dukungan setelah akun dibuka kembali.",
	})
}

// decideSuspensionAppeal: POST /admin/abuse/appeals/{id}/decide
// {decision: accept|reject, reason} — accept membuka suspend
// (termasuk auto-suspend) + mencairkan earned.
func (s *server) decideSuspensionAppeal(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionFlagsResolve) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "appeal_not_found")
		return
	}
	var body struct {
		Decision string `json:"decision"`
		Reason   string `json:"reason"`
	}
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	body.Reason = strings.TrimSpace(body.Reason)
	if (body.Decision != "accept" && body.Decision != "reject") ||
		utf8.RuneCountInString(body.Reason) < 3 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var userID string
	err = tx.QueryRow(ctx,
		`SELECT user_id::text FROM suspension_appeals
		  WHERE id = $1 AND status = 'open' FOR UPDATE`, id).Scan(&userID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "appeal_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	newStatus := "rejected"
	if body.Decision == "accept" {
		newStatus = "accepted"
		if _, err := tx.Exec(ctx,
			`UPDATE users SET suspended_at = NULL, suspended_until = NULL,
			        suspend_reason = '', auto_suspended_at = NULL,
			        earned_frozen_at = NULL, updated_at = now()
			  WHERE id = $1`, userID); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if _, err := tx.Exec(ctx,
		`UPDATE suspension_appeals SET status = $2,
		        reviewed_by = $3, reviewed_at = now() WHERE id = $1`,
		id, newStatus, u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "abuse.appeal_"+body.Decision,
		"suspension_appeal", id, map[string]any{
			"user_id": userID, "reason": body.Reason,
		}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "status": newStatus})
}
