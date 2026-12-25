"use client";

// Author "Antrean hari ini" — one calm list of what needs the
// writer today: delivered work awaiting acceptance, contract
// deadlines, pending bids, editor suggestions, unread comments,
// next scheduled release, chapter stock. Data comes from existing
// endpoints (lib/authorQueueApi); a failed source shows an honest
// partial note instead of a fake empty state.
//
// The coordinator mounts this in the Studio hub; it is self-contained
// (own fetch, own states) and needs no props beyond the user id.

import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";
import {
  astudioText,
  type AstudioKey,
  type AuthorQueueItem,
} from "@/lib/authorQueue";
import {
  fetchAuthorQueue,
  type AuthorQueueResult,
} from "@/lib/authorQueueApi";
import { PendingLink } from "./PendingLink";

const KIND_TITLE: Partial<Record<AuthorQueueItem["kind"], AstudioKey>> = {
  review: "astudio.reviewTitle",
  deadline: "astudio.deadlinesTitle",
  bids: "astudio.bidsTitle",
  suggestions: "astudio.suggestionsTitle",
  comments: "astudio.commentsTitle",
  scheduled: "astudio.scheduledNext",
  stock: "astudio.stockTitle",
};

export function AuthorTodayQueue({
  userId,
  hideTitle = false,
}: {
  userId: string;
  /** Parent section already shows "Antrean Hari Ini". */
  hideTitle?: boolean;
}) {
  const { t, lang } = useI18n();
  const tx = (key: AstudioKey, vars?: Record<string, string | number>) =>
    astudioText(t as unknown as Record<string, unknown>, lang, key, vars);
  const [result, setResult] = useState<AuthorQueueResult | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      setResult(await fetchAuthorQueue(userId));
    } catch {
      setFailed(true);
    }
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  function itemLine(item: AuthorQueueItem): string {
    const vars = { ...item.vars };
    // Scheduled release carries an ISO timestamp in {when}; deadline
    // items carry whole days and get a relative phrase.
    if (item.kind === "scheduled" && typeof vars.when === "string" && vars.when) {
      vars.when = new Intl.DateTimeFormat(lang === "en" ? "en-US" : "id-ID", {
        timeZone: "Asia/Jakarta",
        weekday: "short",
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(vars.when));
    }
    if (item.kind === "deadline") {
      const days = Number(vars.days ?? 0);
      vars.when =
        days < 0
          ? tx("astudio.deadlineOverdue", { days: -days })
          : days === 0
            ? tx("astudio.deadlineToday")
            : tx("astudio.deadlineInDays", { days });
    }
    return tx(item.textKey, vars);
  }

  return (
    <section aria-label={tx("astudio.title")} className="min-w-0">
      {!hideTitle && <h2 className="aks-h2">{tx("astudio.title")}</h2>}
      <p className="aks-meta mt-1 max-w-xl">
        {tx("astudio.hint")}
      </p>

      {failed && !result ? (
        <div
          role="alert"
          className="aks-fade-in mt-4 rounded-[20px] border border-danger/25 bg-danger-soft px-4 py-3 font-semibold text-danger dark:border-danger-bright/30 dark:bg-danger/10 dark:text-danger-bright"
        >
          <p>{tx("astudio.partialError")}</p>
          <button
            type="button"
            onClick={() => void load()}
            className="aks-btn-secondary mt-2"
          >
            {tx("astudio.retry")}
          </button>
        </div>
      ) : !result ? (
        <div role="status" aria-label={t.mpLoading} className="mt-4">
          <div aria-hidden="true" className="aks-skeleton h-11" />
          <div aria-hidden="true" className="aks-skeleton mt-2 h-11" />
          <div aria-hidden="true" className="aks-skeleton mt-2 h-11 w-2/3" />
        </div>
      ) : (
        <>
          {result.failedSources.length > 0 && (
            <p
              role="alert"
              className="mt-4 text-sm font-semibold text-danger dark:text-danger-bright"
            >
              {`${tx("astudio.partialError")} `}
              <button
                type="button"
                onClick={() => void load()}
                className="inline-flex min-h-[44px] items-center underline underline-offset-4"
              >
                {tx("astudio.retry")}
              </button>
            </p>
          )}
          {result.items.length === 0 ? (
            <div className="aks-empty mt-4">
              <p className="aks-empty-title">
                {tx("astudio.empty")}
              </p>
              <p className="aks-empty-sub">
                {result.noScheduled
                  ? tx("astudio.noScheduled")
                  : tx("astudio.emptyHint")}
              </p>
            </div>
          ) : (
            <ul className="mt-4 divide-y divide-ink/10 border-y aks-divider dark:divide-white/[0.07]">
              {result.items.map((item, index) => {
                const titleKey = KIND_TITLE[item.kind];
                const showTitle =
                  titleKey &&
                  (index === 0 || result.items[index - 1].kind !== item.kind);
                return (
                  <li key={item.id} className="py-1">
                    {showTitle && (
                      <h3 className="aks-stat-label pt-3">
                        {tx(titleKey)}
                      </h3>
                    )}
                    <div className="flex min-h-[48px] flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
                      {item.urgent && (
                        <span
                          aria-hidden="true"
                          className="h-2 w-2 shrink-0 rounded-full bg-ice-deep dark:bg-ice-bright"
                        />
                      )}
                      <p className="min-w-0 flex-1 basis-56 text-sm font-semibold leading-relaxed text-ink/85 dark:text-white/85">
                        {itemLine(item)}
                      </p>
                      <PendingLink
                        href={item.href}
                        className="aks-btn-secondary aks-btn-sm shrink-0"
                      >
                        {tx(item.actionKey)}
                      </PendingLink>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {result.items.length > 0 && result.noScheduled && (
            <p className="aks-meta mt-3 font-semibold">
              {tx("astudio.noScheduled")}
            </p>
          )}
        </>
      )}
    </section>
  );
}
