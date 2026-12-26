// Unit tests for lib/registerFlow.ts — run: node --test lib/registerFlow.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  fullNameProblem,
  isValidUsername,
  normalizeUsername,
  parseAccountType,
  paymentProblem,
  safeNextPath,
} from "./registerFlow.ts";
import { dictionaries } from "./dictionaries.ts";

test("account type parses only reader/creator", () => {
  assert.equal(parseAccountType("reader"), "reader");
  assert.equal(parseAccountType("creator"), "creator");
  assert.equal(parseAccountType("author"), null);
  assert.equal(parseAccountType(""), null);
  assert.equal(parseAccountType(null), null);
});

test("safeNextPath keeps internal paths, rejects off-site tricks", () => {
  assert.equal(safeNextPath("/novel/abc?x=1"), "/novel/abc?x=1");
  assert.equal(safeNextPath("//evil.example"), "/");
  assert.equal(safeNextPath("/\\evil.example"), "/");
  assert.equal(safeNextPath("https://evil.example"), "/");
  assert.equal(safeNextPath("/has space"), "/");
  assert.equal(safeNextPath(null), "/");
  assert.equal(safeNextPath(""), "/");
});

test("username format matches profile settings", () => {
  assert.equal(normalizeUsername(" @Maulana_1 "), "maulana_1");
  assert.ok(isValidUsername("maulana_1"));
  assert.ok(isValidUsername("@abc"));
  assert.ok(!isValidUsername("ab"));
  assert.ok(!isValidUsername("1abc"));
  assert.ok(!isValidUsername("a".repeat(31)));
  assert.ok(!isValidUsername("ada spasi"));
  assert.ok(!isValidUsername("ada-tanda"));
  assert.ok(!isValidUsername(""));
});

test("full name required, capped", () => {
  assert.equal(fullNameProblem(""), "fullNameInvalid");
  assert.equal(fullNameProblem(" A "), "fullNameInvalid");
  assert.equal(fullNameProblem("Rizieq Maulana"), null);
  assert.equal(fullNameProblem("x".repeat(121)), "fullNameTooLong");
});

test("creator payment fields validated per field", () => {
  assert.deepEqual(paymentProblem({ method: "", destination: "" }), {
    method: "paymentMethodRequired",
    destination: "paymentDestinationRequired",
  });
  assert.deepEqual(paymentProblem({ method: "BCA", destination: "123" }), {
    destination: "paymentDestinationInvalid",
  });
  assert.deepEqual(
    paymentProblem({ method: "DANA", destination: "081234567890" }),
    {},
  );
});

test("register-flow dictionary keys exist in ID", () => {
  const keys = [
    "registerChooseTitle", "registerChooseSubtitle", "registerAsReader",
    "registerAsCreator", "registerReaderDesc", "registerCreatorDesc",
    "registerReaderTitle", "registerCreatorTitle", "registerChangeType",
    "registerStepOf", "registerContinue", "registerBack", "fullName",
    "fullNameHint", "fullNameInvalid", "fullNameTooLong", "usernameHint",
    "usernameChecking", "usernameAvailable", "usernameTaken",
    "usernameInvalid", "passwordConfirmation",
    "passwordConfirmationRequired", "passwordConfirmationMismatch",
    "authInvalidAccountType",
    "registerPaymentTitle", "registerPaymentIntro", "paymentMethodRequired",
    "paymentDestinationRequired", "paymentDestinationInvalid",
    "paymentRequired", "paymentNameMismatch", "paymentNameLockedNote",
    "registerSubtitle", "accessCode", "accessCodePlaceholder",
    "accessCodeHint", "accessCodeRequired", "registerLegalNoteBefore",
    "payout.accountNameLockedNote", "admFullName", "admFullNameHint",
    "admFullNameSave", "admFullNameSaved",
  ] as const;
  for (const key of keys) {
    assert.ok(dictionaries.id[key].length > 0, `id.${key}`);
  }
});
