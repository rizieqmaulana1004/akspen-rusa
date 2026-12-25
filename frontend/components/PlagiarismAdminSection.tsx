"use client";

// Admin plagiarism monitoring + queue (Moderasi → Plagiarisme,
// /admin/plagiarism): monitoring summary first (open / reviewing /
// confirmed / rejected, daily trend, last detection — Maulana,
// 2026-12-15), then similarity detections + original-author claims,
// evidence detail
// (score, chapter pairs, excerpts), and the staff decision form
// (confirm / reject / mark reviewing, mandatory reason, optional
// takedown + earnings redirect on confirm). The API executes every
// effect server-side and audit-logs it; this surface only sends the
// decision. Flat ice blue / graphite, editorial calm.

import Link from "@/components/LocaleLink";
import { useCallback, useEffect, useState } from "react";
import {
  AdminBadge,
  AdminEmptyNote,
  AdminGuard,
  AdminLoadingRows,
  AdminSectionError,
  AdminShell,
  AdminShowMore,
  useVisibleCount,
  adminErrorMessage,
  formatAdminDate,
} from "@/components/AdminUi";
import { useConfirm } from "@/components/ConfirmDialog";
import {
  ErrorBox,
  SuccessBox,
  inputClass,
  labelClass,
} from "@/components/MarketplaceUi";
import {
  SimilarityMeter,
  plagiarismSourceLabel,
  plagiarismStatusLabel,
  safeHttpUrl,
  PlagiarismStatusBadge,
} from "@/components/PlagiarismUi";
import { formatCount, useI18n } from "@/lib/i18n";
import {
  derivePlagiarismStats,
  mergePlagiarismStats,
} from "@/lib/plagiarism";
import {
  adminDecidePlagiarismCase,
  adminGetPlagiarismCase,
  adminListPlagiarismCases,
  adminPlagiarismStats,
  adminRedirectPlagiarismEarnings,
  adminScanPlagiarism,
  adminTakedownPlagiarismCase,
  type PlagiarismCase,
  type PlagiarismDecision,
  type PlagiarismNovelRef,
  type PlagiarismStats,
} from "@/lib/platformApi";

const STATUS_FILTERS = [
  "open",
  "reviewing",
  "confirmed",
  "rejected",
  "",
] as const;

function NovelRefLine({
  novel,
  fallback,
}: {
  novel: PlagiarismNovelRef | null;
  fallback: string;
}) {
  const title = novel?.title || fallback;
  return (
    <span className="min-w-0">
      {novel?.slug ? (
        <Link
          href={`/novel/${novel.id}`}
          className="font-semibold text-ink underline-offset-4 hover:text-ice-deep hover:underline dark:text-white dark:hover:text-ice-bright"
        >
          {title}
        </Link>
      ) : (
        <span className="font-semibold text-ink dark:text-white">{title}</span>
      )}
      {novel?.authorName && (
        <span className="aks-meta block truncate">{novel.authorName}</span>
      )}
    </span>
  );
}

function CaseList({
  cases,
  onOpen,
}: {
  cases: PlagiarismCase[];
  onOpen: (item: PlagiarismCase) => void;
}) {
  const { t, lang } = useI18n();
  const pages = useVisibleCount(15);
  return (
    <div className="mt-4 border-b border-ink/10 dark:border-white/10">
      {cases.slice(0, pages.visible).map((item) => (
        <section
          key={item.id}
          className="border-t border-ink/10 py-5 dark:border-white/10"
          aria-label={item.accused.title || item.id}
        >
          <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
            <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-2 sm:gap-8">
              <div className="min-w-0">
                <p className="aks-stat-label">{t["plag.accused"]}</p>
                <p className="mt-1 break-words">
                  <NovelRefLine novel={item.accused} fallback={item.id} />
                </p>
              </div>
              <div className="min-w-0">
                <p className="aks-stat-label">{t["plag.original"]}</p>
                <p className="mt-1 break-words">
                  <NovelRefLine
                    novel={item.original}
                    fallback={t["plag.originalUnknown"]}
                  />
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onOpen(item)}
              className="aks-btn-secondary aks-btn-sm shrink-0"
            >
              {t["plag.viewDetail"]}
            </button>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
            <PlagiarismStatusBadge status={item.status} />
            {item.source && (
              <AdminBadge
                label={plagiarismSourceLabel(t, item.source)}
                tone="muted"
              />
            )}
            <span className="inline-flex items-center gap-2">
              <span className="aks-meta font-semibold">
                {t["plag.similarity"]}
              </span>
              <SimilarityMeter similarity={item.similarity} compact />
            </span>
            {item.sharedShingles > 0 && (
              <span className="aks-meta tabular-nums">
                {t["plag.sharedShingles"].replace(
                  "{count}",
                  formatCount(item.sharedShingles, lang),
                )}
              </span>
            )}
            <span className="aks-meta">
              {[
                item.claimantName || item.claimantEmail
                  ? `${t["plag.claimant"]}: ${item.claimantName || item.claimantEmail}`
                  : "",
                item.createdAt ? formatAdminDate(item.createdAt, lang) : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </div>
        </section>
      ))}
      <AdminShowMore total={cases.length} visible={pages.visible} onShowMore={pages.showMore} />
    </div>
  );
}

/** Excerpts of one chapter pair, bounded: a heavily copied pair
 * can carry dozens of excerpt blocks. */
function PairExcerpts({
  excerpts,
}: {
  excerpts: PlagiarismCase["evidence"]["pairs"][number]["excerpts"];
}) {
  const { t } = useI18n();
  const pages = useVisibleCount(3);
  return (
    <>
      {excerpts.slice(0, pages.visible).map((excerpt, excerptIndex) => (
        <div key={excerptIndex} className="mt-3 grid gap-3 md:grid-cols-2">
          {(
            [
              [t["plag.excerptAccused"], excerpt.accused],
              [t["plag.excerptOriginal"], excerpt.original],
            ] as const
          ).map(([label, text]) =>
            text ? (
              <figure
                key={label}
                className="rounded-lg border border-ink/10 bg-ink/[0.02] px-4 py-3 dark:border-white/10 dark:bg-white/[0.03]"
              >
                <figcaption className="aks-stat-label">{label}</figcaption>
                <blockquote className="mt-1.5 whitespace-pre-wrap break-words font-reader text-[15px] leading-7 text-ink/90 dark:text-white/90">
                  {text}
                </blockquote>
              </figure>
            ) : null,
          )}
        </div>
      ))}
      <AdminShowMore
        total={excerpts.length}
        visible={pages.visible}
        onShowMore={pages.showMore}
      />
    </>
  );
}

function EvidenceDetail({ item }: { item: PlagiarismCase }) {
  const { t, lang } = useI18n();
  const notePages = useVisibleCount(5);
  const pairPages = useVisibleCount(5);
  const evidence = item.evidence;
  const evidenceUrl = evidence.url ? safeHttpUrl(evidence.url) : null;
  const hasEvidence =
    evidence.description ||
    evidence.url ||
    evidence.notes.length > 0 ||
    evidence.pairs.length > 0;

  return (
    <section aria-label={t["plag.evidence"]} className="mt-8">
      <h2 className="aks-h2">{t["plag.evidence"]}</h2>
      {!hasEvidence ? (
        <p
          role="note"
          className="mt-3 border-l-2 border-coin bg-coin-soft/60 px-3.5 py-2.5 text-sm font-semibold leading-6 text-ink dark:border-coin-bright dark:bg-coin/10 dark:text-coin-bright"
        >
          {t["plag.evidenceEmpty"]}
        </p>
      ) : (
        <div className="mt-3">
          {evidence.description && (
            <div>
              <h3 className="aks-stat-label">{t["plag.description"]}</h3>
              <p className="mt-1.5 max-w-3xl whitespace-pre-wrap break-words text-[15px] leading-7 text-ink/90 dark:text-white/90">
                {evidence.description}
              </p>
            </div>
          )}
          {evidence.notes.slice(0, notePages.visible).map((note, index) => (
            <p
              key={index}
              className="mt-3 max-w-3xl whitespace-pre-wrap break-words text-[15px] leading-7 text-ink/90 dark:text-white/90"
            >
              {note}
            </p>
          ))}
          <AdminShowMore
            total={evidence.notes.length}
            visible={notePages.visible}
            onShowMore={notePages.showMore}
          />
          {evidence.url && (
            <p className="mt-3 text-sm">
              <span className="font-semibold text-ink dark:text-white">
                {`${t["plag.evidenceUrl"]}: `}
              </span>
              {evidenceUrl ? (
                <a
                  href={evidenceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="aks-link break-all"
                >
                  {evidence.url}
                </a>
              ) : (
                <span className="break-all text-ink/70 dark:text-white/70">
                  {evidence.url}
                </span>
              )}
            </p>
          )}

          {evidence.pairs.length > 0 && (
            <div className="mt-6">
              <h3 className="aks-stat-label">{t["plag.chapterPairs"]}</h3>
              <div className="mt-2 border-b border-ink/10 dark:border-white/10">
                {evidence.pairs.slice(0, pairPages.visible).map((pair, pairIndex) => (
                  <article
                    key={pairIndex}
                    className="border-t border-ink/10 py-4 dark:border-white/10"
                  >
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                      <p className="min-w-0 text-sm font-semibold text-ink dark:text-white">
                        {`${t["plag.accusedChapter"]} ${pair.accusedLabel || t["plag.chapterUnknown"]}`}
                        <span
                          aria-hidden="true"
                          className="mx-2 text-ice-deep/60 dark:text-ice-bright/60"
                        >
                          ↔
                        </span>
                        {`${t["plag.originalChapter"]} ${pair.originalLabel || t["plag.chapterUnknown"]}`}
                      </p>
                      {pair.similarity !== null && (
                        <SimilarityMeter similarity={pair.similarity} compact />
                      )}
                      {pair.sharedShingles > 0 && (
                        <span className="aks-meta tabular-nums">
                          {t["plag.sharedShingles"].replace(
                            "{count}",
                            formatCount(pair.sharedShingles, lang),
                          )}
                        </span>
                      )}
                    </div>
                    <PairExcerpts excerpts={pair.excerpts} />
                  </article>
                ))}
              </div>
              <AdminShowMore
                total={evidence.pairs.length}
                visible={pairPages.visible}
                onShowMore={pairPages.showMore}
              />
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function DecisionForm({
  item,
  onDecided,
  onActionDone,
}: {
  item: PlagiarismCase;
  onDecided: (decision: PlagiarismDecision) => Promise<void>;
  onActionDone: (message: string) => Promise<void>;
}) {
  const { t, lang } = useI18n();
  const confirm = useConfirm();
  // Confirming always redirects earnings to the original author /
  // claimant server-side; without a recipient the backend refuses
  // (plagiarism_recipient_required), so confirm stays disabled.
  const canRedirect = Boolean(item.originalAuthorId || item.claimantId);
  const [reason, setReason] = useState("");
  // Takedown is an explicit opt-in (backend default false).
  const [takedown, setTakedown] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const decided = item.status === "confirmed" || item.status === "rejected";

  async function decide(decision: PlagiarismDecision) {
    // Reason is mandatory for confirmed/rejected, optional for
    // marking reviewing (backend rule).
    if (decision !== "reviewing" && reason.trim().length < 3) {
      setError(t["plag.reasonRequired"]);
      document.getElementById("plag-decision-reason")?.focus();
      return;
    }
    const title = item.accused.title || item.id;
    const effects =
      (takedown ? t["plag.confirmDialogTakedown"] : "") +
      t["plag.confirmDialogRedirect"];
    const confirmText =
      decision === "confirmed"
        ? t["plag.confirmDialog"]
            .replace("{title}", title)
            .replace("{effects}", effects)
        : decision === "rejected"
          ? t["plag.rejectDialog"].replace("{title}", title)
          : t["plag.reviewingDialog"].replace("{title}", title);
    if (!(await confirm(confirmText, { destructive: decision === "confirmed" && takedown }))) {
      return;
    }
    setBusy(decision);
    setError(null);
    try {
      await adminDecidePlagiarismCase(item.id, {
        decision,
        reason,
        takedown,
      });
      setReason("");
      await onDecided(decision);
    } catch (err) {
      setError(adminErrorMessage(t, err));
    } finally {
      setBusy(null);
    }
  }

  async function takedownNow() {
    if (reason.trim().length < 3) {
      setError(t["plag.reasonRequired"]);
      document.getElementById("plag-decision-reason")?.focus();
      return;
    }
    if (
      !(await confirm(
        t["plag.takedownDialog"].replace(
          "{title}",
          item.accused.title || item.id,
        ),
        { destructive: true },
      ))
    ) {
      return;
    }
    setBusy("takedown");
    setError(null);
    try {
      await adminTakedownPlagiarismCase(item.id, reason);
      setReason("");
      await onActionDone(t["plag.takedownDoneNotice"]);
    } catch (err) {
      setError(adminErrorMessage(t, err));
    } finally {
      setBusy(null);
    }
  }

  async function redirectNow() {
    setBusy("redirect");
    setError(null);
    try {
      const result = await adminRedirectPlagiarismEarnings(item.id);
      await onActionDone(
        t["plag.redirectSweepDone"]
          .replace(
            "{moved}",
            formatCount(result.redirect?.movedCoins ?? 0, lang),
          )
          .replace(
            "{debt}",
            formatCount(result.redirect?.redirectDebtCoins ?? 0, lang),
          ),
      );
    } catch (err) {
      setError(adminErrorMessage(t, err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-label={t["plag.decisionTitle"]} className="mt-10 max-w-3xl">
      <h2 className="aks-h2">{t["plag.decisionTitle"]}</h2>
      {decided && (
        <p role="note" className="aks-meta mt-2 font-semibold">
          {t["plag.decidedNote"]}
        </p>
      )}
      {error && (
        <div className="mt-3">
          <ErrorBox message={error} />
        </div>
      )}
      <div className="mt-4">
        <label className={labelClass} htmlFor="plag-decision-reason">
          {t["plag.reasonLabel"]}
        </label>
        <textarea
          id="plag-decision-reason"
          className={inputClass}
          rows={3}
          maxLength={2000}
          value={reason}
          placeholder={t["plag.reasonPlaceholder"]}
          onChange={(event) => setReason(event.target.value)}
        />
      </div>

      {!decided && (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-ink/10 px-3.5 py-3 dark:border-white/10">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 shrink-0 accent-ice-calm"
              checked={takedown}
              onChange={(event) => setTakedown(event.target.checked)}
            />
            <span>
              <span className="block text-sm font-semibold text-ink dark:text-white">
                {t["plag.takedownLabel"]}
              </span>
              <span className="aks-meta mt-0.5 block">{t["plag.takedownHint"]}</span>
            </span>
          </label>
          <div
            className={`rounded-lg border border-ink/10 px-3.5 py-3 dark:border-white/10 ${
              canRedirect ? "" : "opacity-55"
            }`}
          >
            <span className="block text-sm font-semibold text-ink dark:text-white">
              {t["plag.redirectLabel"]}
            </span>
            <span className="aks-meta mt-0.5 block">
              {canRedirect
                ? t["plag.redirectHint"]
                : t["plag.redirectNoRecipient"]}
            </span>
          </div>
        </div>
      )}

      <div className="mt-5 flex flex-wrap gap-2.5">
        {!decided && (
          <>
            <button
              type="button"
              disabled={busy !== null || !canRedirect}
              title={canRedirect ? undefined : t["plag.redirectNoRecipient"]}
              onClick={() => void decide("confirmed")}
              className="aks-btn-danger"
            >
              {busy === "confirmed" ? t.submitting : t["plag.confirmButton"]}
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void decide("rejected")}
              className="aks-btn-secondary"
            >
              {busy === "rejected" ? t.submitting : t["plag.rejectButton"]}
            </button>
            {item.status !== "reviewing" && (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void decide("reviewing")}
                className="aks-btn-ghost"
              >
                {busy === "reviewing" ? t.submitting : t["plag.reviewingButton"]}
              </button>
            )}
          </>
        )}
        {item.status !== "rejected" && !item.takedown && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void takedownNow()}
            className="aks-btn-secondary"
          >
            {busy === "takedown" ? t.submitting : t["plag.takedownNowButton"]}
          </button>
        )}
        {item.status === "confirmed" && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void redirectNow()}
            className="aks-btn-secondary"
          >
            {busy === "redirect" ? t.submitting : t["plag.redirectSweepButton"]}
          </button>
        )}
      </div>
    </section>
  );
}

/**
 * Status counts above the queue (click = filter) + last automatic
 * detection. The daily trend and unified queue live only in the
 * canonical monitoring page (/admin/monitoring) — not duplicated
 * here (audit UI konsistensi 2026-12-16).
 */
function MonitoringSummary({
  stats,
  onFilter,
}: {
  stats: PlagiarismStats;
  onFilter: (status: (typeof STATUS_FILTERS)[number]) => void;
}) {
  const { t, lang } = useI18n();
  const blocks = [
    { status: "open", label: t["plag.monitorOpen"], value: stats.open },
    {
      status: "reviewing",
      label: t["plag.monitorReviewing"],
      value: stats.reviewing,
    },
    {
      status: "confirmed",
      label: t["plag.monitorConfirmed"],
      value: stats.confirmed,
    },
    {
      status: "rejected",
      label: t["plag.monitorRejected"],
      value: stats.rejected,
    },
  ] as const;
  return (
    <section
      aria-label={t["plag.monitorTitle"]}
      className="border-b border-ink/10 pb-6 dark:border-white/10"
    >
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="aks-h2">{t["plag.monitorTitle"]}</h2>
        {stats.newToday !== null && stats.newToday > 0 && (
          <AdminBadge
            label={t["plag.monitorNewToday"].replace(
              "{count}",
              formatCount(stats.newToday, lang),
            )}
            tone="red"
          />
        )}
      </div>

      <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 lg:grid-cols-4">
        {blocks.map((block) => (
          <button
            key={block.status}
            type="button"
            onClick={() => onFilter(block.status)}
            className="border-t-2 border-ice-deep/40 pt-2.5 text-left transition hover:border-ice-deep dark:border-ice-bright/40 dark:hover:border-ice-bright"
          >
            <span className="aks-stat-label block">{block.label}</span>
            <span className="aks-stat-num mt-1 block">
              {block.value === null ? "—" : formatCount(block.value, lang)}
            </span>
          </button>
        ))}
      </div>

      <div className="mt-5 flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
        <div className="min-w-0">
          <p className="aks-stat-label">{t["plag.monitorLastDetection"]}</p>
          {stats.lastDetectionAt ? (
            <div className="mt-2">
              <p className="text-sm font-semibold text-ink dark:text-white">
                {formatAdminDate(stats.lastDetectionAt, lang)}
              </p>
              {stats.lastDetectionTitle && (
                <p className="mt-1 break-words text-sm">
                  {stats.lastDetectionSlug ? (
                    <Link
                      href={`/novel/${stats.lastDetectionNovelId || stats.lastDetectionSlug}`}
                      className="font-semibold text-ink underline-offset-4 hover:text-ice-deep hover:underline dark:text-white dark:hover:text-ice-bright"
                    >
                      {stats.lastDetectionTitle}
                    </Link>
                  ) : (
                    <span className="font-semibold text-ink dark:text-white">
                      {stats.lastDetectionTitle}
                    </span>
                  )}
                </p>
              )}
              {stats.lastDetectionSimilarity !== null && (
                <p className="mt-1.5 inline-flex items-center gap-2">
                  <span className="aks-meta font-semibold">
                    {t["plag.similarity"]}
                  </span>
                  <SimilarityMeter
                    similarity={stats.lastDetectionSimilarity}
                    compact
                  />
                </p>
              )}
            </div>
          ) : (
            <p className="aks-meta mt-2 font-semibold">
              {t["plag.monitorLastDetectionNone"]}
            </p>
          )}
        </div>
        <p>
          <Link href="/admin/monitoring" className="aks-link text-sm">
            {t["admx.navMonitoring"]}
          </Link>
        </p>
      </div>
    </section>
  );
}

function PlagiarismQueue() {
  const { t, lang } = useI18n();
  const [cases, setCases] = useState<PlagiarismCase[] | null>(null);
  const [stats, setStats] = useState<PlagiarismStats | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [filter, setFilter] = useState<(typeof STATUS_FILTERS)[number]>("open");
  const [selected, setSelected] = useState<PlagiarismCase | null>(null);
  const [detailError, setDetailError] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    // Monitoring stats and the queue load together; a stats
    // failure only means the summary derives from the cases
    // (mergePlagiarismStats), never a blank header.
    const [list, summary] = await Promise.allSettled([
      adminListPlagiarismCases(),
      adminPlagiarismStats(),
    ]);
    if (summary.status === "fulfilled") setStats(summary.value);
    if (list.status === "fulfilled") {
      setCases(list.value);
    } else {
      setError(list.reason);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function onScan() {
    setScanning(true);
    try {
      const scan = await adminScanPlagiarism();
      setNotice(
        scan.skippedLocked
          ? t["plag.scanSkipped"]
          : t["plag.scanDone"]
              .replace("{cases}", formatCount(scan.casesCreated, lang))
              .replace("{flags}", formatCount(scan.flagsCreated, lang))
              .replace("{swept}", formatCount(scan.redirectsSwept, lang)),
      );
      await load();
    } catch (err) {
      setError(err);
    } finally {
      setScanning(false);
    }
  }

  async function openCase(item: PlagiarismCase) {
    setSelected(item);
    setDetailError(false);
    setNotice(null);
    try {
      const detail = await adminGetPlagiarismCase(item.id);
      // Keep the list snapshot's fields when the detail payload is
      // thinner (evidence is the part the detail exists for).
      setSelected({
        ...item,
        ...detail,
        accused: detail.accused.title ? detail.accused : item.accused,
        original: detail.original ?? item.original,
        similarity: detail.similarity ?? item.similarity,
        sharedShingles: detail.sharedShingles || item.sharedShingles,
      });
    } catch {
      setDetailError(true);
    }
  }

  async function onActionDone(message: string) {
    setNotice(message);
    await load();
    if (selected) {
      try {
        setSelected(await adminGetPlagiarismCase(selected.id));
      } catch {
        // Keep the current detail; the notice already landed.
      }
    }
  }

  async function onDecided(decision: PlagiarismDecision) {
    setNotice(
      decision === "confirmed"
        ? t["plag.decisionDoneConfirmed"]
        : decision === "rejected"
          ? t["plag.decisionDoneRejected"]
          : t["plag.decisionDoneReviewing"],
    );
    setSelected((current) =>
      current ? { ...current, status: decision } : current,
    );
    await load();
  }

  if (selected) {
    const item = selected;
    return (
      <div>
        <button
          type="button"
          onClick={() => setSelected(null)}
          className="aks-btn-ghost aks-btn-sm -ml-3.5"
        >
          {`← ${t["plag.backToList"]}`}
        </button>
        {notice && (
          <div className="mt-3">
            <SuccessBox message={notice} />
          </div>
        )}
        {detailError && (
          <p
            role="alert"
            className="mt-3 border-l-2 border-coin bg-coin-soft/60 px-3.5 py-2.5 text-sm font-semibold leading-6 text-ink dark:border-coin-bright dark:bg-coin/10 dark:text-coin-bright"
          >
            {t["plag.detailLoadError"]}
          </p>
        )}

        <div className="mt-4 grid gap-5 border-b border-ink/10 pb-6 dark:border-white/10 sm:grid-cols-2 sm:gap-10">
          <div className="min-w-0">
            <p className="aks-stat-label">{t["plag.accused"]}</p>
            <p className="mt-1.5 break-words text-lg">
              <NovelRefLine novel={item.accused} fallback={item.id} />
            </p>
          </div>
          <div className="min-w-0">
            <p className="aks-stat-label">{t["plag.original"]}</p>
            <p className="mt-1.5 break-words text-lg">
              <NovelRefLine
                novel={item.original}
                fallback={t["plag.originalUnknown"]}
              />
            </p>
          </div>
        </div>

        <dl className="mt-5 flex flex-wrap gap-x-10 gap-y-4">
          <div>
            <dt className="aks-stat-label">{t["plag.similarity"]}</dt>
            <dd className="mt-1.5">
              <SimilarityMeter similarity={item.similarity} />
            </dd>
          </div>
          {item.sharedShingles > 0 && (
            <div>
              <dt className="aks-stat-label">{t["plag.evidence"]}</dt>
              <dd className="aks-stat-num mt-1 text-lg">
                {t["plag.sharedShingles"].replace(
                  "{count}",
                  formatCount(item.sharedShingles, lang),
                )}
              </dd>
            </div>
          )}
          <div>
            <dt className="aks-stat-label">{t.admStatusLabel}</dt>
            <dd className="mt-1.5 flex flex-wrap gap-1.5">
              <PlagiarismStatusBadge status={item.status} />
              {item.source && (
                <AdminBadge
                  label={plagiarismSourceLabel(t, item.source)}
                  tone="muted"
                />
              )}
              {item.takedown && (
                <AdminBadge label={t["plag.takedownDone"]} tone="red" />
              )}
              {item.redirectEarnings && (
                <AdminBadge
                  label={t["plag.redirectDoneCoins"].replace(
                    "{count}",
                    formatCount(item.redirectedCoins, lang),
                  )}
                  tone="ice"
                />
              )}
              {item.redirectDebtCoins > 0 && (
                <AdminBadge
                  label={t["plag.redirectDebtCoins"].replace(
                    "{count}",
                    formatCount(item.redirectDebtCoins, lang),
                  )}
                  tone="red"
                />
              )}
            </dd>
          </div>
          {(item.claimantName || item.claimantEmail) && (
            <div>
              <dt className="aks-stat-label">{t["plag.claimant"]}</dt>
              <dd className="mt-1.5 text-sm font-semibold text-ink dark:text-white">
                {item.claimantName || item.claimantEmail}
                {item.claimantName && item.claimantEmail && (
                  <span className="aks-meta block font-normal">
                    {item.claimantEmail}
                  </span>
                )}
              </dd>
            </div>
          )}
          {item.createdAt && (
            <div>
              <dt className="aks-stat-label">{t["plag.reportedAt"]}</dt>
              <dd className="aks-meta mt-1.5 font-semibold">
                {formatAdminDate(item.createdAt, lang)}
              </dd>
            </div>
          )}
        </dl>

        {item.decisionReason && (
          <p className="mt-5 max-w-3xl border-l-2 border-ice-deep/50 py-1 pl-4 text-sm leading-6 text-ink/85 dark:border-ice-bright/50 dark:text-white/85">
            <span className="font-semibold">{`${t["plag.recordedReason"]}: `}</span>
            {item.decisionReason}
          </p>
        )}

        <EvidenceDetail item={item} />
        <DecisionForm
          key={item.id}
          item={item}
          onDecided={onDecided}
          onActionDone={onActionDone}
        />
      </div>
    );
  }

  const visible = (cases ?? []).filter(
    (item) => filter === "" || item.status === filter,
  );
  const countFor = (status: string) =>
    (cases ?? []).filter((item) => status === "" || item.status === status)
      .length;

  return (
    <div>
      {notice && <SuccessBox message={notice} />}
      {(cases !== null || stats !== null) && (
        <MonitoringSummary
          stats={mergePlagiarismStats(
            stats,
            derivePlagiarismStats(cases ?? []),
          )}
          onFilter={setFilter}
        />
      )}
      <div className="mt-5 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={scanning}
          onClick={() => void onScan()}
          className="aks-btn-secondary aks-btn-sm mr-2"
        >
          {scanning ? t.submitting : t["plag.scanButton"]}
        </button>
      </div>
      <div
        className="mt-3 flex flex-wrap gap-1.5"
        role="group"
        aria-label={t.admStatusLabel}
      >
        {STATUS_FILTERS.map((status) => (
          <button
            key={status || "all"}
            type="button"
            aria-pressed={filter === status}
            onClick={() => setFilter(status)}
            className={`aks-pill ${filter === status ? "aks-pill-active" : ""}`}
          >
            {status === ""
              ? t["plag.filterAll"]
              : plagiarismStatusLabel(t, status)}
            {cases !== null && (
              <span className="tabular-nums opacity-75">
                {formatCount(countFor(status), lang)}
              </span>
            )}
          </button>
        ))}
      </div>

      {error !== null && cases === null ? (
        <AdminSectionError error={error} onRetry={() => void load()} />
      ) : cases === null ? (
        <AdminLoadingRows />
      ) : visible.length === 0 ? (
        <AdminEmptyNote text={t["plag.empty"]} />
      ) : (
        <>
          {error !== null && (
            <AdminSectionError error={error} onRetry={() => void load()} />
          )}
          <CaseList cases={visible} onOpen={(item) => void openCase(item)} />
        </>
      )}
    </div>
  );
}

export function PlagiarismAdminSection() {
  const { t } = useI18n();
  return (
    <AdminGuard>
      <AdminShell
        active="plagiarism"
        title={t["plag.title"]}
        subtitle={t["plag.subtitle"]}
      >
        <PlagiarismQueue />
      </AdminShell>
    </AdminGuard>
  );
}
