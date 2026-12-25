// Unit tests for lib/microHelpers.ts + lib/thesaurus.ts, plus a
// smart-quotes/pairing audit of lib/autoPair.ts (gaps documented
// as current-behavior tests at the bottom — autoPair.ts itself is
// not edited here).
// Run: node --test lib/microHelpers.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyCharacterSuggestion,
  applyMicroHelpers,
  applyQuickTemplate,
  autoCapitalizeSentenceStart,
  collapseDoubleSpaces,
  currentWordPrefix,
  DEFAULT_MICRO_HELPERS,
  detectWritingHints,
  ellipsisTransform,
  emDashTransform,
  findFillerWords,
  findLongParagraphs,
  findLongSentences,
  findRepeatedWords,
  isProtectedSegment,
  normalizeMicroHelperSettings,
  protectedRanges,
  QUICK_TEMPLATES,
  quickTemplatesFor,
  removeSpaceBeforePunctuation,
  suggestCharacterNames,
  suggestCharacterNamesAtCaret,
} from "./microHelpers.ts";
import { lookupSynonyms, synonymsFor, thesaurusHeadwords } from "./thesaurus.ts";
import { autoPairDecision } from "./autoPair.ts";

const at = (text: string) => text.length; // caret at end

// --- settings ---------------------------------------------------------------

test("settings: defaults all on, normalize coerces junk", () => {
  assert.deepEqual(normalizeMicroHelperSettings(null), DEFAULT_MICRO_HELPERS);
  assert.deepEqual(normalizeMicroHelperSettings({ emDash: false, ellipsis: "yes" }), {
    ...DEFAULT_MICRO_HELPERS,
    emDash: false,
  });
});

// --- protected segments -----------------------------------------------------

test("protected: bible token and text-box line ranges", () => {
  const text = 'Halo [[bible:7|Raka]] pergi.\n::chat:: {"b":[{"f":"Raka","s":"l","t":"hai  , ..."}]}';
  const ranges = protectedRanges(text);
  assert.equal(ranges.length, 2);
  assert.equal(text.slice(ranges[0].start, ranges[0].end), "[[bible:7|Raka]]");
  assert.ok(text.slice(ranges[1].start, ranges[1].end).startsWith("::chat::"));
  assert.equal(isProtectedSegment(text, 10), true); // inside token
  assert.equal(isProtectedSegment(text, 2), false);
  assert.equal(isProtectedSegment(text, 5, 8), true); // overlaps token start
});

// --- auto-capitalize --------------------------------------------------------

test("auto-capitalize: paragraph and sentence starts", () => {
  assert.deepEqual(autoCapitalizeSentenceStart("halo dunia", 4), {
    text: "Halo dunia",
    caret: 4,
  });
  const s = "Dia pergi. kemudian pulang";
  assert.equal(autoCapitalizeSentenceStart(s, at(s))?.text, "Dia pergi. Kemudian pulang");
  const q = 'Raka berkata, "pergi sekarang';
  assert.equal(autoCapitalizeSentenceStart(q, at(q))?.text, 'Raka berkata, "Pergi sekarang');
  const bang = "Awas! lari";
  assert.equal(autoCapitalizeSentenceStart(bang, at(bang))?.text, "Awas! Lari");
});

test("auto-capitalize: leaves mid-sentence, ellipsis, abbreviations", () => {
  const mid = "Dia pergi ke pasar";
  assert.equal(autoCapitalizeSentenceStart(mid, at(mid)), null);
  const ell = "Tunggu… lalu pergi";
  assert.equal(autoCapitalizeSentenceStart(ell, 11), null);
  const abbr = "Dr. smith datang";
  assert.equal(autoCapitalizeSentenceStart(abbr, 9), null);
  const done = "Halo dunia";
  assert.equal(autoCapitalizeSentenceStart(done, 4), null);
});

test("auto-capitalize: toggle off and protected token", () => {
  assert.equal(
    autoCapitalizeSentenceStart("halo", 4, { ...DEFAULT_MICRO_HELPERS, autoCapitalize: false }),
    null,
  );
  const tok = "[[bible:7|raka]] pergi";
  assert.equal(autoCapitalizeSentenceStart(tok, 14), null);
});

// --- space before punctuation ----------------------------------------------

test("space before punctuation removed, caret shifts", () => {
  assert.deepEqual(removeSpaceBeforePunctuation("halo ,", 6), { text: "halo,", caret: 5 });
  assert.deepEqual(removeSpaceBeforePunctuation("halo  .", 7), { text: "halo.", caret: 5 });
  assert.equal(removeSpaceBeforePunctuation("halo,", 5), null);
  // Ellipsis spacing is the author's choice.
  assert.equal(removeSpaceBeforePunctuation("halo …", 6), null);
});

// --- double spaces ----------------------------------------------------------

test("double spaces collapse, leading indentation preserved", () => {
  assert.deepEqual(collapseDoubleSpaces("halo  dunia", 6), {
    text: "halo dunia",
    caret: 5,
  });
  assert.equal(collapseDoubleSpaces("  halo", 2), null);
  assert.equal(collapseDoubleSpaces("halo dunia", 5), null);
});

// --- em dash / ellipsis -----------------------------------------------------

test("em dash and ellipsis, trailing space preserved", () => {
  assert.deepEqual(emDashTransform("pergi--", 7), { text: "pergi—", caret: 6 });
  assert.deepEqual(emDashTransform("pergi-- ", 8), { text: "pergi— ", caret: 7 });
  assert.equal(emDashTransform("pergi---", 8), null);
  assert.deepEqual(ellipsisTransform("tunggu...", 9), { text: "tunggu…", caret: 7 });
  assert.deepEqual(ellipsisTransform("tunggu... ", 10), { text: "tunggu… ", caret: 8 });
  assert.equal(ellipsisTransform("tunggu....", 10), null);
});

test("transforms never fire inside text-box payloads", () => {
  const box = '::sistem:: {"t":"Naik","l":["level  , ... --"] }';
  // Caret right after the "--" inside the JSON payload.
  const caret = box.indexOf("--") + 2;
  assert.equal(emDashTransform(box, caret), null);
  assert.equal(applyMicroHelpers(box, caret), null);
  const dots = box.indexOf("...") + 3;
  assert.equal(ellipsisTransform(box, dots), null);
});

// --- combined ---------------------------------------------------------------

test("applyMicroHelpers chains and is idempotent", () => {
  const once = applyMicroHelpers("Halo. dunia...", 14);
  assert.deepEqual(once, { text: "Halo. Dunia…", caret: 12 });
  assert.deepEqual(applyMicroHelpers("halo  ,", 7), { text: "Halo,", caret: 5 });
  assert.equal(applyMicroHelpers(once!.text, once!.caret), null);
  assert.equal(applyMicroHelpers("Halo dunia", 10), null);
  // A disabled toggle is respected inside the chain.
  const noDash = applyMicroHelpers("Pergi--", 7, {
    ...DEFAULT_MICRO_HELPERS,
    emDash: false,
  });
  assert.equal(noDash, null);
});

// --- repeated words ---------------------------------------------------------

test("repeated adjacent words with ranges", () => {
  const text = "Dia yang yang pergi, lalu pergi. Pergi lagi benar-benar cepat.";
  const found = findRepeatedWords(text);
  assert.equal(found.length, 1);
  assert.equal(found[0].word, "yang");
  assert.equal(text.slice(found[0].first.start, found[0].first.end), "yang");
  assert.equal(text.slice(found[0].second.start, found[0].second.end), "yang");
  assert.equal(findRepeatedWords("The the end").length, 1);
  assert.equal(findRepeatedWords("sama-sama saja").length, 0);
});

// --- length hints -----------------------------------------------------------

test("long paragraph and sentence hints with thresholds", () => {
  const longSentence = `${"kata ".repeat(45).trim()}.`;
  const text = `Pendek saja.\n${longSentence}\n::catatan:: {"t":"x","l":["${"isi ".repeat(50)}"]}`;
  const sentences = findLongSentences(text);
  assert.equal(sentences.length, 1);
  assert.equal(sentences[0].wordCount, 45);
  assert.equal(text.slice(sentences[0].range.start, sentences[0].range.end), longSentence);
  assert.equal(findLongParagraphs(text).length, 0);
  assert.equal(
    findLongParagraphs(text, { paragraphWords: 40, sentenceWords: 40 }).length,
    1, // the long line only; the text-box line is skipped
  );
  assert.equal(findLongSentences("Satu dua tiga.").length, 0);
});

// --- filler words -----------------------------------------------------------

test("filler words ID and EN with ranges, whole-word only", () => {
  const id = "Dia sangat cepat, lalu tiba-tiba berhenti. Waktu berlalu.";
  const found = findFillerWords(id, "id");
  assert.deepEqual(found.map((f) => f.canonical), ["sangat", "lalu", "tiba-tiba"]);
  assert.equal(id.slice(found[0].range.start, found[0].range.end), "sangat");
  const en = "He was very really suddenly just gone.";
  assert.deepEqual(
    findFillerWords(en, "en").map((f) => f.canonical),
    ["very", "really", "suddenly", "just"],
  );
  // Language filter avoids cross-language hits.
  assert.equal(findFillerWords(en, "id").length, 0);
  assert.ok(findFillerWords(id).length >= 3); // both
});

test("detectWritingHints bundles everything", () => {
  const hints = detectWritingHints("yang yang sangat pergi", "id");
  assert.equal(hints.repeated.length, 1);
  assert.equal(hints.fillers.length, 1);
  assert.equal(hints.longParagraphs.length, 0);
  assert.equal(hints.longSentences.length, 0);
});

// --- character autocomplete -------------------------------------------------

const TOKOH = [
  { id: "c1", name: "Raka" },
  { id: "c2", name: "Sinta Dewi" },
  { id: "c3", name: "Rangga" },
  "Rani",
];

test("character suggestions: min chars, case-insensitive, word match", () => {
  assert.deepEqual(suggestCharacterNames(TOKOH, "ra"), []);
  const rak = suggestCharacterNames(TOKOH, "RAK");
  assert.equal(rak.length, 1);
  assert.equal(rak[0].name, "Raka");
  assert.equal(rak[0].insertText, "[[bible:c1|Raka]]");
  assert.equal(rak[0].exactMatch, false);
  const dew = suggestCharacterNames(TOKOH, "dew");
  assert.deepEqual(dew.map((s) => s.name), ["Sinta Dewi"]);
  const exact = suggestCharacterNames(TOKOH, "raka");
  assert.equal(exact[0].exactMatch, true);
  // Plain-string entries insert the plain name.
  const ran = suggestCharacterNames(TOKOH, "ran");
  assert.ok(ran.some((s) => s.name === "Rani" && s.insertText === "Rani"));
  // Excluded ids never appear.
  assert.deepEqual(suggestCharacterNames(TOKOH, "rak", { excludeIds: ["c1"] }), []);
});

test("character suggestions at caret: linked token stays quiet", () => {
  const text = "Dia bertemu Rak";
  assert.deepEqual(
    suggestCharacterNamesAtCaret(text, at(text), TOKOH).map((s) => s.name),
    ["Raka"],
  );
  const linked = "Dia bertemu [[bible:c1|Raka]]";
  assert.deepEqual(suggestCharacterNamesAtCaret(linked, at(linked), TOKOH), []);
  const inside = "[[bible:c1|Raka]] pergi";
  assert.deepEqual(suggestCharacterNamesAtCaret(inside, 13, TOKOH), []);
  assert.deepEqual(currentWordPrefix("halo Rak", 8), {
    prefix: "Rak",
    range: { start: 5, end: 8 },
  });
});

test("applyCharacterSuggestion replaces prefix, spaces when glued", () => {
  const [s] = suggestCharacterNames(TOKOH, "rak");
  assert.deepEqual(applyCharacterSuggestion("Dia bertemu Rak", 15, s), {
    text: "Dia bertemu [[bible:c1|Raka]]",
    caret: 29,
  });
  const glued = applyCharacterSuggestion("Rakpergi", 3, s);
  assert.equal(glued?.text, "[[bible:c1|Raka]] pergi");
});

// --- quick templates --------------------------------------------------------

test("quick templates: ID+EN sets, caret offsets, insert", () => {
  const id = quickTemplatesFor("id");
  const en = quickTemplatesFor("en");
  for (const list of [id, en]) {
    const categories = new Set(list.map((t) => t.category));
    assert.deepEqual(
      [...categories].sort(),
      ["flashback", "inner-monologue", "scene-break", "sound-effect", "time-skip"],
    );
    assert.equal(list.filter((t) => t.category === "scene-break").length, 3);
  }
  for (const t of QUICK_TEMPLATES) {
    assert.ok(t.caretOffset >= 0 && t.caretOffset <= t.insertText.length, t.id);
    assert.ok(t.label.id && t.label.en, t.id);
  }
  const monologue = id.find((t) => t.category === "inner-monologue")!;
  assert.deepEqual(applyQuickTemplate("Dia diam. ", 10, monologue), {
    text: "Dia diam. **",
    caret: 11, // inside the italics
  });
  const skip = en.find((t) => t.category === "time-skip")!;
  const applied = applyQuickTemplate("He left.", 8, skip);
  assert.equal(applied.text, "He left.***\n\nThree days later, ");
  assert.equal(applied.caret, applied.text.length);
});

// --- thesaurus --------------------------------------------------------------

test("thesaurus: required ID + EN words, reverse lookup, unknown", () => {
  for (const w of ["berkata", "melihat", "berjalan", "besar", "kecil", "cepat", "marah", "senang", "sedih", "takut"]) {
    assert.ok(synonymsFor(w, "id").length >= 4, w);
  }
  for (const w of ["say", "look", "walk", "big", "small", "fast", "angry", "happy", "sad", "afraid"]) {
    assert.ok(synonymsFor(w, "en").length >= 4, w);
  }
  assert.equal(lookupSynonyms("BERKATA")?.lang, "id");
  assert.equal(lookupSynonyms("say.")?.headword, "say");
  const reverse = lookupSynonyms("berujar", "id");
  assert.equal(reverse?.headword, "berkata");
  assert.ok(reverse?.synonyms.includes("berkata"));
  assert.ok(!reverse?.synonyms.includes("berujar"));
  assert.equal(lookupSynonyms("xqzblorp"), null);
  assert.deepEqual(synonymsFor("xqzblorp"), []);
  assert.ok(thesaurusHeadwords("id").length >= 30);
  assert.ok(thesaurusHeadwords("en").length >= 30);
});

// --- autoPair audit ---------------------------------------------------------
// lib/autoPair.ts already covers: bracket/quote insert-pair (smart
// and straight), selection wrap, closer overtype, backspace
// delete-pair, apostrophe-in-word, and the closing-dialogue-quote
// cases (see lib/autoPair.test.ts). The tests below pin behavior
// that file does not cover. The two former KNOWN GAPS (closing
// quote after em dash/bracket, mixed-quote overtype) were fixed in
// lib/autoPair.ts during the Studio wiring pass; these now pin the
// corrected behavior.

const pairBase = { before: "", after: "", hasSelection: false, smartQuotes: true };

test("audit autoPair: quote after colon/dash-open still pairs", () => {
  assert.equal(autoPairDecision({ ...pairBase, key: '"', before: ":" }).kind, "insert-pair");
  assert.equal(autoPairDecision({ ...pairBase, key: '"', before: "(" }).kind, "insert-pair");
});

test("audit autoPair: mixed straight/smart backspace is not delete-pair", () => {
  assert.equal(
    autoPairDecision({ ...pairBase, key: "Backspace", before: '"', after: "”" }).kind,
    "none",
  );
});

test("audit autoPair: closing quote after em dash/bracket closes, no pair", () => {
  // Interrupted dialogue: “Pergi—| with an unmatched opener closes
  // with a single quote instead of nesting a new pair.
  assert.equal(
    autoPairDecision({ ...pairBase, key: '"', before: "—", unmatchedQuote: true }).kind,
    "none",
  );
  // Same after a closing bracket inside dialogue: “(pergi)|
  assert.equal(
    autoPairDecision({ ...pairBase, key: '"', before: ")", unmatchedQuote: true }).kind,
    "none",
  );
  // Without an unmatched opener it still opens a fresh pair.
  assert.equal(
    autoPairDecision({ ...pairBase, key: '"', before: "—", unmatchedQuote: false }).kind,
    "insert-pair",
  );
});

test("audit autoPair: mixed-quote overtype works both directions", () => {
  // Smart closer already present but smartQuotes off (or vice
  // versa): typing " after a letter overtypes the existing closer
  // instead of inserting a second quote.
  assert.equal(
    autoPairDecision({ ...pairBase, key: '"', before: "i", after: "”", smartQuotes: false }).kind,
    "overtype",
  );
  assert.equal(
    autoPairDecision({ ...pairBase, key: '"', before: "i", after: '"', smartQuotes: true }).kind,
    "overtype",
  );
});
