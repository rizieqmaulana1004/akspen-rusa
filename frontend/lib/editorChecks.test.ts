// Unit tests: node --test lib/editorChecks.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkConsistency,
  checkDialoguePunctuation,
  checkDialoguePunctuationChapters,
  createReviewChecklist,
  editDistance,
  readabilityForChapters,
  readabilityHint,
  reviewCompletion,
  setReviewItemNote,
  stripDiacritics,
  suggestBatchGroups,
  toggleReviewItem,
} from "./editorChecks.ts";

// --- consistency -----------------------------------------------------------

test("editDistance + stripDiacritics basics", () => {
  assert.equal(editDistance("raka", "raka"), 0);
  assert.equal(editDistance("raka", "rakka"), 1);
  assert.equal(editDistance("aether", "aetherr"), 1);
  assert.equal(editDistance("", "abc"), 3);
  assert.equal(stripDiacritics("Séna naïve"), "Sena naive");
});

test("consistency: case, diacritic, spelling variants with chapter counts", () => {
  const issues = checkConsistency(
    [
      { id: "c1", number: 1, body: "Raka bertemu Séna. raka tersenyum. Sena pergi." },
      { id: "c2", number: 2, title: "Dua", body: "Rakka dan Raka memakai Aetherr. Aether bersinar." },
    ],
    {
      characters: ["Raka", { name: "Séna" }],
      glossary: [{ term: "Aether" }],
    },
  );
  const byVariant = new Map(issues.map((i) => [i.variant, i]));
  assert.equal(byVariant.get("raka")?.reason, "case");
  assert.equal(byVariant.get("raka")?.kind, "tokoh");
  assert.equal(byVariant.get("raka")?.canonical, "Raka");
  assert.equal(byVariant.get("Sena")?.reason, "diacritic");
  assert.equal(byVariant.get("Rakka")?.reason, "spelling");
  assert.equal(byVariant.get("Rakka")?.distance, 1);
  assert.equal(byVariant.get("Aetherr")?.kind, "kata");
  assert.deepEqual(byVariant.get("Rakka")?.chapters, [
    { chapterId: "c2", chapterNumber: 2, chapterTitle: "Dua", count: 1 },
  ]);
  // Exact spellings never flagged.
  assert.ok(!byVariant.has("Raka"));
  assert.ok(!byVariant.has("Aether"));
});

test("consistency: aggregates counts across chapters, most frequent first", () => {
  const issues = checkConsistency(
    [
      { number: 2, body: "raka raka." },
      { number: 1, body: "raka pergi." },
    ],
    { characters: ["Raka"] },
  );
  assert.equal(issues.length, 1);
  assert.equal(issues[0].totalCount, 3);
  assert.deepEqual(
    issues[0].chapters.map((c) => [c.chapterNumber, c.count]),
    [[1, 1], [2, 2]],
  );
});

test("consistency: lowercase term capitalized at sentence start is fine", () => {
  const ok = checkConsistency(
    [{ number: 1, body: "Mana mengalir deras. Ia merasakan mana itu." }],
    { glossary: ["mana"] },
  );
  assert.deepEqual(ok, []);
  const flagged = checkConsistency(
    [{ number: 1, body: "Ia merasakan Mana itu mengalir." }],
    { glossary: ["mana"] },
  );
  assert.equal(flagged[0]?.variant, "Mana");
  assert.equal(flagged[0]?.reason, "case");
});

test("consistency: aliases accepted, multiword names, possessives ignored", () => {
  const issues = checkConsistency(
    [{ number: 1, body: "Sinta Dewi datang. Sinta dewi pergi. Dewi pulang. Raka-nya hilang." }],
    {
      characters: [{ name: "Sinta Dewi", aliases: ["Dewi"] }, "Raka"],
    },
  );
  // Only the lowercase "dewi" inside the full name is a variant.
  assert.deepEqual(issues.map((i) => i.variant), ["Sinta dewi"]);
  assert.equal(issues[0].reason, "case");
});

test("consistency: short terms and different initials don't spam spelling", () => {
  const issues = checkConsistency(
    [{ number: 1, body: "Dia dan dua orang. Baka datang." }],
    { characters: ["Dia", "Raka"] },
  );
  assert.deepEqual(issues, []);
  assert.deepEqual(checkConsistency([], { characters: ["Raka"] }), []);
  assert.deepEqual(checkConsistency([{ number: 1, body: "Raka" }], {}), []);
});

// --- dialogue punctuation --------------------------------------------------

test("dialogue: missing comma before closing quote with tag", () => {
  const issues = checkDialoguePunctuation(
    '"Pergi sana" kata Raka.\n\n"Pergi sana." tanya Raka.',
    "id",
  );
  assert.deepEqual(
    issues.map((i) => i.kind),
    ["missing-comma-before-closing-quote", "missing-comma-before-closing-quote"],
  );
  assert.deepEqual(issues.map((i) => i.paragraphIndex), [0, 1]);
});

test("dialogue: correct comma / ! / ? endings are not flagged", () => {
  assert.deepEqual(
    checkDialoguePunctuation('"Pergi sana," kata Raka.', "id"),
    [],
  );
  assert.deepEqual(
    checkDialoguePunctuation('"Pergi sana!" teriak Raka. "Kenapa?" tanya dia.', "id"),
    [],
  );
  assert.deepEqual(
    checkDialoguePunctuation("“Go away,” said Raka.", "en"),
    [],
  );
});

test("dialogue: comma outside quote and capitalized tag", () => {
  assert.equal(
    checkDialoguePunctuation('"Pergi sana", kata Raka.', "id")[0]?.kind,
    "comma-outside-quote",
  );
  assert.equal(
    checkDialoguePunctuation('"Pergi sana," Kata Raka.', "id")[0]?.kind,
    "tag-capitalization",
  );
  assert.equal(
    checkDialoguePunctuation('"Go away!" Shouted Raka.', "en")[0]?.kind,
    "tag-capitalization",
  );
});

test("dialogue: unpaired quotes per paragraph (straight + smart)", () => {
  const straight = checkDialoguePunctuation(
    'Paragraf rapi.\n\n"Dialog tidak ditutup kata Raka.',
    "id",
  );
  assert.deepEqual(straight.map((i) => [i.kind, i.paragraphIndex]), [
    ["unpaired-quote", 1],
  ]);
  const smart = checkDialoguePunctuation("“Halo, kata Raka.", "id");
  assert.equal(smart[0]?.kind, "unpaired-quote");
  // Balanced quotes in separate paragraphs are fine.
  assert.deepEqual(
    checkDialoguePunctuation('"Satu," kata A.\n\n"Dua," kata B.', "id"),
    [],
  );
});

test("dialogue: chapter wrapper tags issues with chapter refs", () => {
  const issues = checkDialoguePunctuationChapters(
    [
      { id: "b", number: 2, body: '"Halo" kata Raka.' },
      { id: "a", number: 1, body: '"Halo," kata Raka.' },
    ],
    "id",
  );
  assert.equal(issues.length, 1);
  assert.equal(issues[0].chapterId, "b");
  assert.equal(issues[0].chapterNumber, 2);
});

// --- readability -----------------------------------------------------------

test("readability: metrics, dialogue ratio, labels ID/EN", () => {
  const hint = readabilityHint(
    '"Aku pergi sekarang," kata Raka. Ia menutup pintu perlahan.',
  );
  assert.equal(hint.sentenceCount, 2);
  assert.ok(hint.avgSentenceLength > 0);
  assert.equal(hint.dialogueWordCount, 3);
  assert.ok(hint.dialogueRatio > 0 && hint.dialogueRatio < 1);
  assert.ok(hint.score >= 70);
  assert.ok(hint.label.id.length > 0 && hint.label.en.length > 0);
});

test("readability: long dense prose scores lower than light prose", () => {
  const longSentence = `${"kata ".repeat(40).trim()}.`;
  const dense = readabilityHint(`${longSentence} ${longSentence}`);
  assert.equal(dense.longSentencePercent, 100);
  assert.ok(dense.score < 55);
  assert.ok(["dense", "very-dense"].includes(dense.level));

  const light = readabilityHint(
    "Raka berlari ke pasar pagi ini. Ia membeli roti hangat untuk adiknya. Matahari bersinar cerah sekali.",
  );
  assert.ok(light.score > dense.score);
  assert.equal(light.longSentenceCount, 0);
});

test("readability: empty body and per-chapter ordering", () => {
  const empty = readabilityHint("   ");
  assert.equal(empty.level, "empty");
  assert.equal(empty.score, 0);
  const per = readabilityForChapters([
    { id: "b", number: 2, body: "Satu kalimat saja di sini." },
    { id: "a", number: 1, body: "Kalimat pertama bab satu." },
  ]);
  assert.deepEqual(per.map((p) => p.chapterNumber), [1, 2]);
});

// --- review checklist ------------------------------------------------------

test("review checklist: template, toggle immutably, completion by category", () => {
  const list = createReviewChecklist("ch1");
  assert.equal(list.items.length, 12);
  assert.equal(reviewCompletion(list).percent, 0);

  const one = toggleReviewItem(list, "alur-1");
  assert.equal(list.items.find((i) => i.id === "alur-1")?.done, false);
  assert.equal(one.items.find((i) => i.id === "alur-1")?.done, true);
  // Explicit set + note.
  const noted = setReviewItemNote(toggleReviewItem(one, "alur-1", true), "alur-1", "ok");
  assert.equal(noted.items.find((i) => i.id === "alur-1")?.note, "ok");

  const allIds = list.items.map((i) => i.id);
  const done = createReviewChecklist("ch1", allIds);
  const completion = reviewCompletion(done);
  assert.equal(completion.percent, 100);
  assert.equal(completion.complete, true);
  assert.equal(completion.byCategory.konsistensi.complete, true);
  assert.equal(completion.byCategory.dialog.done, 3);
});

// --- batch grouping --------------------------------------------------------

test("batch grouping: by type+status, type, and status", () => {
  const groups = suggestBatchGroups([
    { id: "1", type: "bab", status: "draft" },
    { id: "2", type: "bab", status: "draft" },
    { id: "3", type: "bab", status: "published" },
    { id: "4", type: "outline", status: "draft" },
    { id: "5", type: "outline", status: "draft" },
    { id: "6", type: "catatan", status: "draft" },
  ]);
  assert.deepEqual(
    groups.byTypeAndStatus.map((g) => [g.type, g.status, g.count]),
    [["bab", "draft", 2], ["outline", "draft", 2]],
  );
  assert.deepEqual(groups.byType.map((g) => [g.type, g.count]), [
    ["bab", 3],
    ["outline", 2],
  ]);
  assert.deepEqual(groups.byStatus.map((g) => [g.status, g.count]), [
    ["draft", 5],
  ]);
  assert.deepEqual(groups.byType[0].itemIds, ["1", "2", "3"]);
  assert.ok(groups.byTypeAndStatus[0].label.id.includes("bab"));
});

test("batch grouping: minGroupSize and unknown type/status", () => {
  const items = [
    { id: "1" },
    { id: "2", type: null, status: null },
    { id: "3", type: "bab", status: "draft" },
  ];
  const groups = suggestBatchGroups(items);
  assert.equal(groups.byTypeAndStatus.length, 1);
  assert.equal(groups.byTypeAndStatus[0].type, null);
  assert.ok(groups.byTypeAndStatus[0].label.id.includes("tanpa tipe"));
  // Nothing reaches 3 by type (2 untyped, 1 bab).
  assert.deepEqual(suggestBatchGroups(items, { minGroupSize: 3 }).byType, []);
});
