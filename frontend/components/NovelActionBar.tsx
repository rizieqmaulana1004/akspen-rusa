"use client";

// NovelActionBar (audit UI konsistensi 2026-12-16): the ONE primary
// action row for a novel on every public surface — hero slide and
// novel detail render this exact component, in this exact order:
//   Baca (primer) | Perpustakaan | Suka | ⋯
// The ⋯ menu carries the secondary destinations (Lihat Detail when
// not already there, Salin tautan). Surface-specific extras (gift,
// report, plagiarism claim on the detail page) stay as a quiet
// secondary row under the bar, never competing primaries.
// Baca continues from the last-read chapter when the library knows
// one; without chapters there is no Baca button at all.

import Link from "@/components/LocaleLink";
import { useEffect, useRef, useState } from "react";
import { LikeButton } from "@/components/LikeButton";
import { AddToReadingListModal } from "@/components/ReadingLists";
import { useAuth } from "@/lib/auth";
import { LibraryToggleButton } from "@/components/LibraryToggleButton";
import { useI18n } from "@/lib/i18n";
import { withLocale } from "@/lib/locale";
import { useLibrary } from "@/lib/library";
import type { Novel } from "@/lib/mock";

export function NovelActionBar({
  novel,
  /** First readable chapter number; null/undefined hides Baca. */
  firstChapter,
  /** True on the detail page itself: ⋯ then skips Lihat Detail. */
  onDetailPage = false,
  /** Hero: Lihat Detail is a real button in the row (Maulana
   * 2026-12-16: inside ⋯ it clipped at the carousel's bottom
   * overflow), and the ⋯ menu opens upward for the same reason. */
  showDetailButton = false,
  menuPlacement = "down",
  className = "",
}: {
  novel: Novel;
  firstChapter?: number | null;
  onDetailPage?: boolean;
  showDetailButton?: boolean;
  menuPlacement?: "down" | "up";
  className?: string;
}) {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const [listModalOpen, setListModalOpen] = useState(false);
  const { entryFor } = useLibrary();
  const [menuOpen, setMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const lastRead = entryFor(novel.slug)?.lastRead ?? null;
  const chapterCount = novel.totalChapters || novel.latestChapterNumber || 0;
  const readChapter =
    lastRead?.chapterNumber ??
    (firstChapter !== undefined ? firstChapter : chapterCount > 0 ? 1 : null);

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

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}${withLocale(`/novel/${novel.id}`, lang)}`,
      );
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable: menu simply stays, no fake success.
    }
  }

  const menuItemClass =
    "flex min-h-[44px] w-full items-center gap-2.5 rounded-md px-2.5 text-left text-sm font-semibold text-ink/85 transition-colors duration-150 hover:bg-ink/[0.04] hover:text-ink dark:text-white/85 dark:hover:bg-white/[0.06] dark:hover:text-white";

  return (
    <div
      className={`flex flex-wrap items-start gap-2.5 [&>*]:min-w-0 ${className}`}
    >
      {/* Phone layout (screenshot Maulana 2026-12-16): Baca shares
          row 1 with Like + ⋯, Perpustakaan takes its own full row
          below — the old 50/50 split squeezed "Tambah ke
          Perpustakaan" into half width and the labels overlapped.
          From sm up everything returns to one row in DOM order. */}
      {readChapter !== null && readChapter > 0 && (
        <Link
          href={`/novel/${novel.id}/chapter/${readChapter}`}
          className={`aks-btn-primary order-1 min-w-[6.5rem] flex-1 whitespace-nowrap !px-3 text-center leading-tight sm:order-none sm:flex-none sm:basis-auto sm:!px-5 ${
            showDetailButton ? "basis-[42%]" : "basis-0"
          }`}
        >
          {`${lastRead ? t.continueReading : t.readNow} →`}
        </Link>
      )}
      {showDetailButton && !onDetailPage && (
        <Link
          href={`/novel/${novel.id}`}
          className="aks-btn-secondary order-2 min-w-[6.5rem] flex-1 basis-[42%] whitespace-nowrap !px-3.5 text-center sm:order-none sm:flex-none sm:basis-auto sm:!px-5"
        >
          {t.viewDetail}
        </Link>
      )}
      <div
        className={`[&>span]:flex [&_button]:w-full [&_button]:text-center [&_button]:leading-tight [&_a]:w-full [&_a]:text-center [&_a]:leading-tight sm:order-none sm:w-auto sm:basis-auto sm:flex-none sm:[&_button]:whitespace-nowrap sm:[&_a]:whitespace-nowrap ${
          showDetailButton
            ? // Guest label ("Masuk untuk Menyimpan") is long: full
              // row on phones instead of wrapping to two lines beside
              // the like button; signed-in label fits the 45% slot.
              user
              ? "order-3 min-w-[8rem] flex-1 basis-[45%]"
              : "order-3 w-full basis-full"
            : "order-4 w-full basis-full"
        }`}
      >
        <LibraryToggleButton novel={novel} />
      </div>
      <LikeButton
        slug={novel.slug}
        initialLikes={novel.likesCount}
        initialLiked={novel.likedByMe}
        compact
        className={`${showDetailButton ? "order-4" : "order-2"} shrink-0 sm:order-none`}
      />
      <div ref={menuRef} className={`relative ${showDetailButton ? "order-5" : "order-3"} shrink-0 sm:order-none`}>
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-label={t.moreActions}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          className="aks-btn-secondary !px-3"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="currentColor"
            className="h-5 w-5"
          >
            <circle cx="5" cy="12" r="1.8" />
            <circle cx="12" cy="12" r="1.8" />
            <circle cx="19" cy="12" r="1.8" />
          </svg>
        </button>
        {menuOpen && (
          <div
            role="menu"
            aria-label={t.moreActions}
            className={`aks-dropdown aks-menu-panel absolute right-0 z-50 ${
              menuPlacement === "up"
                ? "bottom-[calc(100%+8px)]"
                : "top-[calc(100%+8px)]"
            } w-56 max-w-[calc(100vw-32px)] rounded-lg border border-ink/10 bg-white/90 p-1.5 shadow-[0_12px_32px_-16px_rgba(16,24,40,0.30)] backdrop-blur-2xl dark:border-white/10 dark:bg-graphite-surface/90`}
          >
            {!onDetailPage && (
              <Link
                href={`/novel/${novel.id}`}
                onClick={() => setMenuOpen(false)}
                className={menuItemClass}
              >
                {t.viewDetail}
              </Link>
            )}
            {user ? (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setListModalOpen(true);
                }}
                className={menuItemClass}
              >
                {lang === "id" ? "Tambah ke Koleksi" : "Add to Reading List"}
              </button>
            ) : (
              <Link
                href={`/login?next=${encodeURIComponent(withLocale(`/novel/${novel.id}`, lang))}`}
                onClick={() => setMenuOpen(false)}
                className={menuItemClass}
              >
                {lang === "id" ? "Tambah ke Koleksi" : "Add to Reading List"}
              </Link>
            )}
            <button
              type="button"
              onClick={() => void copyLink()}
              className={menuItemClass}
            >
              {copied ? t.linkCopied : t.copyLink}
            </button>
          </div>
        )}
      </div>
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
