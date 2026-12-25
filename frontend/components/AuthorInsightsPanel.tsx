"use client";

// Author insights panel — purely props-driven. Parent computes the
// data with lib/authorHelpers (characterLastAppearances,
// unresolvedPlotThreads, chapterStockpile) and wires navigation.

import type {
  ChapterStockpile,
  LastAppearance,
  UnresolvedThread,
} from "@/lib/authorHelpers";
import { useStudio2Text } from "./StudioEmptyState";

export interface AuthorInsightsPanelProps {
  lastAppearances: LastAppearance[];
  unresolvedThreads: UnresolvedThread[];
  stockpile: ChapterStockpile;
  /** Highlight characters absent for at least this many chapters. Default 5. */
  staleThresholdChapters?: number;
  onSelectCharacter?: (appearance: LastAppearance) => void;
  onSelectThread?: (thread: UnresolvedThread) => void;
  className?: string;
}

export function AuthorInsightsPanel({
  lastAppearances,
  unresolvedThreads,
  stockpile,
  staleThresholdChapters = 5,
  onSelectCharacter,
  onSelectThread,
  className = "",
}: AuthorInsightsPanelProps) {
  const s2 = useStudio2Text();
  const bufferDays = Math.round(stockpile.bufferDays);
  const stockpileTone =
    stockpile.status === "healthy"
      ? "bg-ice-calm text-white"
      : stockpile.status === "low"
        ? "bg-ice-soft text-ice-deep dark:bg-white/10 dark:text-ice-bright"
        : "bg-white text-ink/60 ring-1 ring-ink/15 dark:bg-graphite dark:text-white/60 dark:ring-white/20";

  return (
    <section className={`border-t aks-divider pt-5 ${className}`}>
      <h3 className="aks-h2">
        {s2("insightsTitle", "Wawasan Penulis", "Author Insights")}
      </h3>

      {/* Stockpile indicator */}
      <div className="mt-4 flex flex-wrap items-center gap-3 border-y aks-divider py-3.5">
        <span className={`aks-badge ${stockpileTone}`}>
          {stockpile.status === "empty"
            ? s2("insightsStockEmpty", "Stok bab kosong", "No chapter stock")
            : stockpile.status === "low"
              ? s2("insightsStockLow", "Stok bab menipis", "Chapter stock low")
              : s2("insightsStockHealthy", "Stok bab aman", "Chapter stock healthy")}
        </span>
        <p className="text-sm leading-relaxed text-ink/75 dark:text-white/75">
          {stockpile.scheduledCount === 0
            ? s2("insightsStockNone", "Belum ada bab terjadwal. Bab terjadwal terbit otomatis pada waktunya.", "No scheduled chapters yet. Scheduled chapters publish automatically at their set time.")
            : s2(
                "insightsStockSummary",
                "{count} bab terjadwal, cukup untuk sekitar {days} hari rilis.",
                "{count} scheduled chapters, enough for about {days} days of releases.",
                { count: stockpile.scheduledCount, days: bufferDays },
              )}
        </p>
      </div>

      {/* Last appearances */}
      <h4 className="aks-stat-label mt-6">
        {s2("insightsLastAppearance", "Terakhir muncul", "Last appearance")}
      </h4>
      {lastAppearances.length === 0 ? (
        <p className="aks-meta mt-2">
          {s2("insightsNoCharacters", "Belum ada tokoh untuk dilacak.", "No characters to track yet.")}
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
          {lastAppearances.map((appearance) => {
            const stale =
              appearance.chaptersSinceLast !== null &&
              appearance.chaptersSinceLast >= staleThresholdChapters;
            const row = (
              <>
                <span className="min-w-0 flex-1 truncate font-reader text-[16px] font-semibold text-ink dark:text-white">
                  {appearance.name}
                </span>
                <span className={`shrink-0 text-sm ${stale ? "font-semibold text-ice-deep dark:text-ice-bright" : "text-ink/60 dark:text-white/60"}`}>
                  {appearance.lastChapterNumber === null
                    ? s2("insightsNeverAppears", "Belum pernah muncul", "Never appears yet")
                    : appearance.chaptersSinceLast === 0
                      ? s2("insightsInLatest", "Bab {number} (terbaru)", "Chapter {number} (latest)", { number: appearance.lastChapterNumber })
                      : s2("insightsChaptersAgo", "Bab {number} · {gap} bab lalu", "Chapter {number} · {gap} chapters ago", {
                          number: appearance.lastChapterNumber,
                          gap: appearance.chaptersSinceLast ?? 0,
                        })}
                </span>
              </>
            );
            return (
              <li key={appearance.characterId ?? appearance.name}>
                {onSelectCharacter ? (
                  <button
                    type="button"
                    className="flex min-h-[44px] w-full items-center gap-3 px-1 py-2 text-left transition hover:bg-ink/[0.03] dark:hover:bg-white/[0.04]"
                    onClick={() => onSelectCharacter(appearance)}
                  >
                    {row}
                  </button>
                ) : (
                  <div className="flex min-h-[44px] items-center gap-3 px-1 py-2">{row}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {/* Unresolved threads */}
      <h4 className="aks-stat-label mt-6">
        {s2("insightsUnresolved", "Benang plot belum tuntas", "Unresolved plot threads")}
        {unresolvedThreads.length > 0 && ` (${unresolvedThreads.length})`}
      </h4>
      {unresolvedThreads.length === 0 ? (
        <p className="aks-meta mt-2">
          {s2("insightsAllResolved", "Semua konflik dan petunjuk sudah mengarah ke pengungkapan.", "Every conflict and clue leads to a revelation.")}
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
          {unresolvedThreads.map((thread) => {
            const body = (
              <>
                <span className="shrink-0 aks-badge bg-ice-soft text-ice-deep dark:bg-white/10 dark:text-ice-bright">
                  {thread.type === "clue"
                    ? s2("insightsClue", "Petunjuk", "Clue")
                    : s2("insightsConflict", "Konflik", "Conflict")}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-reader text-[16px] font-semibold text-ink dark:text-white">
                    {`${thread.title || s2("insightsUntitled", "(tanpa judul)", "(untitled)")} `}
                  </span>
                  <span className="aks-meta block">
                    {thread.reason === "no-outgoing"
                      ? s2("insightsNoOutgoing", "Belum terhubung ke apa pun di Struktur Konflik.", "Not connected to anything in the conflict graph yet.")
                      : s2("insightsNoRevelation", "Terhubung, tapi belum sampai ke pengungkapan.", "Connected, but never reaches a revelation.")}
                  </span>
                </span>
              </>
            );
            return (
              <li key={thread.nodeId}>
                {onSelectThread ? (
                  <button
                    type="button"
                    className="flex min-h-[44px] w-full items-start gap-3 px-1 py-3 text-left transition hover:bg-ink/[0.03] dark:hover:bg-white/[0.04]"
                    onClick={() => onSelectThread(thread)}
                  >
                    {body}
                  </button>
                ) : (
                  <div className="flex min-h-[44px] items-start gap-3 px-1 py-3">
                    {body}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
