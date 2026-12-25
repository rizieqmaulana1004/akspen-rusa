"use client";

// /jelajahi — the full catalogue (audit 2026-12-16). The filter bar
// and the results grid live here, always together: the old home
// "Jelajahi Novel" section showed filters + a count with no grid in
// its default state (dead zone) while six home sections cannibalised
// each other. Home is now Hero + Peringkat 10 + Genre + CTA; every
// browse path (genre tiles, view-all, search, tag links, legacy
// /?genre=… URLs) lands here with its filters in the URL.

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useStudioHost } from "@/components/useStudioHost";
import {
  FilterBar,
  activeFilterCount,
  type BrowseFilters,
} from "@/components/FilterBar";
import { NovelCard } from "@/components/NovelCard";
import {
  CatalogGrid,
  CatalogKindFilter,
} from "@/components/AdaptationUi";
import { RankingPodium } from "@/components/RankingList";
import { fetchBrowseNovels } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { browseFiltersToHref } from "@/lib/browseParams";
import { rankEditorPicks } from "@/lib/homeSections";
import { useI18n } from "@/lib/i18n";
import type { Novel } from "@/lib/mock";
import type { TagFacet } from "@/lib/tags";

export function BrowseClient({
  browse: ssrBrowse,
  filters,
  facets,
  mockParts: ssrMockParts,
}: {
  browse: Novel[];
  filters: BrowseFilters;
  facets: TagFacet[];
  mockParts: { browse: boolean; tags: boolean };
}) {
  const { t, lang } = useI18n();
  const router = useRouter();
  const { href: localizedHref } = useStudioHost();
  const { user } = useAuth();

  // SSR is anonymous, so 18+ stories are absent from the props. A
  // viewer who opted in re-fetches in the browser (token attached);
  // the live result is keyed to account + filters and only used
  // while the opt-in stays on, so logging out / opting out falls
  // straight back to the anonymous SSR data. A mock-fallback
  // refetch likewise keeps the labeled SSR data.
  const showAdult = user?.showAdultContent === true;
  const filtersKey = browseFiltersToHref(filters);
  const liveKey = showAdult && user ? `${user.id}|${filtersKey}` : null;
  const [live, setLive] = useState<{ key: string; browse: Novel[] } | null>(
    null,
  );
  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  useEffect(() => {
    if (!liveKey || live?.key === liveKey) return;
    let cancelled = false;
    const { source, ...fetchFilters } = filtersRef.current;
    fetchBrowseNovels(fetchFilters)
      .then((next) => {
        if (cancelled || next.source !== "api") return;
        setLive({
          key: liveKey,
          browse:
            source === "editor" ? rankEditorPicks(next.novels) : next.novels,
        });
      })
      .catch(() => {
        // Keep the SSR data; browsing must not break over this.
      });
    return () => {
      cancelled = true;
    };
  }, [liveKey, live?.key]);

  const liveActive = liveKey !== null && live?.key === liveKey ? live : null;
  const browse = liveActive?.browse ?? ssrBrowse;
  const filtering =
    activeFilterCount(filters) > 0 || filters.sort !== "popular";
  // Title names the actual view: a keyword search is not a
  // "filter result", and editor/ranking view-alls keep their
  // section name instead of reading as a generic filter.
  const pageTitle = filters.q
    ? t.browseSearchResults
    : filters.source === "editor"
      ? t.editorPick
      : filters.source === "ranking"
        ? t.top10Ranking
        : filtering
          ? t.browseResults
          : t.browseTitle;

  return (
    <div className="pb-4">
      <div className="mt-10">
        <h1 className="aks-page-title flex items-center gap-2.5">
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-7 w-7 shrink-0 text-ice-calm dark:text-ice sm:h-8 sm:w-8"
          >
            <circle cx="12" cy="12" r="9" />
            <path d="m15.5 8.5-2 5-5 2 2-5z" />
          </svg>
          {pageTitle}
        </h1>
      </div>
      {(() => {
        const parts = [
          !liveActive && ssrMockParts.browse ? t.mockPartBrowse : null,
          ssrMockParts.tags ? t.mockPartTags : null,
        ].filter(Boolean);
        if (parts.length === 0) return null;
        return (
          <p
            role="status"
            className="mt-4 border-l-2 border-ice-deep/60 py-1 pl-3 text-sm font-medium text-ink/70 dark:border-ice-bright/60 dark:text-white/70"
          >
            {t.mockPartsNotice.replace("{parts}", parts.join(", "))}
          </p>
        );
      })()}
      <div className="mt-6">
        <CatalogKindFilter
          value={filters.kind ?? "novel"}
          onChange={(kind) =>
            router.push(
              localizedHref(
                browseFiltersToHref({
                  ...filters,
                  kind: kind === "novel" ? undefined : kind,
                }),
              ),
              { scroll: false },
            )
          }
        />
      </div>
      {filters.kind && filters.kind !== "novel" ? (
        <CatalogGrid kind={filters.kind} q={filters.q} />
      ) : (
        <>
      <div className="mt-4">
        <FilterBar
          filters={filters}
          facets={facets}
          resultCount={browse.length}
          resultCapped={browse.length >= 60}
          onChange={(next) =>
            router.push(localizedHref(browseFiltersToHref(next)), { scroll: false })
          }
        />
      </div>
      {browse.length === 0 ? (
        <div className="aks-empty mt-6">
          <p className="aks-empty-title">
            {filtering
              ? t.emptyFeed
              : lang === "id"
                ? "Belum ada novel."
                : "No novels yet."}
          </p>
          {filtering && (
            <>
              <p className="aks-empty-sub">{t.browseEmptySub}</p>
              <button
                type="button"
                onClick={() => router.push(localizedHref("/jelajahi"))}
                className="aks-btn-secondary mt-4"
              >
                {t.browseClearFilters}
              </button>
            </>
          )}
        </div>
      ) : filters.source === "ranking" && !filters.q ? (
        <>
          <div className="mt-8">
            <RankingPodium novels={browse.slice(0, 10)} />
          </div>
          {browse.length > 10 && (
            <div className="aks-stagger mt-8 grid grid-cols-2 gap-x-4 gap-y-6 min-[480px]:grid-cols-3 sm:grid-cols-4 sm:gap-x-6 lg:grid-cols-5">
              {browse.slice(10).map((novel, i) => (
                <NovelCard key={novel.id} novel={novel} rank={i + 11} />
              ))}
            </div>
          )}
        </>
      ) : (
        <div className="aks-stagger mt-6 grid grid-cols-2 gap-x-4 gap-y-6 min-[480px]:grid-cols-3 sm:grid-cols-4 sm:gap-x-6 lg:grid-cols-5">
          {browse.map((novel, i) => (
            <NovelCard
              key={novel.id}
              novel={novel}
              rank={
                !filters.q &&
                (filters.source === "ranking" ||
                  filters.sort === "popular" ||
                  filters.sort === "rating")
                  ? i + 1
                  : undefined
              }
            />
          ))}
        </div>
      )}
        </>
      )}
    </div>
  );
}
