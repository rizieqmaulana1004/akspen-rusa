"use client";

// Kartu Beranda yang sama untuk SEMUA role Studio (Rizieq,
// 2026-12-24): cover + label LANJUTKAN ... + judul + meta +
// tombol Lanjut, di bawahnya 3 kotak statistik. Penulis:
// Lanjutkan Menulis, Total Pembaca/Like/Koin. Kreator lain:
// Lanjutkan Pekerjaan Terakhir, Total Kontrak/Rating
// Pekerjaan/Koin. Satu komponen supaya tidak beda-beda lagi.
import { NovelCover } from "./NovelCover";
import { PendingLink } from "./PendingLink";

export interface StudioContinueStat {
  value: string;
  label: string;
}

export function StudioContinueCard({
  label,
  title,
  meta,
  coverUrl,
  actionLabel,
  href,
  onAction,
  stats,
}: {
  label: string;
  title: string;
  meta: string;
  coverUrl?: string | null;
  actionLabel: string;
  href?: string;
  onAction?: () => void;
  stats: [StudioContinueStat, StudioContinueStat, StudioContinueStat];
}) {
  const actionClass =
    "aks-btn-primary min-h-[44px] shrink-0 justify-center rounded-full px-5 text-center";
  return (
    <>
      <div className="mt-6 flex min-w-0 items-center gap-3 rounded-2xl border border-ink/10 bg-white p-3.5 shadow-card dark:border-white/10 dark:bg-graphite-surface sm:mt-8">
        <span className="w-[46px] shrink-0 overflow-hidden rounded-lg">
          <NovelCover
            title={title}
            coverUrl={coverUrl ?? null}
            coverTone=""
            bare
            compact
            className="aspect-[2/3] w-full"
          />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[11px] font-extrabold uppercase tracking-[0.1em] text-ice-deep dark:text-ice-bright">
            {label}
          </span>
          <span className="block truncate font-bold text-ink dark:text-white">
            {title}
          </span>
          <span className="aks-meta block truncate">{meta}</span>
        </span>
        {href ? (
          <PendingLink href={href} className={actionClass}>
            {actionLabel}
          </PendingLink>
        ) : (
          <button type="button" onClick={onAction} className={actionClass}>
            {actionLabel}
          </button>
        )}
      </div>
      <div className="mt-4 grid grid-cols-3 gap-3 text-center">
        {stats.map((stat) => (
          <div
            key={stat.label}
            className="rounded-2xl border border-ink/10 bg-white px-2 py-3 shadow-card dark:border-white/10 dark:bg-graphite-surface"
          >
            <div className="truncate text-lg font-extrabold tabular-nums text-ink dark:text-white">
              {stat.value}
            </div>
            <div className="aks-meta truncate">{stat.label}</div>
          </div>
        ))}
      </div>
    </>
  );
}
