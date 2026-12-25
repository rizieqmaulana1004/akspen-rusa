// Unit tests for lib/editorEscape.ts —
// run: node --test lib/editorEscape.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  blankClickSlot,
  escapeParagraphSlots,
  isEscapeBlockKind,
} from "./editorEscape.ts";

test("box-only chapter gets escape paragraphs before and after", () => {
  assert.deepEqual(escapeParagraphSlots(["status"]), [true, true]);
  assert.deepEqual(escapeParagraphSlots(["chat"]), [true, true]);
});

test("box at the end / start only needs the outer slot", () => {
  assert.deepEqual(escapeParagraphSlots(["paragraph", "status"]), [
    false,
    false,
    true,
  ]);
  assert.deepEqual(escapeParagraphSlots(["status", "paragraph"]), [
    true,
    false,
    false,
  ]);
});

test("adjacent boxes get a paragraph between them", () => {
  assert.deepEqual(escapeParagraphSlots(["chat", "document"]), [
    true,
    true,
    true,
  ]);
  assert.deepEqual(
    escapeParagraphSlots(["paragraph", "chat", "note", "paragraph"]),
    [false, false, true, false, false],
  );
});

test("plain narration needs no escape paragraphs", () => {
  assert.deepEqual(escapeParagraphSlots(["paragraph", "heading", "quote"]), [
    false,
    false,
    false,
    false,
  ]);
  assert.deepEqual(escapeParagraphSlots([]), [false]);
});

test("divider counts as an escape block", () => {
  assert.equal(isEscapeBlockKind("divider"), true);
  assert.equal(isEscapeBlockKind("paragraph"), false);
  assert.equal(isEscapeBlockKind(undefined), false);
  assert.deepEqual(escapeParagraphSlots(["paragraph", "divider"]), [
    false,
    false,
    true,
  ]);
});

test("blank click maps to the nearest slot", () => {
  const edges = [
    { top: 100, bottom: 200 },
    { top: 220, bottom: 320 },
  ];
  assert.equal(blankClickSlot(edges, 50), 0); // above everything
  assert.equal(blankClickSlot(edges, 210), 1); // gap between blocks
  assert.equal(blankClickSlot(edges, 500), 2); // below everything
  assert.equal(blankClickSlot([], 500), 0);
});
