// Unit tests for lib/editorEase.ts.
// Run: node --test lib/editorEase.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addDictionaryWords,
  applyCommonFixes,
  createPersonalDictionary,
  findCommonFixes,
  findUnknownWords,
  forecastEarnings,
  isKnownWord,
  mergePersonalDictionaries,
  normalizeDictionaryWord,
  normalizePersonalDictionary,
  removeDictionaryWords,
  reviewProgress,
  reviewProgressFromItems,
  reviewProgressFromStatuses,
  searchManuscript,
  tokenizeForDiff,
  wordDiff,
} from "./editorEase.ts";

// --- word diff --------------------------------------------------------------

test("diff: tokenization concatenates back to the input", () => {
  const text = 'Halo, [[bible:7|Raka]] pergi—cepat! 3.5 km…';
  assert.equal(tokenizeForDiff(text).map((t) => t.text).join(""), text);
  for (const token of tokenizeForDiff(text)) {
    assert.equal(text.slice(token.start, token.end), token.text);
  }
});

test("diff: replacement with added/removed ranges and stats", () => {
  const original = "Raka pergi ke pasar.";
  const edited = "Raka berlari ke pasar pagi.";
  const diff = wordDiff(original, edited);
  assert.equal(diff.exact, true);
  // Segments reconstruct both sides.
  assert.equal(
    diff.segments.filter((s) => s.kind !== "added").map((s) => s.text).join(""),
    original,
  );
  assert.equal(
    diff.segments.filter((s) => s.kind !== "removed").map((s) => s.text).join(""),
    edited,
  );
  // Ranges slice to the segment text; the other side is a point.
  for (const s of diff.segments) {
    if (s.kind !== "added") {
      assert.equal(original.slice(s.originalRange.start, s.originalRange.end), s.text);
    } else {
      assert.equal(s.originalRange.start, s.originalRange.end);
    }
    if (s.kind !== "removed") {
      assert.equal(edited.slice(s.editedRange.start, s.editedRange.end), s.text);
    } else {
      assert.equal(s.editedRange.start, s.editedRange.end);
    }
  }
  assert.ok(diff.removed.some((s) => s.text.includes("pergi")));
  assert.ok(diff.added.some((s) => s.text.includes("berlari")));
  assert.ok(diff.added.some((s) => s.text.includes("pagi")));
  assert.deepEqual(diff.stats, {
    originalWords: 4,
    editedWords: 5,
    addedWords: 2,
    removedWords: 1,
    unchangedWords: 3,
    changedPercent: 60,
  });
});

test("diff: identical, empty sides, insertion point", () => {
  const same = wordDiff("Halo dunia.", "Halo dunia.");
  assert.equal(same.added.length, 0);
  assert.equal(same.removed.length, 0);
  assert.equal(same.stats.changedPercent, 0);

  const grown = wordDiff("", "Halo dunia.");
  assert.equal(grown.stats.addedWords, 2);
  assert.equal(grown.added[0].originalRange.start, 0);

  const shrunk = wordDiff("Halo dunia.", "");
  assert.equal(shrunk.stats.removedWords, 2);
  assert.equal(shrunk.removed[0].editedRange.start, 0);

  const inserted = wordDiff("Raka pergi.", "Raka cepat pergi.");
  assert.equal(inserted.stats.addedWords, 1);
  assert.equal(inserted.stats.removedWords, 0);
  const point = inserted.added[0].originalRange.start;
  assert.equal("Raka pergi.".slice(0, point), "Raka ");
});

test("diff: bible token is atomic, case change is a change", () => {
  const diff = wordDiff("[[bible:7|Raka]] pergi", "[[bible:7|Rangga]] pergi");
  assert.equal(diff.stats.removedWords, 1);
  assert.equal(diff.stats.addedWords, 1);
  assert.ok(diff.removed[0].text.includes("[[bible:7|Raka]]"));
  const casing = wordDiff("halo dunia", "Halo dunia");
  assert.equal(casing.stats.addedWords, 1);
  assert.equal(casing.stats.removedWords, 1);
});

test("diff: localized edit in a long chapter stays exact", () => {
  const filler = "Kata demi kata mengalir tenang. ".repeat(400);
  const diff = wordDiff(`${filler}Raka pergi.`, `${filler}Raka berlari.`);
  assert.equal(diff.exact, true);
  assert.equal(diff.stats.addedWords, 1);
  assert.equal(diff.stats.removedWords, 1);
});

test("diff: wholesale huge rewrite degrades coarse, flagged inexact", () => {
  const diff = wordDiff("x ".repeat(2500), "y ".repeat(2500));
  assert.equal(diff.exact, false);
  assert.equal(diff.stats.addedWords, 2500);
  assert.equal(diff.stats.removedWords, 2500);
});

// --- common fixes -----------------------------------------------------------

test("fixes: dialogue comma rules need a following tag", () => {
  const missing = findCommonFixes('"Pergi" kata Raka.');
  assert.equal(missing.length, 1);
  assert.equal(missing[0].kind, "dialogue-punctuation");
  assert.equal(missing[0].original, '"');
  assert.equal(missing[0].replacement, ',"');

  const period = findCommonFixes('"Tunggu." ujar Sinta.');
  assert.deepEqual(period.map((s) => [s.original, s.replacement]), [['."', ',"']]);

  const outside = findCommonFixes('"Baik", jawab dia.');
  assert.deepEqual(outside.map((s) => [s.original, s.replacement]), [['",', ',"']]);

  const curly = findCommonFixes("“Ayo pergi” seru Raka.");
  assert.deepEqual(curly.map((s) => [s.original, s.replacement]), [["”", ",”"]]);

  const pronounTag = findCommonFixes('"Pergi" dia berkata.');
  assert.equal(pronounTag.length, 1);

  // Quoted term, not dialogue: left alone.
  assert.deepEqual(findCommonFixes('Istilah "aksara" berarti huruf.'), []);
  assert.deepEqual(findCommonFixes('Istilah "aksara", berarti huruf.'), []);
});

test("fixes: space inside quotes and missing space after quote", () => {
  const inside = findCommonFixes("“ pergi ” kata Raka.");
  const dialogue = inside.filter((s) => s.kind === "dialogue-punctuation");
  assert.deepEqual(
    dialogue.map((s) => [s.original, s.replacement]),
    [["“ ", "“"], [" ”", "”"]],
  );
  // The lowercase dialogue opener is also offered a capital.
  assert.ok(inside.some((s) => s.kind === "sentence-capitalization" && s.replacement === "P"));

  const glued = findCommonFixes('"Pergi."Raka berbalik.');
  assert.deepEqual(glued.map((s) => [s.original, s.replacement]), [['"', '" ']]);
});

test("fixes: double space and sentence capitalization with anchors", () => {
  const body = "\n\nHalo  dunia\n\npergi sekarang. kemudian pulang.";
  const fixes = findCommonFixes(body);
  assert.deepEqual(
    fixes.map((s) => [s.kind, s.paragraphIndex, s.original, s.replacement]),
    [
      ["double-space", 0, "  ", " "],
      ["sentence-capitalization", 1, "p", "P"],
      ["sentence-capitalization", 1, "k", "K"],
    ],
  );
  for (const fix of fixes) {
    assert.equal(body.slice(fix.offset, fix.offset + fix.original.length), fix.original);
    assert.ok(fix.quoted.length > 0);
    assert.equal(fix.id, `${fix.kind}:${fix.paragraphIndex}:${fix.paragraphOffset}`);
  }
  assert.equal(fixes[0].paragraphOffset, 4);

  const opener = findCommonFixes('Raka berkata, "pergi sekarang."');
  assert.deepEqual(opener.map((s) => [s.original, s.replacement]), [["p", "P"]]);

  // Indentation and trailing spaces are the author's business.
  assert.deepEqual(findCommonFixes("  Halo dunia  "), []);
});

test("fixes: abbreviations, ellipsis, and dialogue tags stay lowercase", () => {
  assert.deepEqual(
    findCommonFixes('Dr. smith datang… lalu pergi. "Awas!" kata Raka.'),
    [],
  );
  assert.deepEqual(findCommonFixes("Harga 3.5 ribu saja."), []);
});

test("fixes: text-box payloads and bible tokens are skipped", () => {
  const box = '::chat:: {"b":[{"f":"Raka","s":"l","t":"hai  dunia. kemudian"}]}';
  assert.deepEqual(findCommonFixes(box), []);
  const token = "[[bible:7|raka]]  pergi.";
  const fixes = findCommonFixes(token);
  // Only the double space after the token; the name inside is data.
  assert.deepEqual(fixes.map((s) => s.kind), ["double-space"]);
});

test("fixes: kind filter and maxSuggestions", () => {
  const body = "halo  dunia. kemudian";
  assert.deepEqual(
    findCommonFixes(body, { kinds: ["double-space"] }).map((s) => s.kind),
    ["double-space"],
  );
  assert.equal(findCommonFixes(body, { maxSuggestions: 1 }).length, 1);
});

test("fixes: apply chosen suggestions, stale anchors skipped", () => {
  const body = '"Pergi" kata Raka.  dia pulang.';
  const fixes = findCommonFixes(body);
  const applied = applyCommonFixes(body, fixes);
  assert.equal(applied.text, '"Pergi," kata Raka. Dia pulang.');
  assert.equal(applied.applied.length, fixes.length);
  assert.deepEqual(applied.skipped, []);

  const stale = applyCommonFixes("Teks lain sama sekali.", fixes);
  assert.equal(stale.text, "Teks lain sama sekali.");
  assert.equal(stale.skipped.length, fixes.length);
});

// --- personal dictionary ----------------------------------------------------

test("dictionary: normalize, create, merge, add, remove", () => {
  assert.equal(normalizeDictionaryWord('  "Raka," '), "raka");
  assert.equal(normalizeDictionaryWord("Sinta   Dewi"), "sinta dewi");
  assert.equal(normalizeDictionaryWord("123 …"), null);
  assert.equal(normalizeDictionaryWord(""), null);

  const a = createPersonalDictionary(["Raka", "raka", "Xylophone"], "2026-12-13T00:00:00Z");
  assert.deepEqual(a.words, ["raka", "xylophone"]);
  const b = createPersonalDictionary(["Sinta"], "2026-12-14T00:00:00Z");
  const merged = mergePersonalDictionaries(a, b, ["Bima"], null, undefined);
  assert.deepEqual(merged.words, ["bima", "raka", "sinta", "xylophone"]);
  assert.equal(merged.updatedAt, "2026-12-14T00:00:00Z");

  const added = addDictionaryWords(merged, ["Arka", "raka"]);
  assert.deepEqual(added.words, ["arka", "bima", "raka", "sinta", "xylophone"]);
  const removed = removeDictionaryWords(added, ["RAKA", "tidak-ada"]);
  assert.ok(!removed.words.includes("raka"));
  // Inputs are not mutated.
  assert.deepEqual(a.words, ["raka", "xylophone"]);

  assert.deepEqual(normalizePersonalDictionary({ words: ["Raka", 7, null] }).words, ["raka"]);
  assert.deepEqual(normalizePersonalDictionary(["Raka"]).words, ["raka"]);
  assert.deepEqual(normalizePersonalDictionary("junk").words, []);
  assert.deepEqual(normalizePersonalDictionary(null).words, []);
});

test("dictionary: isKnownWord casing, possessive, hyphen, extra vocab", () => {
  const dict = createPersonalDictionary(["Raka", "sinta dewi", "benar"]);
  assert.equal(isKnownWord(dict, "RAKA"), true);
  assert.equal(isKnownWord(dict, '"Raka,"'), true);
  assert.equal(isKnownWord(dict, "Raka's"), true);
  assert.equal(isKnownWord(dict, "Raka’s"), true);
  assert.equal(isKnownWord(dict, "Raka's", { stripPossessive: false }), false);
  assert.equal(isKnownWord(dict, "Sinta Dewi"), true);
  assert.equal(isKnownWord(dict, "benar-benar"), true); // every part known
  assert.equal(isKnownWord(dict, "benar-salah"), false);
  assert.equal(isKnownWord(dict, "Bima"), false);
  assert.equal(isKnownWord(dict, "pergi", { knownWords: ["Pergi", "pulang"] }), true);
  assert.equal(isKnownWord(null, "Raka"), false);
  assert.equal(isKnownWord(["Raka"], "raka"), true); // plain array input
});

test("dictionary: unknown words skip protected segments and acronyms", () => {
  const body =
    "Raka pergi ke Xylophone. Raka membawa xylophone dan NASA.\n" +
    '[[bible:9|Zylith]] diam.\n::catatan:: {"t":"x","l":["qwertzuiop"]}';
  const unknown = findUnknownWords(body, ["Raka"], ["pergi", "ke", "membawa", "dan", "diam"]);
  assert.deepEqual(
    unknown.map((u) => [u.normalized, u.count]),
    [["xylophone", 2]],
  );
  assert.equal(unknown[0].word, "Xylophone");
  assert.equal(unknown[0].paragraphIndex, 0);
  assert.equal(body.slice(unknown[0].offset, unknown[0].offset + 9), "Xylophone");
});

// --- manuscript search ------------------------------------------------------

const CHAPTERS = [
  {
    id: "ch1",
    title: "Awal",
    number: 1,
    body: "Raka pergi ke pasar.\n\nPasar itu ramai, Raka tersenyum.",
  },
  {
    id: "ch2",
    title: "Pertemuan",
    chapterNumber: 2,
    body: 'Dia bertemu [[bible:c1|Sinta Dewi]] di pasaran.\n::sistem:: {"t":"Notifikasi","l":["Level Raka naik!"]}',
  },
];

test("search: across chapters with paragraph anchors and snippets", () => {
  const result = searchManuscript(CHAPTERS, "pasar");
  assert.equal(result.total, 3); // pasar, Pasar, pasaran
  assert.equal(result.truncated, false);
  const [first, second] = result.hits;
  assert.equal(first.chapterId, "ch1");
  assert.equal(first.chapterNumber, 1);
  assert.equal(first.paragraphIndex, 0);
  assert.equal(CHAPTERS[0].body.slice(first.offset, first.offset + 5), "pasar");
  assert.equal(second.paragraphIndex, 1);
  assert.equal(second.match, "Pasar");
  assert.ok(second.snippet.includes("Pasar itu ramai"));

  const whole = searchManuscript(CHAPTERS, "pasar", { wholeWord: true });
  assert.equal(whole.total, 2); // pasaran excluded

  const sensitive = searchManuscript(CHAPTERS, "Pasar", { caseSensitive: true });
  assert.equal(sensitive.total, 1);
});

test("search: bible names and text-box plain text are findable", () => {
  const bible = searchManuscript(CHAPTERS, "Sinta");
  assert.equal(bible.total, 1);
  assert.equal(bible.hits[0].chapterId, "ch2");
  assert.equal(bible.hits[0].chapterNumber, 2);
  assert.equal(bible.hits[0].paragraphOffset, "Dia bertemu ".length);
  // Stored offset anchors at the token start.
  assert.ok(CHAPTERS[1].body.slice(bible.hits[0].offset).startsWith("[[bible:c1|"));
  assert.ok(bible.hits[0].snippet.includes("Sinta Dewi"));
  assert.ok(!bible.hits[0].snippet.includes("bible:"));

  const box = searchManuscript(CHAPTERS, "Level");
  assert.equal(box.total, 1);
  assert.equal(box.hits[0].inTextBox, true);
  assert.equal(box.hits[0].paragraphIndex, 1);
  // JSON keys are not searchable text.
  assert.equal(searchManuscript(CHAPTERS, '"l"').total, 0);
});

test("search: empty query, limit/truncation, literal regex chars", () => {
  assert.deepEqual(searchManuscript(CHAPTERS, "  "), {
    hits: [],
    total: 0,
    truncated: false,
  });
  const limited = searchManuscript(CHAPTERS, "Raka", { limit: 1 });
  assert.equal(limited.hits.length, 1);
  assert.equal(limited.total, 3);
  assert.equal(limited.truncated, true);
  assert.equal(searchManuscript(CHAPTERS, "p.sar").total, 0); // literal dot
});

// --- review progress --------------------------------------------------------

test("progress: percent, rounding, empty, clamping", () => {
  assert.deepEqual(reviewProgress({ total: 10, reviewed: 3 }), {
    total: 10,
    reviewed: 3,
    remaining: 7,
    percent: 30,
    fraction: 0.3,
    complete: false,
  });
  assert.equal(reviewProgress({ total: 3, reviewed: 1 }).percent, 33.3);
  assert.deepEqual(reviewProgress({ total: 0, reviewed: 0 }), {
    total: 0,
    reviewed: 0,
    remaining: 0,
    percent: 0,
    fraction: 0,
    complete: false,
  });
  const clamped = reviewProgress({ total: 5, reviewed: 99 });
  assert.equal(clamped.reviewed, 5);
  assert.equal(clamped.percent, 100);
  assert.equal(reviewProgress({ total: -1, reviewed: -2 }).percent, 0);
});

test("progress: from statuses and weighted items", () => {
  const byStatus = reviewProgressFromStatuses([
    "accepted",
    "REJECTED",
    "pending",
    "in-progress",
  ]);
  assert.equal(byStatus.percent, 50);
  assert.equal(byStatus.remaining, 2);

  const weighted = reviewProgressFromItems([
    { done: true, weight: 900 }, // chapter words reviewed
    { status: "pending", weight: 100 },
    { status: "resolved" }, // weight 1
  ]);
  assert.equal(weighted.total, 1001);
  assert.equal(weighted.reviewed, 901);
  assert.equal(weighted.percent, 90);
});

// --- earnings forecast ------------------------------------------------------

test("forecast: share + retainer across low/base/high", () => {
  const forecast = forecastEarnings({
    revenueSharePercent: 20,
    unlockPriceCoins: 10,
    projectedUnlocks: { low: 100, base: 200, high: 500 },
    retainerCoinsPerMonth: 5,
    retainerMonths: 6,
  });
  assert.deepEqual(forecast.scenarios.base, {
    projectedUnlocks: 200,
    grossCoins: 2000,
    shareCoins: 400,
    retainerCoins: 30,
    fixedCoins: 0,
    totalCoins: 430,
    monthlyAverageCoins: 71.7,
  });
  assert.equal(forecast.scenarios.low.totalCoins, 230);
  assert.equal(forecast.scenarios.high.totalCoins, 1030);
  assert.equal(forecast.assumptions.revenueSharePercent, 20);
  assert.equal(forecast.assumptions.retainerMonths, 6);
});

test("forecast: single base expands by multipliers, unsorted sorted", () => {
  const single = forecastEarnings({
    revenueSharePercent: 10,
    unlockPriceCoins: 10,
    projectedUnlocks: 200,
  });
  assert.deepEqual(
    [
      single.scenarios.low.projectedUnlocks,
      single.scenarios.base.projectedUnlocks,
      single.scenarios.high.projectedUnlocks,
    ],
    [100, 200, 400],
  );
  assert.equal(single.scenarios.base.monthlyAverageCoins, null); // no months

  const custom = forecastEarnings({
    revenueSharePercent: 10,
    unlockPriceCoins: 10,
    projectedUnlocks: 200,
    scenarioMultipliers: { low: 0.25, high: 3 },
  });
  assert.equal(custom.scenarios.low.projectedUnlocks, 50);
  assert.equal(custom.scenarios.high.projectedUnlocks, 600);

  const unsorted = forecastEarnings({
    revenueSharePercent: 10,
    unlockPriceCoins: 10,
    projectedUnlocks: { low: 500, base: 100, high: 200 },
  });
  assert.deepEqual(
    [
      unsorted.scenarios.low.projectedUnlocks,
      unsorted.scenarios.base.projectedUnlocks,
      unsorted.scenarios.high.projectedUnlocks,
    ],
    [100, 200, 500],
  );
});

test("forecast: platform fee, fixed coins, months alias, clamping", () => {
  const net = forecastEarnings({
    revenueSharePercent: 20,
    unlockPriceCoins: 10,
    projectedUnlocks: 200,
    platformFeePercent: 10,
    fixedCoins: 150,
    retainerCoinsPerMonth: 5,
    months: 6,
  });
  assert.equal(net.scenarios.base.shareCoins, 360); // 2000 × 0.9 × 0.2
  assert.equal(net.scenarios.base.totalCoins, 360 + 150 + 30);

  const retainerOnly = forecastEarnings({
    revenueSharePercent: null,
    unlockPriceCoins: 10,
    projectedUnlocks: 1000,
    retainerCoinsPerMonth: 5,
    retainerMonths: 12,
  });
  assert.equal(retainerOnly.scenarios.base.shareCoins, 0);
  assert.equal(retainerOnly.scenarios.base.totalCoins, 60);
  assert.equal(retainerOnly.scenarios.base.monthlyAverageCoins, 5);

  const clamped = forecastEarnings({
    revenueSharePercent: 150,
    unlockPriceCoins: -10,
    projectedUnlocks: -5,
  });
  assert.equal(clamped.assumptions.revenueSharePercent, 100);
  assert.equal(clamped.scenarios.base.grossCoins, 0);
  assert.equal(clamped.scenarios.base.totalCoins, 0);
});
