"use client";

// /library: saved books in the standard cover cards; clicking a
// card opens the novel detail page. Each entry with progress
// shows its last chapter + percent and a Lanjut Baca button.

import Link from "@/components/LocaleLink";
import { useEffect, useMemo, useRef, useState } from "react";
import { LogoMark } from "@/components/Logo";
import { NovelCard } from "@/components/NovelCard";
import { ReadingListsSection } from "@/components/ReadingLists";
import { useAuth } from "@/lib/auth";
import { formatChapterTitle } from "@/lib/formatChapter";
import { formatCount, useI18n } from "@/lib/i18n";
import { withLocale } from "@/lib/locale";
import { useLibrary } from "@/lib/library";

// Same column rhythm as the homepage grids (3 / 4 / 5) so covers sit
// at a balanced width at every breakpoint instead of a narrow
// centered island on desktop.
const gridClass =
  "aks-stagger grid grid-cols-2 gap-x-4 gap-y-8 min-[480px]:grid-cols-3 sm:grid-cols-4 sm:gap-x-6 lg:grid-cols-5";

/**
 * Whole-novel progress for display. A started novel never shows 0%
 * (chapter 1 of 60 rounds to 0, which read as "progress not
 * recorded"); the within-chapter percent is not shown here.
 */
function displayPercent(lastRead: { overallPercent: number } | null): number {
  if (!lastRead) return 0;
  return Math.min(100, Math.max(1, Math.round(lastRead.overallPercent)));
}

export function LibraryClient() {
  const { t, lang } = useI18n();
  const { user, loading: authLoading } = useAuth();
  const { entries, loading, loadError, refresh, toggle, pending } = useLibrary();
  const [removeError, setRemoveError] = useState(false);
  const [confirmSlug, setConfirmSlug] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"recent" | "title" | "progress">("recent");
  // Search + sort once the shelf outgrows one screen; the default
  // order stays the provider's (most recent activity first).
  const visibleEntries = useMemo(() => {
    if (!entries) return [];
    const q = query.trim().toLowerCase();
    const filtered = q
      ? entries.filter(
          (entry) =>
            entry.novel.title.toLowerCase().includes(q) ||
            entry.novel.author.displayName.toLowerCase().includes(q),
        )
      : [...entries];
    if (sort === "title") {
      filtered.sort((a, b) =>
        a.novel.title.localeCompare(b.novel.title, lang === "id" ? "id-ID" : "en-US"),
      );
    } else if (sort === "progress") {
      filtered.sort(
        (a, b) =>
          (b.lastRead?.overallPercent ?? -1) -
          (a.lastRead?.overallPercent ?? -1),
      );
    } else {
      const stamp = (e: (typeof entries)[number]) =>
        Date.parse(e.lastRead?.updatedAt ?? e.savedAt ?? "") || 0;
      filtered.sort((a, b) => stamp(b) - stamp(a));
    }
    return filtered;
  }, [entries, query, sort, lang]);

  // The provider cache loads once per session; visiting /library is
  // the moment to reconcile it (novels read/auto-saved since, or on
  // another device, must appear). Cached entries stay on screen
  // while this runs — the skeleton only shows with nothing cached.
  const refreshedForRef = useRef<string | null>(null);
  useEffect(() => {
    if (!user || refreshedForRef.current === user.id) return;
    refreshedForRef.current = user.id;
    void refresh();
  }, [user, refresh]);

  return (
    <div className="pb-4 pt-6 sm:pt-8">
      <h1 className="aks-page-title">
        {t.libraryTitle}
      </h1>
      <p className="aks-page-sub">
        {t.librarySubtitle}
      </p>
      <span aria-hidden="true" className="mt-6 block border-b border-ink/15 dark:border-white/15" />

      {authLoading || (user && entries === null && loading) ? (
        // Route-skeleton pattern: cover-shaped placeholders, label
        // for assistive tech only, no visible loading line.
        <div role="status" aria-label={t.libraryLoading} aria-busy="true" className="mt-8">
          <span className="sr-only">{t.libraryLoading}</span>
          <div aria-hidden="true" className={gridClass}>
            {Array.from({ length: 10 }).map((_, i) => (
              <div key={i} className={i >= 8 ? "hidden lg:block" : i >= 4 ? "hidden sm:block" : undefined}>
                <div className="aks-skeleton aspect-[2/3] w-full" />
                <div className="aks-skeleton mt-3 h-4 w-3/4" />
              </div>
            ))}
          </div>
        </div>
      ) : !user ? (
        <div className="mt-10 grid gap-10 lg:grid-cols-2 lg:items-center lg:gap-16">
          <div>
            <h2 className="aks-section-title">
              {lang === "id" ? "Novel yang kamu simpan" : "Novels you have saved"}
            </h2>
            <ol className="mt-5 divide-y divide-ink/[0.07] border-y border-ink/10 text-[15px] leading-relaxed text-ink/80 dark:divide-white/[0.07] dark:border-white/10 dark:text-white/80">
              {(lang === "id"
                ? [
                    "Simpan novel dari halaman detail atau kartu novel.",
                    "Posisi terakhir membaca tercatat otomatis per bab.",
                    "Lanjut baca dari Perpustakaan kapan pun, di perangkat mana pun.",
                  ]
                : [
                    "Save novels from their detail page or card.",
                    "Your last-read position is kept per chapter, automatically.",
                    "Pick up from your Library anytime, on any device.",
                  ]).map((step, i) => (
                <li key={step} className="flex gap-3 py-3">
                  <span aria-hidden="true" className="shrink-0 font-semibold tabular-nums text-ice-deep dark:text-ice-bright">
                    {`${i + 1}. `}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
            <p className="mt-4 text-[15px] leading-6 text-ink/70 dark:text-white/70">
              {t.libraryLoginBody}
            </p>
            <Link href={`/login?next=${encodeURIComponent(withLocale("/library", lang))}`} className="aks-btn-primary mt-5">
              {t.login}
            </Link>
          </div>
          <LogoMark className="hidden h-28 w-28 shrink-0 justify-self-center lg:block" />
        </div>
      ) : entries === null && loadError ? (
        <div className="aks-empty mt-8 max-w-xl">
          <p role="alert" className="aks-empty-title">{t.libraryLoadError}</p>
          <button type="button" onClick={() => void refresh()} className="aks-btn-primary mt-5">
            {t.retry}
          </button>
        </div>
      ) : entries !== null && entries.length === 0 ? (
        <div className="mt-10 grid gap-10 lg:grid-cols-2 lg:items-center lg:gap-16">
          <div>
            <h2 className="aks-section-title">
              {t.libraryEmpty}
            </h2>
            <p className="aks-page-sub max-w-md">
              {t.libraryEmptyHint}
            </p>
            <ol className="mt-5 divide-y divide-ink/[0.07] border-y border-ink/10 text-[15px] leading-relaxed text-ink/80 dark:divide-white/[0.07] dark:border-white/10 dark:text-white/80">
              {(lang === "id"
                ? [
                    "Buka katalog, lalu pilih novel.",
                    "Buka novelnya, lalu pilih “Baca Nanti”.",
                    "Novelnya muncul di sini lengkap dengan posisi bacamu.",
                  ]
                : [
                    "Browse the catalog and pick a novel.",
                    "Open the novel, then choose “Read Later”.",
                    "It will appear here with your reading position.",
                  ]).map((step, i) => (
                <li key={step} className="flex gap-3 py-3">
                  <span aria-hidden="true" className="shrink-0 font-semibold tabular-nums text-ice-deep dark:text-ice-bright">
                    {`${i + 1}. `}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link href="/jelajahi" className="aks-btn-primary">
                {`${t.browseTitle} →`}
              </Link>
              <Link href="/jelajahi?sort=popular" className="aks-btn-secondary">
                {t.popular}
              </Link>
            </div>
          </div>
          <LogoMark className="hidden h-28 w-28 shrink-0 justify-self-center lg:block" />
        </div>
      ) : entries !== null ? (
        <>
          <p className="aks-meta mt-6 tabular-nums">
            {t.libraryCount.replace("{count}", formatCount(entries.length, lang))}
          </p>
          {entries.length > 4 && (
            <div className="mt-4 flex gap-2">
              <input
                type="search"
                autoComplete="off"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  lang === "id"
                    ? "Cari judul atau penulis…"
                    : "Search title or author…"
                }
                aria-label={
                  lang === "id"
                    ? "Cari di Perpustakaan"
                    : "Search your Library"
                }
                className="aks-input mt-0 min-w-0 flex-1"
              />
              <select
                value={sort}
                onChange={(e) =>
                  setSort(e.target.value as "recent" | "title" | "progress")
                }
                aria-label={lang === "id" ? "Urutkan" : "Sort by"}
                className="aks-input mt-0 w-auto shrink-0"
              >
                <option value="recent">
                  {lang === "id" ? "Terbaru" : "Recent"}
                </option>
                <option value="title">
                  {lang === "id" ? "Judul A–Z" : "Title A–Z"}
                </option>
                <option value="progress">
                  {lang === "id" ? "Progres" : "Progress"}
                </option>
              </select>
            </div>
          )}
          {removeError && (
            <p role="alert" className="mt-3 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-medium text-danger dark:border-danger-bright/30 dark:bg-danger/10 dark:text-danger-bright">
              {lang === "id"
                ? "Gagal menghapus dari Perpustakaan. Coba lagi."
                : "Could not remove from Library. Please try again."}
            </p>
          )}
          {visibleEntries.length === 0 ? (
            <div className="aks-empty mt-6 max-w-xl">
              <p className="aks-empty-title">
                {lang === "id"
                  ? "Tidak ada novel yang cocok."
                  : "No novels match your search."}
              </p>
              <button
                type="button"
                onClick={() => setQuery("")}
                className="aks-btn-secondary mt-5"
              >
                {lang === "id" ? "Hapus Pencarian" : "Clear Search"}
              </button>
            </div>
          ) : (
          <div className={`mt-4 ${gridClass}`}>
            {visibleEntries.map((entry) => (
              <NovelCard
                key={entry.novel.id}
                novel={entry.novel}
                footer={
                  // Fixed-height metadata rows so every card in a row
                  // lines up: 2-line label slot, progress track (empty
                  // when unread), then full-width stacked actions.
                  <div className="mt-auto pt-3">
                    <p className="aks-meta line-clamp-2 min-h-10">
                      {entry.lastRead ? (
                        <>
                          {`${formatChapterTitle(entry.lastRead.chapterLabel, entry.lastRead.chapterNumber, entry.lastRead.chapterTitle)} · ${displayPercent(entry.lastRead)}%`}
                        </>
                      ) : (
                        <span className="text-ink/50 dark:text-white/50">
                          {lang === "id" ? "Belum dibaca" : "Not started yet"}
                        </span>
                      )}
                    </p>
                    <div
                      role="progressbar"
                      aria-valuenow={displayPercent(entry.lastRead)}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={`${t.continueReading}: ${displayPercent(entry.lastRead)}%`}
                      className="mt-2 h-1 overflow-hidden rounded-full bg-ink/[0.08] dark:bg-white/10"
                    >
                      <div
                        className="h-full rounded-full bg-ice-calm dark:bg-ice"
                        style={{
                          width: `${displayPercent(entry.lastRead)}%`,
                        }}
                      />
                    </div>
                    <div className="mt-3 flex flex-col gap-2">
                      <Link
                        href={`/novel/${entry.novel.id}/chapter/${entry.lastRead?.chapterNumber ?? 1}`}
                        className="aks-btn-primary aks-btn-sm w-full"
                      >
                        {entry.lastRead
                          ? `${t.continueReading} →`
                          : lang === "id"
                            ? "Mulai Baca →"
                            : "Start Reading →"}
                      </Link>
                      {confirmSlug === entry.novel.slug ? (
                        <div className="rounded-lg border border-danger/30 bg-danger-soft px-3 py-2.5 dark:border-danger-bright/30 dark:bg-danger/10">
                          <p className="text-[13px] font-semibold leading-snug text-danger dark:text-danger-bright">
                            {lang === "id"
                              ? "Hapus novel ini dari Perpustakaan?"
                              : "Remove this novel from your Library?"}
                          </p>
                          <div className="mt-2 flex gap-2">
                            <button
                              type="button"
                              disabled={pending.has(entry.novel.slug)}
                              aria-label={`${lang === "id" ? "Ya, hapus dari Perpustakaan" : "Yes, remove from Library"}: ${entry.novel.title}`}
                              onClick={() => {
                                setRemoveError(false);
                                toggle(entry.novel)
                                  .then(() => setConfirmSlug(null))
                                  .catch(() => setRemoveError(true));
                              }}
                              className="aks-btn-danger aks-btn-sm flex-1 whitespace-nowrap !px-2"
                            >
                              {lang === "id" ? "Ya, Hapus" : "Yes, Remove"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmSlug(null)}
                              className="aks-btn-ghost aks-btn-sm flex-1 whitespace-nowrap !px-2"
                            >
                              {lang === "id" ? "Batal" : "Cancel"}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={pending.has(entry.novel.slug)}
                          aria-label={`${lang === "id" ? "Hapus" : "Remove"}: ${entry.novel.title}`}
                          onClick={() => setConfirmSlug(entry.novel.slug)}
                          className="aks-btn-ghost aks-btn-sm w-full text-danger hover:bg-danger-soft hover:text-danger dark:text-danger-bright dark:hover:bg-danger/10 dark:hover:text-danger-bright"
                        >
                          {lang === "id" ? "Hapus dari Perpustakaan" : "Remove from Library"}
                        </button>
                      )}
                    </div>
                  </div>
                }
              />
            ))}
          </div>
          )}
        </>
      ) : null}
      <ReadingListsSection />
    </div>
  );
}
