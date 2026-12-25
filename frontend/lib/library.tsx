"use client";

// Library state (Maulana, 2026-12-13): one shared cache so the quick-view
// modal, novel detail toggle, and /library grid always agree on saved
// state. GET /api/v1/library runs once per signed-in user; toggles await
// the API before mutating local state, so a down API never leaves fake
// saved state behind. Logged out: entries stay null and toggles are
// replaced by a login prompt in the UI.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  addToLibrary,
  fetchLibrary,
  isAdminRole,
  postReadingProgress,
  removeFromLibrary,
  type LibraryEntry,
} from "./api";
import { useAuth } from "./auth";
import type { Novel } from "./mock";

interface LibraryContextValue {
  /** null = not loaded yet (or logged out); [] = genuinely empty. */
  entries: LibraryEntry[] | null;
  loading: boolean;
  loadError: boolean;
  /** Saved lookup; false while unknown/logged out. */
  isSaved: (slug: string) => boolean;
  entryFor: (slug: string) => LibraryEntry | null;
  /** Slugs with a toggle request in flight. */
  pending: ReadonlySet<string>;
  /** Add when unsaved, remove when saved. Throws on API failure. */
  toggle: (novel: Novel) => Promise<void>;
  refresh: () => Promise<void>;
  /**
   * Record reading progress (fire-and-forget POST) and mirror it into the
   * cached entry when the novel is saved, so /library updates instantly.
   */
  noteProgress: (slug: string, chapterNumber: number, percent?: number) => void;
}

const LibraryContext = createContext<LibraryContextValue | null>(null);

export function LibraryProvider({ children }: { children: ReactNode }) {
  const { user, loading: authLoading } = useAuth();
  const [entries, setEntries] = useState<LibraryEntry[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  // Which user's library is cached / in flight, so the GET runs once
  // per account. Every async completion is bound to the account it
  // started for: after an account switch, the previous user's
  // entries must never land in (or be mutated into) the new user's
  // library, and an in-flight load for user A must not block user
  // B's load from ever starting.
  const loadedForRef = useRef<string | null>(null);
  const entriesForRef = useRef<string | null>(null);
  const inFlightRef = useRef<{ userId: string; promise: Promise<void> } | null>(
    null,
  );
  const userIdRef = useRef<string | null>(user?.id ?? null);
  userIdRef.current = user?.id ?? null;
  // Latest cached entries for noteProgress, which must know whether
  // the novel being read is already in the cache without depending
  // on (and being recreated by) every entries change.
  const entriesRef = useRef<LibraryEntry[] | null>(null);
  entriesRef.current = entries;

  const load = useCallback(async (force = false) => {
    if (!user) return;
    // Staff are console-only: /library 403s for them by design.
    if (isAdminRole(user.role)) {
      loadedForRef.current = user.id;
      entriesForRef.current = user.id;
      setEntries([]);
      setLoadError(false);
      return;
    }
    const forUserId = user.id;
    if (!force && loadedForRef.current === forUserId) return;
    if (inFlightRef.current?.userId === forUserId) {
      return inFlightRef.current.promise;
    }
    setLoading(true);
    const run = (async () => {
      try {
        const next = await fetchLibrary();
        if (userIdRef.current !== forUserId) return;
        loadedForRef.current = forUserId;
        entriesForRef.current = forUserId;
        setEntries(next);
        setLoadError(false);
      } catch {
        if (userIdRef.current !== forUserId) return;
        // Keep any previously loaded entries for THIS user; surface
        // the error only when we have nothing to show.
        setLoadError(true);
      } finally {
        if (inFlightRef.current?.userId === forUserId) {
          inFlightRef.current = null;
        }
        if (userIdRef.current === forUserId) setLoading(false);
      }
    })();
    inFlightRef.current = { userId: forUserId, promise: run };
    return run;
  }, [user]);

  // Load once when a session appears; clear everything on logout/switch.
  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      loadedForRef.current = null;
      entriesForRef.current = null;
      setEntries(null);
      setLoadError(false);
      setPending(new Set());
      return;
    }
    if (entriesForRef.current !== user.id) {
      // Never render the previous account's library while loading.
      entriesForRef.current = null;
      setEntries(null);
      setLoadError(false);
      setPending(new Set());
    }
    if (loadedForRef.current !== user.id) {
      void load();
    }
  }, [authLoading, user, load]);

  const refresh = useCallback(async () => {
    loadedForRef.current = null;
    await load(true);
  }, [load]);

  const toggle = useCallback(
    async (novel: Novel) => {
      if (!user || pending.has(novel.slug)) return;
      const forUserId = user.id;
      const saved =
        entriesForRef.current === forUserId &&
        (entries ?? []).some((e) => e.novel.slug === novel.slug);
      setPending((prev) => new Set(prev).add(novel.slug));
      try {
        if (saved) {
          await removeFromLibrary(novel.slug);
          if (userIdRef.current !== forUserId) return;
          setEntries((prev) => (prev ?? []).filter((e) => e.novel.slug !== novel.slug));
        } else {
          await addToLibrary(novel.slug);
          if (userIdRef.current !== forUserId) return;
          const hadOwnEntries = entriesForRef.current === forUserId;
          entriesForRef.current = forUserId;
          setEntries((prev) => {
            // prev may still hold the previous account's entries
            // if the switch-clearing effect has not run yet.
            const base = hadOwnEntries ? prev ?? [] : [];
            if (base.some((e) => e.novel.slug === novel.slug)) return base;
            return [
              { novel, savedAt: new Date().toISOString(), lastRead: null },
              ...base,
            ];
          });
          // Entries were never loaded (e.g. first GET failed): pull the
          // authoritative list so last_read etc. are real, not guessed.
          if (entries === null) void load(true);
        }
      } finally {
        if (userIdRef.current === forUserId) {
          setPending((prev) => {
            const next = new Set(prev);
            next.delete(novel.slug);
            return next;
          });
        }
      }
    },
    [user, pending, entries, load],
  );

  const noteProgress = useCallback(
    (slug: string, chapterNumber: number, percent?: number) => {
      if (!user) return;
      const forUserId = user.id;
      const known =
        entriesForRef.current === forUserId &&
        (entriesRef.current ?? []).some((e) => e.novel.slug === slug);
      void postReadingProgress({ novelSlug: slug, chapterNumber, percent })
        .then((result) => {
          // A novel read for the first time is auto-saved by the
          // backend, but it is not in this cache yet — and the
          // load-once cache would keep it invisible on /library
          // until a full page reload. Pull the authoritative list
          // (coalesced by load's in-flight guard, so scroll updates
          // don't spam it; once the entry lands, `known` is true).
          if (!known && result.savedToLibrary && userIdRef.current === forUserId) {
            void load(true);
          }
        })
        .catch(() => undefined);
      if (entriesForRef.current !== forUserId) return;
      setEntries((prev) =>
        prev === null
          ? prev
          : prev.map((e) => {
              if (e.novel.slug !== slug) return e;
              const sameChapter = e.lastRead?.chapterNumber === chapterNumber;
              // Furthest point wins, mirroring the backend: opening
              // a chapter (percent omitted) or scrolling back up
              // never rewinds the displayed progress to 0%.
              const nextPercent = sameChapter
                ? Math.max(e.lastRead?.percent ?? 0, percent ?? 0)
                : percent ?? 0;
              const total = e.novel.totalChapters;
              const overallPercent =
                sameChapter && percent === undefined
                  ? e.lastRead?.overallPercent ?? nextPercent
                  : total > 0
                    ? Math.min(
                        100,
                        ((chapterNumber - 1 + nextPercent / 100) / total) * 100,
                      )
                    : nextPercent;
              return {
                ...e,
                lastRead: {
                  chapterNumber,
                  chapterLabel: sameChapter
                    ? e.lastRead?.chapterLabel ?? null
                    : null,
                  chapterTitle: sameChapter ? e.lastRead?.chapterTitle ?? null : null,
                  percent: nextPercent,
                  overallPercent,
                  updatedAt: new Date().toISOString(),
                },
              };
            }),
      );
    },
    [user, load],
  );

  const value = useMemo<LibraryContextValue>(() => {
    const ownEntries =
      user && entriesForRef.current === user.id ? entries : null;
    const bySlug = new Map((ownEntries ?? []).map((e) => [e.novel.slug, e]));
    return {
      entries: ownEntries,
      loading,
      loadError,
      isSaved: (slug) => bySlug.has(slug),
      entryFor: (slug) => bySlug.get(slug) ?? null,
      pending,
      toggle,
      refresh,
      noteProgress,
    };
  }, [entries, loading, loadError, pending, toggle, refresh, noteProgress, user]);

  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>;
}

export function useLibrary(): LibraryContextValue {
  const ctx = useContext(LibraryContext);
  if (!ctx) throw new Error("useLibrary must be used inside <LibraryProvider>");
  return ctx;
}
