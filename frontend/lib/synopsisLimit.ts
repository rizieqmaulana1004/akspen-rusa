// Synopsis word cap (Maulana, 2026-12-16): a novel's
// synopsis/description is at most 200 words. Words are
// whitespace-separated tokens — the same split the backend uses
// (strings.Fields, synopsis_too_long) — so the live counter, the
// form validation, and the server all agree on the count.

export const MAX_SYNOPSIS_WORDS = 200;

/** Whitespace-separated word count; empty/blank text counts as 0. */
export function countSynopsisWords(synopsis: string): number {
  const trimmed = synopsis.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

/** Words over the cap (0 = within the limit). */
export function synopsisExcessWords(synopsis: string): number {
  return Math.max(0, countSynopsisWords(synopsis) - MAX_SYNOPSIS_WORDS);
}

export function synopsisWithinLimit(synopsis: string): boolean {
  return synopsisExcessWords(synopsis) === 0;
}
