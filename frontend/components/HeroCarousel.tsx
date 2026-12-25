"use client";

// Homepage hero carousel — Novelovia's promo space. Rotates featured-novel
// slides and promo slides (events, marketplace) in one sliding banner.
// Polite rotation: a long interval, pausing on hover, keyboard focus,
// touch/drag, and for a good while after any manual navigation;
// prefers-reduced-motion disables auto-advance entirely. No play/pause
// button or dot indicators by design (Maulana, 2026-12-15;
// ditegaskan lagi Rizieq, 2026-12-20: biar tetap clean) — autoplay,
// swipe/drag (touch + desktop mouse), and keyboard navigation only.
// No prev/next arrows by design
// (Maulana, 2026-12-13).

import Link from "@/components/LocaleLink";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { AdultBadge } from "@/components/AdultBadge";
import { formatLikeRating, HeartIcon } from "@/components/LikeButton";
import { NovelCover } from "@/components/NovelCover";
import { formatCount, genreLabel, novelStatusLabel, useI18n } from "@/lib/i18n";
import { useStudioHost } from "@/components/useStudioHost";
import { useLibrary } from "@/lib/library";
import { isUsableHeroPromoSlide, type PromoSlide } from "@/lib/heroSlides";
import { heroCoverUrl } from "@/lib/coverArt";
import { isAdultNovel, type Genre, type Novel } from "@/lib/mock";

export type HeroSlide =
  | { kind: "novel"; novel: Novel }
  | PromoSlide;

export function StarIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className={className}>
      <path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z" />
    </svg>
  );
}

const AUTO_ADVANCE_MS = 9000;
/** After manual navigation, stay put this long before resuming. */
const INTERACTION_PAUSE_MS = 20000;
const SWIPE_THRESHOLD_PX = 48;

/**
 * Novel hero slide (Rizieq, 2026-12-20): banner landscape-nya cover
 * novel itu sendiri di-fill lalu diblur + digelapkan, cover asli
 * tampil UTUH portrait di kiri (tidak kepotong) — konsisten header
 * detail ala anime. Desktop: label section/genre, judul besar,
 * sinopsis singkat, Baca + Lihat Detail di kanan cover. HP: judul +
 * rating/suka/bab di kanan cover, sinopsis + tombol rata halaman di
 * bawahnya. Tanpa indikator titik slide (clean). No library / like /
 * menu actions here. Cover tipografi/placeholder/404: latar solid
 * aman, teks putih selalu kebaca terang/gelap.
 */
function NovelHeroLayout({
  slug,
  urlKey,
  title,
  coverUrl,
  coverAuthor,
  coverGenre,
  adult = false,
  chips,
  synopsis,
  meta,
  metaCompact,
  readChapter = 1,
}: {
  /** Library lookup key (slug). */
  slug: string;
  /** Public URL key: opaque novel ID when known. */
  urlKey?: string;
  title: string;
  coverUrl: string | null;
  coverAuthor?: string;
  coverGenre?: string;
  adult?: boolean;
  chips: string[];
  synopsis?: string;
  meta: ReactNode;
  /** Phone meta beside the cover: rating · suka · bab. */
  metaCompact?: ReactNode;
  /** First readable chapter; null hides Baca (novel has no chapters). */
  readChapter?: number | null;
}) {
  const { t } = useI18n();
  const { entryFor } = useLibrary();
  // Same Baca path as the detail action bar: continue from last-read
  // chapter when the library knows one, else the first chapter.
  // Guests land on the chapter route's login gate, as everywhere.
  // The hero label is always "Baca" (Rizieq), never "Lanjut Baca".
  const lastRead = entryFor(slug)?.lastRead ?? null;
  const bacaChapter = lastRead?.chapterNumber ?? readChapter;
  // Backdrop art: real cover only. Typographic seed covers (baked-in
  // title text), generated placeholders, and a 404 fall back to the
  // solid safe ground, same as the detail header.
  const [failedArt, setFailedArt] = useState<string | null>(null);
  const rawArt = heroCoverUrl(coverUrl);
  const artUrl = rawArt && rawArt !== failedArt ? rawArt : null;

  // Synopsis + buttons, one source rendered in two places: desktop
  // right of the cover, phone rata halaman below the cover row
  // (Rizieq's approved mockups). The hidden copy is display:none.
  const renderSynopsis = (className: string) =>
    synopsis ? (
      <p className={`line-clamp-2 break-words font-reader text-sm leading-[1.55] text-white/85 sm:text-base ${className}`}>
        {synopsis}
      </p>
    ) : null;
  const renderButtons = (className: string) => (
    <div className={className}>
      {bacaChapter !== null && bacaChapter > 0 && (
        <Link
          href={`/novel/${urlKey ?? slug}/chapter/${bacaChapter}`}
          className="aks-btn-primary min-w-0 flex-1 whitespace-nowrap px-6 sm:flex-none"
        >
          {`${t.readNow} \u2192`}
        </Link>
      )}
      <Link
        href={`/novel/${urlKey ?? slug}`}
        className="inline-flex min-h-[44px] min-w-0 flex-1 items-center justify-center whitespace-nowrap rounded-md border border-white/50 px-5 text-sm font-semibold text-white transition hover:bg-white/10 sm:flex-none"
      >
        {t.viewDetail}
      </Link>
    </div>
  );

  return (
    <div className="relative h-full w-full flex-1 overflow-hidden bg-graphite">
      {/* Banner landscape: cover di-fill, diblur, digelapkan flat
          (no gradient) — white text stays readable on any cover. */}
      <div
        aria-hidden="true"
        className={`absolute inset-0 overflow-hidden ${artUrl ? "bg-graphite" : "bg-ice-calmHover"}`}
      >
        {artUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={artUrl}
            alt=""
            className="absolute inset-0 h-full w-full scale-125 object-cover blur-2xl"
            draggable={false}
            onError={() => setFailedArt(artUrl)}
          />
        )}
        <div className="absolute inset-0 bg-graphite/65" />
      </div>
      <div className="relative flex h-full flex-col justify-center px-4 py-4 text-white sm:px-8 sm:py-6 lg:px-10 lg:py-7">
        <div className="flex items-end gap-3 sm:items-center sm:gap-6 lg:gap-8">
          {/* Cover asli UTUH portrait, tidak kepotong. */}
          <div className="relative w-[88px] shrink-0 min-[400px]:w-[100px] sm:w-[160px] lg:w-[200px]">
            <NovelCover
              title={title}
              author={coverAuthor}
              genre={coverGenre}
              coverUrl={coverUrl}
              coverTone=""
              bare
              fit="contain"
              reserveTopLeft={adult}
              className="aspect-[3/4] w-full shadow-lift"
            />
            {adult && <AdultBadge className="absolute left-2 top-2" />}
          </div>
          <div className="min-w-0 flex-1 pb-0.5 sm:pb-0">
            <p className="break-words text-[11px] font-bold uppercase tracking-[0.14em] text-ice-bright sm:text-xs">
              {chips.map((chip, i) => (
                <span key={`${chip}-${i}`} className={i > 1 ? "hidden sm:inline" : undefined}>
                  {i > 0 && <span aria-hidden="true">{" \u00b7 "}</span>}
                  {chip}
                </span>
              ))}
            </p>
            <h2 className="mt-1.5 line-clamp-2 break-words font-reader text-[22px] font-bold leading-[1.12] tracking-[-0.01em] text-balance min-[400px]:text-[25px] sm:mt-2 sm:text-[36px] lg:text-[46px]">
              {title}
            </h2>
            {/* HP: rating/suka/bab beside the cover. Desktop: full
                meta line (author, rating, readers, chapters). */}
            {metaCompact && (
              <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] font-medium text-white/85 sm:hidden">
                {metaCompact}
              </p>
            )}
            <p className={`mt-3 flex-wrap items-center gap-x-2 gap-y-1 text-sm text-white/80 ${metaCompact ? "hidden sm:flex" : "flex"}`}>
              {meta}
            </p>
            {renderSynopsis("mt-2.5 hidden max-w-xl sm:block")}
            {renderButtons("mt-4 hidden flex-wrap items-center gap-2.5 sm:flex")}
          </div>
        </div>
        {renderSynopsis("mt-3 sm:hidden")}
        {renderButtons("mt-3 flex items-center gap-2.5 sm:hidden")}
      </div>
    </div>
  );
}

function NovelSlide({ novel }: { novel: Novel }) {
  const { t, lang } = useI18n();
  const rating = formatLikeRating(novel, lang);
  return (
    <NovelHeroLayout
      slug={novel.slug}
      urlKey={novel.id}
      title={novel.title}
      coverUrl={novel.coverUrl}
      coverAuthor={novel.author.displayName}
      coverGenre={genreLabel(t, novel.genre)}
      adult={isAdultNovel(novel)}
      chips={[
        t.heroKicker,
        genreLabel(t, novel.genre),
        novelStatusLabel(t, novel.status),
      ]}
      synopsis={novel.synopsis}
      readChapter={
        novel.totalChapters > 0 || (novel.latestChapterNumber ?? 0) > 0
          ? 1
          : null
      }
      metaCompact={
        <>
          {rating && (
            <span className="inline-flex items-center gap-1">
              <StarIcon className="h-3.5 w-3.5 shrink-0 text-warning-bright" />
              {rating}
            </span>
          )}
          {rating && <span aria-hidden="true">{" \u00b7 "}</span>}
          <span className="inline-flex items-center gap-1">
            <HeartIcon filled className="h-3.5 w-3.5 shrink-0 text-danger-bright" />
            {formatCount(novel.likesCount, lang)}
          </span>
          <span aria-hidden="true">{" \u00b7 "}</span>
          <span>
            {`${formatCount(novel.totalChapters, lang)} ${t.chapters.toLowerCase()}`}
          </span>
        </>
      }
      meta={
        <>
          <span className="max-w-full break-words font-semibold text-white">
            {`${t.by} ${novel.author.displayName}`}
          </span>
          {rating && (
            <>
              <span aria-hidden="true">{" · "}</span>
              <span className="inline-flex items-center gap-1">
                <StarIcon className="h-4 w-4 shrink-0 text-warning-bright" />
                {rating}
              </span>
            </>
          )}
          <span aria-hidden="true">{" · "}</span>
          <span>
            {`${formatCount(novel.readsCount, lang)} ${t.readersLabel.toLowerCase()}`}
          </span>
          <span aria-hidden="true">{" · "}</span>
          <span>
            {`${formatCount(novel.totalChapters, lang)} ${t.chapters.toLowerCase()}`}
          </span>
        </>
      }
    />
  );
}

function SlideCtas({ slide, dark = false }: { slide: PromoSlide; dark?: boolean }) {
  const { lang } = useI18n();
  const { href: creatorHref } = useStudioHost();
  return (
    <div className="mt-4 flex flex-col gap-2.5 min-[420px]:flex-row sm:flex-wrap sm:gap-3">
      <Link href={creatorHref(slide.ctaHref)} className="aks-btn-primary min-w-0 flex-1 px-3 text-center leading-snug sm:flex-none sm:px-6">
        {`${slide.ctaLabel[lang]} →`}
      </Link>
      {slide.secondaryLabel && slide.secondaryHref && (
        <Link
          href={creatorHref(slide.secondaryHref)}
          className={
            dark
              ? "inline-flex min-w-0 flex-1 items-center justify-center rounded-md border border-white/50 px-3 py-2.5 text-center text-sm font-semibold leading-snug text-white transition hover:bg-white/10 sm:flex-none sm:px-5"
              : "aks-btn-secondary min-w-0 flex-1 px-3 text-center leading-snug sm:flex-none sm:px-5"
          }
        >
          {slide.secondaryLabel[lang]}
        </Link>
      )}
    </div>
  );
}

/** kind='banner': the uploaded image is the slide; text sits on a
 * solid panel (no gradient) so it stays readable on any artwork. */
function BannerSlideView({ slide }: { slide: PromoSlide }) {
  const { lang } = useI18n();
  const [imgFailed, setImgFailed] = useState(false);
  return (
    <div className="relative h-full w-full flex-1 overflow-hidden bg-graphite">
      {!imgFailed && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={slide.imageUrl ?? ""}
          alt=""
          className="absolute inset-0 h-full w-full object-cover"
          draggable={false}
          onError={() => setImgFailed(true)}
        />
      )}
      <div className="relative flex h-full items-end p-4 sm:items-center sm:px-8 sm:py-6 lg:px-10 lg:py-7">
        <div className="max-w-xl rounded-lg bg-graphite/85 p-4 text-white sm:p-5">
          <p className="break-words text-[11px] font-semibold uppercase tracking-[0.04em] text-ice-bright">
            {slide.kicker[lang]}
          </p>
          <h2 className="mt-1.5 line-clamp-2 break-words font-reader text-2xl font-bold leading-[1.12] text-balance sm:text-[32px]">
            {slide.title[lang]}
          </h2>
          {slide.body[lang] && (
            <p className="mt-2 line-clamp-2 text-sm leading-[1.55] text-white/85 sm:line-clamp-3 sm:text-[15px]">
              {slide.body[lang]}
            </p>
          )}
          <SlideCtas slide={slide} dark />
        </div>
      </div>
    </div>
  );
}

/** kind='novel': admin-recommended novel — same full-bleed cover
 * layout as the editor's-pick slide; slide kicker/body can override
 * the label and synopsis. Baca + Detail buttons, like every novel
 * hero slide. */
function RecommendedNovelSlideView({ slide }: { slide: PromoSlide }) {
  const { t, lang } = useI18n();
  const novel = slide.novel;
  if (!novel) return null;
  return (
    <NovelHeroLayout
      slug={novel.slug}
      urlKey={novel.id}
      title={novel.title}
      coverUrl={novel.coverUrl}
      coverAuthor={novel.author}
      coverGenre={novel.genre ? genreLabel(t, novel.genre as Genre) : undefined}
      adult={Boolean(novel.isAdult)}
      chips={[slide.kicker[lang], ...(novel.genre ? [genreLabel(t, novel.genre as Genre)] : [])]}
      synopsis={slide.body[lang] || novel.synopsis}
      meta={
        novel.author ? (
          <span className="max-w-full break-words font-semibold text-white">{novel.author}</span>
        ) : null
      }
    />
  );
}

function PromoSlideView({ slide }: { slide: PromoSlide }) {
  const { lang } = useI18n();
  const { href: creatorHref } = useStudioHost();
  if (slide.slideKind === "banner" && slide.imageUrl) {
    return <BannerSlideView slide={slide} />;
  }
  if (slide.slideKind === "novel" && slide.novel) {
    return <RecommendedNovelSlideView slide={slide} />;
  }
  const id = lang === "id";
  // The right column is real content, not decoration: marketplace
  // promos list the four creator roles with their studios; event /
  // writing promos list how taking part works; anything else (admin
  // custom slides) falls back to its own CTA pair as a plain list.
  const isMarketplace = slide.ctaHref.startsWith("/marketplace");
  const rows: { label: string; hint: string; href?: string }[] = isMarketplace
    ? [
        { label: id ? "Penerjemah" : "Translator", hint: id ? "Per 1.000 kata, bagi hasil, atau lelang" : "Per 1,000 words, revenue share, or auction", href: "/studio/translator" },
        { label: "Editor", hint: id ? "Retainer bulanan + bagi hasil" : "Monthly retainer + revenue share", href: "/studio/editor" },
        { label: id ? "Ilustrator" : "Illustrator", hint: id ? "Cover novel lewat lelang tawaran" : "Novel covers via bidding", href: "/studio/illustrator" },
        { label: id ? "Pengisi Suara" : "Voice Over", hint: id ? "Audiobook dari bab-babmu" : "Audiobooks from your chapters", href: "/studio/voice" },
      ]
    : slide.ctaHref.startsWith("/register") || slide.id.includes("event") || slide.id.includes("lomba")
      ? [
          { label: id ? "Tulis bab pertama" : "Write the first chapter", hint: id ? "Gratis untuk semua peserta" : "Free for every entrant", href: "/studio" },
          { label: id ? "Terbitkan per bab" : "Publish chapter by chapter", hint: id ? "Bab berikutnya dibuka dengan koin" : "Later chapters are unlocked with coins", href: "/panduan/studio#terbit" },
          { label: id ? "Hadiah koin" : "Coin prizes", hint: id ? "Pemenang berpeluang diterjemahkan" : "Winners may be translated", href: "/marketplace" },
        ]
      : [
          { label: slide.ctaLabel[lang], hint: slide.kicker[lang], href: slide.ctaHref },
          ...(slide.secondaryLabel && slide.secondaryHref
            ? [{ label: slide.secondaryLabel[lang], hint: "Novelovia", href: slide.secondaryHref }]
            : []),
        ];
  return (
    <div className="relative flex h-full w-full flex-1 flex-col justify-center overflow-hidden bg-ice-soft/50 px-4 py-4 dark:bg-graphite-surface sm:px-8 sm:py-6 lg:px-10 lg:py-7">
      <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-12">
        <div className="min-w-0">
          <p className="flex items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.04em] text-ice-deep dark:text-ice-bright">
            <span aria-hidden="true" className="h-px w-8 bg-ink/25 dark:bg-white/30" />
            {slide.kicker[lang]}
          </p>
          <h2 className="mt-2 font-reader text-2xl font-bold leading-[1.12] tracking-[-0.01em] text-balance text-ink dark:text-white sm:text-[34px] lg:text-[40px]">
            {slide.title[lang]}
          </h2>
          <p className="mt-2.5 line-clamp-2 max-w-2xl text-sm leading-[1.6] text-ink/75 dark:text-white/75 sm:line-clamp-3 sm:text-base lg:line-clamp-none">
            {slide.body[lang]}
          </p>
          <div className="mt-4 flex flex-col gap-2.5 min-[420px]:flex-row sm:flex-wrap sm:gap-3">
            <Link href={creatorHref(slide.ctaHref)} className="aks-btn-primary min-w-0 flex-1 px-3 text-center leading-snug sm:flex-none sm:px-6">
              {`${slide.ctaLabel[lang]} →`}
            </Link>
            {slide.secondaryLabel && slide.secondaryHref && (
              <Link href={creatorHref(slide.secondaryHref)} className="aks-btn-secondary min-w-0 flex-1 px-3 text-center leading-snug sm:flex-none sm:px-5">
                {slide.secondaryLabel[lang]}
              </Link>
            )}
          </div>
        </div>
        {slide.imageUrl ? (
          <div className="hidden overflow-hidden rounded-lg border border-ink/10 dark:border-white/10 lg:block">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={slide.imageUrl}
              alt=""
              className="aspect-[16/9] w-full object-cover lg:aspect-auto lg:h-full lg:min-h-[220px]"
              draggable={false}
            />
          </div>
        ) : (
        <div className="hidden border-l border-ink/15 pl-8 dark:border-white/15 lg:block">
          <ul className="divide-y divide-ink/[0.07] dark:divide-white/[0.07]">
            {rows.map((row, i) => {
              const inner = (
                <>
                  <span aria-hidden="true" className="w-6 shrink-0 text-sm tabular-nums font-semibold text-ice-deep/60 dark:text-ice-bright/70">
                    {`${String(i + 1).padStart(2, "0")} `}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold leading-snug text-ink dark:text-white">
                      {`${row.label} `}
                    </span>
                    <span className="aks-meta block">
                      {row.hint}
                    </span>
                  </span>
                  {row.href && (
                    <span aria-hidden="true" className="shrink-0 font-semibold text-ice-deep/50 transition group-hover:translate-x-0.5 group-hover:text-ice-deep dark:text-ice-bright/60 dark:group-hover:text-ice-bright">{" →"}</span>
                  )}
                </>
              );
              return (
                <li key={`${row.label}-${i}`}>
                  {row.href ? (
                    <Link href={creatorHref(row.href)} className="group flex min-h-[52px] items-center gap-3 px-2 py-2.5 transition-colors hover:bg-ink/[0.03] dark:hover:bg-white/[0.04]">
                      {inner}
                    </Link>
                  ) : (
                    <div className="flex min-h-[52px] items-center gap-3 py-2.5">{inner}</div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
        )}
      </div>
    </div>
  );
}

/** Static preview of one slide (admin form), same rendering as the
 * homepage carousel without rotation/swipe. */
export function HeroSlidePreview({ slide }: { slide: PromoSlide }) {
  return (
    <div className="h-[320px] overflow-hidden rounded-lg border border-ink/10 bg-white text-ink dark:border-white/10 dark:bg-graphite dark:text-white sm:h-[340px] lg:h-[360px]">
      <PromoSlideView slide={slide} />
    </div>
  );
}

export function HeroCarousel({ slides: inputSlides }: { slides: HeroSlide[] }) {
  // Last line of defence: a slide that cannot render filled
  // (incomplete admin/seed row) is skipped, never a black frame.
  const slides = inputSlides.filter((slide) =>
    slide.kind === "novel"
      ? Boolean(slide.novel.slug?.trim() && slide.novel.title?.trim())
      : isUsableHeroPromoSlide(slide),
  );
  const { t, lang } = useI18n();
  const [index, setIndex] = useState(0);
  // Separate pause sources so leaving with the mouse cannot cancel a
  // pause the reader asked for by navigating.
  const [hoverPaused, setHoverPaused] = useState(false);
  const [focusPaused, setFocusPaused] = useState(false);
  const [resumeAt, setResumeAt] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [dragX, setDragX] = useState<number | null>(null);
  // Slide that is on its way out during a transition. Every other
  // inactive slide is fully invisible: at opacity-40 the neighbouring
  // slides showed through mid-transition and their text overlapped
  // the active slide's (audit 2026-12-14).
  const [prevIndex, setPrevIndex] = useState<number | null>(null);
  const dragStartX = useRef<number | null>(null);
  const draggedRef = useRef(false);
  const count = slides.length;

  const goTo = useCallback(
    (next: number) => {
      if (count === 0) return;
      const target = ((next % count) + count) % count;
      if (target !== index) setPrevIndex(index);
      setIndex(target);
    },
    [count, index],
  );

  // The outgoing slide stays visible only for the track transition,
  // then hides like every other inactive slide. Reduced motion has
  // no transition, so it hides immediately.
  useEffect(() => {
    if (prevIndex === null) return;
    if (reducedMotion) {
      setPrevIndex(null);
      return;
    }
    const timer = window.setTimeout(() => setPrevIndex(null), 750);
    return () => window.clearTimeout(timer);
  }, [prevIndex, reducedMotion]);
  const goNext = useCallback(() => goTo(index + 1), [goTo, index]);
  // Manual navigation: move, then leave the reader alone for a while.
  const goManual = useCallback(
    (next: number) => {
      goTo(next);
      setResumeAt(Date.now() + INTERACTION_PAUSE_MS);
    },
    [goTo],
  );

  // Respect prefers-reduced-motion: no auto-advance, instant transitions.
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  const paused = hoverPaused || focusPaused || dragX !== null;

  // Auto-advance; resets whenever the slide changes or pause state
  // flips. After manual navigation the first advance waits out the
  // interaction pause instead of firing on the normal interval.
  useEffect(() => {
    if (paused || reducedMotion || count < 2) return;
    const wait = Math.max(AUTO_ADVANCE_MS, resumeAt - Date.now());
    const timer = window.setTimeout(() => {
      if (!document.hidden) goNext();
    }, wait);
    return () => window.clearTimeout(timer);
  }, [paused, reducedMotion, count, goNext, resumeAt]);

  // Keep index valid if the slide set shrinks (e.g. filter change).
  useEffect(() => {
    if (index >= count) setIndex(0);
  }, [count, index]);

  if (count === 0) return null;

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      goManual(index + 1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      goManual(index - 1);
    }
  };

  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    dragStartX.current = e.clientX;
    draggedRef.current = false;
    setDragX(0);
  };
  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    if (dragStartX.current === null) return;
    const dx = e.clientX - dragStartX.current;
    if (Math.abs(dx) > 6) draggedRef.current = true;
    setDragX(dx);
  };
  const endDrag = () => {
    if (dragStartX.current !== null && dragX !== null) {
      if (dragX <= -SWIPE_THRESHOLD_PX) goManual(index + 1);
      else if (dragX >= SWIPE_THRESHOLD_PX) goManual(index - 1);
      else if (draggedRef.current) {
        // A real drag that did not change slide still counts as
        // interaction — do not resume rotation under the reader.
        setResumeAt(Date.now() + INTERACTION_PAUSE_MS);
      }
    }
    dragStartX.current = null;
    setDragX(null);
  };

  const slideLabel = (slide: HeroSlide, i: number) =>
    `${i + 1} / ${count}: ${slide.kind === "novel" ? slide.novel.title : slide.title[lang]}`;

  return (
    <section
      role="region"
      aria-roledescription="carousel"
      aria-label={t.heroCarousel}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onMouseEnter={() => setHoverPaused(true)}
      onMouseLeave={() => setHoverPaused(false)}
      onFocus={() => setFocusPaused(true)}
      onBlur={(e) => {
        // Only unpause when focus truly leaves the carousel.
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setFocusPaused(false);
        }
      }}
      className="relative mt-6 overflow-hidden rounded-lg border border-ink/10 bg-white text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-ice dark:border-white/10 dark:bg-graphite dark:text-white"
    >
      <div
        className="cursor-grab touch-pan-y select-none overflow-hidden active:cursor-grabbing"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onPointerLeave={() => {
          if (dragStartX.current !== null) endDrag();
        }}
        onClickCapture={(e) => {
          // Suppress the click that follows a real drag/swipe.
          if (draggedRef.current) {
            e.preventDefault();
            e.stopPropagation();
            draggedRef.current = false;
          }
        }}
        onDragStart={(e) => e.preventDefault()}
      >
        <div
          className={`flex items-stretch ${
            dragX === null && !reducedMotion
              ? "transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]"
              : ""
          }`}
          style={{
            transform: `translateX(calc(${-index * 100}% + ${dragX ?? 0}px))`,
          }}
        >
          {slides.map((slide, i) => (
            <div
              key={slide.kind === "novel" ? `novel-${slide.novel.id}` : slide.id}
              role="group"
              aria-roledescription="slide"
              aria-label={slideLabel(slide, i)}
              aria-hidden={i !== index}
              inert={i !== index}
              className={`flex h-[320px] w-full shrink-0 overflow-hidden sm:h-[340px] lg:h-[360px] ${
                i === index || i === prevIndex || dragX !== null
                  ? "visible opacity-100"
                  : "invisible opacity-0"
              }`}
            >
              {slide.kind === "novel" ? (
                <NovelSlide novel={slide.novel} />
              ) : (
                <PromoSlideView slide={slide} />
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
