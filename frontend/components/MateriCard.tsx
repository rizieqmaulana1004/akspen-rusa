"use client";

// Kartu materi model kartu novel (NovelCard): bingkai hairline +
// bayangan lembut, cover 2:3 di atas (pill level kanan atas,
// pill status Terbit/Segera kanan bawah), lalu di dalam bingkai
// judul maks 2 baris, penulis · tema, dan durasi kiri / kata
// kunci kanan. Klik kartu membuka detail materi. Tanpa koin,
// tanpa quick view.

import Link from "@/components/LocaleLink";
import { MateriCover } from "@/components/MateriCover";
import type { AkspenMaterial } from "@/lib/akspen";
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

export function MateriCard({ materi }: { materi: AkspenMaterial }) {
  const hold = materi.status === "hold";
  const statusLabel = hold ? "Segera" : "Terbit";
  return (
    <article className="aks-novel-card group flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border border-ink/10 bg-white shadow-card dark:border-white/10 dark:bg-graphite-surface">
      <Link
        href={`/materi/${materi.slug}`}
        aria-label={`${materi.title}, ${materi.theme}, ${materi.level}${materi.duration ? `, ${materi.duration}` : ""}, ${statusLabel} — Lihat Detail`}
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
              <span className="absolute right-2 top-2 rounded-full bg-ice-calm px-2 py-1 text-[11px] font-bold leading-none text-white">
                {materi.level}
              </span>
            )}
          </span>
          {/* Status: pill kanan bawah, posisi pill status novel. */}
          <span
            aria-hidden="true"
            className={`absolute bottom-2 right-2 rounded-full px-2 py-1 text-[11px] font-bold leading-none text-white ${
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
            {MATERI_AUTHOR} · {materi.theme}
          </span>
          <span className="mt-auto flex items-center justify-between gap-2 pt-1.5 text-[13px] tabular-nums text-ink/60 dark:text-white/60">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="text-ice-deep dark:text-ice">
                <ClockIcon />
              </span>
              <span className="truncate">{materi.duration || "—"}</span>
            </span>
            <span className="shrink-0 truncate">
              {hold ? "Masih disiapkan" : "Baca materi"}
            </span>
          </span>
        </span>
      </Link>
    </article>
  );
}
