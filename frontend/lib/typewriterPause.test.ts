// Unit tests: node --test lib/typewriterPause.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isManualScrollUp,
  isWritingPosition,
  nextTypewriterPaused,
} from "./typewriterPause.ts";

test("manual scroll up / caret earlier pauses centering", () => {
  assert.equal(nextTypewriterPaused(false, "manualScrollUp"), true);
  assert.equal(nextTypewriterPaused(false, "caretEarlier"), true);
  assert.equal(nextTypewriterPaused(true, "manualScrollUp"), true);
});

test("typing, writing position, and End resume centering", () => {
  assert.equal(nextTypewriterPaused(true, "type"), false);
  assert.equal(nextTypewriterPaused(true, "caretAtWritingPosition"), false);
  assert.equal(nextTypewriterPaused(true, "pressEnd"), false);
  assert.equal(nextTypewriterPaused(false, "type"), false);
});

test("review then write again: pause then resume", () => {
  let paused = false;
  paused = nextTypewriterPaused(paused, "manualScrollUp");
  assert.equal(paused, true);
  paused = nextTypewriterPaused(paused, "caretEarlier");
  assert.equal(paused, true);
  paused = nextTypewriterPaused(paused, "type");
  assert.equal(paused, false);
});

test("writing position is end of last block only", () => {
  assert.equal(isWritingPosition(4, 5, 10, 10), true);
  assert.equal(isWritingPosition(4, 5, 9, 10), false);
  assert.equal(isWritingPosition(3, 5, 10, 10), false);
  assert.equal(isWritingPosition(0, 1, 0, 0), true);
  assert.equal(isWritingPosition(0, 0, 0, 0), false);
});

test("programmatic centering scroll is not manual scroll up", () => {
  // our smooth scroll moments ago: ignored even if top decreased
  assert.equal(isManualScrollUp(400, 600, 1000, 800), false);
  // author scrolls up later: manual
  assert.equal(isManualScrollUp(400, 600, 2000, 800), true);
  // scrolling down is not a pause trigger
  assert.equal(isManualScrollUp(700, 600, 2000, 800), false);
  // tiny jitter ignored
  assert.equal(isManualScrollUp(598, 600, 2000, 800), false);
});
