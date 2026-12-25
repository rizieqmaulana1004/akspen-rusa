// Unit tests for lib/readerAccess.ts — run: node --test lib/readerAccess.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classifyChapterError,
  throttleCooldownSeconds,
} from "./readerAccess.ts";

test("reading requires login: 401 is the login gate, never content", () => {
  assert.equal(classifyChapterError(401, "unauthorized"), "login");
});

test("locked chapter is the paywall", () => {
  assert.equal(classifyChapterError(403, "chapter_locked"), "locked");
});

test("staff, adult, missing and throttle keep honest states", () => {
  assert.equal(classifyChapterError(403, "staff_console_only"), "staff");
  assert.equal(classifyChapterError(403, "adult_content_hidden"), "adult");
  assert.equal(classifyChapterError(404, "chapter_not_found"), "notfound");
  assert.equal(classifyChapterError(429, "rate_limited"), "ratelimited");
  assert.equal(classifyChapterError(500, "internal"), "error");
});

test("throttle cooldown honors Retry-After within bounds", () => {
  assert.equal(throttleCooldownSeconds(null), 15);
  assert.equal(throttleCooldownSeconds(undefined), 15);
  assert.equal(throttleCooldownSeconds(0), 15);
  assert.equal(throttleCooldownSeconds(2), 5);
  assert.equal(throttleCooldownSeconds(30), 30);
  assert.equal(throttleCooldownSeconds(3600), 60);
});
