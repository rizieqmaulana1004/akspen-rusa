// Unit tests for lib/studioStats.ts — run: node --test lib/studioStats.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  averageWordsPerDay,
  computeStreak,
  countWords,
  dailySeries,
  formatWordCount,
  formatWordsCompact,
  normalizeDailyWords,
  readingTimeMinutes,
  targetPercent,
  targetRing,
} from "./studioStats.ts";

test("countWords ignores punctuation-only tokens", () => {
  assert.equal(countWords("Halo, dunia! — ini... tes 123"), 5);
  assert.equal(countWords(""), 0);
  assert.equal(countWords("  \n\t "), 0);
  assert.equal(countWords("satu"), 1);
});

test("formatWordCount groups per locale, clamps negatives", () => {
  assert.equal(formatWordCount(12345, "id"), "12.345");
  assert.equal(formatWordCount(12345, "en"), "12,345");
  assert.equal(formatWordCount(-5), "0");
});

test("formatWordsCompact id/en", () => {
  assert.equal(formatWordsCompact(950, "id"), "950");
  // Compact counts round down to a whole unit, no decimal comma.
  assert.equal(formatWordsCompact(1200, "id"), "1 rb");
  assert.equal(formatWordsCompact(1200, "en"), "1k");
  assert.equal(formatWordsCompact(134999, "id"), "134 rb");
  assert.equal(formatWordsCompact(999999, "id"), "999 rb");
  assert.equal(formatWordsCompact(2000, "id"), "2 rb");
  assert.equal(formatWordsCompact(1_500_000, "id"), "1 jt");
  assert.equal(formatWordsCompact(1_500_000, "en"), "1M");
});

test("targetPercent clamps and handles no target", () => {
  assert.equal(targetPercent(250, 1000), 25);
  assert.equal(targetPercent(1500, 1000), 100);
  assert.equal(targetPercent(500, 0), 0);
  assert.equal(targetPercent(-10, 1000), 0);
});

test("targetRing geometry", () => {
  const half = targetRing(500, 1000, 10);
  assert.equal(half.percent, 50);
  assert.ok(Math.abs(half.circumference - 62.8319) < 0.001);
  assert.ok(Math.abs(half.dashOffset - half.circumference / 2) < 1e-9);
  assert.equal(half.reached, false);
  assert.equal(half.remaining, 500);

  const done = targetRing(1200, 1000, 10);
  assert.equal(done.percent, 100);
  assert.equal(done.dashOffset, 0);
  assert.equal(done.reached, true);
  assert.equal(done.remaining, 0);

  const none = targetRing(300, 0, 10);
  assert.equal(none.percent, 0);
  assert.equal(none.dashOffset, none.circumference);
  assert.equal(none.remaining, 0);
});

const days = (...entries: [string, number][]) =>
  entries.map(([date, words]) => ({ date, words }));

test("streak: consecutive days ending today", () => {
  const s = computeStreak(
    days(["2026-12-11", 100], ["2026-12-12", 200], ["2026-12-13", 50]),
    "2026-12-13",
  );
  assert.deepEqual(s, {
    current: 3,
    longest: 3,
    wroteToday: true,
    lastActiveDate: "2026-12-13",
    totalActiveDays: 3,
  });
});

test("streak: today unwritten keeps yesterday's streak alive", () => {
  const s = computeStreak(days(["2026-12-11", 100], ["2026-12-12", 200]), "2026-12-13");
  assert.equal(s.current, 2);
  assert.equal(s.wroteToday, false);
});

test("streak: gap breaks current, longest remembers the best run", () => {
  const s = computeStreak(
    days(
      ["2026-12-01", 10], ["2026-12-02", 10], ["2026-12-03", 10], ["2026-12-04", 10],
      ["2026-12-12", 10], ["2026-12-13", 10],
    ),
    "2026-12-13",
  );
  assert.equal(s.current, 2);
  assert.equal(s.longest, 4);
  assert.equal(s.totalActiveDays, 6);
});

test("streak: stale last day -> current 0; empty -> all zero", () => {
  assert.equal(computeStreak(days(["2026-12-01", 10]), "2026-12-13").current, 0);
  assert.deepEqual(computeStreak([], "2026-12-13"), {
    current: 0,
    longest: 0,
    wroteToday: false,
    lastActiveDate: null,
    totalActiveDays: 0,
  });
});

test("streak: month boundary, duplicates summed, minWords honored", () => {
  const s = computeStreak(
    days(["2026-11-30", 100], ["2026-12-01", 60], ["2026-12-01", 60], ["2026-12-02", 30]),
    "2026-12-02",
    100,
  );
  // 12-01 sums to 120 (>=100 counts), 12-02 has 30 (<100, does not).
  assert.equal(s.current, 2);
  assert.equal(s.wroteToday, false);
  assert.equal(s.lastActiveDate, "2026-12-01");
});

test("normalizeDailyWords drops invalid dates", () => {
  assert.deepEqual(
    normalizeDailyWords(days(["2026-02-31", 10], ["bukan-tanggal", 5], ["2026-12-13", -3])),
    [{ date: "2026-12-13", words: 0 }],
  );
});

test("dailySeries zero-fills the window ending today", () => {
  assert.deepEqual(dailySeries(days(["2026-12-12", 300]), 3, "2026-12-13"), [
    { date: "2026-12-11", words: 0 },
    { date: "2026-12-12", words: 300 },
    { date: "2026-12-13", words: 0 },
  ]);
});

test("averageWordsPerDay includes zero days", () => {
  assert.equal(
    averageWordsPerDay(days(["2026-12-13", 700]), 7, "2026-12-13"),
    100,
  );
  assert.equal(averageWordsPerDay([], 0, "2026-12-13"), 0);
});

test("readingTimeMinutes", () => {
  assert.equal(readingTimeMinutes(0), 0);
  assert.equal(readingTimeMinutes(50), 1);
  assert.equal(readingTimeMinutes(1000), 5);
});
