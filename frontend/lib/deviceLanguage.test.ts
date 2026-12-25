// Device language detection — run: node --test lib/deviceLanguage.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  detectLanguageFromHeader,
  detectLanguageFromList,
} from "./deviceLanguage.ts";

test("Indonesian devices get Indonesian", () => {
  assert.equal(detectLanguageFromHeader("id-ID,id;q=0.9,en;q=0.8"), "id");
  assert.equal(detectLanguageFromList(["id-ID", "en-US"]), "id");
  assert.equal(detectLanguageFromList(["ms-MY"]), "id");
});

test("English devices get English", () => {
  assert.equal(detectLanguageFromHeader("en-US,en;q=0.9"), "en");
  assert.equal(detectLanguageFromList(["en-GB"]), "en");
});

test("q weights decide, unsupported languages fall through", () => {
  assert.equal(detectLanguageFromHeader("en;q=0.5,id;q=0.9"), "id");
  assert.equal(detectLanguageFromHeader("ja-JP,ja;q=0.9,en;q=0.8"), "en");
  assert.equal(detectLanguageFromList(["ja-JP", "id-ID"]), "id");
});

test("no signal defaults to Indonesian, unsupported explicit falls to English", () => {
  assert.equal(detectLanguageFromHeader(null), "id");
  assert.equal(detectLanguageFromHeader(""), "id");
  assert.equal(detectLanguageFromHeader("fr-FR,fr;q=0.9"), "en");
  assert.equal(detectLanguageFromList([]), "id");
  assert.equal(detectLanguageFromList(undefined), "id");
});
