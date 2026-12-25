// Unified admin monitoring aggregation: category classification,
// per-category counts, merged daily trend, one action queue.
// Run: node --test lib/adminMonitoring.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  aggregateAdminMonitoring,
  classifyAbuseFlag,
  type AbuseFlagLike,
} from "./adminMonitoring.ts";
import {
  toPlagiarismCaseList,
  toPlagiarismStats,
} from "./plagiarism.ts";

function flag(partial: Partial<AbuseFlagLike>): AbuseFlagLike {
  return {
    id: "f",
    displayName: "User",
    email: "",
    userId: "u",
    reason: "",
    riskScore: 0,
    status: "open",
    createdAt: "2026-12-15T08:00:00Z",
    signals: [],
    ...partial,
  };
}

test("classifyAbuseFlag maps every signal family", () => {
  assert.equal(classifyAbuseFlag(flag({ reason: "scraper_bot" })), "bot_scraper");
  assert.equal(classifyAbuseFlag(flag({ reason: "coin_farming" })), "coin_farming");
  assert.equal(classifyAbuseFlag(flag({ reason: "like_manipulation" })), "engagement");
  assert.equal(classifyAbuseFlag(flag({ reason: "rating_boost" })), "engagement");
  assert.equal(classifyAbuseFlag(flag({ reason: "referral_farming" })), "referral");
  assert.equal(classifyAbuseFlag(flag({ reason: "reading_farming" })), "reading");
  assert.equal(classifyAbuseFlag(flag({ reason: "reciprocal_reading" })), "reading");
  assert.equal(classifyAbuseFlag(flag({ reason: "tuba" })), "reading");
  assert.equal(classifyAbuseFlag(flag({ reason: "multi_account" })), "multi_account");
  assert.equal(classifyAbuseFlag(flag({ reason: "shared_device" })), "multi_account");
  assert.equal(
    classifyAbuseFlag(flag({ reason: "", signals: [{ type: "shared_ip" }] })),
    "multi_account",
  );
  assert.equal(classifyAbuseFlag(flag({ reason: "plagiarism" })), "plagiarism");
  assert.equal(classifyAbuseFlag(flag({ reason: "something_else" })), "other");
});

test("aggregate: category counts, trend merge, unified queue order", () => {
  const summary = aggregateAdminMonitoring({
    abuseFlags: [
      flag({ id: "a1", reason: "scraper_bot", riskScore: 90, evidence: "1200 req/menit", signals: [{ type: "shared_ip", sharedUsers: 4 }] }),
      flag({ id: "a2", reason: "coin_farming", riskScore: 40, createdAt: "2026-12-14T08:00:00Z" }),
      flag({ id: "a3", reason: "coin_farming", riskScore: 85, status: "dismissed" }),
      flag({ id: "a4", reason: "referral_farming", riskScore: 70 }),
    ],
    plagiarismCases: toPlagiarismCaseList([
      {
        id: "p1",
        status: "open",
        accused_novel: { title: "Salinan", slug: "salinan" },
        original_title: "Asli",
        similarity: 0.95,
        created_at: "2026-12-15T09:00:00Z",
      },
      { id: "p2", status: "confirmed", created_at: "2026-12-13T09:00:00Z" },
    ]).cases,
    plagiarismStats: toPlagiarismStats({
      open: 1,
      reviewing: 1,
      confirmed: 1,
      rejected: 0,
      total: 3,
      daily: [{ date: "2026-12-15", count: 1 }],
    }),
  });

  const byKey = Object.fromEntries(
    summary.categories.map((item) => [item.key, item]),
  );
  assert.equal(byKey.bot_scraper.open, 1);
  assert.equal(byKey.bot_scraper.high, 1);
  assert.equal(byKey.coin_farming.open, 1);
  assert.equal(byKey.coin_farming.total, 2);
  // Stats win for plagiarism counts (open + reviewing actionable).
  assert.equal(byKey.plagiarism.open, 2);
  assert.equal(byKey.plagiarism.total, 3);
  assert.equal(byKey.plagiarism.high, 1);
  assert.equal(summary.totalOpen, 1 + 1 + 1 + 2);

  assert.equal(summary.trend.length, 14);
  const last = summary.trend[summary.trend.length - 1];
  assert.equal(last.date, "2026-12-15");
  // Trend counts signals that arrived that day, closed ones too.
  assert.equal(last.abuse, 3);
  assert.equal(last.plagiarism, 1);
  assert.equal(last.total, 4);

  // Highest severity first across both systems; closed items out.
  assert.deepEqual(
    summary.queue.map((item) => item.id),
    ["p1", "a1", "a4", "a2"],
  );
  assert.equal(summary.queue[0].href, "/admin/plagiarism");
  assert.equal(summary.queue[0].novelSlug, "salinan");
  assert.match(summary.queue[1].evidence, /1200 req/);
  assert.equal(summary.queue[1].userId, "u");
  assert.equal(summary.queue[1].href, "/admin/anti-abuse");
});

test("aggregate without stats derives plagiarism from cases", () => {
  const summary = aggregateAdminMonitoring({
    abuseFlags: [],
    plagiarismCases: toPlagiarismCaseList([
      { id: "p1", status: "reviewing", created_at: "2026-12-15T00:00:00Z" },
      { id: "p2", status: "rejected", created_at: "2026-12-15T01:00:00Z" },
    ]).cases,
    plagiarismStats: null,
  });
  const plag = summary.categories.find((item) => item.key === "plagiarism")!;
  assert.equal(plag.open, 1);
  assert.equal(plag.total, 2);
  assert.equal(summary.trend[summary.trend.length - 1].plagiarism, 2);
});

test("aggregate: abuse-stats trend wins, plagiarism flag twin deduped", () => {
  const summary = aggregateAdminMonitoring({
    abuseFlags: [
      flag({
        id: "twin",
        reason: "plagiarism",
        riskScore: 95,
        evidence: JSON.stringify({ case_id: "p1", detector: "shingle_similarity" }),
      }),
      flag({ id: "a1", reason: "scraper_bot", riskScore: 90 }),
    ],
    abuseTrend: [
      { date: "2026-12-14", total: 5, byReason: { plagiarism: 2, scraper_bot: 3 } },
      { date: "2026-12-15", total: 4, byReason: { plagiarism: 1, coin_farming: 3 } },
    ],
    plagiarismCases: toPlagiarismCaseList([
      {
        id: "p1",
        source: "auto_scan",
        status: "open",
        accused_novel_slug: "salinan",
        accused_novel_title: "Salinan",
        similarity: 0.9,
        created_at: "2026-12-15T09:00:00Z",
      },
    ]).cases,
    plagiarismStats: null,
  });
  // The flag twin of case p1 is not double-listed in the queue.
  assert.deepEqual(
    summary.queue.map((item) => item.id).sort(),
    ["a1", "p1"],
  );
  const last = summary.trend[summary.trend.length - 1];
  assert.equal(last.date, "2026-12-15");
  // Abuse trend excludes plagiarism-reason flags (4 - 1).
  assert.equal(last.abuse, 3);
  assert.equal(last.plagiarism, 1);
});
