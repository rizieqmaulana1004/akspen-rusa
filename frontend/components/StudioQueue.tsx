"use client";

// Compact per-role queue summary for the Studio hub worker
// sections: open contracts/projects where the user is the worker,
// disputed flagged, honest empty state, and a link into the role's
// own studio (the queue itself lives there — never duplicated here).

import { formatCount, useI18n } from "@/lib/i18n";
import { PendingLink } from "./PendingLink";
import { prefixedText, type QueueCount } from "./StudioQueueLogic";

export function useHub2Text() {
  const { t, lang } = useI18n();
  return (
    key: string,
    fallbackId: string,
    fallbackEn: string,
    vars?: Record<string, string | number>,
  ): string => prefixedText(t, lang, "hub2", key, fallbackId, fallbackEn, vars);
}

export function StudioQueueSummary({
  queue,
  studioHref,
  openLabel,
}: {
  /** null = still loading; "error" = fetch failed (not "empty"). */
  queue: QueueCount | null | "error";
  studioHref: string;
  openLabel: string;
}) {
  const { lang } = useI18n();
  const h2 = useHub2Text();
  return (
    <section
      aria-label={h2("queueTitle", "Antrean kerja", "Work queue")}
      className="mt-8 border-t aks-divider pt-5"
    >
      <h3 className="aks-h3">
        {h2("queueTitle", "Antrean kerja", "Work queue")}
      </h3>
      {queue === null ? (
        <p aria-busy="true" className="mt-2 text-sm font-semibold text-ink/60 dark:text-white/60">
          {h2("queueLoading", "Memuat antrean…", "Loading your queue…")}
        </p>
      ) : queue === "error" ? (
        <p role="alert" className="mt-2 text-sm font-semibold text-ink/70 dark:text-white/70">
          {h2(
            "queueError",
            "Antrean gagal dimuat. Buka studio untuk melihat pekerjaanmu.",
            "Your queue failed to load. Open the studio to see your work.",
          )}
        </p>
      ) : queue.open === 0 ? (
        <p className="aks-meta mt-2 max-w-2xl">
          {h2(
            "queueEmpty",
            "Belum ada kontrak berjalan. Lowongan yang kamu menangkan di Pekerjaan akan muncul di sini dan di Studiomu.",
            "No contracts in progress yet. Jobs you win will appear here and in your Studio.",
          )}
        </p>
      ) : (
        <p className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[15px] font-semibold text-ink/80 dark:text-white/80">
          <span>
            <strong className="aks-stat-num">
              {`${formatCount(queue.open, lang)} `}
            </strong>
            {h2(
              "queueOpen",
              "kontrak berjalan",
              queue.open === 1 ? "contract in progress" : "contracts in progress",
            )}
          </span>
          {queue.disputed > 0 && (
            <span className="font-semibold text-red-700 dark:text-red-300">
              {h2("queueDisputed", "{count} dalam sengketa", "{count} disputed", {
                count: formatCount(queue.disputed, lang),
              })}
            </span>
          )}
          <PendingLink
            href={studioHref}
            className="aks-link inline-flex min-h-[44px] items-center"
          >
            {`${openLabel} →`}
          </PendingLink>
        </p>
      )}
    </section>
  );
}
