"use client";

// Detail materi model detail novel (NovelDetailClient): header
// backdrop blur dari cover/infografis itu sendiri, cover utuh
// portrait di kiri, tema/judul/penulis di sampingnya, statistik
// di bar bawah header, tombol Baca Materi, lalu ringkasan +
// klasifikasi (tema/kata kunci) kiri dan Daftar Bagian kanan di
// desktop. Watermark tetap di atas ringkasan; anti-copas global
// dari AntiCopas. Tanpa koin.

import Link from "@/components/LocaleLink";
import { useEffect, useState } from "react";
import { MateriComments } from "@/components/MateriComments";
import { MateriCover } from "@/components/MateriCover";
import { MateriWatermark } from "@/components/MateriWatermark";
import { useAkspenMaterial } from "@/components/useAkspenMaterial";
import { akspenImageUrl } from "@/lib/akspen";
import { MATERI_AUTHOR, materiWordCount } from "@/lib/akspenMateri";
import { formatCompactCount } from "@/lib/compactCount";

const CLASSIFICATION_CHIP =
  "inline-flex min-h-[44px] max-w-full flex-auto items-center justify-center break-words rounded-full px-4 py-2 text-center text-sm font-semibold leading-snug transition";

function BookIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5z" />
      <path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" />
    </svg>
  );
}

function ClockIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

function WordsIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className={className}>
      <path d="M4 6h16M4 12h16M4 18h10" />
    </svg>
  );
}

export function MateriDetailClient({ slug }: { slug: string }) {
  const { materi, blocks, loading, error } = useAkspenMaterial(slug);
  const [backdropFailed, setBackdropFailed] = useState<string | null>(null);

  useEffect(() => {
    if (materi) document.title = `${materi.title} — Materi AKSPEN RUSA`;
  }, [materi]);

  if (loading) {
    return (
      <div className="w-full py-10">
        <p className="text-sm font-semibold text-ink/60 dark:text-white/60">
          Memuat materi…
        </p>
      </div>
    );
  }

  if (!materi) {
    return (
      <div className="aks-empty mx-auto my-16 max-w-lg">
        <h1 className="aks-page-title">Materi tidak ditemukan</h1>
        <p className="aks-page-sub">
          {error || "Materi ini belum bisa dibuka."}
        </p>
        <Link href="/materi" className="aks-btn-primary mt-7">
          ← Semua materi
        </Link>
      </div>
    );
  }

  const hold = materi.status !== "published";
  const totalWords = materiWordCount(blocks);
  const rawBackdrop = materi.image_url
    ? akspenImageUrl(materi.image_url)
    : null;
  const backdropUrl =
    rawBackdrop && rawBackdrop !== backdropFailed ? rawBackdrop : null;

  const stats: { label: string; value: string; icon?: React.ReactNode }[] = [
    {
      label: "Level",
      value: materi.level || "—",
      icon: <BookIcon className="h-5 w-5 shrink-0 text-ice-bright" />,
    },
    {
      label: "Kata",
      value: hold ? "—" : formatCompactCount(totalWords),
      icon: <WordsIcon className="h-5 w-5 shrink-0 text-ice-bright" />,
    },
    {
      label: "Durasi",
      value: materi.duration || "—",
      icon: <ClockIcon className="h-5 w-5 shrink-0 text-ice-bright" />,
    },
    { label: "Status", value: hold ? "Segera" : "Terbit" },
  ];

  const renderActions = (onDark: boolean) => (
    <div className="min-w-0">
      {hold || blocks.length === 0 ? (
        <p
          role="status"
          className={`mt-5 border-t pt-5 font-reader text-[17px] italic ${
            onDark
              ? "border-white/15 text-white/75"
              : "border-ink/10 text-ink/65 dark:border-white/10 dark:text-white/65"
          }`}
        >
          {hold
            ? "Materi ini masih disiapkan admin dan belum terbit."
            : "Admin belum menerbitkan isi materi ini."}
        </p>
      ) : (
        <div className="mt-5 flex w-full items-stretch gap-2 sm:mt-6 sm:gap-2.5">
          <Link
            href={`/materi/${materi.slug}/baca`}
            className="aks-btn-primary flex h-[52px] w-full min-w-0 items-center justify-center whitespace-nowrap px-2 text-sm sm:px-6 sm:text-[16px]"
          >
            Baca Materi
            <span aria-hidden="true" className="hidden min-[400px]:inline">
              {" →"}
            </span>
          </Link>
        </div>
      )}
    </div>
  );

  return (
    <div className="w-full py-6 sm:py-10">
      <Link
        href="/materi"
        className="aks-btn-ghost aks-btn-sm -ml-3 mb-4 inline-flex"
      >
        ← Semua materi
      </Link>

      {/* Header ala detail novel: latar cover/infografis diblur +
          digelapkan (tanpa infografis: navy solid), cover utuh
          portrait di kiri, tema/judul/penulis di sampingnya. */}
      <section className="relative text-white">
        <div
          aria-hidden="true"
          className={`absolute inset-0 overflow-hidden rounded-2xl ${
            backdropUrl ? "bg-graphite" : "bg-navy"
          }`}
        >
          {backdropUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={backdropUrl}
              alt=""
              draggable={false}
              className="absolute inset-0 h-full w-full scale-125 object-cover blur-2xl"
              onError={() => setBackdropFailed(backdropUrl)}
            />
          )}
          <div className="absolute inset-0 bg-graphite/65" />
        </div>
        <div className="relative px-4 py-5 sm:px-6 sm:py-6 lg:px-8 lg:py-9">
          <div className="flex items-end gap-4 sm:gap-6 lg:items-start lg:gap-10">
            {/* Cover utuh: fit contain, infografis tidak kepotong. */}
            <div className="relative w-[118px] shrink-0 min-[360px]:w-[126px] min-[400px]:w-[132px] sm:w-[160px] lg:w-[240px]">
              <MateriCover
                materi={materi}
                fit="contain"
                className="aspect-[2/3] w-full"
              />
            </div>
            <div className="min-w-0 flex-1 pb-0.5">
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ice-bright sm:text-xs">
                {materi.theme}
              </p>
              <h1 className="mt-1.5 break-words font-reader text-[24px] font-bold leading-[1.15] tracking-[-0.01em] text-balance min-[400px]:text-[28px] sm:text-[40px] lg:text-[48px]">
                {materi.title}
              </h1>
              <p className="mt-2 min-w-0 break-words text-[14px] text-white/80 sm:text-[15px]">
                {"oleh "}
                <span className="font-semibold text-white">
                  {MATERI_AUTHOR}
                </span>
              </p>
              {/* Pill level di samping blok judul, posisi pill
                  rating di detail novel. */}
              {materi.level && (
                <span className="mt-3 inline-flex items-center rounded-full bg-ice-calm px-2.5 py-1 text-[13px] font-bold leading-none text-white">
                  {materi.level}
                </span>
              )}
              <div className="mt-8 hidden lg:block">{renderActions(true)}</div>
            </div>
          </div>
          {/* Statistik di bar bawah panel header, rata halaman. */}
          <dl className="mt-4 grid w-full grid-cols-4 gap-2 border-t border-white/15 pt-4 sm:gap-3">
            {stats.map((stat) => (
              <div key={stat.label} className="min-w-0 text-center">
                <dt className="text-[11px] font-bold uppercase tracking-[0.06em] text-white/60">
                  {stat.label}
                </dt>
                <dd className="mt-0.5 flex h-[26px] items-center justify-center gap-1.5 break-words text-[14px] font-bold leading-none tabular-nums min-[400px]:text-[15px] sm:text-[17px]">
                  {stat.icon}
                  {stat.value}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* HP: tombol di bawah header rata halaman. */}
      <section className="border-b border-ink/15 pb-8 text-ink dark:border-white/15 dark:text-white lg:hidden">
        {renderActions(false)}
      </section>

      <div className="mx-auto max-w-3xl">
        <div className="relative min-w-0">
          <MateriWatermark />
          <div className="relative">
            {materi.summary.trim() !== "" && (
              <section aria-label="Ringkasan" className="mt-10 max-w-3xl">
                <h2 className="aks-section-title">Ringkasan</h2>
                <p className="mt-3 font-reader text-[18px] leading-[1.8] text-ink/90 dark:text-white/90">
                  {materi.summary}
                </p>
              </section>
            )}

            {backdropUrl && (
              <section aria-label="Infografis" className="mt-10">
                <h2 className="aks-section-title">Infografis</h2>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={backdropUrl}
                  alt={`Infografis ${materi.title}`}
                  draggable={false}
                  className="mt-4 w-full rounded-lg border border-ink/10 dark:border-white/10"
                />
              </section>
            )}

            <section aria-label="Klasifikasi" className="mt-12 min-w-0 lg:mt-10">
              <h2 className="aks-section-title">Klasifikasi</h2>
              <div className="mt-4 flex w-full flex-wrap gap-2">
                <Link
                  href={`/materi?tema=${encodeURIComponent(materi.theme)}`}
                  className={`${CLASSIFICATION_CHIP} bg-ice text-white hover:bg-ice-deep`}
                >
                  {materi.theme}
                </Link>
                {materi.level && (
                  <span
                    className={`${CLASSIFICATION_CHIP} bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright`}
                  >
                    {materi.level}
                  </span>
                )}
                <span
                  className={`${CLASSIFICATION_CHIP} bg-ink/[0.06] text-ink/80 dark:bg-white/[0.08] dark:text-white/80`}
                >
                  {hold ? "Segera" : "Terbit"}
                </span>
                {materi.keywords.map((keyword) => (
                  <Link
                    key={keyword}
                    href={`/materi?q=${encodeURIComponent(keyword)}`}
                    className={`${CLASSIFICATION_CHIP} bg-ink/[0.06] text-ink/80 hover:bg-ice-soft hover:text-ice-deep dark:bg-white/[0.08] dark:text-white/80 dark:hover:bg-ice/15 dark:hover:text-ice-bright`}
                  >
                    {keyword}
                  </Link>
                ))}
              </div>
            </section>

            {!hold && <MateriComments slug={materi.slug} />}
          </div>
        </div>

      </div>
    </div>
  );
}
