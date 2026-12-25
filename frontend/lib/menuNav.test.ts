// Unit tests for lib/menuNav.ts — run: node --test lib/menuNav.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { isMenuNavKey, nextMenuIndex } from "./menuNav.ts";

test("arrows move and wrap", () => {
  assert.equal(nextMenuIndex(0, "ArrowDown", 5), 1);
  assert.equal(nextMenuIndex(4, "ArrowDown", 5), 0);
  assert.equal(nextMenuIndex(0, "ArrowUp", 5), 4);
  assert.equal(nextMenuIndex(2, "ArrowUp", 5), 1);
});

test("page keys jump by page size and clamp", () => {
  assert.equal(nextMenuIndex(0, "PageDown", 30), 8);
  assert.equal(nextMenuIndex(25, "PageDown", 30), 29);
  assert.equal(nextMenuIndex(20, "PageUp", 30), 12);
  assert.equal(nextMenuIndex(3, "PageUp", 30), 0);
  assert.equal(nextMenuIndex(0, "PageDown", 30, 5), 5);
});

test("home/end go to first/last", () => {
  assert.equal(nextMenuIndex(17, "Home", 30), 0);
  assert.equal(nextMenuIndex(17, "End", 30), 29);
});

test("empty menu and out-of-range current are safe", () => {
  assert.equal(nextMenuIndex(0, "ArrowDown", 0), 0);
  assert.equal(nextMenuIndex(99, "ArrowDown", 5), 0);
  assert.equal(nextMenuIndex(-3, "End", 5), 4);
});

test("isMenuNavKey", () => {
  assert.equal(isMenuNavKey("ArrowDown"), true);
  assert.equal(isMenuNavKey("PageUp"), true);
  assert.equal(isMenuNavKey("Enter"), false);
  assert.equal(isMenuNavKey("a"), false);
});
