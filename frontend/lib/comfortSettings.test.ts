// Unit tests for lib/comfortSettings.ts — run: node --test lib/comfortSettings.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_COMFORT,
  comfortEditorStyle,
  comfortStorageKey,
  comfortStrings,
  normalizeComfortSettings,
  parseComfortSettings,
  patchComfortSettings,
  serializeComfortSettings,
} from "./comfortSettings.ts";

test("defaults match the pre-settings editor look", () => {
  assert.deepEqual(normalizeComfortSettings(null), DEFAULT_COMFORT);
  assert.deepEqual(normalizeComfortSettings("junk"), DEFAULT_COMFORT);
  assert.deepEqual(normalizeComfortSettings([1, 2]), DEFAULT_COMFORT);
  assert.equal(DEFAULT_COMFORT.fontSizePx, 20);
  assert.equal(DEFAULT_COMFORT.columnWidthPx, 720);
});

test("numbers clamp to ranges and round", () => {
  const s = normalizeComfortSettings({
    fontSizePx: 99,
    lineHeight: 1.234,
    columnWidthPx: 100,
    splitWidthPx: 9999,
  });
  assert.equal(s.fontSizePx, 24);
  assert.equal(s.lineHeight, 1.5);
  assert.equal(s.columnWidthPx, 560);
  assert.equal(s.splitWidthPx, 520);
  assert.equal(normalizeComfortSettings({ lineHeight: 1.85 }).lineHeight, 1.85);
  assert.equal(normalizeComfortSettings({ fontSizePx: 18.6 }).fontSizePx, 19);
});

test("non-finite and wrong-typed fields fall back", () => {
  const s = normalizeComfortSettings({
    fontSizePx: Number.NaN,
    lineHeight: "wide",
    warmTint: "yes",
    dimInactiveParagraphs: 0,
  });
  assert.equal(s.fontSizePx, DEFAULT_COMFORT.fontSizePx);
  assert.equal(s.lineHeight, DEFAULT_COMFORT.lineHeight);
  assert.equal(s.warmTint, DEFAULT_COMFORT.warmTint);
  assert.equal(s.dimInactiveParagraphs, DEFAULT_COMFORT.dimInactiveParagraphs);
});

test("patch merges and re-normalizes", () => {
  const next = patchComfortSettings(DEFAULT_COMFORT, {
    warmTint: true,
    fontSizePx: 30,
  });
  assert.equal(next.warmTint, true);
  assert.equal(next.fontSizePx, 24);
  assert.equal(next.columnWidthPx, DEFAULT_COMFORT.columnWidthPx);
});

test("storage key is per author with device fallback", () => {
  assert.equal(comfortStorageKey("user-1"), "novelovia-write-comfort:user-1");
  assert.equal(comfortStorageKey(null), "novelovia-write-comfort:device");
  assert.equal(comfortStorageKey("  "), "novelovia-write-comfort:device");
  assert.equal(comfortStorageKey(undefined), "novelovia-write-comfort:device");
});

test("parse/serialize round-trip, corrupt input gives defaults", () => {
  const custom = { ...DEFAULT_COMFORT, fontSizePx: 17, warmTint: true };
  assert.deepEqual(parseComfortSettings(serializeComfortSettings(custom)), custom);
  assert.deepEqual(parseComfortSettings("{oops"), DEFAULT_COMFORT);
  assert.deepEqual(parseComfortSettings(null), DEFAULT_COMFORT);
});

test("editor style + bilingual strings", () => {
  assert.deepEqual(comfortEditorStyle(DEFAULT_COMFORT), {
    fontSize: 20,
    lineHeight: 1.9,
  });
  assert.equal(comfortStrings("id").comfort, "Kenyamanan Menulis");
  assert.equal(comfortStrings("en").comfort, "Writing Comfort");
  assert.equal(comfortStrings("fr").comfort, "Kenyamanan Menulis");
  // Every key exists in both languages (no half-translated panel).
  assert.deepEqual(
    Object.keys(comfortStrings("id")).sort(),
    Object.keys(comfortStrings("en")).sort(),
  );
});
