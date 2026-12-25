"use client";

// Search dropdown (Maulana, 2026-12-13): the top bar keeps only a
// magnifier icon; clicking it (or Ctrl/Cmd+K) opens this compact
// panel anchored under the top bar, same family as the notification
// and profile dropdowns (~400px, internal scroll, click-outside/Esc
// closes). Empty query shows search
// history (localStorage), most-searched terms (backend aggregation),
// recommendations (popular novels), and popular genres. Typing swaps
// the sections for live results; Enter opens the full results grid on
// the homepage (?q=...). Flat ice blue / graphite, no gradients.

import { useRouter } from "next/navigation";
import { useStudioHost } from "@/components/useStudioHost";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AdultBadge } from "@/components/AdultBadge";
import { formatLikeRating } from "@/components/LikeButton";
import { NovelCover } from "@/components/NovelCover";
import {
  fetchPopularSearches,
  fetchRecommendedNovels,
  logSearch,
  searchAuthors,
  searchNovels,
  type SearchAuthor,
  type PopularSearch,
} from "@/lib/api";
import { genreLabel, useI18n } from "@/lib/i18n";
import { isAdultNovel, type Novel } from "@/lib/mock";
import { profileHref } from "@/lib/profileHref";
import { tagLabel } from "@/lib/tags";
import { useGenreOptions } from "@/lib/useGenreOptions";

const HISTORY_KEY = "novelovia-search-history";
const HISTORY_MAX = 8;

// Legacy seed popular-search terms were English slang ("mc badass",
// "happy ending"); fresh seeds are Indonesian, but existing rows age
// out slowly. Display the ID wording in the ID UI (the click still
// searches the stored term, which matches the same novels).
const POPULAR_TERM_ID: Record<string, string> = {
  "mc badass": "tokoh utama sangar",
  "happy ending": "akhir bahagia",
};

function popularTermLabel(query: string, lang: "id" | "en"): string {
  return lang === "id" ? (POPULAR_TERM_ID[query.toLowerCase()] ?? query) : query;
}

function loadHistory(): string[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === "string").slice(0, HISTORY_MAX)
      : [];
  } catch {
    return [];
  }
}

function saveHistory(items: string[]): void {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, HISTORY_MAX)));
  } catch {
    // Storage unavailable: history simply does not persist.
  }
}

/** Result-row cover with the 18+ pill when the story is adult. */
function SearchCover({ novel }: { novel: Novel }) {
  const { t } = useI18n();
  return (
    <span className="relative block shrink-0">
      <NovelCover
        title={novel.title}
        author={novel.author.displayName}
        genre={genreLabel(t, novel.genre)}
        coverUrl={novel.coverUrl}
        coverTone={novel.coverTone}
        bare
        compact
        className="aspect-[2/3] w-10 rounded-md"
      />
      {isAdultNovel(novel) && (
        <AdultBadge className="absolute left-0.5 top-0.5" />
      )}
    </span>
  );
}

/* ---------- small flat icons ---------- */

function Icon({ path, className = "h-5 w-5" }: { path: ReactNode; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`${className} shrink-0`}
    >
      {path}
    </svg>
  );
}

const ICON = {
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.8-3.8" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6L6 18" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3.5 2" />
    </>
  ),
  // Lucide "flame": outer flame with the inner tongue — the previous
  // single smooth outline read as a water droplet at small sizes.
  flame: (
    <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z" />
  ),
  star: (
    <path
      fill="currentColor"
      stroke="none"
      d="M12 2.5l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.3l-5.8 3.1 1.1-6.5L2.6 9.3l6.5-.9z"
    />
  ),
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
} as const;

function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 px-1">
      <h3 className="aks-stat-label">
        {children}
      </h3>
      {action}
    </div>
  );
}

export function SearchCard({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, lang } = useI18n();
  // Admin-managed genres (GET /tags facet "genre", DB labels),
  // fetched when the card opens; canonical list as fallback.
  const genreOptions = useGenreOptions(open);
  const router = useRouter();
  const { href: localizedHref } = useStudioHost();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Novel[]>([]);
  const [authors, setAuthors] = useState<SearchAuthor[]>([]);
  const [resultsMock, setResultsMock] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const [active, setActive] = useState(-1);
  const [history, setHistory] = useState<string[]>([]);
  const [popular, setPopular] = useState<PopularSearch[]>([]);
  const [recommended, setRecommended] = useState<Novel[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const seqRef = useRef(0);

  // On open: fresh query, load sections, autofocus, lock scroll, Esc.
  useEffect(() => {
    if (!open) return;
    setQuery("");
    setResults([]);
    setAuthors([]);
    setActive(-1);
    setHistory(loadHistory());
    let cancelled = false;
    void fetchPopularSearches().then((p) => {
      if (!cancelled) setPopular(p);
    });
    void fetchRecommendedNovels().then((n) => {
      if (!cancelled) setRecommended(n);
    });
    const focusTimer = setTimeout(() => inputRef.current?.focus(), 60);
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      cancelled = true;
      clearTimeout(focusTimer);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  // Debounced live results (backend `q` filter, mock fallback in api.ts).
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults([]);
      setAuthors([]);
      setResultsMock(false);
      setSearchError(false);
      setLoading(false);
      setActive(-1);
      return;
    }
    setLoading(true);
    setSearchError(false);
    setActive(-1);
    const seq = ++seqRef.current;
    const timer = setTimeout(() => {
      Promise.all([searchNovels(q), searchAuthors(q)])
        .then(([{ novels, mock }, foundAuthors]) => {
          if (seqRef.current !== seq) return;
          setResults(novels);
          setAuthors(foundAuthors);
          setResultsMock(mock);
        })
        .catch(() => {
          if (seqRef.current !== seq) return;
          setResults([]);
          setAuthors([]);
          setResultsMock(false);
          setSearchError(true);
        })
        .finally(() => {
          if (seqRef.current === seq) setLoading(false);
        });
    }, 250);
    return () => clearTimeout(timer);
  }, [query, retryNonce]);

  if (!open) return null;

  const typing = query.trim().length > 0;

  function remember(q: string) {
    const term = q.trim();
    if (!term) return;
    const next = [
      term,
      ...loadHistory().filter((h) => h.toLowerCase() !== term.toLowerCase()),
    ].slice(0, HISTORY_MAX);
    saveHistory(next);
    setHistory(next);
    logSearch(term);
  }

  /** Submit a search: history + backend log + homepage results grid. */
  function commitSearch(q: string) {
    const term = q.trim();
    if (!term) return;
    remember(term);
    onClose();
    router.push(localizedHref(`/jelajahi?q=${encodeURIComponent(term)}`));
  }

  function openNovel(novel: Novel, fromQuery: boolean) {
    if (fromQuery) remember(query);
    onClose();
    router.push(localizedHref(`/novel/${novel.id}`));
  }

  function removeHistory(term: string) {
    const next = history.filter((h) => h !== term);
    saveHistory(next);
    setHistory(next);
  }

  function clearHistory() {
    saveHistory([]);
    setHistory([]);
  }

  function onInputKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (typing && results.length > 0 && active >= 0) openNovel(results[active], true);
      else commitSearch(query);
    }
  }

  const rowClass = (isActive: boolean) =>
    `flex min-h-[52px] w-full items-center gap-3 rounded-md px-2 py-2 text-left transition-colors ${
      isActive ? "bg-ice-soft/80 dark:bg-ice/15" : "hover:bg-ink/[0.03] dark:hover:bg-white/[0.04]"
    }`;

  return (
    <div className="fixed inset-0 z-[60]" role="dialog" aria-label={t.searchLabel}>
      {/* Click-outside layer: transparent, like the other dropdowns. */}
      <button
        type="button"
        aria-label={t.searchClose}
        onClick={onClose}
        className="absolute inset-0 h-full w-full cursor-default"
      />
      <div className="pointer-events-none relative flex justify-end px-3 sm:px-4">
        <div className="aks-dropdown pointer-events-auto mt-[60px] flex max-h-[min(640px,calc(100dvh-72px))] w-[min(430px,100%)] flex-col overflow-hidden rounded-[18px] border border-ink/10 bg-white/85 shadow-[0_14px_36px_rgba(15,44,66,0.14)] backdrop-blur-xl dark:border-white/10 dark:bg-graphite-surface/85">
          {/* Input row */}
          <div className="flex items-center gap-2 border-b border-ink/10 px-4 py-3 dark:border-white/10">
            <div className="flex min-w-0 flex-1 items-center gap-2 rounded-full border border-ink/15 bg-white/70 px-4 dark:border-white/15 dark:bg-white/[0.06]">
            <span className="shrink-0 text-ink/45 dark:text-white/45">
              <Icon path={ICON.search} className="h-5 w-5" />
            </span>
            <label className="sr-only" htmlFor="novelovia-search">
              {t.searchLabel}
            </label>
            <input
              ref={inputRef}
              id="novelovia-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onInputKeyDown}
              placeholder={t.searchPlaceholder}
              role="combobox"
              aria-expanded={typing}
              aria-controls="novelovia-search-results"
              aria-activedescendant={active >= 0 ? `novelovia-search-opt-${active}` : undefined}
              autoComplete="off"
              className="min-h-[44px] min-w-0 flex-1 bg-transparent text-base font-medium text-ink outline-none placeholder:text-ink/40 dark:text-white dark:placeholder:text-white/40 sm:text-[15px]"
            />
            {query && (
              <button
                type="button"
                aria-label={t.searchClear}
                onClick={() => setQuery("")}
                className="aks-icon-btn"
              >
                <Icon path={ICON.close} className="h-[18px] w-[18px]" />
              </button>
            )}
            </div>
            <button
              type="button"
              aria-label={t.searchClose}
              onClick={onClose}
              className="aks-icon-btn shrink-0 rounded-full border border-ink/10 dark:border-white/10"
            >
              <Icon path={ICON.close} className="h-[18px] w-[18px]" />
            </button>
          </div>

          {/* Body: live results while typing, discovery sections otherwise */}
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {typing ? (
              <div id="novelovia-search-results" role="listbox" aria-label={t.searchLabel}>
                {loading && results.length === 0 ? (
                  <p role="status" className="aks-meta px-2 py-3">
                    {t.searchSearching}
                  </p>
                ) : searchError ? (
                  <div className="px-2 py-3">
                    <p role="alert" className="text-sm font-medium text-danger dark:text-danger-bright">
                      {t.searchError}
                    </p>
                    <button
                      type="button"
                      onClick={() => setRetryNonce((n) => n + 1)}
                      className="aks-btn-secondary aks-btn-sm mt-3"
                    >
                      {lang === "id" ? "Coba lagi" : "Try again"}
                    </button>
                  </div>
                ) : results.length === 0 && authors.length === 0 ? (
                  <div className="px-2 py-3">
                    <p className="aks-empty-sub">{t.searchEmpty}</p>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        router.push(localizedHref("/jelajahi"));
                      }}
                      className="aks-btn-secondary aks-btn-sm mt-3"
                    >
                      {t.browseTitle}
                    </button>
                  </div>
                ) : (
                  <>
                    {resultsMock && (
                      <p role="status" className="aks-meta mx-1 mb-2 border-l-2 border-ice-deep/50 py-0.5 pl-2.5 dark:border-ice-bright/50">
                        {t.mockNotice}
                      </p>
                    )}
                    {results.length > 0 && (
                      <h3 className="aks-stat-label px-2 pb-1 pt-1">{t.searchGroupNovels}</h3>
                    )}
                    {results.map((novel, i) => (
                      <button
                        key={novel.id}
                        id={`novelovia-search-opt-${i}`}
                        type="button"
                        role="option"
                        aria-selected={i === active}
                        onMouseEnter={() => setActive(i)}
                        onClick={() => openNovel(novel, true)}
                        className={rowClass(i === active)}
                      >
                        <SearchCover novel={novel} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-reader text-[16px] font-semibold leading-snug text-ink dark:text-white">
                            {`${novel.title} `}
                          </span>
                          <span className="aks-meta block truncate">
                            {`${novel.author.displayName} · ${genreLabel(t, novel.genre)}${formatLikeRating(novel, lang) !== null ? ` · ★ ${formatLikeRating(novel, lang)}` : ""}`}
                          </span>
                        </span>
                      </button>
                    ))}
                    {authors.length > 0 && (
                      <>
                        <h3 className="aks-stat-label px-2 pb-1 pt-3">{t.searchGroupAuthors}</h3>
                        {authors.map((author) => (
                          <button
                            key={author.id}
                            type="button"
                            onClick={() => {
                              remember(query);
                              onClose();
                              router.push(localizedHref(profileHref(author.username, author.id)));
                            }}
                            className={rowClass(false)}
                          >
                            {author.avatarUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={author.avatarUrl} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover" />
                            ) : (
                              <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-ice-calm text-[13px] font-bold text-white">
                                {author.displayName.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("")}
                              </span>
                            )}
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[15px] font-semibold leading-snug text-ink dark:text-white">{author.displayName}</span>
                              {author.username && <span className="aks-meta block truncate">@{author.username}</span>}
                            </span>
                          </button>
                        ))}
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => commitSearch(query)}
                      className="mt-1 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md border-t border-ink/10 px-3 text-sm font-semibold text-ice-deep transition-colors hover:bg-ink/[0.03] dark:border-white/10 dark:text-ice-bright dark:hover:bg-white/[0.04]"
                    >
                      {t.searchSeeAll}
                      <Icon path={ICON.arrow} className="h-[18px] w-[18px]" />
                    </button>
                  </>
                )}
              </div>
            ) : (
              <div className="flex flex-col gap-6">
                {history.length > 0 && (
                  <section aria-label={t.searchHistory}>
                    <SectionTitle
                      action={
                        <button
                          type="button"
                          onClick={clearHistory}
                          className="min-h-[44px] rounded-md px-2 text-[13px] font-semibold text-ink/55 transition hover:text-ice-deep dark:text-white/55 dark:hover:text-ice-bright"
                        >
                          {t.searchHistoryClear}
                        </button>
                      }
                    >
                      {t.searchHistory}
                    </SectionTitle>
                    <div className="mt-2 flex flex-wrap gap-1.5 px-1">
                      {history.map((term) => (
                        <span key={term} className="inline-flex max-w-full items-center gap-1 rounded-full border border-ink/15 py-1 pl-3 pr-1 dark:border-white/15">
                          <button type="button" onClick={() => commitSearch(term)} className="min-h-[32px] min-w-0 truncate text-sm font-medium text-ink/85 hover:text-ice-deep dark:text-white/85 dark:hover:text-ice-bright">
                            {term}
                          </button>
                          <button type="button" aria-label={`${t.searchHistoryRemove}: ${term}`} onClick={() => removeHistory(term)} className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-ink/45 hover:text-ice-deep dark:text-white/45 dark:hover:text-ice-bright">
                            <Icon path={ICON.close} className="h-4 w-4" />
                          </button>
                        </span>
                      ))}
                    </div>
                  </section>
                )}

                {popular.length > 0 && (
                  <section aria-label={t.searchPopular}>
                    <SectionTitle>{t.searchPopular}</SectionTitle>
                    <ol className="mt-1 grid sm:grid-cols-2">
                      {popular.map((item, i) => (
                        <li key={item.query}>
                          <button
                            type="button"
                            onClick={() => commitSearch(item.query)}
                            className="flex min-h-[44px] w-full items-center gap-3 rounded-md px-2 text-left transition-colors hover:bg-ink/[0.03] dark:hover:bg-white/[0.04]"
                          >
                            <span
                              aria-hidden="true"
                              className={`w-5 shrink-0 text-center font-reader text-[16px] font-semibold tabular-nums ${
                                i < 3
                                  ? "text-ice-deep dark:text-ice-bright"
                                  : "text-ink/40 dark:text-white/40"
                              }`}
                            >
                              {i + 1}
                            </span>
                            <span className="min-w-0 flex-1 truncate text-[15px] font-medium text-ink/85 dark:text-white/85">
                              {popularTermLabel(item.query, lang)}
                            </span>
                            {i < 3 && (
                              <span className="text-ice-deep dark:text-ice-bright">
                                <Icon path={ICON.flame} className="h-[18px] w-[18px]" />
                              </span>
                            )}
                          </button>
                        </li>
                      ))}
                    </ol>
                  </section>
                )}

                {recommended.length > 0 && (
                  <section aria-label={t.searchRecommended}>
                    <SectionTitle>{t.searchRecommended}</SectionTitle>
                    <div className="mt-1">
                      {recommended.map((novel) => (
                        <button
                          key={novel.id}
                          type="button"
                          onClick={() => openNovel(novel, false)}
                          className={rowClass(false)}
                        >
                          <SearchCover novel={novel} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-reader text-[16px] font-semibold leading-snug text-ink dark:text-white">
                              {`${novel.title} `}
                            </span>
                            <span className="aks-meta block truncate">
                              {`${novel.author.displayName} · ${genreLabel(t, novel.genre)}${formatLikeRating(novel, lang) !== null ? ` · ★ ${formatLikeRating(novel, lang)}` : ""}`}
                            </span>
                          </span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                <section aria-label={t.searchGenres}>
                  <SectionTitle>{t.searchGenres}</SectionTitle>
                  <div className="mt-2.5 flex flex-wrap gap-1.5 px-1 pb-1">
                    {genreOptions.map((genre) => (
                      <button
                        key={genre.slug}
                        type="button"
                        onClick={() => {
                          onClose();
                          router.push(localizedHref(`/jelajahi?genre=${encodeURIComponent(genre.slug)}`));
                        }}
                        className="aks-pill"
                      >
                        {tagLabel(genre, lang)}
                      </button>
                    ))}
                  </div>
                </section>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
