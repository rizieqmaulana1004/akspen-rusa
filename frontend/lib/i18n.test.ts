// i18n dictionary invariants (Melfisa re-audit, Area B): ID/EN keys
// stay paired, the home tab title and language names exist in both
// languages, and editor command aliases localize instead of leaking
// Indonesian ("garis-bawah/coret/urungkan/ulangi") into EN mode.
// Run: node --test lib/i18n.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { dictionaries } from "./dictionaries.ts";

test("ID and EN dictionaries have identical key sets", () => {
  assert.deepEqual(
    Object.keys(dictionaries.en).sort(),
    Object.keys(dictionaries.id).sort(),
  );
});

test("home tab title is localized in both languages", () => {
  assert.match(dictionaries.id.homeTabTitle, /Tulis ceritamu dan temukan duniamu/);
  assert.match(dictionaries.en.homeTabTitle, /Write your story and find your world/);
  assert.doesNotMatch(dictionaries.id.homeTabTitle, /—/);
  assert.doesNotMatch(dictionaries.en.homeTabTitle, /—/);
  assert.notEqual(dictionaries.id.homeTabTitle, dictionaries.en.homeTabTitle);
});

test("language names read correctly per UI language", () => {
  assert.equal(dictionaries.en.languageId, "Indonesian");
  assert.equal(dictionaries.en.languageEn, "English");
  assert.equal(dictionaries.id.languageId, "Bahasa Indonesia");
  assert.equal(dictionaries.id.languageEn, "Bahasa Inggris");
});

test("editor command aliases localize", () => {
  assert.equal(dictionaries.id.cmdAliasUnderline, "garis-bawah");
  assert.equal(dictionaries.en.cmdAliasUnderline, "underline");
  assert.equal(dictionaries.en.cmdAliasStrike, "strike");
  assert.equal(dictionaries.en.cmdAliasUndo, "undo");
  assert.equal(dictionaries.en.cmdAliasRedo, "redo");
  assert.equal(dictionaries.en.dialogAtParagraphStart, ", at paragraph start");
});

test("auth validation messages exist as dictionary keys (error codes)", () => {
  // AuthForm stores these keys and renders t[key], so a visible
  // error re-localizes when the language switches.
  for (const key of [
    "nameTooShort",
    "invalidEmail",
    "passwordTooShort",
    "passwordRequired",
    "authEmailTaken",
    "authInvalidCredentials",
    "authRateLimited",
    "authError",
  ] as const) {
    assert.ok(dictionaries.id[key].length > 0, `id.${key}`);
    assert.ok(dictionaries.en[key].length > 0, `en.${key}`);
    assert.notEqual(dictionaries.id[key], dictionaries.en[key], key);
  }
});
