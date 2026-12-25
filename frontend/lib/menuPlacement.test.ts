// Unit tests for lib/menuPlacement.ts — run: node --test lib/menuPlacement.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { placeMenu, sortCommandsByGroup } from "./menuPlacement.ts";

test("menu below caret when space allows (980x587)", () => {
  const p = placeMenu({ left: 300, top: 200, bottom: 224 }, 980, 587);
  assert.equal(p.flipped, false);
  assert.equal(p.y, 230);
  assert.ok(p.y + p.maxHeight <= 587 - 8);
  assert.ok(p.x + 320 <= 980 - 8);
});

test("flips above caret near the bottom, never overflowing", () => {
  const p = placeMenu({ left: 300, top: 520, bottom: 544 }, 980, 587);
  assert.equal(p.flipped, true);
  assert.ok(p.y >= 8);
  assert.ok(p.y + p.maxHeight <= 520 - 6);
});

test("caps height to available space on short viewports", () => {
  const p = placeMenu({ left: 40, top: 300, bottom: 324 }, 390, 500);
  assert.ok(p.y + p.maxHeight <= 500 - 8);
  assert.ok(p.maxHeight >= 96);
});

test("clamps x on mobile widths", () => {
  const p = placeMenu({ left: 350, top: 100, bottom: 124 }, 390, 700);
  assert.ok(p.x >= 8);
  assert.ok(p.x + Math.min(320, 390 - 16) <= 390 - 8);
});

test("sortCommandsByGroup dedupes interleaved category headings", () => {
  const input = [
    { id: "a", group: "chapter" },
    { id: "b", group: "format" },
    { id: "c", group: "chapter" },
    { id: "d", group: "box" },
    { id: "e", group: "format" },
  ];
  const sorted = sortCommandsByGroup(input);
  assert.deepEqual(
    sorted.map((c) => c.id),
    ["b", "e", "d", "a", "c"],
  );
  const headings = sorted.filter(
    (c, i) => i === 0 || sorted[i - 1].group !== c.group,
  );
  assert.equal(new Set(headings.map((c) => c.group)).size, headings.length);
});
