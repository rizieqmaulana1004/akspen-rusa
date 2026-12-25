"use client";

import { useConfirm } from "@/components/ConfirmDialog";

// Admin operations, one real route per section (/admin/reports,
// /admin/disputes, /admin/holds, /admin/audit): report queue
// (list-detail, evidence before actions), studio/contract dispute
// decisions, dispute-hold release, and the audit log. Overview
// counters merged into the work inbox (/admin); coin-abuse flags
// live only in the canonical monitoring queue (/admin/monitoring)
// and its anti-abuse workbench — no duplicate flag list here.
// Manual-ID forms live in a sheet, not stacked under the list.
// Every mutation is confirmed first and audited server-side.

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "@/components/LocaleLink";
import {
  AdminGuard,
  AdminSheet,
  AdminShell,
  AdminShowMore,
  AdminToolbar,
  useVisibleCount,
  adminErrorMessage,
  type AdminSection,
} from "@/components/AdminUi";
import { ErrorBox, SuccessBox } from "@/components/MarketplaceUi";
import { humanizeKey } from "@/lib/apiShape";
import { useI18n, type Dict, type UiLanguage } from "@/lib/i18n";
import {
  adminAuditLog,
  adminListReports,
  adminOverview,
  adminReleaseDisputeHolds,
  adminResolveContractDispute,
  adminResolveReport,
  adminResolveStudioDispute,
  type AdminAuditEntry,
  type AdminOverview,
  type AdminReport,
  type DisputeOutcome,
  type ReportAction,
  type StudioDisputeRefType,
} from "@/lib/platformApi";

function formatDate(iso: string, lang: UiLanguage): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat(lang === "id" ? "id-ID" : "en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(d);
}

function Section({
  title,
  hint,
  children,
}: {
  /** Omit when the shell heading already names this section. */
  title?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={title} className="mt-10 first:mt-0">
      {title && <h2 className="aks-section-title">{title}</h2>}
      {hint && (
        <p className="mt-1.5 max-w-2xl text-sm leading-6 text-ink/60 dark:text-white/60">
          {hint}
        </p>
      )}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function EmptyNote({ text }: { text: string }) {
  return (
    <div className="aks-empty">
      <p className="aks-empty-title">{text}</p>
    </div>
  );
}

interface OverviewDispute {
  refType: StudioDisputeRefType;
  id: string;
  label: string;
  escrowHeld: number;
}

interface OverviewContractDispute {
  id: string;
  label: string;
  escrowHeld: number;
}

interface OverviewHold {
  contractId: string;
  status: string;
  holds: number;
  totalCoins: number;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function disputeLabel(row: Record<string, unknown>, fallback: string): string {
  const title = row.novel_title ?? row.title;
  return typeof title === "string" && title ? title : fallback;
}

/**
 * Overview shape (backend moderation.go): nested counters plus
 * queues — studio_disputes.{cover,audiobook}, disputed_contracts,
 * dispute_holds.contracts. Parse tolerantly so an older/newer
 * backend degrades to the manual forms instead of crashing.
 */
function overviewDisputes(overview: AdminOverview | null): OverviewDispute[] {
  const studio = asRecord(overview?.studio_disputes);
  if (!studio) return [];
  const rows: OverviewDispute[] = [];
  const collect = (value: unknown, refType: StudioDisputeRefType) => {
    if (!Array.isArray(value)) return;
    for (const item of value) {
      const row = asRecord(item);
      if (!row || typeof row.id !== "string" || !row.id) continue;
      rows.push({
        refType,
        id: row.id,
        label: disputeLabel(row, row.id),
        escrowHeld:
          typeof row.escrow_held_coins === "number"
            ? row.escrow_held_coins
            : 0,
      });
    }
  };
  collect(studio.cover, "cover_contract");
  collect(studio.audiobook, "audiobook_project");
  return rows;
}

function overviewContractDisputes(
  overview: AdminOverview | null,
): OverviewContractDispute[] {
  const value = overview?.disputed_contracts;
  if (!Array.isArray(value)) return [];
  const rows: OverviewContractDispute[] = [];
  for (const item of value) {
    const row = asRecord(item);
    if (!row || typeof row.id !== "string" || !row.id) continue;
    rows.push({
      id: row.id,
      label: disputeLabel(row, row.id),
      escrowHeld:
        typeof row.escrow_held_coins === "number" ? row.escrow_held_coins : 0,
    });
  }
  return rows;
}

function overviewHolds(overview: AdminOverview | null): OverviewHold[] {
  const holds = asRecord(overview?.dispute_holds);
  const value = holds?.contracts;
  if (!Array.isArray(value)) return [];
  const rows: OverviewHold[] = [];
  for (const item of value) {
    const row = asRecord(item);
    if (!row || typeof row.contract_id !== "string" || !row.contract_id) {
      continue;
    }
    rows.push({
      contractId: row.contract_id,
      status: typeof row.contract_status === "string" ? row.contract_status : "",
      holds: typeof row.holds === "number" ? row.holds : 0,
      totalCoins: typeof row.total_coins === "number" ? row.total_coins : 0,
    });
  }
  return rows;
}

function numAt(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Human-labelled overview counters (ID/EN from the dictionary).
 * The backend shape is nested (moderation.go adminOverview); raw API
 * keys like openReports must never reach the screen.
 */
export function overviewCounters(
  overview: AdminOverview | null,
  t: Dict,
  lang: UiLanguage,
): [string, string][] {
  if (!overview) return [];
  const reports = asRecord(overview.reports);
  const studio = asRecord(overview.studio_disputes);
  const holds = asRecord(overview.dispute_holds);
  const flags = asRecord(overview.coin_abuse_flags);
  const rows: [string, number | null][] = [
    [t.admCountOpenReports, numAt(reports?.open)],
    [t.admCountDisputedCover, numAt(studio?.cover_count)],
    [t.admCountDisputedAudiobook, numAt(studio?.audiobook_count)],
    [t.admCountDisputedContracts, numAt(overview.disputed_contracts_count)],
    [t.admCountDisputeHolds, numAt(holds?.holds)],
    [t.admCountDisputeHoldCoins, numAt(holds?.total_coins)],
    [t.admCountOpenFlags, numAt(flags?.open)],
    [t.admCountConfirmedFlags, numAt(flags?.confirmed)],
    [t.admCountSuspendedUsers, numAt(overview.suspended_users)],
  ];
  const pairs: [string, string][] = rows
    .filter((row): row is [string, number] => row[1] !== null)
    .map(([label, value]) => [label, String(value)]);
  const oldest = reports?.oldest_open_at;
  if (typeof oldest === "string" && oldest) {
    pairs.splice(1, 0, [t.admCountOldestReport, formatDate(oldest, lang)]);
  }
  return pairs;
}

export type AdminOperationsSection = Extract<
  AdminSection,
  "reports" | "disputes" | "holds" | "audit"
>;

function OperationsAdmin({ section }: { section: AdminOperationsSection }) {
  const { t, lang } = useI18n();
  const confirm = useConfirm();
  const sectionTitle =
    section === "reports"
      ? t.admReports
      : section === "disputes"
        ? t.admDisputes
        : section === "holds"
          ? t.admNavHoldsFlags
          : t.admAuditLog;
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [reports, setReports] = useState<AdminReport[]>([]);
  const [audit, setAudit] = useState<AdminAuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [auditQuery, setAuditQuery] = useState("");
  const auditPages = useVisibleCount(25);
  const reportPages = useVisibleCount(20);
  const disputePages = useVisibleCount(15);
  const contractDisputePages = useVisibleCount(15);
  const holdPages = useVisibleCount(15);
  const requestSeq = useRef(0);

  // Manual-action forms (usable even when a queue endpoint is empty
  // or the overview shape carries no queue rows).
  const [disputeRefType, setDisputeRefType] =
    useState<StudioDisputeRefType>("cover_contract");
  const [disputeId, setDisputeId] = useState("");
  const [holdContractId, setHoldContractId] = useState("");
  // List-detail: one report open at a time, evidence before actions.
  const [openReportId, setOpenReportId] = useState<string | null>(null);
  const [reportStatus, setReportStatus] = useState("open");
  const [manualError, setManualError] = useState<string | null>(null);
  // Manual-ID forms in a sheet instead of stacked under the list.
  const [manualOpen, setManualOpen] = useState(false);

  const load = useCallback(async () => {
    const seq = ++requestSeq.current;
    setLoading(true);
    setLoadError(null);
    // Only the active section's data: one failing endpoint must
    // not blank a healthy section (audit konsol 2026-12-16).
    try {
      if (section === "reports") {
        const loaded = await adminListReports(reportStatus);
        if (seq === requestSeq.current) setReports(loaded);
      } else if (section === "audit") {
        const loaded = await adminAuditLog();
        if (seq === requestSeq.current) setAudit(loaded);
      } else {
        const loaded = await adminOverview();
        if (seq === requestSeq.current) setOverview(loaded);
      }
    } catch (err) {
      if (seq === requestSeq.current) {
        setLoadError(adminErrorMessage(t, err));
      }
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [t, section, reportStatus]);

  useEffect(() => {
    void load();
  }, [load]);

  async function runAction(
    key: string,
    action: () => Promise<string | void>,
    manual = false,
  ) {
    if (!(await confirm(t.admConfirmAction, { destructive: true }))) return;
    setBusy(key);
    setActionError(null);
    setManualError(null);
    setNotice(null);
    try {
      const message = await action();
      if (manual) setManualOpen(false);
      setNotice(message || (manual ? t["admx.opsManualDone"] : t.admActionDone));
      await load();
    } catch (err) {
      // Manual-ID errors render inside the sheet, not behind it.
      if (manual) setManualError(adminErrorMessage(t, err));
      else setActionError(adminErrorMessage(t, err));
    } finally {
      setBusy(null);
    }
  }

  const disputes = overviewDisputes(overview);
  const contractDisputes = overviewContractDisputes(overview);
  const holdGroups = overviewHolds(overview);

  function resolveReport(report: AdminReport, action: ReportAction) {
    void runAction(`report-${report.id}-${action}`, async () => {
      await adminResolveReport(report.id, action);
    });
  }

  function resolveDispute(
    refType: StudioDisputeRefType,
    id: string,
    outcome: DisputeOutcome,
    manual = false,
  ) {
    if (!id.trim()) return;
    void runAction(
      `dispute-${id}-${outcome}`,
      async () => {
        await adminResolveStudioDispute(refType, id.trim(), outcome);
        setDisputeId("");
      },
      manual,
    );
  }

  const filteredAudit = audit.filter((entry) => {
    const needle = auditQuery.trim().toLowerCase();
    if (!needle) return true;
    return [entry.action, entry.targetType, entry.targetId, entry.actorName, entry.actorId, entry.details]
      .join(" ")
      .toLowerCase()
      .includes(needle);
  });

  return (
    <AdminShell active={section} title={sectionTitle} subtitle={t.admOpsSubtitle}>
      <AdminToolbar>
        {(loadError || actionError || notice) && (
          <div className="w-full">
            {loadError && <ErrorBox message={loadError} />}
            {actionError && <ErrorBox message={actionError} />}
            {notice && <SuccessBox message={notice} />}
          </div>
        )}
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          aria-busy={loading || undefined}
          className="aks-btn-secondary"
        >
          {loading ? t.mpLoading : t.admRefresh}
        </button>
        {section === "reports" && (
          <div>
            <label className="aks-label" htmlFor="report-status">
              {t.admStatusLabel}
            </label>
            <select
              id="report-status"
              className="aks-input"
              value={reportStatus}
              aria-busy={loading || undefined}
              onChange={(e) => setReportStatus(e.target.value)}
            >
              <option value="open">{humanizeKey("open", lang)}</option>
              <option value="actioned">{humanizeKey("actioned", lang)}</option>
              <option value="dismissed">{humanizeKey("dismissed", lang)}</option>
              <option value="all">{t["admx.abuseQueueAll"]}</option>
            </select>
          </div>
        )}
        {(section === "disputes" || section === "holds") && (
          <button
            type="button"
            onClick={() => {
              setManualError(null);
              setManualOpen(true);
            }}
            className="aks-btn-primary"
          >
            {section === "disputes" ? t.admDisputeId : t.admContractId}
          </button>
        )}
      </AdminToolbar>

      {section === "reports" && (
      <Section>
        {reports.length === 0 ? (
          <EmptyNote text={t.admReportsEmpty} />
        ) : (
          <>
          <ul className="border-t border-ink/10 dark:border-white/10">
            {reports.slice(0, reportPages.visible).map((report) => {
              const open = openReportId === report.id;
              return (
              <li
                key={report.id}
                className="border-b border-ink/[0.07] dark:border-white/[0.07]"
              >
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setOpenReportId(open ? null : report.id)}
                  className="flex w-full flex-wrap items-baseline gap-x-3 gap-y-1 py-3.5 text-left text-sm"
                >
                  <strong className="font-semibold text-ink dark:text-white">
                    {`${report.targetType ? humanizeKey(report.targetType, lang) : t.admTarget} `}
                  </strong>
                  <span className="aks-meta">
                    {`${t.admStatusLabel}: ${humanizeKey(report.status, lang)}`}
                  </span>
                  {report.createdAt && (
                    <time className="aks-meta tabular-nums">
                      {formatDate(report.createdAt, lang)}
                    </time>
                  )}
                  <span aria-hidden="true" className="aks-meta ml-auto font-semibold">
                    {open ? "▴" : "▾"}
                  </span>
                </button>
                {open && (
                  <div className="pb-4">
                    <p className="aks-id break-all">{report.targetId}</p>
                    {report.context && (
                      <p className="mt-1 text-sm font-semibold text-ink dark:text-white">
                        {report.context}
                      </p>
                    )}
                    <p className="mt-1 max-w-3xl text-sm leading-6 text-ink/80 dark:text-white/80">
                      {report.reason}
                    </p>
                    {report.reporterName && (
                      <p className="aks-meta mt-1">
                        {`${t.mpWriter}: ${report.reporterName}`}
                      </p>
                    )}
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => resolveReport(report, "dismiss")}
                        className="aks-btn-secondary aks-btn-sm"
                      >
                        {t.admReportDismiss}
                      </button>
                      {report.targetType === "comment" && (
                        <button
                          type="button"
                          disabled={busy !== null}
                          onClick={() => resolveReport(report, "hide_comment")}
                          className="aks-btn-secondary aks-btn-sm"
                        >
                          {t.admReportHideComment}
                        </button>
                      )}
                      {(report.targetType === "novel" ||
                        report.targetType === "chapter") && (
                        <button
                          type="button"
                          disabled={busy !== null}
                          onClick={() => resolveReport(report, "takedown_novel")}
                          className="aks-btn-danger aks-btn-sm"
                        >
                          {t.admReportTakedown}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </li>
              );
            })}
          </ul>
          <AdminShowMore total={reports.length} visible={reportPages.visible} onShowMore={reportPages.showMore} />
          </>
        )}
      </Section>
      )}

      {section === "disputes" && (
        <>
      <Section title={t.admDisputes} hint={t.admDisputesHint}>
        {disputes.length > 0 && (
          <>
          <ul className="border-t border-ink/10 dark:border-white/10">
            {disputes.slice(0, disputePages.visible).map((dispute) => (
              <li
                key={`${dispute.refType}-${dispute.id}`}
                className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-ink/[0.07] py-3 dark:border-white/[0.07]"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-ink dark:text-white">
                    {`${dispute.label} `}
                  </span>
                  <span className="aks-meta block break-all">
                    {dispute.refType === "cover_contract"
                      ? t.admDisputeCover
                      : t.admDisputeAudiobook}
                    {dispute.escrowHeld > 0 &&
                      ` · ${t.admEscrowHeld.replace("{coins}", String(dispute.escrowHeld))}`}
                    {` · ${dispute.id}`}
                  </span>
                </span>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() =>
                    resolveDispute(dispute.refType, dispute.id, "worker")
                  }
                  className="aks-btn-secondary aks-btn-sm"
                >
                  {t.admOutcomeWorker}
                </button>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() =>
                    resolveDispute(dispute.refType, dispute.id, "writer")
                  }
                  className="aks-btn-secondary aks-btn-sm"
                >
                  {t.admOutcomeWriter}
                </button>
              </li>
            ))}
          </ul>
          <div className="mb-6">
            <AdminShowMore total={disputes.length} visible={disputePages.visible} onShowMore={disputePages.showMore} />
          </div>
          </>
        )}
      </Section>
      <Section title={t.admContractDisputes}>
        {contractDisputes.length === 0 ? (
          <EmptyNote text={t.admContractDisputesEmpty} />
        ) : (
        <>
        <ul className="border-t border-ink/10 dark:border-white/10">
          {contractDisputes.slice(0, contractDisputePages.visible).map((dispute) => (
            <li
              key={dispute.id}
              className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-ink/[0.07] py-3 dark:border-white/[0.07]"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-ink dark:text-white">
                  {`${dispute.label} `}
                </span>
                <span className="aks-meta block break-all">
                  {dispute.escrowHeld > 0 &&
                    `${t.admEscrowHeld.replace("{coins}", String(dispute.escrowHeld))} · `}
                  {dispute.id}
                </span>
              </span>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() =>
                  void runAction(`contract-${dispute.id}-resume`, async () => {
                    await adminResolveContractDispute(dispute.id, "resume");
                  })
                }
                className="aks-btn-secondary aks-btn-sm"
              >
                {t.admResumeContract}
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() =>
                  void runAction(`contract-${dispute.id}-cancel`, async () => {
                    await adminResolveContractDispute(dispute.id, "cancel");
                  })
                }
                className="aks-btn-danger aks-btn-sm"
              >
                {t.admCancelContract}
              </button>
            </li>
          ))}
        </ul>
        <AdminShowMore total={contractDisputes.length} visible={contractDisputePages.visible} onShowMore={contractDisputePages.showMore} />
        </>
        )}
      </Section>
        </>
      )}

      {section === "holds" && (
        <>
      <Section title={t.admHoldRelease} hint={t.admHoldHint}>
        {holdGroups.length > 0 && (
          <>
          <ul className="border-t border-ink/10 dark:border-white/10">
            {holdGroups.slice(0, holdPages.visible).map((hold) => (
              <li
                key={hold.contractId}
                className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-ink/[0.07] py-3 dark:border-white/[0.07]"
              >
                <span className="min-w-0 flex-1">
                  <span className="aks-id block break-all">
                    {`${hold.contractId} `}
                  </span>
                  <span className="aks-meta block">
                    {`${humanizeKey(hold.status, lang)} · ${hold.holds} · ${hold.totalCoins} ${t.coins}`}
                  </span>
                </span>
                {(["worker", "writer"] as DisputeOutcome[]).map((outcome) => (
                  <button
                    key={outcome}
                    type="button"
                    disabled={busy !== null}
                    onClick={() =>
                      void runAction(
                        `hold-${hold.contractId}-${outcome}`,
                        async () => {
                          const result = await adminReleaseDisputeHolds(
                            hold.contractId,
                            outcome,
                          );
                          return t["admx.opsHoldsReleased"]
                            .replace("{released}", String(result.released))
                            .replace("{total}", String(result.totalCoins));
                        },
                      )
                    }
                    className="aks-btn-secondary aks-btn-sm"
                  >
                    {outcome === "worker"
                      ? t.admOutcomeWorker
                      : t.admOutcomeWriter}
                  </button>
                ))}
              </li>
            ))}
          </ul>
          <div className="mb-6">
            <AdminShowMore total={holdGroups.length} visible={holdPages.visible} onShowMore={holdPages.showMore} />
          </div>
          </>
        )}
      </Section>
      <Section title={t.admAbuseFlags}>
        <p className="max-w-2xl text-sm leading-6 text-ink/70 dark:text-white/70">
          {`${t["admx.monitoringSubtitle"]} `}
          <Link href="/admin/monitoring" className="aks-link">
            {t["admx.navMonitoring"]}
          </Link>
        </p>
      </Section>
        </>
      )}

      {section === "audit" && (
      <Section>
        <div className="mb-4 max-w-xl">
          <label htmlFor="audit-search" className="aks-label">
            {lang === "id" ? "Cari aksi / pelaku / target" : "Search action / actor / target"}
          </label>
          <input
            id="audit-search"
            type="search"
            value={auditQuery}
            onChange={(e) => {
              setAuditQuery(e.target.value);
              auditPages.reset();
            }}
            className="aks-input"
          />
        </div>
        {audit.length === 0 ? (
          <EmptyNote text={t.admAuditEmpty} />
        ) : filteredAudit.length === 0 ? (
          <EmptyNote text={t["admx.opsAuditNoResults"]} />
        ) : (
          <>
          <ul className="border-t border-ink/10 dark:border-white/10">
            {filteredAudit
              .slice(0, auditPages.visible)
              .map((entry) => (
              <li
                key={entry.id}
                className="border-b border-ink/[0.07] py-2.5 dark:border-white/[0.07]"
              >
                <p className="flex flex-wrap items-baseline gap-x-3 text-sm">
                  <strong className="font-semibold text-ink dark:text-white">
                    {`${humanizeKey(entry.action, lang)} `}
                  </strong>
                  <span className="aks-id break-all">
                    {humanizeKey(entry.targetType, lang)}
                    {entry.targetId ? ` · ${entry.targetId}` : ""}
                  </span>
                  {(entry.actorName || entry.actorId) && (
                    <span className="aks-id break-all">
                      {entry.actorName || entry.actorId}
                    </span>
                  )}
                  {entry.createdAt && (
                    <time className="aks-meta tabular-nums">
                      {formatDate(entry.createdAt, lang)}
                    </time>
                  )}
                </p>
                {entry.details && entry.details !== "{}" && (
                  <p className="aks-id mt-1 break-all">
                    {entry.details}
                  </p>
                )}
              </li>
              ))}
          </ul>
          <AdminShowMore
            total={filteredAudit.length}
            visible={auditPages.visible}
            onShowMore={auditPages.showMore}
          />
          </>
        )}
      </Section>
      )}
      <AdminSheet
        open={manualOpen}
        title={section === "disputes" ? t.admDisputes : t.admHoldRelease}
        subtitle={section === "disputes" ? t.admDisputesHint : t.admHoldHint}
        onClose={() => setManualOpen(false)}
      >
        {manualError && (
          <div className="mb-4">
            <ErrorBox message={manualError} />
          </div>
        )}
        {section === "disputes" ? (
          <div>
        <div className="grid max-w-2xl gap-4 sm:grid-cols-[180px_minmax(0,1fr)]">
          <div>
            <label htmlFor="dispute-ref-type" className="aks-label">
              {t.mpFilterType}
            </label>
            <select
              id="dispute-ref-type"
              value={disputeRefType}
              onChange={(e) =>
                setDisputeRefType(e.target.value as StudioDisputeRefType)
              }
              className="aks-input"
            >
              <option value="cover_contract">{t.admDisputeCover}</option>
              <option value="audiobook_project">{t.admDisputeAudiobook}</option>
            </select>
          </div>
          <div>
            <label htmlFor="dispute-id" className="aks-label">
              {t.admDisputeId}
            </label>
            <input
              id="dispute-id"
              value={disputeId}
              onChange={(e) => setDisputeId(e.target.value)}
              className="aks-input"
              autoComplete="off"
            />
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy !== null || !disputeId.trim()}
            onClick={() => resolveDispute(disputeRefType, disputeId, "worker", true)}
            className="aks-btn-primary"
          >
            {`${t.admResolve}: ${t.admOutcomeWorker}`}
          </button>
          <button
            type="button"
            disabled={busy !== null || !disputeId.trim()}
            onClick={() => resolveDispute(disputeRefType, disputeId, "writer", true)}
            className="aks-btn-secondary"
          >
            {`${t.admResolve}: ${t.admOutcomeWriter}`}
          </button>
        </div>
          </div>
        ) : (
          <div>
        <div className="max-w-2xl">
          <label htmlFor="hold-contract-id" className="aks-label">
            {t.admContractId}
          </label>
          <input
            id="hold-contract-id"
            value={holdContractId}
            onChange={(e) => setHoldContractId(e.target.value)}
            className="aks-input"
            autoComplete="off"
          />
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {(["worker", "writer"] as DisputeOutcome[]).map((outcome) => (
            <button
              key={outcome}
              type="button"
              disabled={busy !== null || !holdContractId.trim()}
              onClick={() =>
                void runAction(
                  `hold-${outcome}`,
                  async () => {
                    const result = await adminReleaseDisputeHolds(
                      holdContractId.trim(),
                      outcome,
                    );
                    setHoldContractId("");
                    return t["admx.opsHoldsReleased"]
                      .replace("{released}", String(result.released))
                      .replace("{total}", String(result.totalCoins));
                  },
                  true,
                )
              }
              className={
                outcome === "worker"
                  ? "aks-btn-primary"
                  : "aks-btn-secondary"
              }
            >
              {outcome === "worker" ? t.admOutcomeWorker : t.admOutcomeWriter}
            </button>
          ))}
        </div>
          </div>
        )}
      </AdminSheet>
    </AdminShell>
  );
}

export function AdminOperationsClient({
  section,
}: {
  section: AdminOperationsSection;
}) {
  return (
    <AdminGuard>
      <OperationsAdmin section={section} />
    </AdminGuard>
  );
}
