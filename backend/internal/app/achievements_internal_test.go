package app

import "testing"

func TestComputeAchievementsTiersAndFrame(t *testing.T) {
	items := computeAchievements(achievementMetrics{
		"selebritas": 2500, "marathon": 12000, "penulis": 1,
	}, achievementConfig{})
	byCode := map[string]achievementItem{}
	for _, it := range items {
		byCode[it.Code] = it
	}
	// AKSPEN has no coins: the VIP (top-up) title is gone, and
	// no achievement pays coin rewards.
	if _, ok := byCode["vip"]; ok {
		t.Fatal("vip achievement still present")
	}
	if byCode["selebritas"].Tier != 3 {
		t.Fatalf("selebritas = %+v", byCode["selebritas"])
	}
	for _, it := range items {
		if it.RewardCoins != 0 {
			t.Fatalf("%s rewardCoins = %d, want 0", it.Code, it.RewardCoins)
		}
	}
	if byCode["marathon"].Tier != 5 || byCode["marathon"].TitleID != "Marathon Pro" {
		t.Fatalf("marathon = %+v", byCode["marathon"])
	}
	if byCode["penulis"].TitleID != "Penulis Pemula" {
		t.Fatalf("penulis = %+v", byCode["penulis"])
	}
	sum := summarizeAchievements(items)
	if sum.FrameTier != 4 {
		t.Fatalf("frame = %d, want legenda 4", sum.FrameTier)
	}
	if len(sum.Badges) != 3 || sum.TopTitleID != "Marathon Pro" {
		t.Fatalf("summary = %+v", sum)
	}
}

func TestSummaryOneBadgePerCategory(t *testing.T) {
	// Sudah Penulis Populer: Penulis Pemula satu klasifikasi
	// tidak ikut dipajang (Rizieq, 2026-12-25).
	items := computeAchievements(achievementMetrics{
		"penulis": 1, "penulis_populer": 60000, "selebritas": 100,
	}, achievementConfig{})
	sum := summarizeAchievements(items)
	if len(sum.Badges) != 2 {
		t.Fatalf("badges = %+v, want 2 (satu per klasifikasi)", sum.Badges)
	}
	if sum.Badges[0].Code != "penulis_populer" || sum.Badges[0].Tier != 4 {
		t.Fatalf("top badge = %+v", sum.Badges[0])
	}
	for _, b := range sum.Badges {
		if b.Code == "penulis" {
			t.Fatalf("penulis pemula masih dipajang: %+v", sum.Badges)
		}
	}
}

func TestAchievementConfigOverrides(t *testing.T) {
	cfg := achievementConfig{Thresholds: map[string][]int64{"selebritas": {10, 20}}}
	items := computeAchievements(achievementMetrics{"selebritas": 15}, cfg)
	for _, it := range items {
		if it.Code == "selebritas" && it.Tier != 1 {
			t.Fatalf("selebritas tier = %d", it.Tier)
		}
	}
	if validThresholds([]int64{20, 10}) {
		t.Fatal("descending thresholds accepted")
	}
}

func TestCreatorRateCaps(t *testing.T) {
	if capFor(nil, defaultRateCaps, "editor", 0) != 100 {
		t.Fatal("pemula cap")
	}
	if capFor(nil, defaultRateCaps, "voice_over", 5) != 0 {
		t.Fatal("legendaris bebas")
	}
	custom := map[string][]int64{"translator": {5, 10, 15, 20, 0}}
	if capFor(custom, defaultRateCaps, "translator", 2) != 15 {
		t.Fatal("custom cap")
	}
}
