// Reader access classification (final rule, Maulana
// 2026-12-16): reading requires login — guests get the honest
// login gate, locked chapters get the paywall, staff sessions
// keep their console-only card. Pure module so the policy is
// unit-testable with node --test.

export type ChapterErrorKind =
  | "adult"
  | "locked"
  | "staff"
  | "login"
  | "notfound"
  | "ratelimited"
  | "error";

/**
 * Classify a definitive chapter-content API failure.
 * - 403 chapter_locked: paywall.
 * - 401: no/ended session — honest login gate with a way back
 *   to the chapter, never a generic load error.
 * - 429: throttle — honest wait state, no aggressive retry.
 */
export function classifyChapterError(
  status: number,
  code: string,
): ChapterErrorKind {
  if (status === 403 && code === "adult_content_hidden") return "adult";
  if (status === 403 && code === "chapter_locked") return "locked";
  if (status === 403 && code === "staff_console_only") return "staff";
  if (status === 401) return "login";
  if (status === 404) return "notfound";
  if (status === 429) return "ratelimited";
  return "error";
}

/**
 * Seconds the retry button stays disabled after a 429. Honors
 * the server's Retry-After within sane bounds: at least 5s so a
 * tap-tap-tap cannot hammer the throttle, at most 60s in the UI
 * countdown (a longer server throttle, e.g. anti-scrape, still
 * shows the honest wait message after the countdown; the next
 * attempt simply re-checks).
 */
export function throttleCooldownSeconds(
  retryAfterSeconds: number | null | undefined,
): number {
  if (
    retryAfterSeconds === null ||
    retryAfterSeconds === undefined ||
    !Number.isFinite(retryAfterSeconds) ||
    retryAfterSeconds <= 0
  ) {
    return 15;
  }
  return Math.min(60, Math.max(5, Math.ceil(retryAfterSeconds)));
}
