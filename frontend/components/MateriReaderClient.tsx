"use client";

// Reader materi model reader novel (ReaderClient): tanpa header
// atas sendiri, judul bagian di tengah, kolom baca Newsreader
// ber-watermark, garis progres tipis di tepi paling bawah, dan
// bar melayang pill ikon (Daftar Bagian, Aa ukuran huruf, ke
// Detail Materi) + tombol Bagian Berikutnya yang tenggelam saat
// scroll turun dan muncul saat scroll naik. Anti-copas global
// dari AntiCopas (kecuali /admin); paragraf dirender dengan
// FormattedParagraph obfuscate seperti bab novel.

import Link from "@/components/LocaleLink";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LogoMark } from "@/components/Logo";
import { MateriWatermark } from "@/components/MateriWatermark";
import { useAkspenMaterial } from "@/components/useAkspenMaterial";
import { useStudioHost } from "@/components/useStudioHost";
import { akspenImageUrl } from "@/lib/akspen";
import { MATERI_AUTHOR, formatBagianTitle } from "@/lib/akspenMateri";
import { formatCompactCount } from "@/lib/compactCount";
import { FormattedParagraph } from "@/lib/formatChapter";

const FONT_SCALES = [0.92, 1, 1.1, 1.22];

export function MateriReaderClient({
  slug,
  number,
}: {
  slug: string;
  number: number;
}) {
  const { materi, sections, loading, error } = useAkspenMaterial(slug);
  const router = useRouter();
  const { href: localizedHref } = useStudioHost();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [fontStep, setFontStep] = useState(1);
  const [scrollPercent, setScrollPercent] = useState(0);
  const [barVisible, setBarVisible] = useState(true);
  const lastYRef = useRef(0);

  const section = sections.find((s) => s.number === number) ?? null;
  const nextSection = sections.find((s) => s.number === number + 1) ?? null;

  useEffect(() => {
    if (materi && section) {
      document.title = `${formatBagianTitle(section)} — ${materi.title} · AKSPEN RUSA`;
    }
  }, [materi, section]);

  // Progres baca + bar tenggelam/muncul, pola reader novel.
  useEffect(() => {
    lastYRef.current = window.scrollY;
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        const y = window.scrollY;
        const max = document.documentElement.scrollHeight - window.innerHeight;
        setScrollPercent(
          max > 0 ? Math.min(100, Math.max(0, Math.round((y / max) * 100))) : 100,
        );
        const delta = y - lastYRef.current;
        if (y < 80) setBarVisible(true);
        else if (delta > 8) setBarVisible(false);
        else if (delta < -8) setBarVisible(true);
        if (Math.abs(delta) > 8) lastYRef.current = y;
      });
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [section?.number]);

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-2xl py-16">
        <p className="text-center text-sm font-semibold text-ink/60 dark:text-white/60">
          Memuat materi…
        </p>
      </div>
    );
  }

  if (!materi || materi.status !== "published" || !section) {
    return (
      <div className="aks-empty mx-auto my-16 max-w-lg">
        <h1 className="aks-page-title">
          {!materi
            ? "Materi tidak ditemukan"
            : materi.status !== "published"
              ? "Materi masih disiapkan"
              : "Bagian tidak ditemukan"}
        </h1>
        <p className="aks-page-sub">
          {!materi
            ? error || "Materi ini belum bisa dibuka."
            : materi.status !== "published"
              ? "Materi ini belum terbit. Kembali lagi nanti ya."
              : "Bagian ini tidak ada di materi tersebut."}
        </p>
        <Link
          href={materi ? `/materi/${materi.slug}` : "/materi"}
          className="aks-btn-primary mt-7"
        >
          {materi ? "← Detail materi" : "← Semua materi"}
        </Link>
      </div>
    );
  }

  const fontScale = FONT_SCALES[fontStep];

  return (
    <div className="mx-auto w-full max-w-2xl pb-28 pt-8 sm:pt-12">
      <article aria-label={formatBagianTitle(section)} className="relative">
        <MateriWatermark />
        <div className="relative">
          <p className="text-center text-[11px] font-bold uppercase tracking-[0.14em] text-ice-deep dark:text-ice-bright">
            {materi.theme} · {materi.title}
          </p>
          <h1 className="mt-3 block w-full min-w-0 select-none break-words px-1 text-center font-reader text-[clamp(1.5rem,6.5vw,2rem)] font-bold leading-[1.2] tracking-[-0.01em] text-ink text-balance [-webkit-touch-callout:none] dark:text-white">
            {formatBagianTitle(section)}
          </h1>
          <p className="aks-meta mt-3 text-center tabular-nums">
            {`oleh ${MATERI_AUTHOR} · ${formatCompactCount(section.wordCount)} kata`}
          </p>

          {section.number === 1 && materi.image_url && (
            // Infografis utuh di awal bagian pertama, seperti
            // cover yang dibuka sebelum membaca.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={akspenImageUrl(materi.image_url)}
              alt={`Infografis ${materi.title}`}
              draggable={false}
              className="mt-8 w-full rounded-lg border border-ink/10 dark:border-white/10"
            />
          )}

          <div
            className="mt-8 select-none space-y-5 break-words font-reader text-pretty text-ink/92 [-webkit-touch-callout:none] dark:text-white/92 sm:mt-10 sm:space-y-6"
            style={{
              fontSize: `calc(clamp(1.05rem, 4.7vw, 1.22rem) * ${fontScale})`,
              fontWeight: 450,
              lineHeight: 1.8,
            }}
          >
            {section.blocks.map((block, index) =>
              block.type === "image" ? (
                // Gambar sisipan isi materi: utuh, tidak bisa
                // diseret; watermark + anti-copas global tetap
                // berlaku di atasnya.
                <figure key={index} className="py-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={akspenImageUrl(block.url)}
                    alt={block.alt}
                    draggable={false}
                    loading="lazy"
                    className="w-full rounded-lg border border-ink/10 dark:border-white/10"
                  />
                  {block.alt ? (
                    <figcaption className="mt-2 text-center font-sans text-[13px] font-medium leading-5 text-ink/55 dark:text-white/55">
                      {block.alt}
                    </figcaption>
                  ) : null}
                </figure>
              ) : (
                <FormattedParagraph
                  key={index}
                  text={block.text}
                  lang="id"
                  obfuscate
                  indent={index > 0}
                />
              ),
            )}
          </div>

          <div aria-hidden="true" className="mt-14 flex flex-col items-center">
            <span className="h-8 w-px bg-ink/15 dark:bg-white/20" />
            <LogoMark className="h-12 w-12" />
            <span className="font-reader text-lg text-ink/35 dark:text-white/35">
              ❦
            </span>
          </div>
          <p className="mt-4 text-center text-[13px] font-semibold uppercase tracking-[0.18em] text-ink/40 dark:text-white/40">
            {nextSection
              ? `Lanjut ke ${formatBagianTitle(nextSection)}`
              : "Selesai membaca materi ini"}
          </p>
        </div>
      </article>

      {/* Garis progres tipis di tepi paling bawah, selalu
          kelihatan, tanpa persen (reader novel). */}
      <div
        className="fixed inset-x-0 bottom-0 z-40 h-[3px] bg-ink/[0.08] dark:bg-white/10"
        role="progressbar"
        aria-valuenow={scrollPercent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Progres membaca"
      >
        <div
          className="h-full bg-ice-calm transition-all dark:bg-ice"
          style={{ width: `${scrollPercent}%` }}
        />
      </div>

      {/* Bar melayang: pill ikon + Bagian Berikutnya. */}
      <nav
        aria-label="Kontrol membaca"
        aria-hidden={!barVisible}
        inert={!barVisible}
        style={{
          transform: barVisible
            ? "translateY(0)"
            : "translateY(calc(100% + 1rem))",
        }}
        className={`fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 mx-auto flex w-auto max-w-xl items-stretch gap-2.5 will-change-transform ${
          barVisible ? "" : "pointer-events-none"
        } motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-out`}
      >
        <div className="flex shrink-0 items-center gap-1 rounded-full border border-ink/10 bg-white/90 px-2 shadow-lift backdrop-blur dark:border-white/10 dark:bg-graphite/90 sm:gap-2 sm:px-3">
          <button
            type="button"
            aria-label="Daftar Bagian"
            title="Daftar Bagian"
            aria-haspopup="dialog"
            aria-expanded={sheetOpen}
            onClick={() => setSheetOpen(true)}
            className="flex h-12 w-10 items-center justify-center rounded-full text-ink/70 transition hover:text-ice-deep dark:text-white/70 dark:hover:text-ice-bright"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-[22px] w-[22px]">
              <path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" />
            </svg>
          </button>
          <button
            type="button"
            aria-label="Ukuran huruf"
            title="Ukuran huruf"
            onClick={() =>
              setFontStep((step) => (step + 1) % FONT_SCALES.length)
            }
            className="flex h-12 w-10 items-center justify-center rounded-full text-ink/70 transition hover:text-ice-deep dark:text-white/70 dark:hover:text-ice-bright"
          >
            <span aria-hidden="true" className="font-reader text-[17px] font-bold leading-none">
              Aa
            </span>
          </button>
          <Link
            href={`/materi/${materi.slug}`}
            aria-label="Detail Materi"
            title="Detail Materi"
            className="flex h-12 w-10 items-center justify-center rounded-full text-ink/70 transition hover:text-ice-deep dark:text-white/70 dark:hover:text-ice-bright"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-[22px] w-[22px]">
              <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5z" />
              <path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" />
            </svg>
          </Link>
        </div>
        {nextSection ? (
          <button
            type="button"
            onClick={() =>
              router.push(
                localizedHref(
                  `/materi/${materi.slug}/bagian/${nextSection.number}`,
                ),
              )
            }
            className="min-h-12 flex-1 rounded-full bg-ice-calm px-3 text-[13px] font-bold text-white shadow-lift transition hover:brightness-110 min-[360px]:text-sm"
          >
            Bagian Berikutnya ›
          </button>
        ) : (
          <Link
            href={`/materi/${materi.slug}`}
            className="flex min-h-12 flex-1 items-center justify-center rounded-full bg-ice-calm px-3 text-[13px] font-bold text-white shadow-lift transition hover:brightness-110 min-[360px]:text-sm"
          >
            Selesai
          </Link>
        )}
      </nav>

      {sheetOpen &&
        createPortal(
          <>
            <div
              aria-hidden="true"
              className="aks-fade-in fixed inset-0 z-[70] bg-ink/45 dark:bg-black/65"
              onClick={() => setSheetOpen(false)}
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Daftar Bagian"
              className="aks-modal-panel fixed inset-x-0 bottom-0 z-[71] max-h-[85dvh] overflow-y-auto overscroll-contain rounded-t-lg border-t border-ink/10 bg-white p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] dark:border-white/10 dark:bg-graphite-surface sm:mx-auto sm:w-full sm:max-w-md sm:rounded-lg sm:border"
            >
              <div className="flex items-start justify-between gap-3">
                <h2 className="aks-h2">Daftar Bagian</h2>
                <button
                  type="button"
                  aria-label="Tutup daftar bagian"
                  autoFocus
                  onClick={() => setSheetOpen(false)}
                  className="aks-icon-btn shrink-0 text-lg"
                >
                  ×
                </button>
              </div>
              <ul className="mt-3 divide-y divide-ink/[0.07] dark:divide-white/[0.07]">
                {sections.map((item) => (
                  <li key={item.number}>
                    <Link
                      href={`/materi/${materi.slug}/bagian/${item.number}`}
                      onClick={() => setSheetOpen(false)}
                      aria-current={
                        item.number === section.number ? "page" : undefined
                      }
                      className={`flex min-h-[52px] items-center justify-between gap-3 px-2 py-2.5 text-[15px] font-semibold leading-snug transition ${
                        item.number === section.number
                          ? "text-ice-deep dark:text-ice-bright"
                          : "text-ink hover:text-ice-deep dark:text-white dark:hover:text-ice-bright"
                      }`}
                    >
                      <span className="min-w-0 truncate">
                        {formatBagianTitle(item)}
                      </span>
                      <span className="aks-meta shrink-0 tabular-nums">
                        {`${formatCompactCount(item.wordCount)} kata`}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </>,
          document.body,
        )}
    </div>
  );
}
