// Run: node --test lib/achievements.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { toAchievementSummary, toMyAchievements } from "./achievements.ts";

test("summary badges beside name + frame", () => {
  const s = toAchievementSummary({
    frame_tier: 3,
    badges: [
      { code: "penulis", tier: 4, icon: "pen", title_id: "Penulis Profesional", title_en: "Professional Writer" },
    ],
  });
  assert.equal(s?.frameTier, 3);
  assert.equal(s?.badges[0]?.titleId, "Penulis Profesional");
});

test("satu klasifikasi cuma badge tertinggi yang dipajang", () => {
  const s = toAchievementSummary({
    frame_tier: 3,
    badges: [
      { code: "penulis", category: "penulis", tier: 1, icon: "pen", title_id: "Penulis Pemula" },
      { code: "penulis_populer", category: "penulis", tier: 4, icon: "pen", title_id: "Penulis Populer 4" },
      { code: "selebritas", category: "umum", tier: 1, icon: "star", title_id: "Selebritas 1" },
    ],
  });
  assert.deepEqual(
    s?.badges.map((b) => b.code),
    ["penulis_populer", "selebritas"],
  );
});

test("pencapaian cuma pajangan: tanpa rate cap / ad unlock / reward koin", () => {
  const mine = toMyAchievements({
    summary: { frame_tier: 0, badges: [] },
    items: [
      { code: "pembaca", category: "pembaca", tier: 1, reward_id: "Badge pembaca", reward_coins: 999 },
    ],
    rate_limits: [{ role: "editor", max_coins: 250 }],
    ad_unlock: { enabled: true, available: true },
  });
  assert.equal("rateLimits" in mine, false);
  assert.equal("adUnlock" in mine, false);
  assert.equal("rewardCoins" in mine.items[0], false);
  assert.equal(mine.items[0]?.rewardId, "Badge pembaca");
});

test("job ratings per role for studio home card", () => {
  const mine = toMyAchievements({
    summary: { frame_tier: 0, badges: [] },
    items: [],
    job_ratings: {
      editor: { average: 4.8, count: 3 },
      voice_over: { average: 0, count: 0 },
    },
  });
  assert.equal(mine.jobRatings.editor?.average, 4.8);
  assert.equal(mine.jobRatings.editor?.count, 3);
  assert.equal(mine.jobRatings.voice_over?.count, 0);
});
