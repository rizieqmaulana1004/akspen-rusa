// Retry policy for API calls (re-audit Melfisa: API lambat sesaat
// langsung jatuh ke mock banner / error state / sesi putus).
//
// Rules:
// - Only idempotent reads (GET/HEAD) auto-retry here. Mutations
//   (unlock, check-in, create chapter, refresh rotation, ...) are
//   NEVER blindly replayed by this layer: a lost response does not
//   prove the server did not apply them. Callers that know their
//   mutation is safely replayable (editor PATCH save, token refresh
//   inside the backend's grace window) opt in explicitly.
// - Only transient failures retry: network error, our own timeout
//   (ApiError 503 code "timeout"), and gateway 502/503/504. A 4xx
//   is a definitive answer; 429 means back off, not retry sooner.
// - Bounded: at most MAX_RETRIES extra attempts with backoff, so a
//   genuinely down API still surfaces (mock/error) in bounded time
//   instead of hanging a skeleton forever.

/** Extra attempts after the first failure for retryable reads. */
export const MAX_READ_RETRIES = 2;

/**
 * Per-attempt deadline for reads (GET/HEAD) when the caller did
 * not set one. Escalating, because a flat 5s deadline aborted
 * healthy-but-slow first queries (cold DB pool / Supabase wake)
 * and then aborted every retry at the same 5s — the API was up,
 * yet the page fell to the mock banner. Attempt 1 gets 6s; a
 * retry gets 12s, by which a merely-slow API has answered. A
 * genuinely hung API still surfaces in bounded time: timeouts
 * retry only ONCE (see shouldRetryRead), so worst case is
 * 6s + backoff + 12s before mock/error, not 3 full deadlines.
 */
const READ_ATTEMPT_TIMEOUTS_MS = [6_000, 12_000, 12_000] as const;

export function readAttemptTimeoutMs(attempt: number): number {
  return READ_ATTEMPT_TIMEOUTS_MS[
    Math.min(Math.max(attempt, 0), READ_ATTEMPT_TIMEOUTS_MS.length - 1)
  ];
}

/**
 * Deadline for a single mutation attempt (save, login, unlock…)
 * when the caller did not set one. Mutations are not replayed by
 * this layer, so the one attempt gets real tolerance: aborting a
 * slow-but-healthy PATCH at 5s manufactured autosave failures.
 */
export const MUTATION_TIMEOUT_MS = 10_000;

/**
 * Deadline for long-running admin operations the server itself
 * allows minutes for (anti-abuse scan, plagiarism scan, SMTP /
 * WhatsApp test sends). The flat 10s mutation deadline aborted
 * these on a home-PC + tunnel setup while the server kept working,
 * so the console reported failure for actions that were running.
 */
export const LONG_OPERATION_TIMEOUT_MS = 180_000;

/**
 * Deadline for a multipart (FormData) upload. The flat 10s mutation
 * deadline aborted real phone uploads mid-flight: a chapter voice
 * take is megabytes over a mobile uplink (and a home tunnel), so
 * "send" always failed on a real phone while a tiny fake-mic take
 * on localhost passed. Matches the backend audio transfer window
 * (audioTransferWindow); cover/avatar uploads benefit too.
 */
export const UPLOAD_TIMEOUT_MS = 15 * 60_000;

/** Mutation deadline by body kind: uploads get the long window. */
export function mutationTimeoutMs(isUpload: boolean): number {
  return isUpload ? UPLOAD_TIMEOUT_MS : MUTATION_TIMEOUT_MS;
}

/** Backoff before retry #1, #2 (ms). Small: local API blips. */
const RETRY_DELAYS_MS = [400, 1_200] as const;

export function retryDelayMs(retryIndex: number): number {
  return RETRY_DELAYS_MS[Math.min(retryIndex, RETRY_DELAYS_MS.length - 1)];
}

interface ErrorLike {
  status?: unknown;
  code?: unknown;
  name?: unknown;
}

/**
 * True when the failure looks transient (worth one more attempt /
 * keeping the session) rather than a definitive server answer.
 * Structural so it works for ApiError without a circular import.
 */
export function isTransientApiError(err: unknown): boolean {
  if (err instanceof TypeError) return true; // fetch network failure
  if (!err || typeof err !== "object") return false;
  const e = err as ErrorLike;
  if (e.code === "timeout") return true;
  return e.status === 502 || e.status === 503 || e.status === 504;
}

function isTimeoutError(err: unknown): boolean {
  return (
    !!err &&
    typeof err === "object" &&
    (err as ErrorLike).code === "timeout"
  );
}

/** Whether this attempt may be replayed by the generic read layer. */
export function shouldRetryRead(
  method: string | undefined,
  err: unknown,
  attempt: number,
): boolean {
  const verb = (method ?? "GET").toUpperCase();
  if (verb !== "GET" && verb !== "HEAD") return false;
  if (attempt >= MAX_READ_RETRIES) return false;
  // A timeout already burned a full deadline; one retry with the
  // longer deadline is the tolerance a slow API needs. A second
  // timeout means hung, not slow — surface mock/error instead of
  // holding the skeleton through a third deadline. Fast failures
  // (connection refused, 502) keep both retries: they cost ~0s.
  if (isTimeoutError(err) && attempt >= 1) return false;
  return isTransientApiError(err);
}

/** Extra attempts for an editor PATCH save after a transient failure. */
export const MAX_SAVE_RETRIES = 2;

const SAVE_RETRY_DELAYS_MS = [800, 2_000] as const;

export function saveRetryDelayMs(retryIndex: number): number {
  return SAVE_RETRY_DELAYS_MS[
    Math.min(retryIndex, SAVE_RETRY_DELAYS_MS.length - 1)
  ];
}

/**
 * Editor autosave retry decision. Only PATCH saves of an EXISTING
 * chapter/document retry: replaying the same body is safe (the
 * chapter path carries base_updated_at, so if the first attempt
 * actually landed, the replay surfaces as the false-conflict path
 * and adopts the server copy instead of clobbering). Creating a
 * chapter (POST) never auto-retries — a lost response could mean
 * the row exists, and a blind replay risks a duplicate/409.
 */
export function shouldRetrySave(
  err: unknown,
  attempt: number,
  kind: "patch" | "create",
): boolean {
  if (kind !== "patch") return false;
  if (attempt >= MAX_SAVE_RETRIES) return false;
  return isTransientApiError(err);
}

/**
 * After the inline save retries are exhausted, a transiently
 * failed PATCH save enters a background queue that keeps retrying
 * with capped backoff until it succeeds (or the author leaves /
 * a definitive error like conflict replaces it). Before this, two
 * quick retries (0.8s + 2s) were all an API outage got: the save
 * sat in "error" until the author happened to type again or tap
 * retry — text stranded behind a banner while the API recovered
 * unnoticed. Definitive answers (409 conflict, validation, auth)
 * and chapter CREATEs never queue, for the same reasons they
 * never inline-retry.
 */
export function shouldQueueSaveRetry(
  err: unknown,
  kind: "patch" | "create",
): boolean {
  if (kind !== "patch") return false;
  return isTransientApiError(err);
}

const SAVE_QUEUE_DELAYS_MS = [5_000, 10_000, 20_000, 30_000] as const;

/** Backoff before queued save retry #n (capped at 30s). */
export function saveQueueDelayMs(queueAttempt: number): number {
  return SAVE_QUEUE_DELAYS_MS[
    Math.min(Math.max(queueAttempt, 0), SAVE_QUEUE_DELAYS_MS.length - 1)
  ];
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
