import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const coins = readFileSync(new URL("../components/CoinsClient.tsx", import.meta.url), "utf8");
const payout = readFileSync(new URL("../components/PayoutPanel.tsx", import.meta.url), "utf8");

test("coins A: balance blur card, pill tabs, framed packages", () => {
  assert.match(coins, /rounded-\[20px\] bg-navy/);
  assert.match(coins, /payout\.available/);
  assert.match(coins, /rounded-full border border-ink\/10 bg-white p-1 shadow-card/);
  // Active pill is the sliding indicator now (2026-12-20 motion pass).
  assert.match(coins, /aks-slide-indicator[^"]*bg-ice-calm/);
  assert.match(coins, /font-bold text-white/);
  assert.match(coins, /border-2 border-ice-calm/);
  assert.match(coins, /md:grid-cols-3 xl:grid-cols-4/);
});

test("coins B/C: compact payout card and icon history rows", () => {
  assert.match(payout, /rounded-2xl border border-ink\/10 bg-white p-4 shadow-card/);
  assert.match(payout, /savedDestination/);
  assert.match(coins, /divide-y divide-ink\/10/);
  assert.ok(coins.includes("`+${formatCount(order.coins"));
});

test("held coins shown separately only when non-zero", () => {
  assert.match(coins, /held\.holding > 0 \|\| held\.review > 0 \|\| held\.frozen/);
  assert.match(coins, /cn\.heldCoins/);
  assert.match(payout, /summary\.pendingReviewCoins > 0/);
  assert.match(payout, /summary\.earnedFrozen/);
  assert.match(payout, /summary\.holdingCoins > 0/);
});

test("coins copy concise: no long subtitle, detail collapsible", () => {
  assert.ok(!coins.includes('t["cn.subtitle"]'));
  assert.match(payout, /<details/);
  assert.match(payout, /payout\.details/);
  assert.ok(!payout.includes('className="aks-meta mt-1 max-w-2xl leading-6"'));
});
