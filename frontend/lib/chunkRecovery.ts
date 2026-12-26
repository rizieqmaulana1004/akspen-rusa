// Stale-chunk recovery after a deploy (Rizieq hit "Halaman gagal
// dimuat" on the preview, 2026-12-24): a tab opened before the
// deploy still references the previous build's hashed chunks.
// Those files no longer exist on the server (404), so the first
// client navigation / lazy import throws ChunkLoadError and the
// error boundary's reset() just re-renders the same broken segment
// forever. The only real fix is one hard reload to fetch the new
// HTML + chunk map — guarded so a genuinely broken build cannot
// reload-loop.

const CHUNK_ERROR_PATTERNS = [
  /ChunkLoadError/i,
  /Loading chunk [\w-]+ failed/i,
  /Failed to fetch dynamically imported module/i,
  /error loading dynamically imported module/i,
  /Importing a module script failed/i,
  /Unable to preload CSS/i,
];

export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;
  const name =
    typeof error === "object" && "name" in error
      ? String((error as { name?: unknown }).name ?? "")
      : "";
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : typeof error === "object" && "message" in error
          ? String((error as { message?: unknown }).message ?? "")
          : "";
  return CHUNK_ERROR_PATTERNS.some(
    (pattern) => pattern.test(name) || pattern.test(message),
  );
}

const HYDRATION_ERROR_PATTERNS = [
  /Minified React error #(418|423|425)\b/i,
  /Hydration failed/i,
  /server rendered HTML didn't match/i,
  /Text content does not match server-rendered HTML/i,
  /hydration-mismatch/i,
];

/**
 * Hydration mismatch (React #418, hit 2026-12-26): the HTML in the
 * tab no longer matches the JS hydrating it — a tab left open
 * across a deploy, or a browser extension / auto-translate
 * rewriting text nodes before React hydrates. Guest + logged-in
 * sweeps of the public pages reproduce clean, so the mismatch is
 * environmental, not a render difference in the code. React
 * discards the server tree and client-renders, which can leave
 * the page half-interactive; one guarded hard reload fetches a
 * consistent HTML + chunk pair and clears it.
 */
export function isHydrationError(error: unknown): boolean {
  if (!error) return false;
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : typeof error === "object" && "message" in error
          ? String((error as { message?: unknown }).message ?? "")
          : "";
  return HYDRATION_ERROR_PATTERNS.some((pattern) => pattern.test(message));
}

export const CHUNK_RELOAD_GUARD_KEY = "novelovia_chunk_reload_at";
export const CHUNK_RELOAD_GUARD_MS = 30_000;

/** True when an automatic reload is allowed now (not a loop). */
export function shouldAutoReload(
  lastReloadAt: number | null,
  now: number,
): boolean {
  if (lastReloadAt === null || Number.isNaN(lastReloadAt)) return true;
  return now - lastReloadAt > CHUNK_RELOAD_GUARD_MS;
}

/**
 * Reload once to pick up the new build. Returns false when the
 * guard says we just reloaded (broken build, not a stale tab), so
 * the caller can fall back to showing the error boundary.
 */
export function reloadOnceForStaleChunk(): boolean {
  try {
    const raw = window.sessionStorage.getItem(CHUNK_RELOAD_GUARD_KEY);
    const last = raw ? Number(raw) : null;
    if (!shouldAutoReload(last, Date.now())) return false;
    window.sessionStorage.setItem(
      CHUNK_RELOAD_GUARD_KEY,
      String(Date.now()),
    );
  } catch {
    // sessionStorage unavailable (private mode etc.) — still reload;
    // the error boundary remains the fallback if it keeps failing.
  }
  window.location.reload();
  return true;
}
