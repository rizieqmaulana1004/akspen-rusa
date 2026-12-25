"use client";

import { useConfirm } from "@/components/ConfirmDialog";

// Voice Over studio: voice profile (saving activates voice_over),
// open audiobook jobs + apply, my projects with progress, and the
// writer side (post a job, review applicants, accept).
// Direct-scheme escrow is live (000031): hold at accept, release per accepted audio chapter.

import Link from "@/components/LocaleLink";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatCount, formatDecimal, useI18n, type Dict } from "@/lib/i18n";
import { MARKET_LANGUAGES } from "@/lib/marketplace";
import {
  acceptAudiobookApplication,
  applyAudiobookJob,
  cancelAudiobookProject,
  completeAudiobookProject,
  createAudiobookJob,
  fetchAudiobookJob,
  fetchAudiobookJobs,
  fetchAudiobookJobsPage,
  fetchMyAudiobookProjects,
  fetchMyNovels,
  fetchEarningsBreakdown,
  fetchEarningsSeries,
  type EarningsSeries,
  updateAudiobookProgress,
  type AudiobookApplication,
  type AudiobookJob,
  type AudiobookProject,
  type AudiobookScheme,
  type StudioNovel,
} from "@/lib/studio";
import {
  ErrorBox,
  LoginPrompt,
  StatusBadge,
  SuccessBox,
  ghostButtonClass,
  inputClass,
  labelClass,
  languageName,
  primaryButtonClass,
  secondaryButtonClass,
} from "./MarketplaceUi";
import {
  EmptyState,
  LoadingCards,
  StudioSection,
  formatDate,
  studioErrorMessage,
  studioPageClass,
} from "./StudioUi";
import { PendingLink } from "./PendingLink";
import { VoiceDeliveries } from "./VoiceDeliveries";
import { VoiceRecordingRoom } from "./VoiceRecordingRoom";
import { vt } from "@/lib/voiceText";
import { StudioDealActions } from "./StudioDealActions";
import { VoiceRolePanel } from "./StudioRolePanels";
import { CreateAdaptationPanel } from "./AdaptationUi";
import {
  CreatorHomeDataSections,
  CreatorOffersList,
  CreatorStats,
  CreatorStudioFrame,
  CreatorHeadline,
  type CreatorTopTab,
} from "./CreatorStudioFrame";
import { fetchMyVoiceOffers } from "@/lib/creatorOffersApi";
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
import { StudioDealExtras } from "./StudioDealExtras";
import { withdrawAudiobookApplication } from "@/lib/roleWorkflows";

function jobTerms(t: Dict, job: AudiobookJob, lang: "id" | "en"): string {
  if (job.scheme === "revenue_share") {
    return `${job.revenueSharePercent ?? 0}% ${t.mpRevenueShare}`;
  }
  return `${formatCount(job.priceCoins ?? 0, lang)} ${t.coins}`;
}

function projectTerms(t: Dict, project: AudiobookProject, lang: "id" | "en"): string {
  if (project.scheme === "revenue_share") {
    return `${project.revenueSharePercent ?? 0}% ${t.mpRevenueShare}`;
  }
  return `${formatCount(project.priceCoins ?? 0, lang)} ${t.coins}`;
}

function JobMeta({ job }: { job: AudiobookJob }) {
  const { t, lang } = useI18n();
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge
          label={
            job.scheme === "revenue_share" ? t.mpSchemeRevenueShare : t.mpSchemeDirect
          }
          tone="ice"
        />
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
          tone={job.status === "open" ? "green" : job.status === "filled" ? "navy" : "muted"}
        />
      </div>
      <h3 className="mt-2 font-reader text-[20px] font-bold leading-snug text-ink dark:text-white">
        {job.novel.title}
      </h3>
      <p className="aks-meta mt-1">
        {`${t.mpWriter}: ${job.writer.displayName} · ${languageName(job.language, lang)} · ${job.chaptersCount} ${t.chapters} · ${t.studioApplicationsCount.replace("{count}", String(job.applicationCount))}`}
      </p>
      <p className="mt-1.5 text-[15px] font-semibold tabular-nums text-ice-deep dark:text-ice-bright">
        {jobTerms(t, job, lang)}
      </p>
      {job.description && (
        <p className="mt-1.5 text-sm leading-relaxed text-ink/70 dark:text-white/70">
          {job.description}
        </p>
      )}
    </>
  );
}

export function StudioVoiceClient() {
  const { t, lang } = useI18n();
  const confirm = useConfirm();
  const { user, loading: authLoading, refreshBalance } = useAuth();

  const [openJobs, setOpenJobs] = useState<AudiobookJob[] | null>(null);
  const [filterLanguage, setFilterLanguage] = useState("");
  const [filterScheme, setFilterScheme] = useState("");
  const [myJobs, setMyJobs] = useState<AudiobookJob[] | null>(null);
  const [projects, setProjects] = useState<AudiobookProject[] | null>(null);
  // null = still loading; a failed load is its own error state,
  // never disguised as "you have no novels".
  const [myNovels, setMyNovels] = useState<StudioNovel[] | null>(null);
  const [myNovelsError, setMyNovelsError] = useState(false);
  const [selectedProject, setSelectedProject] = useState<{ id: string; nonce: number } | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  // Canonical StudioShell taxonomy. Fitur khas stay as sub-tabs:
  // Ruang Kerja = recording room + sessions/pronunciation;
  // Lowongan = open jobs + post a job + my posted jobs; Antrean =
  // my projects. Sections stay mounted (hidden) so recorder and
  // form state survive switching.
  const [section, setSection] = useState<StudioSectionKey>("queue");
  const [home, setHome] = useState(true);
  const [queueExpanded, setQueueExpanded] = useState(false);
  const [showOffers, setShowOffers] = useState(false);
  // "+" lands on open audiobook jobs only; Penawaran stacks my
  // applications above the full jobs page.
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
  const [voiceEarnings, setVoiceEarnings] = useState<number | null>(null);
  const [achievements, setAchievements] = useState<MyAchievements | null>(null);
  // URL canonical per tab: refresh balik ke tab yang sama.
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
    const resolved = resolveStudioSection("voice", param);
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
      const page = await fetchMyVoiceOffers(0);
      setOffers(page.offers);
      setOffersTotal(page.total);
      setOffersPendingTotal(page.pendingTotal);
      setOffersError(false);
    } catch {
      setOffersError(true);
    }
  }
  useEffect(() => {
    if (!focusOpenJobId || !openJobsOnly) return;
    const el = document.getElementById(`open-job-${focusOpenJobId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      setFocusOpenJobId(null);
    }
  }, [focusOpenJobId, openJobsOnly, openJobs]);
  const L = (id: string, en: string) => (lang === "id" ? id : en);

  // Apply flow (per open job)
  const [applyingJobId, setApplyingJobId] = useState<string | null>(null);
  const [applyMessage, setApplyMessage] = useState("");
  const [applyCounter, setApplyCounter] = useState("");
  const [appliedJobIds, setAppliedJobIds] = useState<Set<string>>(new Set());
  const [appliedApplications, setAppliedApplications] = useState<Record<string, string>>({});
  const [applyBusy, setApplyBusy] = useState(false);

  // Project progress inputs
  const [progressInputs, setProgressInputs] = useState<Record<string, string>>({});
  const [projectBusyId, setProjectBusyId] = useState<string | null>(null);

  // Post-a-job form
  const [jobNovelSlug, setJobNovelSlug] = useState("");
  const [jobScheme, setJobScheme] = useState<AudiobookScheme>("direct");
  const [jobPrice, setJobPrice] = useState("");
  const [jobPercent, setJobPercent] = useState("");
  const [jobChapters, setJobChapters] = useState("");
  const [jobLanguage, setJobLanguage] = useState("id");
  const [jobDescription, setJobDescription] = useState("");
  const [jobDeadlineDays, setJobDeadlineDays] = useState("");
  const [jobRevisions, setJobRevisions] = useState("2");
  const [postingJob, setPostingJob] = useState(false);

  // Applicants per my-job
  const [applicants, setApplicants] = useState<Record<string, AudiobookApplication[]>>({});
  const [applicantsLoadingId, setApplicantsLoadingId] = useState<string | null>(null);
  useEffect(() => {
    if (!focusJobId || !myJobs) return;
    const job = myJobs.find((j) => j.id === focusJobId);
    if (!job) return;
    document
      .getElementById(`own-job-${job.id}`)
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
    if (!applicants[job.id]) void onToggleApplicants(job);
    setFocusJobId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusJobId, myJobs]);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    setNeedsLogin(false);
    const [openR, mineR, projectsR, novelsR, offersR, seriesR, earningsR, achievementsR] = await Promise.allSettled([
      fetchAudiobookJobsPage(false),
      fetchAudiobookJobs(true),
      fetchMyAudiobookProjects(),
      fetchMyNovels(),
      fetchMyVoiceOffers(),
      fetchEarningsSeries(90),
      fetchEarningsBreakdown(),
      fetchMyAchievements(),
    ]);
    const failures: unknown[] = [];
    if (openR.status === "fulfilled") {
      setOpenJobs(openR.value.jobs);
      setOpenJobsTotal(openR.value.total);
    }
    else {
      setOpenJobs([]);
      failures.push(openR.reason);
    }
    if (mineR.status === "fulfilled") setMyJobs(mineR.value);
    else {
      setMyJobs([]);
      failures.push(mineR.reason);
    }
    if (projectsR.status === "fulfilled") {
      setProjects(projectsR.value);
      setProgressInputs(
        Object.fromEntries(projectsR.value.map((p) => [p.id, String(p.deliveredChapters)])),
      );
    } else {
      setProjects([]);
      failures.push(projectsR.reason);
    }
    // Readers have no novels (403) — that is expected. Any other
    // failure is an honest error state, not "no novels".
    if (novelsR.status === "fulfilled") {
      setMyNovels(novelsR.value);
      setMyNovelsError(false);
      setJobNovelSlug((prev) => prev || novelsR.value[0]?.slug || "");
    } else if (novelsR.reason instanceof ApiError && novelsR.reason.status === 403) {
      setMyNovels([]);
      setMyNovelsError(false);
    } else {
      setMyNovels(null);
      setMyNovelsError(true);
    }
    if (offersR.status === "fulfilled") {
      setOffers(offersR.value.offers);
      setOffersTotal(offersR.value.total);
      setOffersPendingTotal(offersR.value.pendingTotal);
      setOffersError(false);
    } else {
      setOffersError(true);
    }
    if (seriesR.status === "fulfilled") setSeries(seriesR.value);
    if (earningsR.status === "fulfilled") setVoiceEarnings(earningsR.value.byRole.voiceOver);
    if (achievementsR.status === "fulfilled") setAchievements(achievementsR.value);
    const first = failures[0];
    if (first instanceof ApiError && first.status === 401) setNeedsLogin(true);
    else if (first) setError(studioErrorMessage(t, first));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  useEffect(() => {
    if (user) void load();
  }, [user, load]);

  const header = <CreatorHeadline title={lang === "id" ? "Studio Voice Over" : "Voice Over Studio"} iconPath="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3zM19 10v2a7 7 0 0 1-14 0v-2M12 19v3" />;

  if (authLoading) {
    return (
      <div className={studioPageClass}>
        {header}
        <LoadingCards />
      </div>
    );
  }
  if (!user || needsLogin) {
    return (
      <div className={studioPageClass}>
        {header}
        <LoginPrompt next="/studio/voice" />
      </div>
    );
  }

  async function onApply(job: AudiobookJob) {
    if (!applyMessage.trim()) {
      setError(t.studioErrApplyMessage);
      return;
    }
    // Counter-offer validation is explicit: a revenue-share counter
    // above the 80% cap is refused with a message, never silently
    // clamped to 80 behind the user's back.
    const counter = applyCounter.trim() === "" ? 0 : Number(applyCounter);
    if (applyCounter.trim() !== "" && (!Number.isInteger(counter) || counter < 1)) {
      setError(
        L(
          "Tawaran harus angka bulat positif, atau kosongkan kalau ikut tawaran penulis.",
          "Your counter-offer must be a positive whole number, or leave it empty to accept the writer's terms.",
        ),
      );
      return;
    }
    if (job.scheme !== "direct" && counter > 80) {
      setError(
        L(
          `Tawaran bagi hasil maksimal 80%. Kamu menulis ${counter}% — ubah dulu, lamaran belum dikirim.`,
          `Revenue-share counter-offers are capped at 80%. You entered ${counter}% — change it first, nothing was sent.`,
        ),
      );
      return;
    }
    setApplyBusy(true);
    setError(null);
    setNotice(null);
    try {
      const application = await applyAudiobookJob(
        job.id,
        applyMessage,
        counter > 0
          ? job.scheme === "direct"
            ? { priceCoins: counter }
            : { revenuePercent: counter }
          : undefined,
      );
      setAppliedJobIds((prev) => new Set(prev).add(job.id));
      setAppliedApplications((prev) => ({ ...prev, [job.id]: application.id }));
      setOffers((prev) =>
        upsertOffer(prev, {
          id: application.id,
          jobId: job.id,
          status: "pending",
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          novel: job.novel,
          scheme: job.scheme,
          priceCoins:
            job.scheme === "direct"
              ? counter > 0
                ? counter
                : job.priceCoins
              : null,
          revenuePercent:
            job.scheme === "revenue_share"
              ? counter > 0
                ? counter
                : job.revenueSharePercent
              : null,
        }),
      );
      setOffersTotal((prev) => prev + 1);
      setOffersPendingTotal((prev) => prev + 1);
      void refreshOffers();
      setApplyingJobId(null);
      setApplyMessage("");
      setApplyCounter("");
      setOpenJobs((prev) =>
        (prev ?? []).map((j) =>
          j.id === job.id ? { ...j, applicationCount: j.applicationCount + 1 } : j,
        ),
      );
      setNotice(t.studioAppliedMsg);
    } catch (err) {
      setError(studioErrorMessage(t, err));
    } finally {
      setApplyBusy(false);
    }
  }

  async function onUpdateProgress(project: AudiobookProject) {
    const delivered = Number(progressInputs[project.id]);
    if (
      !Number.isInteger(delivered) ||
      delivered < 0 ||
      delivered > project.chaptersCount
    ) {
      setError(t.studioErrDelivered);
      return;
    }
    setProjectBusyId(project.id);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateAudiobookProgress(project.id, delivered);
      setProjects((prev) =>
        (prev ?? []).map((p) => (p.id === updated.id ? updated : p)),
      );
      setNotice(t.studioProgressSaved);
    } catch (err) {
      setError(studioErrorMessage(t, err));
    } finally {
      setProjectBusyId(null);
    }
  }

  async function onCompleteProject(project: AudiobookProject) {
    if (!(await confirm(t.studioConfirmCompleteProject))) return;
    setProjectBusyId(project.id);
    setError(null);
    setNotice(null);
    try {
      const updated = await completeAudiobookProject(project.id);
      setProjects((prev) =>
        (prev ?? []).map((p) => (p.id === updated.id ? updated : p)),
      );
      setNotice(t.studioProjectCompletedMsg);
    } catch (err) {
      setError(studioErrorMessage(t, err));
    } finally {
      setProjectBusyId(null);
    }
  }

  async function onPostJob(e: FormEvent) {
    e.preventDefault();
    if (!jobNovelSlug) {
      setError(t.studioErrPickNovel);
      return;
    }
    const chapters = Number(jobChapters);
    if (!Number.isInteger(chapters) || chapters < 1) {
      setError(t.mpErrChapters);
      return;
    }
    const price = Number(jobPrice);
    const percent = Number(jobPercent);
    if (jobScheme === "direct" && (!Number.isInteger(price) || price < 1)) {
      setError(t.studioErrPriceCoins);
      return;
    }
    if (
      jobScheme === "revenue_share" &&
      (!Number.isInteger(percent) || percent < 1 || percent > 100)
    ) {
      setError(t.mpErrPercent);
      return;
    }
    setPostingJob(true);
    setError(null);
    setNotice(null);
    try {
      const job = await createAudiobookJob({
        novelSlug: jobNovelSlug,
        scheme: jobScheme,
        priceCoins: jobScheme === "direct" ? price : undefined,
        revenueSharePercent: jobScheme === "revenue_share" ? percent : undefined,
        chaptersCount: chapters,
        language: jobLanguage,
        description: jobDescription,
        deadlineDays: jobDeadlineDays ? Number(jobDeadlineDays) : undefined,
        revisionsIncluded: jobRevisions ? Number(jobRevisions) : undefined,
      });
      setMyJobs((prev) => [job, ...(prev ?? [])]);
      setJobDescription("");
      setNotice(t.studioAudiobookJobPosted);
    } catch (err) {
      setError(studioErrorMessage(t, err));
    } finally {
      setPostingJob(false);
    }
  }

  async function onToggleApplicants(job: AudiobookJob) {
    if (applicants[job.id]) {
      setApplicants((prev) => {
        const next = { ...prev };
        delete next[job.id];
        return next;
      });
      return;
    }
    setApplicantsLoadingId(job.id);
    setError(null);
    try {
      const detail = await fetchAudiobookJob(job.id);
      setApplicants((prev) => ({ ...prev, [job.id]: detail.applications }));
    } catch (err) {
      setError(studioErrorMessage(t, err));
    } finally {
      setApplicantsLoadingId(null);
    }
  }

  async function onAcceptApplicant(job: AudiobookJob, application: AudiobookApplication) {
    if (!(await confirm(t.studioConfirmAcceptApplicant))) return;
    setAcceptingId(application.id);
    setError(null);
    setNotice(null);
    try {
      const project = await acceptAudiobookApplication(job.id, application.id);
      void refreshBalance();
      setMyJobs((prev) =>
        (prev ?? []).map((j) => (j.id === job.id ? { ...j, status: "filled" } : j)),
      );
      setApplicants((prev) => ({
        ...prev,
        [job.id]: (prev[job.id] ?? []).map((a) =>
          a.id === application.id ? { ...a, status: "accepted" } : a,
        ),
      }));
      setProjects((prev) => [project, ...(prev ?? [])]);
      setProgressInputs((prev) => ({ ...prev, [project.id]: "0" }));
      setNotice(t.studioApplicantAccepted);
    } catch (err) {
      setError(studioErrorMessage(t, err));
    } finally {
      setAcceptingId(null);
    }
  }

  const activeProjects = (projects ?? []).filter(
    (project) => project.status === "active",
  );

  const myProjects = (projects ?? []).filter((project) => project.voiceActor.id === user.id);
  // Application status from the server (my audiobook applications),
  // not just this session: refresh keeps "sudah melamar" + withdraw.
  const serverAppliedApplications: Record<string, string> = {};
  for (const offer of offers) {
    if (offer.status === "pending") serverAppliedApplications[offer.jobId] = offer.id;
  }
  const effectiveAppliedApplications = { ...serverAppliedApplications, ...appliedApplications };
  const effectiveAppliedJobIds = new Set([
    ...Object.keys(serverAppliedApplications),
    ...appliedJobIds,
  ]);
  // My own posted jobs live in Job Saya only.
  const visibleOpenJobs =
    openJobs === null ? null : openJobs.filter((job) => job.writer.id !== user.id);
  const filteredOpenJobs = (visibleOpenJobs ?? []).filter(
    (job) =>
      (!filterLanguage || job.language === filterLanguage) &&
      (!filterScheme || job.scheme === filterScheme),
  );
  const myActiveProjects = myProjects.filter((project) => project.status === "active");
  // Antrean sekilas: jangan duplikasi kartu Pekerjaan Terakhir,
  // jangan memanjang tanpa batas (audit 2026-12-24).
  const latestProjectIds = new Set(myActiveProjects.slice(0, 2).map((project) => project.id));
  const queueRest = (projects ?? []).filter((project) => !latestProjectIds.has(project.id));
  const queueShown = home
    ? queueRest.slice(0, 5)
    : queueExpanded
      ? (projects ?? [])
      : (projects ?? []).slice(0, 8);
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
      setFilterLanguage("");
      setFilterScheme("");
      goCenter();
      setFocusOpenJobId(offer.jobId);
    } else {
      setNotice(
        L(
          "Lowongan itu sudah tidak terbuka, jadi tidak ada di daftar +. Status lamaranmu tetap tampil di Penawaran.",
          "That job is no longer open, so it is not in the + list. Your application status stays in Offers.",
        ),
      );
    }
  };
  const gelar = achievements?.items.filter((i) => i.category === "voice" && i.unlocked).sort((a, b) => b.tier - a.tier)[0];
  const works: CreatorWork[] = myProjects.map((project) => ({ novelId: project.novel.id, title: project.novel.title, status: project.status, earningsCoins: project.escrowReleased ?? 0, createdAt: project.createdAt }));
  return (
    <CreatorStudioFrame
      title={L("Studio Voice Over", "Voice Over Studio")}
      iconPath="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3zM19 10v2a7 7 0 0 1-14 0v-2M12 19v3"
      topTab={topTab}
      onTopTab={goTopTab}
      centerLabel={L("Terima Job Baru", "Take a New Job")}
      onCenter={goCenter}
      offersBadge={offersPendingTotal}
      offersContent={
        <>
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
                  const page = await fetchMyVoiceOffers(offers.length);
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
          category="voice_over"
          greeting={L(`Halo, ${user.displayName}`, `Hi, ${user.displayName}`)}
          gelarLabel={gelar ? (lang === "id" ? gelar.titleId : gelar.titleEn) : null}
          onAnalysis={() => selectSection("earnings")}
          onStats={() => selectSection("earnings")}
          continueCard={(() => {
            const project = myActiveProjects[0] ?? myProjects[0] ?? null;
            const rating = achievements?.jobRatings.voice_over ?? { average: 0, count: 0 };
            return (
              <StudioContinueCard
                label={L("Lanjutkan Pekerjaan Terakhir", "Continue Latest Work")}
                title={project?.novel.title ?? L("Belum ada pekerjaan", "No work yet")}
                meta={project ? `${project.deliveredChapters}/${project.chaptersCount} ${t.chapters} · ${projectTerms(t, project, lang)}` : L("Terima job baru buat mulai", "Take a new job to start")}
                actionLabel={project ? L("Lanjut", "Continue") : L("Terima Job Baru", "Take a New Job")}
                onAction={() => {
                  if (project) {
                    setSelectedProject((prev) => ({ id: project.id, nonce: (prev?.nonce ?? 0) + 1 }));
                    selectSection("workspace");
                  } else {
                    goCenter();
                  }
                }}
                stats={[
                  { value: formatCount(myProjects.filter((x) => x.status === "active" || x.status === "completed").length, lang), label: L("Total Kontrak", "Total Contracts") },
                  { value: rating.count > 0 ? `★ ${formatDecimal(rating.average, lang)}` : "—", label: L("Rating Pekerjaan", "Job Rating") },
                  { value: formatCount(voiceEarnings ?? 0, lang), label: t.coins },
                ]}
              />
            );
          })()}
          series={series}
          offers={offers}
          works={works}
        />
      )}

      {/* Recording room: active projects where I am the voice actor */}
      <div className={inWork ? "" : "hidden"}>
      <StudioSection
        hideTitle
        title={vt(t, "vstudio.roomTitle")}
        subtitle={vt(t, "vstudio.roomSubtitle")}
        className="mt-0 !border-t-0 !pt-0"
      >
        <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <h2 className="aks-h2">{L("Ruang Kerja", "Workspace")}</h2>
            <p className="aks-meta mt-1 font-semibold tabular-nums">
              {`${formatCount(myActiveProjects.length, lang)} ${L("proyek aktif", "active projects")} · ${formatCount(offersPendingTotal, lang)} ${L("lamaran menunggu", "pending applications")}`}
            </p>
          </div>
          <Link href="/pengaturan?section=profile#profil-kreator" className="aks-link shrink-0 font-semibold">
            {L("Profil Kreator di Pengaturan", "Creator Profile in Settings")}
          </Link>
        </div>
        <VoiceRecordingRoom
          userId={user.id}
          projects={(projects ?? []).filter(
            (project) =>
              project.voiceActor.id === user.id && project.status === "active",
          )}
          active={inWork}
          selectedProject={selectedProject}
          onChanged={() => setReloadKey((k) => k + 1)}
        />
      </StudioSection>
      </div>

      {/* Panel sesi & pelafalan: bertumpuk di Ruang Kerja,
          tanpa sub-tab (Rizieq, 2026-12-24). */}
      <div className={inWork ? "mt-10" : "hidden"}>
        <VoiceRolePanel className="mt-0 !border-t-0 !pt-0" />
      </div>

      {/* Open jobs */}
      <div className={!home && section === "jobs" && openJobsOnly ? "mt-5" : "hidden"}>
      <StudioSection title={t.studioAudiobookOpenJobs} className="mt-0 !border-t-0 !pt-0">
        <div className="mb-4 flex flex-wrap gap-3">
          <label className="text-sm font-semibold text-ink/70 dark:text-white/70">
            {t.studioFilterLanguage}
            <select
              value={filterLanguage}
              onChange={(e) => setFilterLanguage(e.target.value)}
              className="ml-2 min-h-[44px] rounded-lg border border-ink/15 bg-white px-2 font-semibold text-ink dark:border-white/20 dark:bg-graphite dark:text-white"
            >
              <option value="">{t.studioFilterAll}</option>
              {[...new Set((visibleOpenJobs ?? []).map((job) => job.language))].map(
                (language) => (
                  <option key={language} value={language}>
                    {languageName(language, lang)}
                  </option>
                ),
              )}
            </select>
          </label>
          <label className="text-sm font-semibold text-ink/70 dark:text-white/70">
            {t.mpSchemeDirect} / {t.mpSchemeRevenueShare}
            <select
              value={filterScheme}
              onChange={(e) => setFilterScheme(e.target.value)}
              className="ml-2 min-h-[44px] rounded-lg border border-ink/15 bg-white px-2 font-semibold text-ink dark:border-white/20 dark:bg-graphite dark:text-white"
            >
              <option value="">{t.studioFilterAll}</option>
              <option value="direct">{t.mpSchemeDirect}</option>
              <option value="revenue_share">{t.mpSchemeRevenueShare}</option>
            </select>
          </label>
        </div>
        {visibleOpenJobs === null ? (
          <LoadingCards count={2} />
        ) : visibleOpenJobs.length === 0 ? (
          <EmptyState title={t.studioAudiobookOpenJobsEmpty} />
        ) : filteredOpenJobs.length === 0 ? (
          <EmptyState
            title={L("Tidak ada lowongan yang cocok dengan filter ini.", "No jobs match this filter.")}
            action={
              <button
                type="button"
                onClick={() => { setFilterLanguage(""); setFilterScheme(""); }}
                className={secondaryButtonClass}
              >
                {L("Tampilkan semua", "Show all")}
              </button>
            }
          />
        ) : (
          <div className="divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
            {filteredOpenJobs
              .map((job) => {
              const isMine = job.writer.id === user.id;
              const applied = effectiveAppliedJobIds.has(job.id);
              return (
                <article
                  key={job.id}
                  id={`open-job-${job.id}`}
                  className="flex scroll-mt-28 flex-col py-4"
                >
                  <JobMeta job={job} />
                  <div className="mt-3">
                    {isMine ? (
                      <p className="text-sm font-semibold text-ink/60 dark:text-white/60">
                        {t.ctYouWriter}
                      </p>
                    ) : applied ? (
                      <div className="flex flex-wrap items-center gap-3">
                        <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-300">
                          {t.studioAppliedMsg}
                        </p>
                        {effectiveAppliedApplications[job.id] && (
                          <button
                            type="button"
                            className={secondaryButtonClass}
                            disabled={applyBusy}
                            onClick={async () => {
                              if (
                                !(await confirm(
                                  L(
                                    "Tarik lamaranmu untuk lowongan ini? Penulis tidak bisa lagi menerimanya.",
                                    "Withdraw your application for this job? The writer can no longer accept it.",
                                  ),
                                  { destructive: true },
                                ))
                              ) {
                                return;
                              }
                              setApplyBusy(true);
                              setError(null);
                              try {
                                await withdrawAudiobookApplication(job.id, effectiveAppliedApplications[job.id]);
                                setAppliedJobIds((prev) => {
                                  const next = new Set(prev);
                                  next.delete(job.id);
                                  return next;
                                });
                                setAppliedApplications((prev) => {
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
                                setNotice(L("Lamaranmu ditarik.", "Your application was withdrawn."));
                              } catch (err) {
                                setError(studioErrorMessage(t, err));
                              } finally {
                                setApplyBusy(false);
                              }
                            }}
                          >
                            {L("Tarik lamaran", "Withdraw application")}
                          </button>
                        )}
                      </div>
                    ) : applyingJobId === job.id ? (
                      <div>
                        <label className={labelClass} htmlFor={`apply-${job.id}`}>
                          {t.studioApplyMessage}
                        </label>
                        <textarea
                          id={`apply-${job.id}`}
                          className={`${inputClass} min-h-[90px] resize-y`}
                          value={applyMessage}
                          placeholder={t.studioApplyMessagePlaceholder}
                          onChange={(e) => setApplyMessage(e.target.value)}
                        />
                        <div className="mt-3 max-w-xs">
                          <label className={labelClass} htmlFor={`apply-counter-${job.id}`}>
                            {job.scheme === "direct"
                              ? L("Tawaran harga total (koin, opsional)", "Your total price (coins, optional)")
                              : L("Tawaran bagi hasil % (opsional)", "Your revenue share % (optional)")}
                          </label>
                          <input
                            id={`apply-counter-${job.id}`}
                            type="number"
                            min={1}
                            max={job.scheme === "direct" ? 1000000 : 80}
                            inputMode="numeric"
                            className={inputClass}
                            value={applyCounter}
                            placeholder={
                              job.scheme === "direct"
                                ? String(job.priceCoins ?? "")
                                : String(job.revenueSharePercent ?? "")
                            }
                            onChange={(e) => setApplyCounter(e.target.value)}
                          />
                          {job.scheme !== "direct" && (
                            <p className="aks-meta mt-1">
                              {L("Maksimal 80%. Kosongkan kalau ikut tawaran penulis.", "Maximum 80%. Leave empty to accept the writer's terms.")}
                            </p>
                          )}
                        </div>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={applyBusy}
                            onClick={() => void onApply(job)}
                            className={primaryButtonClass}
                          >
                            {applyBusy ? t.submitting : t.studioApplySubmit}
                          </button>
                          <button
                            type="button"
                            disabled={applyBusy}
                            onClick={() => setApplyingJobId(null)}
                            className={ghostButtonClass}
                          >
                            {t.studioCancel}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setApplyingJobId(job.id);
                          setApplyMessage("");
                          setApplyCounter("");
                        }}
                        className={secondaryButtonClass}
                      >
                        {t.studioApply}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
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
                  const page = await fetchAudiobookJobsPage(
                    false,
                    undefined,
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
      </StudioSection>
      </div>

      {/* My projects */}
      <div className={section === "queue" && !(home && projects !== null && queueShown.length === 0 && projects.length > 0) ? (home ? "mt-10" : "") : "hidden"}>
      <StudioSection title={t.studioAudiobookProjects} className="mt-0 !border-t-0 !pt-0">
        {projects === null ? (
          <LoadingCards count={2} />
        ) : projects.length === 0 ? (
          <EmptyState title={t.studioAudiobookProjectsEmpty} />
        ) : (
          <div className="max-h-[36rem] divide-y divide-ink/10 overflow-y-auto overscroll-contain border-y aks-divider dark:divide-white/10">
            {queueShown.map((project) => {
              const isVoiceActor = project.voiceActor.id === user.id;
              const busy = projectBusyId === project.id;
              return (
                <article
                  key={project.id}
                  className="flex flex-col py-4"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge
                      label={
                        project.scheme === "revenue_share"
                          ? t.mpSchemeRevenueShare
                          : t.mpSchemeDirect
                      }
                      tone="ice"
                    />
                    <StatusBadge
                      label={
                        project.status === "active"
                          ? t.ctStatusActive
                          : project.status === "completed"
                            ? t.ctStatusCompleted
                            : t.ctStatusCancelled
                      }
                      tone={
                        project.status === "active"
                          ? "green"
                          : project.status === "completed"
                            ? "navy"
                            : "muted"
                      }
                    />
                  </div>
                  <h3 className="mt-2 font-reader text-[20px] font-bold leading-snug text-ink dark:text-white">
                    {project.novel.title}
                  </h3>
                  <p className="aks-meta mt-1">
                    {`${t.studioProjectWriter}: ${project.writer.displayName} · ${t.studioProjectVoiceActor}: ${project.voiceActor.displayName}${isVoiceActor ? ` (${t.studioYouVoiceActor})` : ` (${t.ctYouWriter})`}`}
                  </p>
                  <p className="mt-1.5 text-[15px] font-semibold tabular-nums text-ice-deep dark:text-ice-bright">
                    {projectTerms(t, project, lang)} · {languageName(project.language, lang)}
                  </p>
                  <p className="aks-meta mt-2 font-semibold tabular-nums">
                    {`${t.ctProgress}: ${t.studioProgressOf.replace("{done}", String(project.deliveredChapters)).replace("{total}", String(project.chaptersCount))}`}
                  </p>
                  <div
                    aria-hidden="true"
                    className="mt-2 h-1 overflow-hidden rounded-full bg-ink/10 dark:bg-white/10"
                  >
                    <div
                      className="h-full rounded-full bg-ice-calm dark:bg-ice"
                      style={{
                        width: `${
                          project.chaptersCount > 0
                            ? Math.min(
                                100,
                                (project.deliveredChapters / project.chaptersCount) * 100,
                              )
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                  {project.status === "active" && (
                    <div className="mt-3 flex flex-wrap items-end gap-2">
                      {isVoiceActor && (
                        <>
                          <div className="w-36">
                            <label
                              className={labelClass}
                              htmlFor={`progress-${project.id}`}
                            >
                              {t.studioDeliveredChapters}
                            </label>
                            <input
                              id={`progress-${project.id}`}
                              type="number"
                              min={0}
                              max={project.chaptersCount}
                              step={1}
                              inputMode="numeric"
                              className={inputClass}
                              value={progressInputs[project.id] ?? ""}
                              onChange={(e) =>
                                setProgressInputs((prev) => ({
                                  ...prev,
                                  [project.id]: e.target.value,
                                }))
                              }
                            />
                          </div>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void onUpdateProgress(project)}
                            className={
                              project.id ===
                              (projects ?? []).find(
                                (row) =>
                                  row.status === "active" &&
                                  row.voiceActor.id === user.id,
                              )?.id
                                ? primaryButtonClass
                                : secondaryButtonClass
                            }
                          >
                            {busy ? t.studioSaving : t.studioUpdateProgress}
                          </button>
                        </>
                      )}
                      {!isVoiceActor && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void onCompleteProject(project)}
                          className={secondaryButtonClass}
                        >
                          {t.studioCompleteProject}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          if (projectBusyId !== null) return;
                          if (!(await confirm(t.voiceConfirmCancelProject, { destructive: true }))) return;
                          setProjectBusyId(project.id);
                          setError(null);
                          setNotice(null);
                          try {
                            const updated = await cancelAudiobookProject(project.id);
                            setProjects((prev) =>
                              (prev ?? []).map((row) => (row.id === updated.id ? updated : row)),
                            );
                            setNotice(L("Proyek dibatalkan.", "Project cancelled."));
                          } catch (err) {
                            setError(studioErrorMessage(t, err));
                          } finally {
                            setProjectBusyId(null);
                          }
                        }}
                        className={ghostButtonClass}
                      >
                        {busy ? t.submitting : t.voiceCancelProject}
                      </button>
                    </div>
                  )}
                  <StudioDealActions
                    refType="audiobook_project"
                    id={project.id}
                    status={project.status}
                    onChanged={() => setReloadKey((k) => k + 1)}
                  />
                  <StudioDealExtras
                    refType="audiobook_project"
                    dealId={project.id}
                    currentUserId={user.id}
                    active={project.status === "active"}
                  />
                  <VoiceDeliveries
                    project={project}
                    isVoiceActor={isVoiceActor}
                    isWriter={!isVoiceActor}
                    onChanged={() => setReloadKey((k) => k + 1)}
                  />
                </article>
              );
            })}
          </div>
        )}
        {projects !== null && home && queueRest.length > queueShown.length && (
          <button type="button" onClick={() => selectSection("queue")} className={`${secondaryButtonClass} mt-4`}>
            {`${t.wr2SeeAll} (${projects.length})`}
          </button>
        )}
        {projects !== null && !home && projects.length > 8 && (
          <button type="button" aria-expanded={queueExpanded} onClick={() => setQueueExpanded((v) => !v)} className={`${secondaryButtonClass} mt-4`}>
            {queueExpanded ? L("Tampilkan Lebih Sedikit", "Show Fewer") : `${t.wr2SeeAll} (${projects.length})`}
          </button>
        )}
      </StudioSection>
      </div>

      {/* Writer side: post a job (offers stack only, not "+") */}
      <div className={!home && section === "jobs" && !openJobsOnly ? "mt-5" : "hidden"}>
      <StudioSection
        title={t.studioPostAudiobookJob}
        subtitle={t.studioPostAudiobookJobSubtitle}
        className="mt-0 !border-t-0 !pt-0"
      >
        {myNovelsError ? (
          <div role="alert" className="border-l-[3px] border-danger bg-danger-soft px-4 py-3 font-semibold text-danger dark:border-danger-bright dark:bg-danger/10 dark:text-danger-bright">
            <p>
              {L(
                "Daftar novelmu gagal dimuat, jadi form ini belum bisa ditampilkan. Ini bukan berarti kamu tidak punya novel.",
                "Your novel list failed to load, so this form cannot be shown yet. This does not mean you have no novels.",
              )}
            </p>
            <button type="button" onClick={() => setReloadKey((k) => k + 1)} className="aks-btn-secondary mt-3">
              {t.retry}
            </button>
          </div>
        ) : myNovels === null ? (
          <LoadingCards count={1} />
        ) : myNovels.length === 0 ? (
          <EmptyState
            title={t.studioNoNovelsForJob}
            action={
              <Link href="/studio/novels/new" className={primaryButtonClass}>
                {t.studioWriteNew}
              </Link>
            }
          />
        ) : (
          <form onSubmit={onPostJob} noValidate className="grid gap-5">
            <div className="grid gap-5 sm:grid-cols-2">
              <div>
                <label className={labelClass} htmlFor="audiobook-novel">
                  {t.studioPickNovel}
                </label>
                <select
                  id="audiobook-novel"
                  className={inputClass}
                  value={jobNovelSlug}
                  onChange={(e) => setJobNovelSlug(e.target.value)}
                >
                  {myNovels.map((novel) => (
                    <option key={novel.id} value={novel.slug}>
                      {novel.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass} htmlFor="audiobook-scheme">
                  {t.mpScheme}
                </label>
                <select
                  id="audiobook-scheme"
                  className={inputClass}
                  value={jobScheme}
                  onChange={(e) => setJobScheme(e.target.value as AudiobookScheme)}
                >
                  <option value="direct">{t.mpSchemeDirect}</option>
                  <option value="revenue_share">{t.mpSchemeRevenueShare}</option>
                </select>
              </div>
              {jobScheme === "direct" ? (
                <div>
                  <label className={labelClass} htmlFor="audiobook-price">
                    {t.studioPriceCoins}
                  </label>
                  <input
                    id="audiobook-price"
                    type="number"
                    min={1}
                    step={1}
                    inputMode="numeric"
                    className={inputClass}
                    value={jobPrice}
                    onChange={(e) => setJobPrice(e.target.value)}
                  />
                </div>
              ) : (
                <div>
                  <label className={labelClass} htmlFor="audiobook-percent">
                    {t.mpPercent}
                  </label>
                  <input
                    id="audiobook-percent"
                    type="number"
                    min={1}
                    max={100}
                    step={1}
                    inputMode="numeric"
                    className={inputClass}
                    value={jobPercent}
                    onChange={(e) => setJobPercent(e.target.value)}
                  />
                </div>
              )}
              <div>
                <label className={labelClass} htmlFor="audiobook-chapters">
                  {t.mpChaptersCount}
                </label>
                <input
                  id="audiobook-chapters"
                  type="number"
                  min={1}
                  step={1}
                  inputMode="numeric"
                  className={inputClass}
                  value={jobChapters}
                  onChange={(e) => setJobChapters(e.target.value)}
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="audiobook-language">
                  {t.studioJobLanguage}
                </label>
                <select
                  id="audiobook-language"
                  className={inputClass}
                  value={jobLanguage}
                  onChange={(e) => setJobLanguage(e.target.value)}
                >
                  {MARKET_LANGUAGES.map((code) => (
                    <option key={code} value={code}>
                      {languageName(code, lang)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className={labelClass} htmlFor="audiobook-description">
                {`${t.mpDescription} `}
                <span className="font-semibold text-ink/50 dark:text-white/50">
                  ({t.mpOptional})
                </span>
              </label>
              <textarea
                id="audiobook-description"
                className={`${inputClass} min-h-[90px] resize-y`}
                value={jobDescription}
                placeholder={t.mpDescriptionPlaceholder}
                onChange={(e) => setJobDescription(e.target.value)}
              />
            </div>
            <div className="divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
              <div>
                <label className={labelClass} htmlFor="audiobook-deadline">{t.jobDeadlineDays}</label>
                <input id="audiobook-deadline" type="number" min={1} max={365} value={jobDeadlineDays} onChange={(e) => setJobDeadlineDays(e.target.value)} className={inputClass} />
              </div>
              <div>
                <label className={labelClass} htmlFor="audiobook-revisions">{t.jobRevisionsIncluded}</label>
                <input id="audiobook-revisions" type="number" min={0} max={20} value={jobRevisions} onChange={(e) => setJobRevisions(e.target.value)} className={inputClass} />
              </div>
            </div>
            <div>
              <button type="submit" disabled={postingJob} className={primaryButtonClass}>
                {postingJob ? t.submitting : t.studioCreateAudiobookJob}
              </button>
            </div>
          </form>
        )}
      </StudioSection>
      </div>

      {/* Writer side: my jobs + applicants (offers stack only) */}
      <div className={!home && section === "jobs" && !openJobsOnly ? "mt-5" : "hidden"}>
      <StudioSection title={t.studioMyAudiobookJobs} className="mt-0 !border-t-0 !pt-0">
        {myJobs === null ? (
          <LoadingCards count={2} />
        ) : myJobs.length === 0 ? (
          <EmptyState title={t.studioMyAudiobookJobsEmpty} />
        ) : (
          <div className="divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
            {myJobs.map((job) => (
              <article
                key={job.id}
                id={`own-job-${job.id}`}
                className="scroll-mt-28 py-4"
              >
                <JobMeta job={job} />
                <p className="mt-1 aks-meta">
                  {formatDate(job.createdAt, lang)}
                </p>
                <div className="mt-4">
                  <button
                    type="button"
                    disabled={applicantsLoadingId === job.id}
                    aria-expanded={Boolean(applicants[job.id])}
                    onClick={() => void onToggleApplicants(job)}
                    className={ghostButtonClass}
                  >
                    {applicantsLoadingId === job.id
                      ? t.mpLoading
                      : `${t.studioApplicants} (${job.applicationCount})`}
                  </button>
                </div>
                {applicants[job.id] && (
                  <div className="mt-4 border-t aks-divider pt-4">
                    {applicants[job.id].length === 0 ? (
                      <p className="text-sm font-semibold text-ink/60 dark:text-white/60">
                        {t.studioNoApplicants}
                      </p>
                    ) : (
                      <ul className="divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
                        {applicants[job.id].map((application, applicationIndex) => (
                          <li
                            key={application.id}
                            className="flex flex-wrap items-start justify-between gap-3 px-1 py-3"
                          >
                            <span className="min-w-0 flex-1">
                              <span className="flex flex-wrap items-center gap-2">
                                <strong className="font-reader text-[16px] font-semibold text-ink dark:text-white">
                                  {`${application.applicant.displayName} `}
                                </strong>
                                <StatusBadge
                                  label={
                                    application.status === "accepted"
                                      ? t.mpBidStatusAccepted
                                      : application.status === "rejected"
                                        ? t.mpBidStatusRejected
                                        : application.status === "withdrawn"
                                          ? t.mpBidStatusWithdrawn
                                          : t.mpBidStatusPending
                                  }
                                  tone={
                                    application.status === "accepted"
                                      ? "green"
                                      : application.status === "pending"
                                        ? "ice"
                                        : "muted"
                                  }
                                />
                              </span>
                              {application.message && (
                                <span className="mt-1 block text-sm leading-relaxed text-ink/70 dark:text-white/70">
                                  {application.message}
                                </span>
                              )}
                              {(application.proposedPriceCoins !== null ||
                                application.proposedRevenuePercent !== null) && (
                                <span className="mt-1 block text-[15px] font-semibold tabular-nums text-ice-deep dark:text-ice-bright">
                                  {`${L("Tawaran", "Offer")}: ${
                                    application.proposedPriceCoins !== null
                                      ? `${formatCount(application.proposedPriceCoins, lang)} ${t.coins}`
                                      : `${application.proposedRevenuePercent}% ${t.mpRevenueShare}`
                                  }`}
                                </span>
                              )}
                              <span className="mt-1 block aks-meta">
                                {formatDate(application.createdAt, lang)}
                              </span>
                            </span>
                            {job.status === "open" && application.status === "pending" && (
                              <button
                                type="button"
                                disabled={acceptingId === application.id}
                                onClick={() => void onAcceptApplicant(job, application)}
                                className={`max-w-full whitespace-normal ${
                                  applicationIndex ===
                                  applicants[job.id].findIndex(
                                    (row) => row.status === "pending",
                                  )
                                    ? primaryButtonClass
                                    : secondaryButtonClass
                                }`}
                              >
                                {acceptingId === application.id
                                  ? t.submitting
                                  : t.studioAcceptApplicant}
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </StudioSection>
      </div>

      {inWork && <CreateAdaptationPanel kind="audiobook" />}

      {!home && section === "earnings" && (
        <CreatorStats
          category="voice_over"
          roleLabelId="voice over"
          roleLabelEn="Voice over"
          totalEarnings={voiceEarnings ?? 0}
          series={series}
          offers={offers}
          works={works}
        />
      )}
      </div>
    </CreatorStudioFrame>
  );
}
