"use client";

// Contract extras sections for the contract detail page (Maulana):
// Tenggat (deadline + remaining time + extension request/decision),
// Dokumen & Laporan (official document download + report to the
// Novelovia team), Riwayat (history timeline). One primary action
// per section, flat ice blue. Dispute/messages stay where they were
// in ContractDetailClient — nothing here duplicates them.

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useConfirm } from "@/components/ConfirmDialog";
import { ModalShell } from "@/components/ModalShell";
import {
  canDecideExtension,
  deadlineParts,
  hasPendingExtension,
  historyChapterNumber,
  historyLabelKey,
  remainingSecondsUntil,
} from "@/lib/contractExtras";
import { formatCount, relativeTime, useI18n, type Dict, type UiLanguage } from "@/lib/i18n";
import {
  decideDeadlineExtension,
  downloadContractDocument,
  fetchContractHistory,
  fetchDeadlineExtensions,
  reportContract,
  requestDeadlineExtension,
  type Contract,
  type ContractHistoryEvent,
  type DeadlineExtension,
} from "@/lib/marketplace";
import {
  ErrorBox,
  StatusBadge,
  errorCode,
  inputClass,
  labelClass,
  marketplaceErrorMessage,
  primaryButtonClass,
  secondaryButtonClass,
} from "./MarketplaceUi";

const sectionClass = "mt-6 aks-card aks-card-pad";
const titleClass =
  "aks-h2";

function formatDateTime(iso: string, lang: UiLanguage): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(lang === "id" ? "id-ID" : "en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

/** "3 hari 5 jam" / "5 jam 20 menit" / "20 menit" from signed seconds. */
function durationText(t: Dict, lang: UiLanguage, remainingSeconds: number): string {
  const parts = deadlineParts(remainingSeconds);
  if (parts.days > 0) {
    return t.ctDurationDaysHours
      .replace("{days}", formatCount(parts.days, lang))
      .replace("{hours}", formatCount(parts.hours, lang));
  }
  if (parts.hours > 0) {
    return t.ctDurationHoursMinutes
      .replace("{hours}", formatCount(parts.hours, lang))
      .replace("{minutes}", formatCount(parts.minutes, lang));
  }
  if (parts.minutes > 0) {
    return t.ctDurationMinutes.replace(
      "{minutes}",
      formatCount(parts.minutes, lang),
    );
  }
  return t.ctDurationUnderMinute;
}

function extensionErrorMessage(t: Dict, err: unknown): string {
  switch (errorCode(err)) {
    case "extension_already_pending":
      return t.ctExtensionAlreadyPending;
    case "extension_already_decided":
      return t.ctExtensionAlreadyDecided;
    case "invalid_extension":
      return t.ctExtensionInvalid;
    case "forbidden":
      return t.ctExtensionForbidden;
    default:
      return marketplaceErrorMessage(t, err);
  }
}

/* ------------------------------------------------------------------ */
/* Tenggat: deadline, remaining time, extension request + decision    */
/* ------------------------------------------------------------------ */

export function ContractDeadlineSection({
  contract,
  viewerId,
  refreshKey,
  onChanged,
}: {
  contract: Contract;
  viewerId: string;
  refreshKey: number;
  onChanged: () => void;
}) {
  const { t, lang } = useI18n();
  const confirm = useConfirm();
  const [extensions, setExtensions] = useState<DeadlineExtension[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [days, setDays] = useState("7");
  const [reason, setReason] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const identity = `${viewerId}:${contract.id}`;
  const identityRef = useRef(identity);
  identityRef.current = identity;

  // Keep the countdown honest while the page sits open.
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const loadExtensions = useCallback(async () => {
    const forIdentity = identityRef.current;
    try {
      const fresh = await fetchDeadlineExtensions(contract.id);
      if (identityRef.current !== forIdentity) return;
      setExtensions(fresh);
      setLoadError(null);
    } catch (err) {
      if (identityRef.current !== forIdentity) return;
      setLoadError(marketplaceErrorMessage(t, err));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contract.id, refreshKey]);

  useEffect(() => {
    void loadExtensions();
  }, [loadExtensions]);

  const remaining = remainingSecondsUntil(contract.deadlineAt, nowMs);
  const overdue =
    remaining !== null && remaining < 0 && contract.status === "active";
  const pending = extensions ? hasPendingExtension(extensions) : false;
  const canRequest = contract.status === "active" && !pending;

  const requesterName = (id: string): string =>
    id === contract.writer.id
      ? contract.writer.displayName
      : id === contract.worker.id
        ? contract.worker.displayName
        : "Novelovia";

  async function onRequest(e: FormEvent) {
    e.preventDefault();
    const parsedDays = Number(days);
    if (
      !Number.isInteger(parsedDays) ||
      parsedDays < 1 ||
      parsedDays > 180 ||
      reason.trim().length < 3
    ) {
      setActionError(t.ctExtensionInvalid);
      return;
    }
    setBusy("request");
    setActionError(null);
    setSuccess(null);
    try {
      await requestDeadlineExtension(contract.id, parsedDays, reason);
      setFormOpen(false);
      setReason("");
      setSuccess(t.ctExtensionSent);
      onChanged();
    } catch (err) {
      setActionError(extensionErrorMessage(t, err));
      // A 409 means our list was stale — resync so the pending
      // request (and who decides it) shows correctly.
      if (errorCode(err) === "extension_already_pending") onChanged();
    } finally {
      setBusy(null);
    }
  }

  async function onDecide(extension: DeadlineExtension, approve: boolean) {
    const ok = await confirm(
      approve ? t.ctExtensionConfirmApprove : t.ctExtensionConfirmReject,
      approve ? undefined : { destructive: true },
    );
    if (!ok) return;
    setBusy(`decide-${extension.id}`);
    setActionError(null);
    setSuccess(null);
    try {
      await decideDeadlineExtension(contract.id, extension.id, approve);
      setSuccess(approve ? t.ctExtensionApprovedMsg : t.ctExtensionRejectedMsg);
      onChanged();
    } catch (err) {
      setActionError(extensionErrorMessage(t, err));
      if (
        errorCode(err) === "extension_already_decided" ||
        errorCode(err) === "forbidden"
      ) {
        onChanged();
      }
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className={sectionClass} aria-label={t.ctDeadlineTitle}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className={titleClass}>{t.ctDeadlineTitle}</h2>
          {contract.deadlineAt && remaining !== null ? (
            <>
              <p className="mt-1.5 text-sm font-semibold text-ink/75 dark:text-white/75">
                {t.ctDeadlineAt.replace(
                  "{date}",
                  formatDateTime(contract.deadlineAt, lang),
                )}
              </p>
              <p
                className={`aks-stat-num mt-1 ${
                  overdue
                    ? "text-danger dark:text-danger-bright"
                    : "text-ice-deep dark:text-ice-bright"
                }`}
                role={overdue ? "alert" : undefined}
              >
                {overdue
                  ? t.ctDeadlineOverdue.replace(
                      "{time}",
                      durationText(t, lang, remaining),
                    )
                  : t.ctDeadlineRemaining.replace(
                      "{time}",
                      durationText(t, lang, remaining),
                    )}
              </p>
            </>
          ) : (
            <p className="mt-1.5 text-sm font-semibold text-ink/65 dark:text-white/65">
              {t.ctDeadlineNone}
            </p>
          )}
        </div>
        {canRequest && !formOpen && (
          <button
            type="button"
            onClick={() => {
              setFormOpen(true);
              setActionError(null);
              setSuccess(null);
            }}
            className={primaryButtonClass}
          >
            {t.ctExtensionRequest}
          </button>
        )}
      </div>

      {success && (
        <p
          role="status"
          className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800 dark:border-emerald-400/30 dark:bg-emerald-500/10 dark:text-emerald-200"
        >
          {success}
        </p>
      )}
      {actionError && <ErrorBox message={actionError} />}

      {formOpen && canRequest && (
        <form
          onSubmit={onRequest}
          className="mt-4 space-y-3 rounded-lg border border-ink/10 bg-white p-4 dark:border-white/10 dark:bg-graphite-surface"
        >
          <div className="grid gap-3 sm:grid-cols-[180px_minmax(0,1fr)]">
            <div>
              <label htmlFor="extension-days" className={labelClass}>
                {t.ctExtensionDaysInput}
              </label>
              <input
                id="extension-days"
                type="number"
                min={1}
                max={180}
                step={1}
                inputMode="numeric"
                value={days}
                onChange={(e) => setDays(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="extension-reason" className={labelClass}>
                {t.ctExtensionReason}
              </label>
              <textarea
                id="extension-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value.slice(0, 1000))}
                rows={2}
                className={inputClass}
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={busy !== null}
              className={primaryButtonClass}
            >
              {busy === "request" ? t.submitting : t.ctExtensionSubmit}
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => setFormOpen(false)}
              className={secondaryButtonClass}
            >
              {t.cancel}
            </button>
          </div>
        </form>
      )}

      {loadError ? (
        <ErrorBox message={loadError} onRetry={() => void loadExtensions()} />
      ) : extensions && extensions.length > 0 ? (
        <ul className="mt-2">
          {extensions.map((extension) => {
            const decide = canDecideExtension(extension, viewerId);
            const mine = extension.requestedBy === viewerId;
            return (
              <li
                key={extension.id}
                className="border-t border-ink/10 py-4 dark:border-white/10"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="aks-h3">
                    {t.ctExtensionDaysLabel.replace(
                      "{days}",
                      formatCount(extension.days, lang),
                    )}
                  </span>
                  <StatusBadge
                    label={
                      extension.status === "approved"
                        ? t.ctExtensionStatusApproved
                        : extension.status === "rejected"
                          ? t.ctExtensionStatusRejected
                          : t.ctExtensionStatusPending
                    }
                    tone={
                      extension.status === "approved"
                        ? "green"
                        : extension.status === "rejected"
                          ? "red"
                          : "ice"
                    }
                  />
                  <span className="aks-meta">
                    {`${t.ctExtensionRequestedBy.replace("{name}", requesterName(extension.requestedBy))} · ${relativeTime(extension.createdAt, lang)}`}
                  </span>
                </div>
                {extension.reason && (
                  <p className="mt-1.5 whitespace-pre-wrap break-words text-sm leading-relaxed text-ink/80 dark:text-white/80">
                    {extension.reason}
                  </p>
                )}
                {extension.status === "pending" && mine && (
                  <p className="mt-1.5 text-sm font-semibold text-ink/60 dark:text-white/60">
                    {t.ctExtensionWaitingOther}
                  </p>
                )}
                {decide && (
                  <div className="mt-3">
                    <p className="text-sm font-semibold text-ink/70 dark:text-white/70">
                      {t.ctExtensionDecideHint}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => void onDecide(extension, true)}
                        className={primaryButtonClass}
                      >
                        {busy === `decide-${extension.id}`
                          ? t.submitting
                          : t.ctExtensionApprove}
                      </button>
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => void onDecide(extension, false)}
                        className="aks-btn-danger"
                      >
                        {t.ctExtensionReject}
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Dokumen & Laporan: official document + report to Novelovia         */
/* ------------------------------------------------------------------ */

export function ContractDocumentReportSection({
  contract,
}: {
  contract: Contract;
}) {
  const { t } = useI18n();
  const [downloading, setDownloading] = useState(false);
  const [downloadMsg, setDownloadMsg] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState("");
  const [reportBusy, setReportBusy] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [reportSent, setReportSent] = useState(false);

  async function onDownload() {
    setDownloading(true);
    setDownloadMsg(null);
    setDownloadError(null);
    try {
      const { blob, filename } = await downloadContractDocument(contract.id);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      setDownloadMsg(t.ctDownloaded.replace("{file}", filename));
    } catch (err) {
      setDownloadError(marketplaceErrorMessage(t, err));
    } finally {
      setDownloading(false);
    }
  }

  async function onReport(e: FormEvent) {
    e.preventDefault();
    if (reportReason.trim().length < 3) {
      setReportError(t.ctReportTooShort);
      return;
    }
    setReportBusy(true);
    setReportError(null);
    try {
      await reportContract(contract.id, reportReason);
      setReportOpen(false);
      setReportReason("");
      setReportSent(true);
    } catch (err) {
      setReportError(
        errorCode(err) === "report_already_open"
          ? t.ctReportAlreadyOpen
          : marketplaceErrorMessage(t, err),
      );
    } finally {
      setReportBusy(false);
    }
  }

  return (
    <section className={sectionClass} aria-label={t.ctDocReportTitle}>
      <h2 className={titleClass}>{t.ctDocReportTitle}</h2>
      <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-ink/65 dark:text-white/65">
        {t.ctDownloadDocumentHint}
      </p>
      <div className="mt-4 flex flex-wrap gap-3">
        <button
          type="button"
          disabled={downloading}
          onClick={() => void onDownload()}
          className={primaryButtonClass}
        >
          {downloading ? t.submitting : t.ctDownloadDocument}
        </button>
        <button
          type="button"
          disabled={reportSent}
          onClick={() => {
            setReportOpen(true);
            setReportError(null);
          }}
          className="aks-btn-danger"
        >
          {t.ctReportButton}
        </button>
      </div>
      {downloadMsg && (
        <p role="status" className="mt-3 text-sm font-semibold text-emerald-700 dark:text-emerald-300">
          {downloadMsg}
        </p>
      )}
      {downloadError && <ErrorBox message={downloadError} />}
      {reportSent && (
        <p
          role="status"
          className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800 dark:border-emerald-400/30 dark:bg-emerald-500/10 dark:text-emerald-200"
        >
          {t.ctReportSent}
        </p>
      )}

      {reportOpen && (
        <ModalShell
          label={t.ctReportTitle}
          onClose={() => setReportOpen(false)}
          closeDisabled={reportBusy}
        >
          <form onSubmit={onReport}>
            <h3 className="aks-h2">
              {t.ctReportTitle}
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-ink/65 dark:text-white/65">
              {t.ctReportHint}
            </p>
            <div className="mt-4">
              <label htmlFor="contract-report-reason" className={labelClass}>
                {t.ctReportReason}
              </label>
              <textarea
                id="contract-report-reason"
                value={reportReason}
                onChange={(e) => {
                  setReportReason(e.target.value.slice(0, 1000));
                  if (reportError) setReportError(null);
                }}
                placeholder={t.ctReportPlaceholder}
                rows={4}
                autoFocus
                className={inputClass}
              />
            </div>
            {reportError && (
              <p role="alert" className="mt-2 text-sm font-semibold text-danger dark:text-danger-bright">
                {reportError}
              </p>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="submit"
                disabled={reportBusy}
                className={primaryButtonClass}
              >
                {reportBusy ? t.submitting : t.ctReportSubmit}
              </button>
              <button
                type="button"
                disabled={reportBusy}
                onClick={() => setReportOpen(false)}
                className={secondaryButtonClass}
              >
                {t.cancel}
              </button>
            </div>
          </form>
        </ModalShell>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Riwayat: status / milestone / payment / extension timeline         */
/* ------------------------------------------------------------------ */

const HISTORY_PREVIEW_COUNT = 20;

export function ContractHistorySection({
  contract,
  refreshKey,
}: {
  contract: Contract;
  refreshKey: number;
}) {
  const { t, lang } = useI18n();
  const [events, setEvents] = useState<ContractHistoryEvent[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const identityRef = useRef(contract.id);
  identityRef.current = contract.id;

  const load = useCallback(async () => {
    const forId = identityRef.current;
    try {
      const history = await fetchContractHistory(contract.id);
      if (identityRef.current !== forId) return;
      // Backend sends oldest-first; the timeline reads newest-first.
      setEvents([...history.events].reverse());
      setLoadError(null);
    } catch (err) {
      if (identityRef.current !== forId) return;
      setLoadError(marketplaceErrorMessage(t, err));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contract.id, refreshKey]);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = events
    ? showAll
      ? events
      : events.slice(0, HISTORY_PREVIEW_COUNT)
    : [];

  return (
    <section className={sectionClass} aria-label={t.ctHistoryTitle}>
      <h2 className={titleClass}>{t.ctHistoryTitle}</h2>
      {loadError ? (
        <ErrorBox message={loadError} onRetry={() => void load()} />
      ) : events === null ? (
        <p className="mt-3 text-sm font-semibold text-ink/60 dark:text-white/60" aria-busy="true">
          {t.mpLoading}
        </p>
      ) : events.length === 0 ? (
        <div className="aks-empty mt-4"><p className="aks-empty-sub mt-0">{t.ctHistoryEmpty}</p></div>
      ) : (
        <>
          <ol className="mt-2">
            {visible.map((event, index) => {
              const labelKey = historyLabelKey(event.kind);
              const chapterNumber = historyChapterNumber(event.detail);
              const label = labelKey ? t[labelKey] : event.detail || event.kind;
              return (
                <li
                  key={`${event.at}-${event.kind}-${index}`}
                  className="flex gap-3 border-t border-ink/10 py-3 dark:border-white/10"
                >
                  <span
                    aria-hidden="true"
                    className="mt-[7px] h-2 w-2 shrink-0 rounded-full bg-ice"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-baseline gap-x-2 text-[15px] font-semibold text-ink dark:text-white">
                      <span>
                        {chapterNumber !== null && labelKey
                          ? `${t.chapter} ${chapterNumber} · ${label}`
                          : label}
                      </span>
                      {event.amountCoins !== null && event.amountCoins !== 0 && (
                        <span
                          className={
                            event.amountCoins > 0
                              ? "font-semibold text-emerald-700 dark:text-emerald-300"
                              : "font-semibold text-ink/70 dark:text-white/70"
                          }
                        >
                          {`${event.amountCoins > 0 ? "+" : "−"}${formatCount(Math.abs(event.amountCoins), lang)} ${t.coins}`}
                        </span>
                      )}
                    </p>
                    {/* Backend detail is Indonesian; in EN mode the
                        localized label (+ chapter) carries the meaning. */}
                    {lang === "id" && event.detail && labelKey && (
                      <p className="mt-0.5 text-sm leading-relaxed text-ink/65 dark:text-white/65">
                        {event.detail}
                      </p>
                    )}
                    <p className="mt-0.5 aks-meta">
                      {`${formatDateTime(event.at, lang)} · ${relativeTime(event.at, lang)}`}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
          {events.length > HISTORY_PREVIEW_COUNT && (
            <button
              type="button"
              onClick={() => setShowAll((prev) => !prev)}
              className={`${secondaryButtonClass} mt-3`}
            >
              {showAll
                ? t.ctHistoryShowLess
                : t.ctHistoryShowAll.replace(
                    "{count}",
                    formatCount(events.length, lang),
                  )}
            </button>
          )}
        </>
      )}
    </section>
  );
}
