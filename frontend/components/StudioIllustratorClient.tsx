"use client";

import { useConfirm } from "@/components/ConfirmDialog";

// Illustrator Studio — slim by direction (Clara, 2026-12-14): the
// illustrator just uploads images. Side-panel sections: commission
// queue (brief, deadline, escrow, upload draft/final, revision
// reason), open cover jobs + bidding, simple portfolio + rate /
// availability, and the writer side (my cover jobs, bids, post a
// job). Delivered covers show a watermarked preview to the writer;
// the final URL stays hidden until acceptance (server-redacted).

import Link from "@/components/LocaleLink";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ApiError } from "@/lib/api";
import { usableCoverUrl } from "@/lib/coverArt";
import { useAuth } from "@/lib/auth";
import {
  formatCount,
  formatDecimal,
  useI18n,
  type Dict,
  type UiLanguage,
} from "@/lib/i18n";
import { humanizeKey } from "@/lib/apiShape";
import {
  fetchCoverJobsDetailed,
  fetchCoverJobsDetailedPage,
  fetchIllustratorContracts,
  type CoverJobDetailed,
} from "@/lib/illustratorApi";
import {
  deadlineState,
  istudioText,
  sortCommissionQueue,
  summarizeIllustratorEarnings,
  type IllustratorContract,
  type IstudioKey,
} from "@/lib/illustratorStudio";
import {
  acceptCoverBid,
  acceptCoverContract,
  bidCoverJob,
  cancelCoverContract,
  fetchCoverJob,
  fetchCoverPreviewBlobUrl,
  fetchEarningsBreakdown,
  fetchEarningsSeries,
  type EarningsSeries,
  fetchMyNovels,
  rejectCoverContract,
  type CoverBid,
  type CoverContract,
  type StudioNovel,
} from "@/lib/studio";
import { IllustratorRolePanel } from "./StudioRolePanels";
import {
  CreatorHomeDataSections,
  CreatorOffersList,
  CreatorStats,
  CreatorStudioFrame,
  CreatorHeadline,
  type CreatorTopTab,
} from "./CreatorStudioFrame";
import { fetchMyCoverOffers } from "@/lib/creatorOffersApi";
import { StudioContinueCard } from "./StudioContinueCard";
import {
  mergeOfferPage,
  upsertOffer,
  type CreatorOffer,
  type CreatorWork,
} from "@/lib/creatorStudio";
import { fetchMyAchievements } from "@/lib/api";
import type { MyAchievements } from "@/lib/achievements";
import {
  resolveStudioSection,
  type StudioSectionKey,
} from "@/lib/studioShell";
import { CoverJobForm } from "./CoverJobForm";
import { IllustratorUpload } from "./IllustratorUpload";
import { CreateAdaptationPanel } from "./AdaptationUi";
import { CoverSketchPanel } from "./CoverSketchPanel";
import { StudioDealExtras } from "./StudioDealExtras";
import { withdrawCoverBid } from "@/lib/roleWorkflows";
import { PendingLink } from "./PendingLink";
import { StudioDealActions } from "./StudioDealActions";
import {
  ErrorBox,
  LoginPrompt,
  StatusBadge,
  SuccessBox,
  bidStatusLabel,
  bidStatusTone,
  ghostButtonClass,
  languageName,
} from "./MarketplaceUi";
import {
  EmptyState,
  LoadingCards,
  formatDate,
  inputClass,
  labelClass,
  primaryButtonClass,
  secondaryButtonClass,
  studioErrorMessage,
  studioPageClass,
} from "./StudioUi";

// Canonical StudioShell taxonomy; writer-side cover jobs are a
// Lowongan sub-tab, gallery/stats is Ruang Kerja, earnings has its
// own section (no longer buried in the queue).

function contractStatusLabel(
  t: Dict,
  status: string,
  lang: UiLanguage = "id",
): string {
  switch (status) {
    case "active":
      return t.ctStatusActive;
    case "delivered":
      return t.illStatusAwaiting;
    case "completed":
      return t.ctStatusCompleted;
    case "cancelled":
      return t.ctStatusCancelled;
    case "disputed":
      return t.ctStatusDisputed;
    default:
      return humanizeKey(status, lang);
  }
}

function contractStatusTone(
  status: string,
): "green" | "navy" | "ice" | "red" | "muted" {
  switch (status) {
    case "active":
      return "green";
    case "delivered":
      return "ice";
    case "completed":
      return "navy";
    case "disputed":
      return "red";
    default:
      return "muted";
  }
}

/**
 * Delivered cover figure. Before acceptance the writer only gets
 * the watermarked preview endpoint (auth required): fetch it with
 * Authorization and render via blob URL until acceptance unlocks
 * the final URL. The illustrator sees their own final directly.
 */
function DeliveredCoverPreview({ contract }: { contract: IllustratorContract }) {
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
    <figure className="w-28 shrink-0 sm:w-36">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={t.illDeliveredPreview}
          loading="lazy"
          className="aspect-[2/3] w-full rounded-lg object-cover ring-1 ring-black/10 dark:ring-white/10"
        />
      ) : (
        <div
          role="status"
          className="flex aspect-[2/3] w-full items-center justify-center rounded-lg bg-ink/[0.04] px-3 text-center font-reader text-sm font-semibold text-ink/45 dark:bg-white/[0.06] dark:text-white/45"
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

export function StudioIllustratorClient() {
  const { t, lang } = useI18n();
  const confirm = useConfirm();
  const tx = useCallback(
    (key: IstudioKey, vars?: Record<string, string | number>) =>
      istudioText(t as unknown as Record<string, unknown>, lang, key, vars),
    [t, lang],
  );
  const { user, loading: authLoading, refreshBalance } = useAuth();
  const [section, setSection] = useState<StudioSectionKey>("queue");
  const [home, setHome] = useState(true);
  const [queueExpanded, setQueueExpanded] = useState(false);
  const [showOffers, setShowOffers] = useState(false);
  // "+" (Terima Job Baru) lands on open cover jobs only; the
  // Penawaran tab stacks my bids above the full jobs page. They
  // used to be the exact same screen.
  const [openJobsOnly, setOpenJobsOnly] = useState(false);
  const [focusJobId, setFocusJobId] = useState<string | null>(null);
  const [offers, setOffers] = useState<CreatorOffer[]>([]);
  const [offersTotal, setOffersTotal] = useState(0);
  const [offersPendingTotal, setOffersPendingTotal] = useState(0);
  const [offersError, setOffersError] = useState(false);
  const [offersLoadingMore, setOffersLoadingMore] = useState(false);
  const [openJobsTotal, setOpenJobsTotal] = useState(0);
  const [loadingMoreJobs, setLoadingMoreJobs] = useState(false);
  const [focusOpenJobId, setFocusOpenJobId] = useState<string | null>(null);
  const [series, setSeries] = useState<EarningsSeries | null>(null);
  const [achievements, setAchievements] = useState<MyAchievements | null>(null);

  // URL canonical per tab: refresh balik ke tab yang sama.
  // section=jobs&view=open = +, view=offers = Penawaran,
  // section=queue&view=home = Antrean sekilas.
  function syncUrl(nextSection: StudioSectionKey, view?: string) {
    const url = new URL(window.location.href);
    url.searchParams.set("section", nextSection);
    if (view) url.searchParams.set("view", view);
    else url.searchParams.delete("view");
    window.history.replaceState(null, "", url);
  }
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const param = params.get("section");
    const resolved = resolveStudioSection("illustrator", param);
    setSection(resolved);
    const view = params.get("view");
    if (view === "open") {
      setOpenJobsOnly(true);
      setHome(false);
    } else if (view === "offers" || (resolved === "jobs" && param)) {
      setShowOffers(true);
      setHome(false);
    } else if (view === "home" || !param) {
      setHome(true);
    } else {
      setHome(false);
    }
    const job = params.get("job");
    if (job) setFocusJobId(job);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function selectSection(next: StudioSectionKey) {
    setShowOffers(false);
    setOpenJobsOnly(false);
    setHome(false);
    setSection(next);
    syncUrl(next);
  }
  function goCenter() {
    setShowOffers(false);
    setOpenJobsOnly(true);
    setHome(false);
    setSection("jobs");
    syncUrl("jobs", "open");
  }
  async function refreshOffers() {
    try {
      const page = await fetchMyCoverOffers(0);
      setOffers(page.offers);
      setOffersTotal(page.total);
      setOffersPendingTotal(page.pendingTotal);
      setOffersError(false);
    } catch {
      // State lokal optimistis tetap tampil; error jujur di daftar.
      setOffersError(true);
    }
  }

  const [illustratorEarnings, setIllustratorEarnings] = useState<number | null>(null);

  const [openJobs, setOpenJobs] = useState<CoverJobDetailed[] | null>(null);
  const [jobLanguage, setJobLanguage] = useState("");
  const [myJobs, setMyJobs] = useState<CoverJobDetailed[] | null>(null);
  const [contracts, setContracts] = useState<IllustratorContract[] | null>(null);
  const [myNovels, setMyNovels] = useState<StudioNovel[] | null>(null);
  const [myNovelsError, setMyNovelsError] = useState(false);

  const [biddingJobId, setBiddingJobId] = useState<string | null>(null);
  const [bidPrice, setBidPrice] = useState("");
  const [bidMessage, setBidMessage] = useState("");
  const [placedBids, setPlacedBids] = useState<ReadonlySet<string>>(new Set());
  const [placedBidIds, setPlacedBidIds] = useState<Record<string, string>>({});
  const [expandedJobId, setExpandedJobId] = useState<string | null>(null);
  useEffect(() => {
    if (!focusJobId || !myJobs) return;
    const job = myJobs.find((j) => j.id === focusJobId);
    if (!job) return;
    document
      .getElementById(`own-job-${job.id}`)
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
    if (expandedJobId !== job.id) void onToggleBids(job);
    setFocusJobId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusJobId, myJobs]);
  const [bidsByJob, setBidsByJob] = useState<Record<string, CoverBid[]>>({});

  useEffect(() => {
    if (!focusOpenJobId || !openJobsOnly) return;
    const el = document.getElementById(`open-job-${focusOpenJobId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      setFocusOpenJobId(null);
    }
  }, [focusOpenJobId, openJobsOnly, openJobs]);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(async () => {
    setError(null);
    setNeedsLogin(false);
    const results = await Promise.allSettled([
      fetchCoverJobsDetailedPage(false),
      fetchCoverJobsDetailed(true),
      fetchIllustratorContracts(),
      fetchEarningsBreakdown(),
      fetchMyNovels(),
      fetchMyCoverOffers(),
      fetchEarningsSeries(90),
      fetchMyAchievements(),
    ]);
    const [open, mine, coverContracts, earnings, novels, myOffers, earningsSeries, myAchievements] = results;
    const firstError = results
      .slice(0, 3)
      .find((r): r is PromiseRejectedResult => r.status === "rejected");
    if (
      firstError &&
      firstError.reason instanceof ApiError &&
      firstError.reason.status === 401
    ) {
      setNeedsLogin(true);
    } else if (firstError) {
      setError(studioErrorMessage(t, firstError.reason));
    }
    setOpenJobs(open.status === "fulfilled" ? open.value.jobs : []);
    setOpenJobsTotal(open.status === "fulfilled" ? open.value.total : 0);
    setMyJobs(mine.status === "fulfilled" ? mine.value : []);
    setContracts(
      coverContracts.status === "fulfilled" ? coverContracts.value : [],
    );
    if (earnings.status === "fulfilled") {
      setIllustratorEarnings(earnings.value.byRole.illustrator);
    }
    if (myOffers.status === "fulfilled") {
      setOffers(myOffers.value.offers);
      setOffersTotal(myOffers.value.total);
      setOffersPendingTotal(myOffers.value.pendingTotal);
      setOffersError(false);
    } else {
      setOffersError(true);
    }
    if (earningsSeries.status === "fulfilled") setSeries(earningsSeries.value);
    if (myAchievements.status === "fulfilled") setAchievements(myAchievements.value);
    if (novels.status === "fulfilled") {
      setMyNovels(novels.value);
      setMyNovelsError(false);
    } else {
      setMyNovels(null);
      setMyNovelsError(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  useEffect(() => {
    if (user) void load();
  }, [user, load]);

  const header = <CreatorHeadline title={t.illTitle} iconPath="M12 19l7-7 3 3-7 7-3-3zM18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5zM2 2l7.586 7.586" />;

  const myCommissions = useMemo(
    () =>
      sortCommissionQueue(
        (contracts ?? []).filter((c) => user && c.illustrator.id === user.id),
      ),
    [contracts, user],
  );
  const writerCommissions = useMemo(
    () =>
      sortCommissionQueue(
        (contracts ?? []).filter(
          (c) => user && c.writer.id === user.id && c.illustrator.id !== user.id,
        ),
      ),
    [contracts, user],
  );
  // Bid status comes from the server (my cover-bids), not just this
  // session: after a refresh a pending bid still shows as placed
  // (and withdrawable) instead of offering the bid button again.
  const serverPlacedBidIds = useMemo(() => {
    const map: Record<string, string> = {};
    for (const offer of offers) {
      if (offer.status === "pending") map[offer.jobId] = offer.id;
    }
    return map;
  }, [offers]);
  const effectivePlacedBidIds = { ...serverPlacedBidIds, ...placedBidIds };
  const effectivePlacedBids = new Set([
    ...Object.keys(serverPlacedBidIds),
    ...placedBids,
  ]);
  // My own posted jobs belong in Job Saya only, never duplicated in
  // Lowongan Terbuka.
  const visibleOpenJobs = useMemo(
    () =>
      openJobs === null
        ? null
        : openJobs.filter((job) => !user || job.writer.id !== user.id),
    [openJobs, user],
  );

  const earningsSummary = useMemo(
    () =>
      user
        ? summarizeIllustratorEarnings(contracts ?? [], user.id)
        : null,
    [contracts, user],
  );

  if (authLoading) {
    return (
      <div className={studioPageClass}>
        {header}
        <LoadingCards count={3} />
      </div>
    );
  }
  if (!user || needsLogin) {
    return (
      <div className={studioPageClass}>
        {header}
        <LoginPrompt next="/studio/illustrator" />
      </div>
    );
  }

  const userId = user.id;

  async function onPlaceBid(job: CoverJobDetailed) {
    setError(null);
    setNotice(null);
    const priceCoins = Number(bidPrice);
    if (!Number.isInteger(priceCoins) || priceCoins < 1) {
      setError(t.studioErrPriceCoins);
      return;
    }
    setBusyKey(`bid-${job.id}`);
    try {
      const bid = await bidCoverJob(job.id, { priceCoins, message: bidMessage });
      setPlacedBids((prev) => new Set(prev).add(job.id));
      setPlacedBidIds((prev) => ({ ...prev, [job.id]: bid.id }));
      // Bid baru langsung masuk Penawaran + badge, lalu refetch
      // menyelaraskan dengan server tanpa reload.
      setOffers((prev) =>
        upsertOffer(prev, {
          id: bid.id,
          jobId: job.id,
          status: "pending",
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          novel: job.novel,
          priceCoins,
        }),
      );
      setOffersTotal((prev) => prev + 1);
      setOffersPendingTotal((prev) => prev + 1);
      void refreshOffers();
      setOpenJobs((prev) =>
        (prev ?? []).map((j) =>
          j.id === job.id ? { ...j, bidCount: j.bidCount + 1 } : j,
        ),
      );
      setBiddingJobId(null);
      setBidPrice("");
      setBidMessage("");
      setNotice(t.mpBidSubmitted);
    } catch (err) {
      setError(studioErrorMessage(t, err));
    } finally {
      setBusyKey(null);
    }
  }

  async function onToggleBids(job: CoverJobDetailed) {
    if (expandedJobId === job.id) {
      setExpandedJobId(null);
      return;
    }
    setExpandedJobId(job.id);
    if (bidsByJob[job.id]) return;
    setBusyKey(`bids-${job.id}`);
    try {
      const { bids } = await fetchCoverJob(job.id);
      setBidsByJob((prev) => ({ ...prev, [job.id]: bids }));
    } catch (err) {
      setError(studioErrorMessage(t, err));
    } finally {
      setBusyKey(null);
    }
  }

  async function onAcceptBid(job: CoverJobDetailed, bid: CoverBid) {
    if (!(await confirm(t.mpConfirmAcceptBid))) return;
    setError(null);
    setNotice(null);
    setBusyKey(`accept-bid-${bid.id}`);
    try {
      await acceptCoverBid(job.id, bid.id);
      void refreshBalance();
      setNotice(t.illBidAcceptedMsg);
      setExpandedJobId(null);
      setBidsByJob((prev) => {
        const next = { ...prev };
        delete next[job.id];
        return next;
      });
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(studioErrorMessage(t, err));
    } finally {
      setBusyKey(null);
    }
  }

  function mergeContract(updated: CoverContract) {
    setContracts((prev) =>
      (prev ?? []).map((c) =>
        c.id === updated.id ? { ...c, ...updated } : c,
      ),
    );
  }

  async function contractAction(
    contract: IllustratorContract,
    action: "accept" | "reject" | "cancel",
  ) {
    setError(null);
    setNotice(null);
    if (action === "accept" && !(await confirm(t.illConfirmAcceptCover))) return;
    let rejectReason = "";
    if (action === "reject") {
      rejectReason = window.prompt(t.voiceRevisionReason) ?? "";
      if (rejectReason.trim().length < 3) return;
    }
    if (action === "cancel" && !(await confirm(t.ctConfirmCancel, { destructive: true }))) return;
    setBusyKey(`${action}-${contract.id}`);
    try {
      const updated =
        action === "accept"
          ? await acceptCoverContract(contract.id)
          : action === "reject"
            ? await rejectCoverContract(contract.id, rejectReason.trim())
            : await cancelCoverContract(contract.id);
      mergeContract(updated);
      if (action === "reject") {
        setContracts((prev) =>
          (prev ?? []).map((c) =>
            c.id === contract.id
              ? {
                  ...c,
                  rejectReason: rejectReason.trim(),
                  revisionCount: c.revisionCount + 1,
                }
              : c,
          ),
        );
      }
      void refreshBalance();
      setNotice(
        action === "accept"
          ? t.illCoverAcceptedMsg
          : action === "reject"
            ? t.illCoverRejectedMsg
            : t.illContractCancelledMsg,
      );
    } catch (err) {
      setError(studioErrorMessage(t, err));
    } finally {
      setBusyKey(null);
    }
  }

  function deadlineLine(contract: IllustratorContract) {
    const state = deadlineState(contract.deadlineAt, new Date());
    if (state.kind === "none") return tx("istudio.noDeadline");
    const date = formatDate(contract.deadlineAt, lang);
    const relative =
      state.kind === "overdue"
        ? tx("istudio.deadlineOverdue", { days: state.days })
        : state.kind === "today"
          ? tx("istudio.deadlineToday")
          : tx("istudio.deadlineInDays", { days: state.days });
    return `${tx("istudio.deadline")} ${date} · ${relative}`;
  }

  function jobMeta(job: CoverJobDetailed) {
    return (
      <>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h3 className="min-w-0 font-reader text-[20px] font-bold leading-snug text-ink dark:text-white">
            <Link
              href={`/novel/${encodeURIComponent(job.novel.id)}`}
              className="transition hover:text-ice-deep dark:hover:text-ice-bright"
            >
              {job.novel.title}
            </Link>
          </h3>
          <StatusBadge
            label={
              job.status === "open"
                ? t.mpStatusOpen
                : job.status === "filled"
                  ? t.mpStatusFilled
                  : job.status === "cancelled"
                    ? t.mpStatusCancelled
                    : t.ctStatusCompleted
            }
            tone={job.status === "open" ? "green" : "muted"}
          />
        </div>
        <p className="aks-meta mt-1 font-semibold">
          {`${t.mpWriter}: ${job.writer.displayName} · ${t.illBudget}: `}
          <span className="font-semibold text-ice-deep dark:text-ice-bright">
            {`${formatCount(job.budgetCoins, lang)} ${t.coins}`}
          </span>
          {` · ${t.illBidsCount.replace("{count}", String(job.bidCount))} · ${formatDate(job.createdAt, lang)}`}
        </p>
        <p className="aks-meta mt-1 font-semibold">
          {job.deadlineDays
            ? tx("istudio.jobTerms", {
                days: job.deadlineDays,
                revisions: job.revisionsIncluded,
              })
            : tx("istudio.jobTermsNoDeadline", {
                revisions: job.revisionsIncluded,
              })}
        </p>
        {job.brief && (
          <p className="mt-3 text-sm leading-relaxed text-ink/85 dark:text-white/85">
            <span className="font-semibold">{tx("istudio.brief")}: </span>
            {job.brief}
          </p>
        )}
        {job.styleNotes && (
          <p className="mt-1.5 text-sm leading-relaxed text-ink/70 dark:text-white/70">
            <span className="font-semibold">{tx("istudio.styleNotes")}: </span>
            {job.styleNotes}
          </p>
        )}
      </>
    );
  }

  // One filled-blue action per screen: only the first cover waiting
  // for the writer's accept is primary; later ones are secondary.
  const firstAcceptId = [...myCommissions, ...writerCommissions].find(
    (c) =>
      c.writer.id === userId &&
      c.status === "delivered" &&
      Boolean(c.deliveredCoverUrl || c.deliveredCoverPreviewUrl),
  )?.id;

  function contractCard(contract: IllustratorContract) {
    const isWriter = contract.writer.id === userId;
    const isIllustrator = contract.illustrator.id === userId;
    const isFinal =
      contract.status === "completed" || contract.status === "cancelled";
    const hasDelivery = Boolean(
      contract.deliveredCoverUrl || contract.deliveredCoverPreviewUrl,
    );
    const awaiting = hasDelivery && !isFinal && contract.status === "delivered";
    const revisionsLeft = contract.revisionsIncluded - contract.revisionCount;
    return (
      <li
        key={contract.id}
        className="py-4"
      >
        <div className="flex flex-wrap gap-5">
          <DeliveredCoverPreview contract={contract} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <h3 className="min-w-0 font-reader text-[20px] font-bold leading-snug text-ink dark:text-white">
                <Link
                  href={`/novel/${encodeURIComponent(contract.novel.id)}`}
                  className="transition hover:text-ice-deep dark:hover:text-ice-bright"
                >
                  {contract.novel.title}
                </Link>
              </h3>
              <StatusBadge
                label={contractStatusLabel(t, contract.status, lang)}
                tone={contractStatusTone(contract.status)}
              />
            </div>
            <p className="aks-meta mt-1 font-semibold">
              {`${t.mpWriter}: ${contract.writer.displayName} · ${t.studioRoleIllustrator}: ${contract.illustrator.displayName}`}
            </p>
            <p
              className={`mt-1 text-sm font-semibold ${
                deadlineState(contract.deadlineAt, new Date()).kind === "overdue" &&
                !isFinal
                  ? "text-danger dark:text-danger-bright"
                  : "text-ink/60 dark:text-white/60"
              }`}
            >
              {deadlineLine(contract)}
              {contract.revisionsIncluded > 0 && (
                <>
                  {" · "}
                  {tx("istudio.revisions", {
                    used: contract.revisionCount,
                    included: contract.revisionsIncluded,
                  })}
                  {revisionsLeft <= 0 && !isFinal
                    ? ` · ${tx("istudio.revisionsExhausted")}`
                    : ""}
                </>
              )}
            </p>
            <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-2 border-y aks-divider py-3">
              {[
                { label: t.illPrice, value: contract.priceCoins },
                { label: tx("istudio.escrowHeld"), value: contract.escrow.held },
                { label: t.ctEscrowReleased, value: contract.escrow.released },
              ].map((stat) => (
                <div key={stat.label}>
                  <dt className="aks-stat-label">
                    {stat.label}
                  </dt>
                  <dd className="aks-stat-num mt-0.5 !text-lg">
                    {`${formatCount(stat.value, lang)} ${t.coins}`}
                  </dd>
                </div>
              ))}
            </dl>
            {contract.brief && (
              <p className="mt-3 text-sm leading-relaxed text-ink/85 dark:text-white/85">
                <span className="font-semibold">{tx("istudio.brief")}: </span>
                {contract.brief}
              </p>
            )}
            {contract.styleNotes && (
              <p className="mt-1.5 text-sm leading-relaxed text-ink/70 dark:text-white/70">
                <span className="font-semibold">{tx("istudio.styleNotes")}: </span>
                {contract.styleNotes}
              </p>
            )}
            {contract.rejectReason && !isFinal && (
              <p className="mt-3 border-l-[3px] border-ice-calm bg-ice-soft/60 px-3 py-2 text-sm leading-relaxed text-ink/85 dark:border-ice dark:bg-ice/10 dark:text-white/85">
                <span className="font-semibold">
                  {`${tx("istudio.lastRejectReason")}: `}
                </span>
                {contract.rejectReason}
              </p>
            )}
            <CoverSketchPanel
              contract={contract}
              isWriter={isWriter}
              isIllustrator={isIllustrator}
              onChanged={() => setReloadKey((k) => k + 1)}
            />
            <StudioDealExtras
              refType="cover_contract"
              dealId={contract.id}
              currentUserId={userId}
              active={contract.status === "active" || contract.status === "delivered"}
            />
            <StudioDealActions
              refType="cover_contract"
              id={contract.id}
              status={contract.status}
              onChanged={() => setReloadKey((k) => k + 1)}
            />
            {isIllustrator && !isFinal && (
              <>
                {awaiting && (
                  <p className="mt-3 text-sm font-semibold text-ice-deep dark:text-ice-bright">
                    {tx("istudio.deliveredWaiting")}
                  </p>
                )}
                <IllustratorUpload
                  contractId={contract.id}
                  hasDelivery={hasDelivery}
                  onDelivered={(updated) => {
                    mergeContract(updated);
                    setNotice(t.illDeliveredMsg);
                  }}
                />
              </>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              {isWriter && awaiting && (
                <>
                  <button
                    type="button"
                    disabled={busyKey === `accept-${contract.id}`}
                    onClick={() => void contractAction(contract, "accept")}
                    className={
                      contract.id === firstAcceptId
                        ? primaryButtonClass
                        : secondaryButtonClass
                    }
                  >
                    {t.illAcceptCover}
                  </button>
                  <button
                    type="button"
                    disabled={busyKey === `reject-${contract.id}` || revisionsLeft <= 0}
                    onClick={() => void contractAction(contract, "reject")}
                    className="aks-btn-danger"
                  >
                    {t.illRejectCover}
                  </button>
                </>
              )}
              {!isFinal && (
                <button
                  type="button"
                  disabled={busyKey === `cancel-${contract.id}`}
                  onClick={() => void contractAction(contract, "cancel")}
                  className={ghostButtonClass}
                >
                  {t.ctCancelContract}
                </button>
              )}
            </div>
          </div>
        </div>
      </li>
    );
  }

  const L = (id: string, en: string) => (lang === "id" ? id : en);
  // Klasifikasi fitur per peran (Rizieq, 2026-12-24, pola Editor):
  // Antrean = sekilas + antrean/proyek, Ruang Kerja = studio kerja +
  // profil & portofolio bertumpuk, Statistik, Penawaran = tawaran
  // pending + Lowongan & Kontrak. Tanpa chip nav Pekerjaan.
  const topTab: CreatorTopTab = openJobsOnly
    ? "center"
    : showOffers || section === "jobs"
      ? "offers"
      : section === "earnings"
        ? "stats"
        : section === "workspace"
          ? "work"
          : "home";
  const inWork = topTab === "work";
  const goTopTab = (next: CreatorTopTab) => {
    if (next === "center") { goCenter(); return; }
    if (next === "offers") {
      setShowOffers(true);
      setOpenJobsOnly(false);
      setHome(false);
      setSection("jobs");
      syncUrl("jobs", "offers");
      return;
    }
    setShowOffers(false);
    setOpenJobsOnly(false);
    if (next === "home") {
      setHome(true);
      setSection("queue");
      syncUrl("queue", "home");
    } else if (next === "stats") selectSection("earnings");
    else selectSection("workspace");
  };
  const onSelectOffer = (offer: CreatorOffer) => {
    if ((openJobs ?? []).some((job) => job.id === offer.jobId)) {
      setJobLanguage("");
      goCenter();
      setFocusOpenJobId(offer.jobId);
    } else {
      setNotice(
        L(
          "Lowongan itu sudah tidak terbuka, jadi tidak ada di daftar +. Status tawaranmu tetap tampil di Penawaran.",
          "That job is no longer open, so it is not in the + list. Your offer status stays in Offers.",
        ),
      );
    }
  };
  const activeCommissions = myCommissions.filter((c) => c.status === "active" || c.status === "delivered");
  // Antrean sekilas tidak menduplikasi kartu Pekerjaan Terakhir
  // dan tidak memanjang tanpa batas (audit 2026-12-24): di
  // Beranda tampil maks 5 di luar 2 kartu terakhir, antrean
  // penuh maks 8 dulu, sisanya lewat Lihat semua.
  const latestIds = new Set(activeCommissions.slice(0, 2).map((c) => c.id));
  const queueRest = myCommissions.filter((c) => !latestIds.has(c.id));
  const queueShown = home
    ? queueRest.slice(0, 5)
    : queueExpanded
      ? myCommissions
      : myCommissions.slice(0, 8);
  const gelar = achievements?.items.filter((i) => i.category === "ilustrator" && i.unlocked).sort((a, b) => b.tier - a.tier)[0];
  const works: CreatorWork[] = myCommissions.map((c) => ({ novelId: c.novel.id, title: c.novel.title, status: c.status, earningsCoins: c.escrow.released, createdAt: c.createdAt }));
  return (
    <CreatorStudioFrame
      title={t.illTitle}
      iconPath="M12 19l7-7 3 3-7 7-3-3zM18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5zM2 2l7.586 7.586"
      topTab={topTab}
      onTopTab={goTopTab}
      centerLabel={L("Terima Job Baru", "Take a New Job")}
      onCenter={goCenter}
      offersBadge={offersPendingTotal}
      offersContent={
        <>
          {/* Notice/error above the offers list, not buried below it. */}
          {notice && <SuccessBox message={notice} />}
          {error && <ErrorBox message={error} onRetry={() => setReloadKey((k) => k + 1)} />}
          {showOffers && (
            <CreatorOffersList
              offers={offers}
              total={offersTotal}
              error={offersError}
              onRetry={() => void refreshOffers()}
              onSelect={onSelectOffer}
              loadingMore={offersLoadingMore}
              onLoadMore={async () => {
                setOffersLoadingMore(true);
                try {
                  const page = await fetchMyCoverOffers(offers.length);
                  setOffers((prev) => mergeOfferPage(prev, page.offers));
                  setOffersTotal(page.total);
                  setOffersPendingTotal(page.pendingTotal);
                } catch {
                  setOffersError(true);
                } finally {
                  setOffersLoadingMore(false);
                }
              }}
            />
          )}
        </>
      }
    >
      {topTab !== "offers" && topTab !== "center" && notice && <SuccessBox message={notice} />}
      {topTab !== "offers" && topTab !== "center" && error && <ErrorBox message={error} onRetry={() => setReloadKey((k) => k + 1)} />}

      <div className="mt-6 min-w-0">

          {home && (
            <CreatorHomeDataSections
              category="illustrator"
              greeting={L(`Halo, ${user.displayName}`, `Hi, ${user.displayName}`)}
              gelarLabel={gelar ? (lang === "id" ? gelar.titleId : gelar.titleEn) : null}
              onAnalysis={() => selectSection("earnings")}
              onStats={() => selectSection("earnings")}
              continueCard={(() => {
                const c = activeCommissions[0] ?? myCommissions[0] ?? null;
                const rating = achievements?.jobRatings.illustrator ?? { average: 0, count: 0 };
                return (
                  <StudioContinueCard
                    label={L("Lanjutkan Pekerjaan Terakhir", "Continue Latest Work")}
                    title={c?.novel.title ?? L("Belum ada pekerjaan", "No work yet")}
                    meta={c ? `${contractStatusLabel(t, c.status, lang)} · ${deadlineLine(c)}` : L("Terima job baru buat mulai", "Take a new job to start")}
                    actionLabel={c ? L("Lanjut", "Continue") : L("Terima Job Baru", "Take a New Job")}
                    onAction={() => (c ? selectSection("queue") : goCenter())}
                    stats={[
                      { value: formatCount(myCommissions.filter((x) => ["active", "delivered", "completed"].includes(x.status)).length, lang), label: L("Total Kontrak", "Total Contracts") },
                      { value: rating.count > 0 ? `★ ${formatDecimal(rating.average, lang)}` : "—", label: L("Rating Pekerjaan", "Job Rating") },
                      { value: formatCount(illustratorEarnings ?? earningsSummary?.releasedCoins ?? 0, lang), label: t.coins },
                    ]}
                  />
                );
              })()}
              series={series}
              offers={offers}
              works={works}
            />
          )}
          {section === "queue" && !(home && contracts !== null && queueShown.length === 0 && myCommissions.length > 0) && (
            <section aria-label={tx("istudio.queueTitle")} className={home ? "mt-10" : ""}>
              <h2 className="aks-h2">
                {tx("istudio.queueTitle")}
              </h2>
              <p className="aks-meta mt-1 max-w-xl">
                {tx("istudio.queueHint")}
              </p>
              {contracts === null ? (
                <LoadingCards count={2} />
              ) : myCommissions.length === 0 ? (
                <EmptyState
                  title={tx("istudio.queueEmpty")}
                  hint={tx("istudio.queueEmptyHint")}
                  action={
                    <button
                      type="button"
                      onClick={goCenter}
                      className={primaryButtonClass}
                    >
                      {tx("istudio.navJobs")}
                    </button>
                  }
                />
              ) : (
                <>
                <ul className="mt-2 max-h-[36rem] divide-y divide-ink/10 overflow-y-auto overscroll-contain border-y aks-divider dark:divide-white/10">{queueShown.map(contractCard)}</ul>
                {home && queueRest.length > queueShown.length && (
                  <button type="button" onClick={() => selectSection("queue")} className={`${secondaryButtonClass} mt-4`}>
                    {`${t.wr2SeeAll} (${myCommissions.length})`}
                  </button>
                )}
                {!home && myCommissions.length > 8 && (
                  <button type="button" aria-expanded={queueExpanded} onClick={() => setQueueExpanded((v) => !v)} className={`${secondaryButtonClass} mt-4`}>
                    {queueExpanded ? L("Tampilkan Lebih Sedikit", "Show Fewer") : `${t.wr2SeeAll} (${myCommissions.length})`}
                  </button>
                )}
                </>
              )}

            </section>
          )}

          {section === "jobs" && (
            <>
            {!openJobsOnly && (
              <section aria-label={tx("istudio.writerSideTitle")} className="mt-10 border-t aks-divider pt-6">
                <h2 className="aks-h2">{tx("istudio.writerSideTitle")}</h2>
                <p className="aks-meta mt-1 max-w-xl">
                  {tx("istudio.writerSideHint")}
                </p>
                {writerCommissions.length === 0 ? (
                  <EmptyState
                    title={tx("istudio.queueEmpty")}
                    hint={tx("istudio.writerSideHint")}
                  />
                ) : (
                  <ul className="mt-2 divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
                    {writerCommissions.map(contractCard)}
                  </ul>
                )}
              </section>
            )}
            {openJobsOnly && (
            <section aria-label={t.illOpenJobs} className="mt-2">
              <h2 className="aks-h2">
                {t.illOpenJobs}
              </h2>
              {openJobsOnly && (
                <p className="aks-meta mt-1 max-w-xl">
                  {L(
                    "Lowongan cover terbuka dari penulis. Ajukan tawaranmu di sini; tawaran yang sudah masuk ada di tab Penawaran.",
                    "Open cover jobs from writers. Place your bid here; bids you already sent live in the Offers tab.",
                  )}
                </p>
              )}
              <div className="mt-4">
                <label className="text-sm font-semibold text-ink/70 dark:text-white/70">
                  {t.studioFilterLanguage}
                  <select
                    value={jobLanguage}
                    onChange={(e) => setJobLanguage(e.target.value)}
                    className="ml-2 min-h-[44px] rounded-lg border border-ink/15 bg-white px-2 font-semibold text-ink dark:border-white/20 dark:bg-graphite dark:text-white"
                  >
                    <option value="">{t.studioFilterAll}</option>
                    {[...new Set((visibleOpenJobs ?? []).map((job) => job.novel.language))].map(
                      (language) => (
                        <option key={language} value={language}>
                          {languageName(language, lang)}
                        </option>
                      ),
                    )}
                  </select>
                </label>
              </div>
              {visibleOpenJobs === null ? (
                <LoadingCards count={2} />
              ) : visibleOpenJobs.length === 0 ? (
                <EmptyState title={t.illOpenJobsEmpty} hint={t.illOpenJobsHint} />
              ) : visibleOpenJobs.filter(
                  (job) => !jobLanguage || job.novel.language === jobLanguage,
                ).length === 0 ? (
                <EmptyState
                  title={L("Tidak ada lowongan dengan bahasa ini.", "No jobs in this language.")}
                  action={
                    <button type="button" onClick={() => setJobLanguage("")} className={secondaryButtonClass}>
                      {L("Tampilkan semua", "Show all")}
                    </button>
                  }
                />
              ) : (
                <ul className="mt-2 divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
                  {visibleOpenJobs
                    .filter((job) => !jobLanguage || job.novel.language === jobLanguage)
                    .map((job) => {
                      const own = job.writer.id === userId;
                      const placed = effectivePlacedBids.has(job.id);
                      return (
                        <li
                          key={job.id}
                          id={`open-job-${job.id}`}
                          className="scroll-mt-28 py-4"
                        >
                          {jobMeta(job)}
                          <div className="mt-4">
                            {own ? (
                              <p className="aks-meta font-semibold">
                                {t.illOwnJob}
                              </p>
                            ) : placed ? (
                              <div className="flex flex-wrap items-center gap-3">
                                <p className="text-sm font-semibold text-ice-deep dark:text-ice-bright">
                                  {t.mpBidSubmitted}
                                </p>
                                {effectivePlacedBidIds[job.id] && (
                                  <button
                                    type="button"
                                    className={secondaryButtonClass}
                                    disabled={busyKey === `withdraw-${job.id}`}
                                    onClick={async () => {
                                      if (
                                        !(await confirm(
                                          L(
                                            "Tarik tawaranmu untuk lowongan ini? Penulis tidak bisa lagi menerimanya.",
                                            "Withdraw your bid for this job? The writer can no longer accept it.",
                                          ),
                                          { destructive: true },
                                        ))
                                      ) {
                                        return;
                                      }
                                      setBusyKey(`withdraw-${job.id}`);
                                      setError(null);
                                      try {
                                        await withdrawCoverBid(job.id, effectivePlacedBidIds[job.id]);
                                        setPlacedBids((prev) => {
                                          const next = new Set(prev);
                                          next.delete(job.id);
                                          return next;
                                        });
                                        setPlacedBidIds((prev) => {
                                          const next = { ...prev };
                                          delete next[job.id];
                                          return next;
                                        });
                                        setOffers((prev) =>
                                          prev.map((offer) =>
                                            offer.jobId === job.id && offer.status === "pending"
                                              ? { ...offer, status: "withdrawn" }
                                              : offer,
                                          ),
                                        );
                                        setOffersPendingTotal((prev) => Math.max(0, prev - 1));
                                        void refreshOffers();
                                        setNotice(lang === "id" ? "Tawaranmu ditarik." : "Your bid was withdrawn.");
                                      } catch (err) {
                                        setError(studioErrorMessage(t, err));
                                      } finally {
                                        setBusyKey(null);
                                      }
                                    }}
                                  >
                                    {lang === "id" ? "Tarik tawaran" : "Withdraw bid"}
                                  </button>
                                )}
                              </div>
                            ) : biddingJobId === job.id ? (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  void onPlaceBid(job);
                                }}
                                noValidate
                                className="grid gap-4 border-t aks-divider pt-4 sm:grid-cols-[180px_1fr]"
                              >
                                <div>
                                  <label className={labelClass} htmlFor={`bid-price-${job.id}`}>
                                    {t.illBidPrice}
                                  </label>
                                  <input
                                    id={`bid-price-${job.id}`}
                                    type="number"
                                    min={1}
                                    step={1}
                                    inputMode="numeric"
                                    value={bidPrice}
                                    onChange={(e) => setBidPrice(e.target.value)}
                                    className={inputClass}
                                    placeholder={String(job.budgetCoins || 500)}
                                  />
                                </div>
                                <div>
                                  <label className={labelClass} htmlFor={`bid-msg-${job.id}`}>
                                    {t.mpBidMessage}
                                  </label>
                                  <textarea
                                    id={`bid-msg-${job.id}`}
                                    value={bidMessage}
                                    onChange={(e) => setBidMessage(e.target.value)}
                                    className={`${inputClass} min-h-[72px] resize-y`}
                                    placeholder={t.illBidMessagePlaceholder}
                                  />
                                </div>
                                <div className="flex flex-wrap gap-2 sm:col-span-2">
                                  <button
                                    type="submit"
                                    disabled={busyKey === `bid-${job.id}`}
                                    className={primaryButtonClass}
                                  >
                                    {busyKey === `bid-${job.id}` ? t.submitting : t.mpSubmitBid}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setBiddingJobId(null)}
                                    className={ghostButtonClass}
                                  >
                                    {t.studioCancel}
                                  </button>
                                </div>
                              </form>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setBiddingJobId(job.id);
                                  setBidPrice("");
                                  setBidMessage("");
                                }}
                                className={secondaryButtonClass}
                              >
                                {t.mpBidTitle}
                              </button>
                            )}
                          </div>
                        </li>
                      );
                    })}
                </ul>
              )}
              {visibleOpenJobs !== null && (openJobs?.length ?? 0) < openJobsTotal && (
                <div className="mt-4">
                  <p className="aks-meta tabular-nums" aria-live="polite">
                    {L(
                      `Menampilkan ${openJobs?.length ?? 0} dari ${openJobsTotal} lowongan terbuka.`,
                      `Showing ${openJobs?.length ?? 0} of ${openJobsTotal} open jobs.`,
                    )}
                  </p>
                  <button
                    type="button"
                    disabled={loadingMoreJobs}
                    className={`${secondaryButtonClass} mt-3`}
                    onClick={async () => {
                      setLoadingMoreJobs(true);
                      try {
                        const page = await fetchCoverJobsDetailedPage(
                          false,
                          openJobs?.length ?? 0,
                        );
                        setOpenJobs((prev) => {
                          const seen = new Set((prev ?? []).map((j) => j.id));
                          return [
                            ...(prev ?? []),
                            ...page.jobs.filter((j) => !seen.has(j.id)),
                          ];
                        });
                        setOpenJobsTotal(page.total);
                      } catch (err) {
                        setError(studioErrorMessage(t, err));
                      } finally {
                        setLoadingMoreJobs(false);
                      }
                    }}
                  >
                    {loadingMoreJobs ? t.mpLoading : L("Muat lowongan berikutnya", "Load more jobs")}
                  </button>
                </div>
              )}
            </section>
            )}
          {!openJobsOnly && (
            <section aria-label={t.illMyJobs} className="mt-5">
              <h2 className="aks-h2">
                {t.illMyJobs}
              </h2>
              <p className="aks-meta mt-1 max-w-xl">
                {t.illMyJobsHint}
              </p>
              {myJobs === null ? (
                <LoadingCards count={2} />
              ) : myJobs.length === 0 ? (
                <EmptyState title={t.illMyJobsEmpty} />
              ) : (
                <ul className="mt-2 divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
                  {myJobs.map((job) => {
                    const expanded = expandedJobId === job.id;
                    const bids = bidsByJob[job.id];
                    return (
                      <li
                        key={job.id}
                        id={`own-job-${job.id}`}
                        className="scroll-mt-28 py-4"
                      >
                        {jobMeta(job)}
                        <div className="mt-4">
                          <button
                            type="button"
                            onClick={() => void onToggleBids(job)}
                            aria-expanded={expanded}
                            className={ghostButtonClass}
                          >
                            {busyKey === `bids-${job.id}`
                              ? t.mpLoading
                              : expanded
                                ? t.illHideBids
                                : `${t.illViewBids} (${job.bidCount})`}
                          </button>
                        </div>
                        {expanded && bids && (
                          <div className="mt-4 border-t aks-divider pt-4">
                            {bids.length === 0 ? (
                              <p className="aks-meta font-semibold">
                                {t.mpNoBids}
                              </p>
                            ) : (
                              <ul className="divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
                                {bids.map((bid, bidIndex) => (
                                  <li key={bid.id} className="py-3.5">
                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                                      <span className="font-reader text-[16px] font-semibold text-ink dark:text-white">
                                        {bid.bidder.displayName}
                                      </span>
                                      <span className="font-semibold tabular-nums text-ice-deep dark:text-ice-bright">
                                        {`${formatCount(bid.priceCoins, lang)} ${t.coins}`}
                                      </span>
                                      <StatusBadge
                                        label={bidStatusLabel(t, bid.status)}
                                        tone={bidStatusTone(bid.status)}
                                      />
                                      <span className="aks-meta">
                                        {formatDate(bid.createdAt, lang)}
                                      </span>
                                    </div>
                                    {bid.message && (
                                      <p className="mt-1.5 text-sm leading-relaxed text-ink/75 dark:text-white/75">
                                        {bid.message}
                                      </p>
                                    )}
                                    {job.status === "open" && bid.status === "pending" && (
                                      <button
                                        type="button"
                                        disabled={busyKey === `accept-bid-${bid.id}`}
                                        onClick={() => void onAcceptBid(job, bid)}
                                        className={`${
                                          bidIndex ===
                                          bids.findIndex(
                                            (row) => row.status === "pending",
                                          )
                                            ? primaryButtonClass
                                            : secondaryButtonClass
                                        } mt-3`}
                                      >
                                        {busyKey === `accept-bid-${bid.id}`
                                          ? t.submitting
                                          : t.mpAcceptBid}
                                      </button>
                                    )}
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

              <div className="mt-8 border-t aks-divider pt-6">
                <h3 className="aks-h2">
                  {t.illPostJob}
                </h3>
                <p className="aks-meta mb-4 mt-1">
                  {t.illPostJobHint}
                </p>
                {myNovelsError ? (
                  <div
                    role="alert"
                    className="border-l-[3px] border-danger bg-danger-soft px-4 py-3 font-semibold text-danger dark:border-danger-bright dark:bg-danger/10 dark:text-danger-bright"
                  >
                    <p>
                      {lang === "id"
                        ? "Daftar novelmu gagal dimuat, jadi form Pesan Cover belum bisa ditampilkan. Ini bukan berarti kamu tidak punya novel."
                        : "Your novel list failed to load, so the order-cover form cannot be shown yet. This does not mean you have no novels."}
                    </p>
                    <button
                      type="button"
                      onClick={() => setReloadKey((k) => k + 1)}
                      className="aks-btn-secondary mt-3"
                    >
                      {t.retry}
                    </button>
                  </div>
                ) : myNovels === null ? (
                  <div role="status" aria-label={t.mpLoading} className="grid gap-3">
                    <div aria-hidden="true" className="aks-skeleton h-11" />
                    <div aria-hidden="true" className="aks-skeleton h-24" />
                  </div>
                ) : (
                  <CoverJobForm
                    novels={myNovels.map((n) => ({ slug: n.slug, title: n.title }))}
                    showManageLink={false}
                    onCreated={() => {
                      // Reload so deadline/revision terms come from
                      // the server, not a guessed default.
                      setReloadKey((k) => k + 1);
                    }}
                  />
                )}
              </div>
            </section>
          )}

            </>
          )}

          {inWork && (
            <>
              <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
                <div className="min-w-0">
                  <h2 className="aks-h2">{L("Ruang Kerja", "Workspace")}</h2>
                  <p className="aks-meta mt-1 font-semibold tabular-nums">
                    {`${formatCount(activeCommissions.length, lang)} ${L("pesanan aktif", "active commissions")} · ${formatCount(offersPendingTotal, lang)} ${L("tawaran menunggu", "pending offers")}`}
                  </p>
                </div>
                <Link href="/pengaturan?section=profile#profil-kreator" className="aks-link shrink-0 font-semibold">
                  {L("Profil Kreator di Pengaturan", "Creator Profile in Settings")}
                </Link>
              </div>
              <IllustratorRolePanel className="mt-0 !border-t-0 !pt-0" />
              <CreateAdaptationPanel kind="comic" />
            </>
          )}

          {!home && section === "earnings" && (
            <CreatorStats
              category="illustrator"
              roleLabelId="ilustrator"
              roleLabelEn="Illustrator"
              totalEarnings={illustratorEarnings ?? earningsSummary?.releasedCoins ?? 0}
              series={series}
              offers={offers}
              works={works}
            />
          )}
        </div>
    </CreatorStudioFrame>
  );
}
