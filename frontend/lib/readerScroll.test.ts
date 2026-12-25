// Unit tests for lib/readerScroll.ts — run: node --test lib/readerScroll.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  shouldLoadNext,
  nextChapterNumber,
  segmentScrollPercent,
  currentSegmentIndex,
  readingLinePx,
  readerHashForPercent,
  parseReaderHashPercent,
  isReservedReaderHash,
  segmentsToCollapse,
  parseReaderPosition,
  scrollTopForPercent,
  isPaywalledChapter,
  mayRenderChapterContent,
  NEXT_CHAPTER_PREFETCH_PX,
} from "./readerScroll.ts";

const base = { loading: false, hasNext: true, locked: false, failed: false };

test("loads when sentinel within prefetch distance", () => {
  assert.equal(shouldLoadNext({ ...base, distanceToSentinelPx: NEXT_CHAPTER_PREFETCH_PX }), true);
  assert.equal(shouldLoadNext({ ...base, distanceToSentinelPx: -50 }), true);
  assert.equal(shouldLoadNext({ ...base, distanceToSentinelPx: NEXT_CHAPTER_PREFETCH_PX + 1 }), false);
});

test("never double-loads, loads locked, or auto-retries failures", () => {
  assert.equal(shouldLoadNext({ ...base, distanceToSentinelPx: 0, loading: true }), false);
  assert.equal(shouldLoadNext({ ...base, distanceToSentinelPx: 0, locked: true }), false);
  assert.equal(shouldLoadNext({ ...base, distanceToSentinelPx: 0, failed: true }), false);
  assert.equal(shouldLoadNext({ ...base, distanceToSentinelPx: 0, hasNext: false }), false);
});

test("next chapter skips gaps, null at the end", () => {
  assert.equal(nextChapterNumber([1, 2, 5, 9], 2), 5);
  assert.equal(nextChapterNumber([1, 2, 5], 5), null);
  assert.equal(nextChapterNumber([], 1), null);
});

test("segment scroll percent clamps 0..100", () => {
  assert.equal(segmentScrollPercent(900, 1000, 800), 0);
  assert.equal(segmentScrollPercent(0, 5000, 800), 0); // pre-scroll: no credit
  assert.equal(segmentScrollPercent(-200, 1000, 800), 100);
  assert.equal(segmentScrollPercent(-100, 1000, 800), 50);
  assert.equal(segmentScrollPercent(0, 0, 800), 0);
});

test("reading line is ~35% of the viewport, clamped", () => {
  assert.equal(readingLinePx(900), 315);
  assert.equal(readingLinePx(400), 140); // short landscape floor
  assert.equal(readingLinePx(2000), 340); // tall monitor ceiling
  assert.equal(readingLinePx(0), 160);
  assert.equal(readingLinePx(Number.NaN), 160);
});

test("current segment follows the reading point", () => {
  assert.equal(currentSegmentIndex([100, 900, 2000], 900), 0);
  // Next chapter title above the reading point (315) but still on
  // screen: the reader is into it — URL/tab must already follow.
  // (The old <=160px line kept the previous chapter here.)
  assert.equal(currentSegmentIndex([-800, 200, 1500], 900), 1);
  assert.equal(currentSegmentIndex([-800, 400, 1500], 900), 0);
  assert.equal(currentSegmentIndex([-800, 315, 1500], 900), 1); // on the line
  assert.equal(currentSegmentIndex([-2000, -900, 100], 900), 2);
  assert.equal(currentSegmentIndex([], 900), 0);
  // Scrolling back up returns to the earlier chapter.
  assert.equal(currentSegmentIndex([-100, 900], 900), 0);
  // Unrendered segments (+Infinity) / NaN never become current.
  assert.equal(
    currentSegmentIndex([-800, Number.POSITIVE_INFINITY], 900),
    0,
  );
  assert.equal(currentSegmentIndex([-800, Number.NaN], 900), 0);
  // Collapsed spacer + two live chapters: last past the line wins.
  assert.equal(currentSegmentIndex([-3000, -1200, 250], 900), 2);
});

test("share hash carries position; comment hashes are reserved", () => {
  assert.equal(readerHashForPercent(42.4), "#pos=42");
  assert.equal(readerHashForPercent(250), "#pos=100");
  assert.equal(readerHashForPercent(-3), "#pos=0");
  assert.equal(parseReaderHashPercent("#pos=42"), 42);
  assert.equal(parseReaderHashPercent("#pos=0"), 0);
  assert.equal(parseReaderHashPercent("#pos=101"), null);
  assert.equal(parseReaderHashPercent("#comment-abc"), null);
  assert.equal(parseReaderHashPercent(""), null);
  assert.equal(isReservedReaderHash("#comment-abc"), true);
  assert.equal(isReservedReaderHash("#pos=42"), false);
  assert.equal(isReservedReaderHash(""), false);
});

test("collapse keeps newest segments rendered", () => {
  const segs = [1, 2, 3, 4, 5, 6, 7, 8].map((number) => ({ number }));
  assert.deepEqual(segmentsToCollapse(segs, 6), [1, 2]);
  assert.deepEqual(segmentsToCollapse(segs.slice(0, 6), 6), []);
  const mixed = [
    { number: 1, collapsed: true },
    ...[2, 3, 4, 5, 6, 7].map((number) => ({ number })),
  ];
  assert.deepEqual(segmentsToCollapse(mixed, 6), []);
});

test("reader position parse: valid kept+clamped, garbage dropped", () => {
  assert.deepEqual(parseReaderPosition('{"number":3,"percent":42}'), {
    number: 3,
    percent: 42,
  });
  assert.deepEqual(parseReaderPosition('{"number":3,"percent":250}'), {
    number: 3,
    percent: 100,
  });
  assert.equal(parseReaderPosition(null), null);
  assert.equal(parseReaderPosition("not json"), null);
  assert.equal(parseReaderPosition('{"number":0,"percent":10}'), null);
  assert.equal(parseReaderPosition('{"number":1.5,"percent":10}'), null);
  assert.equal(parseReaderPosition('{"percent":10}'), null);
});

test("scrollTopForPercent inverts segmentScrollPercent", () => {
  // Segment top at document y=1000, height 5000, viewport 800:
  // 50% through = 1000 + 0.5*(5000-800) = 3100, and reading that
  // position back (rectTop = 1000-3100) yields 50%.
  const y = scrollTopForPercent(1000, 5000, 800, 50);
  assert.equal(y, 3100);
  assert.equal(segmentScrollPercent(1000 - y, 5000, 800), 50);
  assert.equal(scrollTopForPercent(1000, 5000, 800, 0), 1000);
  assert.equal(scrollTopForPercent(1000, 5000, 800, 100), 5200);
  assert.equal(scrollTopForPercent(1000, 500, 800, 80), 1000); // short segment
});

test("paywall predicate is fail-closed: priced means locked", () => {
  // The bypass row: Bab 2 priced 5 coins with is_locked lost.
  assert.equal(isPaywalledChapter({ isLocked: false, unlockCostCoins: 5 }), true);
  assert.equal(isPaywalledChapter({ isLocked: true, unlockCostCoins: 5 }), true);
  assert.equal(isPaywalledChapter({ isLocked: true, unlockCostCoins: 0 }), true);
  assert.equal(isPaywalledChapter({ isLocked: false, unlockCostCoins: 0 }), false);
});

test("paywalled content renders only with an explicit access grant", () => {
  const priced = { isLocked: false, unlockCostCoins: 5 };
  assert.equal(mayRenderChapterContent(priced), false);
  assert.equal(mayRenderChapterContent({ ...priced, accessGranted: false }), false);
  assert.equal(mayRenderChapterContent({ ...priced, accessGranted: true }), true);
  assert.equal(
    mayRenderChapterContent({ isLocked: false, unlockCostCoins: 0 }),
    true,
  );
});

test("infinite-scroll URL sync adopts the appended chapter, no reset", async () => {
  const { isInfiniteScrollIdentityChange } = await import("./readerScroll.ts");
  const prev = { userId: "u1", slug: "novel-a", number: 1 };
  // replaceState to /chapter/2 after Bab 2 was appended: adopt.
  assert.equal(
    isInfiniteScrollIdentityChange(prev, { ...prev, number: 2 }, [1, 2]),
    true,
  );
  // Chapter not loaded yet (real navigation): reset.
  assert.equal(
    isInfiniteScrollIdentityChange(prev, { ...prev, number: 5 }, [1, 2]),
    false,
  );
  // Account or novel switch always resets, even if loaded.
  assert.equal(
    isInfiniteScrollIdentityChange(prev, { ...prev, userId: "u2", number: 2 }, [1, 2]),
    false,
  );
  assert.equal(
    isInfiniteScrollIdentityChange(prev, { ...prev, slug: "novel-b", number: 2 }, [1, 2]),
    false,
  );
  // No change at all is not an identity change.
  assert.equal(isInfiniteScrollIdentityChange(prev, { ...prev }, [1]), false);
});

test("sticky-bar next button: jump, load, gate card, or hide", async () => {
  const { readerNextAction } = await import("./readerScroll.ts");
  const base = { currentNumber: 2, loadedNumbers: [2], chapterNumbers: [1, 2, 3], tailKind: "idle" as const };
  // Next chapter not appended yet: fetch + append, then jump.
  assert.deepEqual(readerNextAction(base), { kind: "load", number: 3 });
  // Infinite scroll already appended it: jump only, no refetch.
  assert.deepEqual(
    readerNextAction({ ...base, loadedNumbers: [2, 3] }),
    { kind: "scroll-to-loaded", number: 3 },
  );
  // Reading an earlier chapter with later ones loaded: jump to the
  // immediate next, even while a further fetch is in flight.
  assert.deepEqual(
    readerNextAction({ ...base, currentNumber: 1, loadedNumbers: [1, 2], tailKind: "loading", tailNumber: 3 }),
    { kind: "scroll-to-loaded", number: 2 },
  );
  // Gate cards (locked/login/error) are shown, not re-fetched.
  for (const tailKind of ["locked", "login", "error", "ratelimited"] as const) {
    assert.deepEqual(
      readerNextAction({ ...base, tailKind, tailNumber: 3 }),
      { kind: "scroll-to-tail", number: 3 },
    );
  }
  // Fetch in flight for the next chapter: button rests.
  assert.deepEqual(
    readerNextAction({ ...base, tailKind: "loading", tailNumber: 3 }),
    { kind: "loading", number: 3 },
  );
  // End of novel / chapter list unknown: no button.
  assert.deepEqual(readerNextAction({ ...base, currentNumber: 3, loadedNumbers: [3], tailKind: "end" }), { kind: "none" });
  assert.deepEqual(readerNextAction({ ...base, chapterNumbers: [] }), { kind: "none" });
});
