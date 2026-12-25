"use client";

// Kartu materi model kartu novel (NovelCard): bingkai hairline +
// bayangan lembut, cover 2:3 di atas (pill level kanan atas,
// pill status Terbit/Segera kanan bawah), lalu di dalam bingkai
// judul maks 2 baris, penulis · tema, dan baris statistik
// durasi kiri / tipe materi kanan (Kepenulisan, Bahasa, … dari
// tipe dinamis admin; materi lama yang belum bertipe jatuh ke
// temanya). Tanpa like/view, tanpa koin, tanpa quick view.
// Klik kartu membuka detail materi.

import Link from "@/components/LocaleLink";
import { MateriCover } from "@/components/MateriCover";
import { materiTypeLabel, type AkspenMaterial } from "@/lib/akspen";
import { MATERI_AUTHOR } from "@/lib/akspenMateri";

function ClockIcon() {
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
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

function TagIcon() {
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
      <path d="M12.6 2.9 21.1 11.4a2 2 0 0 1 0 2.8l-6.7 6.7a2 2 0 0 1-2.8 0L3.1 12.4A2 2 0 0 1 2.5 11V4.5a2 2 0 0 1 2-2h6.5a2 2 0 0 1 1.6.4Z" />
      <circle cx="7.5" cy="7.5" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function MateriCard({ materi }: { materi: AkspenMaterial }) {
  const hold = materi.status === "hold";
  const statusLabel = hold ? "Segera" : "Terbit";
  // Tipe dinamis dari admin; materi yang belum bertipe memakai
  // temanya supaya baris statistik tidak kosong.
  const typeLabel = materiTypeLabel(materi) || materi.theme;
  const metaLine =
    materi.theme && materi.theme !== typeLabel
      ? `${MATERI_AUTHOR} · ${materi.theme}`
      : MATERI_AUTHOR;
  return (
    <article className="aks-novel-card group flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border border-ink/10 bg-white shadow-card dark:border-white/10 dark:bg-graphite-surface">
      <Link
        href={`/materi/${materi.slug}`}
        aria-label={`${materi.title}, tipe ${typeLabel}, ${materi.theme}, ${materi.level}${materi.duration ? `, durasi ${materi.duration}` : ""}, ${statusLabel} — Lihat Detail`}
        className="flex w-full flex-1 flex-col text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ice"
      >
        <span className="relative block overflow-hidden">
          <MateriCover
            materi={materi}
            alt=""
            className="aks-novel-cover aspect-[2/3] w-full"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 overflow-hidden"
          >
            {/* Level: pill kanan atas, posisi pill rating novel. */}
            {materi.level && (
              <span className="absolute right-2 top-2 max-w-[calc(100%-1rem)] truncate rounded-full bg-ice-calm px-2 py-1 text-[11px] font-bold leading-none text-white">
                {materi.level}
              </span>
            )}
          </span>
          {/* Status: pill kanan bawah, posisi pill status novel. */}
          <span
            aria-hidden="true"
            className={`absolute bottom-2 right-2 max-w-[calc(100%-1rem)] truncate rounded-full px-2 py-1 text-[11px] font-bold leading-none text-white ${
              hold ? "bg-black/60 backdrop-blur-sm" : "bg-ice-calm"
            }`}
          >
            {statusLabel}
          </span>
        </span>
        <span className="flex flex-1 flex-col px-3 pb-3 pt-2.5">
          <span className="line-clamp-2 min-h-[2.625rem] break-words text-[15px] font-semibold leading-snug text-ink dark:text-white">
            {materi.title}
          </span>
          <span className="mt-0.5 block truncate text-[12px] leading-snug text-ink/55 dark:text-white/55">
            {metaLine}
          </span>
          {/* Statistik materi, posisi like/view kartu novel:
              durasi kiri, tipe materi kanan. */}
          <span className="mt-auto flex items-center justify-between gap-2 pt-1.5 text-[13px] tabular-nums text-ink/60 dark:text-white/60">
            <span className="flex min-w-0 max-w-[48%] items-center gap-1.5">
              <span className="shrink-0 text-ice-deep dark:text-ice">
                <ClockIcon />
              </span>
              <span className="truncate">{materi.duration || "—"}</span>
            </span>
            <span className="flex min-w-0 max-w-[52%] items-center gap-1.5">
              <span className="shrink-0 text-ice-deep dark:text-ice">
                <TagIcon />
              </span>
              <span className="truncate">{typeLabel}</span>
            </span>
          </span>
        </span>
      </Link>
    </article>
  );
}
