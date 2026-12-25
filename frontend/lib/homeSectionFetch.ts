// Resolve a homepage section's novel source to a candidate list.
// Used by SSR (app/page.tsx) and by HomeClient's adult-opt-in live
// refetch, so both paths agree on what each source means.

import {
  fetchBrowseNovels,
  type HomeSectionConfig,
} from "./api";
import { parseFacetSource, rankEditorPicks } from "./homeSections";

export { parseFacetSource };
import type { Genre, Novel } from "./mock";

export interface HomePools {
  catalog: Novel[];
  completed: Novel[];
  topRated: Novel[];
  recentlyUpdated: Novel[];
}

/** Built-in layout when the API has no sections (offline/fallback). */
export const DEFAULT_HOME_SECTIONS: HomeSectionConfig[] = [
  { id: "default-ranking", kind: "ranking", titleId: "", titleEn: "", sourceType: "popular", sourceValue: "", novelSlugs: [], itemLimit: 10, sortOrder: 10, isVisible: true, displayStyle: "auto", rankMetric: "readers", showRankBadge: true },
  { id: "default-popular", kind: "grid", titleId: "", titleEn: "", sourceType: "popular", sourceValue: "", novelSlugs: [], itemLimit: 10, sortOrder: 20, isVisible: true, displayStyle: "auto", rankMetric: "readers", showRankBadge: true },
  { id: "default-editor", kind: "editor", titleId: "", titleEn: "", sourceType: "editor", sourceValue: "", novelSlugs: [], itemLimit: 6, sortOrder: 30, isVisible: true, displayStyle: "auto", rankMetric: "readers", showRankBadge: true },
  { id: "default-completed", kind: "grid", titleId: "", titleEn: "", sourceType: "completed", sourceValue: "", novelSlugs: [], itemLimit: 10, sortOrder: 40, isVisible: true, displayStyle: "auto", rankMetric: "readers", showRankBadge: true },
  { id: "default-rating", kind: "grid", titleId: "", titleEn: "", sourceType: "rating", sourceValue: "", novelSlugs: [], itemLimit: 10, sortOrder: 50, isVisible: true, displayStyle: "auto", rankMetric: "readers", showRankBadge: true },
  { id: "default-updated", kind: "grid", titleId: "", titleEn: "", sourceType: "updated", sourceValue: "", novelSlugs: [], itemLimit: 10, sortOrder: 60, isVisible: true, displayStyle: "auto", rankMetric: "readers", showRankBadge: true },
  { id: "default-genre", kind: "genre", titleId: "", titleEn: "", sourceType: "none", sourceValue: "", novelSlugs: [], itemLimit: 10, sortOrder: 70, isVisible: true, displayStyle: "auto", rankMetric: "readers", showRankBadge: true },
  { id: "default-cta", kind: "cta", titleId: "", titleEn: "", sourceType: "none", sourceValue: "", novelSlugs: [], itemLimit: 10, sortOrder: 80, isVisible: true, displayStyle: "auto", rankMetric: "readers", showRankBadge: true },
];

/** Honest metric value behind a ranking order. */
export function rankMetricValue(
  novel: Novel,
  metric: HomeSectionConfig["rankMetric"],
): number {
  if (metric === "likes") return novel.likesCount;
  if (metric === "rating") return novel.ratingPercent ?? -1;
  return novel.readsCount;
}

/** Order by the admin-chosen rank metric. Manual pins keep their
 *  admin order; contest entries (admin-picked) sort by metric. */
export function sortByRankMetric(
  section: HomeSectionConfig,
  novels: Novel[],
): Novel[] {
  const rankedDisplay =
    section.displayStyle === "rows" || section.displayStyle === "podium";
  if (section.sourceType !== "contest" && !rankedDisplay) return novels;
  if (section.sourceType === "manual") return novels;
  return [...novels].sort(
    (a, b) =>
      rankMetricValue(b, section.rankMetric) -
      rankMetricValue(a, section.rankMetric),
  );
}

/** Candidate novels from already-fetched pools (no network). */
export function resolveFromPools(
  section: HomeSectionConfig,
  pools: HomePools,
): Novel[] {
  if (section.novelSlugs.length > 0 &&
    section.sourceType !== "manual" &&
    section.sourceType !== "contest") {
    const manual = resolveFromPools(
      { ...section, sourceType: "manual" },
      pools,
    );
    const automatic = resolveFromPools(
      { ...section, novelSlugs: [] },
      pools,
    );
    const seen = new Set(manual.map((n) => n.id));
    return [...manual, ...automatic.filter((n) => !seen.has(n.id))];
  }
  const byReads = [...pools.catalog].sort((a, b) => b.readsCount - a.readsCount);
  const all = [
    ...pools.catalog,
    ...pools.completed,
    ...pools.topRated,
    ...pools.recentlyUpdated,
  ];
  switch (section.sourceType) {
    case "popular":
      return byReads;
    case "rating":
      return pools.topRated;
    case "updated":
      return pools.recentlyUpdated;
    case "completed":
      return pools.completed;
    case "editor":
      return rankEditorPicks([...pools.catalog, ...pools.topRated]);
    case "genre":
      return byReads.filter((n) => n.genre === section.sourceValue);
    case "tag":
      return byReads.filter((n) =>
        n.tags.some((tag) => tag.slug === section.sourceValue),
      );
    case "facet": {
      const parsed = parseFacetSource(section.sourceValue);
      if (!parsed) return [];
      if (parsed.facet === "genre") {
        return byReads.filter((n) => n.genre === parsed.value);
      }
      return byReads.filter((n) =>
        n.tags.some(
          (tag) => tag.facet === parsed.facet && tag.slug === parsed.value,
        ),
      );
    }
    case "status":
      return all.filter((n) => n.status === section.sourceValue);
    case "contest":
    case "manual": {
      const bySlug = new Map(all.map((n) => [n.slug, n]));
      return section.novelSlugs
        .map((slug) => bySlug.get(slug))
        .filter((n): n is Novel => Boolean(n));
    }
    default:
      return [];
  }
}

/** Fetch candidates for one section from the API (genre/tag/status/
 * manual can reach beyond the popularity pool). Falls back to pools
 * for the standard sources. */
export async function fetchSectionNovels(
  section: HomeSectionConfig,
  pools: HomePools,
): Promise<Novel[]> {
  // Manual picks pin first in ANY section; the automatic source
  // fills the rest. No manual picks = fully automatic (default).
  if (section.novelSlugs.length > 0 &&
    section.sourceType !== "manual" &&
    section.sourceType !== "contest") {
    const [manual, automatic] = await Promise.all([
      fetchSectionNovels({ ...section, sourceType: "manual" }, pools),
      fetchSectionNovels({ ...section, novelSlugs: [] }, pools),
    ]);
    const seen = new Set(manual.map((n) => n.id));
    return [...manual, ...automatic.filter((n) => !seen.has(n.id))];
  }
  switch (section.sourceType) {
    case "genre": {
      const { novels } = await fetchBrowseNovels({
        genre: section.sourceValue as Genre,
        sort: "popular",
      });
      return novels;
    }
    case "tag": {
      const { novels } = await fetchBrowseNovels({
        tags: [section.sourceValue],
        sort: "popular",
      });
      return novels;
    }
    case "status": {
      const { novels } = await fetchBrowseNovels({
        status: section.sourceValue as Novel["status"],
        sort: "popular",
      });
      return novels;
    }
    case "facet": {
      const parsed = parseFacetSource(section.sourceValue);
      if (!parsed) return [];
      const { novels } = await fetchBrowseNovels(
        parsed.facet === "genre"
          ? { genre: parsed.value as Genre, sort: "popular" }
          : { tags: [parsed.value], sort: "popular" },
      );
      return novels;
    }
    case "contest":
    case "manual": {
      if (section.novelSlugs.length === 0) return [];
      const { novels } = await fetchBrowseNovels({
        slugs: section.novelSlugs,
      });
      const bySlug = new Map(novels.map((n) => [n.slug, n]));
      return section.novelSlugs
        .map((slug) => bySlug.get(slug))
        .filter((n): n is Novel => Boolean(n));
    }
    default:
      return resolveFromPools(section, pools);
  }
}
