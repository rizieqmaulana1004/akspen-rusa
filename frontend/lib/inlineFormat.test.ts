// Unit tests for lib/inlineFormat.ts — run: node --test lib/inlineFormat.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  INLINE_FORMAT_CYCLE,
  inlineFormatCycleCommands,
  inlineFormatMode,
  nextInlineFormatMode,
  type InlineFormatMarks,
} from "./inlineFormat.ts";

const marks = (
  bold = false,
  italic = false,
  underline = false,
): InlineFormatMarks => ({ bold, italic, underline });

test("cycle order normal→tebal→miring→garis bawah→normal", () => {
  assert.deepEqual(
    [...INLINE_FORMAT_CYCLE],
    ["none", "bold", "italic", "underline"],
  );
  assert.equal(nextInlineFormatMode("none"), "bold");
  assert.equal(nextInlineFormatMode("bold"), "italic");
  assert.equal(nextInlineFormatMode("italic"), "underline");
  assert.equal(nextInlineFormatMode("underline"), "none");
});

test("mode from marks, combined marks report furthest in cycle", () => {
  assert.equal(inlineFormatMode(marks()), "none");
  assert.equal(inlineFormatMode(marks(true)), "bold");
  assert.equal(inlineFormatMode(marks(false, true)), "italic");
  assert.equal(inlineFormatMode(marks(false, false, true)), "underline");
  assert.equal(inlineFormatMode(marks(true, true)), "italic");
  assert.equal(inlineFormatMode(marks(true, true, true)), "underline");
});

test("click commands land on exactly the next mode", () => {
  // normal → bold: just turn bold on.
  assert.deepEqual(inlineFormatCycleCommands(marks()), ["bold"]);
  // bold → italic: bold off, italic on (exclusive).
  assert.deepEqual(inlineFormatCycleCommands(marks(true)), [
    "bold",
    "italic",
  ]);
  // italic → underline.
  assert.deepEqual(inlineFormatCycleCommands(marks(false, true)), [
    "italic",
    "underline",
  ]);
  // underline → normal: only turn underline off.
  assert.deepEqual(inlineFormatCycleCommands(marks(false, false, true)), [
    "underline",
  ]);
});

test("combined marks are cleaned up on the next click", () => {
  // bold+italic shows Miring; click → underline only.
  assert.deepEqual(inlineFormatCycleCommands(marks(true, true)), [
    "bold",
    "italic",
    "underline",
  ]);
  // Everything on shows Garis bawah; click → normal, all off.
  assert.deepEqual(inlineFormatCycleCommands(marks(true, true, true)), [
    "bold",
    "italic",
    "underline",
  ]);
  // bold+underline shows Garis bawah; click → normal.
  assert.deepEqual(inlineFormatCycleCommands(marks(true, false, true)), [
    "bold",
    "underline",
  ]);
});

test("full click loop returns to normal", () => {
  let current = marks();
  const seen: string[] = [inlineFormatMode(current)];
  for (let i = 0; i < 4; i++) {
    for (const command of inlineFormatCycleCommands(current)) {
      current = { ...current, [command]: !current[command] };
    }
    seen.push(inlineFormatMode(current));
  }
  assert.deepEqual(seen, ["none", "bold", "italic", "underline", "none"]);
  assert.deepEqual(current, marks());
});
