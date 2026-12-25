// Anti-plagiarism contract mappers: nested/flat novel refs,
// evidence shapes, similarity normalization, open-case counting.
// Run: node --test lib/plagiarism.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  derivePlagiarismStats,
  mergePlagiarismStats,
  normalizeSimilarity,
  plagiarismOpenCount,
  toPlagiarismCase,
  toPlagiarismCaseList,
  toPlagiarismClaimList,
  toPlagiarismStats,
} from "./plagiarism.ts";

test("normalizeSimilarity keeps 0..1, reads >1 as percent, null when absent", () => {
  assert.equal(normalizeSimilarity(0.87), 0.87);
  assert.equal(normalizeSimilarity(87), 0.87);
  assert.equal(normalizeSimilarity("0.5"), 0.5);
  assert.equal(normalizeSimilarity(0), 0);
  assert.equal(normalizeSimilarity(undefined), null);
  assert.equal(normalizeSimilarity("banyak"), null);
  assert.equal(normalizeSimilarity(-1), null);
});

test("detection case: nested novels, chapter pairs with excerpts", () => {
  const item = toPlagiarismCase({
    id: "case-1",
    source: "detection",
    status: "open",
    accused_novel: {
      id: "n1",
      title: "Salinan",
      slug: "salinan",
      author: { id: "u1", display_name: "Penyalin" },
    },
    original_novel: {
      id: "n2",
      title: "Asli",
      slug: "asli",
      author_name: "Penulis Asli",
    },
    similarity: 0.92,
    shared_shingles: 140,
    evidence: {
      chapter_pairs: [
        {
          accused_chapter: { number: 3, title: "Awal" },
          original_chapter: { number: 1, title: "Mula" },
          similarity: 0.95,
          excerpts: [
            { accused_text: "kutipan salinan", original_text: "kutipan asli" },
          ],
        },
      ],
    },
    created_at: "2026-12-15T00:00:00Z",
  });
  assert.equal(item.accused.title, "Salinan");
  assert.equal(item.accused.authorName, "Penyalin");
  assert.equal(item.original?.title, "Asli");
  assert.equal(item.similarity, 0.92);
  assert.equal(item.sharedShingles, 140);
  assert.equal(item.evidence.pairs.length, 1);
  assert.equal(item.evidence.pairs[0].accusedLabel, "3 — Awal");
  assert.equal(item.evidence.pairs[0].originalLabel, "1 — Mula");
  assert.equal(item.evidence.pairs[0].excerpts[0].accused, "kutipan salinan");
  assert.equal(item.evidence.pairs[0].excerpts[0].original, "kutipan asli");
});

test("claim case: flat fields, string evidence, claimant object", () => {
  const item = toPlagiarismCase({
    case: {
      id: 7,
      source: "claim",
      status: "reviewing",
      accused_novel_id: "n9",
      accused_title: "Diduga Menyalin",
      accused_slug: "diduga",
      accused_author_name: "Terduga",
      original_title: "Karya Saya",
      evidence: "Bab 1-5 identik.",
      evidence_url: "https://example.com/asli",
      claimant: { id: "u9", display_name: "Saya", email: "saya@example.com" },
    },
  });
  assert.equal(item.id, "7");
  assert.equal(item.accused.title, "Diduga Menyalin");
  assert.equal(item.original?.title, "Karya Saya");
  assert.equal(item.similarity, null);
  assert.deepEqual(item.evidence.notes, ["Bab 1-5 identik."]);
  assert.equal(item.evidence.url, "https://example.com/asli");
  assert.equal(item.claimantName, "Saya");
});

test("missing original stays null; decided flags map through", () => {
  const item = toPlagiarismCase({
    id: "c2",
    status: "confirmed",
    novel: { id: "n1", title: "X", slug: "x" },
    decision_reason: "Terbukti menyalin.",
    takedown: true,
    redirect_earnings: false,
  });
  assert.equal(item.original, null);
  assert.equal(item.decisionReason, "Terbukti menyalin.");
  assert.equal(item.takedown, true);
  assert.equal(item.redirectEarnings, false);
});

test("open count prefers the server count, else counts open rows", () => {
  const counted = toPlagiarismCaseList({
    open_count: 5,
    cases: [{ id: "1", status: "open" }],
  });
  assert.equal(plagiarismOpenCount(counted), 5);
  const local = toPlagiarismCaseList([
    { id: "1", status: "open" },
    { id: "2", status: "reviewing" },
    { id: "3", status: "open" },
  ]);
  assert.equal(plagiarismOpenCount(local), 2);
});

test("my claims map novel, original title, and status", () => {
  const claims = toPlagiarismClaimList({
    claims: [
      {
        id: "k1",
        status: "open",
        novel_id: "n1",
        novel_title: "Salinan",
        novel_slug: "salinan",
        original_title: "Asli Saya",
        evidence_url: "https://example.com/bukti",
        description: "Disalin persis.",
        created_at: "2026-12-15T00:00:00Z",
      },
    ],
  });
  assert.equal(claims.length, 1);
  assert.equal(claims[0].novel.title, "Salinan");
  assert.equal(claims[0].originalTitle, "Asli Saya");
  assert.equal(claims[0].evidenceUrl, "https://example.com/bukti");
  assert.equal(claims[0].description, "Disalin persis.");
});

test("stats mapper: counts, daily series, last detection", () => {
  const stats = toPlagiarismStats({
    open: 3,
    reviewing: 1,
    confirmed: 2,
    rejected: 4,
    total: 10,
    new_today: 2,
    daily: [
      { date: "2026-12-14", count: 1 },
      { date: "2026-12-15", count: 2 },
    ],
    last_detection: {
      created_at: "2026-12-15T10:00:00Z",
      accused_novel: { title: "Salinan", slug: "salinan" },
      similarity: 0.9,
    },
  });
  assert.equal(stats.open, 3);
  assert.equal(stats.confirmed, 2);
  assert.equal(stats.newToday, 2);
  assert.equal(stats.daily.length, 2);
  assert.equal(stats.lastDetectionAt, "2026-12-15T10:00:00Z");
  assert.equal(stats.lastDetectionTitle, "Salinan");
  assert.equal(stats.lastDetectionSimilarity, 0.9);
});

test("stats mapper: nested totals + by_status variants, absent stays null", () => {
  const stats = toPlagiarismStats({
    totals: { by_status: { open: 5, confirmed: 1 } },
    series: [{ day: "2026-12-15", total: 3 }],
    last_detection_at: "2026-12-15T09:00:00Z",
  });
  assert.equal(stats.open, 5);
  assert.equal(stats.confirmed, 1);
  assert.equal(stats.rejected, null);
  assert.deepEqual(stats.daily, [{ date: "2026-12-15", count: 3 }]);
  assert.equal(stats.lastDetectionAt, "2026-12-15T09:00:00Z");
});

test("derived stats fill gaps when /stats is absent or thin", () => {
  const cases = toPlagiarismCaseList([
    {
      id: "1",
      source: "detection",
      status: "open",
      accused_novel: { title: "A", slug: "a" },
      similarity: 0.8,
      created_at: "2026-12-15T08:00:00Z",
    },
    { id: "2", source: "claim", status: "confirmed", created_at: "2026-12-14T08:00:00Z" },
    { id: "3", source: "detection", status: "rejected", created_at: "2026-12-15T09:00:00Z" },
  ]).cases;
  const derived = derivePlagiarismStats(cases);
  assert.equal(derived.open, 1);
  assert.equal(derived.confirmed, 1);
  assert.equal(derived.rejected, 1);
  assert.equal(derived.daily.length, 14);
  assert.equal(derived.daily[13].count, 2);
  assert.equal(derived.daily[12].count, 1);
  // Newest detection wins, even when already rejected.
  assert.equal(derived.lastDetectionAt, "2026-12-15T09:00:00Z");

  const merged = mergePlagiarismStats(
    toPlagiarismStats({ open: 9 }),
    derived,
  );
  assert.equal(merged.open, 9);
  assert.equal(merged.confirmed, 1);
  assert.equal(merged.daily.length, 14);
  assert.equal(mergePlagiarismStats(null, derived), derived);
});

test("backend actual case: flat source_* refs, overlap excerpts, coins", () => {
  const item = toPlagiarismCase({
    case: {
      id: "c-actual",
      source: "auto_publish",
      status: "confirmed",
      accused_novel_id: "n1",
      accused_novel_slug: "salinan",
      accused_novel_title: "Salinan",
      accused_chapter_number: 3,
      accused_author_id: "u1",
      accused_author_name: "Penyalin",
      source_novel_id: "n2",
      source_novel_slug: "asli",
      source_novel_title: "Asli",
      source_chapter_number: 1,
      original_author_id: "u2",
      original_author_name: "Penulis Asli",
      claimant_id: null,
      similarity: 0.92,
      shared_shingles: 140,
      evidence: {
        detector: "shingle_similarity",
        similarity: 0.92,
        shared_shingles: 140,
        accused_novel: "salinan",
        accused_chapter: 3,
        source_novel: "asli",
        source_chapter: 1,
        overlap_excerpts: ["kutipan verbatim satu", "kutipan dua"],
      },
      takedown_applied: true,
      earnings_total_coins: 500,
      redirected_coins: 320,
      redirect_debt_coins: 180,
      created_at: "2026-12-15T00:00:00Z",
    },
  });
  assert.equal(item.accused.title, "Salinan");
  assert.equal(item.accused.authorName, "Penyalin");
  assert.equal(item.original?.title, "Asli");
  assert.equal(item.original?.slug, "asli");
  assert.equal(item.original?.authorName, "Penulis Asli");
  assert.equal(item.originalAuthorId, "u2");
  assert.equal(item.takedown, true);
  assert.equal(item.redirectEarnings, true);
  assert.equal(item.redirectedCoins, 320);
  assert.equal(item.redirectDebtCoins, 180);
  assert.equal(item.evidence.pairs.length, 1);
  assert.equal(item.evidence.pairs[0].accusedLabel, "3");
  assert.equal(item.evidence.pairs[0].originalLabel, "1");
  assert.equal(
    item.evidence.pairs[0].excerpts[0].accused,
    "kutipan verbatim satu",
  );
  assert.equal(item.evidence.pairs[0].excerpts[0].original, "");
});

test("backend actual claim list: {cases} with evidence fields", () => {
  const claims = toPlagiarismClaimList({
    cases: [
      {
        id: "k-actual",
        source: "claim",
        status: "open",
        accused_novel_id: "n1",
        accused_novel_slug: "salinan",
        accused_novel_title: "Salinan",
        accused_author_name: "Penyalin",
        claimant_id: "u9",
        claimant_name: "Saya",
        evidence: {
          detector: "author_claim",
          original_work_title: "Karya Saya",
          original_work_url: "https://example.com/asli",
          original_novel_slug: "karya-saya",
          description: "Bab 1-5 disalin persis dari karya saya.",
          evidence_excerpt: "kutipan asli saya",
        },
        created_at: "2026-12-15T00:00:00Z",
      },
    ],
  });
  assert.equal(claims.length, 1);
  assert.equal(claims[0].novel.title, "Salinan");
  assert.equal(claims[0].originalTitle, "Karya Saya");
  assert.equal(claims[0].evidenceUrl, "https://example.com/asli");
  assert.equal(claims[0].originalNovelSlug, "karya-saya");
  assert.equal(claims[0].evidenceExcerpt, "kutipan asli saya");
  assert.match(claims[0].description, /disalin persis/);
});

test("backend actual stats: by_status, daily_trend, scan, monitor", () => {
  const stats = toPlagiarismStats({
    period_days: 30,
    by_status: { open: 3, reviewing: 1, confirmed: 2, rejected: 4 },
    by_source: { auto_publish: 5, auto_scan: 2, claim: 3 },
    daily_trend: [
      { date: "2026-12-14", opened: 1, confirmed: 0, rejected: 1 },
      { date: "2026-12-15", opened: 2, confirmed: 1, rejected: 0 },
    ],
    last_detection_at: "2026-12-15T10:00:00Z",
    last_scan: {
      source: "scheduled",
      cases_created: 1,
      flags_created: 1,
      redirects_swept: 0,
      started_at: "2026-12-15T09:00:00Z",
      finished_at: "2026-12-15T09:01:00Z",
    },
    redirect: {
      earnings_total_coins: 500,
      redirected_coins: 320,
      debt_coins: 180,
    },
    monitor: { enabled: true, interval_seconds: 21600 },
  });
  assert.equal(stats.open, 3);
  assert.equal(stats.total, 10);
  assert.equal(stats.newToday, 2);
  assert.deepEqual(stats.daily, [
    { date: "2026-12-14", count: 1 },
    { date: "2026-12-15", count: 2 },
  ]);
  assert.equal(stats.lastDetectionAt, "2026-12-15T10:00:00Z");
  assert.equal(stats.lastScanAt, "2026-12-15T09:01:00Z");
  assert.equal(stats.redirectedCoins, 320);
  assert.equal(stats.redirectDebtCoins, 180);
  assert.equal(stats.monitorEnabled, true);
  assert.equal(stats.monitorIntervalSeconds, 21600);
});
