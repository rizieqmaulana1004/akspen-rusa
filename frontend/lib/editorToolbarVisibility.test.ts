import assert from "node:assert/strict";
import test from "node:test";
import { nextToolbarVisibility } from "./editorToolbarVisibility.ts";

const base = {
  visible: true,
  scrollTop: 600,
  lastScrollTop: 600,
  now: 10000,
  lastProgrammaticAt: 0,
  boxSelected: false,
};

test("scroll down hides, scroll up shows", () => {
  assert.equal(nextToolbarVisibility({ ...base, scrollTop: 700 }), false);
  assert.equal(
    nextToolbarVisibility({ ...base, visible: false, scrollTop: 560 }),
    true,
  );
});

test("small scrolls keep state, top shows", () => {
  assert.equal(nextToolbarVisibility({ ...base, scrollTop: 610 }), true);
  assert.equal(
    nextToolbarVisibility({ ...base, visible: false, scrollTop: 0, lastScrollTop: 10 }),
    true,
  );
});

test("programmatic typewriter scroll never hides while typing", () => {
  assert.equal(
    nextToolbarVisibility({ ...base, scrollTop: 900, lastProgrammaticAt: 9800 }),
    true,
  );
});

test("box customization toolbar always stays", () => {
  assert.equal(
    nextToolbarVisibility({ ...base, scrollTop: 900, boxSelected: true }),
    true,
  );
});
