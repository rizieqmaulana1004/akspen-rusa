"use client";

// Writer studio redesign (Maulana, 2026-12-17): centered headline
// with a blue pen, floating pill bawah ikon-only Beranda ·
// Karya · + (modal Novel Baru/Fanfic Baru) · Statistik ·
// Penawaran (2026-12-23).
// Principle (Maulana): Statistik = by time (daily series,
// range, period delta), Analisis = by work (per-work totals
// list). Beranda: continue/create, Statistik Pembaca (crypto
// carousel), Analisis Pembaca (list), Kelola Karya, Statistik
// Pendapatan (crypto carousel), Analisis Pendapatan (list),
// then today's queue + reader comments. Karya: manage table
// (10/page) with a manage modal, then workspace tools and
// jobs/contracts. Statistik tab mirrors the same order.
// Legacy blocks are passed in from StudioHubClient so no writer
// feature is lost; only their placement changed.

import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { formatChapterTitle } from "@/lib/formatChapter";
import { FanficOffersInbox } from "@/components/FanficUi";
import {
  AdaptationOffersInbox,
  adaptationKindLabel,
} from "@/components/AdaptationUi";
import { fetchMyAdaptationOffers } from "@/lib/adaptations";
import { formatCount, formatDecimal, useI18n } from "@/lib/i18n";
import {
  deleteChapter,
  fetchAudiobookJobs,
  fetchCoverJobs,
  fetchMyFanficOffers,
  fetchNovelEarningsSeries,
  fetchNovelAnalysis,
  fetchReaderSeries,
  fetchScheduledChapters,
  fetchStudioChapters,
  patchNovel,
  removeNovelCover,
  uploadNovelCover,
  type NovelEarningsSeries,
  type SeriesDays,
  type NovelAnalysis,
  type ReaderSeries,
  type ScheduledChapter,
  type StudioChapterMeta,
  type StudioNovel,
} from "@/lib/studio";
import {
  clampPage,
  countWords,
  pageCount,
  pageSlice,
  paginationWindow,
  SYNOPSIS_MAX_WORDS,
  TITLE_MAX_WORDS,
  type WriterLocation,
  type WriterPart,
  type WriterTab,
} from "@/lib/writerStudio";
import {
  downloadNovelExport,
  fetchNovels,
  fetchTags,
  type NovelExportFormat,
} from "@/lib/api";
import type { Novel } from "@/lib/mock";
import { CreateFanficButton } from "./FanficUi";
import { MARKET_LANGUAGES } from "@/lib/marketplace";
import {
  genreOptionsFromFacets,
  tagLabel,
  withCurrentGenre,
  type TagFacet,
} from "@/lib/tags";
import { ModalShell } from "./ModalShell";
import { languageName } from "./MarketplaceUi";
import { fetchJobs } from "@/lib/marketplace";
import { STUDIO_NAV_ICONS, StudioFloatingNav } from "./StudioFloatingNav";
import {
  STUDIO_COUNTRIES,
  TagPicker,
  countryName,
  formatDate,
  studioGenreLabel,
} from "./StudioUi";
import { NovelCover } from "./NovelCover";
import { StudioContinueCard } from "./StudioContinueCard";
import { PendingLink } from "./PendingLink";
import {
  WriterOfferDecisions,
  type SelectedOfferJob,
} from "./WriterOfferDecisions";
import { countWriterOffers, isFanficMyTurn } from "@/lib/writerOffers";
import type { AudiobookJob, CoverJob } from "@/lib/studio";

const ICONS = {
  pen: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z",
  home: "M3 10.5 12 3l9 7.5M5 9.5V21h14V9.5M9.5 21v-6h5v6",
  book: "M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5",
  chart: "M3 3v18h18M8 17V9M13 17V5M18 17v-7",
  chevronRight: "m9 6 6 6-6 6",
  upload: "M12 16V4m0 0 4 4m-4-4L8 8M4 20h16",
  trash: "M3 6h18M8 6V4h8v2m1 0-1 14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L6 6",
  pencil: "M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z",
  eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  eyeOff:
    "M9.9 4.24A9.5 9.5 0 0 1 12 4c6.5 0 10 8 10 8a13.2 13.2 0 0 1-1.67 2.68M6.61 6.61A13.5 13.5 0 0 0 2 12s3.5 8 10 8a9.7 9.7 0 0 0 5.39-1.61M2 2l20 20M9.88 9.88a3 3 0 1 0 4.24 4.24",
  x: "M18 6 6 18M6 6l12 12",
  plus: "M12 5v14M5 12h14",
  download: "M12 4v12m0 0 4-4m-4 4-4-4M4 20h16",
};

/** "terbit (+draf)" — one format for every chapter-count cell. */
function chapterCountLabel(
  novel: Pick<StudioNovel, "publishedChapters" | "draftChapters">,
  lang: Parameters<typeof formatCount>[1],
): string {
  return `${formatCount(novel.publishedChapters, lang)}${novel.draftChapters > 0 ? ` (+${formatCount(novel.draftChapters, lang)})` : ""}`;
}

function Icon({ d, className = "h-5 w-5" }: { d: string; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`${className} shrink-0`}
    >
      <path d={d} />
    </svg>
  );
}

function SectionHead({
  title,
  onMore,
  moreLabel,
  trailing,
}: {
  title: string;
  onMore?: () => void;
  moreLabel: string;
  trailing?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-2">
      <h2 className="aks-h2 min-w-0 grow truncate">{title}</h2>
      {trailing}
      {onMore && (
        <button
          type="button"
          onClick={onMore}
          aria-label={`${moreLabel}: ${title}`}
          title={moreLabel}
          className="aks-icon-btn -mr-2 shrink-0 text-ice-deep dark:text-ice-bright"
        >
          <Icon d={ICONS.chevronRight} className="h-6 w-6" />
        </button>
      )}
    </div>
  );
}

/** Crypto-style area sparkline: flat ice fill, no gradient.
 *  Negative values (clawback days) clamp to the baseline. */
function Sparkline({
  values,
  height = 96,
}: {
  values: number[];
  height?: number;
}) {
  const max = Math.max(1, ...values);
  const width = 320;
  const pad = 4;
  const coords = values.map((value, i) => {
    const x =
      values.length > 1
        ? pad + (i / (values.length - 1)) * (width - pad * 2)
        : width / 2;
    const y =
      height - pad - (Math.max(0, value) / max) * (height - pad * 2);
    return [x, y] as const;
  });
  const line = coords.map(([x, y]) => `${x},${y}`).join(" ");
  const area = `${pad},${height - pad} ${line} ${width - pad},${height - pad}`;
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className="w-full text-ice-calm dark:text-ice"
      style={{ height }}
    >
      <polygon points={area} fill="currentColor" opacity="0.14" />
      <polyline
        points={line}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/** Statistik = waktu: this period vs the previous period of
 *  the same length (prev totals come from the endpoint). */
function seriesDelta(current: number, prev: number): number | null {
  if (prev === 0) return current > 0 ? 100 : 0;
  return Math.round(((current - prev) / Math.abs(prev)) * 100);
}

const SERIES_RANGES: SeriesDays[] = [1, 3, 7, 30];

function rangeLabel(
  t: ReturnType<typeof useI18n>["t"],
  days: SeriesDays,
): string {
  return days === 1
    ? t.wr2Range1
    : days === 3
      ? t.wr2Range3
      : days === 7
        ? t.wr2Range7
        : t.wr2Range30;
}

function RangeSelect({
  days,
  onChange,
}: {
  days: SeriesDays;
  onChange: (days: SeriesDays) => void;
}) {
  const { t } = useI18n();
  return (
    <select
      aria-label={t.wr2RangeLabel}
      value={String(days)}
      onChange={(e) => onChange(Number(e.target.value) as SeriesDays)}
      className="aks-input min-h-[44px] w-auto shrink-0 px-3 text-sm font-semibold"
    >
      {SERIES_RANGES.map((d) => (
        <option key={d} value={d}>
          {rangeLabel(t, d)}
        </option>
      ))}
    </select>
  );
}

function useSeries<T>(
  slug: string | null,
  days: SeriesDays,
  fetcher: (slug: string, days: SeriesDays) => Promise<T>,
) {
  const [state, setState] = useState<{ series: T | null; error: boolean }>({
    series: null,
    error: false,
  });
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    setState({ series: null, error: false });
    fetcher(slug, days)
      .then((series) => {
        if (!cancelled) setState({ series, error: false });
      })
      .catch(() => {
        if (!cancelled) setState({ series: null, error: true });
      });
    return () => {
      cancelled = true;
    };
    // fetcher is a stable module function per series kind.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, days, reload]);
  return { ...state, retry: () => setReload((k) => k + 1) };
}

function useReaderSeries(slug: string | null, days: SeriesDays) {
  return useSeries<ReaderSeries>(slug, days, fetchReaderSeries);
}

function useEarningsSeries(slug: string | null, days: SeriesDays) {
  return useSeries<NovelEarningsSeries>(slug, days, fetchNovelEarningsSeries);
}

/** One crypto-style slide (Statistik Pembaca / Pendapatan). */
function CryptoSlide({
  title,
  coverUrl,
  ariaLabel,
  totalValue,
  totalLabel,
  rangeText,
  delta,
  chart,
  footer,
  error,
  onRetry,
  onOpen,
}: {
  title: string;
  coverUrl: string | null;
  ariaLabel: string;
  totalValue: string;
  totalLabel: string;
  rangeText: string;
  delta: number | null;
  chart: ReactNode;
  footer: ReactNode;
  error: boolean;
  onRetry: () => void;
  onOpen: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="w-full shrink-0 snap-center px-0.5">
      <button
        type="button"
        onClick={onOpen}
        aria-label={ariaLabel}
        className="aks-card block w-full min-w-0 p-4 text-left transition hover:border-ice/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ice/60"
      >
        <span className="flex min-w-0 items-start gap-3">
          <span className="w-11 shrink-0 overflow-hidden rounded">
            <NovelCover
              title={title}
              coverUrl={coverUrl}
              coverTone=""
              bare
              compact
              className="aspect-[2/3] w-full"
            />
          </span>
          <span className="sr-only">{" · "}</span>
          <span className="min-w-0 grow">
            <span className="block truncate font-semibold text-ink dark:text-white">
              {title}
            </span>
            <span className="aks-meta block">
              {rangeText}
              {delta !== null && (
                <span
                  className={`ml-2 font-semibold tabular-nums ${
                    delta >= 0
                      ? "text-success dark:text-success-bright"
                      : "text-danger dark:text-danger-bright"
                  }`}
                >
                  {delta >= 0 ? "▲" : "▼"} {Math.abs(delta)}%
                </span>
              )}
            </span>
          </span>
          <span className="shrink-0 text-right">
            <span className="aks-stat-num block tabular-nums">{totalValue}</span>
            <span className="aks-stat-label block">{totalLabel}</span>
          </span>
        </span>
        <span className="mt-3 block min-h-[96px]">{chart}</span>
        <span className="aks-meta mt-3 flex flex-wrap gap-x-5 gap-y-1 tabular-nums">
          {footer}
        </span>
      </button>
      {error && (
        <button
          type="button"
          onClick={onRetry}
          className="aks-link mt-2 text-sm font-semibold"
        >
          {t.wr2Retry}
        </button>
      )}
    </div>
  );
}

function chartState(
  loading: boolean,
  error: boolean,
  empty: boolean,
  emptyText: string,
  errorText: string,
  values: number[],
): ReactNode {
  if (error) {
    return (
      <span className="aks-meta flex min-h-[96px] items-center justify-center rounded-lg bg-ink/[0.03] px-4 text-center dark:bg-white/5">
        {errorText}
      </span>
    );
  }
  if (loading) {
    return (
      <span
        aria-hidden="true"
        className="block h-24 animate-pulse rounded-lg bg-ink/[0.03] dark:bg-white/5"
      />
    );
  }
  if (empty) {
    // Honest empty chart: flat baseline at zero filling the chart
    // area, so the section reads as "no data yet", not a hollow
    // gap under Analisis Pendapatan (Rizieq, 2026-12-18).
    return (
      <span className="relative block h-24 overflow-hidden rounded-lg bg-ink/[0.03] dark:bg-white/5">
        <span
          aria-hidden="true"
          className="absolute inset-x-3 bottom-3 border-t-2 border-ice-calm/50 dark:border-ice/50"
        />
        <span className="aks-meta absolute inset-0 flex items-center justify-center px-4 text-center">
          {emptyText}
        </span>
      </span>
    );
  }
  return <Sparkline values={values} />;
}

function ReaderSlide({
  novel,
  days,
  active,
  onOpen,
}: {
  novel: StudioNovel;
  days: SeriesDays;
  active: boolean;
  onOpen: () => void;
}) {
  const { t, lang } = useI18n();
  // Fetch only the visible slide (and keep it after) so a writer
  // with many novels does not fire one request per work.
  const [seen, setSeen] = useState(active);
  useEffect(() => {
    if (active) setSeen(true);
  }, [active]);
  const { series, error, retry } = useReaderSeries(seen ? novel.slug : null, days);
  const values = series?.points.map((p) => p.readers) ?? [];
  const today = values[values.length - 1] ?? 0;
  return (
    <CryptoSlide
      title={novel.title}
      coverUrl={novel.coverUrl}
      ariaLabel={`${t.wr2ReaderStats}: ${novel.title}`}
      totalValue={formatCount(novel.readsCount, lang)}
      totalLabel={t.hubDashReaders}
      rangeText={rangeLabel(t, days)}
      delta={
        series ? seriesDelta(series.totalSessions, series.prevSessions) : null
      }
      error={error}
      onRetry={retry}
      onOpen={onOpen}
      chart={chartState(
        series === null,
        error,
        series?.totalSessions === 0,
        t.wr2NoReaderData,
        t.wr2SeriesError,
        values,
      )}
      footer={
        <>
          <span>
            {`${t.wr2ReadersToday}: `}
            <strong className="text-ink dark:text-white">
              {formatCount(today, lang)}
            </strong>
          </span>
          <span className="sr-only">{" · "}</span>
          <span>
            {`${t.hubDashLikes}: `}
            <strong className="text-ink dark:text-white">
              {formatCount(novel.likesCount, lang)}
            </strong>
          </span>
          <span className="sr-only">{" · "}</span>
          <span>
            {`${t.hubDashRating}: `}
            <strong className="text-ink dark:text-white">
              {novel.likeRating !== null
                ? formatDecimal(novel.likeRating, lang)
                : "—"}
            </strong>
          </span>
        </>
      }
    />
  );
}

function IncomeSlide({
  novel,
  analysis,
  days,
  active,
  onOpen,
}: {
  novel: StudioNovel;
  analysis: NovelAnalysis | undefined;
  days: SeriesDays;
  active: boolean;
  onOpen: () => void;
}) {
  const { t, lang } = useI18n();
  const [seen, setSeen] = useState(active);
  useEffect(() => {
    if (active) setSeen(true);
  }, [active]);
  const { series, error, retry } = useEarningsSeries(
    seen ? novel.slug : null,
    days,
  );
  const values = series?.points.map((p) => p.coins) ?? [];
  const today = values[values.length - 1] ?? 0;
  const total = analysis?.totalEarnings ?? novel.earningsCoins;
  return (
    <CryptoSlide
      title={novel.title}
      coverUrl={novel.coverUrl}
      ariaLabel={`${t.wr2IncomeStats}: ${novel.title}`}
      totalValue={`${formatCount(total, lang)} ${t.wr2Coins}`}
      totalLabel={t.wr2TotalIncome}
      rangeText={rangeLabel(t, days)}
      delta={series ? seriesDelta(series.totalCoins, series.prevCoins) : null}
      error={error}
      onRetry={retry}
      onOpen={onOpen}
      chart={chartState(
        series === null,
        error,
        series !== null && values.every((v) => v === 0),
        t.wr2NoIncomeData,
        t.wr2SeriesError,
        values,
      )}
      footer={
        <>
          <span>
            {`${t.wr2IncomeToday}: `}
            <strong className="text-ink dark:text-white">
              {formatCount(today, lang)} {t.wr2Coins}
            </strong>
          </span>
          <span className="sr-only">{" · "}</span>
          <span>
            {`${t.wr2TotalUnlocks}: `}
            <strong className="text-ink dark:text-white">
              {analysis ? formatCount(analysis.totalUnlocks, lang) : "—"}
            </strong>
          </span>
          <span className="sr-only">{" · "}</span>
          <span>
            {`${t.wr2PaidChapters}: `}
            <strong className="text-ink dark:text-white">
              {analysis ? formatCount(analysis.paidChapters, lang) : "—"}
            </strong>
          </span>
        </>
      }
    />
  );
}

/** Sliding carousel, one work per slide (Statistik sections). */
function CryptoCarousel<T extends { id: string; title: string }>({
  items,
  renderSlide,
}: {
  items: T[];
  renderSlide: (item: T, active: boolean) => ReactNode;
}) {
  const { t } = useI18n();
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  if (items.length === 0) {
    return <p className="aks-card aks-meta mt-3 px-4 py-5 text-center">{t.wr2NoWorks}</p>;
  }
  return (
    <div className="mt-3 min-w-0">
      <div
        ref={scrollerRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          const next = Math.round(el.scrollLeft / Math.max(1, el.clientWidth));
          setIndex(Math.min(items.length - 1, Math.max(0, next)));
        }}
        className="aks-no-scrollbar flex snap-x snap-mandatory overflow-x-auto"
      >
        {items.map((item, i) => (
          <div key={item.id} className="contents">
            {renderSlide(item, Math.abs(i - index) <= 1)}
          </div>
        ))}
      </div>
      {items.length > 1 && (
        <div className="aks-no-scrollbar mt-3 flex max-w-full items-center justify-start gap-1 overflow-x-auto px-1 sm:justify-center">
          {items.map((item, i) => (
            <button
              key={item.id}
              type="button"
              aria-label={`${i + 1} / ${items.length}: ${item.title}`}
              aria-current={i === index}
              onClick={() => {
                scrollerRef.current?.scrollTo({
                  left: i * (scrollerRef.current?.clientWidth ?? 0),
                  behavior: "smooth",
                });
                setIndex(i);
              }}
              className="flex min-h-[44px] min-w-[28px] items-center justify-center"
            >
              <span
                aria-hidden="true"
                className={`h-2 rounded-full transition-all ${
                  i === index
                    ? "w-6 bg-ice-calm dark:bg-ice"
                    : "w-2 bg-ink/20 dark:bg-white/25"
                }`}
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Analisis = berdasarkan karya: one row per work with its
 * totals, same list model as Kelola Karya. Beranda shows the
 * top 5; the Statistik tab shows all (10/page).
 */
function AnalysisList({
  rows,
  columns,
  paginate,
  onOpen,
  state = "ready",
  onRetry,
}: {
  rows: NovelAnalysis[];
  columns: {
    label: string;
    shortLabel?: string;
    hideOnMobile?: boolean;
    value: (row: NovelAnalysis) => number | string;
  }[];
  paginate: boolean;
  onOpen: (slug: string) => void;
  /** Analisis gagal/masih dimuat: jujur, jangan fabrikasi angka. */
  state?: "loading" | "ready" | "error";
  onRetry?: () => void;
}) {
  const { t, lang } = useI18n();
  const [page, setPage] = useState(1);
  const current = clampPage(page, rows.length);
  const visible = paginate ? pageSlice(rows, current) : rows.slice(0, 5);
  if (state === "loading") {
    return (
      <div
        aria-hidden="true"
        className="mt-3 h-24 animate-pulse rounded-2xl bg-ink/[0.03] dark:bg-white/5"
      />
    );
  }
  if (state === "error") {
    return (
      <p role="alert" className="aks-card aks-meta mt-3 px-4 py-5 text-center">
        {`${t.mpLoadError} `}
        {onRetry && (
          <button type="button" onClick={onRetry} className="aks-link font-semibold">
            {t.wr2Retry}
          </button>
        )}
      </p>
    );
  }
  if (rows.length === 0) {
    return <p className="aks-card aks-meta mt-3 px-4 py-5 text-center">{t.wr2NoWorks}</p>;
  }
  return (
    <div className="mt-3 min-w-0">
      <div className="overflow-hidden rounded-2xl border border-ink/10 bg-white shadow-card dark:border-white/10 dark:bg-graphite-surface">
        <table className="w-full table-fixed text-left text-sm [&_td:last-child]:pr-5 [&_th:last-child]:pr-5">
          <thead>
            <tr className="border-b aks-divider bg-ink/[0.02] dark:bg-white/[0.03]">
              <th scope="col" className="px-3 py-2.5 font-semibold text-ink/60 dark:text-white/60">
                {t.wr2ColTitle}
              </th>
              {columns.map((col) => (
                <th
                  key={col.label}
                  scope="col"
                  className={`${columns.length >= 4 ? "w-[56px] sm:w-[96px]" : "w-[84px] sm:w-[110px]"} ${col.hideOnMobile ? "hidden min-[480px]:table-cell" : ""} px-1.5 py-2.5 text-right text-[13px] font-semibold leading-tight text-ink/60 dark:text-white/60`}
                >
                  {col.shortLabel ?? col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-ink/[0.07] dark:divide-white/[0.07]">
            {visible.map((row) => (
              <tr key={row.slug}>
                <td className="min-w-0 px-3 py-2">
                  <button
                    type="button"
                    onClick={() => onOpen(row.slug)}
                    className="flex min-h-[44px] w-full min-w-0 items-center gap-2.5 text-left"
                  >
                    <span className="hidden w-8 shrink-0 overflow-hidden rounded min-[480px]:block">
                      <NovelCover
                        title={row.title}
                        coverUrl={row.coverUrl}
                        coverTone=""
                        bare
                        compact
                        className="aspect-[2/3] w-full"
                      />
                    </span>
                    <span className="min-w-0 truncate font-semibold text-ink dark:text-white">
                      {row.title}
                    </span>
                  </button>
                </td>
                {columns.map((col) => (
                  <td
                    key={col.label}
                    className={`${col.hideOnMobile ? "hidden min-[480px]:table-cell" : ""} px-1.5 py-2 text-right tabular-nums text-ink/75 dark:text-white/75`}
                  >
                    {typeof col.value(row) === "number"
                      ? formatCount(col.value(row) as number, lang)
                      : col.value(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {paginate && <Pagination page={current} total={rows.length} onPage={setPage} />}
    </div>
  );
}

function Pagination({
  page,
  total,
  onPage,
}: {
  page: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const { lang } = useI18n();
  const pages = pageCount(total);
  if (pages <= 1) return null;
  const btn =
    "flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full px-2 text-sm font-semibold tabular-nums transition disabled:opacity-35";
  return (
    <nav aria-label={lang === "id" ? "Halaman" : "Pagination"} className="mt-3 flex flex-wrap items-center justify-center gap-1">
      <button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)} className={btn} aria-label={lang === "id" ? "Sebelumnya" : "Previous"}>
        ‹
      </button>
      {paginationWindow(page, pages).map((item) => (
        <button
          key={item}
          type="button"
          onClick={() => onPage(item)}
          aria-current={item === page ? "page" : undefined}
          className={`${btn} ${item === page ? "bg-ice-calm text-white" : "text-ink/65 hover:bg-ink/[0.05] dark:text-white/65 dark:hover:bg-white/10"}`}
        >
          {item}
        </button>
      ))}
      <button type="button" disabled={page >= pages} onClick={() => onPage(page + 1)} className={btn} aria-label={lang === "id" ? "Berikutnya" : "Next"}>
        ›
      </button>
    </nav>
  );
}

function WorksTable({
  novels,
  onManage,
  preview = false,
}: {
  novels: StudioNovel[];
  onManage: (novel: StudioNovel) => void;
  preview?: boolean;
}) {
  const { t, lang } = useI18n();
  const [page, setPage] = useState(1);
  const sorted = useMemo(
    () =>
      [...novels].sort((a, b) =>
        (b.updatedAt || "").localeCompare(a.updatedAt || ""),
      ),
    [novels],
  );
  const current = clampPage(page, sorted.length);
  const rows = preview ? sorted.slice(0, 5) : pageSlice(sorted, current);
  if (sorted.length === 0) {
    return <p className="aks-card aks-meta mt-3 px-4 py-5 text-center">{t.wr2NoWorks}</p>;
  }
  const statusLabel = (novel: StudioNovel) =>
    !novel.isPublic
      ? t.wr2Draft
      : novel.status === "completed"
        ? t.wr2StatusCompleted
        : novel.status === "hiatus"
          ? t.wr2StatusHiatus
          : t.wr2StatusOngoing;
  return (
    <div className="mt-3 min-w-0">
      <ul className="grid gap-3">
        {rows.map((novel) => (
          <li
            key={novel.id}
            className="flex min-w-0 gap-3 rounded-2xl border border-ink/10 bg-white p-3.5 shadow-card dark:border-white/10 dark:bg-graphite-surface"
          >
            <span className="w-[54px] shrink-0 overflow-hidden rounded-lg">
              <NovelCover
                title={novel.title}
                coverUrl={novel.coverUrl}
                coverTone=""
                bare
                compact
                className="aspect-[2/3] w-full"
              />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex min-w-0 items-start justify-between gap-2">
                <span className="min-w-0 truncate font-bold text-ink dark:text-white">
                  {novel.title}
                </span>
                <button
                  type="button"
                  onClick={() => onManage(novel)}
                  aria-label={`${t.wr2Manage}: ${novel.title}`}
                  title={t.wr2Manage}
                  className="-mr-1.5 -mt-1.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-lg font-bold text-ink/55 transition hover:bg-ink/[0.05] hover:text-ink dark:text-white/55 dark:hover:bg-white/10 dark:hover:text-white"
                >
                  ⋯
                </button>
              </span>
              <span className="aks-meta block truncate">
                {`${studioGenreLabel(t, novel.genre)} · ${chapterCountLabel(novel, lang)} ${t.wr2ColChapters.toLowerCase()} · ${statusLabel(novel)}`}
              </span>
              <span className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] tabular-nums text-ink/70 dark:text-white/70">
                <span>{`◉ ${formatCount(novel.readsCount, lang)} `}</span>
                <span className="text-danger dark:text-danger-bright">{`♥ ${formatCount(novel.likesCount, lang)} `}</span>
                <span className="font-semibold text-ice-deep dark:text-ice-bright">
                  ★ {novel.likeRating !== null ? formatDecimal(novel.likeRating, lang, 1) : "—"}
                </span>
              </span>
            </span>
          </li>
        ))}
      </ul>
      {!preview && <Pagination page={current} total={sorted.length} onPage={setPage} />}
    </div>
  );
}

/** One novel detail: click the value to edit it inline. */
function DetailRow({
  label,
  value,
  open,
  onToggle,
  children,
}: {
  label: string;
  value: string;
  open: boolean;
  onToggle: () => void;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="py-1">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-label={`${t.wr2Edit}: ${label}`}
        className="flex min-h-[44px] w-full min-w-0 items-center gap-3 rounded-lg px-2 py-1.5 text-left transition hover:bg-ink/[0.03] dark:hover:bg-white/[0.04]"
      >
        <span className="w-28 shrink-0 text-sm font-semibold text-ink/55 dark:text-white/55">
          {label}
        </span>
        <span className="min-w-0 grow break-words text-[15px] font-semibold text-ink dark:text-white">
          {value}
        </span>
        <span className="shrink-0 text-ice-deep dark:text-ice-bright">
          <Icon d={ICONS.pencil} className="h-4 w-4" />
        </span>
      </button>
      {open && children && <div className="px-2 pb-2 pt-1">{children}</div>}
    </div>
  );
}

function ManageNovelModal({
  novel,
  onClose,
  onChanged,
}: {
  novel: StudioNovel;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { t, lang } = useI18n();
  const [current, setCurrent] = useState(novel);
  const [coverActions, setCoverActions] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(novel.title);
  const [editingDesc, setEditingDesc] = useState(false);
  const [descDraft, setDescDraft] = useState(novel.synopsis ?? "");
  const [chapters, setChapters] = useState<StudioChapterMeta[] | null>(null);
  const [chaptersError, setChaptersError] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [openDetail, setOpenDetail] = useState<string | null>(null);
  const [facets, setFacets] = useState<TagFacet[]>([]);
  const [genreDraft, setGenreDraft] = useState(novel.genre);
  const [languageDraft, setLanguageDraft] = useState(novel.language);
  const [countryDraft, setCountryDraft] = useState(novel.country);
  const [tagsDraft, setTagsDraft] = useState<string[]>(
    novel.tags.map((tag) => tag.slug),
  );
  useEffect(() => {
    let cancelled = false;
    fetchTags()
      .then((rows) => {
        if (!cancelled) setFacets(rows);
      })
      .catch(() => {
        // Genre fallback list still renders without taxonomy.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const loadChapters = useCallback(() => {
    setChaptersError(false);
    fetchStudioChapters(novel.slug)
      .then(setChapters)
      .catch(() => {
        setChapters([]);
        setChaptersError(true);
      });
  }, [novel.slug]);
  useEffect(loadChapters, [loadChapters]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
      setNotice(t.wr2Saved);
      onChanged();
    } catch {
      setError(t.wr2SaveError);
    } finally {
      setBusy(false);
    }
  }

  const titleWords = countWords(titleDraft);
  const descWords = countWords(descDraft);

  return (
    <ModalShell label={`${t.wr2Manage}: ${current.title}`} onClose={onClose} closeOnBack panelClassName="max-w-lg">
      <div className="flex h-[min(86dvh,720px)] flex-col">
      <div className="flex items-start justify-between gap-3">
        <h2 className="aks-h2 min-w-0">{t.wr2ManageWorks}</h2>
        <button type="button" onClick={onClose} aria-label={t.wr2Close} className="aks-icon-btn -mr-2 -mt-1 shrink-0">
          <Icon d={ICONS.x} />
        </button>
      </div>

      <div className="mt-2 min-h-0 grow overflow-y-auto overscroll-contain pr-1">
      <div className="mt-2 flex min-w-0 gap-4">
        <div className="relative w-24 shrink-0 sm:w-28">
          <button
            type="button"
            onClick={() => setCoverActions((v) => !v)}
            aria-expanded={coverActions}
            aria-label={t.wr2CoverHint}
            title={t.wr2CoverHint}
            className="block w-full overflow-hidden rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ice/60"
          >
            <NovelCover
              title={current.title}
              coverUrl={current.coverUrl}
              coverTone=""
              bare
              compact
              className="aspect-[2/3] w-full"
            />
          </button>
          {coverActions && (
            <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-graphite/85 p-1.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => fileRef.current?.click()}
                aria-label={t.wr2UploadCover}
                title={t.wr2UploadCover}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-white transition hover:bg-white/15 disabled:opacity-40"
              >
                <Icon d={ICONS.upload} />
              </button>
              {current.coverUrl && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await removeNovelCover(current.slug);
                      setCurrent((v) => ({ ...v, coverUrl: null }));
                      setCoverActions(false);
                    })
                  }
                  aria-label={t.wr2RemoveCover}
                  title={t.wr2RemoveCover}
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-white transition hover:bg-white/15 disabled:opacity-40"
                >
                  <Icon d={ICONS.trash} />
                </button>
              )}
            </div>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            aria-label={t.wr2UploadCover}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              void run(async () => {
                const url = await uploadNovelCover(current.slug, file);
                setCurrent((v) => ({ ...v, coverUrl: url }));
                setCoverActions(false);
              });
            }}
          />
        </div>

        <div className="min-w-0 grow">
          {editingTitle ? (
            <div>
              <input
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                aria-label={t.wr2ColTitle}
                className="aks-input min-h-[44px] w-full"
                autoFocus
              />
              <p className={`aks-meta mt-1 tabular-nums ${titleWords > TITLE_MAX_WORDS ? "font-semibold text-danger dark:text-danger-bright" : ""}`}>
                {t.wr2Words.replace("{count}", String(titleWords)).replace("{max}", String(TITLE_MAX_WORDS))}
                {titleWords > TITLE_MAX_WORDS ? ` · ${t.wr2TitleTooLong.replace("{max}", String(TITLE_MAX_WORDS))}` : ""}
              </p>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  disabled={busy || titleWords === 0 || titleWords > TITLE_MAX_WORDS}
                  onClick={() =>
                    void run(async () => {
                      const updated = await patchNovel(current.slug, { title: titleDraft.trim() });
                      setCurrent(updated);
                      setEditingTitle(false);
                    })
                  }
                  className="aks-btn-primary aks-btn-sm min-h-[44px]"
                >
                  {busy ? t.wr2Saving : t.wr2Save}
                </button>
                <button type="button" onClick={() => { setTitleDraft(current.title); setEditingTitle(false); }} className="aks-btn-ghost aks-btn-sm min-h-[44px]">
                  {t.cancel}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setEditingTitle(true)}
              title={t.wr2EditDescription}
              className="block min-h-[44px] w-full min-w-0 text-left"
            >
              <span className="block break-words font-reader text-xl font-bold leading-snug text-ink dark:text-white">
                {current.title}
              </span>
            </button>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className={`aks-badge ${current.isPublic ? "text-ice-deep dark:text-ice-bright" : "text-ink/55 dark:text-white/55"}`}>
              {current.isPublic ? t.wr2Published : t.wr2Draft}
            </span>
            <select
              aria-label={t.statusLabel}
              value={current.status}
              disabled={busy}
              onChange={(e) => {
                const status = e.target.value as StudioNovel["status"];
                void run(async () => {
                  const updated = await patchNovel(current.slug, { status });
                  setCurrent(updated);
                });
              }}
              className="aks-input min-h-[44px] w-auto px-3 text-sm font-semibold"
            >
              <option value="ongoing">{t.wr2StatusOngoing}</option>
              <option value="completed">{t.wr2StatusCompleted}</option>
              <option value="hiatus">{t.wr2StatusHiatus}</option>
            </select>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const updated = await patchNovel(current.slug, { isPublic: !current.isPublic });
                setCurrent(updated);
              })
            }
            className={`${current.isPublic ? "aks-btn-secondary" : "aks-btn-primary"} mt-3 inline-flex min-h-[44px] items-center gap-2`}
          >
            <Icon d={current.isPublic ? ICONS.eyeOff : ICONS.eye} className="h-[18px] w-[18px]" />
            {current.isPublic ? t.wr2Unpublish : t.wr2Publish}
          </button>
        </div>
      </div>

      <div className="mt-5">
        <h3 className="aks-h3">{t.wr2Description}</h3>
        {editingDesc ? (
          <div className="mt-2">
            <textarea
              value={descDraft}
              onChange={(e) => setDescDraft(e.target.value)}
              aria-label={t.wr2Description}
              rows={5}
              autoFocus
              className="aks-input w-full"
            />
            <p className={`aks-meta mt-1 tabular-nums ${descWords > SYNOPSIS_MAX_WORDS ? "font-semibold text-danger dark:text-danger-bright" : ""}`}>
              {t.wr2Words.replace("{count}", String(descWords)).replace("{max}", String(SYNOPSIS_MAX_WORDS))}
              {descWords > SYNOPSIS_MAX_WORDS ? ` · ${t.wr2DescTooLong.replace("{max}", String(SYNOPSIS_MAX_WORDS))}` : ""}
            </p>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                disabled={busy || descWords > SYNOPSIS_MAX_WORDS}
                onClick={() =>
                  void run(async () => {
                    const updated = await patchNovel(current.slug, { synopsis: descDraft.trim() });
                    setCurrent(updated);
                    setEditingDesc(false);
                  })
                }
                className="aks-btn-primary aks-btn-sm min-h-[44px]"
              >
                {busy ? t.wr2Saving : t.wr2Save}
              </button>
              <button type="button" onClick={() => { setDescDraft(current.synopsis ?? ""); setEditingDesc(false); }} className="aks-btn-ghost aks-btn-sm min-h-[44px]">
                {t.cancel}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setEditingDesc(true)}
            title={t.wr2EditDescription}
            className="mt-1 block max-h-36 min-h-[44px] w-full min-w-0 overflow-y-auto overscroll-contain rounded-lg px-2 py-2 text-left transition hover:bg-ink/[0.03] dark:hover:bg-white/[0.04]"
          >
            <span className={`block whitespace-pre-wrap break-words text-[15px] leading-relaxed ${current.synopsis ? "text-ink/85 dark:text-white/85" : "text-ink/45 dark:text-white/45"}`}>
              {current.synopsis || t.wr2NoDescription}
            </span>
          </button>
        )}
      </div>

      <div className="mt-5">
        <h3 className="aks-h3">{t.wr2Detail}</h3>
        <div className="mt-1 divide-y divide-ink/[0.07] dark:divide-white/[0.07]">
          <DetailRow
            label={t.studioGenre}
            value={studioGenreLabel(t, current.genre)}
            open={openDetail === "genre"}
            onToggle={() => {
              setGenreDraft(current.genre);
              setOpenDetail(openDetail === "genre" ? null : "genre");
            }}
          >
            <div className="flex flex-wrap gap-2">
              <select
                aria-label={t.studioGenre}
                value={genreDraft}
                onChange={(e) => setGenreDraft(e.target.value)}
                className="aks-input min-h-[44px] min-w-0 grow px-3 text-sm font-semibold"
              >
                {withCurrentGenre(genreOptionsFromFacets(facets), current.genre).map((genre) => (
                  <option key={genre.slug} value={genre.slug}>
                    {tagLabel(genre, lang)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={busy || genreDraft === current.genre}
                onClick={() =>
                  void run(async () => {
                    const updated = await patchNovel(current.slug, { genre: genreDraft });
                    setCurrent(updated);
                    setOpenDetail(null);
                  })
                }
                className="aks-btn-primary aks-btn-sm min-h-[44px]"
              >
                {t.wr2Save}
              </button>
            </div>
          </DetailRow>
          <DetailRow
            label={t.novelLanguage}
            value={languageName(current.language, lang)}
            open={openDetail === "language"}
            onToggle={() => {
              setLanguageDraft(current.language);
              setOpenDetail(openDetail === "language" ? null : "language");
            }}
          >
            <div className="flex flex-wrap gap-2">
              <select
                aria-label={t.novelLanguage}
                value={languageDraft}
                onChange={(e) => setLanguageDraft(e.target.value)}
                className="aks-input min-h-[44px] min-w-0 grow px-3 text-sm font-semibold"
              >
                {((MARKET_LANGUAGES as readonly string[]).includes(current.language)
                  ? MARKET_LANGUAGES
                  : [current.language, ...MARKET_LANGUAGES]
                ).map((code) => (
                  <option key={code} value={code}>
                    {languageName(code, lang)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={busy || languageDraft === current.language}
                onClick={() =>
                  void run(async () => {
                    const updated = await patchNovel(current.slug, { language: languageDraft });
                    setCurrent(updated);
                    setOpenDetail(null);
                  })
                }
                className="aks-btn-primary aks-btn-sm min-h-[44px]"
              >
                {t.wr2Save}
              </button>
            </div>
          </DetailRow>
          <DetailRow
            label={t.countryLabel}
            value={countryName(current.country, lang)}
            open={openDetail === "country"}
            onToggle={() => {
              setCountryDraft(current.country);
              setOpenDetail(openDetail === "country" ? null : "country");
            }}
          >
            <div className="flex flex-wrap gap-2">
              <select
                aria-label={t.countryLabel}
                value={countryDraft}
                onChange={(e) => setCountryDraft(e.target.value)}
                className="aks-input min-h-[44px] min-w-0 grow px-3 text-sm font-semibold"
              >
                {(STUDIO_COUNTRIES.includes(current.country)
                  ? STUDIO_COUNTRIES
                  : [current.country, ...STUDIO_COUNTRIES]
                ).map((code) => (
                  <option key={code} value={code}>
                    {countryName(code, lang)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={busy || countryDraft === current.country}
                onClick={() =>
                  void run(async () => {
                    const updated = await patchNovel(current.slug, { country: countryDraft });
                    setCurrent(updated);
                    setOpenDetail(null);
                  })
                }
                className="aks-btn-primary aks-btn-sm min-h-[44px]"
              >
                {t.wr2Save}
              </button>
            </div>
          </DetailRow>
          <DetailRow
            label={t.studioTagsTitle}
            value={
              current.tags.length > 0
                ? current.tags.map((tag) => tagLabel(tag, lang)).join(", ")
                : "—"
            }
            open={openDetail === "tags"}
            onToggle={() => {
              setTagsDraft(current.tags.map((tag) => tag.slug));
              setOpenDetail(openDetail === "tags" ? null : "tags");
            }}
          >
            <div className="max-h-64 overflow-y-auto overscroll-contain pr-1">
              <TagPicker facets={facets} selected={tagsDraft} onChange={setTagsDraft} />
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const updated = await patchNovel(current.slug, { tags: tagsDraft });
                  setCurrent(updated);
                  setOpenDetail(null);
                })
              }
              className="aks-btn-primary aks-btn-sm mt-3 min-h-[44px]"
            >
              {t.wr2Save}
            </button>
          </DetailRow>
        </div>
        <dl className="aks-meta mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 px-2 tabular-nums">
          <div className="min-w-0 truncate">{`${t.wr2Slug}: ${current.slug}`}</div>
          <div>{`${t.hubDashRating}: ${current.likeRating !== null ? formatDecimal(current.likeRating, lang) : "—"}`}</div>
          <div>{`${t.wr2Created}: ${formatDate(current.createdAt, lang)}`}</div>
          <div>{`${t.wr2Updated}: ${formatDate(current.updatedAt, lang)}`}</div>
        </dl>
      </div>

      <div className="mt-5">
        <div className="flex items-center gap-2">
          <h3 className="aks-h3 min-w-0 grow">{t.wr2ChapterList}</h3>
          <PendingLink
            href={`/studio/write/${current.slug}/new`}
            className="aks-link inline-flex min-h-[44px] items-center gap-1 text-sm font-semibold"
          >
            <Icon d={ICONS.plus} className="h-4 w-4" />
            {t.wr2AddChapter}
          </PendingLink>
        </div>
        {chapters === null ? (
          <div aria-hidden="true" className="mt-2 h-20 animate-pulse rounded-lg bg-ink/[0.03] dark:bg-white/5" />
        ) : chaptersError ? (
          <p role="alert" className="aks-meta mt-2">
            {`${t.mpLoadError} `}
            <button type="button" onClick={loadChapters} className="aks-link font-semibold">
              {t.wr2Retry}
            </button>
          </p>
        ) : chapters.length === 0 ? (
          <p className="aks-meta mt-2">{t.wr2NoChapters}</p>
        ) : (
          <ul className="mt-1 max-h-56 divide-y divide-ink/[0.07] overflow-y-auto overscroll-contain pr-1 dark:divide-white/[0.07]">
            {chapters.map((chapter) => (
              <li key={chapter.id} className="flex min-w-0 flex-wrap items-center gap-1 py-1">
                <span className="min-w-0 grow truncate text-sm font-semibold text-ink/85 dark:text-white/85">
                  {formatChapterTitle(chapter.chapterLabel, chapter.number, chapter.title)}
                </span>
                <span className="sr-only">{" · "}</span>
                <span className="aks-badge shrink-0">
                  {chapter.scheduledAt &&
                  new Date(chapter.scheduledAt).getTime() > Date.now()
                    ? lang === "id"
                      ? "Terjadwal"
                      : "Scheduled"
                    : chapter.hasPendingEdit
                      ? lang === "id"
                        ? "Perubahan"
                        : "Edited"
                      : chapter.isPublished
                        ? t.wr2Published
                        : t.wr2Draft}
                </span>
                {confirmDelete === chapter.number ? (
                  <>
                    <span className="shrink-0 text-sm font-semibold text-danger dark:text-danger-bright">
                      {t.wr2ConfirmDeleteChapter}
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await deleteChapter(current.slug, chapter.number);
                          setConfirmDelete(null);
                          loadChapters();
                        })
                      }
                      className="aks-btn-danger aks-btn-sm min-h-[44px] shrink-0"
                    >
                      {t.wr2YesDelete}
                    </button>
                    <button type="button" onClick={() => setConfirmDelete(null)} className="aks-btn-ghost aks-btn-sm min-h-[44px] shrink-0">
                      {t.cancel}
                    </button>
                  </>
                ) : (
                  <>
                    <PendingLink
                      href={`/studio/write/${current.slug}/${chapter.number}`}
                      aria-label={`${t.wr2EditChapter}: ${formatChapterTitle(chapter.chapterLabel, chapter.number, chapter.title)}`}
                      title={t.wr2EditChapter}
                      className="aks-icon-btn shrink-0"
                    >
                      <Icon d={ICONS.pencil} className="h-[18px] w-[18px]" />
                    </PendingLink>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(chapter.number)}
                      aria-label={`${t.wr2DeleteChapter}: ${formatChapterTitle(chapter.chapterLabel, chapter.number, chapter.title)}`}
                      title={t.wr2DeleteChapter}
                      className="aks-icon-btn shrink-0 text-danger dark:text-danger-bright"
                    >
                      <Icon d={ICONS.trash} className="h-[18px] w-[18px]" />
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {notice && !error && (
        <p role="status" className="mt-4 text-sm font-semibold text-ice-deep dark:text-ice-bright">
          ✓ {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-4 text-sm font-semibold text-danger dark:text-danger-bright">
          {error}
        </p>
      )}
      <div className="mt-5 flex flex-wrap items-center gap-2 border-t aks-divider pt-4">
        <PendingLink href={`/studio/novels/${current.slug}`} className="aks-btn-secondary min-h-[44px]">
          {t.wr2FullSettings}
        </PendingLink>
        <span className="aks-meta tabular-nums">
          {`${chapterCountLabel(current, lang)} ${t.wr2ColChapters.toLowerCase()} · ${formatCount(current.readsCount, lang)} ${t.hubDashReaders.toLowerCase()}`}
        </span>
      </div>
          </div>
      </div>
    </ModalShell>
  );
}

function ReaderStatsDetail({
  novels,
  selectedSlug,
  onSelect,
}: {
  novels: StudioNovel[];
  selectedSlug: string | null;
  onSelect: (slug: string) => void;
}) {
  const { t, lang } = useI18n();
  const [days, setDays] = useState<SeriesDays>(30);
  const sorted = useMemo(
    () => [...novels].sort((a, b) => b.readsCount - a.readsCount),
    [novels],
  );
  const selected =
    sorted.find((n) => n.slug === selectedSlug) ?? sorted[0] ?? null;
  const { series, error, retry } = useReaderSeries(selected?.slug ?? null, days);
  if (sorted.length === 0) {
    return <p className="aks-card aks-meta mt-3 px-4 py-5 text-center">{t.wr2NoWorks}</p>;
  }
  return (
    <div className="mt-3 min-w-0">
      <div className="flex flex-wrap gap-2">
        <select
          aria-label={t.wr2WorkLabel}
          value={selected?.slug ?? ""}
          onChange={(e) => onSelect(e.target.value)}
          className="aks-input min-h-[44px] min-w-0 grow px-3 text-sm font-semibold sm:max-w-xs"
        >
          {sorted.map((novel) => (
            <option key={novel.id} value={novel.slug}>
              {novel.title}
            </option>
          ))}
        </select>
        <RangeSelect days={days} onChange={setDays} />
      </div>
      <div className="aks-card mt-3 p-4">
        {error ? (
          <p className="aks-meta">
            {t.wr2SeriesError} 
            <button type="button" onClick={retry} className="aks-link font-semibold">
              {t.wr2Retry}
            </button>
          </p>
        ) : series === null ? (
          <div aria-hidden="true" className="h-40 animate-pulse rounded-lg bg-ink/[0.03] dark:bg-white/5" />
        ) : series.totalSessions === 0 ? (
          <p className="aks-meta flex min-h-[160px] items-center">{t.wr2NoReaderData}</p>
        ) : (
          <>
            <dl className="flex flex-wrap gap-x-10 gap-y-3">
              <div>
                <dt className="aks-stat-label">{t.hubDashReaders}</dt>
                <dd className="aks-stat-num mt-1 tabular-nums">
                  {formatCount(series.totalReaders, lang)}
                </dd>
              </div>
              <div>
                <dt className="aks-stat-label">{t.wr2Sessions}</dt>
                <dd className="aks-stat-num mt-1 tabular-nums">
                  {formatCount(series.totalSessions, lang)}
                </dd>
              </div>
              <div>
                <dt className="aks-stat-label">{t.wr2ReadersToday}</dt>
                <dd className="aks-stat-num mt-1 tabular-nums">
                  {formatCount(series.points[series.points.length - 1]?.readers ?? 0, lang)}
                </dd>
              </div>
            </dl>
            <div className="mt-4">
              <Sparkline values={(days > 1 ? series.points.slice(-days) : series.points).map((p) => p.readers)} height={160} />
            </div>
            <div aria-hidden="true" className="aks-meta mt-1.5 flex justify-between font-semibold tabular-nums">
              {[(days > 1 ? series.points.slice(-days) : series.points)[0], series.points[series.points.length - 1]]
                .filter(Boolean)
                .map((point, i) => (
                  <span key={`${point.date}-${i}`}>
                    {point.date.includes("T")
                      ? point.date.slice(11, 16)
                      : new Date(`${point.date}T00:00:00`).toLocaleDateString(
                          lang === "id" ? "id-ID" : "en-US",
                          { day: "numeric", month: "short" },
                        )}
                  </span>
                ))}
            </div>
          </>
        )}
      </div>

      <div className="mt-4 overflow-hidden rounded-xl border aks-divider">
        <table className="w-full table-fixed text-left text-sm [&_td:last-child]:pr-5 [&_th:last-child]:pr-5">
          <thead>
            <tr className="border-b aks-divider bg-ink/[0.02] dark:bg-white/[0.03]">
              <th scope="col" className="px-3 py-2.5 font-semibold text-ink/60 dark:text-white/60">{t.wr2ColTitle}</th>
              <th scope="col" className="w-[76px] px-2 py-2.5 text-right font-semibold text-ink/60 dark:text-white/60">{t.hubDashReaders}</th>
              <th scope="col" className="hidden w-[64px] px-2 py-2.5 text-right font-semibold text-ink/60 dark:text-white/60 min-[480px]:table-cell">{t.hubDashLikes}</th>
              <th scope="col" className="w-[64px] px-2 py-2.5 text-right font-semibold text-ink/60 dark:text-white/60">{t.hubDashRating}</th>
              <th scope="col" className="w-[84px] px-2 py-2.5 text-right text-[11px] font-semibold leading-tight text-ink/60 dark:text-white/60 sm:w-[110px] sm:text-sm">{t.wr2ColChapters}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink/[0.07] dark:divide-white/[0.07]">
            {sorted.map((novel) => (
              <tr key={novel.id} className={novel.slug === selected?.slug ? "bg-ice-soft/50 dark:bg-ice/10" : undefined}>
                <td className="min-w-0 px-3 py-2">
                  <button
                    type="button"
                    onClick={() => onSelect(novel.slug)}
                    className="block min-h-[44px] w-full min-w-0 truncate text-left font-semibold text-ink dark:text-white"
                  >
                    {novel.title}
                  </button>
                </td>
                <td className="px-2 py-2 text-right tabular-nums">{formatCount(novel.readsCount, lang)}</td>
                <td className="hidden px-2 py-2 text-right tabular-nums min-[480px]:table-cell">{formatCount(novel.likesCount, lang)}</td>
                <td className="px-2 py-2 text-right tabular-nums">
                  {novel.likeRating !== null ? formatDecimal(novel.likeRating, lang) : "—"}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{chapterCountLabel(novel, lang)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Statistik Pendapatan detail: per-work daily income series. */
function IncomeStatsDetail({
  novels,
  analysisBySlug,
  selectedSlug,
  onSelect,
}: {
  novels: StudioNovel[];
  analysisBySlug: Map<string, NovelAnalysis>;
  selectedSlug: string | null;
  onSelect: (slug: string) => void;
}) {
  const { t, lang } = useI18n();
  const [days, setDays] = useState<SeriesDays>(30);
  const sorted = useMemo(
    () =>
      [...novels].sort(
        (a, b) =>
          (analysisBySlug.get(b.slug)?.totalEarnings ?? b.earningsCoins) -
          (analysisBySlug.get(a.slug)?.totalEarnings ?? a.earningsCoins),
      ),
    [novels, analysisBySlug],
  );
  const selected =
    sorted.find((n) => n.slug === selectedSlug) ?? sorted[0] ?? null;
  const { series, error, retry } = useEarningsSeries(
    selected?.slug ?? null,
    days,
  );
  if (sorted.length === 0) {
    return <p className="aks-card aks-meta mt-3 px-4 py-5 text-center">{t.wr2NoWorks}</p>;
  }
  const values = series?.points.map((p) => p.coins) ?? [];
  const analysis = selected ? analysisBySlug.get(selected.slug) : undefined;
  return (
    <div className="mt-3 min-w-0">
      <div className="flex flex-wrap gap-2">
        <select
          aria-label={t.wr2WorkLabel}
          value={selected?.slug ?? ""}
          onChange={(e) => onSelect(e.target.value)}
          className="aks-input min-h-[44px] min-w-0 grow px-3 text-sm font-semibold sm:max-w-xs"
        >
          {sorted.map((novel) => (
            <option key={novel.id} value={novel.slug}>
              {novel.title}
            </option>
          ))}
        </select>
        <RangeSelect days={days} onChange={setDays} />
      </div>
      <div className="aks-card mt-3 p-4">
        {error ? (
          <p className="aks-meta">
            {`${t.wr2SeriesError} `}
            <button type="button" onClick={retry} className="aks-link font-semibold">
              {t.wr2Retry}
            </button>
          </p>
        ) : series === null ? (
          <div aria-hidden="true" className="h-40 animate-pulse rounded-lg bg-ink/[0.03] dark:bg-white/5" />
        ) : values.every((v) => v === 0) ? (
          <p className="aks-meta flex min-h-[160px] items-center">{t.wr2NoIncomeData}</p>
        ) : (
          <>
            <dl className="flex flex-wrap gap-x-10 gap-y-3">
              <div>
                <dt className="aks-stat-label">{t.wr2TotalIncome}</dt>
                <dd className="aks-stat-num mt-1 tabular-nums">
                  {formatCount(series.totalCoins, lang)} {t.wr2Coins}
                </dd>
              </div>
              <div>
                <dt className="aks-stat-label">{t.wr2IncomeToday}</dt>
                <dd className="aks-stat-num mt-1 tabular-nums">
                  {formatCount(values[values.length - 1] ?? 0, lang)} {t.wr2Coins}
                </dd>
              </div>
              <div>
                <dt className="aks-stat-label">{t.wr2TotalUnlocks}</dt>
                <dd className="aks-stat-num mt-1 tabular-nums">
                  {formatCount(analysis?.totalUnlocks ?? 0, lang)}
                </dd>
              </div>
              <div>
                <dt className="aks-stat-label">{t.wr2PaidChapters}</dt>
                <dd className="aks-stat-num mt-1 tabular-nums">
                  {formatCount(analysis?.paidChapters ?? 0, lang)}
                </dd>
              </div>
            </dl>
            <div className="mt-4">
              <Sparkline values={values} height={160} />
            </div>
            <div aria-hidden="true" className="aks-meta mt-1.5 flex justify-between font-semibold tabular-nums">
              {[series.points[0], series.points[series.points.length - 1]]
                .filter(Boolean)
                .map((point, i) => (
                  <span key={`${point.date}-${i}`}>
                    {point.date.includes("T")
                      ? point.date.slice(11, 16)
                      : new Date(`${point.date}T00:00:00`).toLocaleDateString(
                          lang === "id" ? "id-ID" : "en-US",
                          { day: "numeric", month: "short" },
                        )}
                  </span>
                ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * Tab Karya action buttons: Import/Export Naskah saja. Buat
 * Novel/Fanfic sudah ada di tombol + pill bawah (modal pilihan,
 * Rizieq 2026-12-23), jangan dobel di isi halaman.
 */
function WorksActions({
  novels,
  onImport,
}: {
  novels: StudioNovel[];
  onImport: () => void;
}) {
  const { t } = useI18n();
  const [exportOpen, setExportOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const btn =
    "flex min-h-[52px] items-center justify-center gap-2 rounded-full px-3 text-center font-semibold";
  return (
    <div>
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => {
            if (novels.length === 0) {
              setNotice(t.wr2ImportNeedNovel);
              return;
            }
            setNotice(null);
            onImport();
          }}
          className={`${btn} aks-btn-secondary`}
        >
          <Icon d={ICONS.upload} className="h-5 w-5" />
          {t.wr2Import}
        </button>
        <button
          type="button"
          onClick={() => {
            if (novels.length === 0) {
              setNotice(t.wr2NoWorks);
              return;
            }
            setNotice(null);
            setExportOpen(true);
          }}
          className={`${btn} aks-btn-secondary`}
        >
          <Icon d={ICONS.download} className="h-5 w-5" />
          {t.wr2Export}
        </button>
      </div>
      {notice && (
        <p role="status" className="aks-meta mt-3 font-semibold">
          {notice}
        </p>
      )}
      {exportOpen && (
        <ExportPickerModal novels={novels} onClose={() => setExportOpen(false)} />
      )}
    </div>
  );
}


/**
 * Tombol + tengah pill Studio Penulis (Rizieq, 2026-12-23):
 * klik + memunculkan modal pilihan Novel Baru / Fanfic Baru,
 * bukan langsung Buat Novel. Novel Baru ke alur buat novel,
 * Fanfic Baru ke FanficPickerModal yang sudah ada.
 */
function CreateChoiceModal({
  onClose,
  onFanfic,
}: {
  onClose: () => void;
  onFanfic: () => void;
}) {
  const { lang } = useI18n();
  const option =
    "flex min-h-[72px] w-full items-center gap-3.5 rounded-3xl border border-ink/10 bg-white/70 p-4 text-left shadow-card transition-all duration-[380ms] ease-[cubic-bezier(0.32,0.72,0,1)] hover:border-ice-calm/50 hover:bg-white active:scale-[0.98] dark:border-white/10 dark:bg-white/[0.06] dark:hover:bg-white/[0.1]";
  const chip =
    "grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-ice-calm/10 text-ice-deep dark:text-ice";
  return (
    <ModalShell
      label={lang === "id" ? "Buat karya baru" : "Create new work"}
      onClose={onClose}
      closeOnBack
      frosted
      aboveFloatingNav
      panelClassName="max-w-sm"
    >
      <h2 className="aks-section-title text-center">
        {lang === "id" ? "Buat karya baru" : "Create new work"}
      </h2>
      <div className="mt-5 grid gap-3">
        <PendingLink href="/studio/novels/new" onClick={onClose} className={option}>
          <span className={chip}>
            <Icon d={ICONS.pen} className="h-5 w-5" />
          </span>
          <span className="min-w-0 grow">
            <span className="block font-semibold text-ink dark:text-white">
              {lang === "id" ? "Novel Baru" : "New Novel"}
            </span>
            <span className="aks-meta block">
              {lang === "id" ? "Cerita orisinal dari nol" : "An original story from scratch"}
            </span>
          </span>
          <Icon d={ICONS.chevronRight} className="h-5 w-5 shrink-0 text-ink/35 dark:text-white/35" />
        </PendingLink>
        <button type="button" onClick={onFanfic} className={option}>
          <span className={chip}>
            <Icon d={ICONS.book} className="h-5 w-5" />
          </span>
          <span className="min-w-0 grow">
            <span className="block font-semibold text-ink dark:text-white">
              {lang === "id" ? "Fanfic Baru" : "New Fanfic"}
            </span>
            <span className="aks-meta block">
              {lang === "id" ? "Dari novel berlisensi fanfic" : "From a fanfic-licensed novel"}
            </span>
          </span>
          <Icon d={ICONS.chevronRight} className="h-5 w-5 shrink-0 text-ink/35 dark:text-white/35" />
        </button>
      </div>
    </ModalShell>
  );
}

/** Pick a fanfic-licensed original, then the existing create flow. */
function FanficPickerModal({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Novel[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      // Filter lisensi fanfic di server, bukan sesudah ambil daftar umum.
      // belum mengeksposnya; ambil halaman maksimum (100) dulu
      // baru saring lisensi, jangan 30 terpopuler saja — novel
      // berlisensi di luar 30 besar ikut hilang dari picker.
      fetchNovels({ q: query.trim() || undefined, limit: 100, fanficLicensed: true })
        .then((rows) => {
          if (!cancelled) {
            setLoadError(false);
            setResults(rows.filter((n) => n.fanficLicenseEnabled));
          }
        })
        .catch(() => {
          if (!cancelled) {
            setResults([]);
            setLoadError(true);
          }
        });
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, reloadKey]);
  return (
    <ModalShell label={t.wr2FanficPick} onClose={onClose} closeOnBack panelClassName="max-w-lg">
      <div className="p-5 sm:p-6">
        <h2 className="aks-section-title">{t.wr2FanficPick}</h2>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t.wr2FanficSearch}
          aria-label={t.wr2FanficSearch}
          className="aks-input mt-4 min-h-[44px] w-full"
        />
        <div className="mt-3 max-h-[50dvh] overflow-y-auto">
          {results === null ? (
            <p className="aks-meta py-4">…</p>
          ) : loadError ? (
            <p role="alert" className="aks-meta py-4">
              {`${t.mpLoadError} `}
              <button type="button" onClick={() => setReloadKey((k) => k + 1)} className="aks-link font-semibold">
                {t.wr2Retry}
              </button>
            </p>
          ) : results.length === 0 ? (
            <p className="aks-meta py-4">{t.wr2FanficNone}</p>
          ) : (
            <ul className="divide-y divide-ink/[0.07] dark:divide-white/[0.07]">
              {results.map((novel) => (
                <li key={novel.id} className="flex min-w-0 items-center gap-3 py-2.5">
                  <span className="w-9 shrink-0 overflow-hidden rounded">
                    <NovelCover
                      title={novel.title}
                      coverUrl={novel.coverUrl}
                      coverTone=""
                      bare
                      compact
                      className="aspect-[2/3] w-full"
                    />
                  </span>
                  <span className="min-w-0 grow">
                    <span className="block truncate font-semibold text-ink dark:text-white">
                      {novel.title}
                    </span>
                    <span className="aks-meta block truncate">
                      {novel.author.displayName}
                    </span>
                  </span>
                  <span className="shrink-0">
                    <CreateFanficButton novel={novel} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </ModalShell>
  );
}

/** Pick a work, export in the existing txt/md formats. */
function ExportPickerModal({
  novels,
  onClose,
}: {
  novels: StudioNovel[];
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const run = async (novel: StudioNovel, format: NovelExportFormat) => {
    setBusy(`${novel.slug}-${format}`);
    setError(false);
    try {
      const { blob, filename } = await downloadNovelExport(novel.slug, format);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch {
      setError(true);
    } finally {
      setBusy(null);
    }
  };
  return (
    <ModalShell label={t.wr2ExportPick} onClose={onClose} closeOnBack panelClassName="max-w-lg">
      <div className="p-5 sm:p-6">
        <h2 className="aks-section-title">{t.wr2ExportPick}</h2>
        {error && (
          <p role="alert" className="mt-3 text-sm font-semibold text-danger dark:text-danger-bright">
            {t.wr2SaveError}
          </p>
        )}
        <ul className="mt-3 max-h-[55dvh] divide-y divide-ink/[0.07] overflow-y-auto dark:divide-white/[0.07]">
          {novels.map((novel) => (
            <li key={novel.id} className="py-2.5">
              <div className="flex min-w-0 items-center gap-3">
              <span className="min-w-0 grow truncate font-semibold text-ink dark:text-white">
                {novel.title}
              </span>
              <span className="flex shrink-0 gap-2">
              {(["txt", "md"] as NovelExportFormat[]).map((format) => (
                <button
                  key={format}
                  type="button"
                  disabled={busy !== null}
                  aria-busy={busy === `${novel.slug}-${format}`}
                  onClick={() => void run(novel, format)}
                  className="aks-btn-secondary aks-btn-sm min-h-[44px] shrink-0 uppercase"
                >
                  {format}
                </button>
              ))}
              </span>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </ModalShell>
  );
}

/**
 * Jadwal Rilis (Rizieq, 2026-12-18): reminder only, below the
 * action buttons in tab Karya. Upcoming scheduled
 * chapters across the author's novels, soonest first; making
 * or changing a schedule happens in the editor, never here.
 * Real rows from /author/scheduled-chapters; click opens the
 * novel's Kelola modal. Times shown in Asia/Jakarta.
 */
function ReleaseSchedule({ onOpen }: { onOpen: (slug: string) => void }) {
  const { t, lang } = useI18n();
  const [rows, setRows] = useState<ScheduledChapter[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [page, setPage] = useState(1);
  useEffect(() => {
    let cancelled = false;
    fetchScheduledChapters(100)
      .then((chapters) => {
        if (!cancelled) {
          setLoadError(false);
          setRows(chapters);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setRows([]);
          setLoadError(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);
  const current = clampPage(page, rows?.length ?? 0);
  const visible = rows ? pageSlice(rows, current) : [];
  const releaseLabel = (iso: string) =>
    new Date(iso).toLocaleString(lang === "id" ? "id-ID" : "en-US", {
      timeZone: "Asia/Jakarta",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  return (
    <>
      <SectionHead title={t.wr2Schedule} moreLabel={t.wr2SeeAll} />
      <div className="mt-3 overflow-hidden rounded-2xl border aks-divider bg-white dark:bg-graphite-surface">
        {rows === null ? (
          <p className="aks-meta px-4 py-5">…</p>
        ) : loadError ? (
          <p role="alert" className="aks-meta px-4 py-3.5">
            {`${t.mpLoadError} `}
            <button type="button" onClick={() => setReloadKey((k) => k + 1)} className="aks-link font-semibold">
              {t.wr2Retry}
            </button>
          </p>
        ) : rows.length === 0 ? (
          <p className="aks-meta px-4 py-3.5">{t.wr2NoScheduled}</p>
        ) : (
          <>
            <ul className="divide-y divide-ink/[0.07] dark:divide-white/[0.07]">
              {visible.map((row) => (
                <li key={row.chapterId}>
                  <button
                    type="button"
                    onClick={() => onOpen(row.novelSlug)}
                    className="flex min-h-[52px] w-full min-w-0 items-center gap-3 px-4 py-2.5 text-left transition hover:bg-ink/[0.03] dark:hover:bg-white/[0.04]"
                  >
                    <span className="min-w-0 grow">
                      <span className="block truncate font-semibold text-ink dark:text-white">
                        {row.novelTitle}
                      </span>
                      <span className="aks-meta block truncate">
                        {formatChapterTitle(row.chapterLabel, row.number, row.title)}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="aks-meta block">{t.wr2ColRelease}</span>
                      <span className="block text-sm font-semibold tabular-nums text-ice-deep dark:text-ice-bright">
                        {releaseLabel(row.scheduledAt)}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="px-4 pb-3">
              <Pagination page={current} total={rows.length} onPage={setPage} />
            </div>
          </>
        )}
      </div>
    </>
  );
}

export interface WriterStudioBlocks {
  /** Performa novel (tab Karya, after Analisis Karya). */
  performance: ReactNode;
}

export function WriterStudio({
  title,
  novels,
  continueHref,
  location,
  onNavigate,
  blocks,
  onNovelsChanged,
  onImport,
}: {
  title: string;
  novels: StudioNovel[];
  continueHref: string | null;
  location: WriterLocation;
  onNavigate: (loc: WriterLocation) => void;
  blocks: WriterStudioBlocks;
  onNovelsChanged: () => void;
  onImport: () => void;
}) {
  const { t, lang } = useI18n();
  const [manageNovel, setManageNovel] = useState<StudioNovel | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [fanficOpen, setFanficOpen] = useState(false);
  const [readerSlug, setReaderSlug] = useState<string | null>(null);
  const [incomeSlug, setIncomeSlug] = useState<string | null>(null);
  const [readerDays, setReaderDays] = useState<SeriesDays>(30);
  const [incomeDays, setIncomeDays] = useState<SeriesDays>(30);
  // Analisis totals per work (one request for all own novels).
  // Gagal muat = error jujur + retry; jangan fabrikasi rating
  // dari likes/reads atau angka 0 seolah data asli.
  const [analysis, setAnalysis] = useState<NovelAnalysis[]>([]);
  const [analysisState, setAnalysisState] = useState<
    "loading" | "ready" | "error"
  >("loading");
  const [analysisReload, setAnalysisReload] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setAnalysisState((prev) => (prev === "ready" ? prev : "loading"));
    fetchNovelAnalysis()
      .then((rows) => {
        if (cancelled) return;
        setAnalysis(rows);
        setAnalysisState("ready");
      })
      .catch(() => {
        if (!cancelled) setAnalysisState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [novels, analysisReload]);
  const analysisBySlug = useMemo(
    () => new Map(analysis.map((row) => [row.slug, row])),
    [analysis],
  );
  const analysisRows = analysis;
  // Penawaran masuk (Rizieq, 2026-12-23): fanfic yang giliran
  // penulis memutuskan + bid editor/translator di job karya
  // sendiri + bid ilustrator pending di cover job terbuka +
  // lamaran VO pending di audiobook job terbuka + penawaran
  // adaptasi masuk yang pending. Badge pill =
  // total yang menunggu keputusan penulis, dihitung lib
  // writerOffers yang sama dengan gerbang Studio (2026-12-24).
  // Row cover/audio membuka section keputusan di tab ini —
  // penulis murni tidak dikirim ke studio ilustrator/VO yang
  // gate perannya membuang dia ke gerbang.
  type OfferRow = {
    key: string;
    kind: string;
    title: string;
    meta: string;
    href: string | null;
    onClick?: () => void;
  };
  const [offerRows, setOfferRows] = useState<OfferRow[] | null>(null);
  const [offerBadge, setOfferBadge] = useState(0);
  const [offerError, setOfferError] = useState(false);
  const [coverOfferJobs, setCoverOfferJobs] = useState<CoverJob[]>([]);
  const [audioOfferJobs, setAudioOfferJobs] = useState<AudiobookJob[]>([]);
  const [selectedOfferJob, setSelectedOfferJob] =
    useState<SelectedOfferJob | null>(null);
  const [focusContractId, setFocusContractId] = useState<string | null>(null);
  const [focusProjectId, setFocusProjectId] = useState<string | null>(null);
  const [fanficSection, setFanficSection] = useState<
    "unknown" | "has" | "empty" | "error"
  >("unknown");
  // Deep link dari gerbang: ?tab=offers&part=cover&job=<id>
  // (atau contract=/project=) membuka job/kontrak itu langsung.
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const part = query.get("part");
    const jobId = query.get("job");
    if (jobId && (part === "cover" || part === "audio")) {
      setSelectedOfferJob({ kind: part, jobId });
    }
    setFocusContractId(query.get("contract"));
    setFocusProjectId(query.get("project"));
  }, []);
  const openOfferJob = useCallback((next: SelectedOfferJob) => {
    setSelectedOfferJob(next);
    window.setTimeout(() => {
      document
        .getElementById(`writer-${next.kind}-job-${next.jobId}`)
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
  }, []);
  const ownSlugKey = novels.map((n) => n.slug).join(",");
  const offersSeqRef = useRef(0);
  const loadOffers = useCallback(async () => {
    const seq = ++offersSeqRef.current;
    const ownSlugs = new Set(ownSlugKey ? ownSlugKey.split(",") : []);
    const [fanfic, jobs, cover, audio, adaptation] =
      await Promise.allSettled([
        fetchMyFanficOffers(),
        fetchJobs(),
        fetchCoverJobs(true),
        fetchAudiobookJobs(true),
        fetchMyAdaptationOffers(),
      ]);
    if (offersSeqRef.current !== seq) return;
    const rows: OfferRow[] = [];
    const failed =
      fanfic.status === "rejected" ||
      jobs.status === "rejected" ||
      cover.status === "rejected" ||
      audio.status === "rejected" ||
      adaptation.status === "rejected";
    const ownMarketJobs =
      jobs.status === "fulfilled"
        ? jobs.value.filter((job) => ownSlugs.has(job.novel.slug))
        : [];
    const ownCoverJobs =
      cover.status === "fulfilled"
        ? cover.value.filter(
            (job) => job.status === "open" && job.pendingBidCount > 0,
          )
        : [];
    const ownAudioJobs =
      audio.status === "fulfilled"
        ? audio.value.filter(
            (job) =>
              job.status === "open" && job.pendingApplicationCount > 0,
          )
        : [];
    const counts = countWriterOffers({
      fanfic: fanfic.status === "fulfilled" ? fanfic.value : [],
      adaptationOffers:
        adaptation.status === "fulfilled" ? adaptation.value : [],
      marketJobs: ownMarketJobs,
      coverJobs: cover.status === "fulfilled" ? cover.value : [],
      audioJobs: audio.status === "fulfilled" ? audio.value : [],
    });
    if (fanfic.status === "fulfilled") {
      setFanficSection(fanfic.value.length > 0 ? "has" : "empty");
      for (const offer of fanfic.value) {
        if (!isFanficMyTurn(offer)) continue;
        rows.push({
          key: `fanfic-${offer.id}`,
          kind: "Fanfic",
          title:
            offer.direction === "incoming"
              ? offer.fanficTitle
              : offer.originalTitle,
          meta:
            offer.direction === "incoming"
              ? lang === "id"
                ? `Tawaran lisensi masuk · ${offer.proposedAuthorSharePercent}% untuk penulis asli`
                : `Incoming license offer · ${offer.proposedAuthorSharePercent}% to the original author`
              : lang === "id"
                ? `Tawaran balik ${offer.counterAuthorSharePercent ?? offer.proposedAuthorSharePercent}% · perlu keputusanmu`
                : `Counter-offer ${offer.counterAuthorSharePercent ?? offer.proposedAuthorSharePercent}% · needs your decision`,
          href: "#writer-part-fanfic",
        });
      }
    } else {
      setFanficSection("error");
    }
    for (const job of ownMarketJobs) {
      if (job.bidCount === 0 || job.status !== "open") continue;
      rows.push({
        key: `job-${job.id}`,
        kind: job.type === "editor" ? "Editor" : "Translator",
        title: job.novel.title,
        meta: `${job.bidCount} ${lang === "id" ? "tawaran masuk" : "incoming bids"}`,
        href: `/marketplace/jobs/${job.id}`,
      });
    }
    for (const job of ownCoverJobs) {
      rows.push({
        key: `cover-${job.id}`,
        kind: lang === "id" ? "Ilustrator" : "Illustrator",
        title: job.novel.title,
        meta: `${job.pendingBidCount} ${lang === "id" ? "tawaran masuk" : "incoming bids"}`,
        href: null,
        onClick: () => openOfferJob({ kind: "cover", jobId: job.id }),
      });
    }
    for (const job of ownAudioJobs) {
      rows.push({
        key: `audio-${job.id}`,
        kind: "Voice Over",
        title: job.novel.title,
        meta: `${job.pendingApplicationCount} ${lang === "id" ? "tawaran masuk" : "incoming bids"}`,
        href: null,
        onClick: () => openOfferJob({ kind: "audio", jobId: job.id }),
      });
    }
    if (adaptation.status === "fulfilled") {
      for (const offer of adaptation.value) {
        if (offer.direction !== "incoming" || offer.status !== "pending") {
          continue;
        }
        rows.push({
          key: `adaptation-${offer.id}`,
          kind: adaptationKindLabel(offer.kind, lang),
          title: offer.adaptationTitle || offer.novelTitle,
          meta:
            lang === "id"
              ? `Penawaran adaptasi masuk${offer.offeredAuthorSharePercent !== null ? ` · ${offer.offeredAuthorSharePercent}% untuk penulis asli` : ""}`
              : `Incoming adaptation offer${offer.offeredAuthorSharePercent !== null ? ` · ${offer.offeredAuthorSharePercent}% to the original author` : ""}`,
          href: "#writer-part-adaptation",
        });
      }
    }
    if (offersSeqRef.current !== seq) return;
    setOfferRows(rows);
    setOfferBadge(counts.total);
    setOfferError(failed);
    if (cover.status === "fulfilled") setCoverOfferJobs(ownCoverJobs);
    if (audio.status === "fulfilled") setAudioOfferJobs(ownAudioJobs);
  }, [ownSlugKey, lang, openOfferJob]);
  useEffect(() => {
    void loadOffers();
  }, [loadOffers]);
  const readerAnalysisRows = useMemo(
    () => [...analysisRows].sort((a, b) => b.totalReaders - a.totalReaders),
    [analysisRows],
  );
  const incomeAnalysisRows = useMemo(
    () =>
      [...analysisRows].sort(
        (a, b) =>
          b.totalUnlocks - a.totalUnlocks ||
          b.totalEarnings - a.totalEarnings,
      ),
    [analysisRows],
  );
  const readerCarouselNovels = useMemo(
    () => [...novels].sort((a, b) => b.readsCount - a.readsCount),
    [novels],
  );
  const incomeCarouselNovels = useMemo(
    () =>
      [...novels].sort(
        (a, b) =>
          (analysisBySlug.get(b.slug)?.totalEarnings ?? b.earningsCoins) -
          (analysisBySlug.get(a.slug)?.totalEarnings ?? a.earningsCoins),
      ),
    [novels, analysisBySlug],
  );
  const tab = location.tab;

  // Badge Penawaran segar selama tabnya dibuka: respond fanfic
  // di inbox bawah (komponen terpisah, tanpa callback) dan bid
  // baru tidak meninggalkan badge basi.
  useEffect(() => {
    if (tab !== "offers") return;
    void loadOffers();
    const timer = window.setInterval(() => void loadOffers(), 20000);
    return () => window.clearInterval(timer);
  }, [tab, loadOffers]);

  // Land on the requested part after a tab switch (the > icons).
  // Fanfic/cover/audio sections render after their fetch, so
  // retry briefly instead of scrolling once into nothing.
  useEffect(() => {
    if (!location.part) return;
    const id = `writer-part-${location.part}`;
    let tries = 0;
    let timer = 0;
    const attempt = () => {
      const el = document.getElementById(id);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      tries += 1;
      if (tries < 12) timer = window.setTimeout(attempt, 250);
    };
    timer = window.setTimeout(attempt, 60);
    return () => window.clearTimeout(timer);
  }, [location]);

  const go = (nextTab: WriterTab, part: WriterPart | null = null) =>
    onNavigate({ tab: nextTab, part });

  // HP/tablet: kolom 880px seperti semula (sudah bagus).
  // Desktop lg+: lebar mengisi halaman (shell max-w-7xl) —
  // 880px di layar lebar menyisakan ruang kosong kiri-kanan
  // (Rizieq, 2026-12-19). Padding horizontal lg dicabut
  // karena main AppShell sudah px-8 di lg.
  return (
    <div className="mx-auto w-full max-w-[880px] min-w-0 px-4 pb-28 pt-6 sm:px-6 sm:pt-8 lg:grid lg:max-w-none lg:grid-cols-[auto_minmax(0,1fr)] lg:items-start lg:gap-8 lg:px-0 lg:pb-16 lg:pt-10">

      <StudioFloatingNav
        label={title}
        centerLabel={lang === "id" ? "Buat karya baru" : "Create new work"}
        onCenter={() => setCreateOpen(true)}
        left={[
          { key: "home", label: t.wr2TabHome, icon: STUDIO_NAV_ICONS.home, active: tab === "home", onClick: () => go("home") },
          { key: "works", label: t.wr2TabWorks, icon: STUDIO_NAV_ICONS.book, active: tab === "works", onClick: () => go("works") },
        ]}
        right={[
          { key: "stats", label: t.wr2TabStats, icon: STUDIO_NAV_ICONS.chart, active: tab === "stats", onClick: () => go("stats") },
          {
            key: "offers",
            label: lang === "id" ? "Penawaran" : "Offers",
            icon: STUDIO_NAV_ICONS.offers,
            active: tab === "offers",
            badge: offerBadge,
            onClick: () => go("offers"),
          },
        ]}
      />

      <div className="min-w-0">
      <h1 className="flex items-center justify-center gap-2.5 text-center font-reader text-[30px] font-bold leading-tight text-ink dark:text-white sm:text-[34px] lg:justify-start lg:text-left">
        <span className="text-ice-calm dark:text-ice">
          <Icon d={ICONS.pen} className="h-8 w-8" />
        </span>
        {title}
      </h1>

      {createOpen && (
        <CreateChoiceModal
          onClose={() => setCreateOpen(false)}
          onFanfic={() => {
            setCreateOpen(false);
            window.setTimeout(() => setFanficOpen(true), 60);
          }}
        />
      )}
      {fanficOpen && <FanficPickerModal onClose={() => setFanficOpen(false)} />}

      {tab === "home" && (
        <div role="tabpanel" id="writer-panel-home" aria-labelledby="writer-tab-home">
          {(() => {
            // Kartu dan tombol Lanjut satu sumber: novel yang
            // ditunjuk continueHref (terakhir ditulis), bukan
            // novel terakhir diubah yang bisa beda buku.
            const continueSlug = continueHref
              ? decodeURIComponent(
                  continueHref.split("/studio/write/")[1]?.split("/")[0] ?? "",
                )
              : "";
            const latest = novels.find((n) => n.slug === continueSlug);
            const totalReads = novels.reduce((sum, n) => sum + n.readsCount, 0);
            const totalLikes = novels.reduce((sum, n) => sum + n.likesCount, 0);
            const totalCoins = novels.reduce((sum, n) => sum + n.earningsCoins, 0);
            return (
              <StudioContinueCard
                label={t.wr2Continue}
                title={latest?.title ?? (lang === "id" ? "Belum ada karya" : "No works yet")}
                meta={
                  latest
                    ? `${chapterCountLabel(latest, lang)} ${t.wr2ColChapters.toLowerCase()}${latest.draftChapters > 0 ? ` · ${formatCount(latest.draftChapters, lang)} ${t.wr2Draft.toLowerCase()}` : ""}`
                    : lang === "id"
                      ? "Mulai karya pertamamu"
                      : "Start your first work"
                }
                coverUrl={latest?.coverUrl}
                actionLabel={latest && continueHref ? (lang === "id" ? "Lanjut" : "Continue") : lang === "id" ? "Buat Karya" : "Create"}
                href={latest && continueHref ? continueHref : undefined}
                onAction={latest && continueHref ? undefined : () => setCreateOpen(true)}
                stats={[
                  { value: formatCount(totalReads, lang), label: t.wr2TotalReaders },
                  { value: `♥ ${formatCount(totalLikes, lang)}`, label: t.wr2ColLikes },
                  { value: formatCount(totalCoins, lang), label: t.wr2Coins },
                ]}
              />
            );
          })()}

          {/* Desktop: 1 baris 2 section (Rizieq, 2026-12-19),
              urutan Beranda tetap. HP satu kolom seperti semula. */}
          <div className="lg:mt-8 lg:grid lg:grid-cols-2 lg:gap-x-6 lg:gap-y-10">
          <section id="writer-part-manage" aria-label={t.wr2ManageWorks} className="mt-8 min-w-0 scroll-mt-24 lg:mt-0">
            <SectionHead title={t.wr2ManageWorks} moreLabel={t.wr2SeeAll} onMore={() => go("works", "manage")} />
            <WorksTable
              novels={novels}
              preview
              onManage={(novel) => {
                go("works", "manage");
                setManageNovel(novel);
              }}
            />
          </section>

          <section id="writer-part-reader-analysis" aria-label={t.wr2ReaderAnalysis} className="mt-10 min-w-0 scroll-mt-24 lg:mt-0">
            <SectionHead title={t.wr2ReaderAnalysis} moreLabel={t.wr2SeeAll} onMore={() => go("stats", "reader-analysis")} />
            <AnalysisList
              rows={readerAnalysisRows}
              state={analysisState}
              onRetry={() => setAnalysisReload((k) => k + 1)}
              paginate={false}
              columns={[
                { label: t.wr2ColChapters, value: (row) => { const n = novels.find((x) => x.slug === row.slug); return n ? chapterCountLabel(n, lang) : row.chapters; } },
                { label: t.wr2TotalReaders, value: (row) => row.totalReaders },
              ]}
              onOpen={(slug) => {
                setReaderSlug(slug);
                go("stats", "reader-analysis");
              }}
            />
          </section>

          <section id="writer-part-readers" aria-label={t.wr2ReaderStats} className="mt-10 min-w-0 scroll-mt-24 lg:mt-0">
            <SectionHead
              title={t.wr2ReaderStats}
              moreLabel={t.wr2SeeAll}
              onMore={() => go("stats", "readers")}
              trailing={<RangeSelect days={readerDays} onChange={setReaderDays} />}
            />
            <CryptoCarousel
              items={readerCarouselNovels}
              renderSlide={(novel, active) => (
                <ReaderSlide
                  novel={novel}
                  days={readerDays}
                  active={active}
                  onOpen={() => {
                    setReaderSlug(novel.slug);
                    go("stats", "readers");
                  }}
                />
              )}
            />
          </section>

          <section id="writer-part-analysis" aria-label={t.wr2IncomeAnalysis} className="mt-10 min-w-0 scroll-mt-24 lg:mt-0">
            <SectionHead title={t.wr2IncomeAnalysis} moreLabel={t.wr2SeeAll} onMore={() => go("stats", "analysis")} />
            <AnalysisList
              rows={incomeAnalysisRows}
              state={analysisState}
              onRetry={() => setAnalysisReload((k) => k + 1)}
              paginate={false}
              columns={[
                { label: t.wr2PaidChapters, value: (row) => row.paidChapters },
                { label: t.wr2TotalUnlocks, value: (row) => row.totalUnlocks },
              ]}
              onOpen={(slug) => {
                setIncomeSlug(slug);
                go("stats", "analysis");
              }}
            />
          </section>

          <section id="writer-part-income" aria-label={t.wr2IncomeStats} className="mt-10 min-w-0 scroll-mt-24 lg:mt-0 lg:col-span-2">
            <SectionHead
              title={t.wr2IncomeStats}
              moreLabel={t.wr2SeeAll}
              onMore={() => go("stats", "income")}
              trailing={<RangeSelect days={incomeDays} onChange={setIncomeDays} />}
            />
            <CryptoCarousel
              items={incomeCarouselNovels}
              renderSlide={(novel, active) => (
                <IncomeSlide
                  novel={novel}
                  analysis={analysisBySlug.get(novel.slug)}
                  days={incomeDays}
                  active={active}
                  onOpen={() => {
                    setIncomeSlug(novel.slug);
                    go("stats", "income");
                  }}
                />
              )}
            />
          </section>
          </div>
        </div>
      )}

      {tab === "works" && (
        <div role="tabpanel" id="writer-panel-works" aria-labelledby="writer-tab-works">
          <div className="mt-8 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
            <div className="min-w-0">
              <h2 className="aks-h2">{t.wr2TabWorks}</h2>
              <p className="aks-meta mt-1 font-semibold tabular-nums">
                {`${formatCount(novels.length, lang)} ${lang === "id" ? "karya" : "works"} · ${formatCount(novels.reduce((sum, n) => sum + n.publishedChapters, 0), lang)} ${lang === "id" ? "bab terbit" : "published chapters"} · ${formatCount(novels.reduce((sum, n) => sum + n.draftChapters, 0), lang)} ${lang === "id" ? "draf" : "drafts"}`}
              </p>
            </div>
          </div>
          <div className="mt-5">
            <WorksActions novels={novels} onImport={onImport} />
          </div>
          <section id="writer-part-schedule" aria-label={t.wr2Schedule} className="mt-10 scroll-mt-24">
            <ReleaseSchedule
              onOpen={(slug) => {
                const novel = novels.find((n) => n.slug === slug);
                if (novel) setManageNovel(novel);
              }}
            />
          </section>
          <section id="writer-part-manage" aria-label={t.wr2ManageWorks} className="mt-10 scroll-mt-24">
            <SectionHead title={t.wr2ManageWorks} moreLabel={t.wr2SeeAll} />
            <WorksTable novels={novels} onManage={setManageNovel} />
          </section>
          <section id="writer-part-work-analysis" aria-label={t.wr2WorkAnalysis} className="mt-10 scroll-mt-24">
            <SectionHead title={t.wr2WorkAnalysis} moreLabel={t.wr2SeeAll} />
            <AnalysisList
              rows={analysisRows}
              state={analysisState}
              onRetry={() => setAnalysisReload((k) => k + 1)}
              paginate
              columns={[
                {
                  label: t.wr2ColRating,
                  value: (row) => formatDecimal(row.rating, lang, 1),
                },
                { label: t.wr2ColLikes, value: (row) => row.likes },
                { label: t.wr2ColComments, hideOnMobile: true, value: (row) => row.comments },
                { label: t.wr2ColIncome, shortLabel: t.wr2Coins, value: (row) => row.totalEarnings },
              ]}
              onOpen={(slug) => {
                const novel = novels.find((n) => n.slug === slug);
                if (novel) setManageNovel(novel);
              }}
            />
          </section>
          <div id="writer-part-performance" className="mt-10 scroll-mt-24">
            {blocks.performance}
          </div>
        </div>
      )}

      {tab === "stats" && (
        <div role="tabpanel" id="writer-panel-stats" aria-labelledby="writer-tab-stats">
          {/* Desktop lg+: 1 baris 2 section seperti Beranda —
              Statistik Pembaca | Analisis Pembaca, lalu Statistik
              Pendapatan | Analisis Pendapatan. HP satu kolom,
              margin + garis pemisah semula. */}
          <div className="lg:mt-6 lg:grid lg:grid-cols-2 lg:gap-x-6 lg:gap-y-10">
          <section id="writer-part-readers" aria-label={t.wr2ReaderStats} className="mt-6 min-w-0 scroll-mt-24 lg:mt-0">
            <SectionHead title={t.wr2ReaderStats} moreLabel={t.wr2SeeAll} />
            <ReaderStatsDetail novels={novels} selectedSlug={readerSlug} onSelect={setReaderSlug} />
          </section>
          <section id="writer-part-reader-analysis" aria-label={t.wr2ReaderAnalysis} className="mt-12 min-w-0 scroll-mt-24 border-t aks-divider pt-8 lg:mt-0 lg:border-t-0 lg:pt-0">
            <SectionHead title={t.wr2ReaderAnalysis} moreLabel={t.wr2SeeAll} />
            <AnalysisList
              rows={readerAnalysisRows}
              state={analysisState}
              onRetry={() => setAnalysisReload((k) => k + 1)}
              paginate
              columns={[
                { label: t.wr2ColChapters, value: (row) => { const n = novels.find((x) => x.slug === row.slug); return n ? chapterCountLabel(n, lang) : row.chapters; } },
                { label: t.wr2TotalReaders, value: (row) => row.totalReaders },
              ]}
              onOpen={(slug) => {
                setReaderSlug(slug);
                go("stats", "readers");
              }}
            />
          </section>
          <section id="writer-part-income" aria-label={t.wr2IncomeStats} className="mt-12 min-w-0 scroll-mt-24 border-t aks-divider pt-8 lg:mt-0 lg:border-t-0 lg:pt-0">
            <SectionHead title={t.wr2IncomeStats} moreLabel={t.wr2SeeAll} />
            <IncomeStatsDetail
              novels={novels}
              analysisBySlug={analysisBySlug}
              selectedSlug={incomeSlug}
              onSelect={setIncomeSlug}
            />
          </section>
          <section id="writer-part-analysis" aria-label={t.wr2IncomeAnalysis} className="mt-12 min-w-0 scroll-mt-24 border-t aks-divider pt-8 lg:mt-0 lg:border-t-0 lg:pt-0">
            <SectionHead title={t.wr2IncomeAnalysis} moreLabel={t.wr2SeeAll} />
            <AnalysisList
              rows={incomeAnalysisRows}
              state={analysisState}
              onRetry={() => setAnalysisReload((k) => k + 1)}
              paginate
              columns={[
                { label: t.wr2PaidChapters, value: (row) => row.paidChapters },
                { label: t.wr2TotalUnlocks, value: (row) => row.totalUnlocks },
              ]}
              onOpen={(slug) => {
                setIncomeSlug(slug);
                go("stats", "income");
              }}
            />
          </section>
          </div>
        </div>
      )}

      {tab === "offers" && (
        <div role="tabpanel" id="writer-panel-offers" aria-label={lang === "id" ? "Penawaran" : "Offers"}>
          <section aria-label={lang === "id" ? "Tawaran masuk" : "Incoming offers"} className="mt-6">
            <SectionHead
              title={lang === "id" ? "Tawaran Masuk" : "Incoming Offers"}
              moreLabel={t.wr2SeeAll}
            />
            {offerError && (
              <p role="alert" className="aks-meta mt-3 font-semibold text-danger dark:text-danger-bright">
                {`${lang === "id" ? "Sebagian tawaran gagal dimuat." : "Some offers failed to load."} `}
                <button
                  type="button"
                  onClick={() => void loadOffers()}
                  className="aks-link font-semibold"
                >
                  {t.wr2Retry}
                </button>
              </p>
            )}
            {offerRows === null ? (
              <div
                aria-hidden="true"
                className="mt-3 h-20 animate-pulse rounded-2xl bg-ink/[0.03] dark:bg-white/5"
              />
            ) : offerRows.length === 0 ? (
              offerError ? null : (
                <p className="aks-meta mt-3">
                  {offerBadge > 0
                    ? lang === "id"
                      ? "Ada tawaran yang menunggu keputusanmu di bawah."
                      : "An offer below is waiting for your decision."
                    : lang === "id"
                      ? "Belum ada tawaran editor, translator, ilustrator, voice over, fanfic, atau adaptasi yang masuk."
                      : "No editor, translator, illustrator, voice over, fanfic, or adaptation offers yet."}
                </p>
              )
            ) : (
              <ul className="aks-stagger aks-stagger-in mt-3 divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
                {offerRows.map((row) => {
                  const rowClass =
                    "flex min-h-[56px] w-full min-w-0 items-center gap-3 py-3 pl-4 pr-5 text-left transition hover:bg-ice-soft/40 dark:hover:bg-white/[0.04]";
                  const rowBody = (
                    <>
                      <span className="aks-badge shrink-0 bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
                        {row.kind}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-reader text-[17px] font-bold text-ink dark:text-white">
                          {row.title}
                        </span>
                        <span className="aks-meta mt-0.5 block tabular-nums">{row.meta}</span>
                      </span>
                      <Icon d={ICONS.chevronRight} className="h-5 w-5 shrink-0 text-ice-deep dark:text-ice-bright" />
                    </>
                  );
                  return (
                    <li key={row.key}>
                      {row.href ? (
                        <PendingLink href={row.href} className={rowClass}>
                          {rowBody}
                        </PendingLink>
                      ) : (
                        <button
                          type="button"
                          onClick={row.onClick}
                          className={rowClass}
                        >
                          {rowBody}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
          <WriterOfferDecisions
            coverJobs={coverOfferJobs}
            audioJobs={audioOfferJobs}
            selected={selectedOfferJob}
            onSelect={setSelectedOfferJob}
            focusContractId={focusContractId}
            focusProjectId={focusProjectId}
            forcePart={
              location.part === "cover" || location.part === "audio"
                ? location.part
                : null
            }
            onChanged={() => void loadOffers()}
          />
          {(fanficSection === "has" || fanficSection === "error") && (
            <section
              id="writer-part-fanfic"
              aria-label={t.wr2Fanfic}
              className="mt-10 scroll-mt-24"
              onClickCapture={() => {
                // Respond di inbox: segarkan badge/row sesudahnya
                // tanpa menunggu poll berikutnya.
                window.setTimeout(() => void loadOffers(), 900);
                window.setTimeout(() => void loadOffers(), 2500);
              }}
            >
              {/* Heading dari inbox sendiri; heading tambahan di
                  sini yatim saat inbox kosong (return null). */}
              <FanficOffersInbox />
            </section>
          )}
          <section
            id="writer-part-adaptation"
            aria-label={lang === "id" ? "Penawaran Adaptasi" : "Adaptation Offers"}
            className="mt-10 scroll-mt-24"
            onClickCapture={() => {
              window.setTimeout(() => void loadOffers(), 900);
              window.setTimeout(() => void loadOffers(), 2500);
            }}
          >
            <AdaptationOffersInbox mode="author" />
          </section>
        </div>
      )}

      {manageNovel && (
        <ManageNovelModal
          novel={novels.find((n) => n.id === manageNovel.id) ?? manageNovel}
          onClose={() => setManageNovel(null)}
          onChanged={onNovelsChanged}
        />
      )}
      </div>
    </div>
  );
}
