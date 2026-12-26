// Run: node --test lib/chunkRecovery.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  CHUNK_RELOAD_GUARD_MS,
  isChunkLoadError,
  isHydrationError,
  shouldAutoReload,
} from "./chunkRecovery.ts";

test("detects stale chunk errors from a previous build", () => {
  const named = new Error("Loading chunk 123 failed.");
  named.name = "ChunkLoadError";
  assert.equal(isChunkLoadError(named), true);
  assert.equal(
    isChunkLoadError(
      new Error(
        "Failed to fetch dynamically imported module: https://x/_next/static/chunks/old.js",
      ),
    ),
    true,
  );
  assert.equal(
    isChunkLoadError(new Error("Importing a module script failed.")),
    true,
  );
  assert.equal(isChunkLoadError("Loading chunk app failed"), true);
});

test("does not swallow ordinary errors", () => {
  assert.equal(isChunkLoadError(new Error("Network request failed")), false);
  assert.equal(isChunkLoadError(new TypeError("x is not a function")), false);
  assert.equal(isChunkLoadError(null), false);
  assert.equal(isChunkLoadError(undefined), false);
});

test("detects React hydration mismatch errors", () => {
  assert.equal(
    isHydrationError(
      new Error(
        "Minified React error #418; visit https://react.dev/errors/418?args[]=HTML&args[]= for the full message",
      ),
    ),
    true,
  );
  assert.equal(
    isHydrationError(
      new Error("Hydration failed because the server rendered HTML didn't match the client."),
    ),
    true,
  );
  assert.equal(isHydrationError(new Error("Network request failed")), false);
  assert.equal(isHydrationError(null), false);
});

test("auto reload guard prevents loops but allows later deploys", () => {
  const now = 1_000_000;
  assert.equal(shouldAutoReload(null, now), true);
  assert.equal(shouldAutoReload(now - 1_000, now), false);
  assert.equal(
    shouldAutoReload(now - CHUNK_RELOAD_GUARD_MS - 1, now),
    true,
  );
});
