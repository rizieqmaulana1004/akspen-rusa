"use client";

// Unified admin monitoring: all anti-abuse signals (bot/scraper,
// coin farming, like/rating, referral, reading, multi-account) +
// plagiarism in ONE canonical queue at /admin/monitoring
// (variant="full": per-category counts, daily trend, queue). The
// work inbox embeds variant="inbox": the same queue's top items
// only, linking here — no second monitoring summary anywhere.
// No combined
// stats endpoint exists, so this aggregates in the frontend
// (lib/adminMonitoring.ts) from GET /admin/abuse/queue,
// GET /admin/abuse/stats, GET /admin/plagiarism/stats, and the
// plagiarism case list.
// Partial source failures are stated, never silently zeroed.

import Link from "@/components/LocaleLink";
import { useCallback, useEffect, useState } from "react";
import {
  AdminBadge,
  AdminLoadingRows,
  AdminShowMore,
  useVisibleCount,
  adminErrorMessage,
  formatAdminDate,
} from "@/components/AdminUi";
import { AdminClusterPanel } from "@/components/AdminClusterPanel";
import { useConfirm } from "@/components/ConfirmDialog";
import {
  ErrorBox,
  SuccessBox,
  inputClass,
  labelClass,
} from "@/components/MarketplaceUi";
import {
  SimilarityMeter,
  plagiarismStatusLabel,
} from "@/components/PlagiarismUi";
import {
  aggregateAdminMonitoring,
  type AdminMonitoringSummary,
  type MonitoringCategoryKey,
  type MonitoringQueueItem,
} from "@/lib/adminMonitoring";
import {
  adminAbuseFlagAction,
  adminAbuseQueue,
  adminAbuseStats,
} from "@/lib/adminConsoleApi";
import { humanizeKey } from "@/lib/apiShape";
import { formatCount, useI18n, type Dict } from "@/lib/i18n";
import {
  adminAdjustCoins,
  adminDecidePlagiarismCase,
  adminListPlagiarismCases,
  adminPlagiarismStats,
  adminSuspendUser,
  adminTakedownPlagiarismCase,
  adminWarnAbuseFlag,
} from "@/lib/platformApi";

function categoryLabel(t: Dict, key: MonitoringCategoryKey): string {
  switch (key) {
    case "bot_scraper":
      return t["mon.catBotScraper"];
    case "coin_farming":
      return t["mon.catCoinFarming"];
    case "engagement":
      return t["mon.catEngagement"];
    case "referral":
      return t["mon.catReferral"];
    case "reading":
      return t["mon.catReading"];
    case "multi_account":
      return t["mon.catMultiAccount"];
    case "plagiarism":
      return t["mon.catPlagiarism"];
    default:
      return t["mon.catOther"];
  }
}

function categoryHref(key: MonitoringCategoryKey): string {
  return key === "plagiarism" ? "/admin/plagiarism" : "/admin/anti-abuse";
}

type MonitoringAction =
  | "dismiss"
  | "warn"
  | "hold"
  | "throttle"
  | "suspend"
  | "ban"
  | "takedown"
  | "clawback"
  | "redirect";

/**
 * Decision ladder (Maulana, 2026-12-15): evidence first, then clear
 * action options. Heavy actions (suspend, ban, takedown, clawback,
 * redirect) need a confirm dialog; every action needs a recorded
 * reason. No auto-ban: nothing here fires without a deliberate
 * admin click. Actions with no route for this case kind/target are
 * shown disabled with the reason, never hidden or faked.
 */
function DecisionPanel({
  item,
  onDone,
}: {
  item: MonitoringQueueItem;
  onDone: (message: string) => Promise<void>;
}) {
  const { t, lang } = useI18n();
  const confirm = useConfirm();
  const [reason, setReason] = useState("");
  const [clawbackCoins, setClawbackCoins] = useState("");
  const [suspendHours, setSuspendHours] = useState("72");
  const [busy, setBusy] = useState<MonitoringAction | null>(null);
  const [error, setError] = useState<string | null>(null);

  const actions: {
    key: MonitoringAction;
    label: string;
    heavy: boolean;
    disabledReason: string | null;
  }[] = [
    { key: "dismiss", label: t["mon.actDismiss"], heavy: false, disabledReason: null },
    {
      key: "warn",
      label: t["mon.actWarn"],
      heavy: false,
      disabledReason: item.kind === "abuse" ? null : t["mon.actAbuseOnly"],
    },
    {
      key: "hold",
      label: t["mon.actHold"],
      heavy: false,
      disabledReason: item.kind === "abuse" ? null : t["mon.actAbuseOnly"],
    },
    {
      key: "throttle",
      label: t["mon.actThrottle"],
      heavy: false,
      disabledReason: item.kind === "abuse" ? null : t["mon.actAbuseOnly"],
    },
    {
      key: "suspend",
      label: t["mon.actSuspend"],
      heavy: true,
      disabledReason: item.userId ? null : t["mon.actNoUser"],
    },
    {
      key: "ban",
      label: t["mon.actBan"],
      heavy: true,
      disabledReason: item.kind === "abuse" ? null : t["mon.actAbuseOnly"],
    },
    {
      key: "takedown",
      label: t["mon.actTakedown"],
      heavy: true,
      disabledReason: item.novelSlug ? null : t["mon.actNoContent"],
    },
    {
      key: "clawback",
      label: t["mon.actClawback"],
      heavy: true,
      disabledReason: item.userId ? null : t["mon.actNoUser"],
    },
    {
      key: "redirect",
      label: t["mon.actRedirect"],
      heavy: true,
      disabledReason:
        item.kind === "plagiarism" ? null : t["mon.actPlagiarismOnly"],
    },
  ];

  async function run(action: MonitoringAction, label: string, heavy: boolean) {
    if (reason.trim().length < 3) {
      setError(t["mon.actReasonRequired"]);
      document
        .getElementById(`mon-reason-${item.kind}-${item.id}`)
        ?.focus();
      return;
    }
    const coins = Number(clawbackCoins);
    if (action === "clawback" && (!Number.isFinite(coins) || coins <= 0)) {
      setError(t["mon.actClawbackInvalid"]);
      return;
    }
    const hours = Number(suspendHours);
    if (
      action === "suspend" &&
      item.kind === "abuse" &&
      (!Number.isInteger(hours) || hours < 1 || hours > 2160)
    ) {
      setError(t["mon.actSuspendInvalid"]);
      return;
    }
    if (
      heavy &&
      !(await confirm(
        t["mon.actConfirm"]
          .replace("{action}", label)
          .replace("{name}", item.title),
        { destructive: action === "ban" || action === "takedown" },
      ))
    ) {
      return;
    }
    setBusy(action);
    setError(null);
    try {
      const trimmed = reason.trim();
      let resultStatus = "";
      switch (action) {
        case "dismiss":
          if (item.kind === "abuse") {
            resultStatus = (await adminAbuseFlagAction(item.id, "dismiss", trimmed)).status;
          } else {
            resultStatus = (
              await adminDecidePlagiarismCase(item.id, {
                decision: "rejected",
                reason: trimmed,
              })
            ).item.status;
          }
          break;
        case "warn":
          await adminWarnAbuseFlag(item.id, trimmed);
          break;
        case "hold":
          resultStatus = (await adminAbuseFlagAction(item.id, "confirm_hold", trimmed)).status;
          break;
        case "throttle":
          resultStatus = (
            await adminAbuseFlagAction(item.id, "throttle", trimmed, {
              durationHours: 24,
            })
          ).status;
          break;
        case "suspend":
          if (item.kind === "abuse") {
            resultStatus = (
              await adminAbuseFlagAction(item.id, "suspend_temporary", trimmed, {
                durationHours: hours,
              })
            ).status;
          } else {
            await adminSuspendUser(item.userId, trimmed);
          }
          break;
        case "ban":
          resultStatus = (await adminAbuseFlagAction(item.id, "ban_permanent", trimmed)).status;
          break;
        case "takedown":
          if (item.kind === "plagiarism") {
            // Takedown without deciding the case (precautionary);
            // confirmation + redirect stay a separate decision.
            await adminTakedownPlagiarismCase(item.id, trimmed);
          } else {
            resultStatus = (
              await adminAbuseFlagAction(item.id, "takedown_content", trimmed, {
                targetType: "novel",
                targetId: item.novelSlug,
              })
            ).status;
          }
          break;
        case "clawback":
          if (item.kind === "abuse") {
            // Flag-bound idempotency server-side: one clawback
            // per flag, a retry replays instead of debiting twice.
            resultStatus = (
              await adminAbuseFlagAction(item.id, "clawback_coins", trimmed, {
                amount: Math.round(coins),
              })
            ).status;
          } else {
            await adminAdjustCoins({
              userId: item.userId,
              amount: -Math.round(coins),
              reason: trimmed,
              idempotencyKey:
                typeof crypto !== "undefined" && "randomUUID" in crypto
                  ? crypto.randomUUID()
                  : `clawback-${item.id}-${Date.now()}`,
            });
          }
          break;
        case "redirect":
          // Confirming always redirects earnings server-side;
          // there is no separate redirect flag to send.
          resultStatus = (
            await adminDecidePlagiarismCase(item.id, {
              decision: "confirmed",
              reason: trimmed,
              takedown: false,
            })
          ).item.status;
          break;
      }
      await onDone(
        t["mon.actDone"].replace("{action}", label) +
          (resultStatus
            ? ` ${t.admStatusLabel}: ${humanizeKey(resultStatus, lang)}`
            : ""),
      );
    } catch (err) {
      setError(`${t["mon.actFailed"]} ${adminErrorMessage(t, err)}`);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="border-t border-ink/[0.07] bg-ink/[0.015] px-3.5 py-4 dark:border-white/[0.07] dark:bg-white/[0.02]">
      {/* 1. Evidence first. */}
      <p className="aks-stat-label">{t["mon.evidenceFirst"]}</p>
      {item.evidence ? (
        <p className="mt-1.5 max-h-44 overflow-y-auto whitespace-pre-wrap break-words text-sm leading-6 text-ink/90 dark:text-white/90">
          {item.evidence}
        </p>
      ) : (
        <p className="aks-meta mt-1.5 font-semibold">{t["mon.evidenceNone"]}</p>
      )}
      <p className="mt-2">
        <Link href={item.href} className="aks-link text-sm">
          {t["mon.actOpenDetail"]}
        </Link>
      </p>

      {/* 2. Reason (mandatory, audit-logged). */}
      {error && (
        <div className="mt-3">
          <ErrorBox message={error} />
        </div>
      )}
      <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_180px]">
        <div>
          <label className={labelClass} htmlFor={`mon-reason-${item.kind}-${item.id}`}>
            {t["mon.actReason"]}
          </label>
          <textarea
            id={`mon-reason-${item.kind}-${item.id}`}
            className={inputClass}
            rows={2}
            maxLength={2000}
            value={reason}
            placeholder={t["mon.actReasonPlaceholder"]}
            onChange={(event) => setReason(event.target.value)}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor={`mon-coins-${item.kind}-${item.id}`}>
            {t["mon.actClawbackAmount"]}
          </label>
          <input
            id={`mon-coins-${item.kind}-${item.id}`}
            className={inputClass}
            type="number"
            min={1}
            inputMode="numeric"
            value={clawbackCoins}
            onChange={(event) => setClawbackCoins(event.target.value)}
          />
          <label
            className={`${labelClass} mt-3`}
            htmlFor={`mon-hours-${item.kind}-${item.id}`}
          >
            {t["mon.actSuspendHours"]}
          </label>
          <input
            id={`mon-hours-${item.kind}-${item.id}`}
            className={inputClass}
            type="number"
            min={1}
            max={2160}
            inputMode="numeric"
            value={suspendHours}
            onChange={(event) => setSuspendHours(event.target.value)}
          />
        </div>
      </div>

      {/* 3. Clear action options, lightest to heaviest. */}
      <p className="aks-stat-label mt-4">{t["mon.actionTitle"]}</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {actions.map((action) => (
          <button
            key={action.key}
            type="button"
            disabled={busy !== null || action.disabledReason !== null}
            title={action.disabledReason ?? undefined}
            onClick={() => void run(action.key, action.label, action.heavy)}
            className={
              action.key === "ban" || action.key === "takedown"
                ? "aks-btn-danger aks-btn-sm"
                : action.heavy
                  ? "aks-btn-secondary aks-btn-sm"
                  : "aks-btn-ghost aks-btn-sm border border-ink/10 dark:border-white/10"
            }
          >
            {busy === action.key ? t.submitting : action.label}
          </button>
        ))}
      </div>
      <p className="aks-meta mt-2.5 font-semibold">{t["mon.noAutoBan"]}</p>
    </div>
  );
}

export function AdminMonitoringSection({
  variant = "full",
}: {
  variant?: "full" | "inbox";
}) {
  const { t, lang } = useI18n();
  const [summary, setSummary] = useState<AdminMonitoringSummary | null>(null);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const queuePages = useVisibleCount(15);
  const [notice, setNotice] = useState<string | null>(null);
  const [partial, setPartial] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    const [abuse, abuseStats, stats, cases] = await Promise.allSettled([
      // All flags for category totals + queue (status=all).
      adminAbuseQueue(""),
      adminAbuseStats(),
      adminPlagiarismStats(),
      adminListPlagiarismCases(),
    ]);
    const succeeded = [abuse, abuseStats, stats, cases].filter(
      (result) => result.status === "fulfilled",
    ).length;
    if (succeeded === 0) {
      setFailed(true);
      return;
    }
    setPartial(succeeded < 4);
    setSummary(
      aggregateAdminMonitoring({
        abuseFlags: abuse.status === "fulfilled" ? abuse.value : [],
        abuseTrend:
          abuseStats.status === "fulfilled" ? abuseStats.value.trend : null,
        plagiarismCases: cases.status === "fulfilled" ? cases.value : [],
        plagiarismStats: stats.status === "fulfilled" ? stats.value : null,
        queueLimit: variant === "inbox" ? 5 : 100,
      }),
    );
  }, [variant]);

  useEffect(() => {
    void load();
  }, [load]);

  const dayLabel = (date: string) => {
    const parsed = new Date(`${date}T00:00:00Z`);
    return Number.isNaN(parsed.getTime())
      ? date
      : new Intl.DateTimeFormat(lang === "id" ? "id-ID" : "en-US", {
          day: "numeric",
          month: "short",
          timeZone: "UTC",
        }).format(parsed);
  };

  return (
    <section
      aria-label={t["mon.title"]}
      className={
        variant === "inbox"
          ? "border-b border-ink/10 pb-8 dark:border-white/10"
          : "mb-10 border-b border-ink/10 pb-8 dark:border-white/10"
      }
    >
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h2 className="aks-h2">{t["mon.title"]}</h2>
          <p className="aks-meta mt-1 max-w-2xl">{t["mon.subtitle"]}</p>
          <p className="mt-2 max-w-2xl border-l-2 border-ice-deep/60 py-0.5 pl-3 text-sm font-semibold leading-6 text-ice-deep dark:border-ice-bright/60 dark:text-ice-bright">
            {t["mon.noAutoBan"]}
          </p>
        </div>
        {summary && (
          <div className="text-right">
            <p className="aks-stat-label">{t["mon.totalOpen"]}</p>
            <p className="aks-stat-num mt-1">
              {formatCount(summary.totalOpen, lang)}
            </p>
            {summary.totalHigh > 0 && (
              <AdminBadge
                label={t["mon.totalHigh"].replace(
                  "{count}",
                  formatCount(summary.totalHigh, lang),
                )}
                tone="red"
              />
            )}
          </div>
        )}
      </div>

      {failed ? (
        <div className="mt-4">
          <ErrorBox message={t["mon.loadError"]} onRetry={() => void load()} />
        </div>
      ) : summary === null ? (
        <AdminLoadingRows />
      ) : (
        <>
          {partial && (
            <p
              role="note"
              className="mt-4 border-l-2 border-coin bg-coin-soft/60 px-3.5 py-2.5 text-sm font-semibold leading-6 text-ink dark:border-coin-bright dark:bg-coin/10 dark:text-coin-bright"
            >
              {t["mon.partialError"]}
            </p>
          )}

          {/* Per-category summary; click opens that queue. */}
          {variant === "full" && (
          <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 lg:grid-cols-4">
            {summary.categories.map((category) => (
              <Link
                key={category.key}
                href={categoryHref(category.key)}
                className="border-t-2 border-ice-deep/40 pt-2.5 transition hover:border-ice-deep dark:border-ice-bright/40 dark:hover:border-ice-bright"
              >
                <span className="aks-stat-label block">
                  {categoryLabel(t, category.key)}
                </span>
                <span className="aks-stat-num mt-1 block">
                  {formatCount(category.open, lang)}
                </span>
                <span className="aks-meta mt-0.5 block tabular-nums">
                  {t["mon.openOfTotal"]
                    .replace("{open}", formatCount(category.open, lang))
                    .replace("{total}", formatCount(category.total, lang))}
                  {category.high > 0 &&
                    ` · ${t["mon.highCount"].replace("{count}", formatCount(category.high, lang))}`}
                </span>
              </Link>
            ))}
          </div>
          )}

          <div
            className={
              variant === "inbox"
                ? "mt-5"
                : "mt-7 grid gap-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] lg:gap-12"
            }
          >
            {/* Daily trend: stacked abuse (ice) + plagiarism (coin). */}
            {variant === "full" && (
            <div>
              <p className="aks-stat-label">{t["mon.trend"]}</p>
              {summary.trend.length === 0 ? (
                <p className="aks-meta mt-2 font-semibold">
                  {t["mon.trendEmpty"]}
                </p>
              ) : (
                <>
                  <p className="aks-meta mt-2 flex flex-wrap gap-x-5 gap-y-1 font-semibold">
                    <span className="inline-flex items-center gap-2">
                      <span aria-hidden="true" className="h-2 w-2 rounded-[2px] bg-ice-calm" />
                      {`${t["mon.trendAbuse"]} `}
                    </span>
                    <span className="inline-flex items-center gap-2">
                      <span aria-hidden="true" className="h-2 w-2 rounded-[2px] bg-coin" />
                      {t["mon.trendPlagiarism"]}
                    </span>
                  </p>
                  <div className="mt-3 flex h-24 items-end gap-1">
                    {summary.trend.map((point) => {
                      const max = Math.max(
                        1,
                        ...summary.trend.map((item) => item.total),
                      );
                      return (
                        <span
                          key={point.date}
                          title={`${dayLabel(point.date)}: ${formatCount(point.total, lang)} (${`${t["mon.trendAbuse"]} `} ${formatCount(point.abuse, lang)}, ${t["mon.trendPlagiarism"]} ${formatCount(point.plagiarism, lang)})`}
                          className="flex min-w-0 flex-1 flex-col justify-end"
                          style={{ height: "100%" }}
                        >
                          {point.plagiarism > 0 && (
                            <span
                              aria-hidden="true"
                              className="block w-full rounded-t bg-coin"
                              style={{
                                height: `${Math.max(3, (point.plagiarism / max) * 100)}%`,
                              }}
                            />
                          )}
                          <span
                            aria-hidden="true"
                            className={`block w-full ${
                              point.abuse > 0
                                ? "bg-ice-calm dark:bg-ice"
                                : "bg-ink/[0.08] dark:bg-white/[0.1]"
                            } ${point.plagiarism === 0 ? "rounded-t" : ""}`}
                            style={{
                              height: `${Math.max(3, (point.abuse / max) * 100)}%`,
                            }}
                          />
                        </span>
                      );
                    })}
                  </div>
                  <p className="aks-meta mt-1.5 flex justify-between tabular-nums">
                    <span>{`${dayLabel(summary.trend[0].date)} `}</span>
                    <span>
                      {dayLabel(summary.trend[summary.trend.length - 1].date)}
                    </span>
                  </p>
                </>
              )}
            </div>
            )}

            {/* One action queue across both systems: evidence
                first, then the decision ladder per case. */}
            <div>
              <p className="aks-stat-label">{t["mon.queue"]}</p>
              {notice && (
                <div className="mt-2">
                  <SuccessBox message={notice} />
                </div>
              )}
              {summary.queue.length === 0 ? (
                <p className="aks-meta mt-2 font-semibold">
                  {t["mon.queueEmpty"]}
                </p>
              ) : (
                <ul className="mt-1 divide-y divide-ink/[0.07] dark:divide-white/[0.07]">
                  {summary.queue.slice(0, queuePages.visible).map((item) => {
                    const key = `${item.kind}-${item.id}`;
                    const expanded = expandedKey === key;
                    return (
                      <li key={key}>
                        <button
                          type="button"
                          aria-expanded={expanded}
                          onClick={() =>
                            setExpandedKey(expanded ? null : key)
                          }
                          className="flex w-full flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5 text-left transition hover:bg-ink/[0.025] dark:hover:bg-white/[0.03]"
                        >
                          <AdminBadge
                            label={categoryLabel(t, item.category)}
                            tone={item.severity >= 0.8 ? "red" : "ice"}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold text-ink dark:text-white">
                              {`${item.title} `}
                            </span>
                            <span className="aks-meta block truncate">
                              {[
                                item.kind === "plagiarism"
                                  ? plagiarismStatusLabel(t, item.status)
                                  : humanizeKey(item.meta, lang),
                                item.meta && item.kind === "plagiarism"
                                  ? item.meta
                                  : "",
                                item.createdAt
                                  ? formatAdminDate(item.createdAt, lang)
                                  : "",
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                          </span>
                          {item.kind === "plagiarism" ? (
                            <SimilarityMeter
                              similarity={
                                item.severity > 0 ? item.severity : null
                              }
                              compact
                            />
                          ) : (
                            <span className="shrink-0 text-sm font-semibold tabular-nums text-ink dark:text-white">
                              {t["mon.queueRisk"].replace(
                                "{score}",
                                formatCount(
                                  Math.round(item.severity * 100),
                                  lang,
                                ),
                              )}
                            </span>
                          )}
                          <span className="aks-meta shrink-0 font-semibold text-ice-deep dark:text-ice-bright">
                            {t["mon.decide"]}
                            <span aria-hidden="true">
                              {expanded ? " ▴" : " ▾"}
                            </span>
                          </span>
                        </button>
                        {expanded && (
                          <DecisionPanel
                            item={item}
                            onDone={async (message) => {
                              setNotice(message);
                              setExpandedKey(null);
                              await load();
                            }}
                          />
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              <AdminShowMore total={summary.queue.length} visible={queuePages.visible} onShowMore={queuePages.showMore} />
              {variant === "inbox" && summary.totalOpen > 0 && (
                <p className="mt-3">
                  <Link href="/admin/monitoring" className="aks-link text-sm">
                    {t["admx.inboxOpenQueue"]}
                  </Link>
                </p>
              )}
            </div>
          </div>
          {variant === "full" && <AdminClusterPanel />}
        </>
      )}
    </section>
  );
}
