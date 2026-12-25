// Tools Belajar: hitung kata, kata berulang, prompt acak,
// kata baku, cek ejaan, normalisasi KBBI.
// Run: node --test lib/toolsBelajar.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  adjacentRepeats,
  randomPracticePrompt,
  repeatedWords,
  textStats,
  PRACTICE_PROMPTS,
} from "./toolsBelajar.ts";
import { bentukBaku } from "./kataBaku.ts";
import { checkEjaan } from "./ejaan.ts";
import { normalizeKbbiEntry, normalizeSuggestions } from "./kbbi.ts";

test("textStats menghitung kata/kalimat/paragraf", () => {
  const stats = textStats("Halo dunia. Ini kalimat kedua!\n\nParagraf baru di sini");
  assert.equal(stats.words, 9);
  assert.equal(stats.sentences, 3);
  assert.equal(stats.paragraphs, 2);
  assert.equal(textStats("").words, 0);
});

test("repeatedWords melewatkan kata fungsi", () => {
  const repeats = repeatedWords(
    "yang dialog yang dialog yang dialog natural natural natural",
  );
  assert.deepEqual(repeats, [
    { word: "dialog", count: 3 },
    { word: "natural", count: 3 },
  ]);
  assert.deepEqual(adjacentRepeats("kata kata lain"), [
    { word: "kata", count: 1 },
  ]);
});

test("prompt acak tidak mengulang prompt tampil", () => {
  const current = PRACTICE_PROMPTS[0];
  assert.notEqual(randomPracticePrompt(current, () => 0), current);
});

test("kata baku lokal", () => {
  assert.equal(bentukBaku("merubah"), "mengubah");
  assert.equal(bentukBaku("aktifitas"), "aktivitas");
  assert.equal(bentukBaku("mengubah"), null);
  assert.equal(bentukBaku("dimana"), "di mana");
  assert.equal(bentukBaku("kemana"), "ke mana");
});

test("cek ejaan menangkap kaidah dasar", () => {
  const findings = checkEjaan(
    "dia pergi kerumah temannya , lalu di tulis surat itu!! aktifitas nya padat",
  );
  const rules = findings.map((f) => f.rule);
  assert.ok(rules.includes("Kata depan di/ke"), rules.join(","));
  assert.ok(rules.includes("Awalan di-"), rules.join(","));
  assert.ok(rules.includes("Kata baku"), rules.join(","));
  assert.ok(rules.includes("Huruf kapital"), rules.join(","));
  assert.ok(rules.includes("Tanda baca"), rules.join(","));
  assert.equal(checkEjaan("Dia pergi ke rumah temannya.").length, 0);
});

test("normalisasi entri KBBI dataset lokal server", () => {
  const entry = normalizeKbbiEntry(
    {
      entries: [
        {
          lemma: "abadi",
          suku_kata: "aba·di",
          makna: [{ kelas: "a", definisi: "kekal; langgeng" }],
          tesaurus: { sinonim: ["kekal", "langgeng"], antonim: ["fana"] },
        },
      ],
    },
    "abadi",
  );
  assert.equal(entry?.lemma, "abadi");
  assert.equal(entry?.meanings[0]?.definition, "kekal; langgeng");
  assert.deepEqual(entry?.synonyms, ["kekal", "langgeng"]);
  assert.deepEqual(entry?.antonyms, ["fana"]);

  const raf = normalizeKbbiEntry(
    {
      entries: [
        {
          lemma: "apel",
          definitions: [{ definition: "buah apel", labels: ["n"] }],
        },
      ],
    },
    "apel",
  );
  assert.equal(raf?.meanings[0]?.wordClass, "n");
  assert.equal(normalizeKbbiEntry({ entries: [] }, "x"), null);
  const lokal = normalizeKbbiEntry(
    {
      found: true,
      baku: "di mana",
      entry: {
        lemma: "di mana",
        syllables: "di ma·na",
        meanings: [{ word_class: "pron", definition: "kata tanya untuk menerangkan tempat", examples: [] }],
        synonyms: [],
        antonyms: [],
        source: "lokal",
      },
    },
    "di mana",
  );
  assert.equal(lokal?.lemma, "di mana");
  assert.equal(lokal?.source, "lokal");
  assert.deepEqual(normalizeSuggestions([{ lemma: "abadi" }, "abad"]), [
    "abadi",
    "abad",
  ]);
});
