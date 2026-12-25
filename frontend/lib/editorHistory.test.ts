// Unit tests for lib/editorHistory.ts —
// run: node --test lib/editorHistory.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { createEditorHistory } from "./editorHistory.ts";

test("undo/redo walk snapshots", () => {
  const h = createEditorHistory();
  h.push("satu");
  h.push("satu dua");
  h.push("satu dua tiga");
  assert.equal(h.canUndo(), true);
  assert.equal(h.undo(), "satu dua");
  assert.equal(h.undo(), "satu");
  assert.equal(h.undo(), null);
  assert.equal(h.canRedo(), true);
  assert.equal(h.redo(), "satu dua");
  assert.equal(h.redo(), "satu dua tiga");
  assert.equal(h.redo(), null);
});

test("push after undo clears the redo branch", () => {
  const h = createEditorHistory();
  h.push("a");
  h.push("b");
  assert.equal(h.undo(), "a");
  h.push("c");
  assert.equal(h.canRedo(), false);
  assert.equal(h.redo(), null);
  assert.equal(h.undo(), "a");
});

test("identical states are not recorded twice", () => {
  const h = createEditorHistory();
  h.push("a");
  h.push("a");
  h.push("a");
  assert.equal(h.canUndo(), false);
});

test("reset forgets other chapters", () => {
  const h = createEditorHistory();
  h.push("bab 1");
  h.push("bab 1 edit");
  h.reset("bab 2");
  assert.equal(h.canUndo(), false);
  assert.equal(h.undo(), null);
  h.push("bab 2 edit");
  assert.equal(h.undo(), "bab 2");
});

test("history is capped", () => {
  const h = createEditorHistory(3);
  for (let i = 0; i < 10; i++) h.push(`s${i}`);
  let steps = 0;
  while (h.undo() !== null) steps++;
  assert.equal(steps, 3);
});
