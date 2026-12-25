// Pure infinite-scroll logic for the reader (Maulana, 2026-12-13):
// scrolling near the bottom auto-loads the next chapter instead of a
// "Bab Berikutnya" page-navigation button. The sticky reader bar's
// thumb-reach "Berikutnya" button (mobile-first audit, 2026-12-17)
// complements that model — it jumps to / appends the next chapter
// in place, never navigates away. Kept DOM-free so it is
// unit-testable.

/** Start fetching the next chapter this many px before the sentinel. */
export const NEXT_CHAPTER_PREFETCH_PX = 900;

/** Max fully-rendered chapters kept in the DOM; older ones collapse. */
export const MAX_RENDERED_SEGMENTS = 6;

export interface LoadNextInput {
  /** Distance from viewport bottom to the sentinel, px (negative = past). */
  distanceToSentinelPx: number;
  /** A next-chapter fetch is already in flight. */
  loading: boolean;
  /** A next chapter exists in the chapter list. */
  hasNext: boolean;
  /** Next chapter is locked and waiting on unlock (stop auto-append). */
  locked: boolean;
  /** Last fetch failed; wait for an explicit retry tap. */
  failed: boolean;
  prefetchPx?: number;
}

export function shouldLoadNext(input: LoadNextInput): boolean {
  if (input.loading || !input.hasNext || input.locked || input.failed) {
    return false;
  }
  return input.distanceToSentinelPx <= (input.prefetchPx ?? NEXT_CHAPTER_PREFETCH_PX);
}

/** Next chapter number after `current` in an ascending list, or null. */
export function nextChapterNumber(
  numbers: readonly number[],
  current: number,
): number | null {
  let best: number | null = null;
  for (const n of numbers) {
    if (n > current && (best === null || n < best)) best = n;
  }
  return best;
}

/**
 * How far through one chapter segment the reader has scrolled, 0..100.
 * 0 while the segment top is at/below the viewport top (no pre-scroll
 * credit for the visible first screen), 100 once its end reaches the
 * viewport bottom.
 */
export function segmentScrollPercent(
  rectTop: number,
  rectHeight: number,
  viewportHeight: number,
): number {
  if (rectHeight <= 0) return 0;
  const scrollable = rectHeight - viewportHeight;
  if (scrollable <= 0) return rectTop < 0 ? 100 : 0;
  return Math.min(100, Math.max(0, (-rectTop / scrollable) * 100));
}

/**
 * The reading point: a chapter becomes "the one being read" once
 * its top crosses this line, ~35% down the viewport. The old line
 * (≤160px, just under the header) switched so late that a reader
 * well into the next chapter — title long past, body filling the
 * screen — still wore the previous chapter in the URL/tab, which
 * read as "URL tidak ikut bab" in re-audit. 35% is where the eye
 * actually is; clamped so short landscape viewports keep a sane
 * line and tall monitors do not switch chapters absurdly early.
 */
export function readingLinePx(viewportHeight: number): number {
  if (!Number.isFinite(viewportHeight) || viewportHeight <= 0) return 160;
  return Math.min(340, Math.max(140, viewportHeight * 0.35));
}

/**
 * Index of the chapter currently being read: the last segment whose
 * top has passed the reading point. Missing segments report
 * +Infinity (not yet rendered) and never count as current; NaN
 * tops are ignored the same way.
 */
export function currentSegmentIndex(
  segmentTops: readonly number[],
  viewportHeight: number,
): number {
  const line = readingLinePx(viewportHeight);
  let current = 0;
  for (let i = 0; i < segmentTops.length; i++) {
    if (Number.isFinite(segmentTops[i]) && segmentTops[i] <= line) {
      current = i;
    }
  }
  return current;
}

/**
 * Shareable reading position in the URL hash: `#pos=42` = 42%
 * through the chapter in the path. Refresh restores from
 * sessionStorage; a SHARED link carries the position in the hash
 * so it opens at the same chapter + spot. Comment deep links
 * (`#comment-<id>`) are a different hash and always win.
 */
export function readerHashForPercent(percent: number): string {
  const clamped = Math.min(100, Math.max(0, Math.round(percent)));
  return `#pos=${clamped}`;
}

export function parseReaderHashPercent(hash: string): number | null {
  const match = /^#pos=(\d{1,3})$/.exec(hash.trim());
  if (!match) return null;
  const value = Number.parseInt(match[1], 10);
  return value >= 0 && value <= 100 ? value : null;
}

/** True for hashes the position tracker must never overwrite. */
export function isReservedReaderHash(hash: string): boolean {
  return hash.startsWith("#comment-");
}

/** Numbers of segments to collapse so at most `max` stay rendered. */
export function segmentsToCollapse<T extends { number: number; collapsed?: boolean }>(
  segments: readonly T[],
  max: number = MAX_RENDERED_SEGMENTS,
): number[] {
  const rendered = segments.filter((s) => !s.collapsed);
  if (rendered.length <= max) return [];
  return rendered.slice(0, rendered.length - max).map((s) => s.number);
}

/** Saved reading position within one chapter (refresh restore). */
export interface ReaderPosition {
  number: number;
  /** 0..100 through the chapter segment (segmentScrollPercent). */
  percent: number;
}

/** Parse a stored position; anything malformed/absurd is dropped. */
export function parseReaderPosition(raw: string | null): ReaderPosition | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<ReaderPosition>;
    if (
      typeof value.number !== "number" ||
      !Number.isInteger(value.number) ||
      value.number < 1 ||
      typeof value.percent !== "number" ||
      !Number.isFinite(value.percent)
    ) {
      return null;
    }
    return {
      number: value.number,
      percent: Math.min(100, Math.max(0, value.percent)),
    };
  } catch {
    return null;
  }
}

/**
 * Inverse of segmentScrollPercent: the window scrollY that puts
 * the reader `percent` through a segment whose absolute top is
 * `segmentTop` (document coordinates). Clamped to the segment.
 */
export function scrollTopForPercent(
  segmentTop: number,
  segmentHeight: number,
  viewportHeight: number,
  percent: number,
): number {
  const scrollable = Math.max(0, segmentHeight - viewportHeight);
  const clamped = Math.min(100, Math.max(0, percent));
  return segmentTop + (clamped / 100) * scrollable;
}

/**
 * Fail-closed paywall predicate, mirroring the backend: a chapter is
 * paywalled when it is flagged locked OR carries a positive price.
 * Free chapters carry price 0 (migration 000024), so a priced chapter
 * whose is_locked flag was lost (the Bab 2 / 5-coin bypass) is still
 * treated as locked everywhere in the reader.
 */
export function isPaywalledChapter(chapter: {
  isLocked: boolean;
  unlockCostCoins: number;
}): boolean {
  return chapter.isLocked || chapter.unlockCostCoins > 0;
}

/**
 * Whether fetched chapter content may be rendered. Paywalled content
 * renders only with the backend's explicit access grant (entitled,
 * author, or staff — the 200 response carries access_granted). If a
 * paywalled chapter's chunks ever arrive without that grant, the
 * reader drops them and shows the unlock card instead: locked text
 * is never rendered on the strength of a 200 alone.
 */
export function mayRenderChapterContent(chapter: {
  isLocked: boolean;
  unlockCostCoins: number;
  accessGranted?: boolean;
}): boolean {
  return !isPaywalledChapter(chapter) || chapter.accessGranted === true;
}

/** Identity parts that bound every async reader completion. */
export interface ReaderIdentityParts {
  userId: string | null;
  slug: string;
  number: number;
}

/**
 * True when an identity change is only the infinite-scroll URL
 * catching up with a chapter that is already appended and rendered.
 *
 * The scroll tracker rewrites the path with history.replaceState
 * when the active chapter changes. Next's App Router syncs that
 * into new route params, so ReaderClient re-renders with the new
 * chapter number even though no navigation happened. Treating
 * that as a fresh identity hard-resets the reader (segments
 * cleared, initial chapter reloaded), which made the appended
 * chapter vanish and bounced the reader back to the previous
 * chapter's end. Same account + same novel + target chapter
 * already loaded means: adopt the new number, keep everything.
 * A real navigation (chapter list, account switch, novel switch,
 * or a chapter that is not loaded yet) still resets.
 */
export function isInfiniteScrollIdentityChange(
  prev: ReaderIdentityParts,
  next: ReaderIdentityParts,
  loadedNumbers: readonly number[],
): boolean {
  return (
    prev.userId === next.userId &&
    prev.slug === next.slug &&
    prev.number !== next.number &&
    loadedNumbers.includes(next.number)
  );
}

/** Tail states the sticky-bar next button must respect. */
export type ReaderTailKind =
  | "idle"
  | "loading"
  | "locked"
  | "adult"
  | "login"
  | "staff"
  | "notfound"
  | "ratelimited"
  | "error"
  | "end";

/**
 * What the sticky reader bar's "Berikutnya" (next chapter) button
 * does for the chapter currently being read:
 *   - scroll-to-loaded: the next chapter is already appended below
 *     (infinite scroll got there first) — just jump to its start.
 *   - load: fetch + append it, then jump to its start.
 *   - scroll-to-tail: the next chapter stopped at a gate card
 *     (locked/login/error/…) — bring that card into view instead
 *     of re-firing a fetch the tail already answered.
 *   - loading: a fetch is already in flight; button rests disabled.
 *   - none: no next chapter (end of novel) or the chapter list is
 *     not known yet — the button hides.
 */
export type ReaderNextAction =
  | { kind: "scroll-to-loaded"; number: number }
  | { kind: "load"; number: number }
  | { kind: "scroll-to-tail"; number: number }
  | { kind: "loading"; number: number }
  | { kind: "none" };

export function readerNextAction(input: {
  currentNumber: number;
  loadedNumbers: readonly number[];
  chapterNumbers: readonly number[];
  tailKind: ReaderTailKind;
  tailNumber?: number | null;
}): ReaderNextAction {
  const loadedNext = nextChapterNumber(input.loadedNumbers, input.currentNumber);
  if (loadedNext !== null) return { kind: "scroll-to-loaded", number: loadedNext };
  const chapterNext = nextChapterNumber(input.chapterNumbers, input.currentNumber);
  if (chapterNext === null) return { kind: "none" };
  if (input.tailKind === "loading") return { kind: "loading", number: chapterNext };
  if (
    input.tailKind !== "idle" &&
    input.tailKind !== "end" &&
    input.tailNumber === chapterNext
  ) {
    return { kind: "scroll-to-tail", number: chapterNext };
  }
  return { kind: "load", number: chapterNext };
}
