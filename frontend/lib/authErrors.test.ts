// Unit tests for lib/authErrors.ts — run: node --test lib/authErrors.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { authErrorField, authErrorKey } from "./authErrors.ts";
import { dictionaries } from "./dictionaries.ts";

test("specific backend codes map to specific messages", () => {
  assert.equal(authErrorKey({ status: 409, code: "email_taken" }), "authEmailTaken");
  assert.equal(authErrorKey({ status: 400, code: "password_too_short" }), "passwordTooShort");
  assert.equal(authErrorKey({ status: 400, code: "password_too_long" }), "passwordTooLong");
  assert.equal(authErrorKey({ status: 400, code: "invalid_email" }), "invalidEmail");
  assert.equal(authErrorKey({ status: 400, code: "invalid_display_name" }), "nameTooShort");
  assert.equal(authErrorKey({ status: 400, code: "display_name_too_long" }), "nameTooLong");
  assert.equal(authErrorKey({ status: 400, code: "invalid_language" }), "authInvalidLanguage");
  assert.equal(authErrorKey({ status: 400, code: "invalid_role" }), "authInvalidRole");
  assert.equal(authErrorKey({ status: 400, code: "invalid_referral_code" }), "authInvalidReferral");
  assert.equal(authErrorKey({ status: 429, code: "rate_limited" }), "authRateLimited");
  assert.equal(authErrorKey({ status: 403, code: "account_suspended" }), "authAccountSuspended");
  assert.equal(authErrorKey({ status: 401, code: "invalid_credentials" }), "authInvalidCredentials");
});

test("network/CORS failure is not blamed on the form", () => {
  // fetch blocked by CORS preflight or unreachable API host.
  assert.equal(authErrorKey(new TypeError("Failed to fetch")), "authNetworkError");
});

test("timeout and server errors say so", () => {
  assert.equal(authErrorKey({ status: 503, code: "timeout" }), "authTimeout");
  assert.equal(authErrorKey({ status: 500, code: "internal" }), "authServerError");
  assert.equal(authErrorKey({ status: 503, code: "database_unavailable" }), "authServerError");
  assert.equal(authErrorKey({ status: 502, code: "" }), "authServerError");
});

test("unknown failures keep the generic fallback", () => {
  assert.equal(authErrorKey(new Error("boom")), "authError");
  assert.equal(authErrorKey(null), "authError");
  assert.equal(authErrorKey({ status: 400, code: "something_new" }), "authError");
});

test("every mapped key exists in ID", () => {
  const keys = [
    "authEmailTaken", "authInvalidCredentials", "authRateLimited",
    "authInvalidReferral", "authAccountSuspended", "authInvalidBody",
    "authInvalidRole", "authInvalidLanguage", "authNetworkError",
    "authTimeout", "authServerError", "authError", "invalidEmail",
    "passwordTooShort", "passwordTooLong", "nameTooShort", "nameTooLong",
    "authInvalidAccountType", "fullNameInvalid", "fullNameTooLong",
    "usernameInvalid", "usernameTaken", "passwordConfirmationMismatch",
    "paymentRequired", "paymentDestinationInvalid", "paymentNameMismatch",
    "authGoogleEmailExists", "authGoogleFailed", "authGoogleExpired",
    "authAccessCodeRequired", "authAccessCodeInvalid",
    "authAccessCodeExpired", "authAccessCodeUsed",
  ] as const;
  for (const key of keys) {
    assert.ok(dictionaries.id[key].length > 0, `id.${key}`);
  }
});

test("register-flow server codes map to specific messages + fields", () => {
  const cases = [
    ["invalid_account_type", "authInvalidAccountType", "accountType"],
    ["invalid_full_name", "fullNameInvalid", "fullName"],
    ["full_name_too_long", "fullNameTooLong", "fullName"],
    ["invalid_username", "usernameInvalid", "username"],
    ["username_taken", "usernameTaken", "username"],
    ["email_taken", "authEmailTaken", "email"],
    ["password_confirmation_mismatch", "passwordConfirmationMismatch", "passwordConfirmation"],
    ["payment_required", "paymentRequired", "payment"],
    ["invalid_destination", "paymentDestinationInvalid", "paymentDestination"],
    ["payment_name_mismatch", "paymentNameMismatch", "paymentAccountName"],
    ["email_exists", "authGoogleEmailExists", null],
    ["access_code_required", "authAccessCodeRequired", "accessCode"],
    ["invalid_access_code", "authAccessCodeInvalid", "accessCode"],
    ["access_code_expired", "authAccessCodeExpired", "accessCode"],
    ["access_code_used", "authAccessCodeUsed", "accessCode"],
  ] as const;
  for (const [code, key, field] of cases) {
    assert.equal(authErrorKey({ status: 400, code }), key, code);
    assert.equal(authErrorField({ status: 400, code }), field, code);
  }
  assert.equal(authErrorField(new TypeError("Failed to fetch")), null);
  assert.equal(authErrorField(null), null);
});
