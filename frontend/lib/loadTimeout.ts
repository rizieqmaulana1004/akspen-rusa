// Bounded waits for loading states. A promise that never settles
// (frozen tab holding the cross-tab refresh lock, a hung socket the
// abort timer cannot reach because the tab was throttled, ...) must
// surface as an honest timeout the UI can retry from — never as an
// endless "Memuat…" that only a reload escapes.

/** Editor load: warn "taking longer than usual" after this long. */
export const EDITOR_LOAD_SLOW_MS = 6_000;
/** Editor load: give up, invalidate the attempt, offer retry.
 *  Must outlast a read retry cycle (6s attempt + backoff + 12s
 *  escalated retry = ~18.4s) so a merely slow API recovers inside
 *  the load instead of the watchdog forcing the error state first. */
export const EDITOR_LOAD_TIMEOUT_MS = 24_000;
/** Cross-tab token-refresh lock: max time to wait for another tab. */
export const REFRESH_LOCK_WAIT_MS = 8_000;
/** Whole token refresh (lock wait + request + one transient
 *  retry): hard ceiling so the single-flight slot always frees
 *  for a later retry. */
export const REFRESH_TIMEOUT_MS = 20_000;

export class TimeoutError extends Error {
  readonly code = "timeout";
  constructor(message = "Timed out") {
    super(message);
    this.name = "TimeoutError";
  }
}

/**
 * Race `promise` against a deadline. On timeout the returned
 * promise rejects with TimeoutError; the underlying work is NOT
 * cancelled (callers that need cancellation use AbortController),
 * but its late settlement is swallowed so it can never surface as
 * an unhandled rejection or flip the UI back after a retry.
 */
export function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  message?: string,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new TimeoutError(message)), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}
