// Unit tests: node --test lib/suggestionSelection.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildSelectionSpan,
  expandSelectionSpan,
  sentenceBounds,
  type SelectionParagraph,
} from "./suggestionSelection.ts";

const paras: SelectionParagraph[] = [
  {
    text: "Satu jam bisa terasa seperti sekejap. Setiap sudut kedai kopi menyimpan kenangannya sendiri.",
    offsetBase: 0,
    box: false,
  },
  {
    text: "Bimo mengangguk, meski dadanya terasa sesak.",
    offsetBase: 0,
    box: false,
  },
  { text: "Kotak status", offsetBase: 0, box: true },
];

test("selection: satu kata, kalimat, dan paragraf penuh", () => {
  const wordAt = paras[0].text.indexOf("sudut");
  const word = buildSelectionSpan(
    paras,
    { paragraphIndex: 0, offset: wordAt },
    { paragraphIndex: 0, offset: wordAt + 5 },
  );
  assert.equal(typeof word, "object");
  if (typeof word === "string") return;
  assert.equal(word.text, "sudut");

  const sentence = expandSelectionSpan(paras, word, "sentence");
  assert.equal(
    sentence.text,
    "Setiap sudut kedai kopi menyimpan kenangannya sendiri.",
  );
  assert.equal(sentence.startOffset, paras[0].text.indexOf("Setiap"));

  const paragraph = expandSelectionSpan(paras, word, "paragraph");
  assert.equal(paragraph.text, paras[0].text);
  assert.equal(paragraph.startOffset, 0);
  assert.equal(paragraph.endOffset, [...paras[0].text].length);
});

test("selection: blok bebas lintas paragraf, urutan terbalik, trim", () => {
  const span = buildSelectionSpan(
    paras,
    { paragraphIndex: 1, offset: 14 },
    { paragraphIndex: 0, offset: paras[0].text.indexOf("sudut") },
  );
  assert.equal(typeof span, "object");
  if (typeof span === "string") return;
  assert.equal(span.paragraphIndex, 0);
  assert.equal(span.endParagraphIndex, 1);
  assert.ok(span.text.startsWith("sudut kedai kopi"));
  assert.ok(span.text.includes("\nBimo "));
  assert.equal(span.endOffset - span.startOffset, [...span.text].length);

  // Whitespace-only and text-box spans are refused distinctly.
  assert.equal(
    buildSelectionSpan(
      paras,
      { paragraphIndex: 0, offset: 4 },
      { paragraphIndex: 0, offset: 5 },
    ),
    "empty",
  );
  assert.equal(
    buildSelectionSpan(
      paras,
      { paragraphIndex: 1, offset: 0 },
      { paragraphIndex: 2, offset: 3 },
    ),
    "box",
  );
});

test("selection: offsetBase penanda rata + batas kalimat dialog", () => {
  const aligned: SelectionParagraph[] = [
    { text: "Halo dunia. Apa kabar?", offsetBase: 4, box: false },
  ];
  const span = buildSelectionSpan(
    aligned,
    { paragraphIndex: 0, offset: 5 },
    { paragraphIndex: 0, offset: 10 },
  );
  assert.equal(typeof span, "object");
  if (typeof span === "string") return;
  assert.equal(span.text, "dunia");
  assert.equal(span.startOffset, 9);
  assert.equal(span.endOffset, 14);

  const dialogue = '"Aku tidak minta kau percaya," katanya pelan. Ia pergi.';
  const at = dialogue.indexOf("percaya");
  const [start, end] = sentenceBounds(dialogue, at, at + 7);
  assert.equal(
    dialogue.slice(start, end),
    '"Aku tidak minta kau percaya," katanya pelan.',
  );
});
