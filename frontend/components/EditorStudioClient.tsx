"use client";

// Editor Studio (Maulana, 2026-12-13): dashboard from
// GET /author/editor-dashboard — contract books (editor + translator,
// translator book = translated novel), chapters awaiting review,
// pending suggestion counts, proposal stats, earnings + forecast,
// contract terms, deadline queue, review progress. Per selected book:
// consistency/dialogue/readability checkers, style guide (private
// notes document titled "Style Guide" with JSON body; editors are
// read-only on documents server-side, so their edits fall back to
// localStorage — labelled honestly), review checklist (local),
// manuscript search, personal dictionary (local), and a local-only
// portfolio / sample-edit section (no backend profile endpoint).
// Editor chapters open the writer's editor room as a guest
// (/studio/write/<slug>/<number>): read + stabilo + comment +
// per-sentence suggestions, never direct edit. Translator keeps
// the SuggestionModePanel overlay on the translated novel.

import { PendingLink } from "./PendingLink";
import { useRouter } from "next/navigation";
import { useStudioHost } from "@/components/useStudioHost";
import { SkeletonLines } from "@/components/LogoLoader";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ApiError, fetchChapterContent, fetchMyAchievements, fetchNotifications } from "@/lib/api";
import type { MyAchievements } from "@/lib/achievements";
import {
  EMPTY_JOB_STATS,
  buildQueue,
  fetchEditorQueue,
  guestRoomEntryChapter,
  jobAcceptanceRate,
  scopedQueueChapters,
  sumJobTotals,
  type EditorQueueData,
  type QueueBook,
  type QueueChapter,
} from "@/lib/editorQueue";
import {
  fetchJob,
  fetchJobs,
  fetchTermbase,
  fetchTranslationSource,
  type Bid,
  type Job,
  type TermbaseEntry,
} from "@/lib/marketplace";
import { EditorQueue } from "./EditorQueue";
import { EditorWorkspace } from "./EditorWorkspace";
import { TranslatorWorkbench } from "./TranslatorWorkbench";
import { CreateAdaptationPanel } from "./AdaptationUi";

type EditorDashboard = EditorQueueData;
type EditorDashboardBook = QueueBook;
type EditorDashboardChapter = QueueChapter;
import { useAuth } from "@/lib/auth";
import { humanizeKey } from "@/lib/apiShape";
import { formatCount, formatDecimal, useI18n } from "@/lib/i18n";
import {
  createDocument,
  fetchBible,
  fetchDocument,
  fetchEarningsBreakdown,
  fetchEarningsSeries,
  type EarningsSeries,
  fetchDocuments,
  fetchStudioChapter,
  fetchStudioChapters,
  patchDocument,
  type BibleEntry,
} from "@/lib/studio";
import {
  REVIEW_CATEGORIES,
  REVIEW_CATEGORY_LABELS,
  checkConsistency,
  checkDialoguePunctuationChapters,
  createReviewChecklist,
  readabilityForChapters,
  reviewCompletion,
  setReviewItemNote,
  toggleReviewItem,
  type ReviewChecklist,
} from "@/lib/editorChecks";
import {
  addDictionaryWords,
  findUnknownWords,
  forecastEarnings,
  normalizePersonalDictionary,
  removeDictionaryWords,
  reviewProgress,
  searchManuscript,
  type PersonalDictionary,
} from "@/lib/editorEase";
import {
  checkSpellingChoices,
  createStyleGuide,
  mergeGlossaryFromKata,
  parseStyleGuide,
  serializeStyleGuide,
  styleGuideConsistencyInputs,
  upsertCharacterVoice,
  upsertSpellingChoice,
  type StyleGuide,
} from "@/lib/styleGuide";
import {
  ErrorBox,
  LoginPrompt,
  StatusBadge,
  contractStatusLabel,
  contractStatusTone,
  jobStatusLabel,
  jobStatusTone,
  languageName,
  marketplaceErrorMessage,
} from "./MarketplaceUi";
import { withdrawJobBid } from "@/lib/roleWorkflows";
import { useConfirm } from "./ConfirmDialog";
import { ghostButtonClass } from "./MarketplaceUi";
import {
  EmptyState,
  LoadingCards,
  StudioSection,
  formatDate,
  inputClass,
  labelClass,
  primaryButtonClass,
  secondaryButtonClass,
  studioErrorMessage,
  studioPageClass,
} from "./StudioUi";
import { SuggestionModePanel } from "./SuggestionModePanel";
import type { ContractStatus } from "@/lib/marketplace";
import { mirrorStudioTool, syncStudioTool } from "@/lib/studioToolsSync";
import {
  EditorRolePanel,
  TranslatorRolePanel,
} from "./StudioRolePanels";
import { ManuscriptCheck } from "./ManuscriptCheck";
import { PayoutLinkCard } from "./PayoutPanel";
import {
  resolveStudioSection,
  type StudioSectionKey,
} from "@/lib/studioShell";
import { TermbaseManager } from "./TermbaseManager";
import { CreatorBars, CreatorHomeSections } from "./CreatorStudioFrame";
import { StudioContinueCard } from "./StudioContinueCard";
import { STUDIO_NAV_ICONS, StudioFloatingNav } from "./StudioFloatingNav";

interface ChapterBody {
  id: string;
  number: number;
  title: string;
  body: string;
}

function readLocal<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeLocal(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage unavailable — the feature just won't persist.
  }
}

const MAX_BODY_CHAPTERS = 40;


type EditorTopTab = "home" | "work" | "stats" | "offers";


/** Headline tengah persis Studio Penulis (tanpa header besar +
 *  tombol rame di kanan). */
function EditorStudioHeadline({ title, translator }: { title: string; translator?: boolean }) {
  return (
    <h1 className="flex items-center justify-center gap-2.5 text-center font-reader text-[30px] font-bold leading-tight text-ink dark:text-white sm:text-[34px] lg:justify-start lg:text-left">
      <span className="text-ice-calm dark:text-ice" aria-hidden="true">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-8 w-8"
        >
          {translator ? (
            <path d="m5 8 6 6M4 14l6-6 2-3M2 5h12M7 2h1M22 22l-5-10-5 10M14 18h6" />
          ) : (
            <>
              <path d="m9 11-6 6v3h9l3-3" />
              <path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4" />
            </>
          )}
        </svg>
      </span>
      {title}
    </h1>
  );
}

/**
 * Kerangka Studio Editor + Penerjemah = kerangka Studio
 * Penulis (Rizieq, 2026-12-21/23): PC sidebar accordion blur
 * melayang (+ paling atas terpisah, klik luar jadi ikon only),
 * HP floating pill Beranda|Pekerjaan|+|Statistik|Penawaran
 * ikon only label tab aktif hide/show scroll. + = Terima Job
 * Baru. Section lama tetap hidup di balik tab itu.
 */
function EditorStudioFrame({
  title,
  translator,
  topTab,
  onTopTab,
  belowTabs,
  offersBadge,
  children,
}: {
  title: string;
  translator?: boolean;
  topTab: EditorTopTab;
  onTopTab: (tab: EditorTopTab) => void;
  belowTabs?: ReactNode;
  offersBadge?: number;
  children: ReactNode;
}) {
  const { t, lang } = useI18n();
  return (
    <div className="mx-auto w-full max-w-[880px] min-w-0 px-4 pb-28 pt-6 sm:px-6 sm:pt-8 lg:grid lg:max-w-none lg:grid-cols-[auto_minmax(0,1fr)] lg:items-start lg:gap-8 lg:px-0 lg:pb-16 lg:pt-10">
      <StudioFloatingNav
        label={title}
        centerLabel={lang === "id" ? "Terima Job Baru" : "Take a New Job"}
        centerHref={translator ? "/marketplace?type=translation" : "/marketplace?type=editor"}
        left={[
          { key: "home", label: lang === "id" ? "Antrean" : "Queue", icon: STUDIO_NAV_ICONS.queue, active: topTab === "home", onClick: () => onTopTab("home") },
          { key: "work", label: lang === "id" ? "Ruang Kerja" : "Workspace", icon: STUDIO_NAV_ICONS.edit, active: topTab === "work", onClick: () => onTopTab("work") },
        ]}
        right={[
          { key: "stats", label: t.wr2TabStats, icon: STUDIO_NAV_ICONS.chart, active: topTab === "stats", onClick: () => onTopTab("stats") },
          { key: "offers", label: lang === "id" ? "Penawaran" : "Offers", icon: STUDIO_NAV_ICONS.offers, active: topTab === "offers", badge: offersBadge, onClick: () => onTopTab("offers") },
        ]}
      />
      <div className="min-w-0">
        <EditorStudioHeadline title={title} translator={translator} />
        {belowTabs}
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}

export function EditorStudioClient({
  roleFilter = "all",
}: {
  roleFilter?: "all" | "editor" | "translator";
}) {
  const { t, lang } = useI18n();
  const confirm = useConfirm();
  const router = useRouter();
  const { href: localizedHref } = useStudioHost();
  const { user, loading: authLoading } = useAuth();
  const L = useCallback(
    (id: string, en: string) => (lang === "id" ? id : en),
    [lang],
  );
  const role = roleFilter === "translator" ? "translator" : "editor";

  const [dashboard, setDashboard] = useState<EditorDashboard | null>(null);
  const [achievements, setAchievements] = useState<MyAchievements | null>(null);
  const [roleEarnings, setRoleEarnings] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedContract, setSelectedContract] = useState<string | null>(null);
  const [bodies, setBodies] = useState<ChapterBody[]>([]);
  const [bodiesState, setBodiesState] = useState<
    "idle" | "loading" | "ready" | "partial"
  >("idle");
  const [bible, setBible] = useState<BibleEntry[]>([]);
  const [scheduledAt, setScheduledAt] = useState<Record<string, string | null>>({});
  const [openChapter, setOpenChapter] = useState<{
    book: EditorDashboardBook;
    chapter: EditorDashboardChapter;
    body: string;
  } | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Canonical taxonomy section; legacy ?section=
  // tools/panel/portfolio resolve onto workspace/profile.
  const [section, setSectionState] = useState<StudioSectionKey>("queue");
  useEffect(() => {
    setSectionState(
      resolveStudioSection(
        role,
        new URLSearchParams(window.location.search).get("section"),
      ),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const setSection = useCallback((next: StudioSectionKey) => {
    setSectionState(next);
    const url = new URL(window.location.href);
    url.searchParams.set("section", next);
    window.history.replaceState(null, "", url);
  }, []);
  // Audit #7: sub-tabs inside each section so one block shows at a
  // time instead of every block stacked down the page.
  const [showOffers, setShowOffers] = useState(false);
  // Tab yang belum pernah dibuka tidak di-mount: dulu semua
  // section mounted hidden dan fetch semua (workbench, termbase,
  // panel peran, payout) walau user cuma membuka Antrean, dan
  // datanya bisa basi saat akhirnya dibuka. Sekali dibuka tetap
  // mounted supaya state kerja tidak hilang pindah tab.
  const [visitedTabs, setVisitedTabs] = useState<ReadonlySet<string>>(
    () => new Set(["home"]),
  );
  const activeTabKey =
    showOffers || section === "jobs"
      ? "offers"
      : section === "earnings"
        ? "stats"
        : section === "workspace"
          ? "work"
          : "home";
  useEffect(() => {
    setVisitedTabs((prev) =>
      prev.has(activeTabKey) ? prev : new Set(prev).add(activeTabKey),
    );
  }, [activeTabKey]);
  const [queueTab, setQueueTab] = useState<
    "home" | "queue" | "books" | "awaiting"
  >("home");
  const [, setWorkspaceTab] = useState<
    "chapters" | "work" | "checklist" | "tools" | "panel"
  >("chapters");
  const [earningsSeries, setEarningsSeries] =
    useState<EarningsSeries | null>(null);
  const [translatorChapter, setTranslatorChapter] = useState<number | undefined>(undefined);
  const [workChapter, setWorkChapter] = useState<{
    book: EditorDashboardBook;
    chapter: EditorDashboardChapter;
    body: string;
  } | null>(null);
  const [bookTerms, setBookTerms] = useState<TermbaseEntry[]>([]);
  const [studioNotifications, setStudioNotifications] = useState<
    { id: string; kind: string; href: string; read: boolean; createdAt: string }[]
  >([]);
  // Bid pending saya (yang dihitung badge Penawaran): tidak ada
  // endpoint my-bids, jadi ambil job tipe peran ini lalu detail
  // job di novel yang statistiknya punya pending — bidder hanya
  // melihat bidnya sendiri di detail job.
  const [pendingBids, setPendingBids] = useState<
    { job: Job; bid: Bid }[] | null
  >(null);
  const [pendingBidsError, setPendingBidsError] = useState(false);
  const [pendingBidsTruncated, setPendingBidsTruncated] = useState(false);
  const [pendingBidsReload, setPendingBidsReload] = useState(0);
  const [withdrawingBidId, setWithdrawingBidId] = useState<string | null>(null);

  useEffect(() => {
    if (!user) {
      setStudioNotifications([]);
      return;
    }
    fetchNotifications()
      .then(({ notifications }) =>
        setStudioNotifications(
          notifications
            .filter((n) =>
              ["contracts", "suggestions", "marketplace"].includes(n.category),
            )
            .slice(0, 8),
        ),
      )
      .catch(() => setStudioNotifications([]));
  }, [user?.id]);

  // Forecast inputs (assumptions, labelled as such).
  const [forecastUnlocks, setForecastUnlocks] = useState(500);
  const [forecastPrice, setForecastPrice] = useState(10);
  const [forecastMonths, setForecastMonths] = useState(3);

  // Style guide per selected book.
  const [guide, setGuide] = useState<StyleGuide | null>(null);
  const [guideDocId, setGuideDocId] = useState<string | null>(null);
  const [guideSource, setGuideSource] = useState<"server" | "local" | "new">("new");
  const [guideBusy, setGuideBusy] = useState(false);
  const [spellingForm, setSpellingForm] = useState({ preferred: "", avoid: "", note: "" });

  // Checklist (local per chapter).
  const [checklistChapterId, setChecklistChapterId] = useState<string | null>(null);
  const [checklist, setChecklist] = useState<ReviewChecklist | null>(null);

  // Manuscript search + dictionary (local).
  const [searchQuery, setSearchQuery] = useState("");
  const [dictionary, setDictionary] = useState<PersonalDictionary>(() =>
    normalizePersonalDictionary(null),
  );
  const [dictInput, setDictInput] = useState("");

  // Tenggat hanya per buku/kontrak (book.deadlineAt), bukan per
  // bab (Rizieq, 2026-12-24). Profil/portofolio kreator pindah ke
  // Pengaturan Profil.
  // Race guard sync tools: edit lokal sebelum sync server selesai
  // tidak boleh ditimpa nilai server yang lebih lama.
  const dictionaryDirtyRef = useRef(false);
  const checklistSeqRef = useRef(0);
  const checklistDirtyRef = useRef(false);
  const openSeqRef = useRef(0);
  const bodiesSeqRef = useRef(0);

  const books = useMemo(() => {
    const all = dashboard?.books ?? [];
    return roleFilter === "all" ? all : all.filter((b) => b.role === roleFilter);
  }, [dashboard, roleFilter]);
  const book = useMemo(
    () => books.find((b) => b.contractId === selectedContract) ?? books[0] ?? null,
    [books, selectedContract],
  );

  const load = useCallback(async () => {
    if (!user) return;
    setError(null);
    // Earnings come from the same breakdown endpoint as Studio home,
    // so the numbers never disagree between pages.
    void fetchEarningsSeries(90)
      .then(setEarningsSeries)
      .catch(() => setEarningsSeries(null));
    void fetchMyAchievements()
      .then(setAchievements)
      .catch(() => setAchievements(null));
    void fetchEarningsBreakdown()
      .then((value) =>
        setRoleEarnings(
          roleFilter === "translator"
            ? value.byRole.translator
            : value.byRole.editor,
        ),
      )
      .catch(() => setRoleEarnings(null));
    try {
      const data = await fetchEditorQueue();
      setDashboard(data);
    } catch (err) {
      // No contracts / role yet can surface as 404 from the API.
      // That is an empty studio, not a dead-end error page.
      if (err instanceof ApiError && err.status === 404) {
        setDashboard({
          books: [],
          stats: { proposed: 0, accepted: 0, rejected: 0, pending: 0, orphaned: 0 },
          jobs: EMPTY_JOB_STATS,
          earnings: {
            totalEarned: 0,
            byKind: { escrowRelease: 0, revenueShare: 0, retainer: 0 },
          },
        });
      } else {
        setError(studioErrorMessage(t, err));
      }
    }
  }, [roleFilter, t, user]);

  useEffect(() => {
    void load();
  }, [load]);

  // Daftar bid pending untuk tab Penawaran (badge = jobTotals
  // .pending dari statistik yang sama). Muat saat tab dibuka.
  const dashboardReady = dashboard !== null;
  const pendingWorkKey = (dashboard?.jobs.byWork ?? [])
    .filter(
      (w) =>
        w.pending > 0 &&
        (roleFilter === "all" || w.role === roleFilter),
    )
    .map((w) => w.novel.slug)
    .join(",");
  useEffect(() => {
    if (!user || section !== "jobs" || !dashboardReady) return;
    let cancelled = false;
    setPendingBidsError(false);
    void pendingWorkKey;
    const types =
      roleFilter === "translator"
        ? (["translation"] as const)
        : roleFilter === "editor"
          ? (["editor"] as const)
          : (["editor", "translation"] as const);
    void (async () => {
      try {
        // Pagination jujur: server memotong 100 per halaman, jadi
        // ambil halaman berikutnya (maks 5 per kombinasi) dan
        // tandai bila masih terpotong. Detail job diambil
        // bertahap maks 6 paralel, kandidat maks 120 terbaru —
        // dulu semua detail ditembak paralel tanpa batas.
        let truncated = false;
        const fetchAllPages = async (
          type: (typeof types)[number],
          status: "open" | "filled" | "cancelled",
        ): Promise<Job[]> => {
          const rows: Job[] = [];
          for (let page = 0; page < 5; page++) {
            const batch = await fetchJobs({
              type,
              status,
              limit: 100,
              offset: page * 100,
            });
            rows.push(...batch);
            if (batch.length < 100) return rows;
          }
          truncated = true;
          return rows;
        };
        const lists = await Promise.all(
          types.flatMap((type) =>
            (["open", "filled", "cancelled"] as const).map((status) =>
              fetchAllPages(type, status),
            ),
          ),
        );
        const candidates = lists
          .flat()
          .filter((job) => job.bidCount > 0)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        if (candidates.length > 120) truncated = true;
        const capped = candidates.slice(0, 120);
        const details: PromiseSettledResult<{ job: Job; bids: Bid[] }>[] = [];
        for (let i = 0; i < capped.length; i += 6) {
          if (cancelled) return;
          details.push(
            ...(await Promise.allSettled(
              capped.slice(i, i + 6).map((job) => fetchJob(job.id)),
            )),
          );
        }
        if (cancelled) return;
        const rows: { job: Job; bid: Bid }[] = [];
        let failed = false;
        details.forEach((detail) => {
          if (detail.status === "rejected") {
            failed = true;
            return;
          }
          for (const bid of detail.value.bids) {
            if (bid.bidder.id === user.id && bid.status === "pending") {
              rows.push({ job: detail.value.job, bid });
            }
          }
        });
        rows.sort((a, b) => b.bid.createdAt.localeCompare(a.bid.createdAt));
        setPendingBids(rows);
        setPendingBidsError(failed);
        setPendingBidsTruncated(truncated);
      } catch {
        if (!cancelled) {
          setPendingBids([]);
          setPendingBidsError(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, section, roleFilter, pendingWorkKey, pendingBidsReload, dashboardReady]);

  useEffect(() => {
    if (!user || window.location.hash !== "#worker-profile") return;
    window.location.replace("/pengaturan#profil-kreator");
  }, [user?.id]);

  // Per-user stores: dictionary. localStorage
  // is the instant cache; the server copy (studio_user_tools) makes
  // them survive device changes. Server wins, local imports once.
  useEffect(() => {
    if (!user) return;
    const localDictionary = readLocal(`novelovia:editorDictionary:${user.id}`);
    setDictionary(normalizePersonalDictionary(localDictionary));
    void syncStudioTool("dictionary", localDictionary).then((value) => {
      if (value && !dictionaryDirtyRef.current) {
        setDictionary(normalizePersonalDictionary(value));
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const persistDictionary = (next: PersonalDictionary) => {
    dictionaryDirtyRef.current = true;
    setDictionary(next);
    if (user) {
      writeLocal(`novelovia:editorDictionary:${user.id}`, next);
      mirrorStudioTool("dictionary", next);
    }
  };
  /** Chapter body: studio endpoint (author/editor), else public chunks
   * (translator on a published, unlocked translated chapter). */
  const fetchBodyFor = useCallback(
    async (
      target: EditorDashboardBook,
      chapter: EditorDashboardChapter,
    ): Promise<string | null> => {
      if (target.role === "translator") {
        // Source text via the contract endpoint. The translated
        // (EN) novel's studio endpoint 403s for translators and its
        // public chapter 404s before acceptance — never probe them.
        try {
          const source = await fetchTranslationSource(
            target.contractId,
            chapter.number,
          );
          return source.body;
        } catch {
          return null;
        }
      }
      try {
        const full = await fetchStudioChapter(target.novel.slug, chapter.number);
        return full.body;
      } catch {
        try {
          const content = await fetchChapterContent(
            target.novel.slug,
            chapter.number,
          );
          return content.chunks.join("\n");
        } catch {
          return null;
        }
      }
    },
    [],
  );

  // Reset per-book state and load bible + style guide + schedules.
  useEffect(() => {
    setBodies([]);
    setBodiesState("idle");
    setBible([]);
    setGuide(null);
    setGuideDocId(null);
    setGuideSource("new");
    setChecklistChapterId(null);
    setChecklist(null);
    setBookTerms([]);
    if (!book || !user) return;
    let cancelled = false;
    void fetchTermbase(book.sourceNovel?.slug ?? book.novel.slug)
      .then((rows) => {
        if (!cancelled) setBookTerms(rows);
      })
      .catch(() => {
        if (!cancelled) setBookTerms([]);
      });
    const slug = book.novel.slug;
    const isTranslator = book.role === "translator";
    void (async () => {
      const [bibleRows, docs, metas] = await Promise.all([
        // Tokoh & Kata lives on the source novel; contracted
        // translators may read it there.
        fetchBible(book.sourceNovel?.slug ?? slug).catch(
          () => [] as BibleEntry[],
        ),
        // Documents + studio chapter list are owner/editor surfaces:
        // a translator probing the translated novel only earns
        // 403/404 noise, so skip them and use the local guide.
        isTranslator
          ? Promise.resolve([])
          : fetchDocuments(slug).catch(() => []),
        isTranslator
          ? Promise.resolve([])
          : fetchStudioChapters(slug).catch(() => []),
      ]);
      if (cancelled) return;
      setBible(bibleRows);
      setScheduledAt(
        Object.fromEntries(metas.map((m) => [m.id, m.scheduledAt])),
      );
      // Style guide: private notes document titled "Style Guide"
      // holding JSON; local fallback when absent/unreadable.
      let loaded: StyleGuide | null = null;
      let docId: string | null = null;
      const docMeta = docs.find(
        (d) => d.kind === "notes" && d.title.trim().toLowerCase() === "style guide",
      );
      if (docMeta) {
        const doc = await fetchDocument(slug, docMeta.id).catch(() => null);
        if (doc) {
          const parsed = parseStyleGuide(doc.body);
          if (parsed.ok) {
            loaded = parsed.guide;
            docId = doc.id;
          }
        }
      }
      if (cancelled) return;
      if (loaded) {
        setGuideSource("server");
      } else {
        const local = readLocal<unknown>(
          `novelovia:styleGuide:${user.id}:${slug}`,
        );
        // saveGuide mirrors to studio-tools; read it back so the
        // guide survives a device/browser change (server wins,
        // local imports once — same rule as dictionary).
        const synced = await syncStudioTool<unknown>(
          "style_guide",
          local,
          slug,
        );
        if (cancelled) return;
        const parsed = synced ? parseStyleGuide(synced) : null;
        loaded =
          parsed && parsed.ok
            ? parsed.guide
            : createStyleGuide({
                title: `Style Guide — ${book.novel.title}`,
                language: book.novel.language,
                novelId: book.novel.id,
              });
        setGuideSource(parsed && parsed.ok ? "local" : "new");
      }
      // Glossary mirrors Kata; voice notes seed from Tokoh summaries.
      let merged = mergeGlossaryFromKata(
        loaded,
        bibleRows
          .filter((e) => e.kind === "term")
          .map((e) => ({ name: e.name, definition: e.summary, note: e.details })),
      );
      for (const entry of bibleRows.filter((e) => e.kind === "character")) {
        if (
          !merged.characterVoices.some(
            (v) => v.characterId === entry.id || v.characterName === entry.name,
          )
        ) {
          merged = upsertCharacterVoice(merged, {
            characterId: entry.id,
            characterName: entry.name,
            voice: entry.summary,
            speechPatterns: [],
            catchphrases: [],
            avoid: [],
            note: entry.details,
          });
        }
      }
      if (!cancelled) {
        setGuide(merged);
        setGuideDocId(docId);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book?.contractId, user?.id]);

  const loadBodies = useCallback(async () => {
    if (!book) return;
    const seq = ++bodiesSeqRef.current;
    const forContract = book.contractId;
    setBodiesState("loading");
    const targets = scopedQueueChapters(book).slice(0, MAX_BODY_CHAPTERS);
    const rows: ChapterBody[] = [];
    let failed = 0;
    for (const chapter of targets) {
      const body = await fetchBodyFor(book, chapter);
      if (body === null) failed += 1;
      else rows.push({ id: chapter.id, number: chapter.number, title: chapter.title, body });
    }
    if (seq !== bodiesSeqRef.current || book.contractId !== forContract) return;
    setBodies(rows);
    setBodiesState(failed > 0 ? "partial" : "ready");
    if (failed > 0) {
      setNotice(
        L(
          `${failed} bab tidak bisa dimuat teksnya (draf/terkunci untuk peranmu) — pemeriksa jalan di ${rows.length} bab yang termuat.`,
          `${failed} chapter(s) could not be loaded (draft/locked for your role) — checkers run on the ${rows.length} loaded.`,
        ),
      );
    }
  }, [book, fetchBodyFor, L]);

  // Guest room in the writer's editor (mode tamu). Editor only;
  // translator suggestion rights live on the translated novel and
  // keep the overlay panel below.
  const guestRoomHref = (target: EditorDashboardBook, chapter: EditorDashboardChapter) =>
    `/studio/write/${encodeURIComponent(target.novel.slug)}/${chapter.number}`;
  const openGuestRoom = (target: EditorDashboardBook, chapter: EditorDashboardChapter) => {
    router.push(localizedHref(guestRoomHref(target, chapter)));
  };

  // Klik kartu buku = langsung masuk (Rizieq, 2026-12-21: review
  // buku ribet, harusnya langsung masuk). Editor mendarat di ruang
  // editor tamu bab antrean teratas bukunya (atau bab pertama),
  // tanpa langkah pilih buku -> pilih bab lagi. Penerjemah tetap
  // ke ruang kerjanya; buku tanpa bab ke daftar bab (empty state).
  const bookEntryChapter = (target: EditorDashboardBook) =>
    guestRoomEntryChapter(target, new Date());
  const openBook = (target: EditorDashboardBook) => {
    const chapter = bookEntryChapter(target);
    if (target.role === "editor" && chapter) {
      openGuestRoom(target, chapter);
      return;
    }
    setSelectedContract(target.contractId);
    setSection("workspace");
    setWorkspaceTab("chapters");
  };

  // Kartu buku kontrak simple elegan, info ringkas: judul, penulis
  // · bab · menunggu, satu baris tenggat/progres, CTA masuk.
  // Detail kontrak hidup di Kontrak, bukan di kartu.
  const contractBookCard = (b: EditorDashboardBook, extraMeta?: string) => {
    const chapter = bookEntryChapter(b);
    const progress = reviewProgress({
      total: b.stats.proposed,
      reviewed: b.stats.accepted + b.stats.rejected + b.stats.orphaned,
    });
    const metaLine =
      extraMeta ??
      [
        b.deadlineAt
          ? `${t["estudio.deadline"]} ${formatDate(b.deadlineAt, lang)}`
          : null,
        b.stats.proposed > 0
          ? `${t.editorReviewLabel} ${progress.percent}%`
          : null,
        b.earningsCoins > 0
          ? `${formatCount(b.earningsCoins, lang)} ${t.coins}`
          : null,
      ]
        .filter(Boolean)
        .join(" · ");
    const inner = (
      <>
        <span className="flex flex-wrap items-center gap-1.5">
          <StatusBadge
            label={b.role === "translator" ? L("Penerjemah", "Translator") : "Editor"}
            tone="ice"
          />
          <StatusBadge
            label={contractStatusLabel(t, b.status as ContractStatus)}
            tone={contractStatusTone(b.status as ContractStatus)}
          />
          {b.pendingSuggestions > 0 && (
            <span className="aks-badge bg-[#fde047] text-navy-deeper">
              {`${b.pendingSuggestions} ${t.editorPendingLabel}`}
            </span>
          )}
          <span aria-hidden="true" className="ml-auto text-lg leading-none text-ink/35 transition group-hover:translate-x-0.5 group-hover:text-ice-deep dark:text-white/35 dark:group-hover:text-ice-bright">
            ›
          </span>
        </span>
        <span className="mt-2.5 block truncate font-reader text-[19px] font-bold leading-snug text-ink dark:text-white">
          {b.novel.title}
        </span>
        <span className="aks-meta mt-1 block truncate">
          {`${b.writer.displayName} · ${scopedQueueChapters(b).length} ${L("bab", "chapters")}`}
          {b.sourceNovel
            ? ` · ← ${b.sourceNovel.title}`
            : ""}
        </span>
        {metaLine && (
          <span className="aks-meta mt-1 block tabular-nums">{metaLine}</span>
        )}
        <span className="mt-3 block text-sm font-bold text-ice-deep dark:text-ice-bright">
          {b.role === "editor" && chapter
            ? `${L("Masuk Ruang Editor", "Enter Editor Room")} · ${L("Bab", "Chapter")} ${chapter.number} ›`
            : b.role === "editor"
              ? `${L("Lihat Bab Kontrak", "View Contract Chapters")} ›`
              : `${L("Buka Ruang Kerja", "Open Workspace")} ›`}
        </span>
      </>
    );
    const className =
      "aks-card aks-card-pad group block text-left transition duration-200 hover:border-ice-calm/70 hover:bg-ice-soft/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ice/60 active:scale-[0.99] dark:hover:bg-white/[0.04]";
    return b.role === "editor" && chapter ? (
      <PendingLink
        key={b.contractId}
        href={guestRoomHref(b, chapter)}
        aria-label={`${L("Masuk Ruang Editor", "Enter Editor Room")}: ${b.novel.title}`}
        className={className}
      >
        {inner}
      </PendingLink>
    ) : (
      <button
        key={b.contractId}
        type="button"
        onClick={() => openBook(b)}
        className={`${className} w-full`}
      >
        {inner}
      </button>
    );
  };

  const openSuggestionMode = async (
    target: EditorDashboardBook,
    chapter: EditorDashboardChapter,
  ) => {
    const seq = ++openSeqRef.current;
    setOpeningId(chapter.id);
    // Fresh body first: the checker cache can be stale after the
    // writer edits, and stale text makes every anchor miss.
    const body =
      (await fetchBodyFor(target, chapter)) ??
      bodies.find((b) => b.id === chapter.id)?.body ??
      null;
    if (seq !== openSeqRef.current) return;
    setOpeningId(null);
    if (body === null) {
      setNotice(
        L(
          "Teks bab tidak bisa dimuat. Minta penulis membuka akses.",
          "Chapter text unavailable. Ask the writer for access.",
        ),
      );
      return;
    }
    setOpenChapter({ book: target, chapter, body });
  };

  const openWorkspace = async (
    target: EditorDashboardBook,
    chapter: EditorDashboardChapter,
  ) => {
    setSelectedContract(target.contractId);
    setSection("workspace");
    setWorkspaceTab("work");
    if (target.role === "translator") {
      setTranslatorChapter(chapter.number);
      return; // workbench loads the chapter itself
    }
    const seq = ++openSeqRef.current;
    setOpeningId(chapter.id);
    const body =
      (await fetchBodyFor(target, chapter)) ??
      bodies.find((b) => b.id === chapter.id)?.body ??
      null;
    if (seq !== openSeqRef.current) return;
    setOpeningId(null);
    if (body === null) {
      setNotice(
        L(
          "Teks bab tidak bisa dimuat. Minta penulis membuka akses.",
          "Chapter text unavailable. Ask the writer for access.",
        ),
      );
      return;
    }
    setWorkChapter({ book: target, chapter, body });
  };

  const saveGuide = async () => {
    if (!guide || !book || !user || guideBusy) return;
    const forContract = book.contractId;
    const stillCurrent = () =>
      (books.find((b) => b.contractId === selectedContract) ?? books[0])
        ?.contractId === forContract;
    setGuideBusy(true);
    const stamped = { ...guide, updatedAt: new Date().toISOString() };
    const body = serializeStyleGuide(stamped, false);
    try {
      if (guideDocId) {
        await patchDocument(book.novel.slug, guideDocId, {
          title: "Style Guide",
          body,
        });
      } else {
        const created = await createDocument(book.novel.slug, {
          kind: "notes",
          title: "Style Guide",
          body,
        });
        if (stillCurrent()) setGuideDocId(created.id);
      }
      if (stillCurrent()) {
        setGuide(stamped);
        setGuideSource("server");
      }
      setNotice(
        L(
          "Tersimpan di novel ini.",
          "Saved on this novel.",
        ),
      );
    } catch (err) {
      // Contracted editors/translators are read-only on documents.
      writeLocal(`novelovia:styleGuide:${user.id}:${book.novel.slug}`, stamped);
      mirrorStudioTool("style_guide", stamped, book.novel.slug);
      if (stillCurrent()) {
        setGuide(stamped);
        setGuideSource("local");
      }
      setNotice(
        err instanceof ApiError && err.status === 403
          ? L(
              "Tersimpan lokal.",
              "Saved locally.",
            )
          : L(
              "Gagal ke server · tersimpan lokal.",
              "Server save failed · saved locally.",
            ),
      );
    } finally {
      setGuideBusy(false);
    }
  };

  // Checklist persistence (local per chapter).
  const openChecklist = (chapterId: string) => {
    const seq = ++checklistSeqRef.current;
    checklistDirtyRef.current = false;
    setChecklistChapterId(chapterId);
    setWorkspaceTab("checklist");
    // Daftar periksa ada jauh di bawah daftar bab: scroll ke
    // sana, kliknya jangan terasa mati.
    window.setTimeout(() => {
      document
        .getElementById("editor-checklist")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
    const local = user
      ? readLocal<{ doneIds: string[]; notes: Record<string, string> }>(
          `novelovia:reviewChecklist:${user.id}:${chapterId}`,
        )
      : null;
    const apply = (
      saved: { doneIds: string[]; notes: Record<string, string> } | null,
    ) => {
      let next = createReviewChecklist(chapterId, saved?.doneIds ?? []);
      for (const [itemId, note] of Object.entries(saved?.notes ?? {})) {
        next = setReviewItemNote(next, itemId, note);
      }
      setChecklist(next);
    };
    apply(local);
    // persistChecklist mirrors to studio-tools; read it back so
    // progress survives a device change.
    if (user) {
      void syncStudioTool<{ doneIds: string[]; notes: Record<string, string> }>(
        "checklist",
        local,
        chapterId,
      ).then((value) => {
        // Jangan timpa checklist bab lain / edit yang baru dibuat
        // selama sync berjalan.
        if (value && seq === checklistSeqRef.current && !checklistDirtyRef.current) {
          apply(value);
        }
      });
    }
  };
  const persistChecklist = (next: ReviewChecklist) => {
    checklistDirtyRef.current = true;
    setChecklist(next);
    if (user && checklistChapterId) {
      const payload = {
        doneIds: next.items.filter((i) => i.done).map((i) => i.id),
        notes: Object.fromEntries(
          next.items.filter((i) => i.note).map((i) => [i.id, i.note]),
        ),
      };
      writeLocal(`novelovia:reviewChecklist:${user.id}:${checklistChapterId}`, payload);
      mirrorStudioTool("checklist", payload, checklistChapterId);
    }
  };

  // Derived checker data.
  const checkChapters = useMemo(
    () => bodies.map((b) => ({ id: b.id, number: b.number, title: b.title, body: b.body })),
    [bodies],
  );
  const consistency = useMemo(() => {
    if (bodies.length === 0) return [];
    const fromGuide = guide
      ? styleGuideConsistencyInputs(guide)
      : { glossary: [], characters: [] };
    // Glosarium style guide sudah cerminan Kata (mergeGlossaryFromKata)
    // dan suara tokoh cerminan Tokoh: gabung tanpa duplikat supaya
    // temuan yang sama tidak dobel dari dua sumber.
    const dedupe = <T,>(rows: T[], key: (row: T) => string): T[] => {
      const seen = new Set<string>();
      return rows.filter((row) => {
        const k = key(row).trim().toLowerCase();
        if (!k || seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    };
    return checkConsistency(checkChapters, {
      glossary: dedupe(
        [
          ...fromGuide.glossary,
          ...bible.filter((e) => e.kind === "term").map((e) => ({ term: e.name })),
        ],
        (row) => row.term,
      ),
      characters: dedupe(
        [
          ...fromGuide.characters,
          ...bible.filter((e) => e.kind === "character").map((e) => ({ name: e.name })),
        ],
        (row) => row.name,
      ),
    });
  }, [bodies.length, checkChapters, guide, bible]);
  const dialogueIssues = useMemo(
    () =>
      bodies.length === 0
        ? []
        : checkDialoguePunctuationChapters(
            checkChapters,
            book?.novel.language === "en" ? "en" : "id",
          ),
    [bodies.length, checkChapters, book?.novel.language],
  );
  const readability = useMemo(
    () => (bodies.length === 0 ? [] : readabilityForChapters(checkChapters)),
    [bodies.length, checkChapters],
  );
  const spellingViolations = useMemo(
    () =>
      guide && bodies.length > 0
        ? checkSpellingChoices(bodies.map((b) => b.body).join("\n"), guide)
        : [],
    [guide, bodies],
  );
  const searchResult = useMemo(
    () =>
      searchQuery.trim() && bodies.length > 0
        ? searchManuscript(
            bodies.map((b) => ({ id: b.id, number: b.number, title: b.title, body: b.body })),
            searchQuery,
          )
        : null,
    [searchQuery, bodies],
  );
  const unknownWords = useMemo(() => {
    if (bodies.length === 0) return [];
    const known = [
      ...bible.map((e) => e.name),
      ...(guide?.glossary.map((g) => g.term) ?? []),
      ...(guide?.spellingChoices.map((s) => s.preferred) ?? []),
    ];
    return findUnknownWords(
      bodies.map((b) => b.body).join("\n"),
      dictionary,
      known,
      { minLength: 4, maxWords: 30 },
    );
  }, [bodies, bible, guide, dictionary]);

  const studioTitle =
    roleFilter === "translator"
      ? L("Studio Penerjemah", "Translator Studio")
      : L("Studio Editor", "Editor Studio");
  if (authLoading) {
    return (
      <div className={studioPageClass}>
        <div className="pt-6 sm:pt-8">
          <EditorStudioHeadline title={studioTitle} translator={roleFilter === "translator"} />
        </div>
        <LoadingCards />
      </div>
    );
  }
  if (!user) {
    return (
      <div className={studioPageClass}>
        <div className="pt-6 sm:pt-8">
          <EditorStudioHeadline title={studioTitle} translator={roleFilter === "translator"} />
        </div>
        <LoginPrompt
          next={roleFilter === "translator" ? "/studio/translator" : "/studio/editor"}
        />
      </div>
    );
  }

  // Stats scoped to the books this studio actually shows: the raw
  // dashboard totals mix editor+translator, which contradicted the
  // translator-only book list (and showed progress with 0 books).
  const stats = dashboard
    ? books.reduce(
        (acc, b) => ({
          proposed: acc.proposed + b.stats.proposed,
          accepted: acc.accepted + b.stats.accepted,
          rejected: acc.rejected + b.stats.rejected,
          pending: acc.pending + b.stats.pending,
          orphaned: acc.orphaned + b.stats.orphaned,
        }),
        { proposed: 0, accepted: 0, rejected: 0, pending: 0, orphaned: 0 },
      )
    : null;
  const awaiting = books
    .filter((b) => b.role === "editor")
    .flatMap((b) =>
      b.chapters
        .filter((c) => c.pendingSuggestions > 0)
        .map((c) => ({ book: b, chapter: c })),
    )
    .sort((a, b) => b.chapter.pendingSuggestions - a.chapter.pendingSuggestions);
  // Bab kontrak termasuk yang sudah terbit tetap bab kerja
  // (seed: 12/12 terbit), urut nomor bab. Tenggatnya satu untuk
  // buku ini (book.deadlineAt), ditampilkan sekali di kepala
  // section — bukan input per bab.
  const workspaceChapters = book
    ? [...scopedQueueChapters(book)].sort((a, b) => a.number - b.number)
    : [];
  const bookDeadlineDays = book?.deadlineAt
    ? Math.ceil(
        (new Date(book.deadlineAt).getTime() - Date.now()) / 86_400_000,
      )
    : null;
  const forecast = book
    ? forecastEarnings({
        revenueSharePercent: book.terms.revenueSharePercent,
        unlockPriceCoins: forecastPrice,
        projectedUnlocks: forecastUnlocks,
        retainerCoinsPerMonth: book.terms.retainerCoinsPerMonth,
        retainerMonths: forecastMonths,
        fixedCoins: book.terms.escrow.held,
      })
    : null;
  const checklistProgress = checklist ? reviewCompletion(checklist) : null;
  // The awaiting tab unmounts when the queue empties; fall back so
  // the section never renders blank.
  const effectiveQueueTab =
    queueTab === "awaiting" && awaiting.length === 0 ? "queue" : queueTab;
  // Beranda editor (mode tamu): antrean, kontrak aktif, hasil
  // saran, pendapatan bulan ini — semua dari data nyata.
  const editorBooks = books.filter((b) => b.role === "editor");
  const homeBooks = editorBooks.length > 0 ? editorBooks : books;
  const activeContracts = books.filter((b) => b.status === "active");
  // Pekerjaan Terakhir = sekilas 2 kontrak aktif; Naskah Kontrak
  // di bawahnya hanya buku sisanya — kartu yang sama jangan
  // tampil dobel dalam satu halaman Antrean.
  const latestBooks = activeContracts.slice(0, 2);
  const remainingBooks = books.filter(
    (b) => !latestBooks.some((latest) => latest.contractId === b.contractId),
  );
  const queueItems = buildQueue(books, new Date());
  const earningsValue = (pt: { byCategory: Record<string, number> }) =>
    roleFilter === "translator"
      ? (pt.byCategory.translator ?? 0)
      : (pt.byCategory.editor ?? 0);
  // Series dates are Asia/Jakarta days; a UTC month prefix put
  // early-morning WIB earnings in the wrong month.
  const monthParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: earningsSeries?.timezone ?? "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const monthPrefix = `${monthParts.find((part) => part.type === "year")?.value ?? ""}-${monthParts.find((part) => part.type === "month")?.value ?? ""}`;
  const monthEarnings = earningsSeries
    ? earningsSeries.points
        .filter((pt) => pt.date.startsWith(monthPrefix))
        .reduce((sum, pt) => sum + earningsValue(pt), 0)
    : null;
  const series30 = earningsSeries ? earningsSeries.points.slice(-30) : [];
  const series30Total = series30.reduce(
    (sum, pt) => sum + earningsValue(pt),
    0,
  );
  const bestDay = series30.reduce<{ date: string; value: number } | null>(
    (best, pt) => {
      const value = earningsValue(pt);
      return !best || value > best.value ? { date: pt.date, value } : best;
    },
    null,
  );

  // Statistik Editor beda dari Penulis (Rizieq, 2026-12-21): tidak
  // ada Statistik Pembaca. Isinya Statistik Pendapatan + Statistik
  // Tawaran & Penerimaan Job; Analisis per karya juga dua itu.
  const jobStats = dashboard?.jobs ?? EMPTY_JOB_STATS;
  const jobTotals = sumJobTotals(jobStats.totals, roleFilter);
  const jobRate = jobAcceptanceRate(jobTotals);
  const jobPoints = jobStats.series.filter(
    (pt) => roleFilter === "all" || pt.role === roleFilter,
  );
  const jobByDate = new Map<string, { sent: number; accepted: number; rejected: number }>();
  for (const pt of jobPoints) {
    const row = jobByDate.get(pt.date) ?? { sent: 0, accepted: 0, rejected: 0 };
    row.sent += pt.sent;
    row.accepted += pt.accepted;
    row.rejected += pt.rejected;
    jobByDate.set(pt.date, row);
  }
  // Align to the earnings series days when present so both charts
  // share one 30-day window; otherwise the sparse job days alone.
  const jobSeries30 = (
    series30.length > 0
      ? series30.map((pt) => pt.date)
      : [...jobByDate.keys()].sort()
  ).map((date) => ({
    date,
    ...(jobByDate.get(date) ?? { sent: 0, accepted: 0, rejected: 0 }),
  }));
  const job30 = jobSeries30.reduce(
    (acc, pt) => ({
      sent: acc.sent + pt.sent,
      accepted: acc.accepted + pt.accepted,
      rejected: acc.rejected + pt.rejected,
    }),
    { sent: 0, accepted: 0, rejected: 0 },
  );
  const jobByWork = jobStats.byWork.filter(
    (w) => roleFilter === "all" || w.role === roleFilter,
  );

  // Bid pending di job open = menunggu keputusan (isi badge).
  // Bid pending sisa di job filled/cancelled = mati: ditampilkan
  // terpisah dengan status job + tombol tarik, tidak dihitung
  // badge dan tidak menyamar sebagai menunggu.
  const openPendingBids = (pendingBids ?? []).filter(
    ({ job }) => job.status === "open",
  );
  const deadPendingBids = (pendingBids ?? []).filter(
    ({ job }) => job.status !== "open",
  );
  const onWithdrawBid = async (job: Job, bid: Bid) => {
    const ok = await confirm(
      L(
        `Tarik tawaranmu untuk ${job.novel.title}?`,
        `Withdraw your bid for ${job.novel.title}?`,
      ),
      { confirmLabel: L("Tarik Tawaran", "Withdraw Bid") },
    );
    if (!ok) return;
    setWithdrawingBidId(bid.id);
    try {
      await withdrawJobBid(job.id, bid.id);
      setPendingBids((prev) =>
        (prev ?? []).filter((row) => row.bid.id !== bid.id),
      );
      void load();
    } catch (err) {
      setNotice(marketplaceErrorMessage(t, err));
    } finally {
      setWithdrawingBidId(null);
    }
  };
  const pendingBidRow = ({ job, bid }: { job: Job; bid: Bid }) => (
    <li key={bid.id} className="flex min-h-[56px] items-center gap-3 px-4 py-3">
      <span className="aks-badge shrink-0 bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
        {job.type === "editor" ? "Editor" : "Translator"}
      </span>
      <PendingLink
        href={`/marketplace/jobs/${job.id}`}
        className="min-w-0 flex-1 text-left"
      >
        <span className="block truncate font-reader text-[17px] font-bold text-ink dark:text-white">
          {job.novel.title}
        </span>
        <span className="aks-meta mt-0.5 block truncate tabular-nums">
          {[
            job.writer.displayName,
            bid.pricePer1000Words !== null
              ? `${formatCount(bid.pricePer1000Words, lang)} ${t.coins} / 1.000 ${L("kata", "words")}`
              : null,
            bid.revenueSharePercent !== null
              ? `${bid.revenueSharePercent}% ${L("bagi hasil", "revenue share")}`
              : null,
            bid.retainerCoinsPerMonth !== null && bid.retainerCoinsPerMonth > 0
              ? `${formatCount(bid.retainerCoinsPerMonth, lang)} ${t.coins} / ${L("bulan", "month")}`
              : null,
            formatDate(bid.createdAt, lang),
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </PendingLink>
      <StatusBadge
        label={jobStatusLabel(t, job.status)}
        tone={jobStatusTone(job.status)}
      />
      <button
        type="button"
        disabled={withdrawingBidId === bid.id}
        onClick={() => void onWithdrawBid(job, bid)}
        className={ghostButtonClass}
      >
        {withdrawingBidId === bid.id
          ? t.submitting
          : L("Tarik", "Withdraw")}
      </button>
    </li>
  );

  const termsLine = (b: EditorDashboardBook) => {
    const parts: string[] = [];
    if (b.terms.pricePer1000Words !== null)
      parts.push(`${formatCount(b.terms.pricePer1000Words, lang)} ${t.coins} / 1.000 ${L("kata", "words")}`);
    if (b.terms.revenueSharePercent !== null)
      parts.push(`${b.terms.revenueSharePercent}% ${L("bagi hasil", "revenue share")}`);
    if (b.terms.retainerCoinsPerMonth > 0)
      parts.push(`${formatCount(b.terms.retainerCoinsPerMonth, lang)} ${t.coins} / ${L("bulan retainer", "month retainer")}`);
    parts.push(
      `${languageName(b.terms.sourceLanguage, lang)}${b.terms.targetLanguage ? ` → ${languageName(b.terms.targetLanguage, lang)}` : ""}`,
    );
    parts.push(`${L("biaya platform", "platform fee")} ${b.terms.platformFeePercent}%`);
    return parts.join(" · ");
  };

  // Tiga tab atas ala Studio Penulis memetakan section lama:
  // Beranda = antrean/home, Pekerjaan (pengganti tab Karya) =
  // naskah kontrak+antrean+ruang kerja+lowongan/kontrak+profil,
  // Statistik = penghasilan (statistik waktu / analisis karya).
  // Deep link ?section= lama tetap mendarat benar.
  const topTab: EditorTopTab = showOffers || section === "jobs"
    ? "offers"
    : section === "earnings"
      ? "stats"
      : section === "workspace"
        ? "work"
        : "home";
  // Pekerjaan = section bertumpuk rata halaman (Rizieq,
  // 2026-12-21): Naskah Kontrak, Antrean, Menunggu Tinjauan,
  // Ruang Kerja, Lowongan & Kontrak.
  // Tanpa chip nav kedua yang kepotong.
  const inWork = topTab === "work";
  const inQueue = topTab === "home";
  const goTopTab = (next: EditorTopTab) => {
    if (next === "offers") {
      setShowOffers(true);
      setSection("jobs");
      return;
    }
    setShowOffers(false);
    if (next === "home") {
      setSection("queue");
      setQueueTab("home");
    } else if (next === "stats") {
      setSection("earnings");
    } else {
      setSection("workspace");
    }
  };
  // Tab Pekerjaan (Rizieq, 2026-12-21/23): Terima Job Baru
  // sudah jadi tombol + pill bawah, di isi halaman sisa
  // Studio Kerja (ruang kerja editor tamu); Import/Export
  // naskah tidak ada di permukaan Editor. Di
  // bawahnya navigasi kedua: semua tujuan lama (naskah kontrak,
  // antrean, ruang kerja, lowongan/kontrak, profil) tetap
  // kejangkau tanpa sidebar dobel.
  const workNav = undefined;

  return (
    <>
    <EditorStudioFrame
      topTab={topTab}
      onTopTab={goTopTab}
      belowTabs={workNav}
      title={studioTitle}
      translator={roleFilter === "translator"}
      offersBadge={jobTotals.pending}
    >
      {error && section !== "jobs" && (
        <ErrorBox message={error} onRetry={() => void load()} />
      )}
      {notice && (
        <p role="status" className="aks-popover mb-6 rounded-[24px] border border-ice-calm/40 bg-ice-soft/70 px-4 py-3 font-semibold text-ice-deep backdrop-blur dark:border-ice/30 dark:bg-ice/10 dark:text-ice-bright">
          {notice}
        </p>
      )}
      {!dashboard && !error && section !== "jobs" && (
        <LoadingCards />
      )}

      {dashboard && stats && (
        <div className="min-w-0">
          {/* Statistik Editor: pendapatan + tawaran/penerimaan job.
              Tidak ada statistik pembaca (Rizieq, 2026-12-21). */}
          <div className={section === "earnings" ? "" : "hidden"}>
          <div className="mt-6 flex flex-wrap gap-x-10 gap-y-4 border-y aks-divider py-4">
            {[
              [roleFilter === "translator" ? L("Pendapatan penerjemah", "Translator earnings") : L("Pendapatan editor", "Editor earnings"), `${formatCount(roleEarnings ?? dashboard.earnings.totalEarned, lang)} ${t.coins}`],
              [L("Tawaran job", "Job offers"), formatCount(jobTotals.offers, lang)],
              [L("Tingkat penerimaan", "Acceptance rate"), jobRate === null ? "—" : `${jobRate}%`],
              [L("Kontrak aktif / selesai", "Active / completed contracts"), `${formatCount(jobTotals.contractsActive, lang)} / ${formatCount(jobTotals.contractsCompleted, lang)}`],
            ].map(([label, value]) => (
              <div key={label} className="min-w-0">
                <p className="aks-stat-label">{label}</p>
                <p className="aks-stat-num mt-1 break-words">{value}</p>
              </div>
            ))}
          </div>
          <p className="aks-meta mt-3 font-semibold tabular-nums">
            {`${L("Rincian pendapatan (semua peran)", "Earnings breakdown (all roles)")}: ${L("escrow cair", "escrow released")} ${formatCount(dashboard.earnings.byKind.escrowRelease, lang)} · ${L("bagi hasil", "revenue share")} ${formatCount(dashboard.earnings.byKind.revenueShare, lang)} · retainer ${formatCount(dashboard.earnings.byKind.retainer, lang)} ${t.coins} · `}
            <PendingLink
              href="/studio?section=earnings"
              className="aks-link"
            >
              {t.hubEarningsLink}
            </PendingLink>
          </p>
          <div className="mt-6 border-t aks-divider pt-5 first:mt-0 first:border-t-0 first:pt-0">
            <div className="aks-page-in mt-5">
              <h2 className="aks-section-title">{L("Statistik Pendapatan", "Earnings Statistics")}</h2>
              <p className="aks-meta mt-1 font-semibold">
                {L(
                  "30 hari terakhir",
                  "Last 30 days",
                )}
              </p>
              <CreatorBars
                label={L(
                  `Pendapatan bulan ini ${formatCount(monthEarnings ?? 0, lang)} ${t.coins}`,
                  `Earnings this month ${formatCount(monthEarnings ?? 0, lang)} ${t.coins}`,
                )}
                empty={L("Belum ada data pendapatan.", "No earnings data yet.")}
                values={series30.map((pt) => ({
                  date: pt.date,
                  value: earningsValue(pt),
                  title: `${pt.date}: ${formatCount(earningsValue(pt), lang)} ${t.coins}`,
                }))}
              />
              <div className="aks-stagger aks-stagger-in mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
                {[
                  [L("Pendapatan bulan ini", "Earnings this month"), `${formatCount(monthEarnings ?? 0, lang)} ${t.coins}`],
                  [L("30 hari terakhir", "Last 30 days"), `${formatCount(series30Total, lang)} ${t.coins}`],
                  [L("Rata-rata per hari", "Daily average"), `${formatCount(Math.round(series30Total / Math.max(1, series30.length)), lang)} ${t.coins}`],
                  [L("Hari terbaik", "Best day"), bestDay && bestDay.value > 0 ? `${formatCount(bestDay.value, lang)} ${t.coins} · ${formatDate(`${bestDay.date}T12:00:00`, lang)}` : "—"],
                ].map(([label, value]) => (
                  <div key={label} className="aks-card aks-card-pad-compact">
                    <p className="aks-stat-label">{label}</p>
                    <p className="aks-stat-num mt-1">{value}</p>
                  </div>
                ))}
              </div>

              <h2 className="aks-section-title mt-10">{L("Statistik Tawaran & Penerimaan Job", "Job Offer & Acceptance Statistics")}</h2>
              <p className="aks-meta mt-1 font-semibold">
                {L(
                  "30 hari terakhir",
                  "Last 30 days",
                )}
              </p>
              <CreatorBars
                label={L(
                  `Tawaran job 30 hari terakhir ${formatCount(job30.sent, lang)}, diterima ${formatCount(job30.accepted, lang)}, ditolak ${formatCount(job30.rejected, lang)}`,
                  `Job offers in the last 30 days ${formatCount(job30.sent, lang)}, accepted ${formatCount(job30.accepted, lang)}, rejected ${formatCount(job30.rejected, lang)}`,
                )}
                empty={L("Belum ada tawaran job.", "No job offers yet.")}
                values={jobSeries30.map((pt) => ({
                  date: pt.date,
                  value: pt.sent,
                  title: `${pt.date}: ${formatCount(pt.sent, lang)} ${L("tawaran", "offers")} · ${formatCount(pt.accepted, lang)} ${L("diterima", "accepted")} · ${formatCount(pt.rejected, lang)} ${L("ditolak", "rejected")}`,
                }))}
              />
              <div className="aks-stagger aks-stagger-in mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
                {[
                  [L("Tawaran job", "Job offers"), formatCount(jobTotals.offers, lang)],
                  [L("Diterima", "Accepted"), formatCount(jobTotals.accepted, lang)],
                  [L("Ditolak", "Rejected"), formatCount(jobTotals.rejected, lang)],
                  [L("Menunggu keputusan", "Awaiting decision"), formatCount(jobTotals.pending, lang)],
                  [L("Tingkat penerimaan", "Acceptance rate"), jobRate === null ? "—" : `${jobRate}%`],
                  [L("Tawaran 30 hari", "Offers, 30 days"), formatCount(job30.sent, lang)],
                  [L("Kontrak aktif", "Active contracts"), formatCount(jobTotals.contractsActive, lang)],
                  [L("Kontrak selesai", "Completed contracts"), formatCount(jobTotals.contractsCompleted, lang)],
                ].map(([label, value]) => (
                  <div key={label} className="aks-card aks-card-pad-compact">
                    <p className="aks-stat-label">{label}</p>
                    <p className="aks-stat-num mt-1">{value}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className="mt-6 border-t aks-divider pt-5 first:mt-0 first:border-t-0 first:pt-0">
            <div className="aks-page-in mt-5">
              <h2 className="aks-section-title">{L("Analisis Pendapatan", "Earnings Analysis")}</h2>
              <p className="aks-meta mt-1 font-semibold">
                {L(
                  "Per karya",
                  "By work",
                )}
              </p>
              <div className="aks-stagger aks-stagger-in mt-4 grid gap-3 md:grid-cols-2">
                {homeBooks.length === 0 ? (
                  <p className="aks-meta">{L("Belum ada naskah kontrak.", "No contracted manuscripts yet.")}</p>
                ) : (
                  homeBooks.map((b) =>
                    contractBookCard(
                      b,
                      `${L("Pendapatan dari karya ini", "Earnings from this work")}: ${formatCount(b.earningsCoins, lang)} ${t.coins}`,
                    ),
                  )
                )}
              </div>

              <h2 className="aks-section-title mt-10">{L("Analisis Tawaran & Job", "Job Offer Analysis")}</h2>
              <p className="aks-meta mt-1 font-semibold">
                {L(
                  "Per karya",
                  "By work",
                )}
              </p>
              <div className="aks-stagger aks-stagger-in mt-4 grid gap-3 md:grid-cols-2">
                {jobByWork.length === 0 ? (
                  <p className="aks-meta">{L("Belum ada tawaran job.", "No job offers yet.")}</p>
                ) : (
                  jobByWork.map((w) => {
                    const rate = jobAcceptanceRate(w);
                    const match = homeBooks.find(
                      (b) => b.novel.id === w.novel.id && b.role === w.role,
                    );
                    const inner = (
                      <>
                        <span className="block truncate font-reader text-[18px] font-bold text-ink dark:text-white">
                          {w.novel.title}
                        </span>
                        <span className="aks-meta mt-2 block tabular-nums">
                          {`${L("Tawaran", "Offers")} ${formatCount(w.offers, lang)} · ${L("diterima", "accepted")} ${formatCount(w.accepted, lang)} · ${L("ditolak", "rejected")} ${formatCount(w.rejected, lang)} · ${L("menunggu", "pending")} ${formatCount(w.pending, lang)}${rate === null ? "" : ` · ${rate}% ${L("diterima", "accepted")}`}`}
                        </span>
                        <span className="aks-meta mt-1 block tabular-nums">
                          {`${L("Kontrak aktif", "Active contracts")} ${formatCount(w.contractsActive, lang)} · ${L("selesai", "completed")} ${formatCount(w.contractsCompleted, lang)}${w.lastOfferAt ? ` · ${L("tawaran terakhir", "last offer")} ${formatDate(w.lastOfferAt, lang)}` : ""}`}
                        </span>
                      </>
                    );
                    return match ? (
                      <button
                        key={`${w.role}-${w.novel.id}`}
                        type="button"
                        onClick={() => openBook(match)}
                        className="aks-card aks-card-pad text-left transition hover:border-ice-calm/70 hover:bg-ice-soft/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ice/60 dark:hover:bg-white/[0.04]"
                      >
                        {inner}
                      </button>
                    ) : (
                      <div key={`${w.role}-${w.novel.id}`} className="aks-card aks-card-pad">
                        {inner}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          </div>
          <div className={inQueue ? "" : "hidden"}>
            <div className="mt-6 border-t aks-divider pt-5 first:mt-0 first:border-t-0 first:pt-0">
              {/* Beranda = susunan Penulis (Rizieq, 2026-12-21):
                  Pekerjaan Terakhir, Analisis Pendapatan,
                  Statistik Pendapatan, Analisis Tawaran,
                  Statistik Tawaran. Sekilas, klik ke source.
                  Tanpa kartu ringkasan/pill dobel, tanpa label
                  Mode tamu (itu cuma di ruang review). */}
              <CreatorHomeSections
                greeting={L(`Halo, ${user.displayName}`, `Hi, ${user.displayName}`)}
                onAnalysis={() => { setSection("earnings"); }}
                onStats={() => { setSection("earnings"); }}
                continueCard={(() => {
                  const b = latestBooks[0] ?? books[0] ?? null;
                  const rating = achievements?.jobRatings[role] ?? { average: 0, count: 0 };
                  return (
                    <StudioContinueCard
                      label={L("Lanjutkan Pekerjaan Terakhir", "Continue Latest Work")}
                      title={b?.novel.title ?? L("Belum ada pekerjaan", "No work yet")}
                      meta={
                        b
                          ? [b.writer.displayName, `${scopedQueueChapters(b).length} ${L("bab", "chapters")}`, b.deadlineAt ? `${t["estudio.deadline"]} ${formatDate(b.deadlineAt, lang)}` : null].filter(Boolean).join(" · ")
                          : L("Terima job baru buat mulai", "Take a new job to start")
                      }
                      actionLabel={b ? L("Lanjut", "Continue") : L("Terima Job Baru", "Take a New Job")}
                      href={b ? undefined : roleFilter === "translator" ? "/marketplace?type=translation" : "/marketplace?type=editor"}
                      onAction={b ? () => openBook(b) : undefined}
                      stats={[
                        { value: formatCount(jobTotals.contractsActive + jobTotals.contractsCompleted, lang), label: L("Total Kontrak", "Total Contracts") },
                        { value: rating.count > 0 ? `★ ${formatDecimal(rating.average, lang)}` : "—", label: L("Rating Pekerjaan", "Job Rating") },
                        { value: formatCount(roleEarnings ?? dashboard.earnings.totalEarned, lang), label: t.coins },
                      ]}
                    />
                  );
                })()}
                earningsAnalysisRows={homeBooks.map((b) => ({
                  key: b.contractId,
                  title: b.novel.title,
                  meta: `${L("Pendapatan dari karya ini", "Earnings from this work")}: ${formatCount(b.earningsCoins, lang)} ${t.coins}`,
                  onClick: () => { setSection("earnings"); },
                }))}
                earningsBars={series30.map((pt) => ({
                  date: pt.date,
                  value: earningsValue(pt),
                  title: `${pt.date}: ${formatCount(earningsValue(pt), lang)} ${t.coins}`,
                }))}
                earningsSummary={[
                  [L("Pendapatan bulan ini", "Earnings this month"), `${formatCount(monthEarnings ?? 0, lang)} ${t.coins}`],
                  [L("30 hari terakhir", "Last 30 days"), `${formatCount(series30Total, lang)} ${t.coins}`],
                ]}
                offerAnalysisRows={jobByWork.map((w) => {
                  const rate = jobAcceptanceRate(w);
                  return {
                    key: `${w.role}-${w.novel.id}`,
                    title: w.novel.title,
                    meta: `${L("Tawaran", "Offers")} ${formatCount(w.offers, lang)} · ${L("diterima", "accepted")} ${formatCount(w.accepted, lang)} · ${L("ditolak", "rejected")} ${formatCount(w.rejected, lang)} · ${L("menunggu", "pending")} ${formatCount(w.pending, lang)}${rate === null ? "" : ` · ${rate}% ${L("diterima", "accepted")}`}`,
                    onClick: () => { setSection("earnings"); },
                  };
                })}
                offerBars={jobSeries30.map((pt) => ({
                  date: pt.date,
                  value: pt.sent,
                  title: `${pt.date}: ${formatCount(pt.sent, lang)} ${L("tawaran", "offers")} · ${formatCount(pt.accepted, lang)} ${L("diterima", "accepted")} · ${formatCount(pt.rejected, lang)} ${L("ditolak", "rejected")}`,
                }))}
                offerSummary={[
                  [L("Tawaran job", "Job offers"), formatCount(jobTotals.offers, lang)],
                  [L("Diterima", "Accepted"), formatCount(jobTotals.accepted, lang)],
                  [L("Tingkat penerimaan", "Acceptance rate"), jobRate === null ? "—" : `${jobRate}%`],
                  [L("Antrean", "Queue"), formatCount(queueItems.filter((item) => item.state !== "accepted" && item.state !== "submitted" && item.state !== "delivered").length, lang)],
                ]}
              />
            </div>
            {(books.length === 0 || remainingBooks.length > 0) && (
            <div id="editor-contract-books" className="mt-6 scroll-mt-24 border-t aks-divider pt-5 first:mt-0 first:border-t-0 first:pt-0">
          {/* Contract books */}
          <StudioSection
            hideTitle={false}
            className="mt-10"
            title={L("Naskah Kontrak", "Contracted Manuscripts")}
            subtitle={L(
              "Klik buku = langsung masuk",
              "Click a book to enter directly",
            )}
          >
            {books.length === 0 ? (
              <EmptyState
                title={
                  roleFilter === "translator"
                    ? L("Belum ada kontrak penerjemah", "No translator contracts yet")
                    : L("Belum ada buku kontrak", "No contract books yet")
                }
                hint={
                  roleFilter === "translator"
                    ? L(
                        "Menang tawaran = kontrak masuk sini.",
                        "Win a bid and the contract lands here.",
                      )
                    : L(
                        "Menang tawaran = buku masuk sini.",
                        "Win a bid and the book lands here.",
                      )
                }
                action={
                  <>
                    <PendingLink href="/contracts" className={secondaryButtonClass}>
                      {L("Lihat Kontrakku", "View My Contracts")}
                    </PendingLink>
                  </>
                }
              />
            ) : (
              <div className="aks-stagger aks-stagger-in grid gap-3 md:grid-cols-2">
                {remainingBooks.map((b) => contractBookCard(b))}
              </div>
            )}
          </StudioSection>
            </div>
            )}

            <div className="mt-6 border-t aks-divider pt-5 first:mt-0 first:border-t-0 first:pt-0">
            {studioNotifications.length > 0 && (
              <StudioSection title={t["estudio.notificationsTitle"]}>
                <ul className="divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
                  {studioNotifications.map((n) => (
                    <li key={n.id} className="py-2 text-sm">
                      <PendingLink
                        href={n.href || "/contracts"}
                        className={`font-semibold underline-offset-4 hover:underline ${
                          n.read
                            ? "text-ink/60 dark:text-white/60"
                            : "text-ice-deep dark:text-ice-bright"
                        }`}
                      >
                        {`${humanizeKey(n.kind, lang)} · ${formatDate(n.createdAt, lang)}`}
                      </PendingLink>
                    </li>
                  ))}
                </ul>
              </StudioSection>
            )}
            <div id="editor-queue" className="scroll-mt-24">
            <StudioSection
              title={L("Antrean", "Queue")}
              subtitle={t["estudio.queueSubtitle"]}
              hideTitle={false}
              className="mt-10"
            >
              <EditorQueue
                items={buildQueue(books, new Date())}
                openingId={openingId}
                onOpen={(b, c) => (b.role === "editor" ? openGuestRoom(b, c) : void openWorkspace(b, c))}
                onSelectBook={(contractId) => {
                  setSelectedContract(contractId);
                  setSection("workspace");
                  setWorkspaceTab("chapters");
                }}
                onHandoverChanged={() => void load()}
                marketplaceHref={
                  roleFilter === "translator"
                    ? "/marketplace?type=translation"
                    : "/marketplace?type=editor"
                }
              />
            </StudioSection>
            </div>
            </div>
          {/* Awaiting review across books */}
          {awaiting.length > 0 && (
            <div className="mt-6 border-t aks-divider pt-5 first:mt-0 first:border-t-0 first:pt-0">
            <StudioSection
              title={L("Menunggu Tinjauan", "Awaiting Review")}
              subtitle={L("Terbanyak dulu.", "Most pending first.")}
            >
              <ul className="divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
                {awaiting.slice(0, 20).map(({ book: b, chapter: c }, awaitingIndex) => (
                  <li key={`${b.contractId}-${c.id}`} className="flex flex-wrap items-center gap-2 py-2.5">
                    <span className="min-w-0 w-full sm:w-auto sm:flex-1">
                      <span className="block truncate font-reader text-[16px] font-semibold text-ink dark:text-white">
                        {`${b.novel.title} · ${c.number}. ${c.title}`}
                      </span>
                      <span className="aks-meta block">
                        {`${c.pendingSuggestions} ${t.editorPendingLabel} (${c.myPendingSuggestions} ${L("dari kamu", "yours")}) · ${formatCount(c.wordCount, lang)} ${L("kata", "words")}`}
                      </span>
                    </span>
                    {b.role === "editor" ? (
                      <PendingLink href={guestRoomHref(b, c)} className={awaitingIndex === 0 ? primaryButtonClass : secondaryButtonClass}>
                        <span aria-hidden="true" className="mr-1.5 rounded-[3px] bg-[#fde047]/90 px-1 text-xs font-semibold text-navy-deeper">Aa</span>
                        {L("Masuk Ruang Editor", "Enter Editor Room")}
                      </PendingLink>
                    ) : (
                      <button type="button" disabled={openingId === c.id} onClick={() => void openSuggestionMode(b, c)} className={awaitingIndex === 0 ? primaryButtonClass : secondaryButtonClass}>
                        <span aria-hidden="true" className="mr-1.5 rounded-[3px] bg-[#fde047]/90 px-1 text-xs font-semibold text-navy-deeper">Aa</span>
                        {L("Mode Saran", "Suggestions")}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </StudioSection>
            </div>
          )}

          </div>
          {book && (
            <>
              {/* Chapters + deadline queue */}
              <div id="editor-section-workspace" className={inWork ? "scroll-mt-24" : "hidden"}>
              <div className="mt-8 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
                <div className="min-w-0">
                  <h2 className="aks-h2">{L("Ruang Kerja", "Workspace")}</h2>
                  <p className="aks-meta mt-1 truncate font-semibold tabular-nums">
                    {`${book.sourceNovel?.title ?? book.novel.title} · ${book.writer.displayName} · ${formatCount(workspaceChapters.length, lang)} ${L("bab kontrak", "contract chapters")}${book.pendingSuggestions > 0 ? ` · ${formatCount(book.pendingSuggestions, lang)} ${t.editorPendingLabel}` : ""}`}
                  </p>
                </div>
                <div className="flex min-w-0 flex-wrap items-center gap-3">
                  <span className="aks-badge bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
                    {book.deadlineAt
                      ? `${L("Tenggat buku", "Book deadline")} ${formatDate(book.deadlineAt, lang)}`
                      : L("Belum ada tenggat buku", "No book deadline yet")}
                  </span>
                  {books.length > 1 && (
                    <label className="aks-meta flex min-w-0 items-center gap-2 font-semibold">
                      {L("Buku", "Book")}
                      <select
                        aria-label={L("Pilih buku kontrak", "Choose contract book")}
                        value={book.contractId}
                        onChange={(e) => setSelectedContract(e.target.value)}
                        className="aks-input min-h-[44px] min-w-0 max-w-[70vw] px-3 text-sm font-semibold"
                      >
                        {books.map((b) => (
                          <option key={b.contractId} value={b.contractId}>
                            {`${b.sourceNovel?.title ?? b.novel.title} · ${b.writer.displayName}`}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
              </div>
              {/* Ruang Kerja tanpa navtab: semua isi bertumpuk. */}
              <div className="mt-6 border-t aks-divider pt-5 first:mt-0 first:border-t-0 first:pt-0">
              <StudioSection
                title={`${L("Bab Kontrak", "Contract Chapters")} — ${book.sourceNovel?.title ?? book.novel.title}`}
                subtitle={
                  book.deadlineAt
                    ? `${L("Tenggat buku", "Book deadline")} ${formatDate(book.deadlineAt, lang)}${
                        bookDeadlineDays !== null && bookDeadlineDays < 0
                          ? ` · ${L(`lewat ${Math.abs(bookDeadlineDays)} hari`, `${Math.abs(bookDeadlineDays)}d overdue`)}`
                          : bookDeadlineDays === 0
                            ? ` · ${L("hari ini", "today")}`
                            : bookDeadlineDays !== null
                              ? ` · ${L(`${bookDeadlineDays} hari lagi`, `${bookDeadlineDays}d left`)}`
                              : ""
                      }`
                    : L("Belum ada tenggat buku.", "No book deadline yet.")
                }
                actions={
                  <button type="button" onClick={() => void loadBodies()} disabled={bodiesState === "loading"} className={secondaryButtonClass}>
                    {bodiesState === "loading"
                      ? L("Memuat teks…", "Loading text…")
                      : bodies.length > 0
                        ? L(`Teks termuat: ${bodies.length} bab — muat ulang`, `Text loaded: ${bodies.length} chapters — reload`)
                        : L("Muat teks", "Load text")}
                  </button>
                }
              >
                {scopedQueueChapters(book).length === 0 ? (
                  <EmptyState
                    title={L("Belum ada bab dalam kontrak ini", "No chapters in this contract yet")}
                    hint={L(
                      "Menunggu bab terbit.",
                      "Waiting for published chapters.",
                    )}
                  />
                ) : (
                  <div className="max-h-[26rem] overflow-y-auto overscroll-contain rounded-2xl border aks-divider bg-white/60 backdrop-blur dark:bg-white/[0.03] sm:max-h-[30rem]">
                    <table className="w-full table-fixed border-collapse text-left">
                      <thead>
                        <tr className="text-[10px] font-bold uppercase tracking-wide text-ink/50 dark:text-white/50 [&>th]:sticky [&>th]:top-0 [&>th]:z-10 [&>th]:border-b [&>th]:border-ink/10 [&>th]:bg-white dark:[&>th]:border-white/10 dark:[&>th]:bg-graphite-surface">
                          <th scope="col" className="w-[42%] px-3 py-2 sm:px-4">{L("Bab", "Chapter")}</th>
                          <th scope="col" className="w-[18%] px-1.5 py-2">{L("Status", "Status")}</th>
                          <th scope="col" className="w-[13%] px-1 pr-3 py-2 text-right">{L("Kata", "Words")}</th>
                          <th scope="col" className="w-[92px] px-2 py-2"><span className="sr-only">{L("Aksi", "Actions")}</span></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-ink/[0.07] dark:divide-white/[0.07]">
                        {workspaceChapters.map((c) => {
                          const open = () => {
                            if (book.role === "editor") openGuestRoom(book, c);
                            else void openWorkspace(book, c);
                          };
                          return (
                            <tr
                              key={c.id}
                              tabIndex={0}
                              aria-busy={openingId === c.id}
                              aria-label={`${book.role === "editor" ? L("Masuk Ruang Editor", "Enter Editor Room") : L("Terjemahkan Bab Ini", "Translate This Chapter")}: ${c.number}. ${c.title}`}
                              onClick={open}
                              onKeyDown={(event) => {
                                if (
                                  (event.target as HTMLElement).closest(
                                    "button, a, input, select, textarea",
                                  )
                                ) {
                                  return;
                                }
                                if (event.key === "Enter" || event.key === " ") {
                                  event.preventDefault();
                                  open();
                                }
                              }}
                              className="cursor-pointer transition-colors duration-200 hover:bg-ice-soft/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ice dark:hover:bg-white/[0.05]"
                            >
                              <td className="min-w-0 px-3 py-2 sm:px-4">
                                <p className="truncate text-[13px] font-semibold leading-5 text-ink dark:text-white">
                                  {`${c.number}. ${c.title}`}
                                  {c.pendingSuggestions > 0 && (
                                    <span className="aks-badge ml-1.5 bg-[#fde047] align-middle text-navy-deeper">{c.pendingSuggestions}</span>
                                  )}
                                </p>
                                <p className="truncate text-[11px] leading-4 text-ink/50 dark:text-white/50">
                                  {`${c.isLocked ? `${L("terkunci", "locked")} · ` : ""}${c.pendingSuggestions > 0 ? `${c.pendingSuggestions} ${t.editorPendingLabel}` : L("Klik untuk masuk", "Click to enter")}${scheduledAt[c.id] ? ` · ${L("jadwal terbit", "publish schedule")} ${formatDate(scheduledAt[c.id] as string, lang)}` : ""}`}
                                </p>
                              </td>
                              <td className="min-w-0 px-1.5 py-2">
                                <span className={`inline-flex max-w-full items-center gap-1 truncate rounded-full px-2 py-0.5 text-[11px] font-bold leading-4 ${c.isPublished ? "bg-ice-soft text-ice-deep dark:bg-white/10 dark:text-ice-bright" : "bg-ink/[0.06] text-ink/60 dark:bg-white/[0.08] dark:text-white/60"}`}>
                                  <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />
                                  <span className="truncate">{openingId === c.id ? t["estudio.opening"] : c.isPublished ? L("Terbit", "Published") : L("Draf", "Draft")}</span>
                                </span>
                              </td>
                              <td className="px-1 pr-3 py-2 text-right text-[12px] font-semibold tabular-nums text-ink dark:text-white">
                                {formatCount(c.wordCount, lang)}
                              </td>
                              <td className="px-2 py-1 pr-3">
                                <span className="flex items-center justify-end gap-0.5">
                                  {book.role === "editor" && (
                                    <>
                                      <button
                                        type="button"
                                        title={L("Daftar Periksa", "Checklist")}
                                        aria-label={`${L("Daftar Periksa", "Checklist")}: ${c.number}. ${c.title}`}
                                        onClick={(event) => {
                                          event.stopPropagation();
                                          openChecklist(c.id);
                                        }}
                                        onKeyDown={(event) => event.stopPropagation()}
                                        className="inline-flex h-11 w-11 items-center justify-center rounded-full text-ink/55 transition hover:bg-ice-soft hover:text-ice-deep dark:text-white/55 dark:hover:bg-white/10 dark:hover:text-ice-bright"
                                      >
                                        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m3 6 2 2 4-4" /><path d="m3 12 2 2 4-4" /><path d="m3 18 2 2 4-4" /><path d="M13 6h8" /><path d="M13 12h8" /><path d="M13 18h8" /></svg>
                                      </button>
                                      <button
                                        type="button"
                                        title={t["estudio.wsTitle"]}
                                        aria-label={`${t["estudio.wsTitle"]}: ${c.number}. ${c.title}`}
                                        disabled={openingId === c.id}
                                        onClick={(event) => {
                                          event.stopPropagation();
                                          void openWorkspace(book, c);
                                        }}
                                        onKeyDown={(event) => event.stopPropagation()}
                                        className="inline-flex h-11 w-11 items-center justify-center rounded-full text-ink/55 transition hover:bg-ice-soft hover:text-ice-deep disabled:opacity-50 dark:text-white/55 dark:hover:bg-white/10 dark:hover:text-ice-bright"
                                      >
                                        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" /></svg>
                                      </button>
                                    </>
                                  )}
                                  {book.role === "translator" && (
                                    <span aria-hidden="true" className="inline-flex h-11 w-11 items-center justify-center text-ink/40 dark:text-white/40">
                                      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m9 6 6 6-6 6" /></svg>
                                    </span>
                                  )}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
                {scopedQueueChapters(book).length > MAX_BODY_CHAPTERS && (
                  <p className="aks-meta mt-3">
                    {L(
                      `Pemeriksa memuat maks ${MAX_BODY_CHAPTERS} bab pertama.`,
                      `Checkers load at most the first ${MAX_BODY_CHAPTERS} chapters.`,
                    )}
                  </p>
                )}
              </StudioSection>
              </div>

              <div className="mt-6 border-t aks-divider pt-5 first:mt-0 first:border-t-0 first:pt-0">
              {!inWork && !visitedTabs.has("work") ? null : book.role === "translator" ? (
                <TranslatorWorkbench
                  key={book.contractId}
                  contractId={book.contractId}
                  chapterNumbers={scopedQueueChapters(book).map((c) => c.number)}
                  novelSlug={book.sourceNovel?.slug ?? book.novel.slug}
                  chaptersCount={book.terms.chaptersCount}
                  milestones={book.milestones}
                  deadlineAt={book.deadlineAt}
                  revisionsIncluded={book.revisionsIncluded}
                  revisionsUsed={book.revisionsUsed}
                  initialChapter={translatorChapter}
                  onDelivered={() => void load()}
                />
              ) : workChapter && workChapter.book.contractId === book.contractId ? (
                <StudioSection
                  title={`${t["estudio.wsTitle"]} — ${workChapter.chapter.number}. ${workChapter.chapter.title}`}
                >
                  <EditorWorkspace
                    key={`${workChapter.book.contractId}-${workChapter.chapter.id}`}
                    book={workChapter.book}
                    chapter={workChapter.chapter}
                    currentUserId={user.id}
                    body={workChapter.body}
                    terms={bookTerms}
                    onSubmitted={() => void load()}
                    onOpenSuggestionMode={() =>
                      openGuestRoom(workChapter.book, workChapter.chapter)
                    }
                  />
                </StudioSection>
              ) : (
                <StudioSection title={t["estudio.wsTitle"]}>
                  <EmptyState
                    title={t["estudio.wsEmptyTitle"]}
                    hint={t["estudio.wsEmptyHint"]}
                    action={
                      <button
                        type="button"
                        className={primaryButtonClass}
                        onClick={() => document.getElementById("editor-section-workspace")?.scrollIntoView({ behavior: "smooth", block: "start" })}
                      >
                        {L("Pilih Bab", "Pick a Chapter")}
                      </button>
                    }
                  />
                </StudioSection>
              )}
              </div>
              </div>
              <div className={inWork ? "" : "hidden"}>
              <h3 className="aks-h3 mt-8">{t["estudio.navTools"]}</h3>
              </div>

              <div className={section === "earnings" ? "" : "hidden"}>
              <div className="mt-6 border-t aks-divider pt-5 first:mt-0 first:border-t-0 first:pt-0">
              {/* Earnings forecast */}
              <StudioSection
                title={L("Proyeksi Penghasilan", "Earnings Forecast")}
                subtitle={L(
                  "Estimasi · bukan janji.",
                  "Estimate · not a promise.",
                )}
              >
                <div className="grid gap-3 sm:grid-cols-3">
                  {(
                    [
                      [L("Pembukaan bab", "Unlocks"), forecastUnlocks, setForecastUnlocks],
                      [L("Harga buka bab (koin)", "Unlock price (coins)"), forecastPrice, setForecastPrice],
                      [L("Bulan retainer", "Retainer months"), forecastMonths, setForecastMonths],
                    ] as [string, number, (n: number) => void][]
                  ).map(([label, value, setter]) => (
                    <label key={label} className={labelClass}>
                      {label}
                      <input
                        type="number"
                        min={0}
                        value={value}
                        onChange={(e) => setter(Math.max(0, Number(e.target.value) || 0))}
                        className={inputClass}
                      />
                    </label>
                  ))}
                </div>
                {forecast && (
                  <div className="mt-4 flex flex-wrap gap-x-10 gap-y-4 border-y aks-divider py-4">
                    {(["low", "base", "high"] as const).map((name) => {
                      const scenario = forecast.scenarios[name];
                      return (
                        <div key={name} className="min-w-0">
                          <p className="aks-stat-label">
                            {`${name === "low" ? L("Rendah", "Low") : name === "base" ? L("Dasar", "Base") : L("Tinggi", "High")} · ${formatCount(scenario.projectedUnlocks, lang)} ${L("pembukaan bab", "unlocks")}`}
                          </p>
                          <p className="mt-1 aks-stat-num">
                            {`${formatCount(scenario.totalCoins, lang)} ${t.coins}`}
                          </p>
                          <p className="aks-meta mt-1 max-w-xs">
                            {`${L("bagi hasil", "share")} ${formatCount(scenario.shareCoins, lang)} · retainer ${formatCount(scenario.retainerCoins, lang)} · escrow ${formatCount(scenario.fixedCoins, lang)}`}
                            {scenario.monthlyAverageCoins !== null &&
                              ` · ±${formatCount(Math.round(scenario.monthlyAverageCoins), lang)}/${L("bulan", "month")}`}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </StudioSection>
              </div>
              </div>
              <div className={inWork ? "" : "hidden"}>
              {/* Review checklist */}
              <div id="editor-checklist" className="mt-6 scroll-mt-24 border-t aks-divider pt-5 first:mt-0 first:border-t-0 first:pt-0">
              {checklist && checklistChapterId && (
                <StudioSection
                  title={`${L("Daftar Periksa Tinjauan", "Review Checklist")} — ${book.chapters.find((c) => c.id === checklistChapterId)?.number ?? ""}. ${book.chapters.find((c) => c.id === checklistChapterId)?.title ?? ""}`}
                  subtitle={L(
                    "Tersimpan lokal.",
                    "Stored locally.",
                  )}
                  actions={
                    <span className="aks-badge bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
                      {`${checklistProgress?.done}/${checklistProgress?.total} · ${checklistProgress?.percent}%`}
                    </span>
                  }
                >
                  <div className="grid gap-4 md:grid-cols-2">
                    {REVIEW_CATEGORIES.map((category) => (
                      <div key={category}>
                        <h3 className="aks-h3">
                          {`${REVIEW_CATEGORY_LABELS[category][lang]} `}
                          <span className="aks-meta">
                            {checklistProgress?.byCategory[category].percent}%
                          </span>
                        </h3>
                        <ul className="mt-2 divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
                          {checklist.items
                            .filter((item) => item.category === category)
                            .map((item) => (
                              <li key={item.id} className="px-1 py-3">
                                <label className="flex cursor-pointer items-start gap-2.5">
                                  <input
                                    type="checkbox"
                                    checked={item.done}
                                    onChange={() => persistChecklist(toggleReviewItem(checklist, item.id))}
                                    className="mt-1 h-5 w-5 shrink-0 accent-[#0369a1]"
                                  />
                                  <span className={`text-sm font-semibold leading-relaxed ${item.done ? "text-ink/45 line-through dark:text-white/45" : "text-ink/85 dark:text-white/85"}`}>
                                    {item.label[lang]}
                                  </span>
                                </label>
                                <input
                                  value={item.note}
                                  onChange={(e) => persistChecklist(setReviewItemNote(checklist, item.id, e.target.value))}
                                  placeholder={L("Catatan…", "Note…")}
                                  aria-label={L("Catatan checklist", "Checklist note")}
                                  className="aks-input mt-2"
                                />
                              </li>
                            ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </StudioSection>
              )}
              </div>
              </div>
              <div className={inWork ? "" : "hidden"}>
              <div className="mt-6 border-t aks-divider pt-5 first:mt-0 first:border-t-0 first:pt-0">
              {(inWork || visitedTabs.has("work")) && (
                <ManuscriptCheck novelSlug={book.novel.slug} novelId={book.novel.id} novelTitle={book.novel.title} />
              )}
              {/* Checkers */}
              <StudioSection
                title={L("Pemeriksa Naskah", "Manuscript Checkers")}
                subtitle={
                  bodies.length === 0
                    ? L("Muat teks dulu.", "Load the text first.")
                    : L(`Konsistensi Kata/Tokoh, tanda baca dialog, keterbacaan, dan ejaan style guide di ${bodies.length} bab.`, `Kata/Tokoh consistency, dialogue punctuation, readability, and style-guide spelling across ${bodies.length} chapters.`)
                }
              >
                {bodies.length > 0 && (
                  <div className="grid gap-5 lg:grid-cols-2">
                    <div>
                      <h3 className="aks-h3">
                        {L("Konsistensi", "Consistency")} ({consistency.length})
                      </h3>
                      {consistency.length === 0 ? (
                        <p className="aks-meta mt-2 font-semibold">{L("Tidak ada varian ejaan mencurigakan.", "No suspicious spelling variants.")}</p>
                      ) : (
                        <ul className="mt-2 divide-y divide-ink/10 border-y aks-divider text-sm dark:divide-white/10">
                          {consistency.slice(0, 25).map((issue, i) => (
                            <li key={i} className="px-1 py-2.5 font-medium text-ink/85 dark:text-white/85">
                              {`“${issue.variant}” → `}
                              <strong>{issue.suggestion}</strong>
                              {` · ${issue.totalCount}× · ${issue.chapters.map((c) => `${L("bab", "ch")} ${c.chapterNumber}`).join(", ")}`}
                            </li>
                          ))}
                        </ul>
                      )}
                      <h3 className="mt-5 aks-h3">
                        {L("Ejaan style guide", "Style-guide spelling")} ({spellingViolations.length})
                      </h3>
                      {spellingViolations.length === 0 ? (
                        <p className="aks-meta mt-2 font-semibold">{L("Tidak ada pelanggaran pilihan ejaan.", "No spelling-choice violations.")}</p>
                      ) : (
                        <ul className="mt-2 divide-y divide-ink/10 border-y aks-divider text-sm dark:divide-white/10">
                          {spellingViolations.map((v, i) => (
                            <li key={i} className="px-1 py-2.5 font-medium text-ink/85 dark:text-white/85">
                              “{v.found}” → <strong>{v.preferred}</strong> · {`${v.count}×`}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <div>
                      <h3 className="aks-h3">
                        {L("Tanda baca dialog", "Dialogue punctuation")} ({dialogueIssues.length})
                      </h3>
                      {dialogueIssues.length === 0 ? (
                        <p className="aks-meta mt-2 font-semibold">{L("Dialog rapi.", "Dialogue looks clean.")}</p>
                      ) : (
                        <ul className="mt-2 divide-y divide-ink/10 border-y aks-divider text-sm dark:divide-white/10">
                          {dialogueIssues.slice(0, 25).map((issue, i) => (
                            <li key={i} className="px-1 py-2.5 font-medium text-ink/85 dark:text-white/85">
                              <strong>{`${L("Bab", "Ch")} ${issue.chapterNumber} ¶${issue.paragraphIndex + 1}`}</strong>{` — ${issue.message[lang]}`}
                              <span className="aks-meta block truncate font-reader italic">{issue.excerpt}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                      <h3 className="mt-5 aks-h3">
                        {L("Keterbacaan per bab", "Readability per chapter")}
                      </h3>
                      <ul className="mt-2 divide-y divide-ink/10 border-y aks-divider text-sm dark:divide-white/10">
                        {readability.map(({ chapterNumber, hint }) => (
                          <li key={chapterNumber} className="flex flex-wrap items-center gap-2 px-1 py-2.5 font-medium text-ink/85 dark:text-white/85">
                            <strong>{`${L("Bab", "Ch")} ${chapterNumber} `}</strong>
                            <span className="aks-badge bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright">{`${hint.score} · ${hint.label[lang]}`}</span>
                            <span className="aks-meta">
                              {`±${hint.avgSentenceLength} ${L("kata/kalimat", "words/sentence")} · dialog ${hint.dialoguePercent}%`}
                            </span>
                            <span className="aks-meta w-full">{hint.hint[lang]}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                )}
              </StudioSection>
              </div>

              <div className="mt-6 border-t aks-divider pt-5 first:mt-0 first:border-t-0 first:pt-0">
              {/* Translator sudah punya termbase di workbench;
                  jangan tampilkan manajer yang sama dua kali.
                  Editor tetap di sini. */}
              {book.role === "editor" && (inWork || visitedTabs.has("work")) && (
                <TermbaseManager novelSlug={book.novel.slug} novelTitle={book.novel.title} />
              )}
              {/* Style guide */}
              <StudioSection
                title={`Style Guide — ${book.novel.title}`}
                subtitle={
                  guideSource === "server"
                    ? L("Di novel ini.", "On this novel.")
                    : L("Salinan lokal.", "Local copy.")
                }
                actions={
                  <button type="button" disabled={!guide || guideBusy} onClick={() => void saveGuide()} className={primaryButtonClass}>
                    {L("Simpan Style Guide", "Save Style Guide")}
                  </button>
                }
              >
                {!guide ? (
                  <SkeletonLines label={L("Memuat…", "Loading…")} lines={3} />
                ) : (
                  <div className="grid gap-5 lg:grid-cols-2">
                    <div>
                      <h3 className="aks-h3">{L("Pilihan ejaan", "Spelling choices")}</h3>
                      <ul className="mt-2 divide-y divide-ink/10 border-y aks-divider text-sm dark:divide-white/10">
                        {guide.spellingChoices.map((choice) => (
                          <li key={choice.preferred} className="flex items-center gap-2 px-1 py-2.5 font-medium text-ink/85 dark:text-white/85">
                            <span className="min-w-0 flex-1">
                              <strong>{choice.preferred}</strong>
                              {choice.avoid.length > 0 && <> ≠ {choice.avoid.join(", ")}</>}
                              {choice.note && <span className="aks-meta block">{choice.note}</span>}
                            </span>
                            <button
                              type="button"
                              aria-label={L("Hapus", "Remove")}
                              onClick={() => setGuide({ ...guide, spellingChoices: guide.spellingChoices.filter((c) => c.preferred !== choice.preferred) })}
                              className="aks-btn-danger aks-btn-sm shrink-0"
                            >
                              ×
                            </button>
                          </li>
                        ))}
                        {guide.spellingChoices.length === 0 && (
                          <li className="aks-meta px-1 py-2.5 font-semibold">{L("Belum ada.", "None yet.")}</li>
                        )}
                      </ul>
                      <div className="mt-3 grid gap-2 sm:grid-cols-3">
                        <input value={spellingForm.preferred} onChange={(e) => setSpellingForm({ ...spellingForm, preferred: e.target.value })} placeholder={L("Pilihan benar", "Preferred")} aria-label={L("Pilihan benar", "Preferred")} className={inputClass} />
                        <input value={spellingForm.avoid} onChange={(e) => setSpellingForm({ ...spellingForm, avoid: e.target.value })} placeholder={L("Hindari (pisah koma)", "Avoid (comma-separated)")} aria-label={L("Hindari", "Avoid")} className={inputClass} />
                        <button
                          type="button"
                          disabled={!spellingForm.preferred.trim()}
                          onClick={() => {
                            setGuide(upsertSpellingChoice(guide, {
                              preferred: spellingForm.preferred,
                              avoid: spellingForm.avoid.split(",").map((v) => v.trim()).filter(Boolean),
                              note: spellingForm.note,
                            }));
                            setSpellingForm({ preferred: "", avoid: "", note: "" });
                          }}
                          className={secondaryButtonClass}
                        >
                          {L("Tambah", "Add")}
                        </button>
                      </div>
                      <h3 className="mt-5 aks-h3">
                        {L("Glosarium (dari Kata)", "Glossary (from Kata)")} ({guide.glossary.length})
                      </h3>
                      <ul className="mt-2 max-h-64 divide-y divide-ink/10 overflow-y-auto border-y aks-divider text-sm dark:divide-white/10">
                        {guide.glossary.map((term) => (
                          <li key={term.term} className="px-1 py-2.5">
                            <strong className="font-reader text-[16px] font-semibold text-ink dark:text-white">{term.term}</strong>
                            <input
                              value={term.definition}
                              onChange={(e) =>
                                setGuide({
                                  ...guide,
                                  glossary: guide.glossary.map((g) =>
                                    g.term === term.term ? { ...g, definition: e.target.value } : g,
                                  ),
                                })
                              }
                              placeholder={L("Definisi…", "Definition…")}
                              aria-label={`${L("Definisi", "Definition")} ${term.term}`}
                              className="aks-input mt-1"
                            />
                          </li>
                        ))}
                        {guide.glossary.length === 0 && (
                          <li className="aks-meta px-1 py-2.5 font-semibold">{L("Belum ada kata untuk novel ini.", "No terms for this novel yet.")}</li>
                        )}
                      </ul>
                    </div>
                    <div>
                      <h3 className="aks-h3">{L("Catatan suara tokoh", "Character voice notes")}</h3>
                      <ul className="mt-2 max-h-80 divide-y divide-ink/10 overflow-y-auto border-y aks-divider dark:divide-white/10">
                        {guide.characterVoices.map((voice) => (
                          <li key={voice.characterId ?? voice.characterName} className="px-1 py-3">
                            <strong className="font-reader text-[16px] font-semibold text-ink dark:text-white">{voice.characterName}</strong>
                            <textarea
                              value={voice.voice}
                              onChange={(e) =>
                                setGuide(upsertCharacterVoice(guide, { ...voice, voice: e.target.value }))
                              }
                              rows={2}
                              placeholder={L("Suara tokoh: formal, kalimat pendek…", "Voice: formal, short sentences…")}
                              aria-label={`${L("Suara", "Voice")} ${voice.characterName}`}
                              className="aks-input mt-1"
                            />
                          </li>
                        ))}
                        {guide.characterVoices.length === 0 && (
                          <li className="aks-meta px-1 py-2.5 font-semibold">{L("Belum ada tokoh untuk novel ini.", "No characters for this novel yet.")}</li>
                        )}
                      </ul>
                      <label className={`${labelClass} mt-4`}>
                        {L("Catatan umum", "General notes")}
                        <textarea
                          value={guide.notes}
                          onChange={(e) => setGuide({ ...guide, notes: e.target.value })}
                          rows={3}
                          className={inputClass}
                        />
                      </label>
                    </div>
                  </div>
                )}
              </StudioSection>
              </div>

              <div className="mt-6 border-t aks-divider pt-5 first:mt-0 first:border-t-0 first:pt-0">
              {/* Manuscript search + dictionary */}
              <div className="grid gap-6 lg:grid-cols-2">
                <StudioSection
                  title={L("Cari di Manuskrip", "Manuscript Search")}
                  subtitle={bodies.length === 0 ? L("Muat teks bab dulu.", "Load chapter text first.") : L(`Di ${bodies.length} bab termuat.`, `Across ${bodies.length} loaded chapters.`)}
                >
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={L("Kata / frasa…", "Word / phrase…")}
                    aria-label={L("Cari di manuskrip", "Manuscript search")}
                    className={inputClass}
                  />
                  {searchResult && (
                    <>
                      <p className="mt-3 text-sm font-semibold text-ink dark:text-white">
                        {`${searchResult.total} ${L("hasil", "hit(s)")}${searchResult.truncated ? ` (${L("ditampilkan", "showing")} ${searchResult.hits.length})` : ""}`}
                      </p>
                      <ul className="mt-2 max-h-80 divide-y divide-ink/10 overflow-y-auto border-y aks-divider text-sm dark:divide-white/10">
                        {searchResult.hits.slice(0, 50).map((hit, i) => {
                          const chapter = book.chapters.find((c) => c.id === hit.chapterId);
                          return (
                            <li key={i}>
                              <button
                                type="button"
                                disabled={!chapter}
                                onClick={() => chapter && (book.role === "editor" ? openGuestRoom(book, chapter) : void openSuggestionMode(book, chapter))}
                                className="w-full px-1 py-2.5 text-left font-medium text-ink/85 transition hover:bg-ink/[0.03] dark:text-white/85 dark:hover:bg-white/[0.04]"
                              >
                                <strong>{`${L("Bab", "Ch")} ${hit.chapterNumber} ¶${hit.paragraphIndex + 1}`}</strong>{` — ${hit.snippet}`}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </>
                  )}
                </StudioSection>

                <StudioSection
                  title={L("Kamus Pribadi", "Personal Dictionary")}
                  subtitle={L(
                    "Tersimpan lokal.",
                    "Stored locally.",
                  )}
                >
                  <div className="flex gap-2">
                    <input
                      value={dictInput}
                      onChange={(e) => setDictInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && dictInput.trim()) {
                          persistDictionary(addDictionaryWords(dictionary, [dictInput], new Date().toISOString()));
                          setDictInput("");
                        }
                      }}
                      placeholder={L("Tambah kata…", "Add a word…")}
                      aria-label={L("Tambah kata kamus", "Add dictionary word")}
                      className={inputClass}
                    />
                    <button
                      type="button"
                      disabled={!dictInput.trim()}
                      onClick={() => {
                        persistDictionary(addDictionaryWords(dictionary, [dictInput], new Date().toISOString()));
                        setDictInput("");
                      }}
                      className={secondaryButtonClass}
                    >
                      {L("Tambah", "Add")}
                    </button>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {dictionary.words.map((word) => (
                      <button
                        key={word}
                        type="button"
                        title={L("Klik untuk hapus", "Click to remove")}
                        onClick={() => persistDictionary(removeDictionaryWords(dictionary, [word], new Date().toISOString()))}
                        className="min-h-[44px] rounded-md bg-ice-soft px-2.5 text-[13px] font-semibold text-ice-deep transition hover:bg-ice/25 dark:bg-ice/15 dark:text-ice-bright"
                      >
                        {word} ×
                      </button>
                    ))}
                    {dictionary.words.length === 0 && (
                      <p className="aks-meta font-semibold">{L("Kamus masih kosong.", "Dictionary is empty.")}</p>
                    )}
                  </div>
                  {unknownWords.length > 0 && (
                    <>
                      <h3 className="mt-4 aks-h3">{L("Kandidat kata baru", "New-word candidates")}</h3>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {unknownWords.map((unknown) => (
                          <button
                            key={unknown.normalized}
                            type="button"
                            onClick={() => persistDictionary(addDictionaryWords(dictionary, [unknown.word], new Date().toISOString()))}
                            className="min-h-[44px] rounded-md border border-ink/15 px-2.5 text-[13px] font-semibold text-ink/75 transition hover:border-ink/35 hover:text-ink dark:border-white/20 dark:text-white/75 dark:hover:text-white"
                          >
                            + {unknown.word} · {`${unknown.count}×`}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </StudioSection>
              </div>
              </div>
              </div>
            </>
          )}

      {/* No contracts yet: standalone tools + role panel live in
          Ruang Kerja instead of stacking under every section. */}
      {dashboard && books.length === 0 && inWork && (
        <>
          {inWork && (
            <div id="editor-section-workspace" className="mt-8 flex flex-wrap items-end justify-between gap-x-6 gap-y-2 scroll-mt-24">
              <h2 className="aks-h2">{L("Ruang Kerja", "Workspace")}</h2>
              <p className="aks-meta font-semibold">
                {L("Belum ada kontrak aktif", "No active contracts yet")}
              </p>
            </div>
          )}
          <p className="aks-meta mt-6 max-w-2xl">
            {`${t.hubNoContractTools} `}
            <button
              type="button"
              onClick={() => setSection("earnings")}
              className="aks-link"
            >
              {t.hubEarningsLink}
            </button>
          </p>
          <ManuscriptCheck />
          <TermbaseManager />
          {roleFilter === "translator" ? (
            <TranslatorRolePanel />
          ) : (
            <EditorRolePanel />
          )}
        </>
      )}
          <div className={section === "earnings" ? "" : "hidden"}>
            {(section === "earnings" || visitedTabs.has("stats")) && (
              <PayoutLinkCard />
            )}
          </div>
          {/* Role panel (catatan/glosarium & statistik): a Ruang
              Kerja sub-tab now, not its own top-level section. */}
          <div
            className={
              inWork && books.length > 0 ? "" : "hidden"
            }
          >
            <h3 className="aks-h3 mt-8">{roleFilter === "translator" ? L("Glosarium & Statistik", "Glossary & Stats") : L("Catatan & Statistik", "Notes & Stats")}</h3>
            {!(inWork || visitedTabs.has("work")) ? null : roleFilter === "translator" ? (
              <TranslatorRolePanel className="mt-0 !border-t-0 !pt-0" />
            ) : (
              <EditorRolePanel className="mt-0 !border-t-0 !pt-0" />
            )}
          </div>
          {inWork && roleFilter === "translator" && (
            <CreateAdaptationPanel kind="translation" />
          )}
        </div>
      )}

      {/* Lowongan: find work / track contracts. Reachable even
          when the dashboard failed to load. */}
      <div className={topTab === "offers" ? "mt-10 border-t aks-divider pt-5" : "hidden"}>
        <h2 className="aks-section-title">
          {L("Lowongan & Kontrak", "Jobs & Contracts")}
        </h2>
        <div className="mt-5 flex flex-wrap gap-2">
          <PendingLink href="/contracts" className={secondaryButtonClass}>
            {L("Semua Kontrak", "All Contracts")}
          </PendingLink>
        </div>
        {/* Bid pending saya = isi badge Penawaran. Kartu kontrak
            aktif tidak diulang di sini (sudah di Antrean). */}
        <h3 className="aks-h3 mt-8">
          {L("Tawaran Menunggu Keputusan Penulis", "Bids Awaiting the Writer")}
          {jobTotals.pending > 0 && (
            <span className="aks-badge ml-2 bg-ice-soft align-middle text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
              {jobTotals.pending}
            </span>
          )}
        </h3>
        {pendingBidsError && (
          <p role="alert" className="aks-meta mt-3 font-semibold text-danger dark:text-danger-bright">
            {`${L("Sebagian tawaran gagal dimuat.", "Some bids failed to load.")} `}
            <button
              type="button"
              onClick={() => setPendingBidsReload((k) => k + 1)}
              className="aks-link font-semibold"
            >
              {L("Coba lagi", "Retry")}
            </button>
          </p>
        )}
        {pendingBids === null && !error ? (
          <div
            aria-hidden="true"
            className="mt-3 h-20 animate-pulse rounded-2xl bg-ink/[0.03] dark:bg-white/5"
          />
        ) : !pendingBids || pendingBids.length === 0 ? (
          pendingBidsError ? null : (
            <p className="aks-meta mt-3">
              {error
                ? L(
                    "Tawaran gagal dimuat. Coba lagi dari tab Antrean.",
                    "Bids failed to load. Retry from the Queue tab.",
                  )
                : jobTotals.pending > 0
                ? L(
                    "Ada tawaran yang menunggu, tapi detailnya belum bisa ditampilkan.",
                    "There are pending bids, but their details could not be shown yet.",
                  )
                : L(
                    "Belum ada tawaran yang menunggu keputusan penulis.",
                    "No bids awaiting the writer's decision yet.",
                  )}
            </p>
          )
        ) : openPendingBids.length === 0 ? (
          <p className="aks-meta mt-3">
            {L(
              "Belum ada tawaran yang menunggu keputusan penulis.",
              "No bids awaiting the writer's decision yet.",
            )}
          </p>
        ) : (
          <ul className="aks-stagger aks-stagger-in mt-3 divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
            {openPendingBids.map(pendingBidRow)}
          </ul>
        )}
        {pendingBidsTruncated && (
          <p className="aks-meta mt-3 font-semibold">
            {L(
              "Daftar tawaran sangat panjang; yang ditampilkan yang terbaru.",
              "The bid list is very long; showing the newest ones.",
            )}
          </p>
        )}
        {deadPendingBids.length > 0 && (
          <>
            <h3 className="aks-h3 mt-8">
              {L("Tawaran di Lowongan Tertutup", "Bids on Closed Jobs")}
            </h3>
            <p className="aks-meta mt-1">
              {L(
                "Lowongan ini sudah terisi/dibatalkan, tawaranmu tidak lagi menunggu keputusan. Tarik untuk membersihkannya.",
                "These jobs are filled/cancelled, so your bid is no longer awaiting a decision. Withdraw it to clear it.",
              )}
            </p>
            <ul className="mt-3 divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
              {deadPendingBids.map(pendingBidRow)}
            </ul>
          </>
        )}
      </div>

      {/* Dashboard failed / still loading: the role panel stays
          reachable in Ruang Kerja. */}
      {!dashboard &&
        inWork &&
        (roleFilter === "translator" ? (
          <TranslatorRolePanel />
        ) : (
          <EditorRolePanel />
        ))}

    </EditorStudioFrame>

      {/* Suggestion mode overlay — same UI for editor/translator */}
      {openChapter && (
        <div
          className="aks-fade-in fixed inset-0 z-modal flex flex-col bg-white dark:bg-graphite"
          role="dialog"
          aria-modal="true"
          aria-label={L("Mode Saran", "Suggestion Mode")}
        >
          <SuggestionModePanel
            slug={openChapter.book.novel.slug}
            chapterId={openChapter.chapter.id}
            chapterTitle={`${openChapter.book.novel.title} · ${openChapter.chapter.number}. ${openChapter.chapter.title}`}
            initialBody={openChapter.body}
            currentUserId={user.id}
            isNovelAuthor={false}
            onClose={() => {
              setOpenChapter(null);
              void load();
            }}
            fetchBody={() => fetchBodyFor(openChapter.book, openChapter.chapter)}
          />
        </div>
      )}
    </>
  );
}
