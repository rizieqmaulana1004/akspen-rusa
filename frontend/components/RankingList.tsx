"use client";

// Ranking design (Rizieq, 2026-12-20): variant A rows on Beranda
// (framed hairline + soft shadow, gold/silver/bronze numerals),
// variant B podium for contest/event ranking pages (2-1-3 covers,
// 1 centre larger, 4-10 compact rows below). Reusable for genre /
// theme / contest sections: pass novels in rank order plus the
// honest metric that produced the order.

import Link from "@/components/LocaleLink";
import { NovelCover } from "@/components/NovelCover";
import { formatCount, genreLabel, useI18n } from "@/lib/i18n";
import type { Novel } from "@/lib/mock";

export interface RankingMetric {
  value: number;
  /** Pre-formatted value (e.g. a 1-decimal rating "5,0"); falls
   *  back to the compact count format. */
  display?: string;
  /** Honest label for the metric, e.g. readersLabel. */
  label: string;
}

const RANK_COLORS: Record<number, string> = {
  1: "text-[#d99a00] dark:text-[#f5b301]",
  2: "text-[#8b98a5] dark:text-[#c3ccd4]",
  3: "text-[#b06a35] dark:text-[#d99a63]",
};

function rankColor(rank: number): string {
  return RANK_COLORS[rank] ?? "text-ink/30 dark:text-white/30";
}

/** Default metric: readers, the popularity order behind Peringkat. */
function defaultMetric(novel: Novel, label: string): RankingMetric {
  return { value: novel.readsCount, label };
}

export function RankingRow({
  novel,
  rank,
  metric,
}: {
  novel: Novel;
  rank: number;
  metric?: RankingMetric;
}) {
  const { t, lang } = useI18n();
  const m = metric ?? defaultMetric(novel, t.readersLabel);
  return (
    <Link
      href={`/novel/${novel.id}`}
      aria-label={`#${rank} ${novel.title} — ${t.viewDetail}`}
      className="group flex w-full items-center gap-3 rounded-2xl border border-ink/10 bg-white px-3.5 py-2.5 text-left shadow-[0_6px_18px_rgba(15,44,66,0.08)] transition hover:border-ice/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ice dark:border-white/10 dark:bg-graphite dark:shadow-none sm:gap-4 sm:px-4"
    >
      <span
        aria-hidden="true"
        className={`w-7 shrink-0 text-center font-reader text-[24px] font-bold tabular-nums leading-none ${rankColor(rank)}`}
      >
        {rank}
      </span>
      <NovelCover
        title={novel.title}
        author={novel.author.displayName}
        genre={genreLabel(t, novel.genre)}
        coverUrl={novel.coverUrl}
        coverTone={novel.coverTone}
        bare
        compact
        alt=""
        className="aspect-[2/3] w-11 shrink-0 rounded-md"
      />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 break-words font-reader text-[16px] font-semibold leading-snug text-ink transition group-hover:text-ice-deep dark:text-white dark:group-hover:text-ice-bright">
          {novel.title}
        </span>
        <span className="aks-meta mt-0.5 block truncate">
          {`${novel.author.displayName} · ${genreLabel(t, novel.genre)}`}
        </span>
      </span>
      <span className="shrink-0 text-right">
        <span className="block text-sm font-bold tabular-nums text-ink dark:text-white">
          {m.display ?? formatCount(m.value, lang)}
        </span>
        <span className="aks-meta block">{m.label}</span>
      </span>
    </Link>
  );
}

function PodiumSlot({
  novel,
  rank,
  metric,
}: {
  novel: Novel;
  rank: number;
  metric?: RankingMetric;
}) {
  const { t, lang } = useI18n();
  const m = metric ?? defaultMetric(novel, t.readersLabel);
  const first = rank === 1;
  return (
    <Link
      href={`/novel/${novel.id}`}
      aria-label={`#${rank} ${novel.title} — ${t.viewDetail}`}
      className="group w-1/3 min-w-0 max-w-[13.5rem] shrink-0 rounded-2xl text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ice"
    >
      <span
        className={`relative block overflow-hidden rounded-2xl border border-ink/10 shadow-[0_8px_22px_rgba(15,44,66,0.12)] dark:border-white/10 dark:shadow-none ${
          first ? "" : "mt-6 sm:mt-8"
        }`}
      >
        <NovelCover
          title={novel.title}
          author={novel.author.displayName}
          genre={genreLabel(t, novel.genre)}
          coverUrl={novel.coverUrl}
          coverTone={novel.coverTone}
          bare
          alt=""
          className="aspect-[2/3] w-full"
        />
        <span
          aria-hidden="true"
          className={`absolute left-2 top-2 rounded-full px-2.5 py-0.5 text-xs font-extrabold ${
            rank === 1
              ? "bg-[#f5b301] text-[#3a2a00]"
              : rank === 2
                ? "bg-[#d7dde3] text-[#33404c]"
                : "bg-[#c47b4a] text-white"
          }`}
        >
          #{rank}
        </span>
      </span>
      <span
        aria-hidden="true"
        className={`mt-2 block font-reader font-bold tabular-nums leading-none ${rankColor(rank)} ${
          first ? "text-[28px]" : "text-[22px]"
        }`}
      >
        {rank}
      </span>
      <span className="mt-1.5 line-clamp-2 break-words font-reader text-[15px] font-semibold leading-snug text-ink transition group-hover:text-ice-deep dark:text-white dark:group-hover:text-ice-bright">
        {novel.title}
      </span>
      <span className="aks-meta mt-0.5 block truncate">
        {novel.author.displayName}
      </span>
      <span className="aks-meta block tabular-nums">
        {`${m.display ?? formatCount(m.value, lang)} ${m.label.toLowerCase()}`}
      </span>
    </Link>
  );
}

/** Podium 2-1-3 + compact rows 4-10. Ready for contest/event,
 *  genre, and theme ranking pages; novels must be in rank order. */
export function RankingPodium({
  novels,
  metricFor,
}: {
  novels: Novel[];
  metricFor?: (novel: Novel, rank: number) => RankingMetric;
}) {
  const top = novels.slice(0, 10);
  if (top.length === 0) return null;
  const podiumOrder = [top[1], top[0], top[2]].filter(Boolean);
  const podiumRanks = [2, 1, 3].filter((r) => top[r - 1]);
  const rest = top.slice(3);
  return (
    <div>
      <div className="mx-auto flex max-w-2xl items-start justify-center gap-3 sm:gap-5">
        {podiumOrder.map((novel, i) => (
          <PodiumSlot
            key={novel.id}
            novel={novel}
            rank={podiumRanks[i]}
            metric={metricFor?.(novel, podiumRanks[i])}
          />
        ))}
      </div>
      {rest.length > 0 && (
        <ol className="mx-auto mt-6 grid max-w-3xl gap-2.5">
          {rest.map((novel, i) => (
            <li key={novel.id}>
              <RankingRow
                novel={novel}
                rank={i + 4}
                metric={metricFor?.(novel, i + 4)}
              />
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
