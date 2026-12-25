// Satu bahasa saja: Indonesia (Rizieq, 2026-12-25). Dictionary
// Inggris sudah dihapus; yang dijaga di sini: hanya ada
// dictionary id, judul tab Indonesia tanpa emdash, nama bahasa
// konten terbaca Indonesia, alias perintah editor Indonesia,
// dan pesan validasi auth ada sebagai kunci dictionary.
// Run: node --test lib/i18n.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { dictionaries } from "./dictionaries.ts";

test("only the Indonesian dictionary exists", () => {
  assert.deepEqual(Object.keys(dictionaries), ["id"]);
  assert.ok(Object.keys(dictionaries.id).length > 0);
});

test("home tab title is Indonesian, no emdash", () => {
  assert.match(dictionaries.id.homeTabTitle, /AKSPEN RUSA/);
  assert.doesNotMatch(dictionaries.id.homeTabTitle, /—/);
});

test("content language names read in Indonesian", () => {
  assert.equal(dictionaries.id.languageId, "Bahasa Indonesia");
  assert.equal(dictionaries.id.languageEn, "Bahasa Inggris");
});

test("editor command aliases are Indonesian", () => {
  assert.equal(dictionaries.id.cmdAliasUnderline, "garis-bawah");
  assert.ok(dictionaries.id.cmdAliasStrike.length > 0);
  assert.ok(dictionaries.id.cmdAliasUndo.length > 0);
  assert.ok(dictionaries.id.cmdAliasRedo.length > 0);
});

test("auth validation messages exist as dictionary keys (error codes)", () => {
  // AuthForm stores these keys and renders t[key].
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
  }
});
