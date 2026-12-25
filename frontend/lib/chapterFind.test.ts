// Unit tests: node --test lib/chapterFind.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { findChapterMatches, stepFindIndex } from "./chapterFind.ts";

test("find: case-insensitive, non-overlapping, rune offsets", () => {
  const matches = findChapterMatches(
    ["Kedai kopi di gang sempit.", "Kopi lagi, KOPI lagi."],
    "kopi",
  );
  assert.deepEqual(
    matches.map((m) => [m.paragraphIndex, m.start, m.end, m.index]),
    [
      [0, 6, 10, 0],
      [1, 0, 4, 1],
      [1, 11, 15, 2],
    ],
  );
  // Overlapping hits collapse to one non-overlapping match.
  assert.equal(findChapterMatches(["aaaa"], "aa").length, 2);
  // Rune offsets, not UTF-16 units, past an astral character.
  assert.deepEqual(findChapterMatches(["🌸 kopi"], "kopi")[0], {
    paragraphIndex: 0,
    start: 2,
    end: 6,
    index: 0,
  });
  assert.deepEqual(findChapterMatches(["kopi"], "  "), []);
  assert.deepEqual(findChapterMatches(["kopi"], "teh"), []);
});

test("find: step wraps both ways", () => {
  assert.equal(stepFindIndex(0, 3, 1), 1);
  assert.equal(stepFindIndex(2, 3, 1), 0);
  assert.equal(stepFindIndex(0, 3, -1), 2);
  assert.equal(stepFindIndex(-1, 3, 1), 0);
  assert.equal(stepFindIndex(0, 0, 1), -1);
});
