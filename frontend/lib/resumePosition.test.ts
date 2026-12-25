// Unit tests for lib/resumePosition.ts — run: node --test lib/resumePosition.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  clampResumePosition,
  normalizeResumePosition,
  parsePinSelection,
  parseResumePosition,
  pinStorageKey,
  resumeStorageKey,
  sameResumePosition,
  serializeResumePosition,
  type ResumePosition,
} from "./resumePosition.ts";

const pos: ResumePosition = {
  blockIndex: 12,
  caretOffset: 34,
  scrollTop: 1234.5,
  hasCaret: true,
  updatedAt: 1700000000000,
};

test("normalize accepts a valid position, floors and clamps negatives", () => {
  assert.deepEqual(normalizeResumePosition(pos), pos);
  assert.deepEqual(
    normalizeResumePosition({ blockIndex: 3.9, caretOffset: -2, scrollTop: -10 }),
    { blockIndex: 3, caretOffset: 0, scrollTop: 0, hasCaret: true, updatedAt: 0 },
  );
  assert.equal(
    normalizeResumePosition({ ...pos, hasCaret: false })?.hasCaret,
    false,
  );
});

test("normalize rejects unusable input", () => {
  assert.equal(normalizeResumePosition(null), null);
  assert.equal(normalizeResumePosition("x"), null);
  assert.equal(normalizeResumePosition({ blockIndex: 1 }), null);
  assert.equal(
    normalizeResumePosition({ blockIndex: Number.NaN, caretOffset: 0, scrollTop: 0 }),
    null,
  );
});

test("clamp lands inside the document as it exists now", () => {
  const lengths = [10, 5, 100];
  const clamped = clampResumePosition(pos, lengths.length, (i) => lengths[i]);
  assert.equal(clamped?.blockIndex, 2);
  assert.equal(clamped?.caretOffset, 34);
  const short = clampResumePosition(
    { ...pos, blockIndex: 1, caretOffset: 99 },
    lengths.length,
    (i) => lengths[i],
  );
  assert.equal(short?.caretOffset, 5);
  assert.equal(clampResumePosition(pos, 0, () => 0), null);
});

test("storage keys are per author + novel + page", () => {
  assert.equal(
    resumeStorageKey("u1", "pedang-langit", "12"),
    "novelovia-write-resume:u1:pedang-langit:12",
  );
  assert.equal(
    resumeStorageKey(null, "pedang-langit", "doc-abc"),
    "novelovia-write-resume:device:pedang-langit:doc-abc",
  );
  assert.equal(pinStorageKey("u1", "pedang-langit"), "novelovia-write-pin:u1:pedang-langit");
  assert.equal(pinStorageKey(undefined, "x"), "novelovia-write-pin:device:x");
});

test("parse/serialize round-trip, corrupt input is null", () => {
  assert.deepEqual(parseResumePosition(serializeResumePosition(pos)), pos);
  assert.equal(parseResumePosition("{nope"), null);
  assert.equal(parseResumePosition(null), null);
});

test("pin selection parses document and bible, rejects junk", () => {
  assert.deepEqual(parsePinSelection('{"kind":"bible"}'), { kind: "bible" });
  assert.deepEqual(parsePinSelection('{"kind":"document","documentId":"d1"}'), {
    kind: "document",
    documentId: "d1",
  });
  assert.equal(parsePinSelection('{"kind":"document","documentId":""}'), null);
  assert.equal(parsePinSelection('{"kind":"chapter"}'), null);
  assert.equal(parsePinSelection("junk"), null);
  assert.equal(parsePinSelection(null), null);
});

test("sameResumePosition ignores sub-pixel scroll and timestamps", () => {
  assert.equal(sameResumePosition(pos, { ...pos, scrollTop: pos.scrollTop + 0.4, updatedAt: 1 }), true);
  assert.equal(sameResumePosition(pos, { ...pos, caretOffset: 35 }), false);
  assert.equal(sameResumePosition(pos, null), false);
  assert.equal(sameResumePosition(null, null), true);
});
