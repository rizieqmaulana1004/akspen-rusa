// Unit tests for lib/balanceCache.ts — run: node --test lib/balanceCache.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { balanceCacheKey, parseCachedBalance } from "./balanceCache.ts";

test("cache key is per-account (no cross-account balance leak)", () => {
  assert.notEqual(balanceCacheKey("user-a"), balanceCacheKey("user-b"));
  assert.equal(balanceCacheKey("user-a"), "novelovia:balance:user-a");
});

test("cached balance parse: valid kept, garbage dropped to skeleton", () => {
  assert.equal(parseCachedBalance("120"), 120);
  assert.equal(parseCachedBalance("0"), 0);
  assert.equal(parseCachedBalance("12.9"), 12);
  assert.equal(parseCachedBalance(null), null);
  assert.equal(parseCachedBalance(""), null);
  assert.equal(parseCachedBalance("–"), null);
  assert.equal(parseCachedBalance("-5"), null);
  assert.equal(parseCachedBalance("NaN"), null);
  assert.equal(parseCachedBalance("Infinity"), null);
});
