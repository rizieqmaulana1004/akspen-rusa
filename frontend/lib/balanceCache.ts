// Last-known coin balance, cached per account in localStorage.
//
// The header used to render "– koin" from page load until
// GET /me/coins landed (and forever if that fetch failed) — a dash
// reads as "balance unknown/broken", not "loading". Now the header
// shows the last balance this browser saw for THIS account while
// the fresh value loads, and a skeleton only when there is no
// cached value at all (first ever login). The server ledger stays
// the source of truth; the cache is replaced on every fetch/action
// that returns a balance, and is keyed by user id so an account
// switch can never show the previous account's coins.

export function balanceCacheKey(userId: string): string {
  return `novelovia:balance:${userId}`;
}

/** Parse a cached balance; anything malformed/absurd is dropped. */
export function parseCachedBalance(raw: string | null): number | null {
  if (raw === null || raw.trim() === "") return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.floor(value);
}

export function readCachedBalance(userId: string): number | null {
  if (typeof window === "undefined") return null;
  try {
    return parseCachedBalance(
      window.localStorage.getItem(balanceCacheKey(userId)),
    );
  } catch {
    return null;
  }
}

export function writeCachedBalance(userId: string, balance: number): void {
  if (typeof window === "undefined") return;
  if (!Number.isFinite(balance) || balance < 0) return;
  try {
    window.localStorage.setItem(
      balanceCacheKey(userId),
      String(Math.floor(balance)),
    );
  } catch {
    // Private mode / quota: header falls back to skeleton-then-value.
  }
}
