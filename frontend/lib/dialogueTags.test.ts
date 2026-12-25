// Unit tests: node --test lib/dialogueTags.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  detectDialogueContext,
  filterDialogueTags,
  tagInsertText,
} from "./dialogueTags.ts";

test("triggers right after ,\" and .\" (straight + smart)", () => {
  assert.equal(detectDialogueContext('"Pergi,"', "id")?.stage, "tag");
  assert.equal(detectDialogueContext("“Pergi,”", "id")?.stage, "tag");
  assert.equal(detectDialogueContext('"Pergi."', "id")?.stage, "tag");
  assert.equal(detectDialogueContext('"Pergi," ', "id")?.query, "");
});

test("filters by partial tag word", () => {
  const ctx = detectDialogueContext('"Pergi," ta', "id");
  assert.equal(ctx?.stage, "tag");
  assert.equal(ctx?.query, "ta");
  assert.ok(filterDialogueTags("id", "ta").includes("tanya"));
  assert.ok(filterDialogueTags("id", "").includes("bisik"));
  assert.ok(filterDialogueTags("en", "whis").includes("whispered"));
});

test("no character-name suggestion after a tag", () => {
  assert.equal(detectDialogueContext('"Pergi," tanya Ra', "id"), null);
  assert.equal(detectDialogueContext('"Go," asked ', "en"), null);
});

test("no trigger in normal prose", () => {
  assert.equal(detectDialogueContext("Dia pergi ke pasar", "id"), null);
  assert.equal(detectDialogueContext('"Halo," kata dia sambil', "id"), null);
  assert.equal(detectDialogueContext("Harga 1,5 juta", "id"), null);
});

test("comma alone (no letter before) opens dialogue helper", () => {
  // paragraph start
  assert.deepEqual(detectDialogueContext(",", "id"), {
    stage: "comma", query: "", replaceStart: 0,
  });
  // after space / newline
  assert.equal(detectDialogueContext("Dia diam ,", "id")?.stage, "comma");
  assert.equal(detectDialogueContext("Dia diam ,", "id")?.replaceStart, 9);
  assert.equal(detectDialogueContext("Baris satu\n,", "id")?.stage, "comma");
  assert.equal(detectDialogueContext("  ,", "id")?.stage, "comma");
  // typing filters tags
  const ctx = detectDialogueContext(",te", "id");
  assert.equal(ctx?.stage, "comma");
  assert.equal(ctx?.query, "te");
  assert.equal(ctx?.replaceStart, 0);
  assert.ok(filterDialogueTags("id", "te").includes("teriak"));
  assert.equal(detectDialogueContext("Dia diam ,bis", "id")?.query, "bis");
});

test("comma after a letter is ordinary punctuation, never triggers", () => {
  assert.equal(detectDialogueContext("kata,", "id"), null);
  assert.equal(detectDialogueContext("Dia pergi, lalu", "id"), null);
  assert.equal(detectDialogueContext("kata,ta", "id"), null);
  assert.equal(detectDialogueContext("Harga 1,5", "id"), null);
  assert.equal(detectDialogueContext("Bab 1,", "id"), null);
});

test("space after the comma cancels, leaving a literal comma", () => {
  assert.equal(detectDialogueContext(", ", "id"), null);
  assert.equal(detectDialogueContext("Dia diam , ", "id"), null);
  assert.equal(detectDialogueContext(",teriak ", "id"), null);
});

test("comma after closing quote shows tags, insertion is just the tag", async () => {
  const { quoteCommaInsertText } = await import("./dialogueTags.ts");
  // "Pergi sana",| — menu appears, replaceStart at the closing quote
  const ctx = detectDialogueContext('"Pergi sana",', "id");
  assert.equal(ctx?.stage, "quoteComma");
  assert.equal(ctx?.query, "");
  assert.equal(ctx?.replaceStart, 11);
  // smart quote + filtering while typing
  assert.equal(detectDialogueContext("“Pergi sana”,", "id")?.stage, "quoteComma");
  assert.equal(detectDialogueContext('"Pergi sana",te', "id")?.query, "te");
  assert.equal(detectDialogueContext('"Pergi sana", te', "id")?.query, "te");
  // chosen tag: comma moves inside, no duplicated ,"
  assert.equal(quoteCommaInsertText('"', "teriak"), '," teriak ');
  assert.equal(quoteCommaInsertText("”", "teriak"), ",” teriak ");
  const before = '"Pergi sana",';
  const result =
    before.slice(0, ctx!.replaceStart) + quoteCommaInsertText('"', "teriak");
  assert.equal(result, '"Pergi sana," teriak ');
  // finished sentence no longer triggers
  assert.equal(detectDialogueContext('"Pergi sana", teriak Raka', "id"), null);
});

test("tag lists are generous, common first, filterable", async () => {
  const { DIALOGUE_TAGS_ID, DIALOGUE_TAGS_EN } = await import("./dialogueTags.ts");
  assert.equal(DIALOGUE_TAGS_ID.length, 60);
  assert.equal(DIALOGUE_TAGS_EN.length, 57);
  assert.equal(new Set(DIALOGUE_TAGS_ID).size, DIALOGUE_TAGS_ID.length);
  assert.equal(new Set(DIALOGUE_TAGS_EN).size, DIALOGUE_TAGS_EN.length);
  assert.deepEqual(DIALOGUE_TAGS_ID.slice(0, 3), ["kata", "tanya", "jawab"]);
  for (const tag of ["tukas", "timpal", "sambung", "jerit", "raung", "rengek", "mohon", "ancam", "ejek", "gerutu", "isak"]) {
    assert.ok(DIALOGUE_TAGS_ID.includes(tag as never), tag);
  }
  assert.ok(filterDialogueTags("id", "tuk").includes("tukas"));
  assert.ok(filterDialogueTags("id", "jer").includes("jerit"));
  assert.ok(filterDialogueTags("en", "scre").includes("screamed"));
  assert.ok(filterDialogueTags("en", "beg").includes("begged"));
});

test("insert text follows convention", () => {
  assert.equal(tagInsertText("tanya", false), " tanya ");
  assert.equal(tagInsertText("tanya", true), "tanya ");
});

test("planDialogueTagInsert ready-made format", async () => {
  const { planDialogueTagInsert } = await import("./dialogueTags.ts");
  // empty/start: template, caret inside quotes
  assert.deepEqual(planDialogueTagInsert("", "teriak", false), {
    deleteBefore: 0, text: '"," teriak ', caretOffset: 1,
  });
  assert.equal(planDialogueTagInsert("  ", "asked", true).text, "“,” asked ");
  // after dialogue text without closing
  assert.deepEqual(planDialogueTagInsert('"Pergi sana', "teriak", false), {
    deleteBefore: 0, text: '," teriak ', caretOffset: 10,
  });
  // already closed ,"
  assert.equal(planDialogueTagInsert('"Pergi,"', "tanya", false).text, " tanya ");
  assert.equal(planDialogueTagInsert('"Pergi," ', "tanya", false).text, "tanya ");
  // closed quote without comma: quote replaced by ,"
  assert.deepEqual(planDialogueTagInsert('"Pergi"', "teriak", false), {
    deleteBefore: 1, text: '," teriak ', caretOffset: 10,
  });
  // trailing space removed
  assert.equal(planDialogueTagInsert('"Pergi sana ', "teriak", false).deleteBefore, 1);
});
