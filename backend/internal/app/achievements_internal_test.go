package app

import "testing"

func TestComputeAchievementsTiersAndFrame(t *testing.T) {
	items := computeAchievements(achievementMetrics{
		"novel": 6, "puisi": 15, "bahasa": 1,
	}, achievementConfig{})
	byCode := map[string]achievementItem{}
	for _, it := range items {
		byCode[it.Code] = it
	}
	// Badge lama warisan Novelovia sudah tidak ada.
	for _, old := range []string{"vip", "selebritas", "penggiat_novel", "marathon", "penulis"} {
		if _, ok := byCode[old]; ok {
			t.Fatalf("badge lama %s masih ada", old)
		}
	}
	if byCode["novel"].Tier != 3 {
		t.Fatalf("novel = %+v", byCode["novel"])
	}
	for _, it := range items {
		if it.RewardCoins != 0 {
			t.Fatalf("%s rewardCoins = %d, want 0", it.Code, it.RewardCoins)
		}
	}
	if byCode["puisi"].Tier != 5 || byCode["puisi"].TitleID != "Puisi Legendaris" {
		t.Fatalf("puisi = %+v", byCode["puisi"])
	}
	if byCode["bahasa"].TitleID != "Bahasa Pemula" {
		t.Fatalf("bahasa = %+v", byCode["bahasa"])
	}
	sum := summarizeAchievements(items)
	if sum.FrameTier != 4 {
		t.Fatalf("frame = %d, want legenda 4", sum.FrameTier)
	}
	if len(sum.Badges) != 3 || sum.TopTitleID != "Puisi Legendaris" {
		t.Fatalf("summary = %+v", sum)
	}
}

func TestSummaryOneBadgePerCategory(t *testing.T) {
	items := computeAchievements(achievementMetrics{
		"novel": 1, "cerpen": 10, "sastra": 3,
	}, achievementConfig{})
	sum := summarizeAchievements(items)
	if len(sum.Badges) != 3 {
		t.Fatalf("badges = %+v, want 3 (satu per bidang)", sum.Badges)
	}
	if sum.Badges[0].Code != "cerpen" || sum.Badges[0].Tier != 4 {
		t.Fatalf("top badge = %+v", sum.Badges[0])
	}
}

func TestAchievementConfigOverrides(t *testing.T) {
	cfg := achievementConfig{Thresholds: map[string][]int64{"novel": {10, 20}}}
	items := computeAchievements(achievementMetrics{"novel": 15}, cfg)
	for _, it := range items {
		if it.Code == "novel" && it.Tier != 1 {
			t.Fatalf("novel tier = %d", it.Tier)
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
