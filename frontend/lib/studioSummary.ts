// Pure selectors for the Studio Ringkasan dashboard: novel
// performance ranking + active-contract ordering. Real API data
// only — nothing here invents numbers.

export interface SummaryNovel {
  slug: string;
  title: string;
  readsCount: number;
  likesCount: number;
  publishedChapters: number;
  draftChapters: number;
  earningsCoins: number;
  likeRating: number | null;
  updatedAt: string;
}

/** Top novels by readers, ties broken by likes then recency. */
export function topNovels<T extends SummaryNovel>(
  novels: readonly T[],
  limit = 5,
): T[] {
  return [...novels]
    .sort(
      (a, b) =>
        b.readsCount - a.readsCount ||
        b.likesCount - a.likesCount ||
        (b.updatedAt || "").localeCompare(a.updatedAt || ""),
    )
    .slice(0, limit);
}

export function novelTotals(novels: readonly SummaryNovel[]): {
  readers: number;
  likes: number;
  publishedChapters: number;
  draftChapters: number;
  earningsCoins: number;
} {
  return novels.reduce(
    (acc, novel) => ({
      readers: acc.readers + novel.readsCount,
      likes: acc.likes + novel.likesCount,
      publishedChapters: acc.publishedChapters + novel.publishedChapters,
      draftChapters: acc.draftChapters + novel.draftChapters,
      earningsCoins: acc.earningsCoins + novel.earningsCoins,
    }),
    {
      readers: 0,
      likes: 0,
      publishedChapters: 0,
      draftChapters: 0,
      earningsCoins: 0,
    },
  );
}

export interface SummaryContract {
  id: string;
  status: string;
  deadlineAt: string | null;
  createdAt: string;
}

const ACTIVE_STATUSES = new Set(["active", "disputed", "delivered"]);

/** Open contracts only, nearest deadline first (no deadline last),
 *  disputed before active at equal deadline. */
export function activeContracts<T extends SummaryContract>(
  contracts: readonly T[],
  limit = 6,
): T[] {
  return contracts
    .filter((contract) => ACTIVE_STATUSES.has(contract.status))
    .sort((a, b) => {
      const aTime = a.deadlineAt ? Date.parse(a.deadlineAt) : Infinity;
      const bTime = b.deadlineAt ? Date.parse(b.deadlineAt) : Infinity;
      if (aTime !== bTime) return aTime - bTime;
      const rank = (status: string) => (status === "disputed" ? 0 : 1);
      return (
        rank(a.status) - rank(b.status) ||
        (b.createdAt || "").localeCompare(a.createdAt || "")
      );
    })
    .slice(0, limit);
}

/** Whole days until a deadline; negative = overdue, null = none. */
export function deadlineDays(
  deadlineAt: string | null,
  now: Date = new Date(),
): number | null {
  if (!deadlineAt) return null;
  const time = Date.parse(deadlineAt);
  if (!Number.isFinite(time)) return null;
  const startOfDay = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.round((startOfDay(new Date(time)) - startOfDay(now)) / 86400000);
}
