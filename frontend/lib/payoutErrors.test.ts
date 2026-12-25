// Unit tests for lib/payoutErrors.ts — run: node --test lib/payoutErrors.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { fillPayoutError, payoutErrorInfo } from "./payoutErrors.ts";
import { dictionaries } from "./dictionaries.ts";

test("below_minimum carries requested, minimum, and shortfall", () => {
  const info = payoutErrorInfo("below_minimum", {
    min_coins: 500,
    requested_coins: 120,
    shortfall_coins: 380,
  });
  assert.equal(info.key, "payout.errBelowMinimum");
  assert.equal(info.params.min, 500);
  assert.equal(info.params.requested, 120);
  assert.equal(info.params.shortfall, 380);
});

test("insufficient_earned carries requested, available, shortfall", () => {
  const info = payoutErrorInfo("insufficient_earned", {
    available_coins: 120,
    requested_coins: 500,
    shortfall_coins: 380,
    earned_balance: 900,
  });
  assert.equal(info.key, "payout.errInsufficient");
  assert.equal(info.params.available, 120);
  assert.equal(info.params.requested, 500);
  assert.equal(info.params.shortfall, 380);
});

test("chargeback debt is named as the cause, with its amount", () => {
  const info = payoutErrorInfo("insufficient_earned", {
    available_coins: 110,
    requested_coins: 500,
    chargeback_debt_coins: 490,
    plagiarism_debt_coins: 0,
  });
  assert.equal(info.key, "payout.errInsufficientChargeback");
  assert.equal(info.params.debt, 490);
  assert.equal(info.params.shortfall, 390);
  // Client-side pre-check: summary fallback numbers, no body.
  const local = payoutErrorInfo("insufficient_earned", null, {
    availableCoins: 110,
    requestedCoins: 500,
    chargebackDebtCoins: 490,
  });
  assert.equal(local.key, "payout.errInsufficientChargeback");
  assert.equal(local.params.debt, 490);
});

test("plagiarism debt and bare debt codes stay specific", () => {
  assert.equal(
    payoutErrorInfo("insufficient_earned", {
      available_coins: 10,
      requested_coins: 500,
      plagiarism_debt_coins: 400,
    }).key,
    "payout.errInsufficientPlagiarism",
  );
  const cb = payoutErrorInfo("chargeback_debt", {
    chargeback_debt_coins: 490,
    available_coins: 110,
  });
  assert.equal(cb.key, "payout.errChargebackDebt");
  assert.equal(cb.params.debt, 490);
  assert.equal(cb.params.available, 110);
  assert.equal(
    payoutErrorInfo("plagiarism_debt", { plagiarism_debt_coins: 70 }).key,
    "payout.errPlagiarismDebt",
  );
});

test("missing numbers fall back to the panel summary", () => {
  const below = payoutErrorInfo(
    "below_minimum",
    {},
    { minCoins: 250, requestedCoins: 50 },
  );
  assert.equal(below.params.min, 250);
  assert.equal(below.params.requested, 50);
  assert.equal(below.params.shortfall, 200);
  assert.equal(
    payoutErrorInfo("insufficient_earned", null, { availableCoins: 7 })
      .params.available,
    7,
  );
});

test("other known codes stay specific, unknown stays generic", () => {
  assert.equal(payoutErrorInfo("invalid_destination", {}).key, "payout.errDestination");
  assert.equal(payoutErrorInfo("destination_required", {}).key, "payout.errDestination");
  assert.equal(payoutErrorInfo("email_verification_required", {}).key, "payout.errEmail");
  assert.equal(payoutErrorInfo("payout_disabled", {}).key, "payout.disabled");
  assert.equal(payoutErrorInfo("whatever", {}).key, "payout.errGeneric");
  assert.equal(payoutErrorInfo("", undefined).key, "payout.errGeneric");
});

test("ID and EN strings name the numbers, never a bare generic", () => {
  const params = {
    min: 500,
    requested: 120,
    shortfall: 380,
    available: 110,
    debt: 490,
    chargebackDebt: 490,
    plagiarismDebt: 70,
    matured: 600,
  };
  for (const lang of ["id", "en"] as const) {
    const t = dictionaries[lang] as unknown as Record<string, string>;
    for (const key of [
      "payout.errBelowMinimum",
      "payout.errInsufficient",
      "payout.errInsufficientChargeback",
      "payout.errInsufficientPlagiarism",
      "payout.errChargebackDebt",
      "payout.errPlagiarismDebt",
      "payout.errAvailableBelowMinimum",
      "payout.chargebackDebtTitle",
      "payout.chargebackDebtBody",
      "payout.chargebackDebtBelowMin",
      "payout.availableBreakdown",
    ]) {
      assert.ok(t[key], `${lang} ${key} missing`);
      const filled = fillPayoutError(t[key], params, String);
      assert.doesNotMatch(filled, /\{\w+\}/, `${lang} ${key}: ${filled}`);
      assert.match(filled, /\d/, `${lang} ${key} has no number`);
    }
    assert.match(
      fillPayoutError(t["payout.errBelowMinimum"], params, String),
      /120.*500.*380|500.*380/,
      `${lang} below-minimum numbers`,
    );
    assert.match(
      fillPayoutError(t["payout.errInsufficientChargeback"], params, String),
      /490/,
      `${lang} chargeback debt amount`,
    );
  }
});
