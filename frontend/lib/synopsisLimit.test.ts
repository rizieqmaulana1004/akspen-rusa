import assert from "node:assert/strict";
import { test } from "node:test";

import {
  MAX_SYNOPSIS_WORDS,
  countSynopsisWords,
  synopsisExcessWords,
  synopsisWithinLimit,
} from "./synopsisLimit.ts";

// Run: node --test lib/synopsisLimit.test.ts

const words = (n: number) => Array.from({ length: n }, () => "kata").join(" ");

test("synopsis cap is 200 words", () => {
  assert.equal(MAX_SYNOPSIS_WORDS, 200);
  assert.equal(synopsisWithinLimit(words(199)), true);
  assert.equal(synopsisWithinLimit(words(200)), true);
  assert.equal(synopsisWithinLimit(words(201)), false);
  assert.equal(synopsisExcessWords(words(200)), 0);
  assert.equal(synopsisExcessWords(words(215)), 15);
});

test("counting splits on any whitespace run", () => {
  assert.equal(countSynopsisWords(""), 0);
  assert.equal(countSynopsisWords("   \n\t  "), 0);
  assert.equal(countSynopsisWords("  satu   dua\n\ntiga\tempat  "), 4);
  assert.equal(countSynopsisWords("satu-dua tiga."), 2);
});
