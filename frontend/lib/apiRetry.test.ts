// Unit tests for lib/apiRetry.ts — run: node --test lib/apiRetry.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_READ_RETRIES,
  MAX_SAVE_RETRIES,
  MUTATION_TIMEOUT_MS,
  UPLOAD_TIMEOUT_MS,
  mutationTimeoutMs,
  isTransientApiError,
  readAttemptTimeoutMs,
  retryDelayMs,
  saveQueueDelayMs,
  saveRetryDelayMs,
  shouldQueueSaveRetry,
  shouldRetryRead,
  shouldRetrySave,
} from "./apiRetry.ts";

const timeout = { status: 503, code: "timeout" };

test("transient: network, timeout, gateway statuses", () => {
  assert.equal(isTransientApiError(new TypeError("fetch failed")), true);
  assert.equal(isTransientApiError(timeout), true);
  assert.equal(isTransientApiError({ status: 502 }), true);
  assert.equal(isTransientApiError({ status: 503 }), true);
  assert.equal(isTransientApiError({ status: 504 }), true);
});

test("definitive answers are not transient (401/403/404/409/429/500)", () => {
  for (const status of [400, 401, 403, 404, 409, 429, 500]) {
    assert.equal(isTransientApiError({ status }), false, `status ${status}`);
  }
  assert.equal(isTransientApiError(null), false);
  assert.equal(isTransientApiError("boom"), false);
  assert.equal(isTransientApiError(new Error("boom")), false);
});

test("only GET/HEAD reads retry, and only up to the cap", () => {
  assert.equal(shouldRetryRead("GET", timeout, 0), true);
  assert.equal(shouldRetryRead(undefined, timeout, 0), true);
  assert.equal(shouldRetryRead("HEAD", timeout, 0), true);
  assert.equal(shouldRetryRead("GET", timeout, MAX_READ_RETRIES), false);
  // Timeout retries once (with the longer deadline), then surfaces:
  // a second full deadline means hung, not slow.
  assert.equal(shouldRetryRead("GET", timeout, 1), false);
  // Fast failures keep both retries.
  assert.equal(shouldRetryRead("GET", { status: 502 }, 1), true);
  assert.equal(shouldRetryRead("GET", new TypeError("x"), 1), true);
  // Mutations are never blindly replayed (coins, create, refresh).
  for (const method of ["POST", "PATCH", "PUT", "DELETE"]) {
    assert.equal(shouldRetryRead(method, timeout, 0), false, method);
  }
  assert.equal(shouldRetryRead("GET", { status: 404 }, 0), false);
});

test("editor save: PATCH retries transient, create/definitive never", () => {
  // API dies briefly while typing, then returns: autosave PATCH
  // must recover on its own instead of stranding the text.
  assert.equal(shouldRetrySave(new TypeError("fetch failed"), 0, "patch"), true);
  assert.equal(shouldRetrySave(timeout, 1, "patch"), true);
  assert.equal(shouldRetrySave(timeout, MAX_SAVE_RETRIES, "patch"), false);
  // Create POST: lost response may mean the row exists — no replay.
  assert.equal(shouldRetrySave(timeout, 0, "create"), false);
  // Definitive answers (conflict, validation, auth) never retry.
  for (const status of [401, 403, 404, 409, 422]) {
    assert.equal(shouldRetrySave({ status }, 0, "patch"), false, `${status}`);
  }
  assert.ok(saveRetryDelayMs(1) > saveRetryDelayMs(0));
});

test("backoff grows and stays bounded", () => {
  assert.ok(retryDelayMs(0) > 0);
  assert.ok(retryDelayMs(1) > retryDelayMs(0));
  assert.equal(retryDelayMs(99), retryDelayMs(1));
});

test("read deadlines escalate so a slow-but-healthy API answers", () => {
  assert.ok(readAttemptTimeoutMs(0) > 5_000);
  assert.ok(readAttemptTimeoutMs(1) > readAttemptTimeoutMs(0));
  assert.equal(readAttemptTimeoutMs(99), readAttemptTimeoutMs(1));
  assert.ok(MUTATION_TIMEOUT_MS > 5_000);
  // Worst-case hung read stays bounded (< editor watchdog 24s).
  const worst = readAttemptTimeoutMs(0) + retryDelayMs(0) + readAttemptTimeoutMs(1);
  assert.ok(worst < 24_000, `worst ${worst}`);
});

test("failed PATCH saves queue for background retry until success", () => {
  assert.equal(shouldQueueSaveRetry(new TypeError("fetch failed"), "patch"), true);
  assert.equal(shouldQueueSaveRetry(timeout, "patch"), true);
  assert.equal(shouldQueueSaveRetry({ status: 503 }, "patch"), true);
  // Create + definitive answers never queue.
  assert.equal(shouldQueueSaveRetry(timeout, "create"), false);
  for (const status of [400, 401, 403, 404, 409, 422, 429, 500]) {
    assert.equal(shouldQueueSaveRetry({ status }, "patch"), false, `${status}`);
  }
  // Backoff grows, then caps (retry forever, politely).
  assert.ok(saveQueueDelayMs(1) > saveQueueDelayMs(0));
  assert.ok(saveQueueDelayMs(2) > saveQueueDelayMs(1));
  assert.equal(saveQueueDelayMs(99), saveQueueDelayMs(3));
  assert.ok(saveQueueDelayMs(99) <= 30_000);
});

test("multipart uploads get the long deadline, JSON mutations stay tight", () => {
  // A chapter voice take over a phone uplink must not die on the
  // 10s JSON-mutation deadline.
  assert.equal(mutationTimeoutMs(true), UPLOAD_TIMEOUT_MS);
  assert.ok(UPLOAD_TIMEOUT_MS >= 10 * 60_000);
  assert.equal(mutationTimeoutMs(false), MUTATION_TIMEOUT_MS);
});
