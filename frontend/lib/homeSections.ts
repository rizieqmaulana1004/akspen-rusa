// Homepage section allocation with cross-section de-duplication.
//
// Each section arrives as its own ranked candidate list (popularity,
// rating, recency, …). Allocating them independently repeats the same
// handful of titles in every row — the page reads as one list pasted
// six times. Instead sections claim titles in a fixed order and later
// sections only take titles no earlier section (or the hero) showed.
//
// Claim order is deliberate:
//   1. Top 10 ranking — claims first so ranks stay honest (the true
//      top 10 by reads, hero titles included: a featured book may
//      also rank, that is one repeat in a reference list, not a row).
//   2. Popular, Editor's Picks, Completed, Top Rated, Recently
//      Updated — each takes the best still-unseen titles from its
//      own ranking, so every row shows different books.
//
// A section with fewer than MIN_SECTION unseen titles is dropped
// (empty array) rather than padded with repeats — on a small catalog
// the homepage simply has fewer, fuller rows. Popular and Recently
// Updated are navigation anchors, so they backfill from their own
// ranking to MIN_SECTION instead of disappearing.

export const SECTION_SIZE = 10;
export const MIN_SECTION = 4;

interface HasId {
  id: string;
}

export interface HomeSectionCandidates<T extends HasId> {
  /** True top-10 by reads; claims first, ranks stay honest. */
  top10: T[];
  /** Hero carousel novels: claimed after Top 10, before the rows. */
  hero: T[];
  popular: T[];
  editorPicks: T[];
  completed: T[];
  topRated: T[];
  recentlyUpdated: T[];
}

export interface HomeSections<T extends HasId> {
  top10: T[];
  popular: T[];
  editorPicks: T[];
  completed: T[];
  topRated: T[];
  recentlyUpdated: T[];
}

/** Per-row display sizes; a row only claims what it will show,
 *  so a 6-title editorial list does not burn 4 unseen titles. */
export type HomeSectionSizes = Partial<
  Record<"popular" | "editorPicks" | "completed" | "topRated" | "recentlyUpdated", number>
>;

export function allocateHomeSections<T extends HasId>(
  candidates: HomeSectionCandidates<T>,
  sizes: HomeSectionSizes = {},
): HomeSections<T> {
  const seen = new Set<string>();

  const claim = (ranked: T[], size = SECTION_SIZE): T[] => {
    const picked: T[] = [];
    for (const novel of ranked) {
      if (picked.length >= size) break;
      if (seen.has(novel.id)) continue;
      seen.add(novel.id);
      picked.push(novel);
    }
    return picked;
  };

  // Row sections: unseen only; too few unseen → drop the row and
  // release its claims so later sections can still use those titles.
  const claimRow = (ranked: T[], anchor = false, size = SECTION_SIZE): T[] => {
    const picked = claim(ranked, size);
    if (picked.length >= MIN_SECTION) return picked;
    if (!anchor) {
      for (const novel of picked) seen.delete(novel.id);
      return [];
    }
    // Anchor row: backfill from its own ranking (repeats allowed
    // here only, and only up to the minimum row length).
    for (const novel of ranked) {
      if (picked.length >= Math.min(MIN_SECTION, ranked.length)) break;
      if (!picked.some((n) => n.id === novel.id)) picked.push(novel);
    }
    return picked;
  };

  const top10 = claim(candidates.top10, SECTION_SIZE);
  for (const novel of candidates.hero) seen.add(novel.id);

  return {
    top10,
    popular: claimRow(candidates.popular, true, sizes.popular),
    editorPicks: claimRow(candidates.editorPicks, false, sizes.editorPicks),
    completed: claimRow(candidates.completed, false, sizes.completed),
    topRated: claimRow(candidates.topRated, false, sizes.topRated),
    recentlyUpdated: claimRow(candidates.recentlyUpdated, true, sizes.recentlyUpdated),
  };
}

/** Structural subset of Novel the editorial score needs. */
export interface EditorPickCandidate {
  id: string;
  likeRating: number | null;
  ratingPercent: number | null;
  readsCount: number;
  totalChapters: number;
}

/**
 * Pilihan Editor ranking. There is no admin curation flag in the
 * API yet, so the row is an editorial blend instead of a copy of
 * Populer (reads only) or Rating Tertinggi (rating only): quality
 * weighs most, audience size counts logarithmically (a 10x reader
 * gap must not bury a much better-loved book), and a deeper
 * catalogue of chapters adds a small bonus. Unrated books get a
 * neutral quality term so new work is not excluded outright.
 * When a real editor-pick flag lands, feed those novels in first
 * and keep this as the filler ranking.
 */
export function editorPickScore(novel: EditorPickCandidate): number {
  const rating =
    novel.likeRating !== null && novel.likeRating > 0
      ? novel.likeRating
      : novel.ratingPercent !== null && novel.ratingPercent > 0
        ? novel.ratingPercent / 20
        : 2.5;
  return (
    rating * 2 +
    Math.log10(Math.max(0, novel.readsCount) + 1) +
    Math.min(Math.max(0, novel.totalChapters), 100) / 100
  );
}

export function rankEditorPicks<T extends EditorPickCandidate>(
  novels: T[],
): T[] {
  const unique = [...new Map(novels.map((n) => [n.id, n])).values()];
  return unique.sort(
    (a, b) =>
      editorPickScore(b) - editorPickScore(a) || b.readsCount - a.readsCount,
  );
}

/**
 * Taxonomy-facet section source: sourceValue is "facet:value"
 * (e.g. "mood:dark", "mc_type:overpowered", "genre:fantasy").
 * Returns null for a malformed value.
 */
export function parseFacetSource(
  sourceValue: string,
): { facet: string; value: string } | null {
  const [facet, value, ...rest] = sourceValue.split(":");
  if (!facet || !value || rest.length > 0) return null;
  if (!/^[a-z0-9]+([_-][a-z0-9]+)*$/.test(facet)) return null;
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(value)) return null;
  return { facet, value };
}

