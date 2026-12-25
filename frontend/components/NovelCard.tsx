"use client";

// Novel card (Rizieq 2026-12-20): framed card — hairline border
// + soft shadow, rounded corners, cover on top (18+ top-left
// when adult, rating pill top-right, rank pill bottom-left only
// in ranked sections, status pill bottom-right), then inside
// the frame the title (max 2 lines), author · genre, and likes
// left / readers right. Chapter count is not shown. Clicking
// the card opens the novel detail page. No gradients, no
// quick view.

import Link from "@/components/LocaleLink";
import type { ReactNode } from "react";
import { HeartIcon, formatLikeRating } from "@/components/LikeButton";
import { NovelCover } from "@/components/NovelCover";
import { formatCount, formatDecimal, genreLabel, useI18n } from "@/lib/i18n";
import { isAdultNovel, type Novel } from "@/lib/mock";

function StarIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className={className}>
      <path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z" />
    </svg>
  );
}

function EyeIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-4 w-4 shrink-0"
    >
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

/** Rank pill colours: gold / silver / bronze, then dark. */
function rankBadgeClass(rank: number): string {
  if (rank === 1) return "bg-[#f5b301] text-[#3a2a00]";
  if (rank === 2) return "bg-[#d7dde3] text-[#2b343b]";
  if (rank === 3) return "bg-[#c47b4a] text-white";
  return "bg-black/60 text-white backdrop-blur-sm";
}

export function NovelCard({
  novel,
  rank,
  footer,
}: {
  novel: Novel;
  rank?: number;
  /** Optional extra under the card (e.g. library last-read line). */
  footer?: ReactNode;
}) {
  const { t, lang } = useI18n();
  const adult = isAdultNovel(novel);
  // Rating always shows (Maulana 2026-12-16): a novel with no
  // likes yet reads 0,0 top-right instead of vanishing.
  const rating = formatLikeRating(novel, lang) ?? formatDecimal(0, lang);
  const statusLabel =
    novel.status === "completed"
      ? t.completed
      : novel.status === "hiatus"
        ? t.hiatus
        : t.ongoing;
  return (
    <article className="aks-novel-card group flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border border-ink/10 bg-white shadow-card dark:border-white/10 dark:bg-graphite-surface">
      <Link
        href={`/novel/${novel.id}`}
        aria-label={`${novel.title}${adult ? " (18+)" : ""}${rank !== undefined ? `, #${rank}` : ""}, ${statusLabel}, ${t.ratingLabel} ${rating}, ${formatCount(novel.readsCount, lang)} ${t.readersLabel}, ${formatCount(novel.likesCount, lang)} ${t.likesLabel} — ${t.viewDetail}`}
        className="flex w-full flex-1 flex-col text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ice"
      >
        <span className="relative block overflow-hidden">
          <NovelCover
            title={novel.title}
            author={novel.author.displayName}
            genre={genreLabel(t, novel.genre)}
            coverUrl={novel.coverUrl}
            coverTone={novel.coverTone}
            bare
            card
            reserveTopLeft={adult}
            reserveTopRight
            alt=""
            className="aks-novel-cover aspect-[2/3] w-full"
          />
          {/* Badges clipped to the cover shape: 18+ top-left
              (adult only), rating top-right, rank bottom-left
              (ranked sections only), status bottom-right. */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 overflow-hidden"
          >
            {(novel.fanficOf || novel.fanficLicenseEnabled) && (
              <span
                className={`aks-badge absolute left-2 max-w-[calc(100%-1rem)] truncate bg-ice text-navy-deeper ${
                  adult ? "top-11" : "top-2"
                }`}
              >
                {novel.fanficOf ? t.fanficBadge : t.fanficLicensedBadge}
              </span>
            )}
            {/* 18+: top-left badge, adult novels only (under the
                rank badge in rankings). */}
            {adult && (
              <span className="absolute left-2 top-2 rounded-full bg-danger px-2 py-1 text-[11px] font-bold leading-none text-white">
                18+
              </span>
            )}
            {/* Rating: top-right pill, blue ice background,
                always incl. 0,0. */}
            <span className="absolute right-2 top-2 flex items-center gap-1 rounded-full bg-ice-calm px-2 py-1 text-[11px] font-bold leading-none tabular-nums text-white">
              <StarIcon className="h-3 w-3 shrink-0 text-warning-bright" />
              {rating}
            </span>
          </span>
          {/* Rank: bottom-left pill, ranked sections only
              (Populer, Peringkat, genre/tema/kontes). */}
          {rank !== undefined && (
            <span
              aria-hidden="true"
              className={`absolute bottom-2 left-2 rounded-full px-2 py-1 text-[11px] font-extrabold leading-none tabular-nums ${rankBadgeClass(rank)}`}
            >
              {`#${rank}`}
            </span>
          )}
          {/* Status: bottom-right pill — Tamat dark translucent,
              Berlanjut ice blue, Hiatus dark translucent. */}
          <span
            aria-hidden="true"
            className={`absolute bottom-2 right-2 rounded-full px-2 py-1 text-[11px] font-bold leading-none text-white ${
              novel.status === "ongoing"
                ? "bg-ice-calm"
                : "bg-black/60 backdrop-blur-sm"
            }`}
          >
            {statusLabel}
          </span>
        </span>
        {/* Below the cover: title (fixed 2-line zone so meta rows
            align across a shelf), small author · genre line, then
            likes left / readers right in the same model. */}
        <span className="flex flex-1 flex-col px-3 pb-3 pt-2.5">
          <span className="line-clamp-2 min-h-[2.625rem] break-words text-[15px] font-semibold leading-snug text-ink dark:text-white">
            {novel.title}
          </span>
          <span className="mt-0.5 block truncate text-[12px] leading-snug text-ink/55 dark:text-white/55">
            {novel.author.displayName} · {genreLabel(t, novel.genre)}
          </span>
          <span className="mt-auto flex items-center justify-between gap-2 pt-1.5 text-[13px] tabular-nums text-ink/60 dark:text-white/60">
            <span className="flex items-center gap-1.5">
              <HeartIcon filled className="h-4 w-4 shrink-0 text-danger" />
              {formatCount(novel.likesCount, lang)}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="text-ice-deep dark:text-ice">
                <EyeIcon />
              </span>
              {formatCount(novel.readsCount, lang)}
            </span>
          </span>
        </span>
      </Link>
      {footer && <div className="px-3 pb-3">{footer}</div>}
    </article>
  );
}
