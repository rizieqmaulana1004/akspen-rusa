import assert from "node:assert/strict";
import { test } from "node:test";

import {
  MAX_TITLE_WORDS,
  countTitleWords,
  titleExcessWords,
  titleWithinLimit,
} from "./titleLimit.ts";

// Run: node --test lib/titleLimit.test.ts

const words = (n: number) => Array.from({ length: n }, () => "kata").join(" ");

test("title cap is 15 words", () => {
  assert.equal(MAX_TITLE_WORDS, 15);
  assert.equal(titleWithinLimit(words(14)), true);
  assert.equal(titleWithinLimit(words(15)), true);
  assert.equal(titleWithinLimit(words(16)), false);
  assert.equal(titleExcessWords(words(15)), 0);
  assert.equal(titleExcessWords(words(18)), 3);
});

test("counting splits on any whitespace run", () => {
  assert.equal(countTitleWords(""), 0);
  assert.equal(countTitleWords("   \n\t  "), 0);
  assert.equal(countTitleWords("  Senja   di\nPeron\tTua  "), 4);
  assert.equal(countTitleWords("Satu-Dua Tiga."), 2);
});
