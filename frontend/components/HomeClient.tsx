"use client";

// AKSPEN RUSA home: Hero + novel-member sections (Peringkat,
// Populer, Pilihan Editor, Tamat, Rating, Baru Diperbarui,
// Genre). No monetization surface: the marketplace CTA section
// and the commercial adaptation catalog (komik/audiobook) from
// the Novelovia clone are not rendered. Sections claim titles
// through allocateHomeSections so no
// row repeats another row (or the hero); a section with too few
// unseen titles drops out entirely instead of rendering a dead
// zone. There is still no filter UI here — filters live on
// /jelajahi with their grid, and genre tiles / "Lihat Semua" land
// there with filters in the URL. Every cover (grid card, ranking
// row, editor row) opens the novel detail page: one behaviour
// everywhere, NovelActionBar lives there and in the hero.

import Link from "@/components/LocaleLink";
import { useEffect, useState } from "react";
import { HeroCarousel, type HeroSlide } from "@/components/HeroCarousel";
import { AkspenHomeExtras } from "@/components/AkspenHomeExtras";
import { NovelCard } from "@/components/NovelCard";
import { RankingPodium, RankingRow } from "@/components/RankingList";
import { NovelCover } from "@/components/NovelCover";
import { Reveal } from "@/components/Reveal";
import {
  fetchBrowseNovels,
  fetchHomeFeed,
  fetchRecommendations,
  type HomeSectionConfig,
  type Recommendations,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  usableHeroPromoSlides,
  type PromoSlide,
} from "@/lib/heroSlides";
import {
  fetchSectionNovels,
  parseFacetSource,
  rankMetricValue,
  resolveFromPools,
  sortByRankMetric,
} from "@/lib/homeSectionFetch";
import { formatCount, formatDecimal, genreLabel, useI18n } from "@/lib/i18n";
import type { Genre, HomeFeed, Novel } from "@/lib/mock";
import { genreOptionsFromFacets, tagLabel, type TagFacet } from "@/lib/tags";
import { newFeedSeed, varyNovelOrder } from "@/lib/feedRank";

interface HomeClientProps {
  feed: HomeFeed;
  /** Unfiltered catalog (popularity order) powering Peringkat 10
   *  and the Populer / Pilihan Editor candidate pools. */
  catalog: Novel[];
  /** Per-section candidate lists fetched with their own sort/filter
   *  (completed / rating / updated) so those rows are honest even
   *  for titles outside the popularity top 60. */
  candidates: {
    completed: Novel[];
    topRated: Novel[];
    recentlyUpdated: Novel[];
  };
  facets: TagFacet[];
  /** Admin-configured homepage sections in display order. */
  homeSections: HomeSectionConfig[];
  /** SSR-resolved candidate novels per section id. */
  sectionNovels: Record<string, Novel[]>;
  /** Admin-managed hero promos (API, or PROMO_SLIDES fallback). */
  promoSlides: PromoSlide[];
  /** Which sections fell back to sample data (API unreachable), so
   *  the fallback is labeled instead of passing as real content. */
  mockParts: {
    catalog: boolean;
    tags: boolean;
    hero: boolean;
  };
}

function SectionHeading({
  title,
  viewAllHref,
}: {
  title: string;
  viewAllHref?: string;
}) {
  const { t } = useI18n();
  return (
    <div className="flex items-start gap-4">
      <div className="min-w-0">
        <h2 className="aks-section-title">{title}</h2>
        {/* Variant C (Rizieq, 2026-12-20): short rounded ice-blue
            accent line under every home section title. */}
        <span
          aria-hidden="true"
          className="mt-2 block h-0.5 w-14 rounded-full bg-ice"
        />
      </div>
      {viewAllHref && (
        <Link
          href={viewAllHref}
          aria-label={`${t.viewAll}: ${title}`}
          title={t.viewAll}
          className="ml-auto grid h-11 w-11 shrink-0 place-items-center rounded-full border border-ink/10 text-ice-deep transition hover:border-ice-deep/40 hover:bg-ice-soft dark:border-white/15 dark:text-ice-bright dark:hover:bg-white/10"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.25"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-5 w-5"
          >
            <path d="m9 5 7 7-7 7" />
          </svg>
        </Link>
      )}
    </div>
  );
}

// Icons for the canonical genres; admin-added genres get a book icon.
const GENRE_ICON_PATHS: Record<string, string> = {
  romance:
    "M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3.4 1-4.5 2.5C10.9 4 9.3 3 7.5 3A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z",
  mystery: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm10 17-4.3-4.3M11 8v4l2.5 2.5",
  historical: "M4 21h16M6 21V10m4 11V10m4 11V10m4 11V10M3 10l9-6 9 6z",
  contemporary: "M4 21V8l6-4v17M10 21V12l6-3v12m-12 0h16M7 8h.01M7 12h.01M13 13h.01M13 17h.01",
  fantasy: "M12 3l1.8 4.6L18 9l-4.2 1.4L12 15l-1.8-4.6L6 9l4.2-1.4zM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9zM5 16l.7 1.8L7.5 18.5l-1.8.7L5 21l-.7-1.8L2.5 18.5l1.8-.7z",
  "science-fiction":
    "M5 15c-1.5 1.2-2 5-2 5s3.8-.5 5-2M14 4c3-2 7-2 7-2s0 4-2 7l-7 7-5-5zM9 12l3 3M15 9h.01",
  thriller: "M13 2 4.5 13.5H11L9.5 22 19 10h-6.5z",
  horror: "M12 3a7 7 0 0 1 7 7v9l-2.3-1.8L14.4 19l-2.4-1.8L9.6 19l-2.3-1.8L5 19v-9a7 7 0 0 1 7-7zM9.5 11h.01M14.5 11h.01",
  comedy: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8.5 10h.01M15.5 10h.01M8 15c1 1.5 2.4 2.2 4 2.2S15 16.5 16 15",
  drama: "M4 5h16v6a8 8 0 0 1-16 0zM8.5 9h.01M15.5 9h.01M9 14.5c1.8 1.2 4.2 1.2 6 0",
};

const FALLBACK_GENRE_ICON =
  "M4 19.5A2.5 2.5 0 0 1 6.5 17H20V4a2 2 0 0 0-2-2H6.5A2.5 2.5 0 0 0 4 4.5v15Zm0 0A2.5 2.5 0 0 0 6.5 22H20v-5";

function GenreIcon({ genre }: { genre: Genre }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-5 w-5"
    >
      <path d={GENRE_ICON_PATHS[genre] ?? FALLBACK_GENRE_ICON} />
    </svg>
  );
}

/** How many grid cards each breakpoint shows: full rows only, so a
 *  10-title section is 3 rows of 2 on a 390px phone, 2 rows of 4 on
 *  tablet, 2 rows of 5 on desktop — never a ragged half row. */
function gridVisibility(index: number): string {
  if (index >= 8) return "hidden lg:block";
  if (index >= 6) return "hidden sm:block";
  return "";
}

function NovelGridSection({
  id,
  title,
  subtitle,
  viewAllHref,
  novels,
  ranked = false,
  footerFor,
}: {
  id: string;
  title: string;
  subtitle?: string;
  viewAllHref?: string;
  novels: Novel[];
  /** Rating row: rank badge on each card (same NovelCard). */
  ranked?: boolean;
  footerFor?: (novel: Novel) => string | null;
}) {
  if (novels.length === 0) return null;
  return (
    <Reveal id={id} ariaLabel={title} className="mt-10 scroll-mt-24 sm:mt-14">
      <SectionHeading title={title} viewAllHref={viewAllHref} />
      {subtitle && <p className="aks-meta mt-1.5">{subtitle}</p>}
      <div className="aks-stagger mt-5 grid grid-cols-2 gap-x-4 gap-y-6 min-[480px]:grid-cols-3 sm:grid-cols-4 sm:gap-x-6 lg:grid-cols-5">
        {novels.map((novel, i) => {
          const footer = footerFor?.(novel);
          return (
            <div key={novel.id} className={gridVisibility(i)}>
              <NovelCard
                novel={novel}
                rank={ranked ? i + 1 : undefined}
                footer={
                  footer ? (
                    <p className="aks-meta mt-2 truncate font-semibold">
                      {footer}
                    </p>
                  ) : undefined
                }
              />
            </div>
          );
        })}
      </div>
    </Reveal>
  );
}

/** Pilihan Editor row: cover + title + synopsis, an editorial list
 *  instead of a fourth identical card grid. Same cover behaviour:
 *  the whole row opens the novel detail page. */
function EditorRow({ novel }: { novel: Novel }) {
  const { t, lang } = useI18n();
  return (
    <Link
      href={`/novel/${novel.id}`}
      aria-label={`${novel.title} — ${t.viewDetail}`}
      className="group flex items-start gap-4 py-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ice"
    >
      <NovelCover
        title={novel.title}
        author={novel.author.displayName}
        genre={genreLabel(t, novel.genre)}
        coverUrl={novel.coverUrl}
        coverTone={novel.coverTone}
        bare
        compact
        alt=""
        className="aspect-[3/4] w-[72px] shrink-0 sm:w-20"
      />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 break-words font-reader text-[17px] font-semibold leading-snug text-ink transition group-hover:text-ice-deep dark:text-white dark:group-hover:text-ice-bright">
          {`${novel.title} `}
        </span>
        <span className="aks-meta mt-0.5 block truncate">
          {`${novel.author.displayName} · ${genreLabel(t, novel.genre)} · ${formatCount(novel.readsCount, lang)} ${t.readersLabel}`}
        </span>
        {novel.synopsis && (
          <span className="mt-1.5 line-clamp-2 block break-words text-sm leading-relaxed text-ink/65 dark:text-white/65">
            {novel.synopsis}
          </span>
        )}
      </span>
    </Link>
  );
}

export function HomeClient({ feed: ssrFeed, catalog: ssrCatalog, candidates: ssrCandidates, facets, homeSections, sectionNovels: ssrSectionNovels, promoSlides, mockParts: ssrMockParts }: HomeClientProps) {
  const { t, lang } = useI18n();
  // Browser tab follows the UI language (static metadata is ID-only).
  useEffect(() => {
    document.title = t.homeTabTitle;
  }, [t]);
  const { user } = useAuth();
  // Seed variasi Beranda: kosong saat SSR/hydration, diisi sekali
  // setelah mount — tiap refresh urutan rekomendasi/grid bergeser
  // berbobot kesegaran+interaksi. Peringkat resmi tidak disentuh.
  const [feedSeed, setFeedSeed] = useState("");
  useEffect(() => {
    setFeedSeed(newFeedSeed());
  }, []);

  // SSR is anonymous, so 18+ stories are absent from the props. A
  // viewer who opted in to adult content re-fetches feed/catalog in
  // the browser (token attached; hero novel slides derive from the
  // feed). The live result is keyed to the account and only used
  // while the opt-in stays on, so logging out or turning it off
  // falls straight back to the anonymous SSR data; a mock-fallback
  // refetch likewise keeps the labeled SSR data.
  const showAdult = user?.showAdultContent === true;
  const liveKey = showAdult && user ? user.id : null;
  const [live, setLive] = useState<{
    key: string;
    feed: HomeFeed;
    catalog: Novel[];
    candidates: HomeClientProps["candidates"];
    sectionNovels: Record<string, Novel[]>;
  } | null>(null);
  useEffect(() => {
    if (!liveKey || live?.key === liveKey) return;
    let cancelled = false;
    Promise.all([
      fetchHomeFeed(),
      fetchBrowseNovels({ sort: "popular" }),
      fetchBrowseNovels({ status: "completed", sort: "popular" }),
      fetchBrowseNovels({ sort: "rating" }),
      fetchBrowseNovels({ sort: "updated" }),
    ])
      .then(async ([nextFeed, nextCatalog, nextCompleted, nextRated, nextUpdated]) => {
        if (cancelled) return;
        const parts = [nextCatalog, nextCompleted, nextRated, nextUpdated];
        if (nextFeed.source !== "api" || parts.some((part) => part.source !== "api")) return;
        const pools = {
          catalog: nextCatalog.novels,
          completed: nextCompleted.novels,
          topRated: nextRated.novels,
          recentlyUpdated: nextUpdated.novels,
        };
        const sectionNovels: Record<string, Novel[]> = {};
        await Promise.all(
          homeSections.map(async (section) => {
            sectionNovels[section.id] = await fetchSectionNovels(section, pools);
          }),
        );
        if (cancelled) return;
        setLive({
          key: liveKey,
          feed: nextFeed,
          catalog: nextCatalog.novels,
          candidates: {
            completed: nextCompleted.novels,
            topRated: nextRated.novels,
            recentlyUpdated: nextUpdated.novels,
          },
          sectionNovels,
        });
      })
      .catch(() => {
        // Keep the SSR data; the homepage must not break over this.
      });
    return () => {
      cancelled = true;
    };
  }, [liveKey, live?.key, homeSections]);

  const liveActive = liveKey !== null && live?.key === liveKey ? live : null;
  const feed = liveActive?.feed ?? ssrFeed;
  const catalog = liveActive?.catalog ?? ssrCatalog;
  const candidates = liveActive?.candidates ?? ssrCandidates;
  const mockParts = liveActive
    ? { ...ssrMockParts, catalog: false }
    : ssrMockParts;
  const featured = feed.featured;

  // "Untuk Kamu" (000065): personal recommendations for signed-in
  // readers, scored server-side from library/likes/progress. Only a
  // genuinely personal result renders — basis "popular" (no signal
  // yet) hides the row instead of duplicating Populer.
  const [recommendations, setRecommendations] = useState<{
    userId: string;
    data: Recommendations;
  } | null>(null);
  useEffect(() => {
    if (!user) {
      setRecommendations(null);
      return;
    }
    let cancelled = false;
    fetchRecommendations(10)
      .then((data) => {
        if (!cancelled) setRecommendations({ userId: user.id, data });
      })
      .catch(() => {
        // Recommendations are an enhancement; home must not break.
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  // Hero carousel = promo space: top novels interleaved with promo
  // slides (event, custom), admin-managed via the API. Marketplace/
  // coin/contract promos are monetization surface and filtered out;
  // there is no built-in promo fallback (the inherited defaults
  // advertised Novelovia coins/marketplace).
  // Admin-recommended novels already occupy a hero slot; don't repeat
  // the same title as a feed-driven novel slide.
  // Only slides that can render filled enter the hero: incomplete
  // admin/seed rows are skipped instead of rendering a black frame.
  const monetizationHref = (href?: string) =>
    !!href &&
    /^\/(marketplace|coins|contracts|jobs|editor|translator|illustrator|voice)(\/|\?|$)/.test(
      href,
    ) ||
    (!!href && /^\/studio\/(editor|translator|illustrator|voice)(\/|\?|$)/.test(href));
  const usablePromos = usableHeroPromoSlides(promoSlides).filter(
    (promo) =>
      promo.slideKind !== "marketplace" &&
      !monetizationHref(promo.ctaHref) &&
      !monetizationHref(promo.secondaryHref),
  );
  const recommendedSlugs = new Set(
    usablePromos.map((p) => p.novel?.slug).filter(Boolean),
  );
  const heroNovels: Novel[] = [];
  for (const novel of [feed.featured, ...feed.popular, ...catalog]) {
    if (!novel?.slug?.trim() || !novel.title?.trim()) continue;
    if (recommendedSlugs.has(novel.slug)) continue;
    if (!heroNovels.some((n) => n.id === novel.id)) heroNovels.push(novel);
    if (heroNovels.length >= 3) break;
  }
  const heroSlides: HeroSlide[] = [];
  heroNovels.forEach((novel, i) => {
    heroSlides.push({ kind: "novel", novel });
    const promo = usablePromos[i];
    if (promo) heroSlides.push(promo);
  });
  for (const promo of usablePromos.slice(heroNovels.length)) heroSlides.push(promo);

  // Admin-configured sections claim titles in display order so no
  // row repeats another row (or the hero). Ranking and manual picks
  // are exempt from the seen-check (ranks stay honest; admin picks
  // are deliberate), and a grid/editor row with fewer than 4 unseen
  // titles drops out instead of rendering a dead zone.
  const pools = {
    catalog,
    completed: candidates.completed,
    topRated: candidates.topRated,
    recentlyUpdated: candidates.recentlyUpdated,
  };
  const sectionNovels = liveActive?.sectionNovels ?? ssrSectionNovels;
  const seen = new Set(heroNovels.map((n) => n.id));
  const renderedSections = homeSections
    .filter((section) => section.isVisible)
    .map((section) => {
      const exempt =
        section.kind === "ranking" ||
        section.sourceType === "manual" ||
        section.sourceType === "contest" ||
        section.displayStyle === "rows" ||
        section.displayStyle === "podium";
      const sorted = sortByRankMetric(
        section,
        sectionNovels[section.id] ?? resolveFromPools(section, pools),
      );
      // Manual pins (novelSlugs) stay first; the automatic fill
      // varies per refresh. Ranked/official sections exempt.
      const candidatesForSection =
        exempt || !feedSeed
          ? sorted
          : [
              ...sorted.filter((n) => section.novelSlugs.includes(n.slug)),
              ...varyNovelOrder(
                sorted.filter((n) => !section.novelSlugs.includes(n.slug)),
                `${feedSeed}:${section.id}`,
              ),
            ];
      const picked: Novel[] = [];
      for (const novel of candidatesForSection) {
        if (picked.length >= section.itemLimit) break;
        if (!exempt && seen.has(novel.id)) continue;
        if (picked.some((n) => n.id === novel.id)) continue;
        picked.push(novel);
      }
      const min =
        section.kind === "genre" || section.kind === "cta"
          ? 0
          : exempt
            ? 1
            : 4;
      if (picked.length < min) return { section, novels: [] as Novel[] };
      for (const novel of picked) seen.add(novel.id);
      return { section, novels: picked };
    });
  const sectionTitle = (section: HomeSectionConfig): string => {
    const custom = lang === "id" ? section.titleId : section.titleEn;
    if (custom) return custom;
    const fallback = lang === "id" ? section.titleEn : section.titleId;
    if (fallback) return fallback;
    // CTA sections are not rendered (see below); title fallback
    // only keeps this function total.
    if (section.kind === "cta") return t.marketplaceCtaTitle;
    switch (section.sourceType) {
      case "rating":
        return t.topRated;
      case "updated":
        return t.recentlyUpdated;
      case "completed":
        return t.completedPicks;
      case "editor":
        return t.editorPick;
      case "facet":
      case "tag": {
        const value =
          section.sourceType === "facet"
            ? parseFacetSource(section.sourceValue)?.value
            : section.sourceValue;
        const tag = facets
          .flatMap((f) => f.tags)
          .find((candidate) => candidate.slug === value);
        return tag ? tagLabel(tag, lang) : t.popular;
      }
      case "genre": {
        const tag = facets
          .flatMap((f) => f.tags)
          .find((candidate) => candidate.slug === section.sourceValue);
        return tag ? tagLabel(tag, lang) : t.popular;
      }
      default:
        return section.kind === "ranking"
          ? t.top10Ranking
          : section.kind === "genre"
            ? t.exploreGenres
            : t.popular;
    }
  };
  // Every section's "Lihat semua" lands on /jelajahi carrying that
  // section's own filter (Jelajahi left the navbar 2026-12-17, so
  // these links are its main entry): ranking -> source=ranking,
  // editor -> source=editor, genre/status/tag/facet -> that filter,
  // manual -> exactly the picked slugs.
  const sectionViewAll = (section: HomeSectionConfig): string => {
    if (section.kind === "ranking") return "/jelajahi?source=ranking";
    switch (section.sourceType) {
      case "genre":
        return `/jelajahi?facet=genre&value=${encodeURIComponent(section.sourceValue)}`;
      case "tag": {
        const facet = facets.find((f) =>
          f.tags.some((tag) => tag.slug === section.sourceValue),
        );
        return facet
          ? `/jelajahi?facet=${encodeURIComponent(facet.facet)}&value=${encodeURIComponent(section.sourceValue)}`
          : `/jelajahi?tags=${encodeURIComponent(section.sourceValue)}`;
      }
      case "facet": {
        const parsed = parseFacetSource(section.sourceValue);
        return parsed
          ? `/jelajahi?facet=${encodeURIComponent(parsed.facet)}&value=${encodeURIComponent(parsed.value)}`
          : "/jelajahi";
      }
      case "status":
        return `/jelajahi?status=${encodeURIComponent(section.sourceValue)}`;
      case "completed":
        return "/jelajahi?status=completed";
      case "rating":
        return "/jelajahi?sort=rating";
      case "updated":
        return "/jelajahi?sort=updated";
      case "editor":
        return "/jelajahi?source=editor";
      case "contest":
      case "manual":
        return section.novelSlugs.length > 0
          ? `/jelajahi?slugs=${section.novelSlugs.map(encodeURIComponent).join(",")}`
          : "/jelajahi";
      case "popular":
        return "/jelajahi?sort=popular";
      default:
        return "/jelajahi";
    }
  };
  const genreOptions = genreOptionsFromFacets(facets);

  return (
    <div className="pb-4">
      <h1 className="sr-only">{t.footerTagline}</h1>
      {(() => {
        const parts = [
          feed.source === "mock" ? t.mockPartFeed : null,
          mockParts.catalog ? t.mockPartCatalog : null,
          mockParts.tags ? t.mockPartTags : null,
          mockParts.hero ? t.mockPartHero : null,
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

      {!featured && catalog.length === 0 && (
        <div className="aks-empty mt-12">
          <p className="aks-empty-title">{t.emptyFeed}</p>
        </div>
      )}

      {heroSlides.length > 0 && <HeroCarousel slides={heroSlides} />}
      <AkspenHomeExtras />

      {(() => {
        if (!user || recommendations?.userId !== user.id) return null;
        const data = recommendations.data;
        if (data.basis !== "personal") return null;
        const heroIds = new Set(heroNovels.map((n) => n.id));
        const novels = varyNovelOrder(
          data.novels.filter((n) => !heroIds.has(n.id)),
          feedSeed ? `${feedSeed}:untuk-kamu` : "",
        );
        if (novels.length < 4) return null;
        const genres = data.basedOnGenres
          .map((genre) => genreLabel(t, genre as Genre))
          .join(", ");
        return (
          <div>
            <NovelGridSection
              id="untuk-kamu"
              title={lang === "id" ? "Untuk Kamu" : "For You"}
              novels={novels}
              subtitle={
                genres
                  ? lang === "id"
                    ? `Berdasarkan genre yang kamu baca: ${genres}`
                    : `Based on genres you read: ${genres}`
                  : undefined
              }
            />
          </div>
        );
      })()}

      {renderedSections.map(({ section, novels }) => {
        const title = sectionTitle(section);
        if (section.kind === "genre") {
          // No taxonomy yet: a heading + view-all over an empty
          // list is a dead zone, drop the section like empty rows.
          if (genreOptions.length === 0) return null;
          return (
            <div key={section.id}>
                <Reveal ariaLabel={title} className="mt-10 sm:mt-14">
                  <SectionHeading title={title} viewAllHref="/jelajahi" />
                  <ul className="aks-stagger mt-4 grid border-t border-ink/10 dark:border-white/10 sm:grid-cols-2 sm:gap-x-10 lg:grid-cols-3">
                    {genreOptions.map((genre) => (
                      <li key={genre.slug} className="border-b border-ink/[0.07] dark:border-white/[0.07]">
                        <Link
                          href={`/jelajahi?facet=genre&value=${genre.slug}`}
                          title={tagLabel(genre, lang)}
                          className="group flex h-[52px] items-center gap-3 px-2 transition-colors hover:bg-ink/[0.03] dark:hover:bg-white/[0.04]"
                        >
                          <span className="shrink-0 text-ink/45 transition group-hover:text-ice-deep dark:text-white/45 dark:group-hover:text-ice-bright">
                            <GenreIcon genre={genre.slug} />
                          </span>
                          <span className="min-w-0 flex-1 truncate text-[15px] font-semibold leading-snug text-ink transition group-hover:text-ice-deep dark:text-white dark:group-hover:text-ice-bright">
                            {tagLabel(genre, lang)}
                          </span>
                          <span aria-hidden="true" className="shrink-0 font-semibold text-ink/30 transition group-hover:translate-x-0.5 group-hover:text-ice-deep dark:text-white/30 dark:group-hover:text-ice-bright">{" →"}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </Reveal>
            </div>
          );
        }
        // Marketplace CTA sections are monetization surface —
        // AKSPEN RUSA does not render them, whatever the admin
        // home-section config still contains.
        if (section.kind === "cta") return null;
        if (novels.length === 0) return null;
        // Admin display style: auto keeps the kind's classic look
        // (ranking = rows A); rows/podium/grid override per section.
        const displayStyle =
          section.displayStyle !== "auto"
            ? section.displayStyle
            : section.kind === "ranking"
              ? "rows"
              : section.kind === "editor"
                ? "editor"
                : "grid";
        const metricFor = (novel: Novel) => ({
          display:
            section.rankMetric === "rating"
              ? formatDecimal(rankMetricValue(novel, "rating") / 20, lang)
              : undefined,
          value:
            section.rankMetric === "rating"
              ? Math.round((rankMetricValue(novel, "rating") / 20) * 10) / 10
              : rankMetricValue(novel, section.rankMetric),
          label:
            section.rankMetric === "likes"
              ? t.likesLabel
              : section.rankMetric === "rating"
                ? t.ratingLabel
                : t.readersLabel,
        });
        if (displayStyle === "podium") {
          return (
            <Reveal key={section.id} ariaLabel={title} className="mt-10 sm:mt-14">
              <SectionHeading title={title} viewAllHref={sectionViewAll(section)} />
              <div className="mt-5">
                <RankingPodium novels={novels} metricFor={metricFor} />
              </div>
            </Reveal>
          );
        }
        if (displayStyle === "rows") {
          const half = Math.ceil(novels.length / 2);
          return (
            <Reveal key={section.id} ariaLabel={title} className="mt-10 sm:mt-14">
              <SectionHeading title={title} viewAllHref={sectionViewAll(section)} />
              <div className="aks-stagger mt-4 grid gap-2.5 lg:grid-cols-2 lg:gap-x-6">
                {[novels.slice(0, half), novels.slice(half)].map((column, col) =>
                  column.length === 0 ? null : (
                    <ol key={col} start={col * half + 1} className="grid min-w-0 content-start gap-2.5">
                      {column.map((novel, i) => (
                        <li key={novel.id}>
                          <RankingRow
                            novel={novel}
                            rank={col * half + i + 1}
                            metric={metricFor(novel)}
                          />
                        </li>
                      ))}
                    </ol>
                  ),
                )}
              </div>
            </Reveal>
          );
        }
        if (displayStyle === "editor") {
          return (
            <Reveal
              key={section.id}
              ariaLabel={title}
              className="mt-10 scroll-mt-24 sm:mt-14"
            >
              <SectionHeading title={title} viewAllHref={sectionViewAll(section)} />
              <ul className="aks-stagger mt-2 grid gap-x-10 border-b border-ink/10 dark:border-white/10 lg:grid-cols-2">
                {novels.map((novel, i) => (
                  <li
                    key={novel.id}
                    className={`border-t border-ink/[0.07] dark:border-white/[0.07] ${
                      i >= 4 ? "hidden lg:block" : ""
                    }`}
                  >
                    <EditorRow novel={novel} />
                  </li>
                ))}
              </ul>
            </Reveal>
          );
        }
        return (
          <NovelGridSection
            key={section.id}
            id={`section-${section.id}`}
            title={title}
            viewAllHref={sectionViewAll(section)}
            novels={novels}
            ranked={
              section.showRankBadge &&
              (section.displayStyle === "grid" ||
                section.sourceType === "popular" ||
                section.sourceType === "rating" ||
                section.sourceType === "genre" ||
                section.sourceType === "tag" ||
                section.sourceType === "facet" ||
                section.sourceType === "contest")
            }
            footerFor={(novel) =>
              section.sourceType === "completed" ||
              section.sourceValue === "completed"
                ? `${t.completed} · ${formatCount(novel.totalChapters, lang)} ${t.chapters}`
                : section.sourceType === "updated" &&
                    novel.latestChapterNumber !== null
                  ? `${novel.latestChapterLabel ?? t.chapter} ${novel.latestChapterNumber}${
                      novel.latestChapterTitle
                        ? ` · ${novel.latestChapterTitle}`
                        : ""
                    }`
                  : null
            }
          />
        );
      })}

    </div>
  );
}
