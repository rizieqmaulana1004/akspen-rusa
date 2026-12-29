"use client";

// Baca materi: satu artikel utuh scroll (Rizieq, 2026-12-25),
// bukan dipisah bagian kayak bab. Tanpa header atas sendiri,
// judul materi di tengah, kolom baca Newsreader ber-watermark,
// subjudul + gambar sisipan tampil di isi, garis progres tipis
// di tepi paling bawah, bar melayang pill ikon (Aa ukuran
// huruf, ke Detail Materi) + tombol utama yang tenggelam saat
// scroll turun dan muncul saat scroll naik: "Tes Pemahaman"
// (membuka popup modal tes) bila materi punya quiz, selain itu
// "Selesai" ke /materi. Anti-copas global
// dari AntiCopas (kecuali /admin); paragraf dirender dengan
// FormattedParagraph obfuscate seperti bab novel.

import Link from "@/components/LocaleLink";
import { useCallback, useEffect, useRef, useState } from "react";
import { LogoMark } from "@/components/Logo";
import { MateriUjian } from "@/components/MateriUjian";
import { MateriWatermark } from "@/components/MateriWatermark";
import { useAkspenMaterial } from "@/components/useAkspenMaterial";
import { akspenImageUrl } from "@/lib/akspen";
import { useAuth } from "@/lib/auth";
import { MATERI_AUTHOR, materiDurationLabel, materiWordCount } from "@/lib/akspenMateri";
import { formatCompactCount } from "@/lib/compactCount";
import { recordMateriOpened } from "@/lib/pwaLocal";
import { FormattedParagraph, renderInline } from "@/lib/formatChapter";

const FONT_SCALES = [0.92, 1, 1.1, 1.22];

const BAR_ACTION_CLASS =
  "flex min-h-12 min-w-0 flex-1 items-center justify-center rounded-full bg-ice-calm px-3 text-center text-[13px] font-bold text-white shadow-lift transition hover:brightness-110 min-[360px]:text-sm";

// Alt bawaan sisip gambar editor ("Gambar materi") bukan
// keterangan sungguhan: jangan tampilkan sebagai caption.
const GENERIC_IMAGE_ALT = new Set(["gambar materi", "gambar", "image"]);

/**
 * Gambar sisipan artikel, lebar persen pilihan admin di
 * editor (tanpa ukuran tersimpan = 100%, full width seperti
 * dulu), rata tengah. Gagal dimuat (placeholder/URL mati)
 * = figure hilang seluruhnya, bukan ikon rusak + alt yang
 * menimpa/memotong kata di sekitarnya. Tinggi dibatasi supaya
 * gambar sangat tinggi tidak menelan satu layar penuh.
 */
function MateriReaderImage({
  url,
  alt,
  sizePercent,
}: {
  url: string;
  alt: string;
  sizePercent: number;
}) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  if (failed) return null;
  const caption = GENERIC_IMAGE_ALT.has(alt.trim().toLowerCase())
    ? ""
    : alt.trim();
  return (
    <figure
      className="mx-auto my-6 max-w-full"
      style={{ width: `${sizePercent}%` }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={akspenImageUrl(url)}
        alt={caption}
        draggable={false}
        width={768}
        height={1088}
        sizes="(max-width: 768px) 100vw, 672px"
        loading="lazy"
        decoding="async"
        fetchPriority="low"
        onError={() => setFailed(true)}
        onLoad={() => setLoaded(true)}
        className={`mx-auto h-auto max-h-[70dvh] w-full rounded-lg border border-ink/10 bg-ink/[0.03] object-contain dark:border-white/10 dark:bg-white/[0.03] ${
          loaded ? "" : "aspect-[3/4]"
        }`}
      />
      {caption ? (
        <figcaption className="mt-2 text-center font-sans text-[13px] font-medium leading-5 text-ink/55 dark:text-white/55">
          {caption}
        </figcaption>
      ) : null}
    </figure>
  );
}

export function MateriReaderClient({ slug }: { slug: string }) {
  const { materi, blocks, loading, error, reload } = useAkspenMaterial(slug);
  const { user } = useAuth();
  // Selesai dipelajari itu otomatis: completed_by_me dari
  // backend (Tes Pemahaman lulus), tanpa tombol tandai manual.
  const completed = materi?.completed_by_me ?? false;
  const [fontStep, setFontStep] = useState(1);

  // Ukuran huruf pilihan pembaca diingat antar materi/kunjungan.
  useEffect(() => {
    try {
      const saved = Number(window.localStorage.getItem("akspen-materi-font"));
      if (Number.isInteger(saved) && saved >= 0 && saved < FONT_SCALES.length) {
        setFontStep(saved);
      }
    } catch { /* penyimpanan diblokir: ukuran bawaan */ }
  }, []);
  const cycleFontStep = () => {
    setFontStep((step) => {
      const next = (step + 1) % FONT_SCALES.length;
      try {
        window.localStorage.setItem("akspen-materi-font", String(next));
      } catch { /* abaikan */ }
      return next;
    });
  };
  const [scrollPercent, setScrollPercent] = useState(0);
  const [barVisible, setBarVisible] = useState(true);
  const lastYRef = useRef(0);
  // Komunikasi dengan MateriUjian: dia melapor ada-tidaknya quiz
  // (onHasQuizChange), reader pegang buka/tutup popup tes dan
  // kecepatan baca yang tampil di hasil.
  const [hasQuiz, setHasQuiz] = useState(false);
  const [quizOpen, setQuizOpen] = useState(false);
  const [readingWordsPerMinute, setReadingWordsPerMinute] =
    useState<number | null>(null);
  const openedAtRef = useRef<{ slug: string; at: number } | null>(null);
  const maxScrollRef = useRef(0);

  const closeQuiz = useCallback(() => setQuizOpen(false), []);

  // Materi berganti: mulai bersih (tombol, popup, timer baca).
  useEffect(() => {
    setHasQuiz(false);
    setQuizOpen(false);
    setReadingWordsPerMinute(null);
    openedAtRef.current = null;
    maxScrollRef.current = 0;
  }, [slug]);

  // Waktu buka artikel = saat artikelnya benar-benar tampil,
  // bukan saat mulai memuat. Dicatat sekali per materi.
  useEffect(() => {
    if (
      materi &&
      blocks.length > 0 &&
      openedAtRef.current?.slug !== materi.slug
    ) {
      openedAtRef.current = { slug: materi.slug, at: Date.now() };
      // Riwayat lokal perangkat ini (judul+slug saja) buat
      // jalan pintas di halaman offline.
      recordMateriOpened(materi.slug, materi.title);
    }
  }, [materi, blocks.length]);

  useEffect(() => {
    if (materi) document.title = `${materi.title} — Materi AKSPEN RUSA`;
  }, [materi]);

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
        const pct =
          max > 0 ? Math.min(100, Math.max(0, Math.round((y / max) * 100))) : 100;
        if (pct > maxScrollRef.current) maxScrollRef.current = pct;
        setScrollPercent(pct);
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
  }, [materi?.slug]);

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-2xl py-16">
        <p role="status" className="text-center text-sm font-semibold text-ink/60 dark:text-white/60">
          Memuat materi…
        </p>
      </div>
    );
  }

  if (!materi || blocks.length === 0) {
    return (
      <div className="aks-empty mx-auto my-16 max-w-lg">
        <h1 className="aks-page-title">
          {!materi ? "Materi tidak ditemukan" : "Isi materi kosong"}
        </h1>
        <p className="aks-page-sub">
          {!materi
            ? error || "Materi ini belum bisa dibuka."
            : "Admin belum mengisi isi materi ini."}
        </p>
        <span className="mt-7 flex flex-wrap justify-center gap-2">
          {!materi ? (
            <button type="button" onClick={reload} className="aks-btn-primary">Coba Lagi</button>
          ) : null}
          <Link
            href={materi ? `/materi/${materi.slug}` : "/materi"}
            className={materi ? "aks-btn-primary" : "aks-btn-secondary"}
          >
            {materi ? "Detail Materi" : "Semua Materi"}
          </Link>
        </span>
      </div>
    );
  }

  const fontScale = FONT_SCALES[fontStep];
  const totalWords = materiWordCount(blocks);
  // Indent paragraf hanya sesudah paragraf: awal artikel dan
  // paragraf sesudah subjudul/gambar/daftar/kutipan rata kiri.
  let indentNext = false;

  // Kecepatan baca dihitung sekali, saat tombol Tes Pemahaman
  // pertama diklik: total kata artikel dibagi menit sejak
  // artikel dibuka. Klik berikutnya (ulang tes) memakai angka
  // yang sama supaya waktu mengerjakan tes tidak ikut terhitung.
  const bukaTes = () => {
    if (readingWordsPerMinute === null && totalWords > 0) {
      const openedAt =
        openedAtRef.current?.slug === materi.slug
          ? openedAtRef.current.at
          : Date.now();
      // Wajar: hanya kata yang benar-benar dilewati scroll yang
      // dihitung, dan kecepatan dibatasi 500 kata/menit (di atas
      // itu skimming, bukan membaca). Materi pendek yang dibuka
      // lalu langsung tes tidak lagi tampil 978 kata/menit.
      const scrolledWords = Math.max(
        1,
        Math.round((totalWords * Math.max(maxScrollRef.current, 10)) / 100),
      );
      const elapsedMinutes = Math.max(
        (Date.now() - openedAt) / 60_000,
        scrolledWords / 500,
        0.05,
      );
      setReadingWordsPerMinute(
        Math.min(500, Math.round(scrolledWords / elapsedMinutes)),
      );
    }
    setQuizOpen(true);
  };

  return (
    <div className="mx-auto w-full max-w-2xl pb-[calc(10rem+env(safe-area-inset-bottom))] pt-8 sm:pt-12">
      <article aria-label={materi.title} className="relative">
        <MateriWatermark />
        <div className="relative z-10">
          <p className="text-center text-[11px] font-bold uppercase tracking-[0.14em] text-ice-deep dark:text-ice-bright">
            {materi.theme}
          </p>
          <h1 className="mt-3 block w-full min-w-0 select-none break-words px-1 text-center font-reader text-[clamp(1.6rem,7vw,2.25rem)] font-bold leading-[1.2] tracking-[-0.01em] text-ink text-balance [-webkit-touch-callout:none] dark:text-white">
            {materi.title}
          </h1>
          <p className="aks-meta mt-3 text-center tabular-nums">
            {`oleh ${MATERI_AUTHOR} · ${formatCompactCount(totalWords)} kata${materiDurationLabel(totalWords, materi.duration) ? ` · ${materiDurationLabel(totalWords, materi.duration)}` : ""}`}
          </p>

          {/* Cover tidak ditampilkan di halaman baca (Rizieq,
              2026-12-26: spam); cover tetap di kartu daftar.
              Gambar sisipan di isi artikel tetap tampil. */}
          <div
            className="mt-8 select-none break-words font-reader text-pretty text-ink/92 [-webkit-touch-callout:none] [&_li]:[hyphens:none] [&_p]:[hyphens:none] dark:text-white/92 sm:mt-10"
            style={{
              fontSize: `calc(clamp(1.05rem, 4.7vw, 1.22rem) * ${fontScale})`,
              fontWeight: 450,
              lineHeight: 1.8,
            }}
          >
            {blocks.map((block, index) => {
              if (block.type === "heading") {
                indentNext = false;
                return (
                  <h2
                    key={index}
                    className="mb-4 mt-10 font-reader text-[1.35em] font-bold leading-snug text-ink first:mt-0 dark:text-white"
                  >
                    {renderInline(block.text, `h${index}`, true)}
                  </h2>
                );
              }
              if (block.type === "image") {
                indentNext = false;
                return (
                  <MateriReaderImage
                    key={index}
                    url={block.url}
                    alt={block.alt}
                    sizePercent={block.sizePercent}
                  />
                );
              }
              if (block.type === "list") {
                indentNext = false;
                const ListTag = block.ordered ? "ol" : "ul";
                return (
                  <ListTag key={index} className={`mb-5 space-y-2 pl-6 sm:mb-6 ${block.ordered ? "list-decimal" : "list-disc"}`}>
                    {block.items.map((item, i) => (
                      <li key={i}><FormattedParagraph text={item} lang="id" obfuscate /></li>
                    ))}
                  </ListTag>
                );
              }
              if (block.type === "quote") {
                indentNext = false;
                return (
                  <blockquote key={index} className="mb-5 border-l-4 border-ice-calm/50 pl-4 italic text-ink/75 dark:border-ice/50 dark:text-white/75 sm:mb-6">
                    <FormattedParagraph text={block.text} lang="id" obfuscate />
                  </blockquote>
                );
              }
              const indent = indentNext;
              indentNext = true;
              return (
                <div key={index} className="mb-5 sm:mb-6">
                  <FormattedParagraph
                    text={block.text}
                    lang="id"
                    obfuscate
                    indent={indent}
                  />
                </div>
              );
            })}
          </div>

          <div aria-hidden="true" className="mt-14 flex flex-col items-center">
            <span className="h-8 w-px bg-ink/15 dark:bg-white/20" />
            <LogoMark className="h-12 w-12" />
            <span className="font-reader text-lg text-ink/35 dark:text-white/35">
              ❦
            </span>
          </div>
          <p className="mt-4 text-center text-[13px] font-semibold uppercase tracking-[0.18em] text-ink/40 dark:text-white/40">
            Selesai membaca materi ini
          </p>
        </div>
      </article>

      {/* Petunjuk selesai otomatis: akhir artikel, sebelum
          kartu Tes & Praktik. Hanya member login yang belum
          selesai dan materinya memang punya Tes Pemahaman;
          tanpa tombol manual. Sudah lulus = tanda kecil saja. */}
      {user && completed ? (
        <p className="mt-8 text-center text-sm font-bold text-ice-deep dark:text-ice-bright">
          ✓ Sudah Dipelajari
        </p>
      ) : user && hasQuiz ? (
        <p className="mt-8 text-center text-sm font-medium text-ink/60 dark:text-white/60">
          Selesaikan Tes Pemahaman untuk menandai materi ini selesai
          dipelajari
        </p>
      ) : null}

      {/* MateriUjian: popup Tes Pemahaman (dibuka tombol bar
          bawah), popup Ujian Praktik dari hasil tes, dan kartu
          pintu masuk praktik di akhir artikel setelah lulus.
          key per slug supaya state ujian tidak nyangkut antar
          materi. */}
      <div id="tes-praktik" className="scroll-mt-24">
      <MateriUjian
        key={materi.slug}
        slug={materi.slug}
        quizOpen={quizOpen}
        readingWordsPerMinute={readingWordsPerMinute}
        onHasQuizChange={setHasQuiz}
        onCloseQuiz={closeQuiz}
      />
      </div>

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

      <nav
        aria-label="Kontrol membaca"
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
        <div className="flex shrink-0 items-center gap-1 rounded-full border border-ink/10 bg-white/70 px-2 shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-graphite/70 sm:gap-2 sm:px-3">
          <button
            type="button"
            aria-label="Ukuran huruf"
            title="Ukuran huruf"
            onClick={cycleFontStep}
            className="flex h-12 w-11 min-w-[44px] items-center justify-center rounded-full text-ink/70 transition hover:text-ice-deep dark:text-white/70 dark:hover:text-ice-bright"
          >
            <span aria-hidden="true" className="font-reader text-[17px] font-bold leading-none">
              Aa
            </span>
          </button>
          <Link
            href={`/materi/${materi.slug}`}
            aria-label="Detail Materi"
            title="Detail Materi"
            className="flex h-12 w-11 min-w-[44px] items-center justify-center rounded-full text-ink/70 transition hover:text-ice-deep dark:text-white/70 dark:hover:text-ice-bright"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-[22px] w-[22px]">
              <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5z" />
              <path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" />
            </svg>
          </Link>
        </div>
        {hasQuiz ? (
          <button
            type="button"
            onClick={bukaTes}
            className={BAR_ACTION_CLASS}
          >
            Tes Pemahaman
          </button>
        ) : (
          <Link href="/materi" className={BAR_ACTION_CLASS}>
            Selesai
          </Link>
        )}
      </nav>
    </div>
  );
}
