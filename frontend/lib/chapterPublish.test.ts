import assert from "node:assert/strict";
import { test } from "node:test";

import {
  MIN_CHAPTER_WORDS,
  chapterMeetsPublishFloor,
  chapterTooShortDetail,
  missingChapterWords,
} from "./chapterPublish.ts";

test("publish floor is 700 words", () => {
  assert.equal(MIN_CHAPTER_WORDS, 700);
  assert.equal(missingChapterWords(0), 700);
  assert.equal(missingChapterWords(640), 60);
  assert.equal(missingChapterWords(699), 1);
  assert.equal(missingChapterWords(700), 0);
  assert.equal(missingChapterWords(2500), 0);
  assert.equal(chapterMeetsPublishFloor(699), false);
  assert.equal(chapterMeetsPublishFloor(700), true);
});

test("chapter_too_short detail carries the server counts", () => {
  // ApiError-like wrapper and bare payload (accept-all result).
  assert.equal(
    chapterTooShortDetail({
      data: { error: "chapter_too_short", word_count: 640, min_words: 700, missing_words: 60 },
    }),
    "(640/700, -60)",
  );
  assert.equal(
    chapterTooShortDetail({ word_count: 696, min_words: 700, missing_words: 4 }),
    "(696/700, -4)",
  );
  // Missing fields derive from the floor; no counts -> null.
  assert.equal(chapterTooShortDetail({ data: { word_count: 100 } }), "(100/700, -600)");
  assert.equal(chapterTooShortDetail({ data: { error: "chapter_too_short" } }), null);
  assert.equal(chapterTooShortDetail(null), null);
  assert.equal(chapterTooShortDetail(new Error("x")), null);
});

import {
  daysInMonth,
  defaultScheduleParts,
  formatScheduleSummary,
  isFutureSchedule,
  jakartaParts,
  schedulePartsToIso,
} from "./chapterPublish.ts";

test("schedule parts are Asia/Jakarta wall clock", () => {
  // 2026-12-20T12:30:00Z is 19.30 WIB the same day.
  const iso = schedulePartsToIso({ year: 2026, month: 12, day: 20, hour: 19, minute: 30 });
  assert.equal(iso, "2026-12-20T12:30:00.000Z");
  assert.deepEqual(jakartaParts(new Date(iso as string)), {
    year: 2026, month: 12, day: 20, hour: 19, minute: 30,
  });
  // Early Jakarta morning is still the previous UTC day.
  assert.equal(
    schedulePartsToIso({ year: 2027, month: 1, day: 1, hour: 0, minute: 15 }),
    "2026-12-31T17:15:00.000Z",
  );
});

test("invalid schedule parts are rejected", () => {
  assert.equal(daysInMonth(2028, 2), 29);
  assert.equal(daysInMonth(2026, 2), 28);
  assert.equal(schedulePartsToIso({ year: 2026, month: 2, day: 31, hour: 19, minute: 0 }), null);
  assert.equal(schedulePartsToIso({ year: 2026, month: 13, day: 1, hour: 19, minute: 0 }), null);
  assert.equal(schedulePartsToIso({ year: 2026, month: 12, day: 20, hour: 24, minute: 0 }), null);
  assert.equal(schedulePartsToIso({ year: 2026, month: 12, day: 20, hour: 19, minute: 60 }), null);
});

test("schedule must be strictly in the future", () => {
  const now = new Date("2026-12-18T07:00:00.000Z"); // 14.00 WIB
  assert.equal(isFutureSchedule({ year: 2026, month: 12, day: 18, hour: 14, minute: 0 }, now), false);
  assert.equal(isFutureSchedule({ year: 2026, month: 12, day: 18, hour: 13, minute: 59 }, now), false);
  assert.equal(isFutureSchedule({ year: 2026, month: 12, day: 18, hour: 14, minute: 1 }, now), true);
});

test("default schedule: existing future schedule, else tomorrow 19.00 WIB", () => {
  const now = new Date("2026-12-18T07:00:00.000Z");
  assert.deepEqual(defaultScheduleParts("2026-12-20T12:30:00.000Z", now), {
    year: 2026, month: 12, day: 20, hour: 19, minute: 30,
  });
  assert.deepEqual(defaultScheduleParts(null, now), {
    year: 2026, month: 12, day: 19, hour: 19, minute: 0,
  });
  // A past schedule does not resurrect; it falls back to tomorrow.
  assert.deepEqual(defaultScheduleParts("2026-12-01T12:30:00.000Z", now), {
    year: 2026, month: 12, day: 19, hour: 19, minute: 0,
  });
});

test("schedule summary is human and WIB-labelled", () => {
  const parts = { year: 2026, month: 12, day: 20, hour: 19, minute: 30 };
  assert.match(formatScheduleSummary(parts, "id") ?? "", /20 Des 2026, 19\.30 WIB/);
  assert.match(formatScheduleSummary(parts, "en") ?? "", /20 Dec 2026, 19:30 WIB/);
  assert.equal(formatScheduleSummary({ ...parts, day: 31, month: 2 }, "id"), null);
});
