"use client";

// Author analytics: real aggregates only (unique readers, unlocks,
// writer revenue share, comments, likes, saves) from
// GET /author/analytics. Flat ice-blue editorial layout, one primary
// number row, a daily bar series, per-novel table, and a per-chapter
// funnel with drop-off so the author sees where readers stop.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  fetchAuthorAnalytics,
  type AuthorAnalytics,
} from "@/lib/api";
import { formatCount, formatDecimal, useI18n } from "@/lib/i18n";
import { ErrorBox } from "./MarketplaceUi";
import { StudioSection } from "./StudioUi";

type Days = 7 | 30 | 90;

export function StudioAnalytics({ sectionClassName, hideTitleOnMobile }: { sectionClassName?: string; hideTitleOnMobile?: boolean } = {}) {
  const { t, lang } = useI18n();
  const [days, setDays] = useState<Days>(30);
  const [slug, setSlug] = useState<string>("");
  const [data, setData] = useState<AuthorAnalytics | null>(null);
  const [error, setError] = useState(false);

  const loadSeqRef = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    try {
      const next = await fetchAuthorAnalytics(days, slug || undefined);
      if (seq !== loadSeqRef.current) return;
      setData(next);
      setError(false);
      if (!slug && next.novels.length > 0) {
        // Focus the busiest novel's funnel by default.
        const busiest = [...next.novels].sort(
          (a, b) => b.unlocks - a.unlocks || b.readers - a.readers,
        )[0];
        if (busiest && busiest.publishedChapters > 0) setSlug(busiest.slug);
      }
    } catch {
      if (seq === loadSeqRef.current) setError(true);
    }
  }, [days, slug]);

  useEffect(() => {
    void load();
  }, [load]);

  const maxDaily = useMemo(
    () =>
      Math.max(
        1,
        ...(data?.daily.map((d) => d.newReaders + d.unlocks) ?? [1]),
      ),
    [data],
  );
  const maxDailyViews = useMemo(
    () => Math.max(1, ...(data?.daily.map((d) => d.views) ?? [1])),
    [data],
  );
  const hasDailyViews = (data?.daily ?? []).some(
    (d) => d.views > 0 || d.paywallHits > 0,
  );

  if (error && !data) {
    return (
      <StudioSection title={t.studioAnalyticsTitle} className={sectionClassName} hideTitleOnMobile={hideTitleOnMobile}>
        <ErrorBox message={t.mpLoadError} onRetry={() => void load()} />
      </StudioSection>
    );
  }
  if (!data) {
    return (
      <StudioSection title={t.studioAnalyticsTitle} className={sectionClassName} hideTitleOnMobile={hideTitleOnMobile}>
        <p role="status" className="text-sm font-semibold text-ink/60 dark:text-white/60">
          {t.mpLoading}
        </p>
        <div className="aks-skeleton mt-3 h-40 rounded-[20px]" aria-hidden="true" />
      </StudioSection>
    );
  }

  // Paywall conversion: unlocks per paywall hit in the window.
  // Honest dash when nobody hit the paywall yet — never a fake 0%.
  const conversion =
    data.window.paywallHits > 0
      ? `${formatDecimal(
          Math.min(100, (data.window.unlocks / data.window.paywallHits) * 100),
          lang,
        )}%`
      : "—";
  const stats: { label: string; value: string }[] = [
    { label: t.studioAnalyticsNewReaders, value: formatCount(data.window.newReaders, lang) },
    { label: t.studioAnalyticsUnlocks, value: formatCount(data.window.unlocks, lang) },
    { label: t.studioAnalyticsEarnings, value: formatCount(data.window.earningsCoins, lang) },
    { label: t.studioAnalyticsViews, value: formatCount(data.window.views, lang) },
    { label: t.studioAnalyticsPaywallHits, value: formatCount(data.window.paywallHits, lang) },
    { label: t.studioAnalyticsConversion, value: conversion },
    { label: t.studioAnalyticsComments, value: formatCount(data.window.comments, lang) },
    { label: t.studioAnalyticsLikes, value: formatCount(data.window.likes, lang) },
    { label: t.studioAnalyticsSaves, value: formatCount(data.window.saves, lang) },
  ];
  const empty =
    data.allTime.readers === 0 &&
    data.allTime.unlocks === 0 &&
    data.window.comments === 0 &&
    data.window.views === 0 &&
    data.window.paywallHits === 0;

  return (
    <StudioSection title={t.studioAnalyticsTitle} className={sectionClassName} hideTitleOnMobile={hideTitleOnMobile}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="aks-meta max-w-xl">
          {t.studioAnalyticsHint}
        </p>
        <div
          className="flex overflow-hidden rounded-full border border-ink/15 bg-white/70 p-1 backdrop-blur dark:border-white/15 dark:bg-white/[0.04]"
          role="group"
          aria-label={t.studioAnalyticsTitle}
        >
          {([7, 30, 90] as Days[]).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={days === option}
              onClick={() => setDays(option)}
              className={`min-h-[44px] rounded-full px-4 text-sm font-semibold transition active:scale-95 ${
                days === option
                  ? "bg-ice-calm text-white shadow-sm"
                  : "text-ink/70 hover:bg-ink/[0.04] hover:text-ink dark:text-white/70 dark:hover:bg-white/[0.05] dark:hover:text-white"
              }`}
            >
              {option === 7
                ? t.studioAnalyticsDays7
                : option === 30
                  ? t.studioAnalyticsDays30
                  : t.studioAnalyticsDays90}
            </button>
          ))}
        </div>
      </div>

      {error && data && (
        <p role="alert" className="mt-3 text-sm font-semibold text-danger dark:text-danger-bright">
          {`${t.mpLoadError} `}
          <button type="button" onClick={() => void load()} className="underline underline-offset-4">
            {t.retry}
          </button>
        </p>
      )}

      {empty ? (
        <div className="aks-empty mt-4"><p className="aks-empty-sub !mt-0">{t.studioAnalyticsEmpty}</p></div>
      ) : (
        <>
          {/* Editorial number row: inline definition list, no card grid */}
          <dl className="mt-5 flex flex-wrap gap-x-10 gap-y-4 border-y aks-divider py-4">
            {stats.map((stat) => (
              <div key={stat.label}>
                <dt className="aks-stat-label">
                  {stat.label}
                </dt>
                <dd className="aks-stat-num mt-1">
                  {stat.value}
                </dd>
              </div>
            ))}
          </dl>

          <div
            className="mt-5 flex h-28 items-end gap-1 border-b aks-divider"
            role="img"
            aria-label={`${t.studioAnalyticsNewReaders} + ${t.studioAnalyticsUnlocks}`}
          >
            {data.daily.map((day) => {
              const total = day.newReaders + day.unlocks;
              return (
                <div
                  key={day.date}
                  className="group relative flex h-full min-w-0 flex-1 items-end"
                  title={`${day.date}: ${day.newReaders} ${t.studioAnalyticsNewReaders}, ${day.unlocks} ${t.studioAnalyticsUnlocks}, ${day.earningsCoins} ${t.coins}`}
                >
                  <div
                    className="w-full rounded-t-[3px] bg-ice-deep/60 transition group-hover:bg-ice-deep dark:bg-ice/50 dark:group-hover:bg-ice"
                    style={{
                      height: `${Math.max(3, (total / maxDaily) * 100)}%`,
                      minHeight: total > 0 ? 6 : 3,
                    }}
                  />
                </div>
              );
            })}
          </div>

          {hasDailyViews && (
            <>
              <div
                className="mt-5 flex h-20 items-end gap-1 border-b aks-divider"
                role="img"
                aria-label={`${`${t.studioAnalyticsViews} `} + ${t.studioAnalyticsPaywallHits}`}
              >
                {data.daily.map((day) => (
                  <div
                    key={day.date}
                    className="group relative flex h-full min-w-0 flex-1 items-end"
                    title={`${day.date}: ${day.views} ${`${t.studioAnalyticsViews} `}, ${day.paywallHits} ${t.studioAnalyticsPaywallHits}`}
                  >
                    <div
                      className="w-full rounded-t-[3px] bg-ink/10 transition group-hover:bg-ink/15 dark:bg-white/10 dark:group-hover:bg-white/15"
                      style={{
                        height: `${Math.max(3, (day.views / maxDailyViews) * 100)}%`,
                        minHeight: day.views > 0 ? 6 : 3,
                      }}
                    />
                    {day.paywallHits > 0 && (
                      <div
                        aria-hidden="true"
                        className="absolute inset-x-0 bottom-0 rounded-t-[3px] bg-ice-calm dark:bg-ice"
                        style={{
                          height: `${Math.max(6, (day.paywallHits / maxDailyViews) * 100)}%`,
                        }}
                      />
                    )}
                  </div>
                ))}
              </div>
              <p className="aks-meta mt-2 flex flex-wrap gap-x-4 font-semibold">
                <span>
                  <span aria-hidden="true" className="mr-1.5 inline-block h-2.5 w-2.5 rounded-[2px] bg-ink/10 dark:bg-white/10" />
                  {`${t.studioAnalyticsViews} `}
                </span>
                <span>
                  <span aria-hidden="true" className="mr-1.5 inline-block h-2.5 w-2.5 rounded-[2px] bg-ice-calm dark:bg-ice" />
                  {t.studioAnalyticsPaywallHits}
                </span>
              </p>
            </>
          )}

          <p className="aks-meta mt-3 tabular-nums">
            {`${t.studioAnalyticsAllTime}: ${formatCount(data.allTime.readers, lang)} ${t.studioAnalyticsNewReaders.toLowerCase()} · ${formatCount(data.allTime.unlocks, lang)} ${t.studioAnalyticsUnlocks.toLowerCase()} · ${formatCount(data.allTime.earningsCoins, lang)} ${t.coins}`}
            {data.allTime.heldCoins > 0
              ? ` · ${t.studioAnalyticsHeld}: ${formatCount(data.allTime.heldCoins, lang)} ${t.coins}`
              : ""}
          </p>

          {data.novels.length > 0 && (
            <div className="mt-6 overflow-x-auto">
              <h3 className="aks-h3">
                {t.studioAnalyticsPerNovel}
              </h3>
              <p className="aks-meta mt-1">
                {lang === "id"
                  ? "Klik judul untuk melihat funnel bab novel itu di bawah. Total dan grafik di atas tetap gabungan semua karya."
                  : "Click a title to see that novel's chapter funnel below. Totals and charts above stay combined across all works."}
              </p>
              <table className="aks-table mt-2 min-w-[560px] [&_td:first-child]:pl-0 [&_td:last-child]:pr-5 [&_th:first-child]:pl-0 [&_th:last-child]:pr-5">
                <thead>
                  <tr>
                    <th>{t.studioNovelsTitle}</th>
                    <th className="text-right">{t.studioAnalyticsNewReaders}</th>
                    <th className="text-right">{t.studioAnalyticsUnlocks}</th>
                    <th className="text-right">{t.studioAnalyticsEarnings}</th>
                    <th className="text-right">{t.studioAnalyticsComments}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.novels.map((novel) => (
                    <tr
                      key={novel.slug}
                      className={slug === novel.slug ? "bg-ice-soft/60 dark:bg-ice/10" : undefined}
                    >
                      <td>
                        <button
                          type="button"
                          onClick={() => setSlug(novel.slug)}
                          className="font-reader text-[16px] font-semibold text-ink underline-offset-4 hover:text-ice-deep hover:underline dark:text-white dark:hover:text-ice-bright"
                          aria-pressed={slug === novel.slug}
                          aria-label={`${lang === "id" ? "Lihat funnel bab" : "View chapter funnel"}: ${novel.title}`}
                          title={lang === "id" ? "Lihat funnel bab" : "View chapter funnel"}
                        >
                          {novel.title}
                        </button>
                      </td>
                      <td className="text-right tabular-nums">{formatCount(novel.readers, lang)}</td>
                      <td className="text-right tabular-nums">{formatCount(novel.unlocks, lang)}</td>
                      <td className="text-right font-semibold tabular-nums">{formatCount(novel.earningsCoins, lang)}</td>
                      <td className="text-right tabular-nums">{formatCount(novel.comments, lang)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {data.chapters.length > 0 && (
            <div className="mt-6 overflow-x-auto">
              <h3 className="aks-h3">
                {t.studioAnalyticsPerChapter}
                {slug
                  ? ` — ${data.novels.find((n) => n.slug === slug)?.title ?? ""}`
                  : ""}
              </h3>
              <table className="aks-table mt-2 min-w-[640px] [&_td:first-child]:pl-0 [&_td:last-child]:pr-5 [&_th:first-child]:pl-0 [&_th:last-child]:pr-5">
                <thead>
                  <tr>
                    <th>{t.chapter}</th>
                    <th className="text-right">{t.studioAnalyticsReached}</th>
                    <th className="text-right">{t.studioAnalyticsFinished}</th>
                    <th className="text-right">{t.studioAnalyticsDropOff}</th>
                    <th className="text-right">{t.studioAnalyticsUnlocks}</th>
                    <th className="text-right">{t.studioAnalyticsEarnings}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.chapters.map((chapter, index) => {
                    const next = data.chapters[index + 1];
                    const drop =
                      next && chapter.readersReached > 0
                        ? Math.max(
                            0,
                            Math.round(
                              (1 - next.readersReached / chapter.readersReached) *
                                100,
                            ),
                          )
                        : null;
                    return (
                      <tr key={chapter.number}>
                        <td className="max-w-[260px] truncate font-semibold">
                          {`${chapter.number}. ${chapter.title} · ${
                            chapter.isLocked
                              ? `${t.studioAnalyticsLocked} ${chapter.unlockCostCoins} ${t.coins}`
                              : t.studioAnalyticsFree
                          }`}
                        </td>
                        <td className="text-right tabular-nums">{formatCount(chapter.readersReached, lang)}</td>
                        <td className="text-right tabular-nums">{formatCount(chapter.readersFinished, lang)}</td>
                        <td className="text-right tabular-nums">
                          {drop === null ? "—" : `${drop}%`}
                        </td>
                        <td className="text-right tabular-nums">{formatCount(chapter.unlocks, lang)}</td>
                        <td className="text-right font-semibold tabular-nums">{formatCount(chapter.earningsCoins, lang)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </StudioSection>
  );
}
