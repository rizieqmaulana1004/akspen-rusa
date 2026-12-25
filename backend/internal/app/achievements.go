package app

// Achievement titles/badges/profile frames (Rizieq, 2026-12-21).
// Earned only: every metric is recomputed server-side from real
// activity (paid orders, verified reading sessions, accepted work),
// thresholds + small coin rewards are admin-dynamic JSON, and the
// unlock row + reward grant commit together exactly once.

import (
	"context"
	"encoding/json"
	"net/http"
	"sort"
	"strconv"
	"strings"
)

type achievementDef struct {
	Code       string
	Category   string // umum|pembaca|penulis|editor|translator|ilustrator|voice
	Icon       string
	NameID     string
	NameEN     string
	MetricID   string
	MetricEN   string
	RewardID   string
	RewardEN   string
	Thresholds []int64
	Rewards    []int64 // small bounded free coins per tier
	// TierNames overrides the generic tier label when set
	// (Penulis Pemula/Produktif/... and Marathon Pemula..Pro).
	TierNamesID []string
	TierNamesEN []string
}

var achievementDefs = []achievementDef{
	{Code: "vip", Category: "umum", Icon: "crown", NameID: "VIP", NameEN: "VIP",
		MetricID: "Total top up (Rp)", MetricEN: "Total top-up (IDR)",
		RewardID: "Badge VIP + bingkai profil", RewardEN: "VIP badge + profile frame",
		Thresholds: []int64{50000, 150000, 400000, 1000000, 2500000},
		Rewards:    []int64{5, 10, 20, 40, 80}},
	{Code: "selebritas", Category: "umum", Icon: "star", NameID: "Selebritas", NameEN: "Celebrity",
		MetricID: "Pengikut", MetricEN: "Followers",
		RewardID: "Badge bintang + bingkai profil", RewardEN: "Star badge + profile frame",
		Thresholds: []int64{100, 500, 2000, 10000, 50000},
		Rewards:    []int64{5, 10, 25, 50, 100}},
	{Code: "sultan", Category: "umum", Icon: "coins", NameID: "Sultan", NameEN: "Sultan",
		MetricID: "Total gift dikirim (koin)", MetricEN: "Total gifts sent (coins)",
		RewardID: "Badge Sultan + nama disorot", RewardEN: "Sultan badge + highlighted name",
		Thresholds: []int64{500, 2000, 5000, 15000, 50000},
		Rewards:    []int64{0, 0, 0, 0, 0}},
	{Code: "penggiat_novel", Category: "pembaca", Icon: "book", NameID: "Penggiat Novel", NameEN: "Novel Enthusiast",
		MetricID: "Poin baca + komentar + mengikuti", MetricEN: "Read + comment + follow points",
		RewardID: "Badge pembaca + koin gratis kecil", RewardEN: "Reader badge + small free coins",
		Thresholds: []int64{25, 100, 300, 800, 2000},
		Rewards:    []int64{3, 5, 10, 20, 40}},
	{Code: "marathon", Category: "pembaca", Icon: "shoe", NameID: "Marathon", NameEN: "Marathon",
		MetricID: "Menit baca terverifikasi + bab selesai", MetricEN: "Verified reading minutes + finished chapters",
		RewardID:    "Kuota buka bab via iklan 20% (bila iklan aktif); penulis tetap dibayar platform",
		RewardEN:    "20% ad-unlock quota (when ads are live); authors still paid by the platform",
		Thresholds:  []int64{120, 600, 1800, 5000, 12000},
		Rewards:     []int64{3, 5, 10, 20, 40},
		TierNamesID: []string{"Marathon Pemula", "Marathon Rajin", "Marathon Kuat", "Marathon Elite", "Marathon Pro"},
		TierNamesEN: []string{"Marathon Beginner", "Marathon Regular", "Marathon Strong", "Marathon Elite", "Marathon Pro"}},
	{Code: "donatur", Category: "pembaca", Icon: "heart", NameID: "Donatur", NameEN: "Donor",
		MetricID: "Total gift dikirim (koin)", MetricEN: "Total gifts sent (coins)",
		RewardID: "Badge Donatur + efek gift khusus", RewardEN: "Donor badge + special gift effect",
		Thresholds: []int64{100, 500, 1500, 4000, 10000},
		Rewards:    []int64{0, 0, 0, 0, 0}},
	{Code: "penulis", Category: "penulis", Icon: "pen", NameID: "Penulis", NameEN: "Author",
		MetricID: "Bab terbit + konsistensi mingguan", MetricEN: "Published chapters + weekly consistency",
		RewardID: "Badge penulis + bingkai profil", RewardEN: "Author badge + profile frame",
		Thresholds:  []int64{1, 20, 80, 250, 700},
		Rewards:     []int64{5, 10, 25, 50, 100},
		TierNamesID: []string{"Penulis Pemula", "Penulis Produktif", "Penulis Populer", "Penulis Profesional", "Penulis Legendaris"},
		TierNamesEN: []string{"Beginner Author", "Productive Author", "Popular Author", "Professional Author", "Legendary Author"}},
	{Code: "penulis_populer", Category: "penulis", Icon: "pen", NameID: "Penulis Populer", NameEN: "Popular Author",
		MetricID: "Pembaca + pengikut", MetricEN: "Readers + followers",
		RewardID: "Badge penulis populer", RewardEN: "Popular author badge",
		Thresholds: []int64{500, 3000, 15000, 60000, 250000},
		Rewards:    []int64{5, 10, 25, 50, 100}},
	{Code: "editor", Category: "editor", Icon: "marker", NameID: "Editor", NameEN: "Editor",
		MetricID: "Saran diterima", MetricEN: "Accepted suggestions",
		RewardID: "Badge editor + prioritas job", RewardEN: "Editor badge + job priority",
		Thresholds:  []int64{1, 50, 250, 1000, 4000},
		Rewards:     []int64{5, 10, 25, 50, 100},
		TierNamesID: []string{"Editor Pemula", "Editor Rajin", "Editor Kuat", "Editor Profesional", "Editor Legendaris"},
		TierNamesEN: []string{"Beginner Editor", "Regular Editor", "Strong Editor", "Professional Editor", "Legendary Editor"}},
	{Code: "pemburu_typo", Category: "editor", Icon: "marker", NameID: "Pemburu Typo", NameEN: "Typo Hunter",
		MetricID: "Saran typo diterima", MetricEN: "Accepted typo suggestions",
		RewardID: "Badge Pemburu Typo", RewardEN: "Typo Hunter badge",
		Thresholds: []int64{10, 100, 500, 2000, 8000},
		Rewards:    []int64{3, 5, 10, 20, 40}},
	{Code: "editor_andalan", Category: "editor", Icon: "marker", NameID: "Editor Andalan", NameEN: "Trusted Editor",
		MetricID: "Kontrak selesai + rating", MetricEN: "Completed contracts + rating",
		RewardID: "Badge Editor Andalan + prioritas job", RewardEN: "Trusted Editor badge + job priority",
		Thresholds: []int64{20, 80, 250, 700, 2000},
		Rewards:    []int64{5, 10, 25, 50, 100}},
	{Code: "translator", Category: "translator", Icon: "globe", NameID: "Penerjemah", NameEN: "Translator",
		MetricID: "Bab diterjemahkan", MetricEN: "Translated chapters",
		RewardID: "Badge penerjemah + prioritas job", RewardEN: "Translator badge + job priority",
		Thresholds:  []int64{1, 25, 100, 350, 1000},
		Rewards:     []int64{5, 10, 25, 50, 100},
		TierNamesID: []string{"Penerjemah Pemula", "Penerjemah Rajin", "Penerjemah Kuat", "Penerjemah Profesional", "Penerjemah Legendaris"},
		TierNamesEN: []string{"Beginner Translator", "Regular Translator", "Strong Translator", "Professional Translator", "Legendary Translator"}},
	{Code: "penjembatan_bahasa", Category: "translator", Icon: "globe", NameID: "Penjembatan Bahasa", NameEN: "Language Bridge",
		MetricID: "Kontrak terjemahan selesai", MetricEN: "Completed translation contracts",
		RewardID: "Badge Penjembatan Bahasa", RewardEN: "Language Bridge badge",
		Thresholds: []int64{1, 3, 8, 20, 50},
		Rewards:    []int64{5, 10, 25, 50, 100}},
	{Code: "ilustrator", Category: "ilustrator", Icon: "brush", NameID: "Ilustrator", NameEN: "Illustrator",
		MetricID: "Karya dipakai (cover selesai)", MetricEN: "Used artwork (completed covers)",
		RewardID: "Badge ilustrator + prioritas job", RewardEN: "Illustrator badge + job priority",
		Thresholds:  []int64{1, 5, 20, 60, 150},
		Rewards:     []int64{5, 10, 25, 50, 100},
		TierNamesID: []string{"Ilustrator Pemula", "Ilustrator Rajin", "Ilustrator Kuat", "Ilustrator Profesional", "Ilustrator Legendaris"},
		TierNamesEN: []string{"Beginner Illustrator", "Regular Illustrator", "Strong Illustrator", "Professional Illustrator", "Legendary Illustrator"}},
	{Code: "pelukis_dunia", Category: "ilustrator", Icon: "brush", NameID: "Pelukis Dunia", NameEN: "World Painter",
		MetricID: "Portofolio + gift diterima", MetricEN: "Portfolio + gifts received",
		RewardID: "Badge Pelukis Dunia", RewardEN: "World Painter badge",
		Thresholds: []int64{25, 150, 600, 2000, 6000},
		Rewards:    []int64{3, 5, 10, 20, 40}},
	{Code: "voice", Category: "voice", Icon: "mic", NameID: "Suara", NameEN: "Voice",
		MetricID: "Bab dinarasikan diterima", MetricEN: "Accepted narrated chapters",
		RewardID: "Badge voice over + prioritas job", RewardEN: "Voice badge + job priority",
		Thresholds:  []int64{1, 15, 60, 200, 600},
		Rewards:     []int64{5, 10, 25, 50, 100},
		TierNamesID: []string{"Suara Pemula", "Suara Rajin", "Suara Kuat", "Suara Profesional", "Suara Legendaris"},
		TierNamesEN: []string{"Beginner Voice", "Regular Voice", "Strong Voice", "Professional Voice", "Legendary Voice"}},
	{Code: "suara_cerita", Category: "voice", Icon: "mic", NameID: "Suara Cerita", NameEN: "Story Voice",
		MetricID: "Proyek audio selesai", MetricEN: "Completed audio projects",
		RewardID: "Badge Suara Cerita", RewardEN: "Story Voice badge",
		Thresholds: []int64{1, 3, 8, 20, 50},
		Rewards:    []int64{5, 10, 25, 50, 100}},
}

type achievementConfig struct {
	Thresholds map[string][]int64 `json:"thresholds"`
	Rewards    map[string][]int64 `json:"rewards"`
	// RateCaps: max creator rate (coins) per role per tier
	// [belum bergelar/Pemula..Profesional]; 0 = bebas (Legendaris).
	RateCaps map[string][]int64 `json:"rate_caps"`
	// RevenueCaps: max revenue-share percent per role per tier.
	RevenueCaps map[string][]int64 `json:"revenue_caps"`
}

var defaultRateCaps = map[string][]int64{
	"editor":     {100, 250, 500, 1000, 0},
	"translator": {20, 50, 100, 250, 0},
	"ilustrator": {200, 500, 1000, 2500, 0},
	"voice":      {200, 500, 1000, 2500, 0},
}

var defaultRevenueCaps = map[string][]int64{
	"editor": {10, 15, 20, 30, 0},
	// Translator mulai di lantai bagi-hasil terjemahan (20 pada
	// fee platform 30: sisa penulis maks 50, 2026-12-24) — cap
	// gelar di bawah lantai membuat bid terjemahan mustahil.
	"translator": {20, 30, 40, 50, 0},
	"ilustrator": {10, 15, 20, 30, 0},
	"voice":      {10, 15, 20, 30, 0},
}

// translationShareFloor is the smallest revenue-share percent a
// translator may bid (author remainder <= 50 after platform fee).
func translationShareFloor(platformFeePercent int) int64 {
	floor := int64(100 - platformFeePercent - translationAuthorShareCapPercent)
	if floor < 1 {
		floor = 1
	}
	return floor
}

// roleAchievementCode maps a creator capability to its title code.
func roleAchievementCode(role string) string {
	switch role {
	case "editor", "translator", "ilustrator", "voice":
		return role
	case "voice_over":
		return "voice"
	case "illustrator":
		return "ilustrator"
	}
	return ""
}

func capFor(caps map[string][]int64, defaults map[string][]int64, role string, tier int) int64 {
	role = roleAchievementCode(role)
	list, ok := caps[role]
	if !ok || len(list) != 5 {
		list = defaults[role]
	}
	if len(list) == 0 {
		return 0
	}
	idx := tier
	if idx < 0 {
		idx = 0
	}
	if idx > 4 {
		idx = 4
	}
	return list[idx]
}

// creatorRateLimit is the caller's current cap for a role.
type creatorRateLimit struct {
	Role       string `json:"role"`
	Tier       int    `json:"tier"`
	TitleID    string `json:"title_id"`
	TitleEN    string `json:"title_en"`
	MaxCoins   int64  `json:"max_coins"` // 0 = bebas
	MaxRevenue int64  `json:"max_revenue_percent"`
}

func (s *server) creatorRateLimitFor(ctx context.Context, userID, role string) creatorRateLimit {
	code := roleAchievementCode(role)
	limit := creatorRateLimit{Role: code}
	cfg, _, _, _ := s.loadAchievementConfig(ctx)
	if metrics, err := s.loadAchievementMetrics(ctx, userID); err == nil {
		for _, it := range computeAchievements(metrics, cfg) {
			if it.Code == code {
				limit.Tier = it.Tier
				limit.TitleID, limit.TitleEN = it.TitleID, it.TitleEN
			}
		}
	}
	limit.MaxCoins = capFor(cfg.RateCaps, defaultRateCaps, code, limit.Tier)
	limit.MaxRevenue = capFor(cfg.RevenueCaps, defaultRevenueCaps, code, limit.Tier)
	// Config lama bisa menyimpan cap translator di bawah lantai
	// terjemahan; lantai itu aturan keras, jadi cap efektif tidak
	// pernah di bawahnya (0 = bebas tetap bebas).
	if code == "translator" && limit.MaxRevenue > 0 {
		if floor := translationShareFloor(s.currentPlatformFeePercent(ctx)); limit.MaxRevenue < floor {
			limit.MaxRevenue = floor
		}
	}
	return limit
}

// enforceCreatorRate writes 403 rate_above_tier_cap and returns
// false when coins/percent exceed the caller's title cap.
// Legendaris (tier 5) cap is 0 = bebas.
func (s *server) enforceCreatorRate(w http.ResponseWriter, r *http.Request, userID, role string, coins, percent int64) bool {
	limit := s.creatorRateLimitFor(r.Context(), userID, role)
	if (limit.MaxCoins > 0 && coins > limit.MaxCoins) ||
		(limit.MaxRevenue > 0 && percent > limit.MaxRevenue) {
		writeJSON(w, http.StatusForbidden, map[string]any{
			"error":   "rate_above_tier_cap",
			"message": errorMessagesID["rate_above_tier_cap"],
			"limit":   limit,
		})
		return false
	}
	return true
}

func (s *server) enforcePackageRates(w http.ResponseWriter, r *http.Request, userID, role string, pkgs []talentPackage) bool {
	for _, p := range pkgs {
		if !s.enforceCreatorRate(w, r, userID, role, int64(p.PriceCoins), 0) {
			return false
		}
	}
	return true
}

func (d achievementDef) thresholds(cfg achievementConfig) []int64 {
	if v, ok := cfg.Thresholds[d.Code]; ok && validThresholds(v) {
		return v
	}
	return d.Thresholds
}

func (d achievementDef) rewards(cfg achievementConfig) []int64 {
	if v, ok := cfg.Rewards[d.Code]; ok && len(v) == len(d.thresholds(cfg)) {
		okAll := true
		for _, r := range v {
			if r < 0 || r > 1000 {
				okAll = false
			}
		}
		if okAll {
			return v
		}
	}
	return d.Rewards
}

func validThresholds(v []int64) bool {
	if len(v) == 0 || len(v) > 10 {
		return false
	}
	prev := int64(0)
	for _, t := range v {
		if t <= prev {
			return false
		}
		prev = t
	}
	return true
}

func (d achievementDef) tierName(tier int) (string, string) {
	if tier >= 1 && tier <= len(d.TierNamesID) {
		return d.TierNamesID[tier-1], d.TierNamesEN[tier-1]
	}
	// VIP 1-5 / Donatur 1-5 style.
	return d.NameID + " " + strconv.Itoa(tier), d.NameEN + " " + strconv.Itoa(tier)
}

// frameTier maps the highest earned tier to the 5 avatar frames:
// 0 polos, 1 ice, 2 perak, 3 emas, 4 legenda.
func frameTierFor(maxTier int) int {
	switch {
	case maxTier >= 5:
		return 4
	case maxTier == 4:
		return 3
	case maxTier == 3:
		return 2
	case maxTier >= 1:
		return 1
	default:
		return 0
	}
}

type achievementMetrics map[string]int64

// loadAchievementMetrics recomputes every metric from real rows.
// Anti-farming notes: reading counts only verified sessions
// (heartbeat + scroll), gifts/top-up only settled ledger/orders,
// work counts only accepted/completed deliverables, followers
// exclude deleted/suspended accounts.
func (s *server) loadAchievementMetrics(ctx context.Context, userID string) (achievementMetrics, error) {
	m := achievementMetrics{}
	var topup, followers, giftSent, giftReceived int64
	var readChapters, readMinutes, comments, following int64
	var publishedChapters, activeWeeks, novelReads, authorEarnings int64
	var editorAccepted, typoAccepted, editorCompleted, editorRating, translatorRating, ilustratorRating, voiceRating int64
	var translatedChapters, translationCompleted int64
	var coversCompleted, portfolio int64
	var voiceChapters, voiceProjects int64
	err := s.pool.QueryRow(ctx, `
		SELECT
		  COALESCE((SELECT SUM(price_idr) FROM coin_orders
		             WHERE user_id=$1 AND status='paid'),0),
		  (SELECT COUNT(*) FROM user_follows f JOIN users u ON u.id=f.follower_id
		    WHERE f.followed_id=$1 AND u.deleted_at IS NULL AND u.suspended_at IS NULL),
		  COALESCE((SELECT SUM(-amount) FROM coin_ledger
		             WHERE user_id=$1 AND kind='gift_send'),0),
		  COALESCE((SELECT SUM(amount) FROM coin_ledger
		             WHERE user_id=$1 AND kind='gift_receive'),0),
		  (SELECT COUNT(DISTINCT chapter_id) FROM reading_sessions
		    WHERE user_id=$1 AND heartbeat_count>=2 AND max_scroll_percent>=80),
		  COALESCE((SELECT SUM(LEAST(7200, GREATEST(0,
		      EXTRACT(EPOCH FROM (last_heartbeat_at-started_at))))) / 60
		    FROM reading_sessions
		    WHERE user_id=$1 AND heartbeat_count>=2 AND max_scroll_percent>=50),0)::bigint,
		  (SELECT COUNT(*) FROM comments WHERE user_id=$1),
		  (SELECT COUNT(*) FROM user_follows WHERE follower_id=$1),
		  (SELECT COUNT(*) FROM chapters c JOIN novels n ON n.id=c.novel_id
		    WHERE n.author_id=$1 AND c.is_published
		      AND (c.scheduled_at IS NULL OR c.scheduled_at<=now())
		      AND n.deleted_at IS NULL AND n.takedown_at IS NULL),
		  (SELECT COUNT(DISTINCT date_trunc('week', c.published_at))
		     FROM chapters c JOIN novels n ON n.id=c.novel_id
		    WHERE n.author_id=$1 AND c.is_published AND c.published_at IS NOT NULL
		      AND n.deleted_at IS NULL AND n.takedown_at IS NULL),
		  COALESCE((SELECT SUM(reads_count) FROM novels
		             WHERE author_id=$1 AND deleted_at IS NULL AND takedown_at IS NULL),0),
		  COALESCE((SELECT SUM(amount) FROM coin_ledger
		             WHERE user_id=$1 AND amount>0
		               AND kind IN ('revenue_share','gift_receive','retainer','escrow_release')),0),
		  (SELECT COUNT(*) FROM chapter_suggestions
		    WHERE author_id=$1 AND status='accepted' AND kind='suggestion'),
		  (SELECT COUNT(*) FROM chapter_suggestions
		    WHERE author_id=$1 AND status='accepted' AND error_type='typo'),
		  (SELECT COUNT(*) FROM contracts
		    WHERE worker_id=$1 AND type='editor' AND status='completed'),
		  -- Rating points per role (stars*4 each), matching the
		  -- per-role rating sources in studio_roles.go: editor and
		  -- translator ratings live on their contract type, cover
		  -- and audiobook ratings in studio_ratings by ref_type.
		  -- One column per role: a single combined rating column
		  -- here left Scan three destinations short and 500'd
		  -- every /me/achievements (and froze rate caps at tier 0,
		  -- because creatorRateLimitFor swallows the metrics error).
		  COALESCE((SELECT SUM(cr.stars)*4 FROM contract_ratings cr
		             JOIN contracts c ON c.id=cr.contract_id
		             WHERE cr.ratee_id=$1 AND c.type='editor'),0)::bigint,
		  COALESCE((SELECT SUM(cr.stars)*4 FROM contract_ratings cr
		             JOIN contracts c ON c.id=cr.contract_id
		             WHERE cr.ratee_id=$1 AND c.type='translation'),0)::bigint,
		  COALESCE((SELECT SUM(stars)*4 FROM studio_ratings
		             WHERE ratee_id=$1 AND ref_type='cover_contract'),0)::bigint,
		  COALESCE((SELECT SUM(stars)*4 FROM studio_ratings
		             WHERE ratee_id=$1 AND ref_type='audiobook_project'),0)::bigint,
		  (SELECT COUNT(*) FROM translation_drafts d
		     JOIN contracts c ON c.id=d.contract_id
		    WHERE c.worker_id=$1 AND c.type='translation' AND d.body<>''),
		  (SELECT COUNT(*) FROM contracts
		    WHERE worker_id=$1 AND type='translation' AND status='completed'),
		  (SELECT COUNT(*) FROM cover_contracts
		    WHERE illustrator_id=$1 AND status='completed'),
		  (SELECT COUNT(*) FROM illustrator_portfolio WHERE user_id=$1),
		  (SELECT COUNT(*) FROM audiobook_deliveries d
		     JOIN audiobook_projects p ON p.id=d.project_id
		    WHERE p.voice_actor_id=$1 AND d.status='accepted'),
		  (SELECT COUNT(*) FROM audiobook_projects
		    WHERE voice_actor_id=$1 AND status='completed')`, userID).
		Scan(&topup, &followers, &giftSent, &giftReceived,
			&readChapters, &readMinutes, &comments, &following,
			&publishedChapters, &activeWeeks, &novelReads, &authorEarnings,
			&editorAccepted, &typoAccepted, &editorCompleted, &editorRating, &translatorRating, &ilustratorRating, &voiceRating,
			&translatedChapters, &translationCompleted,
			&coversCompleted, &portfolio, &voiceChapters, &voiceProjects)
	if err != nil {
		return nil, err
	}
	m["vip"] = topup
	m["selebritas"] = followers
	m["sultan"] = giftSent
	m["donatur"] = giftSent
	m["penggiat_novel"] = readChapters + comments*2 + following*3
	m["marathon"] = readMinutes + readChapters*10
	m["penulis"] = publishedChapters + activeWeeks*5
	m["penulis_populer"] = novelReads + followers*10 + authorEarnings/10
	m["editor"] = editorAccepted + editorRating
	m["pemburu_typo"] = typoAccepted
	m["editor_andalan"] = editorCompleted*20 + editorRating
	m["translator"] = translatedChapters + translatorRating
	m["penjembatan_bahasa"] = translationCompleted*5 + translatorRating
	m["ilustrator"] = coversCompleted*5 + ilustratorRating
	m["pelukis_dunia"] = portfolio*5 + giftReceived + ilustratorRating
	m["voice"] = voiceChapters + voiceRating
	m["suara_cerita"] = voiceProjects*5 + voiceRating
	return m, nil
}

func (s *server) loadAchievementConfig(ctx context.Context) (achievementConfig, bool, int, string) {
	cfg := achievementConfig{}
	adEnabled, quota, provider := false, 20, ""
	if s.pool == nil {
		return cfg, adEnabled, quota, provider
	}
	var raw []byte
	err := s.pool.QueryRow(ctx,
		`SELECT achievement_config, ad_unlock_enabled,
		        ad_unlock_quota_percent, ad_unlock_provider
		   FROM platform_settings WHERE id=1`).
		Scan(&raw, &adEnabled, &quota, &provider)
	if err != nil {
		return cfg, false, 20, ""
	}
	_ = json.Unmarshal(raw, &cfg)
	return cfg, adEnabled, quota, provider
}

type achievementItem struct {
	Code        string `json:"code"`
	Category    string `json:"category"`
	Icon        string `json:"icon"`
	NameID      string `json:"name_id"`
	NameEN      string `json:"name_en"`
	TitleID     string `json:"title_id"`
	TitleEN     string `json:"title_en"`
	Tier        int    `json:"tier"`
	MaxTier     int    `json:"max_tier"`
	Metric      int64  `json:"metric"`
	MetricID    string `json:"metric_id"`
	MetricEN    string `json:"metric_en"`
	NextAt      *int64 `json:"next_at,omitempty"`
	Progress    int    `json:"progress_percent"`
	RewardID    string `json:"reward_id"`
	RewardEN    string `json:"reward_en"`
	RewardCoins int64  `json:"reward_coins"`
	Unlocked    bool   `json:"unlocked"`
}

type achievementSummary struct {
	FrameTier  int               `json:"frame_tier"`
	Badges     []achievementItem `json:"badges"`
	TopTitleID string            `json:"top_title_id,omitempty"`
	TopTitleEN string            `json:"top_title_en,omitempty"`
	TopIcon    string            `json:"top_icon,omitempty"`
	TopTier    int               `json:"top_tier,omitempty"`
}

func computeAchievements(metrics achievementMetrics, cfg achievementConfig) []achievementItem {
	items := make([]achievementItem, 0, len(achievementDefs))
	for _, d := range achievementDefs {
		thresholds := d.thresholds(cfg)
		rewards := d.rewards(cfg)
		metric := metrics[d.Code]
		tier := 0
		for i, t := range thresholds {
			if metric >= t {
				tier = i + 1
			}
		}
		item := achievementItem{
			Code: d.Code, Category: d.Category, Icon: d.Icon,
			NameID: d.NameID, NameEN: d.NameEN,
			Tier: tier, MaxTier: len(thresholds), Metric: metric,
			MetricID: d.MetricID, MetricEN: d.MetricEN,
			RewardID: d.RewardID, RewardEN: d.RewardEN,
			Unlocked: tier > 0,
		}
		if tier > 0 {
			item.TitleID, item.TitleEN = d.tierName(tier)
			if tier-1 < len(rewards) {
				item.RewardCoins = rewards[tier-1]
			}
		} else {
			item.TitleID, item.TitleEN = d.tierName(1)
		}
		if tier < len(thresholds) {
			next := thresholds[tier]
			item.NextAt = &next
			prev := int64(0)
			if tier > 0 {
				prev = thresholds[tier-1]
			}
			if next > prev {
				p := int((metric - prev) * 100 / (next - prev))
				if p < 0 {
					p = 0
				}
				if p > 100 {
					p = 100
				}
				item.Progress = p
			}
		} else {
			item.Progress = 100
		}
		items = append(items, item)
	}
	return items
}

func summarizeAchievements(items []achievementItem) achievementSummary {
	sum := achievementSummary{Badges: []achievementItem{}}
	maxTier := 0
	for _, it := range items {
		if !it.Unlocked {
			continue
		}
		sum.Badges = append(sum.Badges, it)
		if it.Tier > maxTier {
			maxTier = it.Tier
		}
	}
	sort.SliceStable(sum.Badges, func(i, j int) bool {
		if sum.Badges[i].Tier != sum.Badges[j].Tier {
			return sum.Badges[i].Tier > sum.Badges[j].Tier
		}
		return sum.Badges[i].Metric > sum.Badges[j].Metric
	})
	if len(sum.Badges) > 3 {
		// Beside the name only the top badges show; the profile
		// achievement page lists everything.
		sum.Badges = sum.Badges[:3]
	}
	sum.FrameTier = frameTierFor(maxTier)
	if len(sum.Badges) > 0 {
		top := sum.Badges[0]
		sum.TopTitleID, sum.TopTitleEN = top.TitleID, top.TitleEN
		sum.TopIcon, sum.TopTier = top.Icon, top.Tier
	}
	return sum
}

// syncAchievements persists newly earned tiers and grants each
// tier's small coin reward exactly once (unlock row + ledger in
// one transaction; idempotency key per code/tier).
func (s *server) syncAchievements(ctx context.Context, userID string, items []achievementItem, cfg achievementConfig) error {
	if s.pool == nil {
		return nil
	}
	for _, it := range items {
		if it.Tier == 0 {
			continue
		}
		var def achievementDef
		for _, d := range achievementDefs {
			if d.Code == it.Code {
				def = d
			}
		}
		rewards := def.rewards(cfg)
		for tier := 1; tier <= it.Tier; tier++ {
			reward := int64(0)
			if tier-1 < len(rewards) {
				reward = rewards[tier-1]
			}
			tx, err := s.pool.Begin(ctx)
			if err != nil {
				return err
			}
			tag, err := tx.Exec(ctx,
				`INSERT INTO user_achievements (user_id, code, tier, metric_value, reward_coins)
				 VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
				userID, it.Code, tier, it.Metric, reward)
			if err != nil {
				_ = tx.Rollback(ctx)
				// Pre-000085 database: display still works from
				// live metrics, persistence waits for migration.
				if strings.Contains(err.Error(), "user_achievements") {
					return nil
				}
				return err
			}
			if tag.RowsAffected() > 0 && reward > 0 {
				if _, _, err := grantCoinsTx(ctx, tx, userID, reward,
					"event_reward",
					"achievement:"+userID+":"+it.Code+":"+strconv.Itoa(tier),
					"achievement", it.Code,
					map[string]any{"tier": tier}); err != nil {
					_ = tx.Rollback(ctx)
					return err
				}
			}
			if err := tx.Commit(ctx); err != nil {
				return err
			}
		}
	}
	return nil
}

func (s *server) achievementsFor(ctx context.Context, userID string, sync bool) (achievementSummary, []achievementItem, error) {
	metrics, err := s.loadAchievementMetrics(ctx, userID)
	if err != nil {
		return achievementSummary{}, nil, err
	}
	cfg, _, _, _ := s.loadAchievementConfig(ctx)
	items := computeAchievements(metrics, cfg)
	if sync {
		if err := s.syncAchievements(ctx, userID, items, cfg); err != nil {
			return achievementSummary{}, nil, err
		}
	}
	return summarizeAchievements(items), items, nil
}

type jobRating struct {
	Average float64 `json:"average"`
	Count   int64   `json:"count"`
}

// jobRatingsFor: rating pekerjaan per role kreator, sumber yang
// sama dengan metrik pencapaian (contract_ratings untuk
// editor/translator, studio_ratings untuk cover/audiobook).
// Dipakai kartu Beranda Studio: Total Kontrak/Rating/Koin.
func (s *server) jobRatingsFor(ctx context.Context, userID string) map[string]jobRating {
	out := map[string]jobRating{
		"editor": {}, "translator": {}, "illustrator": {}, "voice_over": {},
	}
	if s.pool == nil {
		return out
	}
	var eAvg, tAvg, iAvg, vAvg float64
	var eCnt, tCnt, iCnt, vCnt int64
	err := s.pool.QueryRow(ctx, `
		SELECT
		  COALESCE((SELECT AVG(cr.stars) FROM contract_ratings cr
		             JOIN contracts c ON c.id=cr.contract_id
		             WHERE cr.ratee_id=$1 AND c.type='editor'),0),
		  (SELECT COUNT(*) FROM contract_ratings cr
		             JOIN contracts c ON c.id=cr.contract_id
		             WHERE cr.ratee_id=$1 AND c.type='editor'),
		  COALESCE((SELECT AVG(cr.stars) FROM contract_ratings cr
		             JOIN contracts c ON c.id=cr.contract_id
		             WHERE cr.ratee_id=$1 AND c.type='translation'),0),
		  (SELECT COUNT(*) FROM contract_ratings cr
		             JOIN contracts c ON c.id=cr.contract_id
		             WHERE cr.ratee_id=$1 AND c.type='translation'),
		  COALESCE((SELECT AVG(stars) FROM studio_ratings
		             WHERE ratee_id=$1 AND ref_type='cover_contract'),0),
		  (SELECT COUNT(*) FROM studio_ratings
		             WHERE ratee_id=$1 AND ref_type='cover_contract'),
		  COALESCE((SELECT AVG(stars) FROM studio_ratings
		             WHERE ratee_id=$1 AND ref_type='audiobook_project'),0),
		  (SELECT COUNT(*) FROM studio_ratings
		             WHERE ratee_id=$1 AND ref_type='audiobook_project')`, userID).
		Scan(&eAvg, &eCnt, &tAvg, &tCnt, &iAvg, &iCnt, &vAvg, &vCnt)
	if err != nil {
		return out
	}
	out["editor"] = jobRating{eAvg, eCnt}
	out["translator"] = jobRating{tAvg, tCnt}
	out["illustrator"] = jobRating{iAvg, iCnt}
	out["voice_over"] = jobRating{vAvg, vCnt}
	return out
}

// myAchievements: GET /me/achievements — full page data: owned
// titles, progress to next, rewards, marathon ad quota state.
func (s *server) myAchievements(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	summary, items, err := s.achievementsFor(r.Context(), u.ID, true)
	if err != nil {
		s.serverError(w, err)
		return
	}
	_, adEnabled, quota, provider := s.loadAchievementConfig(r.Context())
	marathonTier := 0
	for _, it := range items {
		if it.Code == "marathon" {
			marathonTier = it.Tier
		}
	}
	var paidUnlocks, adUsed int64
	_ = s.pool.QueryRow(r.Context(),
		`SELECT (SELECT COUNT(*) FROM chapter_unlocks WHERE user_id=$1),
		        (SELECT COUNT(*) FROM ad_chapter_unlocks WHERE user_id=$1)`,
		u.ID).Scan(&paidUnlocks, &adUsed)
	// Quota: ad unlocks may cover at most quota% of paid-chapter
	// opens (paid + ad). No provider wired = unavailable, honestly.
	adLimit := int64(0)
	if quota > 0 && quota < 100 {
		adLimit = paidUnlocks * int64(quota) / int64(100-quota)
	}
	available := adEnabled && provider != "" && marathonTier >= 5
	rateLimits := []creatorRateLimit{}
	for _, role := range []string{"editor", "translator", "ilustrator", "voice"} {
		rateLimits = append(rateLimits, s.creatorRateLimitFor(r.Context(), u.ID, role))
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"summary":     summary,
		"items":       items,
		"rate_limits": rateLimits,
		"job_ratings": s.jobRatingsFor(r.Context(), u.ID),
		"ad_unlock": map[string]any{
			"enabled":            adEnabled,
			"provider":           provider,
			"available":          available,
			"quota_percent":      quota,
			"marathon_tier":      marathonTier,
			"required_tier":      5,
			"used":               adUsed,
			"limit":              adLimit,
			"author_paid_by":     "platform",
			"unavailable_reason": map[bool]string{true: "", false: "provider_not_connected"}[available],
		},
	})
}

// adUnlockChapter: POST /me/ad-unlock/chapters/{id}. Fail-closed
// until a real rewarded-ad provider verifies views server-side;
// never fabricates an unlock or author payment.
func (s *server) adUnlockChapter(w http.ResponseWriter, r *http.Request) {
	_, adEnabled, _, provider := s.loadAchievementConfig(r.Context())
	if !adEnabled || provider == "" {
		writeError(w, http.StatusConflict, "ad_provider_unavailable")
		return
	}
	// Provider flag set by admin but no verifier is wired in this
	// build: still fail closed rather than trust the client.
	writeError(w, http.StatusConflict, "ad_provider_unavailable")
}

type patchAchievementConfigBody struct {
	Thresholds       map[string][]int64 `json:"thresholds"`
	Rewards          map[string][]int64 `json:"rewards"`
	RateCaps         map[string][]int64 `json:"rate_caps"`
	RevenueCaps      map[string][]int64 `json:"revenue_caps"`
	AdUnlockEnabled  *bool              `json:"ad_unlock_enabled"`
	AdQuotaPercent   *int               `json:"ad_unlock_quota_percent"`
	AdUnlockProvider *string            `json:"ad_unlock_provider"`
}

// adminAchievementConfig: GET /admin/achievements
func (s *server) adminAchievementConfig(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionPlatformSettingsRead) {
		return
	}
	cfg, adEnabled, quota, provider := s.loadAchievementConfig(r.Context())
	defs := []map[string]any{}
	for _, d := range achievementDefs {
		defs = append(defs, map[string]any{
			"code": d.Code, "category": d.Category, "name_id": d.NameID,
			"thresholds": d.thresholds(cfg), "rewards": d.rewards(cfg),
		})
	}
	rateCaps := map[string][]int64{}
	revenueCaps := map[string][]int64{}
	for _, role := range []string{"editor", "translator", "ilustrator", "voice"} {
		rateCaps[role] = []int64{
			capFor(cfg.RateCaps, defaultRateCaps, role, 0),
			capFor(cfg.RateCaps, defaultRateCaps, role, 1),
			capFor(cfg.RateCaps, defaultRateCaps, role, 2),
			capFor(cfg.RateCaps, defaultRateCaps, role, 3),
			capFor(cfg.RateCaps, defaultRateCaps, role, 4),
		}
		revenueCaps[role] = []int64{
			capFor(cfg.RevenueCaps, defaultRevenueCaps, role, 0),
			capFor(cfg.RevenueCaps, defaultRevenueCaps, role, 1),
			capFor(cfg.RevenueCaps, defaultRevenueCaps, role, 2),
			capFor(cfg.RevenueCaps, defaultRevenueCaps, role, 3),
			capFor(cfg.RevenueCaps, defaultRevenueCaps, role, 4),
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"definitions": defs, "config": cfg,
		"rate_caps": rateCaps, "revenue_caps": revenueCaps,
		"ad_unlock_enabled": adEnabled, "ad_unlock_quota_percent": quota,
		"ad_unlock_provider": provider,
	})
}

// patchAchievementConfig: PATCH /admin/achievements (super admin
// money-policy action, same gate as coin rates).
func (s *server) patchAchievementConfig(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionPlatformSettingsManage) {
		return
	}
	var body patchAchievementConfigBody
	if !decodeStrict(w, r, &body, 16384, false) {
		return
	}
	known := map[string]bool{}
	for _, d := range achievementDefs {
		known[d.Code] = true
	}
	for code, v := range body.Thresholds {
		if !known[code] || !validThresholds(v) {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
	}
	for code, v := range body.Rewards {
		if !known[code] || len(v) == 0 || len(v) > 10 {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
		for _, reward := range v {
			if reward < 0 || reward > 1000 {
				writeError(w, http.StatusBadRequest, "invalid_body")
				return
			}
		}
	}
	if body.AdQuotaPercent != nil && (*body.AdQuotaPercent < 0 || *body.AdQuotaPercent > 100) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	cfg, _, _, _ := s.loadAchievementConfig(r.Context())
	if body.Thresholds != nil {
		cfg.Thresholds = body.Thresholds
	}
	if body.Rewards != nil {
		cfg.Rewards = body.Rewards
	}
	for _, caps := range []map[string][]int64{body.RateCaps, body.RevenueCaps} {
		for role, v := range caps {
			if roleAchievementCode(role) == "" || len(v) != 5 {
				writeError(w, http.StatusBadRequest, "invalid_body")
				return
			}
			for _, capValue := range v {
				if capValue < 0 || capValue > 1000000 {
					writeError(w, http.StatusBadRequest, "invalid_body")
					return
				}
			}
		}
	}
	// Cap revenue translator di bawah lantai terjemahan (selain
	// 0 = bebas) mematikan bid bagi-hasil terjemahan: tolak.
	if caps, ok := body.RevenueCaps["translator"]; ok {
		floor := translationShareFloor(s.currentPlatformFeePercent(r.Context()))
		for _, capValue := range caps {
			if capValue > 0 && capValue < floor {
				writeError(w, http.StatusBadRequest, "invalid_body")
				return
			}
		}
	}
	if body.RateCaps != nil {
		cfg.RateCaps = body.RateCaps
	}
	if body.RevenueCaps != nil {
		cfg.RevenueCaps = body.RevenueCaps
	}
	raw, err := json.Marshal(cfg)
	if err != nil {
		s.serverError(w, err)
		return
	}
	provider := ""
	if body.AdUnlockProvider != nil {
		provider = strings.TrimSpace(*body.AdUnlockProvider)
		if len(provider) > 80 {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
	}
	_, err = s.pool.Exec(r.Context(),
		`UPDATE platform_settings SET achievement_config=$1::jsonb,
		   ad_unlock_enabled=COALESCE($2, ad_unlock_enabled),
		   ad_unlock_quota_percent=COALESCE($3, ad_unlock_quota_percent),
		   ad_unlock_provider=CASE WHEN $4 THEN $5 ELSE ad_unlock_provider END,
		   updated_by=$6, updated_at=now()
		 WHERE id=1`,
		string(raw), body.AdUnlockEnabled, body.AdQuotaPercent,
		body.AdUnlockProvider != nil, provider, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	s.adminAchievementConfig(w, r)
}

// achievementSummariesFor reads persisted unlocks for many users
// (feed/comment lists) in one query. Live recompute + sync happens
// on /me and the achievement page, so public lists stay cheap.
func (s *server) achievementSummariesFor(ctx context.Context, ids []string) map[string]achievementSummary {
	out := map[string]achievementSummary{}
	if s.pool == nil || len(ids) == 0 {
		return out
	}
	rows, err := s.pool.Query(ctx,
		`SELECT user_id::text, code, MAX(tier), MAX(metric_value)
		   FROM user_achievements WHERE user_id = ANY($1::uuid[])
		  GROUP BY user_id, code`, ids)
	if err != nil {
		return out
	}
	defer rows.Close()
	byUser := map[string][]achievementItem{}
	defs := map[string]achievementDef{}
	for _, d := range achievementDefs {
		defs[d.Code] = d
	}
	for rows.Next() {
		var uid, code string
		var tier int
		var metric int64
		if rows.Scan(&uid, &code, &tier, &metric) != nil {
			continue
		}
		d, ok := defs[code]
		if !ok {
			continue
		}
		titleID, titleEN := d.tierName(tier)
		byUser[uid] = append(byUser[uid], achievementItem{
			Code: code, Category: d.Category, Icon: d.Icon,
			NameID: d.NameID, NameEN: d.NameEN, TitleID: titleID, TitleEN: titleEN,
			Tier: tier, MaxTier: len(d.Thresholds), Metric: metric, Unlocked: true,
		})
	}
	for uid, items := range byUser {
		out[uid] = summarizeAchievements(items)
	}
	return out
}

func (s *server) achievementSummaryFor(ctx context.Context, userID string) achievementSummary {
	if sum, _, err := s.achievementsFor(ctx, userID, false); err == nil {
		return sum
	}
	return achievementSummary{Badges: []achievementItem{}}
}
