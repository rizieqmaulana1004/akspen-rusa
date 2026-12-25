// Regression tests for the "+true coins" check-in toast bug.
// Run: node --test lib/checkInToast.test.ts
// Verify manually with a NEW account: register, open the profile
// menu, tap Check-in — toast must read "Check-in berhasil: +10
// koin" (amount from the server), never "+true koin"; tapping again
// the same day shows the already-checked-in message, button disabled.
import assert from "node:assert/strict";
import test from "node:test";
import {
  checkInToast,
  normalizeCheckInGranted,
  parseStreakCheckIn,
} from "./checkInToast.ts";

const id = { done: "Check-in berhasil", already: "Sudah check-in hari ini", coins: "koin" };
const en = { done: "Check-in successful", already: "Already checked in today", coins: "coins" };

test("granted amount renders as a number, both languages", () => {
  assert.equal(checkInToast(10, id), "Check-in berhasil: +10 koin");
  assert.equal(checkInToast(10, en), "Check-in successful: +10 coins");
});

test("old logic reproduces the bug; normalized payload fixes it", () => {
  // Pre-fix toast interpolated the API's boolean `granted` directly
  // as if it were the coin amount. Reproduce that exact string so
  // the regression is pinned, then show the fixed pipeline
  // (normalizeCheckInGranted -> checkInToast) on the same payloads.
  const legacyToast = (granted: unknown) =>
    granted ? `${en.done}: +${granted} ${en.coins}` : en.already;
  assert.equal(legacyToast(true), "Check-in successful: +true coins");

  // Current backend contract: granted boolean + amount number.
  assert.equal(normalizeCheckInGranted({ granted: true, amount: 10 }), 10);
  assert.equal(
    checkInToast(normalizeCheckInGranted({ granted: true, amount: 10 }), en),
    "Check-in successful: +10 coins",
  );
  // Same-day replay: amount 0 is authoritative, never "+true".
  assert.equal(normalizeCheckInGranted({ granted: false, amount: 0 }), 0);
  assert.equal(
    checkInToast(normalizeCheckInGranted({ granted: false, amount: 0 }), id),
    id.already,
  );
  // Pre-amount backend shape still yields the daily amount, and a
  // server-sent amount always wins over the boolean fallback.
  assert.equal(normalizeCheckInGranted({ granted: true }), 10);
  assert.equal(normalizeCheckInGranted({ granted: true, amount: 25 }), 25);
  assert.equal(normalizeCheckInGranted({ granted: false }), 0);
  assert.equal(normalizeCheckInGranted(null), 0);
  assert.equal(normalizeCheckInGranted({ granted: true, amount: NaN }), 10);
});

test("boolean granted (old backend shape) never renders +true", () => {
  // This is the exact value that produced "+true coins" before the
  // normalization fix; the toast must degrade to the already text.
  assert.equal(checkInToast(true, en), "Already checked in today");
  assert.equal(checkInToast(true, id), "Sudah check-in hari ini");
  assert.ok(!checkInToast(true, en).includes("true"));
});

test("zero / junk granted means already checked in", () => {
  for (const v of [0, -5, NaN, undefined, null, "10", {}]) {
    assert.equal(checkInToast(v, id), id.already, String(v));
  }
});

test("streak check-in payload parses the real backend fields (+0 bug)", () => {
  // Exact shape of POST /me/streak/check-in (backend checkin.go):
  // checkin_coins/bonus_coins, streak as the view object. The old
  // frontend read `amount` + numeric `streak`, so the toast said
  // "+0 koin (rentetan 0 hari)" while the coins really landed.
  const fresh = parseStreakCheckIn({
    streak: { current_streak: 3, longest_streak: 5, today_checked_in: true },
    balance: 140,
    paid_balance: 100,
    free_balance: 40,
    checkin_coins: 10,
    bonus_coins: 0,
    already_checked_in: false,
  });
  assert.deepEqual(fresh, {
    amount: 10,
    bonusCoins: 0,
    streak: 3,
    balance: 140,
    alreadyCheckedIn: false,
  });

  // Bonus day: the toast total includes the bonus ("Termasuk
  // bonus rentetan …"), so amount is daily + bonus.
  const bonusDay = parseStreakCheckIn({
    streak: { current_streak: 7 },
    balance: 170,
    checkin_coins: 10,
    bonus_coins: 20,
    already_checked_in: false,
  });
  assert.equal(bonusDay.amount, 30);
  assert.equal(bonusDay.bonusCoins, 20);
  assert.equal(bonusDay.streak, 7);

  // Same-day replay grants nothing and says so.
  const replay = parseStreakCheckIn({
    streak: { current_streak: 7 },
    balance: 170,
    checkin_coins: 0,
    bonus_coins: 0,
    already_checked_in: true,
  });
  assert.equal(replay.amount, 0);
  assert.equal(replay.alreadyCheckedIn, true);
  assert.equal(replay.streak, 7);

  // Junk payloads degrade to zeros, never NaN/undefined in a toast.
  for (const v of [null, undefined, "x", 42, {}]) {
    const parsed = parseStreakCheckIn(v);
    assert.equal(parsed.amount, 0, String(v));
    assert.equal(parsed.streak, 0, String(v));
    assert.equal(parsed.alreadyCheckedIn, false, String(v));
  }
});
