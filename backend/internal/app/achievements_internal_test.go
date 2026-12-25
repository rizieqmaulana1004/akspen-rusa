package app

import "testing"

func TestComputeAchievementsTiersAndFrame(t *testing.T) {
	items := computeAchievements(achievementMetrics{
		"vip": 400000, "marathon": 12000, "penulis": 1,
	}, achievementConfig{})
	byCode := map[string]achievementItem{}
	for _, it := range items {
		byCode[it.Code] = it
	}
	if byCode["vip"].Tier != 3 || byCode["vip"].TitleID != "VIP 3" {
		t.Fatalf("vip = %+v", byCode["vip"])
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

func TestAchievementConfigOverrides(t *testing.T) {
	cfg := achievementConfig{Thresholds: map[string][]int64{"vip": {10, 20}}}
	items := computeAchievements(achievementMetrics{"vip": 15}, cfg)
	for _, it := range items {
		if it.Code == "vip" && it.Tier != 1 {
			t.Fatalf("vip tier = %d", it.Tier)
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
