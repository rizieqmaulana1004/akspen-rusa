"use client";

// Wiring dataset panel bersama buat tool kamus/dataset:
// jelajah + cari server-side (q), muat bertahap per offset
// saat scroll, count total dari panel, popup detail dengan
// atribusi source/license. Panel mati/kosong/local_fallback =
// panelActive false, tool menampilkan fallback lokalnya utuh
// (lib/toolsEntries.ts).

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { DictionaryPopup } from "@/components/DictionaryPopup";
import {
  attributionText,
  fetchToolsEntries,
  type DisplayEntry,
  type ToolEntry,
} from "@/lib/toolsEntries";

export interface PanelEntriesState {
  entries: ToolEntry[];
  /** Total hasil di panel (semua type), bukan yang termuat. */
  total: number;
  panelActive: boolean;
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  loadMore: () => void;
}

interface TypeCursor {
  offset: number;
  hasMore: boolean;
  total: number;
  panel: boolean;
}

const PAGE_SIZE = 50;

/**
 * Ambil entri panel untuk satu/lebih type (mis. aksara +
 * bahasa-daerah digabung satu daftar). Query di-debounce;
 * halaman berikutnya lewat loadMore (sentinel scroll).
 */
export function usePanelEntries(
  types: readonly string[],
  query: string,
): PanelEntriesState {
  const typesKey = types.join(",");
  const [entries, setEntries] = useState<ToolEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [panelActive, setPanelActive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const cursorsRef = useRef<Map<string, TypeCursor>>(new Map());
  const reqRef = useRef(0);
  const busyRef = useRef(false);
  const loadingRef = useRef(true);
  const queryRef = useRef(query);
  queryRef.current = query;

  const applyCursors = useCallback(() => {
    const cursors = [...cursorsRef.current.values()];
    setTotal(cursors.reduce((sum, c) => sum + (c.panel ? c.total : 0), 0));
    setPanelActive(cursors.some((c) => c.panel));
    setHasMore(cursors.some((c) => c.panel && c.hasMore));
  }, []);

  useEffect(() => {
    const req = ++reqRef.current;
    const controller = new AbortController();
    setLoading(true);
    loadingRef.current = true;
    const timer = window.setTimeout(() => {
      const typeList = typesKey.split(",").filter(Boolean);
      cursorsRef.current = new Map();
      Promise.all(
        typeList.map(async (type) => {
          try {
            const page = await fetchToolsEntries({
              q: query,
              type,
              limit: PAGE_SIZE,
              offset: 0,
              signal: controller.signal,
            });
            return { type, page };
          } catch {
            return { type, page: null };
          }
        }),
      ).then((pages) => {
        if (reqRef.current !== req) return;
        const merged: ToolEntry[] = [];
        const seen = new Set<string>();
        for (const { type, page } of pages) {
          cursorsRef.current.set(type, {
            offset: page?.nextOffset ?? page?.count ?? 0,
            hasMore: Boolean(page?.panel && page.hasMore),
            total: page?.total ?? 0,
            panel: Boolean(page?.panel),
          });
          if (!page?.panel) continue;
          for (const entry of page.results) {
            const key = `${entry.type}-${entry.term.toLowerCase()}`;
            if (seen.has(key)) continue;
            seen.add(key);
            merged.push(entry);
          }
        }
        setEntries(merged);
        applyCursors();
        loadingRef.current = false;
        setLoading(false);
      });
    }, query.trim() ? 300 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [typesKey, query, applyCursors]);

  const loadMore = useCallback(() => {
    if (busyRef.current || loadingRef.current) return;
    const pending = [...cursorsRef.current.entries()].filter(
      ([, c]) => c.panel && c.hasMore,
    );
    if (pending.length === 0) return;
    busyRef.current = true;
    setLoadingMore(true);
    const req = reqRef.current;
    const q = queryRef.current;
    Promise.all(
      pending.map(async ([type, cursor]) => {
        try {
          const page = await fetchToolsEntries({
            q,
            type,
            limit: PAGE_SIZE,
            offset: cursor.offset,
          });
          return { type, page };
        } catch {
          return { type, page: null };
        }
      }),
    ).then((pages) => {
      busyRef.current = false;
      setLoadingMore(false);
      if (reqRef.current !== req) return;
      const fresh: ToolEntry[] = [];
      for (const { type, page } of pages) {
        const cursor = cursorsRef.current.get(type);
        if (!cursor) continue;
        if (!page?.panel) {
          cursor.hasMore = false;
          continue;
        }
        cursor.offset =
          page.nextOffset ?? cursor.offset + page.count;
        cursor.hasMore = page.hasMore && page.count > 0;
        cursor.total = page.total;
        fresh.push(...page.results);
      }
      if (fresh.length > 0) {
        setEntries((prev) => {
          const seen = new Set(
            prev.map((e) => `${e.type}-${e.term.toLowerCase()}`),
          );
          return [
            ...prev,
            ...fresh.filter((e) => {
              const key = `${e.type}-${e.term.toLowerCase()}`;
              if (seen.has(key)) return false;
              seen.add(key);
              return true;
            }),
          ];
        });
      }
      applyCursors();
    });
  }, [applyCursors]);

  return { entries, total, panelActive, loading, loadingMore, hasMore, loadMore };
}

/* ---------------- Daftar label + muat bertahap ---------------- */

const ROW_PAGE = 24;
/** Batas muat otomatis beruntun (filter kategori client-side
 *  bisa butuh banyak halaman panel); sesudahnya tombol manual. */
const MAX_AUTO_PAGES = 20;

export function EntryList({
  entries,
  emptyText,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  resetKey = "",
  metaOf,
  rightOf,
  onPick,
}: {
  entries: readonly DisplayEntry[];
  emptyText: string;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  /** Berubah = urutan/filter berubah, tampil dari awal lagi. */
  resetKey?: string;
  metaOf?: (entry: DisplayEntry) => string;
  rightOf?: (entry: DisplayEntry) => ReactNode;
  onPick: (entry: DisplayEntry) => void;
}) {
  const [shown, setShown] = useState(ROW_PAGE);
  const [autoPages, setAutoPages] = useState(0);
  const sentinelRef = useRef<HTMLLIElement | null>(null);

  useEffect(() => {
    setShown(ROW_PAGE);
    setAutoPages(0);
  }, [resetKey]);

  const canAutoLoad = hasMore && autoPages < MAX_AUTO_PAGES;
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (items) => {
        if (!items[0]?.isIntersecting) return;
        if (shown < entries.length) {
          setShown((n) => n + ROW_PAGE);
          // Prefetch halaman panel berikutnya sebelum daftar
          // termuat habis, biar scroll tidak mentok menunggu.
          if (entries.length - shown <= ROW_PAGE && canAutoLoad && !loadingMore) {
            setAutoPages((n) => n + 1);
            onLoadMore?.();
          }
        } else if (canAutoLoad && !loadingMore) {
          setAutoPages((n) => n + 1);
          onLoadMore?.();
        }
      },
      { root: el.closest("[data-scroll-box]"), rootMargin: "200px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [shown, entries.length, canAutoLoad, loadingMore, onLoadMore]);

  if (entries.length === 0 && !hasMore) {
    return (
      <p className="py-8 text-center text-sm leading-6 text-ink/65 dark:text-white/65">
        {emptyText}
      </p>
    );
  }
  const exhaustedLoaded = shown >= entries.length;
  return (
    <div
      data-scroll-box
      className="mt-2 max-h-[460px] overflow-y-auto overscroll-contain rounded-2xl border border-ink/10 px-2 dark:border-white/10 sm:max-h-[560px]"
    >
      <ul className="divide-y divide-ink/[0.07] dark:divide-white/[0.07]">
        {entries.slice(0, shown).map((entry) => {
          const meta = metaOf?.(entry) ?? "";
          return (
            <li key={entry.key}>
              <button
                type="button"
                onClick={() => onPick(entry)}
                aria-label={`Lihat detail ${entry.term}`}
                className="flex min-h-[48px] w-full items-center gap-3 px-1 py-2.5 text-left transition hover:bg-ice-soft/50 dark:hover:bg-white/[0.04]"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-reader text-[16px] font-bold text-ink dark:text-white">
                    {entry.term}
                  </span>
                  {meta ? (
                    <span className="block truncate text-[12px] font-medium text-ink/55 dark:text-white/55">
                      {meta}
                    </span>
                  ) : null}
                </span>
                {rightOf?.(entry)}
                <span aria-hidden="true" className="shrink-0 text-ink/35 dark:text-white/35">›</span>
              </button>
            </li>
          );
        })}
        {!exhaustedLoaded || (hasMore && canAutoLoad) ? (
          <li
            ref={sentinelRef}
            aria-hidden="true"
            className="py-3 text-center text-[13px] font-semibold text-ink/45 dark:text-white/45"
          >
            Memuat lagi…
          </li>
        ) : hasMore ? (
          <li className="py-3 text-center">
            <button
              type="button"
              className="aks-btn-secondary aks-btn-sm"
              disabled={loadingMore}
              onClick={() => {
                setAutoPages(0);
                onLoadMore?.();
              }}
            >
              {loadingMore ? "Memuat…" : "Muat Lagi"}
            </button>
          </li>
        ) : null}
      </ul>
    </div>
  );
}

/* ---------------- Popup detail + atribusi ---------------- */

export function EntryPopup({
  eyebrow,
  entry,
  onClose,
  children,
}: {
  eyebrow: string;
  entry: DisplayEntry;
  onClose: () => void;
  children?: ReactNode;
}) {
  const attribution = attributionText(entry.source, entry.license);
  return (
    <DictionaryPopup eyebrow={eyebrow} title={entry.term} onClose={onClose}>
      <p className="break-words text-[15px] leading-7 text-ink/85 dark:text-white/85">
        {entry.meaning}
      </p>
      {entry.detail ? (
        <p className="mt-2 break-words text-sm leading-6 text-ink/65 dark:text-white/65">
          {entry.detail}
        </p>
      ) : null}
      {entry.example ? (
        <p className="mt-3 break-words border-l-2 border-ice/50 pl-3 font-reader text-[15px] italic leading-7 text-ink/70 dark:text-white/70">
          {entry.example}
        </p>
      ) : null}
      {children}
      {attribution ? (
        <p className="mt-4 break-words text-[12px] leading-5 text-ink/50 dark:text-white/50">
          {attribution}
        </p>
      ) : null}
    </DictionaryPopup>
  );
}

/** Istilah glossary server (admin) ke bentuk tampil bersama. */
export function glossaryToDisplay(term: {
  id: string;
  term: string;
  category: string;
  definition: string;
  example: string;
  source?: string;
  license?: string;
}): DisplayEntry {
  return {
    key: `admin-${term.id || term.term.toLowerCase()}`,
    term: term.term,
    category: term.category || "Umum",
    meaning: term.definition,
    example: term.example,
    detail: "",
    source: term.source ?? "",
    license: term.license ?? "",
    origin: "admin",
  };
}
