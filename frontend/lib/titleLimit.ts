// Novel title word cap (Maulana, 2026-12-16): a novel's title is
// at most 15 words. Words are whitespace-separated tokens — the
// same split the backend uses (strings.Fields, title_too_long) —
// so the live counter, the form validation, and the server all
// agree on the count.

export const MAX_TITLE_WORDS = 15;

/** Whitespace-separated word count; empty/blank text counts as 0. */
export function countTitleWords(title: string): number {
  const trimmed = title.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

/** Words over the cap (0 = within the limit). */
export function titleExcessWords(title: string): number {
  return Math.max(0, countTitleWords(title) - MAX_TITLE_WORDS);
}

export function titleWithinLimit(title: string): boolean {
  return titleExcessWords(title) === 0;
}
