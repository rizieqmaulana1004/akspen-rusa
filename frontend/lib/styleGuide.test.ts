// Unit tests: node --test lib/styleGuide.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkSpellingChoices,
  createStyleGuide,
  findGlossaryTerm,
  kataToGlossaryTerm,
  mergeGlossaryFromKata,
  normalizeStyleGuide,
  parseStyleGuide,
  serializeStyleGuide,
  styleGuideConsistencyInputs,
  upsertCharacterVoice,
  upsertSpellingChoice,
} from "./styleGuide.ts";

test("create + normalize: defaults, trimming, dedupe", () => {
  const guide = createStyleGuide({
    title: "  Panduan Novelovia  ",
    glossary: [
      { term: "Aether", definition: "energi sihir", aliases: [], category: "sihir", note: "" },
      { term: "aether", definition: "", aliases: ["Eter"], category: "", note: "" },
      { term: "  ", definition: "", aliases: [], category: "", note: "" },
    ],
  });
  assert.equal(guide.version, 1);
  assert.equal(guide.language, "id");
  assert.equal(guide.title, "Panduan Novelovia");
  assert.equal(guide.glossary.length, 1);
  assert.deepEqual(guide.glossary[0].aliases, ["Eter"]);
  assert.equal(normalizeStyleGuide(null).glossary.length, 0);
  assert.equal(normalizeStyleGuide("nope").language, "id");
});

test("serialize/parse round-trip", () => {
  const guide = createStyleGuide({
    novelId: "novel-1",
    spellingChoices: [{ preferred: "di mana", avoid: ["dimana"], note: "" }],
    glossary: [
      { term: "Aether", definition: "energi", aliases: ["Eter"], category: "sihir", note: "" },
    ],
    characterVoices: [
      {
        characterId: "tokoh-1",
        characterName: "Raka",
        voice: "santai, ceplas-ceplos",
        speechPatterns: ["memanggil semua orang 'bro'"],
        catchphrases: ["Gas!"],
        avoid: ["bahasa formal"],
        note: "",
      },
    ],
  });
  const json = serializeStyleGuide(guide);
  const parsed = parseStyleGuide(json);
  assert.equal(parsed.ok, true);
  if (parsed.ok) assert.deepEqual(parsed.guide, guide);
  // Compact form parses too, and already-parsed objects are accepted.
  assert.equal(parseStyleGuide(serializeStyleGuide(guide, false)).ok, true);
  assert.equal(parseStyleGuide(JSON.parse(json)).ok, true);
});

test("parse rejects bad documents with error codes, never throws", () => {
  assert.deepEqual(parseStyleGuide(""), { ok: false, error: "empty-document" });
  assert.deepEqual(parseStyleGuide("{rusak"), { ok: false, error: "invalid-json" });
  assert.deepEqual(parseStyleGuide("[1,2]"), { ok: false, error: "not-an-object" });
  assert.deepEqual(parseStyleGuide('{"version":2}'), {
    ok: false,
    error: "unsupported-version:2",
  });
  // Missing version = v1, unknown fields dropped, junk entries skipped.
  const lenient = parseStyleGuide(
    '{"title":"X","asing":true,"glossary":[{"term":"Mana"},42,null]}',
  );
  assert.equal(lenient.ok, true);
  if (lenient.ok) {
    assert.equal(lenient.guide.glossary.length, 1);
    assert.equal("asing" in lenient.guide, false);
  }
});

test("mergeGlossaryFromKata: adds new, fills blanks, keeps curated text", () => {
  const guide = createStyleGuide({
    glossary: [
      { term: "Aether", definition: "definisi kurasi editor", aliases: [], category: "", note: "" },
    ],
  });
  const merged = mergeGlossaryFromKata(guide, [
    { term: "aether", definition: "definisi dari Kata", category: "sihir", aliases: ["Eter"] },
    { name: "Mana", meaning: "energi hidup" },
    "Prana",
    { term: "  " },
  ]);
  assert.equal(guide.glossary.length, 1); // immutable
  assert.deepEqual(merged.glossary.map((g) => g.term), ["Aether", "Mana", "Prana"]);
  assert.equal(merged.glossary[0].definition, "definisi kurasi editor");
  assert.equal(merged.glossary[0].category, "sihir"); // blank filled
  assert.deepEqual(merged.glossary[0].aliases, ["Eter"]);
  assert.equal(merged.glossary[1].definition, "energi hidup");

  const overwritten = mergeGlossaryFromKata(
    guide,
    [{ term: "Aether", definition: "definisi baru" }],
    { overwrite: true },
  );
  assert.equal(overwritten.glossary[0].definition, "definisi baru");
});

test("kataToGlossaryTerm accepts caller shapes", () => {
  assert.equal(kataToGlossaryTerm("Mana")?.term, "Mana");
  assert.equal(kataToGlossaryTerm({ title: "Mana", description: "x" })?.definition, "x");
  assert.equal(kataToGlossaryTerm(""), null);
  assert.equal(kataToGlossaryTerm({}), null);
});

test("upserts replace by identity, findGlossaryTerm matches alias/diacritics", () => {
  let guide = createStyleGuide();
  guide = upsertSpellingChoice(guide, {
    preferred: "di mana",
    avoid: ["dimana"],
    note: "",
  });
  guide = upsertSpellingChoice(guide, {
    preferred: "Di Mana",
    avoid: ["dimana", "di-mana"],
    note: "kata tanya",
  });
  assert.equal(guide.spellingChoices.length, 1);
  assert.deepEqual(guide.spellingChoices[0].avoid, ["dimana", "di-mana"]);

  guide = upsertCharacterVoice(guide, {
    characterId: "t1",
    characterName: "Séna",
    voice: "lembut",
    speechPatterns: [],
    catchphrases: [],
    avoid: [],
    note: "",
  });
  guide = upsertCharacterVoice(guide, {
    characterId: "t1",
    characterName: "Séna",
    voice: "lembut tapi tegas",
    speechPatterns: [],
    catchphrases: [],
    avoid: [],
    note: "",
  });
  assert.equal(guide.characterVoices.length, 1);
  assert.equal(guide.characterVoices[0].voice, "lembut tapi tegas");

  guide = mergeGlossaryFromKata(guide, [
    { term: "Séna", aliases: ["Sang Penyembuh"] },
  ]);
  assert.equal(findGlossaryTerm(guide, "sena")?.term, "Séna");
  assert.equal(findGlossaryTerm(guide, "sang penyembuh")?.term, "Séna");
  assert.equal(findGlossaryTerm(guide, "tidak ada"), null);
});

test("checkSpellingChoices counts avoided spellings whole-word", () => {
  const guide = createStyleGuide({
    spellingChoices: [
      { preferred: "di mana", avoid: ["dimana"], note: "" },
      { preferred: "Aether", avoid: ["eter"], note: "" },
    ],
  });
  const violations = checkSpellingChoices(
    "Dimana dia? Ia bertanya dimana-mana soal eter dan keterbatasan.",
    guide,
  );
  // "dimana-mana" counts (hyphen boundary), "keterbatasan" does not.
  assert.deepEqual(violations, [
    { preferred: "di mana", found: "dimana", count: 2 },
    { preferred: "Aether", found: "eter", count: 1 },
  ]);
  assert.deepEqual(checkSpellingChoices("Teks bersih.", guide), []);
});

test("styleGuideConsistencyInputs bridges to editorChecks shapes", () => {
  const guide = mergeGlossaryFromKata(
    upsertCharacterVoice(createStyleGuide(), {
      characterId: null,
      characterName: "Raka",
      voice: "",
      speechPatterns: [],
      catchphrases: [],
      avoid: [],
      note: "",
    }),
    [{ term: "Aether", aliases: ["Eter"] }],
  );
  assert.deepEqual(styleGuideConsistencyInputs(guide), {
    glossary: [{ term: "Aether", aliases: ["Eter"] }],
    characters: [{ name: "Raka", aliases: [] }],
  });
});
