// Find-in-chapter for the guest editor room (Rizieq, 2026-12-21):
// case-insensitive, non-overlapping matches with rune offsets, so
// highlights line up with the suggestion anchor coordinate system
// (paragraph text rendered verbatim, offsets counted in runes).

export interface ChapterFindMatch {
  paragraphIndex: number;
  /** Rune offset inside the paragraph text. */
  start: number;
  /** Rune offset just past the match. */
  end: number;
  /** Position in the full result list (0-based). */
  index: number;
}

export function findChapterMatches(
  paragraphTexts: readonly string[],
  query: string,
): ChapterFindMatch[] {
  const needle = [...query.trim()].map((ch) => ch.toLowerCase());
  if (needle.length === 0) return [];
  const matches: ChapterFindMatch[] = [];
  paragraphTexts.forEach((text, paragraphIndex) => {
    const runes = [...text];
    const lowered = runes.map((ch) => ch.toLowerCase());
    let i = 0;
    while (i + needle.length <= runes.length) {
      let hit = true;
      for (let j = 0; j < needle.length; j++) {
        if (lowered[i + j] !== needle[j]) {
          hit = false;
          break;
        }
      }
      if (hit) {
        matches.push({
          paragraphIndex,
          start: i,
          end: i + needle.length,
          index: matches.length,
        });
        i += needle.length;
      } else {
        i += 1;
      }
    }
  });
  return matches;
}

/** Wrap-around step through find results; -1 when there are none. */
export function stepFindIndex(
  current: number,
  total: number,
  direction: 1 | -1,
): number {
  if (total <= 0) return -1;
  if (current < 0 || current >= total) return direction === 1 ? 0 : total - 1;
  return (current + direction + total) % total;
}
