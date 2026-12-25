"use client";

// Author-facing cover/audio decisions inside Studio Penulis tab
// Penawaran (audit 2026-12-24). A pure author used to be sent
// to /studio/illustrator or /studio/voice for incoming bids
// and contracts, where the role gate bounced them to the
// gateway. The server endpoints already authorize the job's
// writer; this surface just gives that writer a home: pending
// cover bids, pending voice applications, and their running
// cover contracts / audiobook projects. Role studios stay
// gated exactly as before.

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth";
import { usableCoverUrl } from "@/lib/coverArt";
import { formatCount, useI18n } from "@/lib/i18n";
import {
  acceptAudiobookApplication,
  acceptCoverBid,
  acceptCoverContract,
  fetchAudiobookJob,
  fetchCoverJob,
  fetchCoverPreviewBlobUrl,
  fetchMyAudiobookProjects,
  fetchMyCoverContracts,
  rejectCoverContract,
  type AudiobookApplication,
  type AudiobookJob,
  type AudiobookProject,
  type CoverBid,
  type CoverContract,
  type CoverJob,
} from "@/lib/studio";
import { useConfirm } from "./ConfirmDialog";
import { studioErrorMessage } from "./StudioUi";
import { VoiceDeliveries } from "./VoiceDeliveries";
import { CoverSketchPanel } from "./CoverSketchPanel";
import { StudioDealActions } from "./StudioDealActions";
import { StudioDealExtras } from "./StudioDealExtras";

export interface SelectedOfferJob {
  kind: "cover" | "audio";
  jobId: string;
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`h-5 w-5 shrink-0 text-ice-deep transition-transform dark:text-ice-bright ${open ? "rotate-90" : ""}`}
    >
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}

/** Watermarked delivered-cover preview for the writer (same
 *  party-only blob flow as Studio Ilustrator). */
function DeliveredCoverPreview({ contract }: { contract: CoverContract }) {
  const { t } = useI18n();
  const previewUrl =
    !contract.deliveredCoverUrl && contract.status !== "completed"
      ? contract.deliveredCoverPreviewUrl
      : null;
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!previewUrl) {
      setBlobUrl(null);
      setFailed(false);
      return;
    }
    let cancelled = false;
    let objectUrl: string | null = null;
    fetchCoverPreviewBlobUrl(previewUrl)
      .then((url) => {
        objectUrl = url;
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        setBlobUrl(url);
        setFailed(false);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [previewUrl]);

  const src = usableCoverUrl(contract.deliveredCoverUrl) ?? blobUrl;
  if (!src && !previewUrl) return null;
  return (
    <figure className="w-24 shrink-0 sm:w-28">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={t.illDeliveredPreview}
          loading="lazy"
          className="aspect-[3/4] w-full rounded-lg object-cover ring-1 ring-black/10 dark:ring-white/10"
        />
      ) : (
        <div
          role="status"
          className="flex aspect-[3/4] w-full items-center justify-center rounded-lg bg-ink/[0.04] px-3 text-center font-reader text-sm font-semibold text-ink/45 dark:bg-white/[0.06] dark:text-white/45"
        >
          {failed ? t.readerError : t.loadingChapter}
        </div>
      )}
      <figcaption className="aks-meta mt-1.5 text-center font-semibold">
        {t.illDeliveredPreview}
        {previewUrl && contract.coverPreviewWatermarked && (
          <span className="mt-1 block font-semibold leading-snug">
            {t.coverPreviewWatermarked}
          </span>
        )}
      </figcaption>
    </figure>
  );
}

export function WriterOfferDecisions({
  coverJobs,
  audioJobs,
  selected,
  onSelect,
  focusContractId,
  focusProjectId,
  forcePart,
  onChanged,
}: {
  /** Own open cover jobs with pending bids (parent fetch). */
  coverJobs: CoverJob[];
  /** Own open audiobook jobs with pending applications. */
  audioJobs: AudiobookJob[];
  selected: SelectedOfferJob | null;
  onSelect: (next: SelectedOfferJob | null) => void;
  focusContractId: string | null;
  focusProjectId: string | null;
  /** Deep-linked part renders its section even when empty. */
  forcePart: "cover" | "audio" | null;
  /** Refresh parent badge/rows/job lists after a decision. */
  onChanged: () => void;
}) {
  const { t, lang } = useI18n();
  const confirm = useConfirm();
  const { user, refreshBalance } = useAuth();
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [coverBids, setCoverBids] = useState<Record<string, CoverBid[]>>({});
  const [audioApps, setAudioApps] = useState<
    Record<string, AudiobookApplication[]>
  >({});
  const [detailError, setDetailError] = useState<Record<string, boolean>>({});
  const [contracts, setContracts] = useState<CoverContract[] | null>(null);
  const [projects, setProjects] = useState<AudiobookProject[] | null>(null);
  const [contractsError, setContractsError] = useState(false);
  const [openProjectId, setOpenProjectId] = useState<string | null>(null);
  const focusDoneRef = useRef<string | null>(null);

  const loadContracts = useCallback(async () => {
    const [cover, audio] = await Promise.allSettled([
      fetchMyCoverContracts(),
      fetchMyAudiobookProjects(),
    ]);
    if (cover.status === "fulfilled") setContracts(cover.value);
    if (audio.status === "fulfilled") setProjects(audio.value);
    setContractsError(
      cover.status === "rejected" || audio.status === "rejected",
    );
    if (cover.status === "rejected") setContracts((prev) => prev ?? []);
    if (audio.status === "rejected") setProjects((prev) => prev ?? []);
  }, []);

  useEffect(() => {
    void loadContracts();
  }, [loadContracts]);

  const loadCoverBids = useCallback(async (jobId: string) => {
    setBusyKey(`bids-${jobId}`);
    try {
      const { bids } = await fetchCoverJob(jobId);
      setCoverBids((prev) => ({ ...prev, [jobId]: bids }));
      setDetailError((prev) => ({ ...prev, [jobId]: false }));
    } catch {
      setDetailError((prev) => ({ ...prev, [jobId]: true }));
    } finally {
      setBusyKey((prev) => (prev === `bids-${jobId}` ? null : prev));
    }
  }, []);

  const loadAudioApps = useCallback(async (jobId: string) => {
    setBusyKey(`apps-${jobId}`);
    try {
      const { applications } = await fetchAudiobookJob(jobId);
      setAudioApps((prev) => ({ ...prev, [jobId]: applications }));
      setDetailError((prev) => ({ ...prev, [jobId]: false }));
    } catch {
      setDetailError((prev) => ({ ...prev, [jobId]: true }));
    } finally {
      setBusyKey((prev) => (prev === `apps-${jobId}` ? null : prev));
    }
  }, []);

  // Deep link / row click: expand that job and load its bids.
  useEffect(() => {
    if (!selected) return;
    if (selected.kind === "cover" && !coverBids[selected.jobId]) {
      void loadCoverBids(selected.jobId);
    }
    if (selected.kind === "audio" && !audioApps[selected.jobId]) {
      void loadAudioApps(selected.jobId);
    }
    // coverBids/audioApps are caches; loading once per job is enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, loadCoverBids, loadAudioApps]);

  // Contract/project deep link from the gate: scroll once the
  // lists have actually rendered.
  useEffect(() => {
    const targetId = focusContractId
      ? `writer-cover-contract-${focusContractId}`
      : focusProjectId
        ? `writer-audio-project-${focusProjectId}`
        : null;
    if (!targetId || focusDoneRef.current === targetId) return;
    if (contracts === null || projects === null) return;
    const el = document.getElementById(targetId);
    if (!el) return;
    focusDoneRef.current = targetId;
    if (focusProjectId) setOpenProjectId(focusProjectId);
    window.setTimeout(
      () => el.scrollIntoView({ behavior: "smooth", block: "start" }),
      60,
    );
  }, [focusContractId, focusProjectId, contracts, projects]);

  async function onAcceptCoverBid(job: CoverJob, bid: CoverBid) {
    if (!(await confirm(t.mpConfirmAcceptBid))) return;
    setError(null);
    setNotice(null);
    setBusyKey(`accept-bid-${bid.id}`);
    try {
      await acceptCoverBid(job.id, bid.id);
      void refreshBalance();
      setNotice(t.illBidAcceptedMsg);
      onSelect(null);
      setCoverBids((prev) => {
        const next = { ...prev };
        delete next[job.id];
        return next;
      });
      onChanged();
      void loadContracts();
    } catch (err) {
      setError(studioErrorMessage(t, err));
    } finally {
      setBusyKey(null);
    }
  }

  async function onAcceptApplication(
    job: AudiobookJob,
    application: AudiobookApplication,
  ) {
    if (!(await confirm(t.studioConfirmAcceptApplicant))) return;
    setError(null);
    setNotice(null);
    setBusyKey(`accept-app-${application.id}`);
    try {
      await acceptAudiobookApplication(job.id, application.id);
      void refreshBalance();
      setNotice(t.studioApplicantAccepted);
      onSelect(null);
      setAudioApps((prev) => {
        const next = { ...prev };
        delete next[job.id];
        return next;
      });
      onChanged();
      void loadContracts();
    } catch (err) {
      setError(studioErrorMessage(t, err));
    } finally {
      setBusyKey(null);
    }
  }

  async function onCoverContractAction(
    contract: CoverContract,
    action: "accept" | "reject",
  ) {
    if (action === "accept" && !(await confirm(t.illConfirmAcceptCover)))
      return;
    let reason = "";
    if (action === "reject") {
      reason = window.prompt(t.voiceRevisionReason) ?? "";
      if (reason.trim().length < 3) return;
    }
    setError(null);
    setNotice(null);
    setBusyKey(`${action}-contract-${contract.id}`);
    try {
      const updated =
        action === "accept"
          ? await acceptCoverContract(contract.id)
          : await rejectCoverContract(contract.id, reason.trim());
      setContracts((prev) =>
        (prev ?? []).map((c) => (c.id === updated.id ? updated : c)),
      );
      void refreshBalance();
      setNotice(
        action === "accept" ? t.illCoverAcceptedMsg : t.illCoverRejectedMsg,
      );
      onChanged();
    } catch (err) {
      setError(studioErrorMessage(t, err));
    } finally {
      setBusyKey(null);
    }
  }

  const userId = user?.id ?? null;
  const myContracts = (contracts ?? []).filter(
    (c) =>
      c.writer.id === userId &&
      ["active", "delivered", "disputed"].includes(c.status),
  );
  const myProjects = (projects ?? []).filter(
    (p) =>
      p.writer.id === userId && ["active", "disputed"].includes(p.status),
  );
  const statusLabel = (status: string) =>
    status === "disputed"
      ? t.ctStatusDisputed
      : status === "delivered"
        ? lang === "id"
          ? "Terkirim"
          : "Delivered"
        : t.ctStatusActive;
  const incomingLabel = (count: number) =>
    `${formatCount(count, lang)} ${lang === "id" ? "tawaran masuk" : "incoming bids"}`;

  const jobRowClass =
    "flex min-h-[56px] w-full min-w-0 items-center gap-3 py-3 pl-4 pr-5 text-left transition hover:bg-ice-soft/40 dark:hover:bg-white/[0.04]";

  return (
    <>
      {notice && (
        <p
          role="status"
          className="aks-fade-in mt-4 rounded-2xl border border-ice/40 bg-ice-soft px-4 py-3 text-sm font-semibold text-ice-deep dark:bg-ice/10 dark:text-ice-bright"
        >
          {notice}
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="mt-4 rounded-2xl border border-danger/30 bg-danger/5 px-4 py-3 text-sm font-semibold text-danger dark:text-danger-bright"
        >
          {error}
        </p>
      )}

      {(coverJobs.length > 0 || forcePart === "cover") && (
        <section
          id="writer-part-cover"
          aria-label={lang === "id" ? "Tawaran Ilustrator" : "Illustrator Offers"}
          className="mt-10 scroll-mt-24"
        >
          <h2 className="aks-h2">
            {lang === "id" ? "Tawaran Ilustrator" : "Illustrator Offers"}
          </h2>
          {coverJobs.length === 0 ? (
            <p className="aks-meta mt-3">
              {lang === "id"
                ? "Belum ada tawaran cover yang menunggu keputusanmu."
                : "No cover bids are waiting for your decision."}
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
              {coverJobs.map((job) => {
                const open =
                  selected?.kind === "cover" && selected.jobId === job.id;
                const bids = (coverBids[job.id] ?? []).filter(
                  (bid) => bid.status === "pending",
                );
                return (
                  <li key={job.id} id={`writer-cover-job-${job.id}`}>
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() =>
                        onSelect(open ? null : { kind: "cover", jobId: job.id })
                      }
                      className={jobRowClass}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-reader text-[17px] font-bold text-ink dark:text-white">
                          {job.novel.title}
                        </span>
                        <span className="aks-meta mt-0.5 block tabular-nums">
                          {incomingLabel(job.pendingBidCount)}
                          {` · ${lang === "id" ? "Anggaran" : "Budget"} ${formatCount(job.budgetCoins, lang)} ${t.coins}`}
                        </span>
                      </span>
                      <Chevron open={open} />
                    </button>
                    {open && (
                      <div className="aks-fade-in px-4 pb-4 pr-5">
                        {job.brief && (
                          <p className="text-sm leading-relaxed text-ink/80 dark:text-white/80">
                            {job.brief}
                          </p>
                        )}
                        {detailError[job.id] ? (
                          <p role="alert" className="aks-meta mt-3 font-semibold text-danger dark:text-danger-bright">
                            {`${lang === "id" ? "Tawaran gagal dimuat." : "Bids failed to load."} `}
                            <button
                              type="button"
                              onClick={() => void loadCoverBids(job.id)}
                              className="aks-link font-semibold"
                            >
                              {t.wr2Retry}
                            </button>
                          </p>
                        ) : !coverBids[job.id] ? (
                          <p className="aks-meta mt-3">…</p>
                        ) : bids.length === 0 ? (
                          <p className="aks-meta mt-3">
                            {lang === "id"
                              ? "Tidak ada tawaran yang menunggu keputusan di lowongan ini."
                              : "No pending bids on this job."}
                          </p>
                        ) : (
                          <ul className="mt-2 divide-y divide-ink/[0.07] dark:divide-white/[0.07]">
                            {bids.map((bid) => (
                              <li
                                key={bid.id}
                                className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3"
                              >
                                <span className="min-w-0 flex-1 basis-48">
                                  <span className="block truncate font-semibold text-ink dark:text-white">
                                    {bid.bidder.displayName}
                                  </span>
                                  {bid.message && (
                                    <span className="aks-meta mt-0.5 block leading-5">
                                      {bid.message}
                                    </span>
                                  )}
                                </span>
                                <span className="shrink-0 font-bold tabular-nums text-ink dark:text-white">
                                  {`${formatCount(bid.priceCoins, lang)} ${t.coins}`}
                                </span>
                                <button
                                  type="button"
                                  disabled={busyKey === `accept-bid-${bid.id}`}
                                  onClick={() => void onAcceptCoverBid(job, bid)}
                                  className="aks-btn-primary min-h-[44px] shrink-0 px-4"
                                >
                                  {t.mpAcceptBid}
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {(audioJobs.length > 0 || forcePart === "audio") && (
        <section
          id="writer-part-audio"
          aria-label={lang === "id" ? "Tawaran Voice Over" : "Voice Over Offers"}
          className="mt-10 scroll-mt-24"
        >
          <h2 className="aks-h2">
            {lang === "id" ? "Tawaran Voice Over" : "Voice Over Offers"}
          </h2>
          {audioJobs.length === 0 ? (
            <p className="aks-meta mt-3">
              {lang === "id"
                ? "Belum ada lamaran voice over yang menunggu keputusanmu."
                : "No voice over applications are waiting for your decision."}
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
              {audioJobs.map((job) => {
                const open =
                  selected?.kind === "audio" && selected.jobId === job.id;
                const apps = (audioApps[job.id] ?? []).filter(
                  (app) => app.status === "pending",
                );
                const terms =
                  job.scheme === "revenue_share"
                    ? `${formatCount(job.revenueSharePercent ?? 0, lang)}%`
                    : `${formatCount(job.priceCoins ?? 0, lang)} ${t.coins}`;
                return (
                  <li key={job.id} id={`writer-audio-job-${job.id}`}>
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() =>
                        onSelect(open ? null : { kind: "audio", jobId: job.id })
                      }
                      className={jobRowClass}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-reader text-[17px] font-bold text-ink dark:text-white">
                          {job.novel.title}
                        </span>
                        <span className="aks-meta mt-0.5 block tabular-nums">
                          {incomingLabel(job.pendingApplicationCount)}
                          {` · ${terms} · ${formatCount(job.chaptersCount, lang)} ${t.chapters}`}
                        </span>
                      </span>
                      <Chevron open={open} />
                    </button>
                    {open && (
                      <div className="aks-fade-in px-4 pb-4 pr-5">
                        {job.description && (
                          <p className="text-sm leading-relaxed text-ink/80 dark:text-white/80">
                            {job.description}
                          </p>
                        )}
                        {detailError[job.id] ? (
                          <p role="alert" className="aks-meta mt-3 font-semibold text-danger dark:text-danger-bright">
                            {`${lang === "id" ? "Lamaran gagal dimuat." : "Applications failed to load."} `}
                            <button
                              type="button"
                              onClick={() => void loadAudioApps(job.id)}
                              className="aks-link font-semibold"
                            >
                              {t.wr2Retry}
                            </button>
                          </p>
                        ) : !audioApps[job.id] ? (
                          <p className="aks-meta mt-3">…</p>
                        ) : apps.length === 0 ? (
                          <p className="aks-meta mt-3">
                            {lang === "id"
                              ? "Tidak ada lamaran yang menunggu keputusan di lowongan ini."
                              : "No pending applications on this job."}
                          </p>
                        ) : (
                          <ul className="mt-2 divide-y divide-ink/[0.07] dark:divide-white/[0.07]">
                            {apps.map((app) => (
                              <li
                                key={app.id}
                                className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3"
                              >
                                <span className="min-w-0 flex-1 basis-48">
                                  <span className="block truncate font-semibold text-ink dark:text-white">
                                    {app.applicant.displayName}
                                  </span>
                                  {app.message && (
                                    <span className="aks-meta mt-0.5 block leading-5">
                                      {app.message}
                                    </span>
                                  )}
                                </span>
                                {(app.proposedPriceCoins !== null ||
                                  app.proposedRevenuePercent !== null) && (
                                  <span className="shrink-0 font-bold tabular-nums text-ink dark:text-white">
                                    {app.proposedPriceCoins !== null
                                      ? `${formatCount(app.proposedPriceCoins, lang)} ${t.coins}`
                                      : `${formatCount(app.proposedRevenuePercent ?? 0, lang)}%`}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  disabled={busyKey === `accept-app-${app.id}`}
                                  onClick={() =>
                                    void onAcceptApplication(job, app)
                                  }
                                  className="aks-btn-primary min-h-[44px] shrink-0 px-4"
                                >
                                  {t.studioAcceptApplicant}
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {(myContracts.length > 0 || myProjects.length > 0 || contractsError) && (
        <section
          id="writer-part-contracts"
          aria-label={
            lang === "id"
              ? "Kontrak Cover & Audiobook"
              : "Cover & Audiobook Contracts"
          }
          className="mt-10 scroll-mt-24"
        >
          <h2 className="aks-h2">
            {lang === "id"
              ? "Kontrak Cover & Audiobook"
              : "Cover & Audiobook Contracts"}
          </h2>
          {contractsError && (
            <p role="alert" className="aks-meta mt-3 font-semibold text-danger dark:text-danger-bright">
              {`${lang === "id" ? "Sebagian kontrak gagal dimuat." : "Some contracts failed to load."} `}
              <button
                type="button"
                onClick={() => void loadContracts()}
                className="aks-link font-semibold"
              >
                {t.wr2Retry}
              </button>
            </p>
          )}
          <ul className="mt-3 divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
            {myContracts.map((contract) => {
              const awaiting =
                contract.status === "delivered" &&
                Boolean(
                  contract.deliveredCoverUrl ||
                    contract.deliveredCoverPreviewUrl,
                );
              return (
                <li
                  key={contract.id}
                  id={`writer-cover-contract-${contract.id}`}
                  className="scroll-mt-24 px-4 py-4 pr-5"
                >
                  <div className="flex flex-wrap gap-4">
                    <DeliveredCoverPreview contract={contract} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <h3 className="min-w-0 font-reader text-[17px] font-bold leading-snug text-ink dark:text-white">
                          {contract.novel.title}
                        </h3>
                        <span className="aks-badge shrink-0">
                          {statusLabel(contract.status)}
                        </span>
                      </div>
                      <p className="aks-meta mt-1">
                        {`${t.hubDashCoverContract} · ${contract.illustrator.displayName} · ${formatCount(contract.priceCoins, lang)} ${t.coins}`}
                      </p>
                      <CoverSketchPanel
                        contract={contract}
                        isWriter
                        isIllustrator={false}
                        onChanged={() => {
                          onChanged();
                          void loadContracts();
                        }}
                      />
                      {userId && (
                        <StudioDealExtras
                          refType="cover_contract"
                          dealId={contract.id}
                          currentUserId={userId}
                          active={
                            contract.status === "active" ||
                            contract.status === "delivered"
                          }
                        />
                      )}
                      <StudioDealActions
                        refType="cover_contract"
                        id={contract.id}
                        status={contract.status}
                        onChanged={() => {
                          onChanged();
                          void loadContracts();
                        }}
                      />
                      {awaiting && (
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={
                              busyKey === `accept-contract-${contract.id}`
                            }
                            onClick={() =>
                              void onCoverContractAction(contract, "accept")
                            }
                            className="aks-btn-primary min-h-[44px] px-4"
                          >
                            {t.illAcceptCover}
                          </button>
                          <button
                            type="button"
                            disabled={
                              busyKey === `reject-contract-${contract.id}`
                            }
                            onClick={() =>
                              void onCoverContractAction(contract, "reject")
                            }
                            className="aks-btn-danger min-h-[44px] px-4"
                          >
                            {t.illRejectCover}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
            {myProjects.map((project) => {
              const open = openProjectId === project.id;
              return (
                <li
                  key={project.id}
                  id={`writer-audio-project-${project.id}`}
                  className="scroll-mt-24"
                >
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpenProjectId(open ? null : project.id)}
                    className={jobRowClass}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-reader text-[17px] font-bold text-ink dark:text-white">
                        {project.novel.title}
                      </span>
                      <span className="aks-meta mt-0.5 block tabular-nums">
                        {`${t.hubDashAudiobook} · ${project.voiceActor.displayName} · ${formatCount(project.deliveredChapters, lang)}/${formatCount(project.chaptersCount, lang)} ${t.chapters}`}
                      </span>
                    </span>
                    <span className="aks-badge shrink-0">
                      {statusLabel(project.status)}
                    </span>
                    <Chevron open={open} />
                  </button>
                  {open && (
                    <div className="aks-fade-in px-4 pb-4 pr-5">
                      <VoiceDeliveries
                        project={project}
                        isVoiceActor={false}
                        isWriter
                        onChanged={() => {
                          onChanged();
                          void loadContracts();
                        }}
                      />
                      {userId && (
                        <StudioDealExtras
                          refType="audiobook_project"
                          dealId={project.id}
                          currentUserId={userId}
                          active={project.status === "active"}
                        />
                      )}
                      <StudioDealActions
                        refType="audiobook_project"
                        id={project.id}
                        status={project.status}
                        onChanged={() => {
                          onChanged();
                          void loadContracts();
                        }}
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}
