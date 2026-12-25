"use client";

import { useConfirm } from "@/components/ConfirmDialog";

// Contract detail: terms snapshot, escrow view, milestones, and role-based
// actions — translator delivers chapters; writer accepts/rejects
// milestones, completes, charges retainer; either party cancels/disputes;
// both can rate once the contract is completed.

import Link from "@/components/LocaleLink";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError } from "@/lib/api";
import {
  MIN_CHAPTER_WORDS,
  missingChapterWords,
} from "@/lib/chapterPublish";
import { useAuth } from "@/lib/auth";
import { useStudioHost } from "@/components/useStudioHost";
import { formatCount, relativeTime, useI18n } from "@/lib/i18n";
import {
  acceptMilestone,
  cancelContract,
  chargeRetainer,
  completeContract,
  disputeContract,
  fetchContract,
  fetchMilestonePreview,
  rateContract,
  rejectMilestone,
  type Contract,
  type Milestone,
  type RejectCategory,
} from "@/lib/marketplace";
import {
  ErrorBox,
  LoginPrompt,
  StatusBadge,
  SuccessBox,
  TabPanel,
  UnderlineTabs,
  contractStatusLabel,
  contractStatusTone,
  inputClass,
  labelClass,
  languageName,
  marketplaceErrorMessage,
  milestoneStatusLabel,
  milestoneStatusTone,
  primaryButtonClass,
  schemeLabel,
  secondaryButtonClass,
  termsText,
  typeLabel,
} from "./MarketplaceUi";
import { PendingLink } from "./PendingLink";
import { TranslatorWorkbench } from "./TranslatorWorkbench";
import { ContractMessages } from "./ContractMessages";
import { reviewEditorChapter } from "@/lib/roleWorkflows";
import {
  ContractDeadlineSection,
  ContractDocumentReportSection,
  ContractHistorySection,
} from "./ContractExtras";

export function ContractDetailClient({ contractId }: { contractId: string }) {
  const { t, lang } = useI18n();
  const { href: creatorHref } = useStudioHost();
  const confirm = useConfirm();
  const { user, loading: authLoading, refreshBalance } = useAuth();

  const [contract, setContract] = useState<Contract | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  // Action succeeded but the refetch failed: keep showing the
  // contract with a "don't repeat the action" warning instead of
  // replacing the page with a load-error + retry that reads as
  // "the action failed, try it again".
  const [reloadWarning, setReloadWarning] = useState<string | null>(null);
  const identity = `${user?.id ?? "anon"}:${contractId}`;
  const identityRef = useRef(identity);
  identityRef.current = identity;

  // Reject-with-reason form (per milestone)
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [rejectCategory, setRejectCategory] = useState<RejectCategory>("accuracy");
  // Milestone text preview (writer must see the delivered text
  // before accepting) + inline per-milestone error so a
  // chapter_too_short refusal is visible where the click happened,
  // not only in the page-top error box.
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [previews, setPreviews] = useState<
    Record<string, { title: string; body: string; wordCount: number }>
  >({});
  const [previewBusyId, setPreviewBusyId] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<Record<string, string>>({});
  const [milestoneError, setMilestoneError] = useState<{
    id: string;
    message: string;
  } | null>(null);
  const [reviewRevisionId, setReviewRevisionId] = useState<string | null>(null);
  const [reviewRevisionReason, setReviewRevisionReason] = useState("");

  // Bumped after deadline-extension actions so the Tenggat/Riwayat
  // sections refetch alongside the contract itself.
  const [extrasKey, setExtrasKey] = useState(0);
  const [tab, setTab] = useState<"pekerjaan" | "pesan" | "dokumen">("pekerjaan");

  // Rating form
  const [stars, setStars] = useState(5);
  const [ratingComment, setRatingComment] = useState("");

  const load = useCallback(
    async (opts?: { keepOnError?: boolean }): Promise<boolean> => {
      const forIdentity = identityRef.current;
      if (!opts?.keepOnError) {
        setLoadError(null);
        setNotFound(false);
        setNeedsLogin(false);
      }
      try {
        const fresh = await fetchContract(contractId);
        if (identityRef.current !== forIdentity) return false;
        setContract(fresh);
        setLoadError(null);
        setReloadWarning(null);
        return true;
      } catch (err) {
        if (identityRef.current !== forIdentity) return false;
        if (opts?.keepOnError) {
          // Caller (post-action reload) reports this itself; the
          // already-loaded contract stays on screen.
          return false;
        }
        if (err instanceof ApiError && (err.status === 404 || err.status === 403)) {
          setNotFound(true);
        } else if (err instanceof ApiError && err.status === 401) {
          setNeedsLogin(true);
        } else {
          setLoadError(marketplaceErrorMessage(t, err));
        }
        return false;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [contractId, reloadKey],
  );

  const resetIdentityRef = useRef(identity);
  useEffect(() => {
    if (resetIdentityRef.current !== identity) {
      resetIdentityRef.current = identity;
      setContract(null);
      setSuccess(null);
      setActionError(null);
      setReloadWarning(null);
    }
    void load();
  }, [identity, load]);

  if (authLoading || (!contract && !loadError && !notFound && !needsLogin)) {
    return (
      <div className="mx-auto max-w-2xl py-14" aria-label={t.mpLoading}>
        <div aria-hidden="true" className="aks-skeleton h-10 w-2/3" />
        <div aria-hidden="true" className="aks-skeleton mt-5 h-48" />
        <p className="mt-6 text-center font-semibold text-ink/60 dark:text-white/60">{t.mpLoading}</p>
      </div>
    );
  }
  if (needsLogin || !user) {
    return <LoginPrompt next={`/contracts/${contractId}`} />;
  }
  if (notFound) {
    return (
      <div className="aks-empty my-10 text-center">
        <p className="aks-section-title">{t.ctNotFound}</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <PendingLink href="/contracts" className="aks-btn-primary">
            {t.ctBackToContracts}
          </PendingLink>
          <PendingLink href={creatorHref("/studio")} className="aks-btn-secondary">
            {t.studioBackToStudio}
          </PendingLink>
        </div>
      </div>
    );
  }
  if (loadError || !contract) {
    return (
      <div className="py-8 sm:py-10">
        <ErrorBox message={loadError ?? t.mpLoadError} onRetry={() => setReloadKey((k) => k + 1)} />
      </div>
    );
  }

  const isWriter = user.id === contract.writer.id;
  const isWorker = user.id === contract.worker.id;
  const isActive = contract.status === "active";
  const terms = termsText(t, contract, lang);
  const milestones = [...contract.milestones].sort(
    (a, b) => a.chapterNumber - b.chapterNumber,
  );
  const acceptedCount = milestones.filter((m) => m.status === "accepted").length;
  const releasedPercent =
    contract.escrow.total > 0
      ? Math.min(100, Math.round((contract.escrow.released / contract.escrow.total) * 100))
      : 0;
  const hasRetainer =
    contract.retainerCoinsPerMonth !== null && contract.retainerCoinsPerMonth > 0;

  /** Run an action, then refetch so escrow/milestones reflect the server. */
  async function runAction(
    key: string,
    action: () => Promise<string | null>,
    moneyMoved = false,
    onError?: (message: string) => void,
  ) {
    const forIdentity = identityRef.current;
    setBusy(key);
    setActionError(null);
    setSuccess(null);
    setReloadWarning(null);
    let message: string | null;
    try {
      message = await action();
    } catch (err) {
      if (identityRef.current === forIdentity) {
        const message = marketplaceErrorMessage(t, err);
        setActionError(message);
        onError?.(message);
        setBusy(null);
      }
      return;
    }
    // The action itself succeeded from here on. A failed refetch
    // must never be presented as a failed action inviting a retry
    // of e.g. a retainer charge or milestone acceptance.
    if (identityRef.current !== forIdentity) return;
    if (message) setSuccess(message);
    if (moneyMoved) void refreshBalance();
    const reloaded = await load({ keepOnError: true });
    if (identityRef.current === forIdentity) {
      if (!reloaded) {
        setReloadWarning(
          lang === "id"
            ? "Aksi berhasil, tapi tampilan gagal dimuat ulang. Jangan ulangi aksinya — muat ulang halaman ini saja untuk melihat keadaan terbaru."
            : "The action succeeded, but the view failed to reload. Do not repeat the action — just reload this page to see the latest state.",
        );
      }
      setBusy(null);
    }
  }

  async function togglePreview(milestone: Milestone) {
    if (!contract?.translatedNovel) return;
    if (previewId === milestone.id) {
      setPreviewId(null);
      return;
    }
    setPreviewId(milestone.id);
    if (previews[milestone.id]) return;
    setPreviewBusyId(milestone.id);
    setPreviewError((prev) => ({ ...prev, [milestone.id]: "" }));
    try {
      const preview = await fetchMilestonePreview(
        contract.translatedNovel.slug,
        milestone.chapterNumber,
      );
      setPreviews((prev) => ({ ...prev, [milestone.id]: preview }));
    } catch (err) {
      setPreviewError((prev) => ({
        ...prev,
        [milestone.id]: marketplaceErrorMessage(t, err),
      }));
    } finally {
      setPreviewBusyId(null);
    }
  }

  async function onMilestone(milestone: Milestone, kind: "accept" | "reject") {
    if (!contract) return;
    if (kind === "accept") {
      const preview = previews[milestone.id];
      const ok = await confirm(
        lang === "id"
          ? `Terima bab ${milestone.chapterNumber} dan cairkan ${formatCount(milestone.amountCoins, lang)} koin dari escrow? Bab terjemahan langsung diterbitkan${preview ? ` (${formatCount(preview.wordCount, lang)} kata)` : ""}.`
          : `Accept chapter ${milestone.chapterNumber} and release ${formatCount(milestone.amountCoins, lang)} coins from escrow? The translated chapter publishes immediately${preview ? ` (${formatCount(preview.wordCount, lang)} words)` : ""}.`,
      );
      if (!ok) return;
    }
    setMilestoneError(null);
    void runAction(
      `milestone-${milestone.id}`,
      async () => {
        if (kind === "accept") await acceptMilestone(contract.id, milestone.id);
        else {
          await rejectMilestone(contract.id, milestone.id, rejectReason.trim(), rejectCategory);
          setRejectingId(null);
          setRejectReason("");
        }
        return kind === "accept"
          ? lang === "id"
            ? `Bab ${milestone.chapterNumber} diterima dan diterbitkan.`
            : `Chapter ${milestone.chapterNumber} accepted and published.`
          : null;
      },
      kind === "accept",
      (message) => setMilestoneError({ id: milestone.id, message }),
    );
  }

  async function onComplete() {
    if (!contract || !(await confirm(t.ctConfirmComplete))) return;
    void runAction("complete", async () => {
      await completeContract(contract.id);
      return null;
    }, true);
  }

  async function onCancel() {
    if (!contract || !(await confirm(t.ctConfirmCancel, { destructive: true }))) return;
    void runAction("cancel", async () => {
      await cancelContract(contract.id);
      return null;
    }, true);
  }

  async function onDispute() {
    if (!contract || !(await confirm(t.ctConfirmDispute))) return;
    void runAction("dispute", async () => {
      await disputeContract(contract.id);
      return null;
    });
  }

  async function onChargeRetainer() {
    if (!contract || contract.retainerCurrentPeriodPaid) return;
    const period = contract.retainerPeriodStart
      ? new Intl.DateTimeFormat(lang === "id" ? "id-ID" : "en-US", {
          month: "long",
          year: "numeric",
          timeZone: "Asia/Jakarta",
        }).format(new Date(`${contract.retainerPeriodStart}T00:00:00+07:00`))
      : "";
    const ok = await confirm(
      lang === "id"
        ? `Bayar retainer ${period} sebesar ${formatCount(contract.retainerCoinsPerMonth ?? 0, lang)} koin ke ${contract.worker.displayName}? Saldo koinmu berkurang sekarang.`
        : `Pay the ${period} retainer of ${formatCount(contract.retainerCoinsPerMonth ?? 0, lang)} coins to ${contract.worker.displayName}? Your coin balance is charged now.`,
    );
    if (!ok) return;
    void runAction(
      "retainer",
      async () => {
        const result = await chargeRetainer(contract.id);
        return result.alreadyPaid ? t.ctRetainerAlreadyPaid : t.ctRetainerCharged;
      },
      true,
    );
  }

  function onExtrasChanged() {
    setExtrasKey((k) => k + 1);
    void load({ keepOnError: true });
  }

  async function onRate(e: FormEvent) {
    e.preventDefault();
    if (!contract) return;
    await runAction("rate", async () => {
      await rateContract(contract.id, stars, ratingComment);
      return t.ctRateThanks;
    });
  }

  return (
    <div className="py-8 sm:py-10">
      <nav aria-label={t.ctBackToContracts} className="flex flex-wrap gap-2">
        <PendingLink href="/contracts" className="aks-btn-ghost aks-btn-sm">
          ← {t.ctBackToContracts}
        </PendingLink>
        <PendingLink href={creatorHref("/studio")} className="aks-btn-ghost aks-btn-sm">
          {t.studioBackToStudio}
        </PendingLink>
      </nav>

      <section className="mt-4 border-b border-ink/10 pb-7 text-ink dark:border-white/10 dark:text-white">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge label={typeLabel(t, contract.type)} tone="ice" />
          <StatusBadge label={schemeLabel(t, contract.scheme)} tone="ice" />
          <StatusBadge
            label={contractStatusLabel(t, contract.status)}
            tone={contractStatusTone(contract.status)}
          />
        </div>
        <h1 className="aks-page-title mt-3 break-words text-balance">
          <Link href={`/novel/${contract.novel.id}`} className="hover:text-ice-deep dark:hover:text-ice-bright">
            {contract.novel.title}
          </Link>
        </h1>
        <p className="aks-page-sub">
          {`${languageName(contract.sourceLanguage, lang)}${contract.targetLanguage ? ` → ${languageName(contract.targetLanguage, lang)}` : ""} · ${contract.chaptersCount} ${t.chapters} · ${t.ctProgress}: ${acceptedCount}/${contract.chaptersCount}`}
        </p>
        <p className="aks-meta mt-2">
          {`${t.mpWriter}: ${contract.writer.displayName} · ${contract.type === "editor" ? t.mpTypeEditor : t.mpTranslator}: ${contract.worker.displayName}${isWriter ? ` · ${t.ctYouWriter}` : isWorker ? ` · ${t.ctYouWorker}` : ""}`}
        </p>
        {contract.translatedNovel && (
          <p className="mt-2 text-sm">
            {`${t.ctTranslatedNovel}: `}
            <Link
              href={`/novel/${contract.translatedNovel.id}`}
              className="aks-link"
            >
              {contract.translatedNovel.title}
            </Link>
          </p>
        )}
      </section>

      {success && <SuccessBox message={success} />}
      {reloadWarning && (
        <div role="alert" className="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900 dark:border-amber-400/30 dark:bg-amber-500/10 dark:text-amber-200">
          <p>{reloadWarning}</p>
          <button
            type="button"
            onClick={() => void load({ keepOnError: true }).then((ok) => {
              if (ok) setReloadWarning(null);
            })}
            className="mt-2 inline-flex min-h-[38px] items-center rounded-lg border border-amber-300 bg-white px-4 text-sm font-semibold text-amber-900 transition hover:bg-amber-100 dark:border-amber-400/40 dark:bg-white/10 dark:text-amber-100"
          >
            {lang === "id" ? "Muat Ulang Tampilan Saja" : "Reload View Only"}
          </button>
        </div>
      )}
      {actionError && <ErrorBox message={actionError} />}

      {/* Rail ringkasan + tab Pekerjaan|Pesan|Dokumen (audit UI
          konsistensi 2026-12-16): bukan lagi tumpukan 10+ card.
          Panel tetap mounted supaya draf pesan/pekerjaan aman. */}
      <div className="mt-6 grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
        <aside
          aria-label={lang === "id" ? "Ringkasan kontrak" : "Contract summary"}
          className="min-w-0 lg:order-2 lg:sticky lg:top-24"
        >
          <h2 className="aks-kicker mb-3">
            {lang === "id" ? "Ringkasan" : "Summary"}
          </h2>
      <div className="grid min-w-0 gap-4 [&>*]:min-w-0">
        <section className="aks-card aks-card-pad">
          <h2 className="aks-h2">{t.ctTerms}</h2>
          {terms && <p className="mt-2 text-lg font-semibold tabular-nums text-ice-deep dark:text-ice-bright">{terms}</p>}
          <dl className="mt-2 divide-y divide-ink/[0.07] text-sm dark:divide-white/[0.07]">
            <div className="flex items-baseline justify-between gap-4 py-2.5">
              <dt>{t.mpScheme}</dt>
              <dd className="font-semibold tabular-nums text-ink dark:text-white">{schemeLabel(t, contract.scheme)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-4 py-2.5">
              <dt>{t.ctPlatformFee}</dt>
              <dd className="font-semibold tabular-nums text-ink dark:text-white">{contract.platformFeePercent}%</dd>
            </div>
            <div className="flex items-baseline justify-between gap-4 py-2.5">
              <dt>{t.mpChaptersCount}</dt>
              <dd className="font-semibold tabular-nums text-ink dark:text-white">{contract.chaptersCount}</dd>
            </div>
            {hasRetainer && (
              <div className="flex items-baseline justify-between gap-4 py-2.5">
                <dt>{lang === "id" ? "Retainer bulan ini" : "This month's retainer"}</dt>
                <dd>
                  <StatusBadge
                    label={
                      contract.retainerCurrentPeriodPaid
                        ? lang === "id" ? "Sudah terbayar" : "Paid"
                        : lang === "id" ? "Belum dibayar" : "Unpaid"
                    }
                    tone={contract.retainerCurrentPeriodPaid ? "green" : "ice"}
                  />
                </dd>
              </div>
            )}
          </dl>
        </section>

        <section className="aks-card aks-card-pad">
          <h2 className="aks-h2">{t.ctEscrowTitle}</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-ink/65 dark:text-white/65">
            {lang === "id"
              ? "Koin kontrak ditahan Novelovia dan dicairkan bertahap setiap pekerjaan diterima."
              : "Contract coins are held by Novelovia and released step by step as work is accepted."}
          </p>
          <div
            className="mt-3 h-2.5 overflow-hidden rounded-full bg-ice-soft dark:bg-white/10"
            role="progressbar"
            aria-valuenow={releasedPercent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`${t.ctEscrowReleased}: ${releasedPercent}%`}
          >
            <div className="h-full rounded-full bg-ice-calm" style={{ width: `${releasedPercent}%` }} />
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm [&>*]:min-w-0">
            <div>
              <dt className="aks-stat-label">{t.ctEscrowTotal}</dt>
              <dd className="aks-h2">
                {`${formatCount(contract.escrow.total, lang)} ${t.coins}`}
              </dd>
            </div>
            <div>
              <dt className="aks-stat-label">{t.ctEscrowHeld}</dt>
              <dd className="aks-h2">
                {`${formatCount(contract.escrow.held, lang)} ${t.coins}`}
              </dd>
            </div>
            <div>
              <dt className="aks-stat-label">{t.ctEscrowReleased}</dt>
              <dd className="aks-stat-num mt-0.5 text-emerald-700 dark:text-emerald-300">
                {`${formatCount(contract.escrow.released, lang)} ${t.coins}`}
              </dd>
            </div>
            <div>
              <dt className="aks-stat-label">{t.ctEscrowRefunded}</dt>
              <dd className="aks-stat-num mt-0.5 text-ink/70 dark:text-white/70">
                {`${formatCount(contract.escrow.refunded, lang)} ${t.coins}`}
              </dd>
            </div>
          </dl>
        </section>
      </div>
        </aside>

        <div className="min-w-0 lg:order-1">
          <UnderlineTabs
            idPrefix="kontrak"
            label={lang === "id" ? "Bagian kontrak" : "Contract sections"}
            tabs={[
              { key: "pekerjaan", label: lang === "id" ? "Pekerjaan" : "Work" },
              { key: "pesan", label: lang === "id" ? "Pesan" : "Messages" },
              { key: "dokumen", label: lang === "id" ? "Dokumen" : "Documents" },
            ]}
            active={tab}
            onChange={setTab}
          />

          <TabPanel idPrefix="kontrak" tabKey="pekerjaan" active={tab}>
      <ContractDeadlineSection
        contract={contract}
        viewerId={user.id}
        refreshKey={extrasKey}
        onChanged={onExtrasChanged}
      />

      <section className="mt-6 aks-card aks-card-pad">
        <h2 className="aks-h2">
          {t.ctMilestones} ({milestones.length})
        </h2>
        {milestones.length === 0 ? (
          <div className="aks-empty mt-4"><p className="aks-empty-sub mt-0">{t.ctNoMilestones}</p></div>
        ) : (
          <ul className="mt-2">
            {milestones.map((milestone) => (
              <li
                key={milestone.id}
                className="flex flex-wrap items-center gap-3 border-t border-ink/10 py-4 dark:border-white/10"
              >
                <p className="aks-h3">
                  {`${t.chapter} ${milestone.chapterNumber}`}
                </p>
                <StatusBadge
                  label={milestoneStatusLabel(t, milestone.status)}
                  tone={milestoneStatusTone(milestone.status)}
                />
                <span className="aks-meta">
                  {`${formatCount(milestone.wordCount, lang)} ${t.words} · ${formatCount(milestone.amountCoins, lang)} ${t.coins}${milestone.deliveredAt ? ` · ${relativeTime(milestone.deliveredAt, lang)}` : ""}`}
                </span>
                {contract.type === "translation" &&
                  contract.translatedNovel &&
                  (isWriter || isWorker) && (
                    <span className="ml-auto flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void togglePreview(milestone)}
                        aria-expanded={previewId === milestone.id}
                        className="aks-btn-secondary"
                      >
                        {previewBusyId === milestone.id
                          ? t.mpLoading
                          : previewId === milestone.id
                            ? lang === "id" ? "Tutup Pratinjau" : "Close Preview"
                            : lang === "id" ? "Pratinjau Teks" : "Preview Text"}
                      </button>
                      {isWriter && isActive && milestone.status === "delivered" && (
                        <>
                          <button
                            type="button"
                            onClick={() => void onMilestone(milestone, "accept")}
                            disabled={busy !== null || !previews[milestone.id]}
                            title={
                              !previews[milestone.id]
                                ? lang === "id"
                                  ? "Buka pratinjau teks dulu sebelum menerima"
                                  : "Open the text preview before accepting"
                                : undefined
                            }
                            className="aks-btn-primary"
                          >
                            {busy === `milestone-${milestone.id}` ? t.submitting : t.ctAcceptMilestone}
                          </button>
                          <button
                            type="button"
                            onClick={() => setRejectingId(rejectingId === milestone.id ? null : milestone.id)}
                            disabled={busy !== null}
                            className="aks-btn-danger"
                          >
                            {t.ctRejectMilestone}
                          </button>
                        </>
                      )}
                    </span>
                  )}
                {isWriter &&
                  isActive &&
                  milestone.status === "delivered" &&
                  contract.type === "translation" &&
                  !previews[milestone.id] && (
                    <p className="w-full text-sm font-semibold text-ink/60 dark:text-white/60">
                      {lang === "id"
                        ? "Baca pratinjau teks terjemahan dulu — tombol terima aktif setelah pratinjau dibuka."
                        : "Read the translated text preview first — accept unlocks once the preview is open."}
                    </p>
                  )}
                {previewId === milestone.id && (
                  <div className="w-full rounded-lg border border-ink/10 bg-white p-4 dark:border-white/10 dark:bg-graphite-surface">
                    {previewError[milestone.id] ? (
                      <p role="alert" className="text-sm font-semibold text-danger dark:text-danger-bright">
                        {previewError[milestone.id]}
                      </p>
                    ) : !previews[milestone.id] ? (
                      <p className="aks-meta">{t.mpLoading}</p>
                    ) : (
                      <>
                        <p className="aks-h3">
                          {previews[milestone.id].title ||
                            `${t.chapter} ${milestone.chapterNumber}`}
                        </p>
                        <p
                          className={`aks-meta mt-1 font-semibold ${
                            previews[milestone.id].wordCount < MIN_CHAPTER_WORDS
                              ? "text-danger dark:text-danger-bright"
                              : ""
                          }`}
                        >
                          {`${formatCount(previews[milestone.id].wordCount, lang)} ${t.words}`}
                          {previews[milestone.id].wordCount < MIN_CHAPTER_WORDS &&
                            (lang === "id"
                              ? ` — belum mencapai 700 kata, penerimaan akan ditolak server (kurang ${formatCount(missingChapterWords(previews[milestone.id].wordCount), lang)} kata). Minta penerjemah melengkapi dulu.`
                              : ` — under the 700-word floor, the server will refuse acceptance (${formatCount(missingChapterWords(previews[milestone.id].wordCount), lang)} words short). Ask the translator to complete it first.`)}
                        </p>
                        <div className="mt-3 max-h-[420px] overflow-y-auto whitespace-pre-wrap break-words font-reader text-[16px] leading-relaxed text-ink/90 dark:text-white/90">
                          {previews[milestone.id].body}
                        </div>
                      </>
                    )}
                  </div>
                )}
                {milestoneError?.id === milestone.id && (
                  <p
                    role="alert"
                    className="w-full rounded-lg border border-danger/25 bg-danger-soft px-3 py-2 text-sm font-semibold text-danger dark:border-danger-bright/30 dark:bg-danger/10 dark:text-danger-bright"
                  >
                    {milestoneError.message}
                  </p>
                )}
                {milestone.status === "rejected" && milestone.rejectReason && (
                  <p className="w-full rounded-lg bg-ice-soft px-3 py-2 text-sm font-semibold text-ice-deep dark:bg-white/5 dark:text-ice-bright">
                    {`${t.ctRejectReasonShown}: ${milestone.rejectReason}`}
                  </p>
                )}
                {rejectingId === milestone.id && (
                  <div className="w-full space-y-3 rounded-lg border border-ink/10 bg-white p-4 dark:border-white/10 dark:bg-graphite-surface">
                    <div>
                      <label htmlFor={`reject-cat-${milestone.id}`} className={labelClass}>
                        {t.ctRejectCategoryLabel}
                      </label>
                      <select
                        id={`reject-cat-${milestone.id}`}
                        value={rejectCategory}
                        onChange={(e) => setRejectCategory(e.target.value as RejectCategory)}
                        className={inputClass}
                      >
                        <option value="accuracy">{t.ctRejectCatAccuracy}</option>
                        <option value="terminology">{t.ctRejectCatTerminology}</option>
                        <option value="fluency">{t.ctRejectCatFluency}</option>
                        <option value="format">{t.ctRejectCatFormat}</option>
                        <option value="other">{t.ctRejectCatOther}</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor={`reject-reason-${milestone.id}`} className={labelClass}>
                        {t.ctRejectReasonLabel}
                      </label>
                      <textarea
                        id={`reject-reason-${milestone.id}`}
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        rows={3}
                        className={inputClass}
                      />
                    </div>
                    <button
                      type="button"
                      disabled={busy !== null || rejectReason.trim().length < 3}
                      onClick={() => void onMilestone(milestone, "reject")}
                      className="aks-btn-danger"
                    >
                      {t.ctRejectConfirm}
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {contract.type === "editor" && (
        <section className="mt-6 aks-card aks-card-pad">
          <h2 className="aks-h2">
            {lang === "id" ? "Serah-terima review bab" : "Chapter review handover"} ({contract.editorReviews.length})
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-ink/65 dark:text-white/65">
            {lang === "id"
              ? "Editor menandai bab yang selesai direview; penulis menerima atau meminta revisi dengan alasan. Revisi mengikuti jatah revisi kontrak."
              : "The editor marks chapters whose review is done; the writer accepts or requests a revision with a reason. Revisions follow the contract allowance."}
          </p>
          {contract.editorReviews.length === 0 ? (
            <div className="aks-empty mt-4">
              <p className="aks-empty-sub mt-0">
                {lang === "id" ? "Belum ada bab yang diserahkan editor." : "No chapters handed over by the editor yet."}
              </p>
            </div>
          ) : (
            <ul className="mt-2">
              {[...contract.editorReviews]
                .sort((a, b) => a.chapterNumber - b.chapterNumber)
                .map((review) => (
                  <li key={review.id} className="flex flex-wrap items-center gap-3 border-t border-ink/10 py-4 dark:border-white/10">
                    <p className="aks-h3">{`${t.chapter} ${review.chapterNumber}`}</p>
                    <StatusBadge
                      label={
                        review.status === "accepted"
                          ? lang === "id" ? "Diterima" : "Accepted"
                          : review.status === "revision"
                            ? lang === "id" ? "Perlu revisi" : "Revision requested"
                            : lang === "id" ? "Menunggu penulis" : "Awaiting writer"
                      }
                      tone={review.status === "accepted" ? "green" : review.status === "revision" ? "red" : "ice"}
                    />
                    <span className="aks-meta">
                      {`${lang === "id" ? "revisi" : "revisions"} ${review.revisionCount}${review.submittedAt ? ` · ${relativeTime(review.submittedAt, lang)}` : ""}`}
                    </span>
                    {review.note && <p className="w-full text-sm leading-relaxed text-ink/80 dark:text-white/80">{review.note}</p>}
                    {review.status === "revision" && review.revisionReason && (
                      <p className="w-full rounded-lg bg-ice-soft px-3 py-2 text-sm font-semibold text-ice-deep dark:bg-white/5 dark:text-ice-bright">
                        {`${t.ctRejectReasonShown}: ${review.revisionReason}`}
                      </p>
                    )}
                    {isWriter && isActive && review.status === "submitted" && (
                      <span className="ml-auto flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={busy !== null}
                          className="aks-btn-primary"
                          onClick={() =>
                            void runAction(`editor-review-${review.id}`, async () => {
                              await reviewEditorChapter(contract.id, review.id, "accept");
                              return lang === "id" ? "Review bab diterima." : "Chapter review accepted.";
                            })
                          }
                        >
                          {lang === "id" ? "Terima review" : "Accept review"}
                        </button>
                        <button
                          type="button"
                          disabled={busy !== null}
                          className="aks-btn-danger"
                          onClick={() => setReviewRevisionId(reviewRevisionId === review.id ? null : review.id)}
                        >
                          {lang === "id" ? "Minta revisi" : "Request revision"}
                        </button>
                      </span>
                    )}
                    {reviewRevisionId === review.id && (
                      <div className="w-full space-y-3 rounded-lg border border-ink/10 bg-white p-4 dark:border-white/10 dark:bg-graphite-surface">
                        <div>
                          <label htmlFor={`review-reason-${review.id}`} className={labelClass}>
                            {t.ctRejectReasonLabel}
                          </label>
                          <textarea
                            id={`review-reason-${review.id}`}
                            value={reviewRevisionReason}
                            onChange={(e) => setReviewRevisionReason(e.target.value)}
                            rows={3}
                            className={inputClass}
                          />
                        </div>
                        <button
                          type="button"
                          disabled={busy !== null || reviewRevisionReason.trim().length < 3}
                          className="aks-btn-danger"
                          onClick={() =>
                            void runAction(`editor-review-${review.id}`, async () => {
                              await reviewEditorChapter(contract.id, review.id, "revision", reviewRevisionReason.trim());
                              setReviewRevisionId(null);
                              setReviewRevisionReason("");
                              return lang === "id" ? "Revisi review diminta." : "Review revision requested.";
                            })
                          }
                        >
                          {t.ctRejectConfirm}
                        </button>
                      </div>
                    )}
                  </li>
                ))}
            </ul>
          )}
        </section>
      )}

      {isWorker && isActive && contract.type === "translation" && (
        <TranslatorWorkbench
          key={contract.id}
          contractId={contract.id}
          novelSlug={contract.novel.slug}
          onDelivered={() => {
            setSuccess(t.ctDeliveredMsg);
            void load({ keepOnError: true });
          }}
        />
      )}

      {isWriter && (isActive || contract.status === "payment_failed") && (hasRetainer || isActive) && (
        <section className="mt-6 aks-card aks-card-pad">
          <div className="flex flex-wrap gap-3">
            {hasRetainer && (
              <button
                type="button"
                onClick={() => void onChargeRetainer()}
                disabled={busy !== null || contract.retainerCurrentPeriodPaid}
                className={secondaryButtonClass}
              >
                {busy === "retainer"
                  ? t.submitting
                  : contract.retainerCurrentPeriodPaid
                    ? t.ctRetainerAlreadyPaid
                    : t.ctChargeRetainer}
              </button>
            )}
            {isActive && (
              <button
                type="button"
                onClick={onComplete}
                disabled={busy !== null}
                className={primaryButtonClass}
              >
                {busy === "complete" ? t.submitting : t.ctComplete}
              </button>
            )}
          </div>
        </section>
      )}

      {contract.myRating ? (
        <section className="mt-6 aks-card aks-card-pad">
          <h2 className="aks-h2">{t.ctYourRating}</h2>
          <p className="mt-2 text-xl tracking-[0.2em] text-ice-deep dark:text-ice-bright" aria-label={`${contract.myRating.stars}/5`}>
            {"★".repeat(contract.myRating.stars)}
            <span className="text-ink/25 dark:text-white/25">{"★".repeat(5 - contract.myRating.stars)}</span>
          </p>
          {contract.myRating.comment && (
            <p className="mt-2 whitespace-pre-wrap break-words text-ink/85 dark:text-white/85">{contract.myRating.comment}</p>
          )}
        </section>
      ) : (
        contract.status === "completed" &&
        (isWriter || isWorker) && (
          <section className="mt-6 aks-card aks-card-pad">
            <h2 className="aks-h2">{t.ctRateTitle}</h2>
            <form onSubmit={onRate} className="mt-4 max-w-lg space-y-4">
              <div role="radiogroup" aria-label={t.ctRateTitle} className="flex gap-1">
                {[1, 2, 3, 4, 5].map((value) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={stars === value}
                    aria-label={`${value}/5`}
                    onClick={() => setStars(value)}
                    className={`grid h-11 w-11 place-items-center rounded-lg text-2xl leading-none transition hover:bg-ice-soft dark:hover:bg-white/10 ${
                      value <= stars ? "text-ice" : "text-ink/25 dark:text-white/25 hover:text-ice/60"
                    }`}
                  >
                    ★
                  </button>
                ))}
              </div>
              <div>
                <label htmlFor="rating-comment" className={labelClass}>
                  {t.ctRateComment}
                </label>
                <textarea
                  id="rating-comment"
                  value={ratingComment}
                  onChange={(e) => setRatingComment(e.target.value)}
                  rows={3}
                  className={inputClass}
                />
              </div>
              <button type="submit" disabled={busy !== null} className={primaryButtonClass}>
                {busy === "rate" ? t.submitting : t.ctRateSubmit}
              </button>
            </form>
          </section>
        )
      )}
          </TabPanel>

          <TabPanel idPrefix="kontrak" tabKey="pesan" active={tab}>
      <ContractMessages contractId={contract.id} currentUserId={user.id} />
          </TabPanel>

          <TabPanel idPrefix="kontrak" tabKey="dokumen" active={tab}>
      <ContractDocumentReportSection contract={contract} />

      <ContractHistorySection contract={contract} refreshKey={extrasKey} />
          </TabPanel>

      {(isWriter || isWorker) && (isActive || contract.status === "payment_failed") && (
        <section
          aria-label={lang === "id" ? "Zona bahaya" : "Danger zone"}
          className="mt-10 rounded-lg border border-danger/30 px-4 py-4 dark:border-danger-bright/30"
        >
          <h2 className="aks-h3 text-danger dark:text-danger-bright">
            {lang === "id" ? "Zona bahaya" : "Danger zone"}
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-ink/70 dark:text-white/70">
            {lang === "id"
              ? "Membatalkan kontrak atau mengajukan sengketa berdampak ke dana escrow dan pihak lain — terpisah dari aksi pekerjaan sehari-hari."
              : "Cancelling the contract or raising a dispute affects escrow funds and the other party — kept apart from everyday work actions."}
          </p>
          <div className="mt-3 flex flex-wrap gap-3">
            {isActive && (
              <button
                type="button"
                onClick={onCancel}
                disabled={busy !== null}
                className="aks-btn-danger"
              >
                {busy === "cancel" ? t.submitting : t.ctCancelContract}
              </button>
            )}
            <button
              type="button"
              onClick={onDispute}
              disabled={busy !== null}
              className="aks-btn-danger"
            >
              {busy === "dispute" ? t.submitting : t.ctDispute}
            </button>
          </div>
        </section>
      )}
        </div>
      </div>
    </div>
  );
}
