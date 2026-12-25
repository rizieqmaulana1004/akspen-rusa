// Run: node --test lib/coinBalance.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { parseCoinBalanceSplit } from "./coinBalance.ts";

test("split from top-level fields", () => {
  assert.deepEqual(
    parseCoinBalanceSplit({ balance: 150, paid_balance: 100, free_balance: 50 }),
    { paid: 100, free: 50 },
  );
  assert.deepEqual(
    parseCoinBalanceSplit({ purchased_coins: 7, bonus_balance: 3 }),
    { paid: 7, free: 3 },
  );
});

test("split from nested breakdown", () => {
  assert.deepEqual(
    parseCoinBalanceSplit({ balance: 10, balance_breakdown: { paid: 6, free: 4 } }),
    { paid: 6, free: 4 },
  );
});

test("no split invented when API only sends a total", () => {
  assert.equal(parseCoinBalanceSplit({ balance: 150 }), null);
  assert.equal(parseCoinBalanceSplit({ balance: 150, paid_balance: 100 }), null);
  assert.equal(parseCoinBalanceSplit(null), null);
  assert.equal(parseCoinBalanceSplit("150"), null);
});
