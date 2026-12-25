// Unit tests for lib/loadTimeout.ts — run: node --test lib/loadTimeout.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EDITOR_LOAD_SLOW_MS,
  EDITOR_LOAD_TIMEOUT_MS,
  REFRESH_LOCK_WAIT_MS,
  REFRESH_TIMEOUT_MS,
  TimeoutError,
  withTimeout,
} from "./loadTimeout.ts";

test("withTimeout resolves with the value when work finishes in time", async () => {
  assert.equal(await withTimeout(Promise.resolve(42), 1_000), 42);
});

test("withTimeout propagates the original rejection", async () => {
  const boom = new Error("boom");
  await assert.rejects(withTimeout(Promise.reject(boom), 1_000), boom);
});

test("withTimeout rejects with TimeoutError when work never settles", async () => {
  const never = new Promise<never>(() => undefined);
  await assert.rejects(withTimeout(never, 20, "too slow"), (err: unknown) => {
    assert.ok(err instanceof TimeoutError);
    assert.equal(err.code, "timeout");
    assert.equal(err.message, "too slow");
    return true;
  });
});

test("late rejection after a timeout is swallowed, not unhandled", async () => {
  let rejectLate!: (err: Error) => void;
  const slow = new Promise<never>((_resolve, reject) => {
    rejectLate = reject;
  });
  await assert.rejects(withTimeout(slow, 10), TimeoutError);
  // If this were unhandled, node --test would fail the run.
  rejectLate(new Error("late failure"));
  await new Promise((resolve) => setTimeout(resolve, 30));
});

test("load deadlines are ordered: slow warning before hard timeout", () => {
  assert.ok(EDITOR_LOAD_SLOW_MS < EDITOR_LOAD_TIMEOUT_MS);
  assert.ok(REFRESH_LOCK_WAIT_MS < REFRESH_TIMEOUT_MS);
  // The editor must give up well before the reported 30s+ hang.
  assert.ok(EDITOR_LOAD_TIMEOUT_MS < 30_000);
});
