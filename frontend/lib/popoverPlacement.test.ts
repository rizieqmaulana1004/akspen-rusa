// Unit tests for lib/popoverPlacement.ts — run: node --test lib/popoverPlacement.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { placePopover, clamp, POPOVER_WIDTH } from "./popoverPlacement.ts";

const para = { top: 300, left: 340, right: 940, bottom: 380, width: 600, height: 80 };

test("places right of paragraph when space allows", () => {
  const p = placePopover(para, 420, 1600, 900);
  assert.equal(p.side, "right");
  assert.equal(p.left, para.right + 14);
  assert.equal(p.top, para.top - 8);
});

test("flips left when right side is too narrow", () => {
  const shifted = { ...para, left: 500, right: 1100 };
  const p = placePopover(shifted, 420, 1280, 900);
  assert.equal(p.side, "left");
  assert.equal(p.left, shifted.left - 14 - POPOVER_WIDTH);
});

test("drops below when neither side fits, clamped horizontally", () => {
  const narrow = { top: 200, left: 40, right: 760, bottom: 280, width: 720, height: 80 };
  const p = placePopover(narrow, 420, 800, 900);
  assert.equal(p.side, "below");
  assert.ok(p.left >= 12);
  assert.ok(p.left + POPOVER_WIDTH <= 800 - 12);
  assert.equal(p.top, narrow.bottom + 14);
});

test("laptop width: anchors right edge clamped into viewport", () => {
  const p = placePopover(para, 420, 1280, 900);
  assert.equal(p.side, "right");
  assert.equal(p.left, 1280 - POPOVER_WIDTH - 12);
  assert.equal(p.top, para.top - 8);
});

test("clamps top inside viewport for paragraphs near bottom", () => {
  const low = { ...para, top: 820, bottom: 900 };
  const p = placePopover(low, 420, 1600, 900);
  assert.ok(p.top + 420 <= 900 - 12);
  assert.ok(p.top >= 12);
});

test("clamps top for paragraphs near top (scrolled)", () => {
  const high = { ...para, top: -40, bottom: 40 };
  const p = placePopover(high, 420, 1600, 900);
  assert.equal(p.top, 12);
});

test("arrow stays inside the card", () => {
  const low = { ...para, top: 860, bottom: 940 };
  const p = placePopover(low, 420, 1600, 900);
  assert.ok(p.arrowTop >= 20 && p.arrowTop <= 420 - 28);
});

test("clamp handles inverted range", () => {
  assert.equal(clamp(5, 10, 0), 10);
  assert.equal(clamp(50, 0, 100), 50);
});
