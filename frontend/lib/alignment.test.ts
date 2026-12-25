// Unit tests for lib/alignment.ts — run: node --test lib/alignment.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  ALIGN_CYCLE,
  alignClass,
  alignFromCode,
  alignPrefix,
  alignToCode,
  defaultAlignForKind,
  nextAlign,
  parseAlignPrefix,
} from "./alignment.ts";
import { parseTextBoxLine, serializeTextBox } from "./textBoxes.ts";

test("cycle order kiri→tengah→kanan→rata→kiri", () => {
  assert.deepEqual([...ALIGN_CYCLE], ["left", "center", "right", "justify"]);
  assert.equal(nextAlign("left"), "center");
  assert.equal(nextAlign("center"), "right");
  assert.equal(nextAlign("right"), "justify");
  assert.equal(nextAlign("justify"), "left");
  assert.equal(nextAlign(null), "left");
  assert.equal(nextAlign(undefined), "left");
  // Full loop returns to start.
  let mode = nextAlign("justify");
  for (let i = 0; i < 4; i++) mode = nextAlign(mode);
  assert.equal(mode, "left");
});

test("payload codes round-trip and reject junk", () => {
  for (const align of ALIGN_CYCLE) {
    assert.equal(alignFromCode(alignToCode(align)), align);
    assert.equal(alignFromCode(align), align);
  }
  assert.equal(alignFromCode("x"), null);
  assert.equal(alignFromCode(42), null);
  assert.equal(alignFromCode(undefined), null);
});

test("paragraph marker parse incl. legacy ::center::", () => {
  assert.deepEqual(parseAlignPrefix("::align-left:: Halo dunia"), {
    align: "left",
    rest: "Halo dunia",
    markerLength: "::align-left:: ".length,
  });
  assert.equal(parseAlignPrefix("::align-justify::Rata").align, "justify");
  assert.equal(parseAlignPrefix("::center:: Tengah").align, "center");
  assert.equal(parseAlignPrefix("::center:: Tengah").rest, "Tengah");
  assert.deepEqual(parseAlignPrefix("Paragraf biasa"), {
    align: null,
    rest: "Paragraf biasa",
    markerLength: 0,
  });
  // Not a marker when the mode is unknown or mid-line.
  assert.equal(parseAlignPrefix("::align-diagonal:: x").align, null);
  assert.equal(parseAlignPrefix("teks ::align-left:: x").align, null);
});

test("marker only stored when it overrides the default", () => {
  assert.equal(alignPrefix("justify", "justify"), "");
  assert.equal(alignPrefix(null, "justify"), "");
  assert.equal(alignPrefix("left", "justify"), "::align-left:: ");
  assert.equal(alignPrefix("center", "center"), "");
  assert.equal(alignPrefix("justify", "center"), "::align-justify:: ");
  // Round-trip: stored line parses back to the same mode + text.
  const line = `${alignPrefix("right", "justify")}Tepi kanan`;
  const parsed = parseAlignPrefix(line);
  assert.equal(parsed.align, "right");
  assert.equal(parsed.rest, "Tepi kanan");
});

test("defaults: prose justified, heading/system center, chat/note/status left", () => {
  assert.equal(defaultAlignForKind("paragraph"), "justify");
  assert.equal(defaultAlignForKind("quote"), "justify");
  assert.equal(defaultAlignForKind("document"), "justify");
  assert.equal(defaultAlignForKind("heading"), "center");
  assert.equal(defaultAlignForKind("system"), "center");
  assert.equal(defaultAlignForKind("chat"), "left");
  assert.equal(defaultAlignForKind("note"), "left");
  assert.equal(defaultAlignForKind("status"), "left");
  assert.equal(alignClass("justify"), "text-justify");
});

test("box payload align field round-trips per box kind", () => {
  const chat = serializeTextBox({
    kind: "chat",
    align: "center",
    bubbles: [{ from: "Raka", side: "left", text: "Halo" }],
  });
  assert.match(chat, /"a":"c"/);
  const parsedChat = parseTextBoxLine(chat);
  assert.equal(parsedChat?.kind, "chat");
  assert.equal(parsedChat?.align, "center");

  const doc = serializeTextBox({
    kind: "document",
    title: "Kontrak",
    lines: ["Pasal 1"],
    align: "right",
  });
  assert.equal(parseTextBoxLine(doc)?.align, "right");

  const status = serializeTextBox({
    kind: "status",
    align: "justify",
    sheet: { name: "Raka", level: 1, title: "", stats: [] },
  });
  assert.match(status, /"a":"j"/);
  assert.equal(parseTextBoxLine(status)?.align, "justify");

  // No override = no field stored; junk code ignored.
  const plain = serializeTextBox({
    kind: "note",
    title: "Catatan",
    lines: ["isi"],
  });
  assert.doesNotMatch(plain, /"a":/);
  assert.equal(parseTextBoxLine(plain)?.align, undefined);
  const junk = parseTextBoxLine('::catatan:: {"t":"X","l":["y"],"a":"z"}');
  assert.equal(junk?.align, undefined);
});
