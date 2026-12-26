"use client";

// Find & replace across chapters (props-driven, no API calls):
// find/replace inputs, per-chapter match preview, and a two-step
// replace-all confirm. Matching is ALWAYS case-sensitive substring
// (server semantics) — the old case/whole-word checkboxes did not
// change server behavior, so they were removed instead of lying.
//
// Preview counts: pass chapter bodies and counts are computed locally,
// or pass matchCount per chapter (parent computed for the current query,
// refreshed via onSearch). Replace itself is always the parent's job.

import { useEffect, useMemo, useRef, useState } from "react";
import { formatCount, useI18n } from "@/lib/i18n";
import { useStudio2Text } from "./StudioEmptyState";

export interface FindReplaceOptions {
  caseSensitive: boolean;
  wholeWord: boolean;
}

export interface FindReplaceChapter {
  id: string;
  /** e.g. "Bab 12" — parent formats label + number. */
  label?: string;
  title: string;
  /** When present, match count is computed locally from the body. */
  body?: string;
  /** Parent-computed count for the current query (used without body). */
  matchCount?: number;
}

export interface FindReplacePanelProps {
  /** Inside the editor right panel: no card chrome / duplicate title. */
  embedded?: boolean;
  chapters: FindReplaceChapter[];
  /** Notified (debounced) when query/options change, for parent counts. */
  onSearch?: (query: string, options: FindReplaceOptions) => void;
  onReplaceAll: (
    query: string,
    replacement: string,
    options: FindReplaceOptions,
  ) => void | Promise<void>;
  onClose?: () => void;
  initialQuery?: string;
  initialReplacement?: string;
  busy?: boolean;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function countFindMatches(
  body: string,
  query: string,
  options: FindReplaceOptions,
): number {
  if (!query) return 0;
  const pattern = options.wholeWord
    ? `(?<![\\p{L}\\p{N}_])${escapeRegExp(query)}(?![\\p{L}\\p{N}_])`
    : escapeRegExp(query);
  const regex = new RegExp(pattern, options.caseSensitive ? "gu" : "giu");
  return body.match(regex)?.length ?? 0;
}

export function FindReplacePanel({
  embedded = false,
  chapters,
  onSearch,
  onReplaceAll,
  onClose,
  initialQuery = "",
  initialReplacement = "",
  busy = false,
}: FindReplacePanelProps) {
  const { t, lang } = useI18n();
  const s2 = useStudio2Text();
  const [query, setQuery] = useState(initialQuery);
  const [replacement, setReplacement] = useState(initialReplacement);
  // Fixed to server semantics; kept in the callback signature.
  // Stable identity: a fresh object every render retriggered the
  // debounced onSearch effect forever (counts never settled).
  const options = useMemo<FindReplaceOptions>(
    () => ({ caseSensitive: true, wholeWord: false }),
    [],
  );
  const [confirming, setConfirming] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const firstSearch = useRef(true);

  // Debounced parent notification; skip the mount call so a parent that
  // already seeded counts for initialQuery is not asked to redo them.
  useEffect(() => {
    if (firstSearch.current) {
      firstSearch.current = false;
      return;
    }
    setConfirming(false);
    setNotice(null);
    if (!onSearch) return;
    const timer = window.setTimeout(() => onSearch(query, options), 300);
    return () => window.clearTimeout(timer);
  }, [query, options, onSearch]);

  const preview = useMemo(
    () =>
      chapters.map((chapter) => ({
        chapter,
        count:
          chapter.body != null
            ? countFindMatches(chapter.body, query, options)
            : (chapter.matchCount ?? 0),
      })),
    [chapters, query, options],
  );
  const totalMatches = preview.reduce((sum, row) => sum + row.count, 0);
  const affectedChapters = preview.filter((row) => row.count > 0).length;
  const canReplace =
    query.length > 0 && totalMatches > 0 && !busy && !replacing;

  async function handleReplaceAll() {
    setReplacing(true);
    setError(null);
    try {
      await onReplaceAll(query, replacement, options);
      setConfirming(false);
      setNotice(
        s2(
          "findReplaceDone",
          "{count} kemunculan di {chapters} bab sudah diganti.",
          "Replaced {count} occurrences in {chapters} chapters.",
          { count: totalMatches, chapters: affectedChapters },
        ),
      );
    } catch {
      setError(
        s2(
          "findReplaceError",
          "Gagal mengganti. Tidak ada yang berubah — coba lagi.",
          "Replace failed. Nothing was changed — try again.",
        ),
      );
    } finally {
      setReplacing(false);
    }
  }

  return (
    <section
      className={embedded ? "" : "aks-card aks-card-pad"}
      aria-label={s2("findReplaceTitle", "Cari & Ganti", "Find & Replace")}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {!embedded && (
            <h2 className="font-reader text-[20px] font-bold leading-tight text-ink dark:text-white">
              {s2("findReplaceTitle", "Cari & Ganti", "Find & Replace")}
            </h2>
          )}
          <p className="aks-meta mt-1 max-w-prose">
            {s2(
              "findReplaceHint",
              "Berlaku untuk semua bab novel ini. Pratinjau jumlah kemunculan per bab tampil sebelum kamu mengganti.",
              "Applies to every chapter of this novel. Per-chapter match counts are previewed before you replace.",
            )}
          </p>
        </div>
        {onClose && (
          <button type="button" onClick={onClose} className="aks-btn-ghost aks-btn-sm shrink-0">
            {t.close}
          </button>
        )}
      </div>

      {/* Embedded = editor drawer (~350px): viewport breakpoints would
          crush both inputs, so stack them there. */}
      <div className={`mt-4 grid gap-4 ${embedded ? "" : "sm:grid-cols-2"}`}>
        <div>
          <label className="aks-label" htmlFor="find-replace-query">
            {s2("findLabel", "Cari", "Find")}
          </label>
          <input
            id="find-replace-query"
            className="aks-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={s2(
              "findPlaceholder",
              "Kata atau frasa yang dicari…",
              "Word or phrase to find…",
            )}
            autoComplete="off"
            autoFocus
          />
        </div>
        <div>
          <label className="aks-label" htmlFor="find-replace-replacement">
            {s2("replaceLabel", "Ganti dengan", "Replace with")}
          </label>
          <input
            id="find-replace-replacement"
            className="aks-input"
            value={replacement}
            onChange={(e) => {
              setReplacement(e.target.value);
              setConfirming(false);
            }}
            placeholder={s2(
              "replacePlaceholder",
              "Teks pengganti (kosong = hapus)",
              "Replacement text (empty = delete)",
            )}
            autoComplete="off"
          />
        </div>
      </div>

      <div className="mt-5 border-t border-ink/[0.08] pt-4 dark:border-white/10" aria-live="polite">
        {query.length === 0 ? (
          <p className="aks-meta">
            {s2(
              "findEmptyQuery",
              "Ketik kata yang dicari untuk melihat pratinjau per bab.",
              "Type a search term to preview matches per chapter.",
            )}
          </p>
        ) : totalMatches === 0 ? (
          <p className="aks-meta">
            {s2(
              "findNoMatches",
              "“{query}” tidak ditemukan di bab mana pun.",
              "“{query}” was not found in any chapter.",
              { query },
            )}
          </p>
        ) : (
          <>
            <p className="text-sm font-semibold tabular-nums text-ink dark:text-white">
              {s2(
                "findMatchSummary",
                "{count} kemunculan di {chapters} bab",
                "{count} occurrences in {chapters} chapters",
                {
                  count: formatCount(totalMatches, lang),
                  chapters: affectedChapters,
                },
              )}
            </p>
            <ul className="mt-1 max-h-64 divide-y divide-ink/[0.07] overflow-y-auto dark:divide-white/[0.07]">
              {preview
                .filter((row) => row.count > 0)
                .map(({ chapter, count }) => (
                  <li
                    key={chapter.id}
                    className="flex min-h-[38px] items-center gap-3 py-1.5"
                  >
                    <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink/85 dark:text-white/85">
                      {`${[chapter.label, chapter.title].filter(Boolean).join(" — ")} `}
                    </span>
                    <span className="shrink-0 text-[13px] font-semibold tabular-nums text-ice-deep dark:text-ice-bright">
                      {`${formatCount(count, lang)}×`}
                    </span>
                  </li>
                ))}
            </ul>
          </>
        )}
      </div>

      {notice && (
        <p className="aks-fade-in mt-4 rounded-[20px] border border-ice-deep/20 bg-ice-soft/60 px-3.5 py-2.5 text-sm font-medium leading-6 text-ice-deep dark:border-ice/25 dark:bg-ice/10 dark:text-ice-bright">
          {notice}
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="aks-fade-in mt-4 rounded-[20px] border border-danger/25 bg-danger-soft px-3.5 py-2.5 text-sm font-medium leading-6 text-danger dark:border-danger-bright/30 dark:bg-danger/10 dark:text-danger-bright"
        >
          {error}
        </p>
      )}

      {confirming ? (
        <div className="aks-fade-in mt-5 rounded-[20px] border border-ice-deep/25 bg-ice-soft/50 p-4 dark:border-ice/25 dark:bg-ice/[0.08]">
          <p className="text-sm font-medium leading-6 text-ink dark:text-white">
            {replacement.length === 0
              ? s2(
                  "findReplaceConfirmDelete",
                  "Hapus semua {count} kemunculan “{query}” di {chapters} bab? Tindakan ini mengubah isi bab.",
                  "Delete all {count} occurrences of “{query}” in {chapters} chapters? This edits chapter content.",
                  { count: totalMatches, query, chapters: affectedChapters },
                )
              : s2(
                  "findReplaceConfirm",
                  "Ganti semua {count} kemunculan “{query}” menjadi “{replacement}” di {chapters} bab?",
                  "Replace all {count} occurrences of “{query}” with “{replacement}” in {chapters} chapters?",
                  {
                    count: totalMatches,
                    query,
                    replacement,
                    chapters: affectedChapters,
                  },
                )}
          </p>
          <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={replacing}
              onClick={() => setConfirming(false)}
              className="aks-btn-secondary"
            >
              {t.studioCancel}
            </button>
            <button
              type="button"
              disabled={!canReplace}
              onClick={() => void handleReplaceAll()}
              className="aks-btn-primary"
            >
              {replacing
                ? s2("findReplacing", "Mengganti…", "Replacing…")
                : s2("findReplaceYes", "Ya, Ganti Semua", "Yes, Replace All")}
            </button>
          </div>
        </div>
      ) : (
        <div className="sticky bottom-0 mt-5 flex flex-wrap justify-end gap-2 border-t border-ink/[0.08] bg-white/70 py-3 backdrop-blur-xl dark:border-white/10 dark:bg-graphite/70">
          <button
            type="button"
            disabled={!canReplace}
            onClick={() => setConfirming(true)}
            className="aks-btn-primary w-full sm:w-auto"
          >
            {s2("findReplaceAll", "Ganti Semua", "Replace All")}
            {totalMatches > 0 && ` (${formatCount(totalMatches, lang)})`}
          </button>
        </div>
      )}
    </section>
  );
}
