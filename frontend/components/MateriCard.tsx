"use client";

// Kartu materi model kartu novel (NovelCard): bingkai hairline +
// bayangan lembut, cover 2:3 di atas (pill level kanan atas),
// lalu di dalam bingkai
// judul maks 2 baris, penulis · tema, dan baris statistik
// durasi kiri / tipe materi kanan (Kepenulisan, Bahasa, … dari
// tipe dinamis admin; materi lama yang belum bertipe jatuh ke
// temanya). Tanpa like/view, tanpa koin, tanpa quick view.
// Klik kartu membuka detail materi.

import Link from "@/components/LocaleLink";
import { MateriCover } from "@/components/MateriCover";
import { materiTypeLabel, type AkspenMaterial } from "@/lib/akspen";
import { MATERI_AUTHOR, materiBodyWordCount, materiDurationLabel } from "@/lib/akspenMateri";
import { useMateriWordCount } from "@/components/useMateriWordCount";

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
  // Tipe dinamis dari admin; materi yang belum bertipe memakai
  // temanya supaya baris statistik tidak kosong.
  const typeLabel = materiTypeLabel(materi) || materi.theme.trim() || "Materi";
  const metaLine =
    materi.theme.trim() && materi.theme.trim() !== typeLabel
      ? `${MATERI_AUTHOR} · ${materi.theme.trim()}`
      : MATERI_AUTHOR;
  // Durasi dari isi, sama dengan detail/baca: body bila ada,
  // word_count daftar bila backend mengirimnya, selain itu
  // detail diambil saat kartu mendekati layar (hook).
  const bodyWords = materiBodyWordCount(materi.body);
  const { words: isiWords, ref: cardRef } = useMateriWordCount(
    materi.slug,
    bodyWords > 0 ? bodyWords : materi.word_count,
  );
  const duration = materiDurationLabel(isiWords, materi.duration);
  const ariaLabel = [
    materi.title.trim() || "Materi AKSPEN RUSA",
    `tipe ${typeLabel}`,
    materi.theme.trim(),
    materi.level.trim(),
    duration ? `durasi ${duration}` : "",
    materi.completed_by_me ? "sudah selesai dipelajari" : "",
    "Lihat Detail",
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <article ref={cardRef} className="aks-novel-card group flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border border-ink/10 bg-white shadow-card dark:border-white/10 dark:bg-graphite-surface">
      <Link
        href={`/materi/${materi.slug}`}
        aria-label={ariaLabel}
        className="flex w-full flex-1 flex-col text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ice"
      >
        <span className="relative block overflow-hidden">
          <MateriCover
            materi={materi}
            alt=""
            className="aks-novel-cover aspect-[2/3] w-full"
          />
          {materi.completed_by_me ? (
            <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-ice-calm px-2 py-1 text-[11px] font-bold leading-none text-white shadow-lift">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3 shrink-0">
                <path d="m5 13 4 4L19 7" />
              </svg>
              Selesai
            </span>
          ) : null}
        </span>
        <span className="flex flex-1 flex-col px-3 pb-3 pt-2.5">
          <span className="line-clamp-3 min-h-[2.625rem] break-words text-[15px] font-semibold leading-snug text-ink dark:text-white">
            {materi.title}
          </span>
          {/* Metadata tidak dipotong ellipsis: penulis · tema
              turun baris seutuhnya, durasi/tipe membungkus di
              kolomnya masing-masing. Kartu HP sempit sebelumnya
              memotong ketiganya. */}
          <span className="mt-0.5 block break-words text-[12px] leading-snug text-ink/70 dark:text-white/65">
            {metaLine}
          </span>
          {/* Statistik materi, posisi like/view kartu novel:
              durasi kiri, tipe materi kanan. */}
          {/* Durasi dan tipe bertumpuk selebar kartu: berdampingan
              di kartu HP sempit membuat kata terbelah di tengah. */}
          <span className="mt-auto flex flex-col items-start gap-1 pt-1.5 text-[13px] tabular-nums text-ink/70 dark:text-white/65">
            <span className="flex min-w-0 items-start gap-1.5">
              <span className="mt-px shrink-0 text-ice-deep dark:text-ice">
                <ClockIcon />
              </span>
              <span className="min-w-0 break-words">{duration || "—"}</span>
            </span>
            <span className="flex min-w-0 items-start gap-1.5">
              <span className="mt-px shrink-0 text-ice-deep dark:text-ice">
                <TagIcon />
              </span>
              <span className="min-w-0 break-words">
                {materi.level.trim() && materi.level.trim() !== typeLabel
                  ? `${typeLabel} · ${materi.level.trim()}`
                  : typeLabel}
              </span>
            </span>
          </span>
        </span>
      </Link>
    </article>
  );
}
