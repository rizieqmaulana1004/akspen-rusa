// Test kerangka tools + mesin kamus + diff AI.
// Jalankan: node --test lib/toolShell.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  fuzzyFilter, fuzzyScore, parsePendingFlashcards, parseToolSaves,
  pushHistory, queuePendingFlashcard, toggleFavorite,
  toolExample, toolInputLimit, toolSavesClaimPayload,
} from "./toolShell.ts";
import {
  mergeDictionaryEntries, normalizeDictionaryEntry,
  paraphraseSuggestions, searchDictionary,
} from "./dictionaryEngine.ts";
import { applyDiffHunks, diffLines } from "./textDiff.ts";

test("favorit + riwayat", () => {
  assert.deepEqual(toggleFavorite([], "kbbi"), ["kbbi"]);
  assert.deepEqual(toggleFavorite(["kbbi"], "kbbi"), []);
  assert.deepEqual(pushHistory(["a", "b"], "b"), ["b", "a"]);
  assert.equal(pushHistory(
    Array.from({ length: 20 }, (_, i) => `t${i}`), "baru").length, 12);
});

test("hasil tamu terbawa login lewat payload klaim", () => {
  const saves = parseToolSaves(JSON.stringify([{
    toolSlug: "cek-ejaan", title: "Hasil", inputText: "teks",
    resultText: "bersih", savedAt: 1,
  }, { toolSlug: "x", resultText: "  " }]));
  assert.equal(saves.length, 1);
  const payload = toolSavesClaimPayload(saves);
  assert.equal(payload.saves[0].tool_slug, "cek-ejaan");
  assert.equal(payload.saves[0].result_text, "bersih");
});

test("pending flashcard tamu tidak dobel", () => {
  let queue = queuePendingFlashcard([], {
    language: "en", word: "Library", meaning: "perpustakaan",
    queuedAt: 1,
  });
  queue = queuePendingFlashcard(queue, {
    language: "en", word: "library", meaning: "perpustakaan",
    queuedAt: 2,
  });
  assert.equal(queue.length, 1);
  assert.equal(parsePendingFlashcards(JSON.stringify(queue)).length, 1);
  assert.deepEqual(parsePendingFlashcards("bukan json"), []);
});

test("fuzzy + batas + contoh", () => {
  assert.ok(fuzzyScore("senjaa", "senja") > 0);
  assert.equal(fuzzyScore("xyz", "senja"), 0);
  assert.deepEqual(
    fuzzyFilter(["senja", "fajar"], "senjaa", (x) => x), ["senja"]);
  assert.ok(toolInputLimit("analisis-bab") > toolInputLimit("tanya-ai"));
  assert.ok(toolExample("cek-ejaan").length > 0);
});

test("mesin kamus: gabung, dedupe, provenance, parafrase", () => {
  const a = normalizeDictionaryEntry({
    term: "Senja", meaning: "waktu petang", synonyms: ["petang"],
    source: "Wiktionary", license: "CC BY-SA 4.0",
  }, "sastra");
  const b = normalizeDictionaryEntry({
    term: "senja", example: "Senja turun.",
  }, "sastra");
  assert.ok(a && b);
  const merged = mergeDictionaryEntries([[a], [b]]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].example, "Senja turun.");
  assert.equal(merged[0].license, "CC BY-SA 4.0");
  assert.equal(searchDictionary(merged, "senjaa")[0].term, "Senja");
  const para = paraphraseSuggestions("Senja yang indah", merged);
  assert.equal(para.text, "Petang yang indah");
  assert.equal(para.replacements.length, 1);
});

test("diff AI terima/tolak per hunk", () => {
  const before = "Baris satu.\nBaris dua lama.\nBaris tiga.\nBaris empat lama.";
  const after = "Baris satu.\nBaris dua baru.\nBaris tiga.\nBaris empat baru.";
  const hunks = diffLines(before, after);
  assert.equal(hunks.length, 2);
  assert.equal(
    applyDiffHunks(before, hunks, new Set([0])),
    "Baris satu.\nBaris dua baru.\nBaris tiga.\nBaris empat lama.");
  assert.equal(
    applyDiffHunks(before, hunks, new Set([0, 1])), after);
  assert.equal(applyDiffHunks(before, hunks, new Set()), before);
  assert.deepEqual(diffLines(before, before), []);
});
