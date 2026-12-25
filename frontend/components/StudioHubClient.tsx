"use client";

// Studio hub (/studio, studio.<domain>/ ) + Writer studio
// (/studio/writer, studio.<domain>/writer). The hub is the
// creator gateway (Rizieq, 2026-12-19 rombak total): greeting +
// balance/month earnings, role doors (active first), Kontrak
// aktif (Penulis: Buku yang terbit), and the universal
// earnings chart. Same contents for every creator role
// (Rizieq, 2026-12-24). Writer-specific
// blocks (today's stats, novel performance, writer contracts) live
// in /studio/writer (Maulana, 2026-12-17). It has NO section sidebar
// and no embedded writer/worker dashboards anymore; old
// ?section=writer|editor|... links redirect to that role's studio.
// The writer gets a studio sejajar with the other four roles,
// rendered through the shared StudioShell with the canonical
// taxonomy (Antrean · Ruang Kerja · Lowongan · Penghasilan); every writer feature that lived in the old Hub
// writer section lives in one of those sections here.

import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatCount, useI18n } from "@/lib/i18n";
import type { ImportedChapter } from "@/lib/manuscriptImport";
import {
  createChapter,
  fetchAudiobookJobs,
  fetchCoverJobs,
  fetchMyAudiobookProjects,
  fetchMyCapabilities,
  fetchMyCoverContracts,
  fetchEarningsSeries,
  fetchMyNovels,
  fetchStudioChapters,
  type EarningsRange,
  type EarningsSeries,
  type StudioChapterMeta,
  type StudioNovel,
} from "@/lib/studio";
import { fetchJobs, fetchMyContracts, type Contract, type Job } from "@/lib/marketplace";
import { useStudioHost } from "@/components/useStudioHost";
import {
  EARNINGS_CATEGORIES,
  EARNINGS_CATEGORY_COLORS,
  earningsPointValue,
  earningsRangeTotal,
  earningsSegments,
  earningsTodayValue,
  formatSignedCoins,
  type EarningsCategoryFilter,
} from "@/lib/earningsChart";
import {
  activeContracts,
  deadlineDays,
  novelTotals,
  topNovels,
} from "@/lib/studioSummary";
import type {
  AudiobookJob,
  AudiobookProject,
  CoverContract,
  CoverJob,
} from "@/lib/studio";
import {
  countWriterOffers,
} from "@/lib/writerOffers";
import { fetchMyPayouts } from "@/lib/payoutApi";
import { useHub2Text } from "./StudioQueue";
import {
  activeHubSections,
  hubQueueCounts,
  type HubQueues,
} from "./StudioQueueLogic";
import { ImportManuscriptModal } from "./ImportManuscriptModal";
import { ErrorBox, LoginPrompt, filterSelectClass } from "./MarketplaceUi";
import { PendingLink } from "./PendingLink";
import { useStudio2Text } from "./StudioEmptyState";
import { WriterStudio } from "./WriterStudio";
import {
  legacyFanshubChatUrl,
  resolveContinueChapter,
  resolveWriterLocation,
  writerLocationUrl,
  type WriterLocation,
} from "@/lib/writerStudio";
import { hubLegacyRedirect, type StudioRole } from "@/lib/studioShell";
import {
  studioActivationHref,
  type StudioGateRole,
} from "@/lib/studioGate";
import {
  LoadingCards,
  StudioHeader,
  studioPageClass,
} from "./StudioUi";

interface HubRole {
  section: StudioRole;
  title: string;
  description: string;
  activateHint: string;
  active: boolean;
  studioHref: string;
  openLabel: string;
}

// Masuk Studio card icons — same flat stroke language as AppShell
// nav icons (24 viewBox, 1.75 stroke, currentColor).
function HubRoleIcon({
  section,
  className = "h-12 w-12 shrink-0 sm:h-16 sm:w-16 lg:h-11 lg:w-11 xl:h-14 xl:w-14",
}: {
  section:
    | StudioRole
    | "marketplace"
    | "studio"
    | "contracts"
    | "earnings"
    | "withdraw";
  className?: string;
}) {
  const paths: Record<
    StudioRole | "marketplace" | "studio" | "contracts" | "earnings" | "withdraw",
    ReactNode
  > = {
    studio: <path d="M3 10.5 12 3l9 7.5M5 9.5V21h14V9.5M9.5 21v-6h5v6" />,
    contracts: (
      <>
        <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5" />
        <path d="M9 13h6M9 17h4" />
      </>
    ),
    earnings: <path d="M3 3v18h18M8 17V9M13 17V5M18 17v-7" />,
    withdraw: (
      <>
        <path d="M3 7a2 2 0 0 1 2-2h13a1 1 0 0 1 1 1v2" />
        <path d="M3 7v10a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2z" />
        <circle cx="16.5" cy="14" r="1" fill="currentColor" stroke="none" />
      </>
    ),
    writer: <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />,
    editor: (
      <>
        <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5" />
        <path d="m9 15 2 2 4-4" />
      </>
    ),
    translator: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3c2.5 2.6 3.9 5.7 3.9 9S14.5 18.4 12 21c-2.5-2.6-3.9-5.7-3.9-9S9.5 5.6 12 3z" />
      </>
    ),
    illustrator: (
      <>
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <circle cx="9" cy="10" r="2" />
        <path d="m4 18 5-5 3 3 3.5-3.5L20 17" />
      </>
    ),
    voice: (
      <>
        <rect x="9" y="3" width="6" height="11" rx="3" />
        <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
      </>
    ),
    marketplace: (
      <path d="M4 7h16l-1.2 12.2a1 1 0 0 1-1 .8H6.2a1 1 0 0 1-1-.8L4 7zM8 10V6a4 4 0 0 1 8 0v4" />
    ),
  };
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      {paths[section]}
    </svg>
  );
}

interface NovelChapters {
  novel: StudioNovel;
  chapters: StudioChapterMeta[];
}

/** Last-edited novel/chapter for THIS account (editor writes
 *  novelovia:lastWrite:<userId>; the old unscoped key is ignored so
 *  another account on this device is never routed into it). Used
 *  only for the explicit "continue writing" action. */
function readLastWrite(userId: string | undefined): {
  slug: string | null;
  chapter: string | null;
} {
  if (!userId) return { slug: null, chapter: null };
  try {
    const raw = localStorage.getItem(`novelovia:lastWrite:${userId}`);
    if (!raw) return { slug: null, chapter: null };
    const parsed = JSON.parse(raw) as { slug?: string; chapter?: string };
    return {
      slug: parsed.slug ?? null,
      chapter: parsed.chapter ?? null,
    };
  } catch {
    return { slug: null, chapter: null };
  }
}

/** Writer tab/part from the URL; legacy ?section=/?view= links
 *  map onto Beranda|Karya|Statistik (Maulana, 2026-12-17). */
function writerLocationFromUrl(): WriterLocation {
  const query = new URLSearchParams(window.location.search);
  return resolveWriterLocation(
    query.get("tab"),
    query.get("part"),
    query.get("section"),
    query.get("view"),
  );
}

export function StudioHubClient({
  mode = "hub",
}: {
  mode?: "hub" | "writer";
}) {
  const isWriterStudio = mode === "writer";
  const { t, lang } = useI18n();
  const s2 = useStudio2Text();
  const h2 = useHub2Text();
  const { user, loading: authLoading, balance } = useAuth();
  const { href: creatorHrefForHost } = useStudioHost();
  const router = useRouter();
  const [writerLoc, setWriterLoc] = useState<WriterLocation>({
    tab: "home",
    part: null,
  });
  const [novels, setNovels] = useState<StudioNovel[] | null>(null);
  const [novelChapters, setNovelChapters] = useState<NovelChapters[]>([]);
  const [importOpen, setImportOpen] = useState(false);
  const [importSlug, setImportSlug] = useState<string>("");
  const [importBusy, setImportBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [seriesRange, setSeriesRange] = useState<EarningsRange>(30);
  const [categoryFilter, setCategoryFilter] =
    useState<EarningsCategoryFilter>("total");
  const [series, setSeries] = useState<EarningsSeries | null>(null);
  const [seriesError, setSeriesError] = useState(false);
  const earningsBlockRef = useRef<HTMLElement>(null);
  // Sidebar gerbang accordion sama kayak Studio peran
  // (Rizieq, 2026-12-23): klik di luar -> ikon only,
  // klik salah satu ikon -> kebuka lagi.
  const [hubSidebarOpen, setHubSidebarOpen] = useState(true);
  const hubSidebarRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!hubSidebarOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (window.innerWidth < 1024) return;
      if (
        hubSidebarRef.current &&
        !hubSidebarRef.current.contains(event.target as Node)
      ) {
        setHubSidebarOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [hubSidebarOpen]);
  const scrollToEarnings = useCallback(() => {
    earningsBlockRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  }, []);
  const [needsLogin, setNeedsLogin] = useState(false);
  // Capability status + worker queues, fetched by the hub itself:
  // the stored user object right after login carries no roles yet,
  // so trusting it alone marked active profiles "Belum aktif".
  const [capabilities, setCapabilities] = useState<string[]>([]);
  // Until capabilities land, "no active role" is not proven yet —
  // the gateway explanation must not flash for a real creator.
  const [capabilitiesLoaded, setCapabilitiesLoaded] = useState(false);
  // ?gate=<role> from the AppShell role gate: which studio the
  // account was turned away from, explained at the gateway.
  const [gateRole, setGateRole] = useState<StudioGateRole | null>(null);
  useEffect(() => {
    const raw = new URLSearchParams(window.location.search).get("gate");
    setGateRole(
      raw === "writer" ||
        raw === "editor" ||
        raw === "translator" ||
        raw === "illustrator" ||
        raw === "voice"
        ? raw
        : null,
    );
  }, []);
  const [queues, setQueues] = useState<HubQueues | null | "error">(null);
  // Raw contract lists for the Ringkasan dashboard (active
  // contracts block); counts above derive from the same fetch.
  const [dashContracts, setDashContracts] = useState<Contract[] | null>(null);
  const [dashCoverContracts, setDashCoverContracts] = useState<
    CoverContract[] | null
  >(null);
  const [dashAudiobooks, setDashAudiobooks] = useState<
    AudiobookProject[] | null
  >(null);
  const [reloadKey, setReloadKey] = useState(0);
  // Creator-gateway attention data (hub only): incoming job
  // applications, fanfic offers, scheduled releases, and this
  // calendar month's earnings. Each block renders only when it
  // has real content; failures hide the block, never fake it.
  const [incomingJobs, setIncomingJobs] = useState<Job[]>([]);
  const [coverOfferJobs, setCoverOfferJobs] = useState<CoverJob[]>([]);
  const [audioOfferJobs, setAudioOfferJobs] = useState<AudiobookJob[]>([]);
  const [gateOffersError, setGateOffersError] = useState(false);
  // Withdrawable earned coins from the payout summary — NOT
  // the total coin balance (audit 2026-12-24).
  const [withdrawable, setWithdrawable] = useState<number | null | "error">(
    null,
  );
  const [monthEarnings, setMonthEarnings] = useState<number | null>(null);
  const [openJobsCount, setOpenJobsCount] = useState<number | null>(null);
  const [showOtherRoles, setShowOtherRoles] = useState(false);
  const navigateWriter = useCallback((loc: WriterLocation) => {
    setWriterLoc(loc);
    window.history.pushState(null, "", creatorHrefForHost(writerLocationUrl(loc)));
    if (!loc.part) window.scrollTo({ top: 0, behavior: "auto" });
  }, [creatorHrefForHost]);

  // Initial routing: Hub redirects legacy role sections to that
  // role's studio; writer studio reads its section from the URL.
  // Back/forward support via popstate in both modes.
  useEffect(() => {
    const apply = () => {
      const query = new URLSearchParams(window.location.search);
      if (!isWriterStudio) {
        const redirect = hubLegacyRedirect(
          query.get("section"),
          query.get("view"),
        );
        if (redirect) {
          router.replace(creatorHrefForHost(redirect));
          return;
        }
        if (
          query.get("section") === "earnings" ||
          query.get("view") === "earnings"
        ) {
          window.setTimeout(() => scrollToEarnings(), 350);
        }
        return;
      }
      const fanshubUrl = legacyFanshubChatUrl(
        query.get("part"),
        query.get("section"),
        query.get("view"),
      );
      if (fanshubUrl) {
        router.replace(creatorHrefForHost(fanshubUrl));
        return;
      }
      setWriterLoc(writerLocationFromUrl());
      if (query.get("part") === "fanfic") {
        window.setTimeout(() => {
          document
            .getElementById("writer-part-fanfic")
            ?.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 350);
      }
    };
    apply();
    window.addEventListener("popstate", apply);
    return () => window.removeEventListener("popstate", apply);
  }, [isWriterStudio, router, creatorHrefForHost, scrollToEarnings]);

  // Keyed by user id, not the user object: a /me roles refresh for
  // the same account must not refetch the whole hub.
  const userId = user?.id ?? null;
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    setSeriesError(false);
    fetchEarningsSeries(seriesRange)
      .then((value) => {
        if (!cancelled) setSeries(value);
      })
      .catch(() => {
        if (!cancelled) setSeriesError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [userId, seriesRange, reloadKey]);

  const loadDashboard = useCallback(async () => {
    try {
      const mine = await fetchMyNovels();
      const recent = [...mine].sort((a, b) =>
        (b.updatedAt || "").localeCompare(a.updatedAt || ""),
      );
      if (recent.length > 0) {
        setImportSlug((prev) => prev || recent[0].slug);
      }
      // Continue-writing target chapters (drafts included) in
      // BOTH modes: the gate used to skip this fetch and claim
      // "Bab baru" for novels with draft chapters (audit
      // 2026-12-24). One request for the target novel only —
      // last-written when it is still ours, else most recent.
      const last = readLastWrite(userId ?? undefined);
      const target =
        mine.find((novel) => novel.slug === last.slug) ?? recent[0] ?? null;
      let chapters: StudioChapterMeta[] = [];
      if (target) {
        try {
          chapters = await fetchStudioChapters(target.slug);
        } catch {
          // Resolver falls back to marker/latest published and
          // never claims "Bab baru" while chapters exist.
          chapters = [];
        }
      }
      setNovels(mine);
      setNovelChapters(target ? [{ novel: target, chapters }] : []);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setNeedsLogin(true);
      setNovels([]);
    }
  }, [userId, reloadKey]);

  useEffect(() => {
    if (userId) void loadDashboard();
  }, [userId, loadDashboard]);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    setQueues(null);
    fetchMyCapabilities()
      .then((caps) => {
        if (!cancelled) setCapabilities(caps.map((c) => c.capability));
      })
      .catch(() => {
        // Roles from /me still apply; never blank the hub for this.
      })
      .finally(() => {
        if (!cancelled) setCapabilitiesLoaded(true);
      });
    Promise.all([
      fetchMyContracts(),
      fetchMyCoverContracts(),
      fetchMyAudiobookProjects(),
    ])
      .then(([contracts, coverContracts, audiobookProjects]) => {
        if (cancelled) return;
        setDashContracts(contracts);
        setDashCoverContracts(coverContracts);
        setDashAudiobooks(audiobookProjects);
        setQueues(
          hubQueueCounts({
            userId,
            contracts,
            coverContracts,
            audiobookProjects,
          }),
        );
      })
      .catch(() => {
        if (!cancelled) setQueues("error");
      });
    return () => {
      cancelled = true;
    };
  }, [userId, reloadKey]);

  useEffect(() => {
    if (!userId || isWriterStudio) return;
    let cancelled = false;
    // Offer sources share Studio Penulis semantics (lib
    // writerOffers): editor/translator + cover + audio pending
    // bids and fanfic offers that are the author's turn. A
    // failed source is reported, never silently zeroed.
    setGateOffersError(false);
    const offerFailed = () => {
      if (!cancelled) setGateOffersError(true);
    };
    fetchJobs()
      .then((jobs) => {
        if (!cancelled) {
          setIncomingJobs(
            jobs.filter(
              (j) =>
                j.writer.id === userId &&
                j.status === "open" &&
                j.bidCount > 0,
            ),
          );
          setOpenJobsCount(
            jobs.filter((j) => j.writer.id !== userId).length,
          );
        }
      })
      .catch(offerFailed);
    fetchCoverJobs(true)
      .then((jobs) => {
        if (!cancelled) {
          setCoverOfferJobs(
            jobs.filter(
              (j) => j.status === "open" && j.pendingBidCount > 0,
            ),
          );
        }
      })
      .catch(offerFailed);
    fetchAudiobookJobs(true)
      .then((jobs) => {
        if (!cancelled) {
          setAudioOfferJobs(
            jobs.filter(
              (j) => j.status === "open" && j.pendingApplicationCount > 0,
            ),
          );
        }
      })
      .catch(offerFailed);
    fetchMyPayouts()
      .then(({ summary }) => {
        if (!cancelled) setWithdrawable(summary.availableCoins);
      })
      .catch(() => {
        if (!cancelled) setWithdrawable("error");
      });
    fetchEarningsSeries(30)
      .then((value) => {
        if (cancelled) return;
        // Calendar month in Asia/Jakarta, matching series dates.
        const key = `${new Intl.DateTimeFormat("en-CA", {
          timeZone: "Asia/Jakarta",
          year: "numeric",
          month: "2-digit",
        }).format(new Date())}-`;
        setMonthEarnings(
          value.points
            .filter((point) => point.date.startsWith(key))
            .reduce((sum, point) => sum + point.coins, 0),
        );
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [userId, isWriterStudio, reloadKey]);

  const continueTarget = useMemo(() => {
    if (!novels || novels.length === 0) return null;
    const last = readLastWrite(user?.id);
    const novel =
      novels.find((n) => n.slug === last.slug) ??
      [...novels].sort((a, b) =>
        (b.updatedAt || "").localeCompare(a.updatedAt || ""),
      )[0];
    const chapters =
      novelChapters.find((entry) => entry.novel.slug === novel.slug)
        ?.chapters ?? [];
    // Same resolver at the gate and in Studio Penulis: marker
    // chapter when it still exists, else highest chapter
    // (drafts included), "new" only for a chapter-less novel,
    // null when chapters exist but numbers are unknown.
    const chapter = resolveContinueChapter({
      lastChapter: last.slug === novel.slug ? last.chapter : null,
      chapterNumbers: chapters.map((c) => c.number),
      latestChapterNumber: novel.latestChapterNumber,
      totalChapters: novel.publishedChapters + novel.draftChapters,
    });
    const meta =
      chapters.find((c) => String(c.number) === chapter) ?? null;
    return { novel, meta, chapter };
  }, [novels, novelChapters, user?.id]);

  const importNovel = novels?.find((n) => n.slug === importSlug) ?? null;

  async function handleImport(
    imported: ImportedChapter[],
    _fileName: string,
  ) {
    if (!importNovel) return;
    setImportBusy(true);
    setNotice(null);
    let created = 0;
    try {
      const existing = await fetchStudioChapters(importNovel.slug);
      let nextNumber =
        existing.length > 0
          ? Math.max(...existing.map((c) => c.number)) + 1
          : 1;
      let skipped = 0;
      let firstCreated: number | null = null;
      for (const chapter of imported) {
        if (!chapter.body.trim()) {
          skipped += 1;
          continue;
        }
        const saved = await createChapter(importNovel.slug, {
          number: nextNumber,
          chapterLabel: chapter.label || "Bab",
          title: chapter.title.trim() || t.wrUntitled,
          body: chapter.body,
          isLocked: false,
          isPublished: false,
        });
        if (firstCreated === null) firstCreated = saved.number;
        nextNumber = saved.number + 1;
        created += 1;
      }
      setImportOpen(false);
      setNotice(
        s2(
          "importDone",
          "{count} bab terimpor ke {novel} sebagai draf.{skipped}",
          "{count} chapters imported into {novel} as drafts.{skipped}",
          {
            count: created,
            novel: importNovel.title,
            skipped:
              skipped > 0
                ? s2(
                    "importSkipped",
                    " {count} bab kosong dilewati.",
                    " {count} empty chapters skipped.",
                    { count: skipped },
                  )
                : "",
          },
        ),
      );
      setReloadKey((k) => k + 1);
      if (firstCreated !== null) {
        router.push(creatorHrefForHost(`/studio/write/${importNovel.slug}/${firstCreated}`));
      }
    } catch (err) {
      // Partial import: chapters before the failure exist. Refresh
      // and report the count so the modal can warn against
      // re-importing (duplicates) instead of guessing.
      if (created > 0) setReloadKey((k) => k + 1);
      throw Object.assign(
        err instanceof Error ? err : new Error("import failed"),
        { createdCount: created },
      );
    } finally {
      setImportBusy(false);
    }
  }

  const pageTitle = isWriterStudio
    ? s2("writerStudioTitle", "Studio Penulis", "Writer Studio")
    : t.studioTitle;
  if (authLoading) {
    return (
      <div className={studioPageClass}>
        <StudioHeader title={pageTitle} />
        <LoadingCards />
      </div>
    );
  }

  if (!user || needsLogin) {
    return (
      <div className={studioPageClass}>
        <StudioHeader title={pageTitle} subtitle={t.studioLoginBody} />
        <LoginPrompt next={isWriterStudio ? "/studio/writer" : "/studio"} title={t.gateStudioTitle} description={t.gateStudioBody} />
      </div>
    );
  }

  const hasNovels = (novels?.length ?? 0) > 0;
  const chaptersPublished = (novels ?? []).reduce(
    (sum, novel) => sum + novel.publishedChapters,
    0,
  );
  // Activity-derived roles from /me UNION capabilities fetched
  // above (same server derivation); writer also counts once a
  // novel exists even if neither list has refreshed yet.
  const roles = user.roles ?? [user.role];
  const activeSections = activeHubSections({
    roles,
    capabilities,
    hasNovels,
  });
  const hubRoles: HubRole[] = [
    {
      section: "writer",
      title: t.studioRoleWriter,
      description: t.studioRoleWriterDesc,
      activateHint: t.hubActivateWriter,
      active: activeSections.writer,
      studioHref: "/studio/writer",
      openLabel: s2("openWriterStudio", "Buka Studio Penulis", "Open Writer Studio"),
    },
    {
      section: "editor",
      title: t.mpTypeEditor,
      description: t.studioRoleEditorDesc,
      activateHint: t.hubActivateEditor,
      active: activeSections.editor,
      studioHref: "/studio/editor",
      openLabel: t.studioOpenEditor,
    },
    {
      section: "translator",
      title: t.mpTranslator,
      description: t.studioRoleTranslatorDesc,
      activateHint: t.hubActivateTranslator,
      active: activeSections.translator,
      studioHref: "/studio/translator",
      openLabel: t.studioOpenTranslator,
    },
    {
      section: "illustrator",
      title: t.studioRoleIllustrator,
      description: t.studioRoleIllustratorDesc,
      activateHint: t.hubActivateIllustrator,
      active: activeSections.illustrator,
      studioHref: "/studio/illustrator",
      openLabel: t.studioOpenIllustrator,
    },
    {
      section: "voice",
      title: t.studioRoleVoice,
      description: t.studioRoleVoiceDesc,
      activateHint: t.hubActivateVoice,
      active: activeSections.voice,
      studioHref: "/studio/voice",
      openLabel: t.studioOpenVoice,
    },
  ];
  // Penghasilan lives on the Ringkasan dashboard now (Maulana,
  // 2026-12-15). Layout: header (title + range + CSV export),
  // chart beside balance/by-role, recent entries beside payout —
  // two balanced columns on desktop, stacked on phone. In the Hub
  // it is one subsection among peers (aks-h2, ruled top); in the
  // Writer studio Penghasilan section it is the page heading.
  const rangeOptions: { value: EarningsRange; label: string }[] = [
    { value: 7, label: t.hubEarningsRange7 },
    { value: 14, label: t.hubEarningsRange14 },
    { value: 30, label: t.hubEarningsRange30 },
    { value: 90, label: t.hubEarningsRange90 },
    { value: 365, label: t.hubEarningsRange365 },
    { value: "all", label: t.hubEarningsRangeAll },
  ];
  // Range + category are dropdowns, not chip rows (Maulana,
  // 2026-12-17: chips wrapped into a mess on phone).
  const earningsRangeToggle = (
    <select
      aria-label={t.hubEarningsRangeLabel}
      value={String(seriesRange)}
      onChange={(e) =>
        setSeriesRange(
          e.target.value === "all"
            ? "all"
            : (Number(e.target.value) as EarningsRange),
        )
      }
      className="aks-input ml-auto min-h-[44px] w-auto shrink-0 px-3 text-sm font-semibold"
    >
      {rangeOptions.map((option) => (
        <option key={String(option.value)} value={String(option.value)}>
          {option.label}
        </option>
      ))}
    </select>
  );

  const categoryLabels: Record<EarningsCategoryFilter, string> = {
    total: t.hubEarningsCategoryTotal,
    writer: t.studioRoleWriter,
    editor: t.mpTypeEditor,
    translator: t.mpTranslator,
    illustrator: t.studioRoleIllustrator,
    voice_over: t.studioRoleVoice,
    gift: t.hubEarningsCategoryGift,
    original_author: t.fanficOriginalAuthor,
    other: t.studioRoleOther,
  };
  const rangeTotalLabel =
    seriesRange === "all"
      ? t.hubEarningsRangeTotalAll
      : seriesRange === 365
        ? t.hubEarningsRangeTotalYear
        : t.hubEarningsRangeTotal.replace("{days}", String(seriesRange));

  const visiblePoints =
    series && typeof seriesRange === "number" && series.granularity !== "month"
      ? series.points.slice(-seriesRange)
      : (series?.points ?? []);
  const earningsChart = (
    <>
      {seriesError ? (
        <div>
          <ErrorBox
            message={t.hubEarningsChartError}
            onRetry={() => setReloadKey((k) => k + 1)}
          />
        </div>
      ) : series === null ? (
        <div
          aria-hidden="true"
          className="h-36 animate-pulse rounded-lg bg-ink/[0.03] dark:bg-white/5"
        />
      ) : (
        <>
          <dl className="flex flex-wrap gap-x-10 gap-y-3">
            <div>
              <dt className="aks-stat-label">
                {t.hubEarningsToday}
              </dt>
              <dd className="aks-stat-num mt-1">
                {`${formatSignedCoins(earningsTodayValue(series, categoryFilter), (n) => formatCount(n, lang))} `}
                <span className="aks-meta font-semibold">
                  {t.coins}
                </span>
              </dd>
            </div>
            <div>
              <dt className="aks-stat-label">
                {rangeTotalLabel}
              </dt>
              <dd className="aks-stat-num mt-1">
                {`${formatCount(earningsRangeTotal(series, categoryFilter), lang)} `}
                <span className="aks-meta font-semibold">
                  {t.coins}
                </span>
              </dd>
            </div>
          </dl>

          {/* Category filter dropdown. Total (default) stacks every
              category; picking one isolates that source. */}
          <div className="mt-4">
            <select
              aria-label={t.hubEarningsCategoryLabel}
              value={categoryFilter}
              onChange={(e) =>
                setCategoryFilter(e.target.value as EarningsCategoryFilter)
              }
              className="aks-input min-h-[44px] w-full px-3 text-sm font-semibold sm:w-72"
            >
              {(["total", ...EARNINGS_CATEGORIES] as EarningsCategoryFilter[]).map(
                (cat) => {
                  const value =
                    cat === "total" ? series.total : series.categoryTotals[cat];
                  return (
                    <option key={cat} value={cat}>
                      {`${categoryLabels[cat]} · ${formatCount(value, lang)} ${t.coins}`}
                    </option>
                  );
                },
              )}
            </select>
          </div>

          {(() => {
            // Diverging scale: clawback (negative) days hang
            // below the zero line instead of reading as a small
            // positive bar (audit 2026-12-24).
            const segSums = visiblePoints.map((point) => {
              const segs = earningsSegments(point, categoryFilter);
              return {
                pos: segs.filter((x) => x.coins > 0).reduce((a, x) => a + x.coins, 0),
                neg: segs.filter((x) => x.coins < 0).reduce((a, x) => a + x.coins, 0),
              };
            });
            const maxPos = Math.max(0, ...segSums.map((x) => x.pos));
            const minNeg = Math.min(0, ...segSums.map((x) => x.neg));
            const range = maxPos - minNeg || 1;
            const baselinePct = minNeg === 0 ? 0 : (-minNeg / range) * 100;
            return (
          <div
            role="img"
            aria-label={`${t.hubEarningsChartTitle} (${categoryLabels[categoryFilter]}): ${rangeTotalLabel} ${formatCount(earningsRangeTotal(series, categoryFilter), lang)} ${t.coins}, ${t.hubEarningsToday} ${formatSignedCoins(earningsTodayValue(series, categoryFilter), (n) => formatCount(n, lang))} ${t.coins}`}
            className={`relative mt-5 flex h-36 border-b aks-divider ${
              visiblePoints.length > 60 ? "gap-[2px]" : "gap-[3px]"
            }`}
          >
            {minNeg < 0 && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 border-t border-ink/25 dark:border-white/25"
                style={{ bottom: `${baselinePct}%` }}
              />
            )}
            {visiblePoints.map((point, pointIndex) => {
              const value = earningsPointValue(point, categoryFilter);
              const segments = earningsSegments(point, categoryFilter);
              const posSegs = segments.filter((seg) => seg.coins > 0);
              const negSegs = segments.filter((seg) => seg.coins < 0);
              const { pos, neg } = segSums[pointIndex];
              const dateLabel = new Date(
                `${point.date}T00:00:00`,
              ).toLocaleDateString(lang === "id" ? "id-ID" : "en-US", {
                day: "numeric",
                month: "short",
                ...(series.granularity === "month"
                  ? { year: "numeric" }
                  : {}),
              });
              const label = [
                t.hubEarningsDayCoins
                  .replace("{date}", dateLabel)
                  .replace("{coins}", formatSignedCoins(value, (n) => formatCount(n, lang))),
                ...(categoryFilter === "total"
                  ? segments.map(
                      (seg) =>
                        `${categoryLabels[seg.category]}: ${formatSignedCoins(seg.coins, (n) => formatCount(n, lang))}`,
                    )
                  : []),
              ].join("\n");
              return (
                <div
                  key={point.date}
                  title={label}
                  className="relative h-full min-w-0 flex-1"
                >
                  {pos === 0 && neg === 0 ? (
                    <div
                      className="absolute w-full rounded-t-[3px] bg-ink/10 dark:bg-white/10"
                      style={{ height: "3px", bottom: `${baselinePct}%` }}
                    />
                  ) : (
                    <>
                      {pos > 0 && (
                        <div
                          className="absolute flex w-full flex-col-reverse overflow-hidden rounded-t-[3px]"
                          style={{
                            bottom: `${baselinePct}%`,
                            height: `${Math.max(3, (pos / range) * 100)}%`,
                          }}
                        >
                          {posSegs.map((seg) => (
                            <div
                              key={seg.category}
                              style={{
                                height: `${(seg.coins / pos) * 100}%`,
                                backgroundColor:
                                  EARNINGS_CATEGORY_COLORS[seg.category],
                              }}
                            />
                          ))}
                        </div>
                      )}
                      {neg < 0 && (
                        <div
                          className="absolute flex w-full flex-col overflow-hidden rounded-b-[3px]"
                          style={{
                            bottom: `${baselinePct - Math.max(3, (-neg / range) * 100)}%`,
                            height: `${Math.max(3, (-neg / range) * 100)}%`,
                          }}
                        >
                          {negSegs.map((seg) => (
                            <div
                              key={seg.category}
                              style={{
                                height: `${(seg.coins / neg) * 100}%`,
                                backgroundColor:
                                  EARNINGS_CATEGORY_COLORS[seg.category],
                              }}
                            />
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
            );
          })()}
          <div
            aria-hidden="true"
            className="aks-meta mt-1.5 flex justify-between font-semibold tabular-nums"
          >
            {(visiblePoints.length > 1
              ? [visiblePoints[0], visiblePoints[visiblePoints.length - 1]]
              : visiblePoints.slice(0, 1)
            )
              .filter(Boolean)
              .map((point, i) => (
                <span key={`${point.date}-${i}`}>
                  {new Date(`${point.date}T00:00:00`).toLocaleDateString(
                    lang === "id" ? "id-ID" : "en-US",
                    series.granularity === "month"
                      ? { month: "short", year: "numeric" }
                      : { day: "numeric", month: "short" },
                  )}
                </span>
              ))}
          </div>
          {series.total === 0 && (
            <p className="aks-meta mt-3 max-w-2xl">
              {t.hubEarningsChartEmpty}
            </p>
          )}
        </>
      )}
    </>
  );

  // Hub earnings: universal chart only — no balance, by-role,
  // recent entries, payout card, or CSV export.
  const earningsBlock = (
        <section
          ref={earningsBlockRef}
          id="studio-earnings"
          aria-label={t.studioEarningsTitle}
          className="mt-14 scroll-mt-24 border-t aks-divider pt-8"
        >
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <h2 className="aks-h2">{t.studioEarningsTitle}</h2>
            <span className="aks-stat-label">{t.hubEarningsChartTitle}</span>
            {earningsRangeToggle}
          </div>
          <div className="mt-5 min-w-0">{earningsChart}</div>
        </section>
  );
  // --- Ringkasan dashboard blocks (Maulana, 2026-12-15) ---
  // Real data only: author stats, own novels, own contracts.
  const totals = novelTotals(novels ?? []);
  const top = topNovels(novels ?? [], 5);
  // Gate "Kontrak aktif" is the worker side only, same for every
  // creator role (Rizieq, 2026-12-24): contracts the account
  // hired others for belong to Studio Penulis Penawaran, never
  // mixed into the gate list.
  const openContracts = activeContracts(dashContracts ?? [], 6).filter(
    (c) => c.worker.id === user.id,
  );
  const openCover = (dashCoverContracts ?? []).filter(
    (c) =>
      c.illustrator.id === user.id &&
      ["active", "disputed", "delivered"].includes(c.status),
  );
  const openAudio = (dashAudiobooks ?? []).filter(
    (c) =>
      c.voiceActor.id === user.id &&
      ["active", "disputed"].includes(c.status),
  );
  const publishedBooks = (novels ?? []).filter(
    (novel) => novel.publishedChapters > 0,
  );
  const hasWorkerRole =
    activeSections.editor ||
    activeSections.translator ||
    activeSections.illustrator ||
    activeSections.voice;
  const contractStatusLabel = (status: string) =>
    status === "disputed"
      ? t.ctStatusDisputed
      : status === "delivered"
        ? t.ctStatusActive
        : t.ctStatusActive;
  const deadlineLabel = (deadlineAt: string | null) => {
    const days = deadlineDays(deadlineAt);
    if (days === null) return t.hubDashNoDeadline;
    if (days === 0) return t.hubDashDeadlineToday;
    if (days < 0)
      return t.hubDashDeadlineOverdue.replace("{days}", String(-days));
    return t.hubDashDeadlineIn.replace("{days}", String(days));
  };

  const novelPerfBlock = activeSections.writer ? (
    <section aria-label={t.hubDashNovelsTitle} className="mt-10">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h3 className="aks-h2">{t.hubDashNovelsTitle}</h3>
        <PendingLink
          href="/studio/novels"
          className="aks-link ml-auto text-sm font-semibold"
        >
          {t.studioManageNovelsTitle}
        </PendingLink>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 border-y aks-divider py-4 min-[480px]:grid-cols-3 xl:grid-cols-5">
        {[
          { label: t.hubDashReaders, value: totals.readers },
          { label: t.hubDashLikes, value: totals.likes },
          { label: t.hubDashChaptersPublished, value: totals.publishedChapters },
          { label: t.hubDashChaptersDraft, value: totals.draftChapters },
          { label: t.hubDashNovelEarnings, value: totals.earningsCoins },
        ].map((stat) => (
          <div key={stat.label} className="min-w-0">
            <dt className="aks-stat-label">{stat.label}</dt>
            <dd className="aks-stat-num mt-1 tabular-nums">
              {formatCount(stat.value, lang)}
            </dd>
          </div>
        ))}
      </dl>
      {novels === null ? (
        <LoadingCards count={2} />
      ) : top.length === 0 ? (
        <p className="aks-empty mt-4 py-5">
          <span className="aks-empty-title">{t.hubDashNoNovels}</span>
        </p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="aks-table [&_td:first-child]:pl-0 [&_td:last-child]:pr-5 [&_th:last-child]:pr-5">
            <thead>
              <tr>
                <th className="text-left">{t.hubDashNovelsTitle}</th>
                <th className="text-right">{t.hubDashReaders}</th>
                <th className="hidden text-right min-[480px]:table-cell">{t.hubDashLikes}</th>
                <th className="hidden text-right sm:table-cell">{t.hubDashRating}</th>
                <th className="text-right">{t.chapters}</th>
              </tr>
            </thead>
            <tbody>
              {top.map((novel) => (
                <tr key={novel.id}>
                  <td className="min-w-0">
                    <PendingLink
                      href={`/studio/novels/${novel.slug}`}
                      className="aks-link font-semibold"
                    >
                      {novel.title}
                    </PendingLink>
                  </td>
                  <td className="text-right tabular-nums">{formatCount(novel.readsCount, lang)}</td>
                  <td className="hidden text-right tabular-nums min-[480px]:table-cell">{formatCount(novel.likesCount, lang)}</td>
                  <td className="hidden text-right tabular-nums sm:table-cell">
                    {novel.likeRating !== null
                      ? novel.likeRating.toFixed(1)
                      : t.hubDashNoRating}
                  </td>
                  <td className="text-right tabular-nums">
                    {formatCount(novel.publishedChapters, lang)}
                    {novel.draftChapters > 0
                      ? ` (+${formatCount(novel.draftChapters, lang)})`
                      : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  ) : null;

  // Creator gateway A+B+C (Rizieq, 2026-12-20): greeting, month
  // earnings card + Tarik, continue writing, active role boxes
  // only + Peran lain + Pekerjaan (writer-only = 3 boxes),
  // attention blocks only with real content, earnings chart.
  // Desktop sidebar left; phone 2-column cards.
  const penName = user.penName?.trim() || user.displayName;
  const roleStat = (role: HubRole): string | null => {
    if (!role.active) return null;
    if (role.section === "writer") {
      return s2("hubWorksCount", "{count} karya", "{count} works", {
        count: formatCount(novels?.length ?? 0, lang),
      });
    }
    const queue =
      queues !== null && queues !== "error" ? queues[role.section] : null;
    // Same stat line on every role card, zero included, so the
    // Masuk Studio boxes never differ by role.
    return s2(
      "hubContractsRunning",
      "{count} kontrak jalan",
      "{count} running contracts",
      { count: formatCount(queue?.open ?? 0, lang) },
    );
  };
  // Gate badges use the same pending/my-turn semantics as the
  // Studio Penulis badge: Pekerjaan = job bids awaiting the
  // author (editor/translator + cover + audio), fanfic block =
  // offers that are the author's turn.
  const offerCounts = countWriterOffers({
    fanfic: [],
    marketJobs: incomingJobs,
    coverJobs: coverOfferJobs,
    audioJobs: audioOfferJobs,
  });
  const incomingBidCount = offerCounts.jobs;
  // Gate isi sama semua role (Rizieq, 2026-12-24): Halo,
  // penghasilan bulan ini, Masuk Studio, Kontrak aktif,
  // Penghasilan grafik. Penulis: Kontrak aktif diganti Buku
  // yang terbit. No role-specific extra blocks on the gate;
  // lamaran/fanfic/jadwal live in their own studios.
  const gateSections: ReactNode[] = [];
  if (hasWorkerRole) {
    const contractsSection = (
      <section
        key="contracts"
        aria-label={t.hubDashContractsTitle}
        className="min-w-0"
      >
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h2 className="aks-h2">{t.hubDashContractsTitle}</h2>
          <PendingLink
            href="/contracts"
            className="aks-link ml-auto text-sm font-semibold"
          >
            {t.hubDashViewAllContracts}
          </PendingLink>
        </div>
        <ul className="mt-3 divide-y divide-ink/10 border-y aks-divider dark:divide-white/[0.07]">
          {openContracts.slice(0, 4).map((contract) => (
            <li key={contract.id}>
              <PendingLink
                href={`/contracts/${contract.id}`}
                className="flex min-h-[52px] items-center gap-x-3 py-2.5 pl-1 pr-3 transition hover:bg-ice-soft/40 dark:hover:bg-white/[0.04]"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-ink/90 dark:text-white/90">
                    {contract.novel.title}
                  </span>
                  <span className="aks-meta block truncate">
                    {contract.type === "editor"
                      ? t.mpTypeEditor
                      : t.mpTranslator}
                    {" · "}
                    {t.hubDashAsWorker}
                  </span>
                </span>
                <span
                  className={`shrink-0 text-sm font-semibold tabular-nums ${
                    (deadlineDays(contract.deadlineAt) ?? 1) < 0
                      ? "text-danger dark:text-danger-bright"
                      : "text-ink/70 dark:text-white/70"
                  }`}
                >
                  {deadlineLabel(contract.deadlineAt)}
                </span>
              </PendingLink>
            </li>
          ))}
          {openCover.slice(0, 2).map((contract) => (
            <li key={contract.id}>
              <PendingLink
                href={creatorHrefForHost("/studio/illustrator")}
                className="flex min-h-[52px] items-center gap-x-3 py-2.5 pl-1 pr-3 transition hover:bg-ice-soft/40 dark:hover:bg-white/[0.04]"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-ink/90 dark:text-white/90">
                    {contract.novel.title}
                  </span>
                  <span className="aks-meta block truncate">
                    {t.hubDashCoverContract}
                  </span>
                </span>
                <span className="aks-badge shrink-0">
                  {contractStatusLabel(contract.status)}
                </span>
              </PendingLink>
            </li>
          ))}
          {openAudio.slice(0, 2).map((project) => (
            <li key={project.id}>
              <PendingLink
                href={creatorHrefForHost("/studio/voice")}
                className="flex min-h-[52px] items-center gap-x-3 py-2.5 pl-1 pr-3 transition hover:bg-ice-soft/40 dark:hover:bg-white/[0.04]"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-ink/90 dark:text-white/90">
                    {project.novel.title}
                  </span>
                  <span className="aks-meta block truncate">
                    {t.hubDashAudiobook}
                    {" · "}
                    {`${formatCount(project.deliveredChapters, lang)}/${formatCount(project.chaptersCount, lang)} ${t.chapters}`}
                  </span>
                </span>
                <span className="aks-badge shrink-0">
                  {contractStatusLabel(project.status)}
                </span>
              </PendingLink>
            </li>
          ))}
        </ul>
        {openContracts.length + openCover.length + openAudio.length ===
          0 && (
          <p className="aks-empty mt-3 py-5">
            <span className="aks-empty-title">
              {t.hubDashNoContracts}
            </span>
          </p>
        )}
      </section>
    );
    gateSections.push(contractsSection);
  }
  if (activeSections.writer) {
    gateSections.push(
    <section
      key="published-books"
      aria-label={s2("hubPublishedBooks", "Buku yang terbit", "Published books")}
      className="min-w-0"
    >
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h2 className="aks-h2">
          {s2("hubPublishedBooks", "Buku yang terbit", "Published books")}
        </h2>
        <PendingLink
          href={creatorHrefForHost("/studio/writer?tab=works")}
          className="aks-link ml-auto text-sm font-semibold"
        >
          {s2("hubViewAllBooks", "Lihat semua karya", "View all works")}
        </PendingLink>
      </div>
      {publishedBooks.length === 0 ? (
        <p className="aks-empty mt-3 py-5">
          <span className="aks-empty-title">
            {s2(
              "hubNoPublishedBooks",
              "Belum ada buku yang terbit.",
              "No published books yet.",
            )}
          </span>
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-ink/10 border-y aks-divider dark:divide-white/[0.07]">
          {publishedBooks.slice(0, 4).map((novel) => (
            <li key={novel.id}>
              <PendingLink
                href={creatorHrefForHost(`/studio/novels/${novel.slug}`)}
                className="flex min-h-[52px] items-center gap-x-3 py-2.5 pl-1 pr-3 transition hover:bg-ice-soft/40 dark:hover:bg-white/[0.04]"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-ink/90 dark:text-white/90">
                    {novel.title}
                  </span>
                  <span className="aks-meta block truncate">
                    {s2(
                      "hubChaptersPublished",
                      "{count} bab terbit",
                      "{count} published chapters",
                      {
                        count: formatCount(novel.publishedChapters, lang),
                      },
                    )}
                  </span>
                </span>
                <span className="shrink-0 text-sm font-semibold tabular-nums text-ink/70 dark:text-white/70">
                  {`${formatCount(novel.readsCount, lang)} ${t.hubDashReaders.toLowerCase()}`}
                </span>
              </PendingLink>
            </li>
          ))}
        </ul>
      )}
    </section>
    );
  }

  const activeRoles = hubRoles.filter((role) => role.active);
  const inactiveRoles = hubRoles.filter((role) => !role.active);
  // Turned away from a role studio by the AppShell gate: say so
  // here, with the activation path, instead of silently landing
  // on the gateway (audit 2026-12-24).
  const gateRoleInfo = gateRole
    ? hubRoles.find((role) => role.section === gateRole && !role.active)
    : undefined;
  const gateNotice = gateRoleInfo ? (
    <div
      role="status"
      className="mt-6 rounded-2xl border border-ice/30 bg-ice-soft px-4 py-3.5 dark:bg-ice/15 sm:px-5"
    >
      <p className="text-sm font-semibold leading-6 text-ice-deep dark:text-ice-bright">
        {s2(
          "hubGateNotice",
          "Studio {role} terbuka setelah peran {role} aktif di akunmu. {hint}",
          "The {role} Studio opens once the {role} role is active on your account. {hint}",
          { role: gateRoleInfo.title, hint: gateRoleInfo.activateHint },
        )}
      </p>
      <PendingLink
        href={creatorHrefForHost(studioActivationHref(gateRoleInfo.section))}
        className="aks-btn-primary mt-3 min-h-[44px] px-5"
      >
        {s2("hubGateActivate", "Aktifkan Peran {role}", "Activate the {role} Role", {
          role: gateRoleInfo.title,
        })}
      </PendingLink>
    </div>
  ) : null;
  // No creator role yet (reader, or a creator account that has
  // not started): the gateway explains the creator path and how
  // each role activates — no earnings card, Tarik, or dashboard
  // pretending the roles are already theirs.
  const showGatewayExplanation =
    !isWriterStudio && capabilitiesLoaded && activeRoles.length === 0;
  const gatewayExplanation = (
    <div className="mx-auto w-full max-w-3xl">
      <header className="mt-6 sm:mt-8 lg:mt-10">
        <h1 className="aks-page-title break-words">
          {s2("hubGreeting", "Halo, {name}", "Hi, {name}", { name: penName })}
        </h1>
        <h2 className="aks-h2 mt-6">{t.hubCreatorPathTitle}</h2>
        <p className="aks-meta mt-2 max-w-2xl leading-6">
          {t.hubCreatorPathBody}
        </p>
      </header>
      {gateNotice}
      <ul className="mt-8 divide-y divide-ink/10 border-y aks-divider dark:divide-white/[0.07]">
        {hubRoles.map((role) => (
          <li key={role.section}>
            <PendingLink
              href={creatorHrefForHost(studioActivationHref(role.section))}
              aria-label={`${role.title}: ${role.activateHint}`}
              className="flex min-h-[64px] items-center gap-3.5 px-1 py-3.5 transition hover:bg-ice-soft/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ice/60 dark:hover:bg-white/[0.04]"
            >
              <span aria-hidden="true" className="shrink-0 text-ice-deep dark:text-ice-bright">
                <HubRoleIcon section={role.section} className="h-7 w-7 shrink-0" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-bold text-ink dark:text-white">
                  {role.title}
                </span>
                <span className="aks-meta mt-0.5 block leading-5">
                  {role.description} {role.activateHint}
                </span>
              </span>
              <span aria-hidden="true" className="shrink-0 text-ink/40 dark:text-white/40">
                ›
              </span>
            </PendingLink>
          </li>
        ))}
      </ul>
      <p className="aks-meta mt-5 leading-6">
        {s2(
          "hubGatewayJobsHint",
          "Peran Editor, Translator, Ilustrator, dan Voice Over juga aktif setelah tawaran pertamamu di Pekerjaan.",
          "Editor, Translator, Illustrator, and Voice Over roles also activate after your first bid in Jobs.",
        )}{" "}
        <PendingLink
          href={creatorHrefForHost("/jobs")}
          className="aks-link font-semibold"
        >
          {t.navMarketplace}
        </PendingLink>
      </p>
    </div>
  );
  const sidebarLinkClass = `flex min-h-[44px] items-center rounded-full py-2 text-sm font-semibold text-ink/70 transition hover:bg-ice-soft/60 hover:text-ink active:scale-[0.99] dark:text-white/70 dark:hover:bg-white/[0.06] dark:hover:text-white ${
    hubSidebarOpen ? "gap-3 px-4" : "justify-center px-0"
  }`;
  const summaryContent = (
    <div className="lg:grid lg:grid-cols-[auto_minmax(0,1fr)] lg:items-start lg:gap-8">
      {/* Desktop sidebar accordion: only destinations the cards
          do not already own (Kontrak, Penghasilan) — role doors,
          Pekerjaan, and Tarik live in the cards/earnings card,
          never duplicated here (audit 2026-12-24 triple nav). */}
      <aside
        ref={hubSidebarRef}
        className={`sticky top-24 mt-10 hidden shrink-0 lg:block motion-safe:transition-[width] motion-safe:duration-[380ms] motion-safe:ease-[cubic-bezier(0.32,0.72,0,1)] ${
          hubSidebarOpen ? "w-[240px]" : "w-[68px]"
        }`}
      >
        <nav
          aria-label={t.navStudio}
          aria-expanded={hubSidebarOpen}
          className="flex flex-col gap-1 rounded-[28px] border border-ink/10 bg-white/80 p-2.5 shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-graphite/80"
        >
          {/* Current page marker, not a dead button (audit
              2026-12-24): expanded it is a plain active label;
              collapsed it is the expand control. */}
          {hubSidebarOpen ? (
            <div
              aria-current="page"
              className="flex min-h-[44px] w-full items-center gap-3 rounded-full bg-ice-soft px-4 py-2 text-left text-sm font-bold text-ice-deep ring-1 ring-inset ring-ice-calm/25 dark:bg-ice/15 dark:text-ice-bright dark:ring-ice/30"
            >
              <HubRoleIcon section="studio" className="h-5 w-5 shrink-0" />
              <span className="aks-panel-in min-w-0 truncate">{t.navStudio}</span>
            </div>
          ) : (
            <button
              type="button"
              aria-current="page"
              aria-expanded={false}
              aria-label={t.navStudio}
              title={t.navStudio}
              onClick={() => setHubSidebarOpen(true)}
              className="flex min-h-[44px] w-full items-center justify-center rounded-full bg-ice-soft py-2 text-sm font-bold text-ice-deep ring-1 ring-inset ring-ice-calm/25 transition active:scale-[0.99] dark:bg-ice/15 dark:text-ice-bright dark:ring-ice/30"
            >
              <HubRoleIcon section="studio" className="h-5 w-5 shrink-0" />
            </button>
          )}
          <PendingLink
            href="/contracts"
            aria-label={t.hubDashContractsTitle}
            title={t.hubDashContractsTitle}
            onClick={() => setHubSidebarOpen(true)}
            className={sidebarLinkClass}
          >
            <HubRoleIcon section="contracts" className="h-5 w-5 shrink-0" />
            {hubSidebarOpen && (
              <span className="aks-panel-in min-w-0 truncate">
                {t.hubDashContractsTitle}
              </span>
            )}
          </PendingLink>
          <button
            type="button"
            aria-label={t.studioEarningsTitle}
            title={t.studioEarningsTitle}
            onClick={() => {
              setHubSidebarOpen(true);
              scrollToEarnings();
            }}
            className={`${sidebarLinkClass} w-full ${hubSidebarOpen ? "text-left" : ""}`}
          >
            <HubRoleIcon section="earnings" className="h-5 w-5 shrink-0" />
            {hubSidebarOpen && (
              <span className="aks-panel-in min-w-0 truncate">
                {t.studioEarningsTitle}
              </span>
            )}
          </button>
        </nav>
      </aside>

      <div className="min-w-0">
        {/* A: greeting */}
        <header className="mt-6 sm:mt-8 lg:mt-10">
          <h1 className="aks-page-title break-words">
            {s2("hubGreeting", "Halo, {name}", "Hi, {name}", { name: penName })}
          </h1>
          <p className="aks-meta mt-2">
            {s2(
              "hubGreetingSub",
              "Mau lanjut berkarya apa hari ini?",
              "What would you like to work on today?",
            )}
          </p>
        </header>
        {gateNotice}

        <div className="mt-8">
          {/* A: month earnings card — flat ice (light) / graphite
              (dark), no navy + blur blob reading as a gradient
              (audit 2026-12-24). */}
          <section
            aria-label={s2("hubEarningsThisMonth", "Penghasilan bulan ini", "Earnings this month")}
            className="relative overflow-hidden rounded-[20px] border border-ice-calm/30 bg-ice-soft p-5 text-ink dark:border-white/10 dark:bg-graphite-surface dark:text-white sm:p-6"
          >
            <div className="relative flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-ice-deep dark:text-ice-bright">
                  {s2("hubEarningsThisMonth", "Penghasilan bulan ini", "Earnings this month")}
                </p>
                <p className="mt-1 text-[32px] font-extrabold leading-none tabular-nums">
                  {monthEarnings === null
                    ? "…"
                    : formatCount(monthEarnings, lang)}
                  <span className="ml-2 text-base font-semibold text-ink/60 dark:text-white/75">
                    {t.coins}
                  </span>
                </p>
                {/* Beside Tarik only the withdrawable earned
                    balance; the total coin balance is labeled
                    separately so it never reads as withdrawable
                    (audit 2026-12-24). On fetch failure no
                    withdrawable number is invented. */}
                {withdrawable !== "error" && (
                  <p className="mt-2.5 text-[13px] text-ink/70 dark:text-white/75">
                    {t["payout.available"]}{" "}
                    <b className="text-ink dark:text-white">
                      {withdrawable === null
                        ? "…"
                        : `${formatCount(withdrawable, lang)} ${t.coins}`}
                    </b>
                  </p>
                )}
                <p className="mt-1 text-[13px] text-ink/60 dark:text-white/60">
                  {s2("hubTotalBalance", "Saldo total", "Total balance")}{" "}
                  <b className="text-ink/85 dark:text-white/85">
                    {balance === null
                      ? "…"
                      : `${formatCount(balance, lang)} ${t.coins}`}
                  </b>
                </p>
              </div>
              <PendingLink
                href="/coins?section=payout"
                className="aks-btn-primary min-h-[44px] shrink-0 px-5"
              >
                {s2("hubWithdraw", "Tarik", "Withdraw")}
              </PendingLink>
            </div>
          </section>

        </div>

        {/* A: active role boxes only + Peran lain + Pekerjaan.
            Writer-only = exactly 3 boxes. */}
        <section aria-label={t.studioRolesTitle} className="mt-12">
          <h2 className="aks-h2">{t.studioRolesTitle}</h2>
          <ul className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-5">
            {activeRoles.map((role) => {
              const queue =
                role.section !== "writer" &&
                queues !== null &&
                queues !== "error"
                  ? queues[role.section]
                  : null;
              const stat =
                role.section === "writer"
                  ? `${s2("hubWorksCount", "{count} karya", "{count} works", {
                      count: formatCount(novels?.length ?? 0, lang),
                    })} · ${s2("hubChaptersPublished", "{count} bab terbit", "{count} published chapters", {
                      count: formatCount(chaptersPublished, lang),
                    })}`
                  : roleStat(role);
              return (
                <li key={role.section} className="min-w-0">
                  <PendingLink
                    href={creatorHrefForHost(role.studioHref)}
                    aria-label={role.openLabel}
                    className="aks-card relative flex aspect-[16/10] min-w-0 flex-col items-center justify-center gap-2 border-2 border-ice-calm px-4 py-4 text-center transition hover:bg-ice-soft/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ice/60 dark:border-ice dark:hover:bg-white/[0.04]"
                  >
                    {queue && queue.open > 0 && (
                      <span className="aks-badge absolute right-2.5 top-2.5 tabular-nums">
                        {formatCount(queue.open, lang)}
                      </span>
                    )}
                    <span aria-hidden="true" className="text-ice-deep dark:text-ice-bright">
                      <HubRoleIcon
                        section={role.section}
                        className="h-8 w-8 shrink-0"
                      />
                    </span>
                    <span className="w-full min-w-0">
                      <span className="aks-h3 block truncate leading-tight">
                        {role.title}
                      </span>
                      {stat && (
                        <span className="aks-meta mt-1 block truncate">{stat}</span>
                      )}
                    </span>
                  </PendingLink>
                </li>
              );
            })}
            {inactiveRoles.length > 0 && (
              <li className="min-w-0">
                <button
                  type="button"
                  aria-expanded={showOtherRoles}
                  onClick={() => setShowOtherRoles((v) => !v)}
                  className="flex aspect-[16/10] w-full min-w-0 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-ink/25 px-4 py-4 text-center text-ink/60 transition hover:border-ice-calm hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ice/60 dark:border-white/25 dark:text-white/60 dark:hover:text-white"
                >
                  <span aria-hidden="true" className="text-[28px] font-light leading-none">
                    +
                  </span>
                  <span className="w-full min-w-0">
                    <span className="aks-h3 block truncate leading-tight">
                      {s2("hubOtherRoles", "Peran lain", "Other roles")}
                    </span>
                    <span className="aks-meta mt-1 block truncate">
                      {inactiveRoles.map((role) => role.title).join(", ")}
                    </span>
                  </span>
                </button>
              </li>
            )}
            <li className="min-w-0">
              <PendingLink
                href={creatorHrefForHost("/jobs")}
                aria-label={t.navMarketplace}
                className="aks-card relative flex aspect-[16/10] min-w-0 flex-col items-center justify-center gap-2 px-4 py-4 text-center transition hover:border-ice-calm/70 hover:bg-ice-soft/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ice/60 dark:hover:bg-white/[0.04]"
              >
                {incomingBidCount > 0 && (
                  <span className="aks-badge absolute right-2.5 top-2.5 tabular-nums">
                    {formatCount(incomingBidCount, lang)}
                  </span>
                )}
                <span aria-hidden="true" className="text-ice-deep dark:text-ice-bright">
                  <HubRoleIcon section="marketplace" className="h-8 w-8 shrink-0" />
                </span>
                <span className="w-full min-w-0">
                  <span className="aks-h3 block truncate leading-tight">
                    {t.navMarketplace}
                  </span>
                  <span className="aks-meta mt-1 block truncate">
                    {incomingBidCount > 0
                      ? s2("hubApplicationsCount", "{count} lamaran", "{count} applications", {
                          count: formatCount(incomingBidCount, lang),
                        })
                      : openJobsCount !== null
                        ? s2("hubOpenJobs", "{count} lowongan terbuka", "{count} open jobs", {
                            count: formatCount(openJobsCount, lang),
                          })
                        : s2("hubJobsSub", "Lowongan kreator", "Creator jobs")}
                  </span>
                </span>
              </PendingLink>
            </li>
          </ul>

          {showOtherRoles && inactiveRoles.length > 0 && (
            <ul className="aks-fade-in mt-3 grid gap-2 sm:grid-cols-2">
              {inactiveRoles.map((role) => (
                <li key={role.section} className="min-w-0">
                  <PendingLink
                    href={creatorHrefForHost(studioActivationHref(role.section))}
                    aria-label={`${role.title}: ${role.activateHint}`}
                    className="aks-card flex min-h-[56px] items-center gap-3 px-4 py-3 transition hover:border-ice-calm/70 hover:bg-ice-soft/40 dark:hover:bg-white/[0.04]"
                  >
                    <span aria-hidden="true" className="text-ink/45 dark:text-white/45">
                      <HubRoleIcon section={role.section} className="h-6 w-6 shrink-0" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-bold">{role.title}</span>
                      <span className="aks-meta block truncate">{role.activateHint}</span>
                    </span>
                    <span aria-hidden="true" className="shrink-0 text-ink/40 dark:text-white/40">
                      ›
                    </span>
                  </PendingLink>
                </li>
              ))}
            </ul>
          )}
        </section>

        {gateOffersError && (
          <p
            role="alert"
            className="aks-meta mt-10 font-semibold text-danger dark:text-danger-bright"
          >
            {`${s2(
              "hubOffersLoadError",
              "Sebagian tawaran gagal dimuat, jadi jumlahnya mungkin belum lengkap.",
              "Some offers failed to load, so the counts may be incomplete.",
            )} `}
            <button
              type="button"
              onClick={() => setReloadKey((k) => k + 1)}
              className="aks-link font-semibold"
            >
              {t.wr2Retry}
            </button>
          </p>
        )}
        {gateSections.length > 0 && (
          <div className="mt-14 grid items-start gap-x-12 gap-y-12 xl:grid-cols-2">
            {gateSections}
          </div>
        )}

        {earningsBlock}
      </div>
    </div>
  );

  const importModal = hasNovels ? (
    <>
      {importOpen && (novels?.length ?? 0) > 1 && (
        <div className="fixed inset-x-0 top-3 z-[90] mx-auto w-fit max-w-[92vw] rounded-lg bg-white px-4 py-2 shadow-card ring-1 ring-ink/10 dark:bg-graphite-surface dark:ring-white/15">
          <label className="aks-h3 flex items-center gap-2">
            {s2("importInto", "Impor ke novel", "Import into novel")}
            <select
              value={importSlug}
              onChange={(e) => setImportSlug(e.target.value)}
              className={`${filterSelectClass} !mt-0 !w-auto max-w-[220px] truncate text-sm`}
            >
              {(novels ?? []).map((novel) => (
                <option key={novel.id} value={novel.slug}>
                  {novel.title}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      <ImportManuscriptModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onConfirmImport={handleImport}
        novelTitle={importNovel?.title}
        busy={importBusy}
      />
    </>
  ) : null;

  if (isWriterStudio) {
    return (
      <>
        {notice && (
          <p
            role="status"
            className="aks-fade-in mx-auto mt-4 w-full max-w-[880px] rounded-full border border-ice/40 bg-ice-soft px-4 py-2.5 text-center text-sm font-semibold text-ice-deep dark:bg-ice/10 dark:text-ice-bright lg:max-w-[1200px]"
          >
            {notice}
          </p>
        )}
        {novels === null ? (
          <div className={studioPageClass}>
            <LoadingCards />
          </div>
        ) : (
          <WriterStudio
            title={pageTitle}
            novels={novels}
            continueHref={
              continueTarget && continueTarget.chapter !== null
                ? `/studio/write/${continueTarget.novel.slug}/${continueTarget.chapter}`
                : null
            }
            location={writerLoc}
            onNavigate={navigateWriter}
            onNovelsChanged={() => setReloadKey((k) => k + 1)}
            onImport={() => setImportOpen(true)}
            blocks={{
              performance: novelPerfBlock ?? (
                <p className="aks-empty mt-8">
                  <span className="aks-empty-title">{t.hubDashNoNovels}</span>
                </p>
              ),
            }}
          />
        )}
        {importModal}
      </>
    );
  }

  // Hub: creator gateway (greeting, role doors, attention,
  // earnings chart) — Rizieq, 2026-12-19. Without any active
  // creator role it is the explanation gateway instead (audit
  // 2026-12-24); while capabilities are still loading and no
  // role is proven yet, hold the loading state rather than
  // flashing the explanation at a real creator.
  return (
    <div className={studioPageClass}>
      {novels === null || (!capabilitiesLoaded && activeRoles.length === 0) ? (
        <>
          <StudioHeader title={pageTitle} />
          <div className="mt-6">
            <LoadingCards />
          </div>
        </>
      ) : showGatewayExplanation ? (
        gatewayExplanation
      ) : (
        summaryContent
      )}
    </div>
  );
}
