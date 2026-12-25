"use client";

import Link from "@/components/LocaleLink";
import { useRouter } from "next/navigation";
import { useStudioHost } from "@/components/useStudioHost";
import { useEffect, useRef, useState } from "react";
import { HeartIcon, formatLikeRating } from "@/components/LikeButton";
import { LibraryToggleButton } from "@/components/LibraryToggleButton";
import { useLibrary } from "@/lib/library";
import { ShareNovelButton } from "@/components/ShareNovel";
import { AdultBadge } from "@/components/AdultBadge";
import { NameBadges } from "@/components/AchievementBadge";
import { CreateFanficButton, MENU_ITEM_CLASS } from "@/components/FanficUi";
import { ServiceOfferDialog } from "@/components/ServiceOffer";
import { AudiobookPlayer } from "@/components/AudiobookPlayer";
import { NovelAdaptationsSection } from "@/components/AdaptationUi";
import { NovelCover } from "@/components/NovelCover";
import { ReportButton } from "@/components/ReportButton";
import { AddToReadingListModal } from "@/components/ReadingLists";
import { SynopsisText } from "@/components/SynopsisText";
import { fetchNovelAuthed, type NovelDetail } from "@/lib/api";
import { fetchPosts } from "@/lib/postsApi";
import type { CommunityPost } from "@/lib/posts";
import { isTypographicCover, usableCoverUrl } from "@/lib/coverArt";
import { useAuth } from "@/lib/auth";
import { isAdultNovel, type Novel } from "@/lib/mock";
import { formatChapterTitle } from "@/lib/formatChapter";
import { formatCount, formatDecimal, genreLabel, novelStatusLabel, relativeTime, useI18n, type Dict } from "@/lib/i18n";
import { withLocale } from "@/lib/locale";
import { FACET_ORDER, tagLabel } from "@/lib/tags";
import { siteUrl } from "@/lib/site";
import { clampPage, pageCount, pageSlice, paginationWindow } from "@/lib/writerStudio";

const FACET_LABEL_KEY: Record<string, keyof Dict> = {
  mc_type: "facetMcType",
  trope: "facetTrope",
  theme: "facetTheme",
  setting: "facetSetting",
  mood: "facetMood",
  ending: "facetEnding",
  pov: "facetPov",
  mc_power: "facetMcPower",
  target_reader: "facetTargetReader",
  age_rating: "facetAgeRating",
  update_frequency: "facetUpdateFrequency",
};

// Classification chips spread full width (Rizieq, 2026-12-18):
// flex-auto lets each chip grow so every row fills to the right
// edge instead of bunching left with an empty right side. Text
// stays centered and wraps inside long chips, never truncated.
const CLASSIFICATION_CHIP =
  "inline-flex min-h-[44px] max-w-full flex-auto items-center justify-center break-words rounded-full px-4 py-2 text-center text-sm font-semibold leading-snug transition";

function StarIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className={className}>
      <path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z" />
    </svg>
  );
}

function EyeIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function BookIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5z" />
      <path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" />
    </svg>
  );
}


function LockIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-3.5 w-3.5 shrink-0"
    >
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

function countryName(code: string, lang: "id" | "en"): string {
  try {
    return new Intl.DisplayNames([lang], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

export function NovelDetailClient({ detail }: { detail: NovelDetail }) {
  const { t, lang } = useI18n();
  const router = useRouter();
  const { href: localizedHref } = useStudioHost();
  const { user } = useAuth();
  const { entryFor } = useLibrary();
  const lastRead = entryFor(detail.novel.slug)?.lastRead ?? null;
  const { chapters } = detail;
  // Chapter list pagination (Rizieq, 2026-12-18): no row numbers,
  // 10 per page on phones, 20 on desktop stacked in the right
  // column, pagination centered at the very bottom.
  const [chapterPage, setChapterPage] = useState(1);
  // Secondary actions (⋯ beside Laporkan): Tambah ke Koleksi lives
  // here — the Koleksi Baca picker previously only existed inside
  // the orphaned NovelActionBar, so no reader could reach it.
  const [menuOpen, setMenuOpen] = useState(false);
  const [listModalOpen, setListModalOpen] = useState(false);
  const [offerOpen, setOfferOpen] = useState(false);
  const [fanficOpen, setFanficOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    function onDown(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);
  const [isDesktop, setIsDesktop] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const apply = () => setIsDesktop(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);
  useEffect(() => {
    setChapterPage(1);
  }, [detail.novel.slug]);
  const chapterPageSize = isDesktop ? 20 : 10;
  const chapterPages = pageCount(chapters.length, chapterPageSize);
  const currentChapterPage = clampPage(chapterPage, chapters.length, chapterPageSize);
  const visibleChapters = pageSlice(chapters, currentChapterPage, chapterPageSize);
  // SSR detail is anonymous, so fanfic-license deal metadata
  // (share/terms) arrives redacted; a logged-in reader re-fetches
  // with auth so the license section/dialog show the real terms.
  const [novel, setNovel] = useState<Novel>(detail.novel);
  useEffect(() => {
    setNovel(detail.novel);
  }, [detail.novel]);
  useEffect(() => {
    if (!user || detail.source !== "api" || !detail.novel.fanficLicenseEnabled) {
      return;
    }
    let cancelled = false;
    fetchNovelAuthed(detail.novel.slug)
      .then((fresh) => {
        if (!cancelled && fresh.slug === detail.novel.slug) setNovel(fresh);
      })
      .catch(() => {
        // Keep the redacted SSR copy; the dialog still works and
        // the backend enforces the real listed rate on submit.
      });
    return () => {
      cancelled = true;
    };
  }, [user, detail.source, detail.novel.slug, detail.novel.fanficLicenseEnabled]);

  // Anime header backdrop: the novel's own real cover art, blurred
  // + darkened. Typographic seed covers (baked-in title text),
  // generated placeholders, missing art, and a 404 all fall back
  // to the solid safe ground — header text stays white on dark in
  // both themes either way.
  const [backdropFailed, setBackdropFailed] = useState<string | null>(null);
  const rawBackdrop = isTypographicCover(novel.coverUrl)
    ? null
    : usableCoverUrl(novel.coverUrl);
  const backdropUrl =
    rawBackdrop && rawBackdrop !== backdropFailed ? rawBackdrop : null;

  // Stats + read actions, one source rendered in two places:
  // desktop inside the header right of the cover (white on the
  // blurred backdrop), phone below the header rata halaman
  // (Rizieq's approved desktop + phone mockups, 2026-12-20).
  // The hidden copy is display:none, so only one is ever visible
  // or reachable.
  const renderStats = (onDark: boolean) => (
    <dl className="grid w-full grid-cols-4 gap-2 sm:gap-3">
      <div className="min-w-0 text-center">
        <dt className={`text-[11px] font-bold uppercase tracking-[0.06em] ${onDark ? "text-white/60" : "text-ink/55 dark:text-white/55"}`}>{t.likesLabel}</dt>
        <dd className="mt-0.5 flex h-[26px] items-center justify-center gap-1.5 text-[17px] font-bold tabular-nums">
          <HeartIcon filled className={`h-5 w-5 shrink-0 ${onDark ? "text-danger-bright" : "text-danger dark:text-danger-bright"}`} />
          {formatCount(novel.likesCount, lang)}
        </dd>
      </div>
      <div className="min-w-0 text-center">
        <dt className={`text-[11px] font-bold uppercase tracking-[0.06em] ${onDark ? "text-white/60" : "text-ink/55 dark:text-white/55"}`}>{t.readersLabel}</dt>
        <dd className="mt-0.5 flex h-[26px] items-center justify-center gap-1.5 text-[17px] font-bold tabular-nums">
          <EyeIcon className="h-5 w-5 shrink-0 text-ice" />
          {formatCount(novel.readsCount, lang)}
        </dd>
      </div>
      <div className="min-w-0 text-center">
        <dt className={`text-[11px] font-bold uppercase tracking-[0.06em] ${onDark ? "text-white/60" : "text-ink/55 dark:text-white/55"}`}>{t.chapters}</dt>
        <dd className="mt-0.5 flex h-[26px] items-center justify-center gap-1.5 text-[17px] font-bold tabular-nums">
          <BookIcon className={`h-5 w-5 shrink-0 ${onDark ? "text-ice-bright" : "text-ice-deep dark:text-ice-bright"}`} />
          {formatCount(novel.totalChapters, lang)}
        </dd>
      </div>
      <div className="min-w-0 text-center">
        <dt className={`text-[11px] font-bold uppercase tracking-[0.06em] ${onDark ? "text-white/60" : "text-ink/55 dark:text-white/55"}`}>{t.statusLabel}</dt>
        <dd className="mt-0.5 flex h-[26px] items-center justify-center break-words text-[14px] font-bold leading-none min-[400px]:text-[15px] sm:text-[17px]">
          {novelStatusLabel(t, novel.status)}
        </dd>
      </div>
    </dl>
  );

  const renderActions = (onDark: boolean) => (
    <div className="min-w-0">
      {novel.isPublic === false && (
        <p role="status" className={`mt-4 inline-flex rounded-md px-3 py-1.5 text-[13px] font-medium leading-5 ${onDark ? "bg-white/10 text-ice-bright" : "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright"}`}>
          {lang === "id"
            ? "Draf privat — hanya kamu yang bisa melihat halaman ini. Novel tampil publik setelah bab pertama terbit."
            : "Private draft — only you can see this page. It goes public when the first chapter is published."}
        </p>
      )}
      {novel.totalChapters === 0 ? (
        <p className={`mt-6 border-t pt-5 font-reader text-[17px] italic ${onDark ? "border-white/15 text-white/75" : "border-ink/10 text-ink/65 dark:border-white/10 dark:text-white/65"}`}>
          {lang === "id"
            ? "Penulis belum menerbitkan bab untuk novel ini."
            : "The author has not published a chapter for this novel yet."}
        </p>
      ) : (
        <>
          {/* Baca fills the row with Baca Nanti beside it and
              share at the right edge; last-read under the row. */}
          {/* Phone proportions (Rizieq, 2026-12-21): Mulai Baca
              only slightly wider than Baca Nanti so icon + label
              never squeeze/clip at 320-430px; from 480px up the
              primary takes its wider 2:1 share again. */}
          <div className="mt-5 flex w-full items-stretch gap-2 sm:mt-6 sm:gap-2.5">
            <Link
              href={`/novel/${novel.id}/chapter/${lastRead?.chapterNumber ?? chapters[0]?.number ?? 1}`}
              className="aks-btn-primary flex h-[52px] min-w-0 flex-[1.15] items-center justify-center whitespace-nowrap px-1.5 text-[12.5px] min-[360px]:px-2 min-[360px]:text-sm min-[480px]:flex-[2] min-[480px]:px-3 min-[480px]:text-[15px] sm:px-6 sm:text-[16px]"
            >
              {lastRead ? t.continueReadingLong : t.startReading}<span aria-hidden="true" className="hidden min-[400px]:inline">{" →"}</span>
            </Link>
            <div className="min-w-0 flex-1 [&>span]:flex [&>span]:w-full [&_a]:w-full [&_button]:w-full [&_svg]:h-[18px] [&_svg]:w-[18px] min-[400px]:[&_svg]:h-5 min-[400px]:[&_svg]:w-5">
              <LibraryToggleButton
                novel={novel}
                readLater
                className="h-[52px] gap-1.5 whitespace-nowrap px-1.5 text-[12.5px] min-[360px]:px-2 min-[360px]:text-sm min-[480px]:text-[15px] sm:px-6"
              />
            </div>
            <ShareNovelButton
              iconOnly
              className={`inline-flex h-[52px] w-12 shrink-0 min-[360px]:w-[52px] items-center justify-center rounded-lg border transition [&>svg]:h-5 [&>svg]:w-5 ${
                onDark
                  ? "border-white/25 text-white/80 hover:border-ice hover:text-ice-bright"
                  : "border-ink/15 text-ink/70 hover:border-ice hover:text-ice-deep dark:border-white/15 dark:text-white/70 dark:hover:text-ice-bright"
              }`}
              novel={{
                slug: novel.slug,
                id: novel.id,
                title: novel.title,
                authorName: novel.author.displayName,
                genreLabel: genreLabel(t, novel.genre),
                synopsis: novel.synopsis,
                coverUrl: novel.coverUrl,
                coverTone: novel.coverTone,
                shareCard: novel.shareCard,
              }}
            />
          </div>
          {lastRead && (
            <p className={`mt-3 text-center text-[13px] leading-snug min-[360px]:text-[14px] ${onDark ? "text-white/80" : "text-ink/75 dark:text-white/75"}`}>
              <span className={onDark ? "text-white/60" : "aks-meta"}>{`${t.lastReadChapter}: `}</span>
              <Link
                href={`/novel/${novel.id}/chapter/${lastRead.chapterNumber}`}
                className={`font-semibold underline-offset-4 hover:underline ${onDark ? "hover:text-ice-bright" : "hover:text-ice-deep dark:hover:text-ice-bright"}`}
              >
                {formatChapterTitle(lastRead.chapterLabel, lastRead.chapterNumber, lastRead.chapterTitle)}
              </Link>
              {lastRead.updatedAt && (
                <span className={onDark ? "text-white/60" : "aks-meta"}>{` · ${relativeTime(lastRead.updatedAt, lang)}`}</span>
              )}
            </p>
          )}
        </>
      )}
    </div>
  );

  const bookJsonLd = {
    "@context": "https://schema.org",
    "@type": "Book",
    name: novel.title,
    author: { "@type": "Person", name: novel.author.displayName },
    inLanguage: novel.language,
    genre: genreLabel(t, novel.genre),
    ...(novel.synopsis.trim()
      ? { description: novel.synopsis.trim().slice(0, 500) }
      : {}),
    url: siteUrl(withLocale(`/novel/${novel.id}`, lang)),
    ...(novel.coverUrl ? { image: novel.coverUrl } : {}),
  };

  return (
    <div className="pb-4 pt-6">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(bookJsonLd).replace(/</g, "\\u003c"),
        }}
      />
      {detail.source === "mock" && (
        <p
          role="status"
          className="mb-5 border-l-2 border-ice-deep/60 py-1 pl-3 text-sm font-medium text-ink/70 dark:border-ice-bright/60 dark:text-white/70"
        >
          {t.mockNotice}
        </p>
      )}

      {/* Header ala anime (Rizieq, 2026-12-20): latar = cover novel
          itu sendiri diblur + digelapkan, cover asli tampil UTUH
          portrait di kiri (tidak kepotong), genre/judul/penulis/
          rating di sampingnya. Cover tipografi polos / rusak /
          tanpa art: latar warna aman solid, teks putih selalu
          kebaca di terang maupun gelap. */}
      <section className="relative text-white">
        <div
          aria-hidden="true"
          className={`absolute inset-0 overflow-hidden rounded-2xl ${
            backdropUrl ? "bg-graphite" : "bg-ice-calmHover"
          }`}
        >
          {backdropUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={backdropUrl}
              alt=""
              className="absolute inset-0 h-full w-full scale-125 object-cover blur-2xl"
              onError={() => setBackdropFailed(backdropUrl)}
            />
          )}
          {/* Flat darkening layer (no gradient): white header text
              stays readable over any cover art. */}
          <div className="absolute inset-0 bg-graphite/65" />
        </div>
        <div className="relative px-4 py-5 sm:px-6 sm:py-6 lg:px-8 lg:py-9">
          {/* ⋯ pojok kanan atas header: Buat Fanfic, Penawaran,
              Tambah ke Koleksi, Laporkan (Rizieq, 2026-12-20). */}
          <div ref={menuRef} className="absolute right-3 top-3 z-40 sm:right-5 sm:top-5 lg:right-7 lg:top-7">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label={t.moreActions}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-white/80 transition hover:bg-white/10 hover:text-white"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className="h-5 w-5">
                <circle cx="12" cy="5" r="1.8" />
                <circle cx="12" cy="12" r="1.8" />
                <circle cx="12" cy="19" r="1.8" />
              </svg>
            </button>
            {menuOpen && (
              <div
                role="menu"
                aria-label={t.moreActions}
                className="aks-dropdown aks-menu-panel absolute right-0 top-[calc(100%+4px)] z-50 w-56 max-w-[calc(100vw-32px)] rounded-lg border border-ink/10 bg-white p-1.5 text-ink shadow-[0_12px_32px_-16px_rgba(16,24,40,0.30)] dark:border-white/10 dark:bg-graphite-surface dark:text-white"
              >
                {user?.id !== novel.author.id &&
                  (user ? (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setFanficOpen(true);
                      }}
                      className={MENU_ITEM_CLASS}
                    >
                      {t.fanficCreate}
                    </button>
                  ) : (
                    <Link
                      href={`/login?next=${encodeURIComponent(withLocale(`/novel/${novel.id}`, lang))}`}
                      onClick={() => setMenuOpen(false)}
                      className={MENU_ITEM_CLASS}
                    >
                      {t.fanficCreate}
                    </Link>
                  ))}
                {user?.id !== novel.author.id &&
                  (user ? (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setOfferOpen(true);
                      }}
                      className={MENU_ITEM_CLASS}
                    >
                      {t.offerMenu}
                    </button>
                  ) : (
                    <Link
                      href={`/login?next=${encodeURIComponent(withLocale(`/novel/${novel.id}`, lang))}`}
                      onClick={() => setMenuOpen(false)}
                      className={MENU_ITEM_CLASS}
                    >
                      {t.offerMenu}
                    </Link>
                  ))}
                {user ? (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setListModalOpen(true);
                    }}
                    className={MENU_ITEM_CLASS}
                  >
                    {lang === "id" ? "Tambah ke Koleksi" : "Add to Reading List"}
                  </button>
                ) : (
                  <Link
                    href={`/login?next=${encodeURIComponent(withLocale(`/novel/${novel.id}`, lang))}`}
                    onClick={() => setMenuOpen(false)}
                    className={MENU_ITEM_CLASS}
                  >
                    {lang === "id" ? "Tambah ke Koleksi" : "Add to Reading List"}
                  </Link>
                )}
                <ReportButton
                  targetType="novel"
                  targetId={novel.id}
                  withIcon
                  menuItem
                  controlledOpen={reportOpen}
                  onOpenChange={(v) => {
                    setReportOpen(v);
                    if (v) setMenuOpen(false);
                  }}
                />
              </div>
            )}
            {/* Report form stays anchored under the ⋯ after the
                menu closes. */}
            {reportOpen && user && (
              <div className="absolute right-0 top-[calc(100%+4px)] z-50 w-56 max-w-[calc(100vw-32px)] text-right">
                <ReportButton
                  targetType="novel"
                  targetId={novel.id}
                  withIcon
                  onDark
                  controlledOpen={reportOpen}
                  onOpenChange={setReportOpen}
                />
              </div>
            )}
          </div>
          <div className="flex items-end gap-4 sm:gap-6 lg:items-start lg:gap-10">
            {/* Cover utuh: fit="contain" shows the whole cover
                inside the portrait frame, never fill/crop. */}
            <div className="relative w-[118px] shrink-0 min-[360px]:w-[126px] min-[400px]:w-[132px] sm:w-[160px] lg:w-[240px]">
              <NovelCover
                title={novel.title}
                author={novel.author.displayName}
                genre={genreLabel(t, novel.genre)}
                coverUrl={novel.coverUrl}
                coverTone={novel.coverTone}
                reserveTopLeft={isAdultNovel(novel)}
                bare
                fit="contain"
                className="aspect-[3/4] w-full"
              />
              {isAdultNovel(novel) && (
                <AdultBadge className="absolute left-2 top-2" />
              )}
            </div>
            <div className="min-w-0 flex-1 pb-0.5">
              <p className="pr-11 text-[11px] font-bold uppercase tracking-[0.14em] text-ice-bright sm:text-xs">
                {genreLabel(t, novel.genre)}
              </p>
              <h1 className="mt-1.5 break-words font-reader text-[24px] font-bold leading-[1.15] tracking-[-0.01em] text-balance min-[400px]:text-[28px] sm:text-[40px] lg:text-[48px]">
                {novel.title}
              </h1>
              <p className="mt-2 min-w-0 break-words text-[14px] text-white/80 sm:text-[15px]">
                {`${t.by} `}
                {novel.author.id ? (
                  <Link
                    href={`/users/${novel.author.id}`}
                    className="font-semibold text-white underline-offset-4 hover:text-ice-bright hover:underline"
                  >
                    {novel.author.displayName}
                  </Link>
                ) : (
                  <span className="font-semibold text-white">
                    {novel.author.displayName}
                  </span>
                )}
                <NameBadges summary={novel.author.achievements} />
              </p>
              {novel.fanficOf && (
                <p className="mt-1 break-words text-sm font-semibold text-ice-bright">
                  {`${t.fanficOf} `}
                  <Link href={`/novel/${novel.fanficOf.id}`} className="underline-offset-2 hover:underline">
                    {novel.fanficOf.title}
                  </Link>
                  <span className="font-semibold opacity-80">
                    {` ${t.fanficByOriginal.replace("{name}", novel.fanficOf.authorName)}`}
                  </span>
                </p>
              )}
              {/* Rating badge beside the title block. */}
              <span
                className="mt-3 inline-flex items-center gap-1 rounded-full bg-ice-calm px-2.5 py-1 text-[13px] font-bold leading-none tabular-nums text-white"
                title={t.mpRating}
                aria-label={`${t.mpRating} ${formatLikeRating(novel, lang) ?? formatDecimal(0, lang)}`}
              >
                <StarIcon className="h-3.5 w-3.5 shrink-0 text-warning-bright" />
                {formatLikeRating(novel, lang) ?? formatDecimal(0, lang)}
              </span>
              {/* Desktop mockup: statistik + tombol kanan cover,
                  inside the blurred header. */}
              <div className="mt-8 hidden lg:block">{renderActions(true)}</div>
            </div>
          </div>
          {/* Statistik di bar bawah panel header, sejajar rata
              halaman (Rizieq, 2026-12-20) — tempat lama ⋯/Laporkan.
              ⋯ pindah pojok kanan atas header. */}
          <div className="mt-4 border-t border-white/15 pt-4">
            {renderStats(true)}
          </div>
        </div>
      </section>

      {/* Phone: buttons below the header rata halaman; statistik
          sudah di bar bawah panel header. Desktop buttons sit
          inside the header right of the cover. */}
      <section className="border-b border-ink/15 pb-8 text-ink dark:border-white/15 dark:text-white lg:hidden">
        {renderActions(false)}
      </section>

      {/* Body (desktop mockup, Rizieq 2026-12-20): two columns
          rata halaman — sinopsis + tag kiri, daftar bab kanan.
          Phone: one column, same order. */}
      <div className="lg:grid lg:grid-cols-2 lg:gap-x-14">
        <div className="min-w-0">
      {/* Synopsis */}
      {novel.synopsis.trim() !== "" && (
      <section aria-label={t.synopsis} className="mt-10 max-w-3xl">
        <h2 className="aks-section-title">{t.synopsis}</h2>
        <div className="mt-3">
          <SynopsisText
            text={novel.synopsis}
            clampClass="line-clamp-5"
            expandThreshold={420}
            className="font-reader text-[18px] leading-[1.8] text-ink/90 dark:text-white/90"
          />
        </div>
      </section>
      )}

      {/* Fanfic license (Fase 3) */}
      {novel.fanficLicenseEnabled && (
        <section
          aria-label={t.fanficLicenseTitle}
          className="mt-10 max-w-3xl border-l-2 border-ice-deep/50 py-1 pl-5 dark:border-ice-bright/50"
        >
          <h2 className="aks-h2">
            {t.fanficLicenseOpen}
          </h2>
          {novel.fanficAuthorSharePercent !== null &&
            novel.fanficAuthorSharePercent !== undefined && (
              <p className="mt-2 text-[15px] leading-6 text-ink/75 dark:text-white/75">
                {t.fanficListedRate.replace(
                  "{percent}",
                  String(novel.fanficAuthorSharePercent),
                )}
              </p>
            )}
          {novel.fanficLicenseTerms && (
            <p className="aks-meta mt-2 italic">
              {novel.fanficLicenseTerms}
            </p>
          )}
          <div className="mt-4">
            <CreateFanficButton novel={novel} />
          </div>
        </section>
      )}

      {/* Classification as clickable tags (reference layout):
          every chip lands on Jelajahi with that filter active —
          genre/status/language/country use their browse params,
          facet tags use ?tags=<slug> (parseBrowseFilters). */}
      <section aria-label={t.classification} className="mt-12 min-w-0 lg:mt-10">
        <h2 className="aks-section-title">{t.classification}</h2>
        <div className="mt-4 flex w-full flex-wrap gap-2">
          <Link href={`/jelajahi?genre=${encodeURIComponent(novel.genre)}`} className={`${CLASSIFICATION_CHIP} bg-ice text-white hover:bg-ice-deep`}>
            {genreLabel(t, novel.genre)}
          </Link>
          <Link href={`/jelajahi?status=${encodeURIComponent(novel.status)}`} className={`${CLASSIFICATION_CHIP} bg-ice-soft text-ice-deep hover:bg-ice/25 dark:bg-ice/15 dark:text-ice-bright`}>
            {novelStatusLabel(t, novel.status)}
          </Link>
          <Link href={`/jelajahi?language=${novel.language}`} className={`${CLASSIFICATION_CHIP} bg-ink/[0.06] text-ink/80 hover:bg-ink/10 dark:bg-white/[0.08] dark:text-white/80 dark:hover:bg-white/[0.14]`}>
            {novel.language === "en" ? t.languageEn : t.languageId}
          </Link>
          {novel.country && (
            <Link href={`/jelajahi?country=${encodeURIComponent(novel.country)}`} className={`${CLASSIFICATION_CHIP} bg-ink/[0.06] text-ink/80 hover:bg-ink/10 dark:bg-white/[0.08] dark:text-white/80 dark:hover:bg-white/[0.14]`}>
              {countryName(novel.country, lang)}
            </Link>
          )}
          {isAdultNovel(novel) && (
            <span className={`${CLASSIFICATION_CHIP} bg-danger font-bold text-white`}>18+</span>
          )}
          {[
            ...FACET_ORDER,
            ...[...new Set(novel.tags.map((tag) => tag.facet))].filter(
              (facet) => facet !== "genre" && !(FACET_ORDER as readonly string[]).includes(facet),
            ),
          ].flatMap((facet) =>
            novel.tags
              .filter((tag) => tag.facet === facet)
              .map((tag) => (
                <Link
                  key={`${facet}-${tag.slug}`}
                  href={`/jelajahi?tags=${encodeURIComponent(tag.slug)}`}
                  title={FACET_LABEL_KEY[facet] ? String(t[FACET_LABEL_KEY[facet]]) : facet.replace(/_/g, " ")}
                  className={`${CLASSIFICATION_CHIP} bg-ink/[0.06] text-ink/80 hover:bg-ice-soft hover:text-ice-deep dark:bg-white/[0.08] dark:text-white/80 dark:hover:bg-ice/15 dark:hover:text-ice-bright`}
                >
                  {tagLabel(tag, lang)}
                </Link>
              )),
          )}
        </div>
      </section>

      <AudiobookPlayer slug={novel.slug} />
      <NovelAdaptationsSection slug={novel.slug} />
        </div>

      {/* Chapter list: right column on desktop, below on phone. */}
      <section aria-label={t.chapterList} className="mt-12 min-w-0 lg:mt-10">
        <div className="flex items-end gap-4">
          <h2 className="aks-section-title">{t.chapterList}</h2>
          <span
            aria-hidden="true"
            className="mb-2 hidden h-px flex-1 bg-ink/10 dark:bg-white/10 sm:block"
          />
          {!detail.chaptersError && (
            <span className="aks-meta mb-1 tabular-nums">
              {`${chapters.length} ${t.chapters}`}
            </span>
          )}
        </div>
        {detail.chaptersError ? (
          <div role="alert" className="aks-empty mt-6">
            <p className="aks-empty-title">{t.chaptersLoadError}</p>
            <button
              type="button"
              onClick={() => router.refresh()}
              className="aks-btn-primary mt-5"
            >
              {t.retry}
            </button>
          </div>
        ) : chapters.length === 0 ? (
          <div className="aks-empty mt-6">
            <p className="aks-empty-title">{t.noChaptersYet}</p>
          </div>
        ) : (
          <>
          {/* Fixed-layout chapter table (Rizieq, 2026-12-18): fixed
              columns — chapter title+meta, free/locked status, arrow —
              same widths every row and page. Desktop right column:
              20 per page stacked (first 10, then next 10); phone:
              one table of 10. */}
          <div className="mt-4">
            {[visibleChapters.slice(0, 10), visibleChapters.slice(10, 20)].map(
              (half, halfIndex) =>
                half.length === 0 ? null : (
                  <table
                    key={halfIndex}
                    className={`w-full table-fixed border-t border-ink/10 dark:border-white/10 ${halfIndex === 1 ? "hidden lg:table" : ""}`}
                  >
                    <colgroup>
                      <col />
                      <col className="w-[84px] min-[480px]:w-[132px]" />
                      <col className="w-7" />
                    </colgroup>
                    <tbody>
                      {half.map((chapter) => (
                        <tr
                          key={chapter.id}
                          onClick={(e) => {
                            // The title link navigates itself;
                            // pushing here too double-navigates.
                            if ((e.target as HTMLElement).closest("a")) return;
                            router.push(localizedHref(`/novel/${novel.id}/chapter/${chapter.number}`));
                          }}
                          className="group cursor-pointer border-b border-ink/[0.07] transition-colors hover:bg-ink/[0.03] dark:border-white/[0.07] dark:hover:bg-white/[0.04]"
                        >
                          <td className="px-2 py-3">
                            <Link
                              href={`/novel/${novel.id}/chapter/${chapter.number}`}
                              className="block truncate text-[15px] font-semibold leading-snug text-ink transition group-hover:text-ice-deep dark:text-white dark:group-hover:text-ice-bright"
                            >
                              {formatChapterTitle(chapter.chapterLabel, chapter.number, chapter.title)}
                            </Link>
                            {(chapter.wordCount > 0 || chapter.publishedAt) && (
                              <span className="aks-meta mt-0.5 block truncate tabular-nums">
                                {`${chapter.wordCount > 0 ? `${formatCount(chapter.wordCount, lang)} ${t.words}` : ""}${chapter.wordCount > 0 && chapter.publishedAt ? " · " : ""}${chapter.publishedAt ? relativeTime(chapter.publishedAt, lang) : ""}`}
                              </span>
                            )}
                          </td>
                          <td className="px-1 py-3 text-right">
                            {chapter.isLocked ? (
                              <span className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap text-xs font-semibold text-ice-deep dark:text-ice-bright">
                                <LockIcon />
                                <span className="hidden min-[480px]:inline">{`${t.locked} · `}</span>
                                {`${formatCount(chapter.unlockCostCoins, lang)} ${t.coins}`}
                              </span>
                            ) : (
                              <span className="aks-badge bg-ink/[0.05] text-ink/55 dark:bg-white/[0.07] dark:text-white/55">
                                {t.free}
                              </span>
                            )}
                          </td>
                          <td className="py-3 pr-2 text-right">
                            <span
                              aria-hidden="true"
                              className="inline-block font-semibold text-ink/30 transition group-hover:translate-x-0.5 group-hover:text-ice-deep dark:text-white/30 dark:group-hover:text-ice-bright"
                            >
                              {"\u2192"}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ),
            )}
          </div>
          {chapterPages > 1 && (
            <nav
              aria-label={t.chapterList}
              className="mt-4 flex flex-wrap items-center justify-center gap-1"
            >
              {(
                [
                  { label: "«", aria: t.wr2PageFirst, page: 1, disabled: currentChapterPage <= 1, edge: true },
                  { label: "‹", aria: t.wr2PagePrev, page: currentChapterPage - 1, disabled: currentChapterPage <= 1, edge: false },
                ] as const
              ).map((btn) => (
                <button
                  key={btn.label}
                  type="button"
                  aria-label={btn.aria}
                  disabled={btn.disabled}
                  onClick={() => setChapterPage(btn.page)}
                  className={`${btn.edge ? "hidden min-[480px]:flex" : "flex"} min-h-[44px] min-w-[44px] items-center justify-center rounded-lg px-2 text-sm font-semibold tabular-nums text-ink/70 transition hover:bg-ink/[0.04] disabled:opacity-35 dark:text-white/70 dark:hover:bg-white/[0.06]`}
                >
                  {btn.label}
                </button>
              ))}
              {paginationWindow(currentChapterPage, chapterPages).map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-current={n === currentChapterPage ? "page" : undefined}
                  onClick={() => setChapterPage(n)}
                  className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg px-2 text-sm font-semibold tabular-nums transition ${
                    n === currentChapterPage
                      ? "bg-ice-calm text-white"
                      : "text-ink/70 hover:bg-ink/[0.04] dark:text-white/70 dark:hover:bg-white/[0.06]"
                  }`}
                >
                  {n}
                </button>
              ))}
              {(
                [
                  { label: "›", aria: t.wr2PageNext, page: currentChapterPage + 1, disabled: currentChapterPage >= chapterPages, edge: false },
                  { label: "»", aria: t.wr2PageLast, page: chapterPages, disabled: currentChapterPage >= chapterPages, edge: true },
                ] as const
              ).map((btn) => (
                <button
                  key={btn.label}
                  type="button"
                  aria-label={btn.aria}
                  disabled={btn.disabled}
                  onClick={() => setChapterPage(btn.page)}
                  className={`${btn.edge ? "hidden min-[480px]:flex" : "flex"} min-h-[44px] min-w-[44px] items-center justify-center rounded-lg px-2 text-sm font-semibold tabular-nums text-ink/70 transition hover:bg-ink/[0.04] disabled:opacity-35 dark:text-white/70 dark:hover:bg-white/[0.06]`}
                >
                  {btn.label}
                </button>
              ))}
            </nav>
          )}
          </>
        )}
      </section>
      </div>

      <FansartSection novelId={novel.id} />

      {user && user.id !== novel.author.id && (
        <CreateFanficButton
          novel={novel}
          controlledOpen={fanficOpen}
          onOpenChange={setFanficOpen}
        />
      )}
      {offerOpen && (
        <ServiceOfferDialog novel={novel} onClose={() => setOfferOpen(false)} />
      )}
      {listModalOpen && (
        <AddToReadingListModal
          slug={novel.slug}
          novelTitle={novel.title}
          onClose={() => setListModalOpen(false)}
        />
      )}
    </div>
  );
}

/** Fansart & Cosplay section (Rizieq 2026-12-20): grid gambar
 *  post fansart/cosplay novel ini, klik ke post di Komunitas
 *  (gift + report di sana). 18+ terkunci tampil placeholder,
 *  18+ berhak tampil blur sampai diketuk di post-nya. */
function FansartSection({ novelId }: { novelId: string }) {
  const { t } = useI18n();
  const [posts, setPosts] = useState<CommunityPost[] | null>(null);
  useEffect(() => {
    let alive = true;
    fetchPosts({ novelId, kind: "fanwork", limit: 12, offset: 0 })
      .then((page) => {
        if (alive) setPosts(page.items);
      })
      .catch(() => {
        if (alive) setPosts([]);
      });
    return () => {
      alive = false;
    };
  }, [novelId]);
  if (posts === null || posts.length === 0) return null;
  return (
    <section aria-label={t["post.fansartSection"]} className="mt-12 min-w-0">
      <h2 className="aks-section-title">{t["post.fansartSection"]}</h2>
      <span
        aria-hidden="true"
        className="mt-2 block h-[2px] w-14 rounded-full bg-ice"
      />
      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {posts.map((post) => (
          <Link
            key={post.id}
            href={`/komunitas?post=${encodeURIComponent(post.id)}`}
            className="group min-w-0 overflow-hidden rounded-2xl border border-ink/10 bg-white shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ice dark:border-white/10 dark:bg-graphite-surface"
          >
            <span className="relative block aspect-[4/3] overflow-hidden bg-graphite">
              {post.imageUrl ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={post.imageUrl}
                  alt=""
                  loading="lazy"
                  onError={(e) => { e.currentTarget.style.display = "none"; }}
                  className={`h-full w-full object-cover ${
                    post.isAdult ? "scale-110 blur-xl" : ""
                  }`}
                />
              ) : (
                <span className="flex h-full w-full items-center justify-center text-white">
                  <span className="rounded-full bg-danger px-3 py-1 text-sm font-extrabold">
                    {t["post.adultBadge"]}
                  </span>
                </span>
              )}
              <span className="absolute left-2 top-2 rounded-full bg-ice-deep px-2 py-0.5 text-[11px] font-bold text-white">
                {post.kind === "fansart"
                  ? t["post.kindFansart"]
                  : t["post.kindCosplay"]}
              </span>
              {post.isAdult && (
                <span className="absolute right-2 top-2 rounded-full bg-danger px-2 py-0.5 text-[11px] font-bold text-white">
                  {t["post.adultBadge"]}
                </span>
              )}
            </span>
            <span className="block truncate px-3 py-2.5 text-sm font-semibold text-ink dark:text-white">
              {post.author.displayName}
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}

export function NovelNotFound() {
  const { t } = useI18n();
  return (
    <div className="aks-empty mx-auto my-16 max-w-lg">
      <h1 className="aks-page-title">{t.notFoundTitle}</h1>
      <p className="aks-page-sub">{t.notFoundBody}</p>
      <Link href="/" className="aks-btn-primary mt-7">
        {t.backHome}
      </Link>
    </div>
  );
}
