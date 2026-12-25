"use client";

// Reader (Maulana, 2026-12-13): infinite scroll — scrolling near the
// bottom auto-loads and appends the next chapter, with the logo
// taking a book from the shelf as the transition. No page-navigation
// "Bab Berikutnya" / "Kembali ke Novel" buttons; the sticky bar's
// thumb-reach "Berikutnya" (mobile-first audit, 2026-12-17) only
// jumps to / appends the next chapter in place. Locked next chapter
// stops the scroll with an unlock card; the last chapter ends with
// logo + recommendations.

import Link from "@/components/LocaleLink";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  placePopover,
  POPOVER_WIDTH,
  type Placement,
} from "@/lib/popoverPlacement";
import {
  ApiError,
  completeReading,
  deleteComment,
  fetchChapterComments,
  fetchChapterContent,
  fetchChapterList,
  fetchHomeFeed,
  fetchParagraphComments,
  postComment,
  reportBehaviorSignal,
  sendHeartbeat,
  unlockChapter,
  type ChapterComment,
  type ChapterContent,
} from "@/lib/api";
import { AdultHiddenCard } from "@/components/AdultContentGate";
import { useConfirm } from "@/components/ConfirmDialog";
import { LikeButton } from "@/components/LikeButton";
import { GiftButton } from "@/components/GiftButton";
import { ShareNovelButton } from "@/components/ShareNovel";
import { NovelCard } from "@/components/NovelCard";
import { AudiobookSheetButton } from "@/components/AdaptationUi";
import { ReportButton } from "@/components/ReportButton";
import { FramedAvatar, NameBadges } from "@/components/AchievementBadge";
import { useAuth } from "@/lib/auth";
import {
  FormattedParagraph,
  shouldIndentParagraph,
  formatChapterTitle,
  stripMarkup,
} from "@/lib/formatChapter";
import { checkInToast } from "@/lib/checkInToast";
import { copyAttribution, encodeWatermark } from "@/lib/watermark";
import {
  classifyChapterError,
  throttleCooldownSeconds,
} from "@/lib/readerAccess";
import { formatCount, useI18n } from "@/lib/i18n";
import { localizeHref, stripLocalePrefix, withLocale } from "@/lib/locale";
import { useLibrary } from "@/lib/library";
import { LogoMark } from "@/components/Logo";
import { ThemeToggle } from "@/components/ThemeToggle";
import {
  mockChapterBody,
  mockChapters,
  mockNovelBySlug,
  type ChapterSummary,
  type Novel,
} from "@/lib/mock";
import {
  currentSegmentIndex,
  isInfiniteScrollIdentityChange,
  isPaywalledChapter,
  isReservedReaderHash,
  mayRenderChapterContent,
  nextChapterNumber,
  parseReaderHashPercent,
  parseReaderPosition,
  readerHashForPercent,
  readerNextAction,
  scrollTopForPercent,
  segmentScrollPercent,
  segmentsToCollapse,
  shouldLoadNext,
} from "@/lib/readerScroll";

interface ReaderClientProps {
  slug: string;
  number: number;
}

interface Segment {
  number: number;
  content: ChapterContent;
  mock: boolean;
  comments: ChapterComment[] | null;
  paragraphCounts: Record<number, number>;
  commentsOpen: boolean;
  collapsed: boolean;
  collapsedHeight: number;
}

type TailState =
  | { kind: "idle" }
  | { kind: "loading"; number: number }
  | { kind: "locked"; number: number; chapterId: string; cost: number; mock: boolean }
  | { kind: "adult"; number: number }
  | { kind: "login"; number: number }
  | { kind: "staff"; number: number }
  | { kind: "notfound"; number: number }
  | { kind: "ratelimited"; number: number; retryAfterSeconds: number | null }
  | { kind: "error"; number: number }
  | { kind: "end" };

type InitialState =
  | { kind: "loading" }
  | { kind: "locked"; chapterId: string; cost: number; mock: boolean }
  | { kind: "adult" }
  | { kind: "login" }
  | { kind: "staff" }
  | { kind: "notfound" }
  | { kind: "ratelimited"; retryAfterSeconds: number | null }
  | { kind: "ready" }
  | { kind: "error" };

interface ReadSession {
  /** Owner identity: a heartbeat session belongs to exactly one
   *  user + novel + chapter and is never reused across any of them. */
  userId: string;
  slug: string;
  chapterId: string;
  sessionId?: string;
  heartbeatCount: number;
  maxScroll: number;
  startedAt: number;
  lastHeartbeatAt: number;
  backoff: boolean;
  completeAttempted: boolean;
  completeInFlight: boolean;
}

const HEARTBEAT_INTERVAL_MS = 30_000;
const MIN_READ_SECONDS = 60;
const MIN_SCROLL_PERCENT = 80;

// Anti-copy kasual untuk isi bab (Maulana, 2026-12-17): seleksi
// dimatikan lewat CSS (select-none + -webkit-touch-callout di wadah
// bab), copy/cut/context menu/drag diblokir di sini. Batas jujur:
// ini hanya menghentikan select-copy biasa — screenshot, OCR,
// devtools, view-source, dan respons jaringan tetap bisa mengambil
// teks yang memang sudah terkirim ke browser pembaca. Perlindungan
// aslinya tetap paywall + login + throttle di server. Komentar
// paragraf tidak terpengaruh: tombolnya tetap bisa diklik dan panel
// komentar dirender di luar wadah terproteksi ini.
function preventChapterCopy(event: { preventDefault: () => void }) {
  event.preventDefault();
}

// Copy trap (2026-12-18): copy stays blocked as before, but if a
// selection somehow reaches the clipboard (selection forced via
// devtools, some mobile browsers), the clipboard payload gets a
// Novelovia attribution + the invisible per-reader watermark
// appended, so pasted text names its source. Repeated attempts
// are counted and, past a threshold, recorded as an anti-abuse
// behavior signal (evidence only, admin decides, no auto-ban).
const BEHAVIOR_SIGNAL_THRESHOLD = 3;

type BehaviorKind = "copy_attempt" | "context_menu";

function makeChapterCopyProtectionProps(input: {
  novelTitle: string;
  novelId: string;
  watermark?: string;
  onAttempt: (kind: BehaviorKind) => void;
}) {
  return {
    onCopy: (event: React.ClipboardEvent) => {
      input.onAttempt("copy_attempt");
      const selected = window.getSelection()?.toString() ?? "";
      if (selected.trim().length > 0) {
        event.clipboardData.setData(
          "text/plain",
          selected + copyAttribution(input),
        );
      }
      event.preventDefault();
    },
    onCut: (event: React.ClipboardEvent) => {
      input.onAttempt("copy_attempt");
      event.preventDefault();
    },
    onContextMenu: (event: React.MouseEvent) => {
      input.onAttempt("context_menu");
      event.preventDefault();
    },
    onDragStart: preventChapterCopy,
    // Keyboard selection/copy inside the chapter body: block
    // Ctrl/Cmd+A/C/X so there is no keyboard loophole around
    // select-none. Other shortcuts (find, navigation) untouched.
    onKeyDown: (event: React.KeyboardEvent) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        ["a", "c", "x"].includes(event.key.toLowerCase())
      ) {
        input.onAttempt("copy_attempt");
        event.preventDefault();
      }
    },
  };
}

function CommentIcon({ className = "h-[18px] w-[18px]" }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5Z" />
    </svg>
  );
}

function CommentList({
  comments,
  currentUserId,
  lang,
  deleteLabel,
  onDelete,
  onReply,
  highlightedId,
}: {
  comments: ChapterComment[];
  currentUserId?: string;
  lang: string;
  deleteLabel: string;
  onDelete: (comment: ChapterComment) => void;
  onReply?: (parent: ChapterComment, body: string) => Promise<boolean>;
  highlightedId?: string | null;
}) {
  const [replyToId, setReplyToId] = useState<string | null>(null);
  const byId = new Map(comments.map((c) => [c.id, c]));
  const roots = comments.filter((c) => !c.parentId || !byId.has(c.parentId));
  const childrenOf = (id: string) => comments.filter((c) => c.parentId === id);
  const ordered: { c: ChapterComment; depth: number }[] = [];
  const walk = (c: ChapterComment, depth: number) => {
    ordered.push({ c, depth: Math.min(depth, 3) });
    for (const child of childrenOf(c.id)) walk(child, depth + 1);
  };
  for (const root of roots) walk(root, 0);
  const fmt = new Intl.DateTimeFormat(lang === "id" ? "id-ID" : "en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  return (
    <ul className="divide-y divide-ink/[0.07] dark:divide-white/[0.07]">
      {ordered.map(({ c, depth }) => (
        <li
          key={c.id}
          id={`comment-${c.id}`}
          style={depth ? { marginLeft: `calc(${depth} * clamp(12px, 4vw, 28px))` } : undefined}
          className={`flex scroll-mt-24 gap-3 py-4 first:pt-0 last:pb-0 ${
            highlightedId === c.id
              ? "-mx-2 rounded-md bg-ice-soft/60 px-2 dark:bg-ice/10"
              : ""
          }`}
        >
          <FramedAvatar summary={c.author.achievements}>
          <span
            aria-hidden="true"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink/[0.05] font-reader text-sm font-semibold text-ink/70 dark:bg-white/[0.08] dark:text-white/75"
          >
            {(c.author.displayName.trim()[0] ?? "?").toUpperCase()}
          </span>
          </FramedAvatar>
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
              <strong className="font-semibold text-ink dark:text-white">
                {c.author.displayName}
              </strong>
              <NameBadges summary={c.author.achievements} />
              <time className="aks-meta">
                {fmt.format(new Date(c.createdAt))}
              </time>
              {currentUserId === c.author.id && (
                <button
                  type="button"
                  onClick={() => onDelete(c)}
                  className="ml-auto inline-flex min-h-[44px] items-center rounded-md px-2.5 text-[13px] font-semibold text-danger transition hover:bg-danger-soft dark:text-danger-bright dark:hover:bg-danger/10"
                >
                  {deleteLabel}
                </button>
              )}
              {currentUserId !== c.author.id && (
                <span className="ml-auto">
                  <ReportButton targetType="comment" targetId={c.id} />
                </span>
              )}
            </p>
            <p className="mt-1 whitespace-pre-wrap break-words text-[15px] leading-[1.7] text-ink/85 dark:text-white/85">
              {c.body}
            </p>
            {onReply && currentUserId && (
              <button
                type="button"
                aria-expanded={replyToId === c.id}
                onClick={() => setReplyToId(replyToId === c.id ? null : c.id)}
                className="mt-1 inline-flex min-h-[44px] items-center rounded-md px-2 text-[13px] font-semibold text-ice-deep transition hover:bg-ice-soft dark:text-ice-bright dark:hover:bg-ice/10"
              >
                {lang === "id" ? "Balas" : "Reply"}
              </button>
            )}
            {onReply && replyToId === c.id && (
              <CommentComposer
                placeholder={lang === "id" ? `Balas ${c.author.displayName}…` : `Reply to ${c.author.displayName}…`}
                submitLabel={lang === "id" ? "Kirim Balasan" : "Send Reply"}
                submittingLabel={lang === "id" ? "Mengirim…" : "Sending…"}
                onSubmit={async (body) => {
                  const ok = await onReply(c, body);
                  if (ok) setReplyToId(null);
                  return ok;
                }}
              />
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

function CommentComposer({
  placeholder,
  submitLabel,
  submittingLabel,
  onSubmit,
}: {
  placeholder: string;
  submitLabel: string;
  submittingLabel: string;
  onSubmit: (body: string) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  async function submit() {
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    const ok = await onSubmit(body);
    setSending(false);
    if (ok) setDraft("");
  }
  return (
    <div className="mt-4">
      <textarea
        value={draft}
        onChange={(e) => setDraft(e.target.value.slice(0, 1000))}
        placeholder={placeholder}
        rows={3}
        maxLength={1000}
        className="aks-input mt-0 resize-y px-3.5 py-3 dark:bg-graphite-raised"
      />
      <div className="mt-2 flex items-center justify-between">
        <span className="aks-meta tabular-nums">
          {draft.length}/1000
        </span>
        <button
          type="button"
          onClick={() => void submit()}
          disabled={sending || draft.trim().length === 0}
          className="aks-btn-primary disabled:opacity-50"
        >
          {sending ? submittingLabel : submitLabel}
        </button>
      </div>
    </div>
  );
}

/** Novelovia logo for chapter transitions (theme-aware). */
function LogoTransition({ label, small = false }: { label: string; small?: boolean }) {
  return (
    <div role="status" aria-label={label} className="flex flex-col items-center py-8 text-center">
      <span className="relative inline-block">
        <LogoMark className={`relative ${small ? "h-14 w-14" : "h-20 w-20"}`}
        />
      </span>
      {label !== "" && (
      <p className="aks-meta mt-2 flex items-baseline justify-center gap-1">
        {label.replace(/…|\.\.\./g, "")}…
      </p>
      )}
    </div>
  );
}

type FetchResult =
  | { kind: "ready"; segment: Segment }
  | { kind: "locked"; chapterId: string; cost: number; mock: boolean }
  | { kind: "adult" }
  | { kind: "staff" }
  | { kind: "notfound" }
  | { kind: "ratelimited"; retryAfterSeconds: number | null }
  | { kind: "error" }
  | { kind: "unauthorized" };

export function ReaderClient({ slug, number }: ReaderClientProps) {
  const { t, lang } = useI18n();
  const { user, loading: authLoading, balance, setBalance, refreshBalance, checkIn, checkedInToday, logout } = useAuth();
  const { noteProgress } = useLibrary();
  const confirm = useConfirm();

  const [initial, setInitial] = useState<InitialState>({ kind: "loading" });
  const [segments, setSegments] = useState<Segment[]>([]);
  const [tail, setTail] = useState<TailState>({ kind: "idle" });
  const [chapters, setChapters] = useState<ChapterSummary[]>([]);
  const [chaptersLoaded, setChaptersLoaded] = useState(false);
  const [chaptersMock, setChaptersMock] = useState(false);
  const [chaptersError, setChaptersError] = useState(false);
  const [chaptersReloadKey, setChaptersReloadKey] = useState(0);
  const [recommendationsMock, setRecommendationsMock] = useState(false);
  const [currentNumber, setCurrentNumber] = useState(number);
  const [scrollPercent, setScrollPercent] = useState(0);
  const [recommendations, setRecommendations] = useState<Novel[]>([]);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  // 429 cooldown countdown: retry stays disabled until it ends
  // so neither the reader nor a tapping finger hammers the
  // throttle (which only extends it).
  const [throttleWait, setThrottleWait] = useState(0);
  const throttleKey =
    initial.kind === "ratelimited"
      ? `initial:${initial.retryAfterSeconds ?? ""}`
      : tail.kind === "ratelimited"
        ? `tail:${tail.number}:${tail.retryAfterSeconds ?? ""}`
        : null;
  useEffect(() => {
    if (!throttleKey) {
      setThrottleWait(0);
      return;
    }
    const retryAfter =
      initial.kind === "ratelimited"
        ? initial.retryAfterSeconds
        : tail.kind === "ratelimited"
          ? tail.retryAfterSeconds
          : null;
    setThrottleWait(throttleCooldownSeconds(retryAfter));
    const timer = window.setInterval(
      () => setThrottleWait((w) => Math.max(0, w - 1)),
      1000,
    );
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [throttleKey]);
  const [checkingIn, setCheckingIn] = useState(false);
  const [rewardMsg, setRewardMsg] = useState<string | null>(null);
  const [commentsError, setCommentsError] = useState(false);
  const [activePara, setActivePara] = useState<{
    chapterId: string;
    chapterNumber: number;
    index: number;
    text: string;
  } | null>(null);
  const [paraComments, setParaComments] = useState<ChapterComment[]>([]);
  const [paraLoading, setParaLoading] = useState(false);
  const [tappedPara, setTappedPara] = useState<string | null>(null);
  const paraAnchorRef = useRef<HTMLElement | null>(null);
  const paraPanelRef = useRef<HTMLDivElement | null>(null);
  const [paraPlacement, setParaPlacement] = useState<Placement | null>(null);
  const [paraIsSheet, setParaIsSheet] = useState(false);
  // Reader font scale (persisted): 0.9 / 1 / 1.1 / 1.25 steps.
  const [fontScale, setFontScale] = useState(1);
  // Sheet kenyamanan (audit UI 2026-12-16): jarak baris + lebar
  // teks, sama-sama persisten seperti ukuran huruf.
  const [lineHeight, setLineHeight] = useState(1.8);
  const [textWidth, setTextWidth] = useState<"sempit" | "sedang" | "lebar">("sedang");
  const [comfortOpen, setComfortOpen] = useState(false);
  const [chapterSheetOpen, setChapterSheetOpen] = useState(false);
  const [chapterQuery, setChapterQuery] = useState("");
  // Opening Daftar Bab lands on the chapter being read instead of
  // forcing a scroll from bab 1 on long novels.
  useEffect(() => {
    if (!chapterSheetOpen) return;
    const timer = window.setTimeout(() => {
      document
        .getElementById(`reader-chapter-${currentRef.current}`)
        ?.scrollIntoView({ block: "center" });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [chapterSheetOpen]);
  // Floating reader bar (Rizieq, 2026-12-18): sinks while
  // scrolling down, rises on scroll up / swipe from bottom edge,
  // same pattern as the home bottom nav.
  const [barVisible, setBarVisible] = useState(true);
  useEffect(() => {
    let lastY = window.scrollY;
    let ticking = false;
    function onScroll() {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        const y = window.scrollY;
        const delta = y - lastY;
        if (y < 80) setBarVisible(true);
        else if (delta > 8) setBarVisible(false);
        else if (delta < -8) setBarVisible(true);
        if (Math.abs(delta) > 8) lastY = y;
      });
    }
    let touchStartY: number | null = null;
    function onTouchStart(e: TouchEvent) {
      const touch = e.touches[0];
      touchStartY =
        touch && touch.clientY > window.innerHeight - 56 ? touch.clientY : null;
    }
    function onTouchMove(e: TouchEvent) {
      if (touchStartY === null) return;
      const touch = e.touches[0];
      if (touch && touchStartY - touch.clientY > 24) {
        setBarVisible(true);
        touchStartY = null;
      }
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
    };
  }, []);
  // Deep link from the author comments inbox:
  // ?comment=<id>[&paragraph=<n>]#comment-<id>
  const [deepLinkComment, setDeepLinkComment] = useState<{
    id: string;
    paragraph: number | null;
  } | null>(null);
  const deepLinkHandledRef = useRef(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const id = params.get("comment");
    if (!id) return;
    const rawParagraph = params.get("paragraph");
    const paragraph =
      rawParagraph !== null && /^\d+$/.test(rawParagraph)
        ? Number.parseInt(rawParagraph, 10)
        : null;
    setDeepLinkComment({ id, paragraph });
  }, []);
  useEffect(() => {
    const saved = Number(localStorage.getItem("novelovia-reader-font"));
    if ([0.9, 1, 1.1, 1.25].includes(saved)) setFontScale(saved);
    const savedLine = Number(localStorage.getItem("novelovia-reader-line"));
    if ([1.65, 1.8, 2].includes(savedLine)) setLineHeight(savedLine);
    const savedWidth = localStorage.getItem("novelovia-reader-width");
    if (savedWidth === "sempit" || savedWidth === "sedang" || savedWidth === "lebar") {
      setTextWidth(savedWidth);
    }
  }, []);
  function changeLineHeight(value: number) {
    setLineHeight(value);
    localStorage.setItem("novelovia-reader-line", String(value));
  }
  function changeTextWidth(value: "sempit" | "sedang" | "lebar") {
    setTextWidth(value);
    localStorage.setItem("novelovia-reader-width", value);
  }
  // Esc menutup sheet kenyamanan / daftar bab dari bar bawah.
  useEffect(() => {
    if (!comfortOpen && !chapterSheetOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setComfortOpen(false);
        setChapterSheetOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [comfortOpen, chapterSheetOpen]);
  function changeFont(delta: number) {
    const steps = [0.9, 1, 1.1, 1.25];
    const i = Math.min(steps.length - 1, Math.max(0, steps.indexOf(fontScale) + delta));
    setFontScale(steps[i]);
    localStorage.setItem("novelovia-reader-font", String(steps[i]));
  }

  const segmentRefs = useRef(new Map<number, HTMLElement>());
  // Repeated copy/context-menu attempts in the reader become one
  // anti-abuse behavior signal per kind per session (threshold
  // first, so a stray right-click records nothing).
  const behaviorAttemptsRef = useRef<Record<BehaviorKind, number>>({
    copy_attempt: 0,
    context_menu: 0,
  });
  const behaviorReportedRef = useRef<Record<BehaviorKind, boolean>>({
    copy_attempt: false,
    context_menu: false,
  });
  const noteBehaviorAttempt = useCallback(
    (kind: BehaviorKind, chapterId?: string) => {
      behaviorAttemptsRef.current[kind] += 1;
      if (
        behaviorAttemptsRef.current[kind] >= BEHAVIOR_SIGNAL_THRESHOLD &&
        !behaviorReportedRef.current[kind]
      ) {
        behaviorReportedRef.current[kind] = true;
        void reportBehaviorSignal(kind, chapterId).catch(() => undefined);
      }
    },
    [],
  );
  // Keyboard loophole closure: Ctrl/Cmd+A/C/X anywhere in the
  // reader (outside inputs/comment boxes) is blocked + counted,
  // so select-none cannot be bypassed from the keyboard.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      if (!["a", "c", "x"].includes(event.key.toLowerCase())) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      noteBehaviorAttempt("copy_attempt");
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [noteBehaviorAttempt]);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const sessionsRef = useRef(new Map<string, ReadSession>());
  const loadingNextRef = useRef(false);
  const loadingNextTokenRef = useRef(0);
  // Identity every async completion is bound to. Account switch,
  // novel switch, or chapter navigation changes it, and stale
  // completions (content, comments, heartbeat, unlock, balance)
  // are dropped instead of landing on the new identity's screen.
  const userId = user?.id ?? null;
  const identity = `${userId ?? "anon"}:${slug}:${number}`;
  const identityRef = useRef(identity);
  identityRef.current = identity;
  const mockLabel =
    lang === "id"
      ? "Data contoh (offline) — API tidak terhubung, ini bukan data asli."
      : "Sample data (offline) — API unreachable, this is not real data.";
  const segmentsRef = useRef<Segment[]>([]);
  segmentsRef.current = segments;
  const chaptersRef = useRef<ChapterSummary[]>([]);
  chaptersRef.current = chapters;
  const currentRef = useRef(number);
  const progressMarkRef = useRef<{ number: number; mark: number }>({ number, mark: 0 });
  // Refresh restore: the URL already carries the ACTIVE chapter
  // (replaceState below), but the browser's own scroll restoration
  // is useless here — content loads async and earlier chapters are
  // not in the DOM after a refresh. Persist {chapter, percent}
  // per novel and re-apply it once the initial chapter renders.
  const positionKey = `novelovia:reader-pos:${slug}`;
  const positionSavedAtRef = useRef(0);
  const positionRestoredForRef = useRef<string | null>(null);
  const lastPositionRef = useRef<{ number: number; percent: number } | null>(null);
  const savePosition = useCallback(
    (chapterNumber: number, percent: number, force = false) => {
      const now = Date.now();
      if (!force && now - positionSavedAtRef.current < 500) return;
      positionSavedAtRef.current = now;
      try {
        window.sessionStorage.setItem(
          positionKey,
          JSON.stringify({ number: chapterNumber, percent: Math.round(percent) }),
        );
      } catch {
        // Private mode: refresh falls back to chapter top.
      }
    },
    [positionKey],
  );

  const returnPath = `/novel/${slug}/chapter/${currentNumber}`;

  // Tab title follows the chapter actually being read (infinite
  // scroll), matching the URL replaceState in the scroll tracker.
  useEffect(() => {
    const seg = segments.find((s) => s.number === currentNumber) ?? segments[0];
    if (!seg) return;
    const label = seg.content.chapter.chapterLabel ?? (lang === "id" ? "Bab" : "Chapter");
    // seg.number, not currentNumber: the fallback segment must not
    // wear another chapter's number in the tab title.
    document.title = `${seg.content.novel.title} — ${label} ${seg.number} — Novelovia`;
  }, [segments, currentNumber, lang]);

  const recomputeParaPlacement = useCallback(() => {
    const anchor = paraAnchorRef.current;
    if (!anchor) return;
    const sheet = window.innerWidth < 640;
    setParaIsSheet(sheet);
    if (sheet) {
      setParaPlacement(null);
      return;
    }
    const rect = anchor.getBoundingClientRect();
    const panelHeight = paraPanelRef.current?.offsetHeight ?? 440;
    setParaPlacement(placePopover(rect, panelHeight, window.innerWidth, window.innerHeight));
  }, []);

  // Hard reset on account/novel/chapter change: the previous
  // identity's unlocked text, sessions, and progress marks must
  // never be visible to (or credited to) the next identity.
  const resetIdentityRef = useRef(identity);
  const resetPartsRef = useRef({ userId, slug, number });
  useEffect(() => {
    if (resetIdentityRef.current === identity) return;
    const prevParts = resetPartsRef.current;
    resetIdentityRef.current = identity;
    resetPartsRef.current = { userId, slug, number };
    // Infinite-scroll URL sync is not a navigation: the tracker
    // replaceState()s the path to the appended chapter, Next syncs
    // that into new route params, and this component re-renders
    // with the new number. Hard-resetting here cleared the
    // appended chapter and bounced the reader back to the
    // previous chapter's end ("scroll ke bawah gak lanjut").
    // Adopt the number and keep segments/sessions/position.
    if (
      isInfiniteScrollIdentityChange(
        prevParts,
        { userId, slug, number },
        segmentsRef.current.map((s) => s.number),
      )
    ) {
      currentRef.current = number;
      setCurrentNumber(number);
      // The reader is already at the right spot; do not let the
      // refresh-restore effect re-apply a stored position.
      positionRestoredForRef.current = identity;
      return;
    }
    sessionsRef.current.clear();
    loadingNextTokenRef.current += 1;
    loadingNextRef.current = false;
    setSegments([]);
    setTail({ kind: "idle" });
    setInitial({ kind: "loading" });
    setCurrentNumber(number);
    currentRef.current = number;
    setActionMsg(null);
    setRewardMsg(null);
    setActivePara(null);
    setRecommendations([]);
    setRecommendationsMock(false);
  }, [identity, number, slug, userId]);

  const fetchSegmentOnce = useCallback(
    async (chapterNumber: number): Promise<FetchResult> => {
      try {
        const content = await fetchChapterContent(slug, chapterNumber);
        // Fail closed (paywall bypass fix): paywalled chunks that
        // arrive without the backend's explicit access grant are
        // dropped, never rendered — initial chapter and infinite-
        // scroll next chapter alike. The unlock card takes over.
        if (!mayRenderChapterContent(content.chapter)) {
          void refreshBalance();
          return {
            kind: "locked",
            chapterId: content.chapter.id,
            cost: content.chapter.unlockCostCoins,
            mock: false,
          };
        }
        return {
          kind: "ready",
          segment: {
            number: chapterNumber,
            content,
            mock: false,
            comments: null,
            paragraphCounts: {},
            commentsOpen: false,
            collapsed: false,
            collapsedHeight: 0,
          },
        };
      } catch (err) {
        if (err instanceof ApiError) {
          // Definitive answers get honest states (lib/readerAccess):
          // adult gate, paywall, staff console card, login gate
          // (reading requires an account), missing chapter, and
          // 429 throttle with its Retry-After so the UI waits
          // instead of retrying aggressively.
          const kind = classifyChapterError(err.status, err.code);
          if (kind === "locked") {
            if (userId) void refreshBalance();
            const summary = chaptersRef.current.find(
              (c) => c.number === chapterNumber,
            );
            return {
              kind: "locked",
              chapterId: String(err.data.chapter_id ?? summary?.id ?? ""),
              cost: Number(
                err.data.unlock_cost_coins ?? summary?.unlockCostCoins ?? 0,
              ),
              mock: false,
            };
          }
          if (kind === "login") return { kind: "unauthorized" };
          if (kind === "ratelimited") {
            return {
              kind: "ratelimited",
              retryAfterSeconds: err.retryAfterSeconds,
            };
          }
          return { kind };
        }
        // Network failure: mock fallback for seed chapters (offline UI).
        const novel = mockNovelBySlug(slug);
        const body = mockChapterBody(slug, chapterNumber);
        const summary = mockChapters(slug).find((c) => c.number === chapterNumber);
        if (novel && body && summary) {
          if (isPaywalledChapter(summary)) {
            return { kind: "locked", chapterId: summary.id, cost: summary.unlockCostCoins, mock: true };
          }
          return {
            kind: "ready",
            segment: {
              number: chapterNumber,
              mock: true,
              comments: null,
              paragraphCounts: {},
              commentsOpen: false,
              collapsed: false,
              collapsedHeight: 0,
              content: {
                novel: {
                  id: novel.id,
                  slug: novel.slug,
                  title: novel.title,
                  language: novel.language,
                  authorId: novel.author.id,
                  authorName: novel.author.displayName,
                  likesCount: novel.likesCount,
                  likedByMe: novel.likedByMe,
                  ratingPercent: novel.ratingPercent,
                  likeRating: novel.likeRating,
                },
                chapter: {
                  id: summary.id,
                  number: summary.number,
                  chapterLabel: summary.chapterLabel,
                  title: summary.title,
                  isLocked: false,
                  unlockCostCoins: 0,
                  wordCount: summary.wordCount,
                  publishedAt: summary.publishedAt,
                },
                chunks: [body],
                chunkCount: 1,
              },
            },
          };
        }
        return { kind: "error" };
      }
    },
    [slug, refreshBalance, userId],
  );

  // In-flight dedupe: StrictMode double-effects, the observer
  // firing alongside its manual check, and remounts must share
  // ONE chapter request per identity+chapter — duplicate content
  // requests are exactly what trips the reader throttle during
  // normal reading.
  const segmentInFlightRef = useRef(new Map<string, Promise<FetchResult>>());
  const fetchSegment = useCallback(
    (chapterNumber: number): Promise<FetchResult> => {
      const key = `${identityRef.current}:${chapterNumber}`;
      const existing = segmentInFlightRef.current.get(key);
      if (existing) return existing;
      const promise = fetchSegmentOnce(chapterNumber).finally(() => {
        if (segmentInFlightRef.current.get(key) === promise) {
          segmentInFlightRef.current.delete(key);
        }
      });
      segmentInFlightRef.current.set(key, promise);
      return promise;
    },
    [fetchSegmentOnce],
  );

  const commentsInFlightRef = useRef(new Set<string>());
  const loadSegmentComments = useCallback((segment: Segment) => {
    // Comments require an account; guests get the sign-in prompt
    // in the panel, not a doomed request + error banner. Dedupe
    // per chapter so appended segments never refetch comments.
    if (segment.mock || !userId) return;
    const chapterId = segment.content.chapter.id;
    if (commentsInFlightRef.current.has(chapterId)) return;
    commentsInFlightRef.current.add(chapterId);
    const forIdentity = identityRef.current;
    fetchChapterComments(chapterId)
      .then(({ comments, paragraphCounts }) => {
        if (identityRef.current !== forIdentity) return;
        setSegments((prev) =>
          prev.map((s) =>
            s.number === segment.number && s.content.chapter.id === chapterId
              ? { ...s, comments, paragraphCounts }
              : s,
          ),
        );
      })
      .catch(() => {
        if (identityRef.current === forIdentity) setCommentsError(true);
      })
      .finally(() => {
        commentsInFlightRef.current.delete(chapterId);
      });
  }, [userId]);

  const loadInitial = useCallback(async () => {
    // Already rendered (infinite-scroll append whose URL just
    // caught up, or chapter-list jump to a loaded chapter):
    // reloading would clear every segment and flash the loader.
    if (segmentsRef.current.some((s) => s.number === number)) {
      setInitial({ kind: "ready" });
      return;
    }
    const forIdentity = identityRef.current;
    setInitial({ kind: "loading" });
    const result = await fetchSegment(number);
    if (identityRef.current !== forIdentity) return;
    if (result.kind === "ready") {
      setSegments([result.segment]);
      setTail({ kind: "idle" });
      setInitial({ kind: "ready" });
      loadSegmentComments(result.segment);
    } else if (result.kind === "locked") {
      // A locked chapter is a paywall, not a load error: never carry
      // a stale action message into the paywall card.
      setActionMsg(null);
      setInitial({ kind: "locked", chapterId: result.chapterId, cost: result.cost, mock: result.mock });
    } else if (result.kind === "adult") {
      setInitial({ kind: "adult" });
    } else if (result.kind === "unauthorized") {
      // Session ended / refresh definitively failed: a clear login
      // prompt with a way back, never "chapter could not load".
      setInitial({ kind: "login" });
    } else if (result.kind === "staff") {
      setInitial({ kind: "staff" });
    } else if (result.kind === "notfound") {
      setInitial({ kind: "notfound" });
    } else if (result.kind === "ratelimited") {
      setInitial({
        kind: "ratelimited",
        retryAfterSeconds: result.retryAfterSeconds,
      });
    } else {
      setInitial({ kind: "error" });
    }
  }, [fetchSegment, loadSegmentComments, number, slug]);

  useEffect(() => {
    // Reading requires login (final rule): guests never fetch
    // chapter content — they get the login gate below.
    // userId (not the user object): a roles refresh for the same
    // account must not reload/reset the chapter being read.
    if (!authLoading && userId) void loadInitial();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, userId, loadInitial]);

  useEffect(() => {
    let cancelled = false;
    setChaptersLoaded(false);
    setChaptersError(false);
    setChaptersMock(false);
    void fetchChapterList(slug)
      .then(({ chapters: list, source }) => {
        if (cancelled) return;
        setChapters(list);
        setChaptersMock(source === "mock");
        setChaptersLoaded(true);
      })
      .catch(() => {
        if (cancelled) return;
        // Failure is NOT an empty chapter list: chaptersLoaded
        // stays false so end-of-novel is never declared from it,
        // and the list UI shows error + retry.
        setChapters([]);
        setChaptersError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [slug, chaptersReloadKey]);

  // Library progress for the chapter first opened.
  const progressNotedRef = useRef<string | null>(null);
  useEffect(() => {
    // Only a chapter that actually opened counts as progress: landing
    // on a locked chapter must not overwrite the last-read position.
    if (authLoading || !user || initial.kind !== "ready") return;
    const key = `${user.id}/${slug}/${number}`;
    if (progressNotedRef.current === key) return;
    progressNotedRef.current = key;
    noteProgress(slug, number);
  }, [authLoading, user, slug, number, noteProgress, initial.kind]);

  const nextNumber = useCallback((): number | null => {
    const loaded = segmentsRef.current;
    if (loaded.length === 0) return null;
    const last = Math.max(...loaded.map((s) => s.number));
    return nextChapterNumber(
      chaptersRef.current.map((c) => c.number),
      last,
    );
  }, []);

  const loadNext = useCallback(
    async (forceNumber?: number) => {
      if (loadingNextRef.current) return;
      const target = forceNumber ?? nextNumber();
      if (target === null) {
        setTail({ kind: "end" });
        return;
      }
      if (segmentsRef.current.some((s) => s.number === target)) return;
      const forIdentity = identityRef.current;
      const token = ++loadingNextTokenRef.current;
      loadingNextRef.current = true;
      setTail({ kind: "loading", number: target });
      // Let the logo transition be seen even on fast networks.
      const [result] = await Promise.all([
        fetchSegment(target),
        new Promise((r) => window.setTimeout(r, 650)),
      ]);
      if (loadingNextTokenRef.current === token) loadingNextRef.current = false;
      if (identityRef.current !== forIdentity) return;
      if (result.kind === "ready") {
        setSegments((prev) =>
          prev.some((s) => s.number === target) ? prev : [...prev, result.segment],
        );
        setTail({ kind: "idle" });
        loadSegmentComments(result.segment);
      } else if (result.kind === "locked") {
        setActionMsg(null);
        setTail({
          kind: "locked",
          number: target,
          chapterId: result.chapterId,
          cost: result.cost,
          mock: result.mock,
        });
      } else if (result.kind === "adult") {
        setTail({ kind: "adult", number: target });
      } else if (result.kind === "unauthorized") {
        setTail({ kind: "login", number: target });
      } else if (result.kind === "staff") {
        setTail({ kind: "staff", number: target });
      } else if (result.kind === "notfound") {
        setTail({ kind: "notfound", number: target });
      } else if (result.kind === "ratelimited") {
        setTail({
          kind: "ratelimited",
          number: target,
          retryAfterSeconds: result.retryAfterSeconds,
        });
      } else {
        setTail({ kind: "error", number: target });
      }
    },
    [fetchSegment, loadSegmentComments, nextNumber, slug],
  );

  // Sticky-bar "Berikutnya" (thumb reach): jump to the next
  // chapter in place — scroll if infinite scroll already appended
  // it, append-then-scroll if not, scroll to the gate card if the
  // tail stopped there. Decision logic: readerNextAction.
  const pendingNextScrollRef = useRef<{ number: number; fromY: number } | null>(
    null,
  );
  const scrollToSegment = useCallback((target: number) => {
    const el = segmentRefs.current.get(target);
    if (!el) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({
      // Land the chapter title just below the sticky h-14 header.
      top: el.getBoundingClientRect().top + window.scrollY - 64,
      behavior: reduced ? "auto" : "smooth",
    });
  }, []);
  const goNextChapter = useCallback(() => {
    const action = readerNextAction({
      currentNumber,
      loadedNumbers: segmentsRef.current.map((s) => s.number),
      chapterNumbers: chaptersRef.current.map((c) => c.number),
      tailKind: tail.kind,
      tailNumber: "number" in tail ? tail.number : null,
    });
    if (action.kind === "scroll-to-loaded") {
      scrollToSegment(action.number);
    } else if (action.kind === "scroll-to-tail") {
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      sentinelRef.current?.scrollIntoView({
        behavior: reduced ? "auto" : "smooth",
        block: "start",
      });
    } else if (action.kind === "load") {
      pendingNextScrollRef.current = { number: action.number, fromY: window.scrollY };
      void loadNext(action.number);
    }
  }, [currentNumber, tail, loadNext, scrollToSegment]);
  // Append-then-scroll completion: once the requested chapter is
  // rendered (or the tail lands on a gate card), bring it into
  // view — unless the reader scrolled away meanwhile, in which
  // case never yank them back.
  useEffect(() => {
    const pending = pendingNextScrollRef.current;
    if (!pending) return;
    const rendered = segments.some((s) => s.number === pending.number);
    const gated =
      tail.kind !== "idle" &&
      tail.kind !== "loading" &&
      "number" in tail &&
      tail.number === pending.number;
    if (!rendered && !gated) return;
    pendingNextScrollRef.current = null;
    if (Math.abs(window.scrollY - pending.fromY) > 160) return;
    if (rendered) {
      scrollToSegment(pending.number);
    } else {
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      sentinelRef.current?.scrollIntoView({
        behavior: reduced ? "auto" : "smooth",
        block: "start",
      });
    }
  }, [segments, tail, scrollToSegment]);

  // End-of-novel detection once the chapter list is known.
  useEffect(() => {
    if (initial.kind !== "ready" || !chaptersLoaded || segments.length === 0) return;
    if (tail.kind === "idle" && nextNumber() === null) setTail({ kind: "end" });
  }, [initial.kind, chaptersLoaded, segments.length, tail.kind, nextNumber]);

  // Recommendations for the end-of-novel state.
  useEffect(() => {
    if (tail.kind !== "end" || recommendations.length > 0) return;
    let cancelled = false;
    void fetchHomeFeed()
      .then((feed) => {
        if (!cancelled) {
          setRecommendations(feed.popular.filter((n) => n.slug !== slug).slice(0, 4));
          setRecommendationsMock(feed.source === "mock");
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [tail.kind, recommendations.length, slug]);

  // Infinite-scroll trigger: sentinel near the bottom of the last
  // segment. IntersectionObserver with prefetch margin + pure
  // guard, debounced: the sentinel must stay in range for 400ms
  // before the next chapter is requested, so fast scroll-throughs
  // and observer/manual-check double fires never burst chapter
  // requests (throttle audit: normal reading hit "Terlalu
  // cepat"). loadNext + fetchSegment dedupe on top of this, and
  // a 429 tail never auto-retries (failed guard below).
  useEffect(() => {
    if (initial.kind !== "ready") return;
    const sentinel = sentinelRef.current;
    if (!sentinel) return;
    let timer: number | null = null;
    const check = () => {
      if (timer !== null) return;
      timer = window.setTimeout(() => {
        timer = null;
        if (document.hidden) return;
        const rect = sentinel.getBoundingClientRect();
        const distance = rect.top - window.innerHeight;
        if (
          shouldLoadNext({
            distanceToSentinelPx: distance,
            loading: loadingNextRef.current,
            hasNext: nextNumber() !== null,
            locked: tail.kind === "locked",
            failed:
              tail.kind === "error" ||
              tail.kind === "adult" ||
              tail.kind === "login" ||
              tail.kind === "staff" ||
              tail.kind === "notfound" ||
              tail.kind === "ratelimited",
          })
        ) {
          void loadNext();
        }
      }, 400);
    };
    const observer = new IntersectionObserver(check, { rootMargin: "900px 0px" });
    observer.observe(sentinel);
    check();
    return () => {
      observer.disconnect();
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [initial.kind, segments.length, tail.kind, chaptersLoaded, loadNext, nextNumber]);

  // Cap DOM: collapse oldest chapters into height-preserving spacers.
  useEffect(() => {
    const toCollapse = segmentsToCollapse(segments);
    if (toCollapse.length === 0) return;
    const heights = new Map<number, number>();
    for (const n of toCollapse) {
      const el = segmentRefs.current.get(n);
      if (el) heights.set(n, el.offsetHeight);
    }
    if (heights.size === 0) return;
    setSegments((prev) =>
      prev.map((s) =>
        heights.has(s.number)
          ? { ...s, collapsed: true, collapsedHeight: heights.get(s.number) ?? 0 }
          : s,
      ),
    );
  }, [segments]);

  const sessionKey = useCallback(
    (chapterNumber: number) => `${userId ?? "anon"}:${slug}:${chapterNumber}`,
    [slug, userId],
  );

  const sessionFor = useCallback(
    (chapterNumber: number, chapterId: string): ReadSession => {
      const key = sessionKey(chapterNumber);
      let session = sessionsRef.current.get(key);
      if (
        !session ||
        session.userId !== (userId ?? "anon") ||
        session.slug !== slug ||
        session.chapterId !== chapterId
      ) {
        session = {
          userId: userId ?? "anon",
          slug,
          chapterId,
          heartbeatCount: 0,
          maxScroll: 0,
          startedAt: Date.now(),
          lastHeartbeatAt: 0,
          backoff: false,
          completeAttempted: false,
          completeInFlight: false,
        };
        sessionsRef.current.set(key, session);
      }
      return session;
    },
    [sessionKey, slug, userId],
  );

  const tryComplete = useCallback(
    async (chapterNumber: number) => {
      const session = sessionsRef.current.get(sessionKey(chapterNumber));
      if (!session?.sessionId || session.completeInFlight || session.completeAttempted) return;
      if (session.userId !== (userId ?? "anon") || session.slug !== slug) return;
      const forIdentity = identityRef.current;
      const elapsed = (Date.now() - session.startedAt) / 1000;
      if (
        session.maxScroll < MIN_SCROLL_PERCENT ||
        elapsed < MIN_READ_SECONDS ||
        session.heartbeatCount < 2
      ) {
        return;
      }
      session.completeAttempted = true;
      session.completeInFlight = true;
      try {
        const result = await completeReading(session.sessionId);
        if (identityRef.current !== forIdentity) return;
        if (typeof result.balance === "number") setBalance(result.balance);
        if (result.rewarded) {
          setRewardMsg(`${t.rewardEarned}: +${result.amount ?? 0} ${t.coins}`);
          window.setTimeout(() => setRewardMsg(null), 6000);
        }
      } catch {
        session.completeAttempted = false;
      } finally {
        session.completeInFlight = false;
      }
    },
    [sessionKey, setBalance, slug, t, userId],
  );

  const sendBeat = useCallback(
    async (chapterNumber: number) => {
      const segment = segmentsRef.current.find((s) => s.number === chapterNumber);
      if (!segment || segment.mock || !userId) return;
      const forIdentity = identityRef.current;
      const session = sessionFor(chapterNumber, segment.content.chapter.id);
      if (session.backoff) return;
      if (Date.now() - session.lastHeartbeatAt < HEARTBEAT_INTERVAL_MS - 5_000) return;
      session.lastHeartbeatAt = Date.now();
      try {
        const result = await sendHeartbeat({
          sessionId: session.sessionId,
          chapterId: segment.content.chapter.id,
          scrollPercent: session.maxScroll,
        });
        if (identityRef.current !== forIdentity) return;
        session.sessionId = result.sessionId;
        session.heartbeatCount = result.heartbeatCount;
        if (result.maxScrollPercent > session.maxScroll) {
          session.maxScroll = result.maxScrollPercent;
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 429) {
          session.backoff = true;
          window.setTimeout(() => {
            session.backoff = false;
          }, HEARTBEAT_INTERVAL_MS);
        }
      }
    },
    [sessionFor, userId],
  );

  // Restore the saved position once per identity, after the
  // initial chapter renders. Skipped for comment deep links
  // (they scroll to the comment instead) and when the stored
  // chapter is not the one in the URL (shared link wins).
  useEffect(() => {
    if (initial.kind !== "ready") return;
    if (positionRestoredForRef.current === identity) return;
    const segment = segments.find((s) => s.number === number);
    if (!segment) return;
    positionRestoredForRef.current = identity;
    if (deepLinkComment) return;
    let stored: ReturnType<typeof parseReaderPosition> = null;
    try {
      stored = parseReaderPosition(window.sessionStorage.getItem(positionKey));
    } catch {
      stored = null;
    }
    // Shared link position (#pos=42) wins over this tab's stored
    // position: the sender's spot is the point of the link.
    const hashPercent = parseReaderHashPercent(window.location.hash);
    const percent =
      hashPercent !== null
        ? hashPercent
        : stored && stored.number === number
          ? stored.percent
          : 0;
    if (percent <= 2) return;
    const apply = () => {
      const el = segmentRefs.current.get(number);
      if (!el) return;
      const rect = el.getBoundingClientRect();
      window.scrollTo({
        top: scrollTopForPercent(
          rect.top + window.scrollY,
          rect.height,
          window.innerHeight,
          percent,
        ),
        behavior: "auto",
      });
    };
    const raf = requestAnimationFrame(apply);
    // Font/image settling can shift the segment after first paint;
    // re-apply once shortly after unless the reader already moved.
    const startedAt = Date.now();
    const timer = window.setTimeout(() => {
      if (positionSavedAtRef.current <= startedAt) apply();
    }, 350);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [initial.kind, segments, identity, number, deepLinkComment, positionKey]);

  // Scroll tracking: current chapter, URL, library progress, heartbeat
  // scroll depth, and completion checks — all per segment.
  //
  // Robustness (re-audit: "URL/tab tidak ikut bab aktif"):
  // - Active chapter = last segment whose top crossed the reading
  //   point (~35% viewport, lib/readerScroll), not a ≤160px line
  //   the reader passes long after entering the chapter.
  // - rAF THROTTLE, not cancel-and-requeue: cancelling the pending
  //   frame on every scroll event starved the tracker during
  //   continuous/momentum scrolling (events arrive faster than
  //   frames), so the pass that would switch chapters kept being
  //   postponed.
  // - URL + tab title are reconciled on EVERY pass, not only when
  //   the chapter changes: if a replaceState was overwritten (Next
  //   router sync, a concurrent navigation) the old code had
  //   already marked the chapter current and never retried.
  // - IntersectionObserver on the segments is a second trigger, so
  //   a missed scroll event (inner scroll container, programmatic
  //   jump, append while stationary) still re-evaluates.
  // - Position rides in the hash (#pos=42, throttled) so refresh
  //   AND shared links reopen at the same chapter + spot; comment
  //   deep-link hashes are never overwritten.
  const scheduleTrackerRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (initial.kind !== "ready") return;
    let raf = 0;
    let userScrolled = false;
    let lastHashAt = 0;
    let lastHashPercent = -1;
    const syncUrlAndTitle = (current: Segment, pct: number, forceHash: boolean) => {
      // Leaving via a footer/header link: the router has already
      // pushed the destination URL while this tracker is still
      // mounted, and the scroll reset of the incoming page fires
      // a pass here. Rewriting the URL then would strand the
      // reader path (…/chapter/1#pos=0) over the library content.
      // Only sync while the address bar still shows this reader.
      if (!stripLocalePrefix(window.location.pathname).startsWith(`/novel/${slug}/chapter/`)) return;
      const expectedPath = withLocale(`/novel/${slug}/chapter/${current.number}`, lang);
      const reserved = isReservedReaderHash(window.location.hash);
      const now = Date.now();
      const rounded = Math.round(pct);
      const hashDue =
        !reserved &&
        (forceHash ||
          (now - lastHashAt >= 1_000 && Math.abs(rounded - lastHashPercent) >= 2));
      const hash = reserved
        ? window.location.hash
        : hashDue
          ? readerHashForPercent(pct)
          : window.location.hash;
      if (hashDue) {
        lastHashAt = now;
        lastHashPercent = rounded;
      }
      if (
        window.location.pathname !== expectedPath ||
        window.location.hash !== hash
      ) {
        // Preserve Next's internal history state: passing null
        // makes the router treat this as a fresh navigation entry
        // and remount the reader, discarding appended chapters.
        window.history.replaceState(
          window.history.state,
          "",
          `${expectedPath}${window.location.search}${hash}`,
        );
      }
      const label =
        current.content.chapter.chapterLabel ??
        (lang === "id" ? "Bab" : "Chapter");
      const title = `${current.content.novel.title} — ${label} ${current.number} — Novelovia`;
      if (document.title !== title) document.title = title;
    };
    const runPass = () => {
      raf = 0;
      const fromUser = userScrolled;
      userScrolled = false;
      const rendered = segmentsRef.current;
      if (rendered.length === 0) return;
      const tops: number[] = [];
      const rects = new Map<number, DOMRect>();
      for (const s of rendered) {
        const el = segmentRefs.current.get(s.number);
        const rect = el?.getBoundingClientRect();
        tops.push(rect?.top ?? Number.POSITIVE_INFINITY);
        if (rect) rects.set(s.number, rect);
      }
      const idx = currentSegmentIndex(tops, window.innerHeight);
      const current = rendered[idx];
      const rect = rects.get(current.number);
      const pct = rect
        ? segmentScrollPercent(rect.top, rect.height, window.innerHeight)
        : 0;
      setScrollPercent(Math.round(pct));
      // Only real user scrolling updates the saved position: the
      // tracker's initial programmatic pass (percent 0 at chapter
      // top) must not overwrite the position a refresh restores.
      lastPositionRef.current = { number: current.number, percent: pct };
      if (fromUser) savePosition(current.number, pct);
      if (!current.mock && userId) {
        const session = sessionFor(current.number, current.content.chapter.id);
        if (pct > session.maxScroll) session.maxScroll = pct;
      }
      const changed = current.number !== currentRef.current;
      syncUrlAndTitle(current, pct, changed);
      if (changed) {
        const previous = currentRef.current;
        currentRef.current = current.number;
        setCurrentNumber(current.number);
        savePosition(current.number, pct, true);
        noteProgress(slug, current.number, Math.round(pct));
        progressMarkRef.current = { number: current.number, mark: Math.floor(pct / 25) };
        void tryComplete(previous);
        void sendBeat(current.number);
      } else {
        const mark = Math.floor(pct / 25);
        if (mark > progressMarkRef.current.mark) {
          progressMarkRef.current = { number: current.number, mark };
          noteProgress(slug, current.number, Math.round(pct));
        }
      }
    };
    const schedule = (fromUser = false) => {
      if (fromUser) userScrolled = true;
      if (raf) return; // throttle: one pending pass is enough
      raf = requestAnimationFrame(runPass);
    };
    scheduleTrackerRef.current = () => schedule(false);
    schedule();
    const onUserScroll = () => schedule(true);
    const onResize = () => schedule(false);
    // Flush the exact position before a refresh/navigation hides
    // the page (the 500ms throttle could otherwise lose it), and
    // stamp it into the hash so a copied URL shares the spot.
    const onPageHide = () => {
      const last = lastPositionRef.current;
      if (!last) return;
      savePosition(last.number, last.percent, true);
      const seg = segmentsRef.current.find((x) => x.number === last.number);
      if (seg) syncUrlAndTitle(seg, last.percent, true);
    };
    window.addEventListener("scroll", onUserScroll, { passive: true });
    // Capture phase also sees scrolls from any inner container.
    document.addEventListener("scroll", onUserScroll, {
      passive: true,
      capture: true,
    });
    window.addEventListener("resize", onResize);
    window.addEventListener("pagehide", onPageHide);
    const heartbeatTimer = window.setInterval(() => void sendBeat(currentRef.current), HEARTBEAT_INTERVAL_MS);
    const completeTimer = window.setInterval(() => void tryComplete(currentRef.current), 5_000);
    void sendBeat(currentRef.current);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      scheduleTrackerRef.current = null;
      window.removeEventListener("scroll", onUserScroll);
      document.removeEventListener("scroll", onUserScroll, { capture: true });
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pagehide", onPageHide);
      window.clearInterval(heartbeatTimer);
      window.clearInterval(completeTimer);
    };
  }, [initial.kind, slug, lang, noteProgress, savePosition, sendBeat, sessionFor, tryComplete, userId]);

  // A newly appended/collapsed segment (or a font-size change that
  // reflows every segment) re-evaluates the active chapter even
  // without a scroll event; the observer catches crossings the
  // scroll listener might miss.
  useEffect(() => {
    if (initial.kind !== "ready") return;
    scheduleTrackerRef.current?.();
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      () => scheduleTrackerRef.current?.(),
      { rootMargin: "-35% 0px -60% 0px" },
    );
    for (const seg of segments) {
      const el = segmentRefs.current.get(seg.number);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [initial.kind, segments, fontScale]);

  // Paragraph comment popover: Esc + glued to its paragraph.
  useEffect(() => {
    if (!activePara) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setActivePara(null);
    };
    let raf = 0;
    const onMove = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(recomputeParaPlacement);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onMove, { passive: true });
    window.addEventListener("resize", onMove);
    recomputeParaPlacement();
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onMove);
      window.removeEventListener("resize", onMove);
    };
  }, [activePara, recomputeParaPlacement]);

  useEffect(() => {
    if (activePara) recomputeParaPlacement();
  }, [activePara, paraComments, paraLoading, recomputeParaPlacement]);

  async function openParagraphComments(
    segment: Segment,
    index: number,
    text: string,
    anchorEl: HTMLElement | null,
  ) {
    const chapterId = segment.content.chapter.id;
    paraAnchorRef.current = anchorEl;
    if (anchorEl && window.innerWidth >= 640) {
      setParaIsSheet(false);
      setParaPlacement(
        placePopover(anchorEl.getBoundingClientRect(), 440, window.innerWidth, window.innerHeight),
      );
    } else {
      setParaIsSheet(true);
      setParaPlacement(null);
    }
    const forIdentity = identityRef.current;
    setActivePara({ chapterId, chapterNumber: segment.number, index, text });
    setParaComments([]);
    if (!userId) {
      // Guest: panel shows the sign-in prompt; no request fired.
      setParaLoading(false);
      return;
    }
    setParaLoading(true);
    try {
      const rows = await fetchParagraphComments(chapterId, index);
      if (identityRef.current !== forIdentity) return;
      setParaComments(rows);
    } catch {
      if (identityRef.current === forIdentity) setCommentsError(true);
    } finally {
      if (identityRef.current === forIdentity) setParaLoading(false);
    }
  }

  // Land on the deep-linked comment once the chapter (and its
  // comments) are in: paragraph comments open their panel, chapter
  // comments open the chapter-end list; either way it is highlighted.
  useEffect(() => {
    if (!deepLinkComment || deepLinkHandledRef.current) return;
    const segment = segments.find((seg) => seg.number === number);
    if (!segment || segment.mock) return;
    if (deepLinkComment.paragraph !== null) {
      const paragraphs = segment.content.chunks.flatMap((chunk) =>
        chunk.split(/\n{2,}/).filter((para) => para.trim().length > 0),
      );
      const text = paragraphs[deepLinkComment.paragraph];
      if (text === undefined) return;
      deepLinkHandledRef.current = true;
      const anchor = document.querySelector<HTMLElement>(
        `[data-chapter="${number}"] [data-para="${deepLinkComment.paragraph}"]`,
      );
      anchor?.scrollIntoView({ block: "center", behavior: "auto" });
      void openParagraphComments(
        segment,
        deepLinkComment.paragraph,
        text,
        anchor,
      );
      return;
    }
    if (segment.comments === null) return;
    deepLinkHandledRef.current = true;
    if (!segment.commentsOpen) {
      setSegments((prev) =>
        prev.map((seg) =>
          seg.number === number ? { ...seg, commentsOpen: true } : seg,
        ),
      );
    }
    window.setTimeout(() => {
      document
        .getElementById(`comment-${deepLinkComment.id}`)
        ?.scrollIntoView({ block: "center", behavior: "auto" });
    }, 80);
    // openParagraphComments is recreated per render; the ref guard
    // makes this run once for the deep link.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deepLinkComment, segments, number]);

  async function submitComment(
    segment: Segment,
    body: string,
    paragraphIndex: number | null,
    parentId?: string,
  ): Promise<boolean> {
    const forIdentity = identityRef.current;
    try {
      const created = await postComment({
        chapterId: segment.content.chapter.id,
        body,
        paragraphIndex,
        parentId,
      });
      if (identityRef.current !== forIdentity) return true;
      setSegments((prev) =>
        prev.map((s) => {
          if (s.number !== segment.number || s.content.chapter.id !== segment.content.chapter.id) return s;
          if (created.paragraphIndex == null) {
            return { ...s, comments: [...(s.comments ?? []), created] };
          }
          return {
            ...s,
            paragraphCounts: {
              ...s.paragraphCounts,
              [created.paragraphIndex]: (s.paragraphCounts[created.paragraphIndex] ?? 0) + 1,
            },
          };
        }),
      );
      if (created.paragraphIndex != null) setParaComments((prev) => [...prev, created]);
      setCommentsError(false);
      return true;
    } catch {
      setCommentsError(true);
      return false;
    }
  }

  async function removeComment(segment: Segment, comment: ChapterComment) {
    // Same confirmation as community comments: one stray tap
    // must not delete a comment with no way back.
    const ok = await confirm(t["post.deleteCommentConfirm"], {
      destructive: true,
      confirmLabel: t.deleteComment,
    });
    if (!ok) return;
    const forIdentity = identityRef.current;
    try {
      await deleteComment(segment.content.chapter.id, comment.id);
      if (identityRef.current !== forIdentity) return;
      setSegments((prev) =>
        prev.map((s) => {
          if (s.number !== segment.number || s.content.chapter.id !== segment.content.chapter.id) return s;
          if (comment.paragraphIndex == null) {
            return { ...s, comments: (s.comments ?? []).filter((c) => c.id !== comment.id) };
          }
          const idx = comment.paragraphIndex;
          return {
            ...s,
            paragraphCounts: {
              ...s.paragraphCounts,
              [idx]: Math.max(0, (s.paragraphCounts[idx] ?? 1) - 1),
            },
          };
        }),
      );
      if (comment.paragraphIndex != null) {
        setParaComments((prev) => prev.filter((c) => c.id !== comment.id));
      }
    } catch {
      setCommentsError(true);
    }
  }

  async function onUnlock(
    chapterId: string,
    chapterNumber: number,
    isInitial: boolean,
    expectedPrice: number,
    mock: boolean,
  ) {
    // A locked mock chapter is sample data: there is nothing real
    // to unlock and no coins may move for it.
    if (mock || unlocking) return;
    // Price confirmation before any coin moves (audit HP): one
    // tap used to charge immediately. The dialog names the exact
    // price and the balance left after paying; cancelling (or
    // backing out) charges nothing. expectedPrice is still sent
    // to the API, so a price change mid-dialog 409s instead of
    // charging the new price silently.
    const summary = chapters.find((c) => c.number === chapterNumber);
    const chapterName = summary
      ? formatChapterTitle(summary.chapterLabel, summary.number, summary.title)
      : lang === "id"
        ? `Bab ${chapterNumber}`
        : `Chapter ${chapterNumber}`;
    const priceText = `${formatCount(expectedPrice, lang)} ${t.coins}`;
    const balanceText =
      balance !== null
        ? lang === "id"
          ? `\nSaldo kamu ${formatCount(balance, lang)} ${t.coins}, sisa setelah membayar ${formatCount(balance - expectedPrice, lang)} ${t.coins}.`
          : `\nYour balance is ${formatCount(balance, lang)} ${t.coins}; ${formatCount(balance - expectedPrice, lang)} ${t.coins} will remain after paying.`
        : "";
    const agreed = await confirm(
      (lang === "id"
        ? `${chapterName} akan dibuka dengan ${priceText}. Koin terpotong sekali dan bab ini tetap terbuka untuk akunmu.`
        : `${chapterName} will unlock for ${priceText}. Coins are charged once and the chapter stays unlocked for your account.`) +
        balanceText,
      {
        title: lang === "id" ? "Buka Bab Ini?" : "Unlock This Chapter?",
        confirmLabel:
          lang === "id" ? `Bayar ${priceText}` : `Pay ${priceText}`,
      },
    );
    if (!agreed) return;
    const forIdentity = identityRef.current;
    setUnlocking(true);
    setActionMsg(null);
    try {
      const result = await unlockChapter(chapterId, expectedPrice);
      if (identityRef.current !== forIdentity) return;
      setBalance(result.balance);
      sessionsRef.current.delete(sessionKey(chapterNumber));
      if (isInitial) {
        await loadInitial();
      } else {
        setTail({ kind: "idle" });
        await loadNext(chapterNumber);
      }
    } catch (err) {
      if (identityRef.current !== forIdentity) return;
      if (
        err instanceof ApiError &&
        err.status === 409 &&
        err.code === "price_changed"
      ) {
        // Price moved after the reader saw it: no coins moved.
        // Show the new price and let the reader confirm explicitly
        // by tapping unlock again — never auto-retry at the new
        // price.
        const raw =
          err.data.unlock_cost_coins ??
          err.data.current_price ??
          err.data.price ??
          err.data.cost ??
          err.data.expected_price;
        const newPrice = Number(raw);
        if (Number.isFinite(newPrice) && newPrice >= 0) {
          if (isInitial) {
            setInitial((prev) =>
              prev.kind === "locked" ? { ...prev, cost: newPrice } : prev,
            );
          } else {
            setTail((prev) =>
              prev.kind === "locked" ? { ...prev, cost: newPrice } : prev,
            );
          }
          setActionMsg(
            lang === "id"
              ? `Harga berubah jadi ${formatCount(newPrice, lang)} ${t.coins}. Belum ada koin terpotong — ketuk Buka Bab lagi kalau kamu setuju dengan harga baru.`
              : `The price changed to ${formatCount(newPrice, lang)} ${t.coins}. No coins were charged — tap Unlock again if you agree to the new price.`,
          );
        } else {
          setActionMsg(
            lang === "id"
              ? "Harga bab ini baru saja berubah dan belum ada koin terpotong. Muat ulang untuk melihat harga terbaru."
              : "This chapter's price just changed and no coins were charged. Reload to see the current price.",
          );
        }
        void refreshBalance();
      } else if (err instanceof ApiError && err.status === 402) {
        setActionMsg(`${t.insufficient} (${formatCount(Number(err.data.cost ?? 0), lang)} ${t.coins})`);
        void refreshBalance();
      } else {
        setActionMsg(t.unlockError);
      }
    } finally {
      if (identityRef.current === forIdentity) setUnlocking(false);
    }
  }

  async function onCheckIn() {
    if (checkingIn || checkedInToday) return;
    const forIdentity = identityRef.current;
    setCheckingIn(true);
    setActionMsg(null);
    try {
      const result = await checkIn();
      if (identityRef.current !== forIdentity) return;
      // Same formatter as the header toast: a non-numeric granted
      // value can never render as "+true coins" here either.
      setActionMsg(
        checkInToast(result.granted, {
          done: t.checkInDone,
          already: t.checkInAlready,
          coins: t.coins,
        }),
      );
    } catch {
      if (identityRef.current === forIdentity) setActionMsg(t.checkInError);
    } finally {
      if (identityRef.current === forIdentity) setCheckingIn(false);
    }
  }

  // Reading requires an account (Maulana): guests and ended
  // sessions get this prompt in place — with a login button that
  // returns to the chapter — instead of a silent redirect or a
  // misleading "chapter could not load" error. Retry stays for the
  // session_changed case (another tab rotated the session).
  function loginCard(chapterNumber: number, onRetry: () => void) {
    const next = withLocale(`/novel/${slug}/chapter/${chapterNumber}`, lang);
    return (
      <div className="aks-card p-5 text-center text-ink dark:bg-graphite dark:text-white min-[375px]:p-6 sm:p-8">
        <span className="relative mx-auto block w-fit">
          <LogoMark className="h-20 w-20 max-w-full sm:h-24 sm:w-24"
          />
        </span>
        <h2 className="mt-2 font-reader text-[26px] font-bold leading-tight text-ink dark:text-white sm:text-[30px]">
          {t.loginRequired}
        </h2>
        <p className="mx-auto mt-2 max-w-sm text-[15px] leading-[1.7] text-ink/75 dark:text-white/75">
          {t.loginRequiredBody}
        </p>
        <div className="mt-6 flex flex-col justify-center gap-2.5 sm:flex-row sm:flex-wrap">
          <Link
            href={`/login?next=${encodeURIComponent(next)}`}
            className="aks-btn-primary w-full sm:w-auto"
          >
            {t.loginToRead}
          </Link>
          <Link
            href={`/register?next=${encodeURIComponent(next)}`}
            className="aks-btn-secondary w-full sm:w-auto"
          >
            {t.register}
          </Link>
          <button
            type="button"
            onClick={onRetry}
            className="aks-btn-ghost w-full sm:w-auto"
          >
            {t.retry}
          </button>
        </div>
      </div>
    );
  }

  // Staff session (admin/super_admin): console-only by design, so
  // the reader is closed to this account — free chapters too.
  // Say so plainly with the two real ways forward (console, or
  // sign out and read with a reader account); a retry button
  // here would only fail again (audit Melfisa #1).
  function staffCard(chapterNumber: number) {
    const next = withLocale(`/novel/${slug}/chapter/${chapterNumber}`, lang);
    return (
      <div className="aks-card p-5 text-center text-ink dark:bg-graphite dark:text-white min-[375px]:p-6 sm:p-8">
        <span className="relative mx-auto block w-fit">
          <LogoMark className="h-20 w-20 max-w-full sm:h-24 sm:w-24"
          />
        </span>
        <h2 className="mt-2 font-reader text-[26px] font-bold leading-tight text-ink dark:text-white sm:text-[30px]">
          {lang === "id"
            ? "Akun staf tidak bisa membaca di sini."
            : "Staff accounts can't read here."}
        </h2>
        <p className="mx-auto mt-2 max-w-sm text-[15px] leading-[1.7] text-ink/75 dark:text-white/75">
          {lang === "id"
            ? "Akun admin/super admin khusus untuk konsol Novelovia, jadi bab — termasuk yang gratis — tertutup untuk akun ini. Untuk membaca, keluar lalu masuk dengan akun pembaca."
            : "Admin/super admin accounts are for the Novelovia console only, so chapters — free ones included — are closed to this account. To read, sign out and sign in with a reader account."}
        </p>
        <div className="mt-6 flex flex-col justify-center gap-2.5 sm:flex-row sm:flex-wrap">
          <Link href="/admin" className="aks-btn-primary w-full sm:w-auto">
            {lang === "id" ? "Buka Konsol Admin" : "Open Admin Console"}
          </Link>
          <button
            type="button"
            onClick={() => {
              void logout().finally(() => {
                window.location.href = localizeHref(`/login?next=${encodeURIComponent(next)}`, lang);
              });
            }}
            className="aks-btn-secondary w-full sm:w-auto"
          >
            {lang === "id"
              ? "Keluar & Masuk Akun Pembaca"
              : "Sign Out & Use a Reader Account"}
          </button>
        </div>
      </div>
    );
  }

  // Definitive non-error states: missing chapter (no retry — it
  // will still be missing) and rate limit / anti-scrape throttle
  // (manual retry after waiting, never an auto-retry loop).
  function blockedCard(
    kind: "notfound" | "ratelimited",
    onRetry: () => void,
  ) {
    return (
      <div className="aks-card p-5 text-center text-ink dark:bg-graphite dark:text-white min-[375px]:p-6 sm:p-8">
        <h2 className="font-reader text-[26px] font-bold leading-tight text-ink dark:text-white sm:text-[30px]">
          {kind === "notfound"
            ? lang === "id"
              ? "Bab ini tidak ditemukan."
              : "This chapter was not found."
            : lang === "id"
              ? "Terlalu cepat — akses dibatasi sementara."
              : "Too fast — access is temporarily limited."}
        </h2>
        <p className="mx-auto mt-2 max-w-sm text-[15px] leading-[1.7] text-ink/75 dark:text-white/75">
          {kind === "notfound"
            ? lang === "id"
              ? "Bab ini mungkin belum terbit atau sudah dihapus. Kembali ke halaman novel untuk melihat daftar bab."
              : "It may not be published yet, or it may have been removed. Return to the novel page for the chapter list."
            : lang === "id"
              ? `Permintaan bab dibatasi untuk sementara. Tunggu ${throttleWait > 0 ? `${throttleWait} detik` : "sebentar"}, lalu coba lagi. Posisi bacamu tidak hilang.`
              : `Chapter requests are temporarily limited. Wait ${throttleWait > 0 ? `${throttleWait} seconds` : "a moment"}, then try again. Your reading position is kept.`}
        </p>
        <div className="mt-6 flex flex-col justify-center gap-2.5 sm:flex-row sm:flex-wrap">
          {kind === "notfound" ? (
            <Link href={`/novel/${slug}`} className="aks-btn-primary w-full sm:w-auto">
              {lang === "id" ? "Kembali ke Novel" : "Back to Novel"}
            </Link>
          ) : (
            <button
              type="button"
              onClick={onRetry}
              disabled={throttleWait > 0}
              aria-disabled={throttleWait > 0}
              className="aks-btn-primary w-full disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
            >
              {throttleWait > 0
                ? lang === "id"
                  ? `Coba lagi dalam ${throttleWait} dtk`
                  : `Retry in ${throttleWait}s`
                : t.retry}
            </button>
          )}
        </div>
      </div>
    );
  }

  function lockedCard(
    chapterNumber: number,
    chapterId: string,
    cost: number,
    mock: boolean,
    isInitial: boolean,
  ) {
    const summary = chapters.find((c) => c.number === chapterNumber);
    const insufficientBalance = balance !== null && balance < cost;
    return (
      <div className="aks-card p-5 text-center text-ink dark:bg-graphite dark:text-white min-[375px]:p-6 sm:p-7">
        {/* Paywall: one primary action (Buka Bab), Isi Koin and
            Absen Harian as compact secondaries below it. */}
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-ice/15 text-ice-deep dark:bg-ice/10 dark:text-ice-bright">
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-6 w-6"
          >
            <rect x="4" y="11" width="16" height="10" rx="2" />
            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
          </svg>
        </span>
        {summary && (
          <p className="aks-meta mt-3 break-words">
            {formatChapterTitle(summary.chapterLabel, summary.number, summary.title)}
          </p>
        )}
        <h2 className="mt-1.5 font-reader text-[24px] font-bold leading-tight text-ink dark:text-white sm:text-[28px]">
          {t.mascotLockedTitle}
        </h2>
        <p className="mx-auto mt-1.5 max-w-sm text-[15px] leading-6 text-ink/75 dark:text-white/75">
          {insufficientBalance
            ? lang === "id"
              ? "Saldo belum cukup buat bab ini."
              : "Your balance is not enough for this chapter."
            : t.mascotLockedBody}
        </p>
        {/* Harga vs saldo berdampingan, biar jelas sekali lihat. */}
        <div className="mx-auto mt-5 grid max-w-sm grid-cols-2 divide-x divide-ink/10 rounded-lg border border-ink/10 bg-ink/[0.02] dark:divide-white/10 dark:border-white/10 dark:bg-white/[0.03]">
          <div className="px-3 py-3">
            <p className="aks-meta">{lang === "id" ? "Harga buka" : "Unlock price"}</p>
            <p className="aks-stat-num mt-0.5 text-ice-deep dark:text-ice-bright">
              {cost > 0 ? `${formatCount(cost, lang)} ${t.coins}` : "—"}
            </p>
          </div>
          <div className="px-3 py-3">
            <p className="aks-meta">{t.yourBalance}</p>
            <p className="aks-stat-num mt-0.5 tabular-nums">
              {balance === null ? (
                <span aria-hidden="true" className="aks-skeleton inline-block h-4 w-10 align-middle" />
              ) : (
                `${formatCount(balance, lang)} ${t.coins}`
              )}
            </p>
          </div>
        </div>
        {insufficientBalance && balance !== null && (
          <p role="status" className="mt-2.5 text-sm font-medium text-danger dark:text-danger-bright">
            {lang === "id"
              ? `Kurang ${formatCount(cost - balance, lang)} koin lagi.`
              : `You need ${formatCount(cost - balance, lang)} more coins.`}
          </p>
        )}
        {mock && (
          <p role="status" className="mx-auto mt-4 max-w-md border-l-2 border-ice-deep/60 py-1 pl-3 text-left text-sm leading-6 text-ink/75 dark:border-ice-bright/60 dark:text-white/75">
            {mockLabel}{" "}
            {lang === "id"
              ? "Bab contoh terkunci tidak bisa dibuka dan tidak memotong koin."
              : "A locked sample chapter cannot be unlocked and charges no coins."}
          </p>
        )}
        {actionMsg && (
          <p role="alert" className="mx-auto mt-4 max-w-md rounded-lg border border-ink/10 px-4 py-2.5 text-sm font-medium text-ink/80 dark:border-white/15 dark:text-white/80">
            {actionMsg}
          </p>
        )}
        <button
          type="button"
          onClick={() => void onUnlock(chapterId, chapterNumber, isInitial, cost, mock)}
          disabled={mock || unlocking || !chapterId || insufficientBalance}
          aria-disabled={mock || unlocking || !chapterId || insufficientBalance}
          title={
            mock
              ? lang === "id"
                ? "Data contoh (offline): tidak bisa dibuka"
                : "Sample data (offline): cannot be unlocked"
              : insufficientBalance
                ? t.insufficient
                : undefined
          }
          className="aks-btn-primary mx-auto mt-5 min-h-[48px] w-full max-w-sm text-[15px] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {mock
            ? lang === "id"
              ? "Tidak Bisa Dibuka (Offline)"
              : "Cannot Unlock (Offline)"
            : unlocking
              ? t.unlocking
              : cost > 0
                ? `${t.unlock} · ${formatCount(cost, lang)} ${t.coins}`
                : t.unlock}
        </button>
        <div className="mx-auto mt-2.5 grid max-w-sm grid-cols-2 gap-2.5">
          {!mock && (
            <Link href="/coins?section=buy" className="aks-btn-secondary w-full px-3">
              {t.topUpCoins}
            </Link>
          )}
          <button
            type="button"
            onClick={() => void onCheckIn()}
            disabled={checkingIn || checkedInToday}
            aria-disabled={checkingIn || checkedInToday}
            title={
              checkedInToday
                ? lang === "id"
                  ? "Absen hari ini sudah diambil"
                  : "Today's check-in is already claimed"
                : undefined
            }
            className={`aks-btn-secondary w-full px-3 disabled:opacity-60 ${mock ? "col-span-2" : ""}`}
          >
            {checkingIn ? t.submitting : checkedInToday ? t.checkInAlready : t.checkIn}
          </button>
        </div>
        {!checkedInToday && (
          <p className="aks-meta mx-auto mt-3 max-w-sm">{t.checkInHint}</p>
        )}
      </div>
    );
  }
  if (authLoading) {
    return (
      <div className="mx-auto max-w-md py-16">
        <LogoTransition label={t.loadingChapter} />
      </div>
    );
  }

  // Guest / ended session: honest login gate in place, with a
  // button back to this chapter after login. Locked chapters
  // for signed-in readers show the paywall instead.
  if (!user || initial.kind === "login") {
    return (
      <div className="mx-auto w-full max-w-xl px-1 py-8 sm:py-14">
        {loginCard(number, () => void loadInitial())}
      </div>
    );
  }

  if (initial.kind === "loading") {
    return (
      <div className="mx-auto max-w-md py-16">
        <LogoTransition label={t.loadingChapter} />
      </div>
    );
  }

  if (initial.kind === "staff") {
    return (
      <div className="mx-auto w-full max-w-xl px-1 py-8 sm:py-14">
        {staffCard(number)}
      </div>
    );
  }

  if (initial.kind === "notfound" || initial.kind === "ratelimited") {
    return (
      <div className="mx-auto w-full max-w-xl px-1 py-8 sm:py-14">
        {blockedCard(initial.kind, () => void loadInitial())}
      </div>
    );
  }

  if (initial.kind === "error") {
    return (
      <div className="aks-empty mx-auto my-10 max-w-lg sm:my-16">
        <p role="alert" className="aks-empty-title">{t.readerError}</p>
        <button type="button" onClick={() => void loadInitial()} className="aks-btn-primary mt-5">
          {t.retry}
        </button>
      </div>
    );
  }

  if (initial.kind === "locked") {
    return (
      <div className="mx-auto w-full max-w-xl px-1 py-8 sm:py-14">
        {lockedCard(number, initial.chapterId, initial.cost, initial.mock, true)}
      </div>
    );
  }

  if (initial.kind === "adult") {
    return <AdultHiddenCard loginNext={returnPath} />;
  }

  const currentSegment = segments.find((s) => s.number === currentNumber);
  return (
    <article
      className={`mx-auto w-full min-w-0 px-1 pb-28 pt-6 min-[375px]:px-2 sm:pb-32 sm:pt-12 ${
        textWidth === "sempit"
          ? "max-w-[38rem]"
          : textWidth === "lebar"
            ? "max-w-[48rem]"
            : "max-w-[42rem] lg:max-w-[44rem]"
      }`}
    >
      {segments.map((segment, segmentIndex) => {
        if (segment.collapsed) {
          return (
            <div
              key={segment.number}
              ref={(el) => {
                if (el) segmentRefs.current.set(segment.number, el);
                else segmentRefs.current.delete(segment.number);
              }}
              style={{ height: segment.collapsedHeight }}
              className="relative"
              aria-hidden="false"
            >
              <div className="sticky top-24 flex justify-center py-6">
                <Link
                  href={`/novel/${slug}/chapter/${segment.number}`}
                  className="aks-btn-secondary mx-2 max-w-full break-words text-center"
                >
                  {formatChapterTitle(
                    segment.content.chapter.chapterLabel,
                    segment.number,
                    segment.content.chapter.title,
                  )}{" "}
                  · {t.reopenChapter}
                </Link>
              </div>
            </div>
          );
        }
        const { content } = segment;
        const paragraphs = content.chunks.flatMap((chunk) =>
          chunk.split(/\n{2,}/).filter((p) => p.trim().length > 0),
        );
        return (
          <section
            key={segment.number}
            ref={(el) => {
              if (el) segmentRefs.current.set(segment.number, el);
              else segmentRefs.current.delete(segment.number);
            }}
            data-chapter={segment.number}
            className="w-full min-w-0"
            aria-label={formatChapterTitle(
              content.chapter.chapterLabel,
              segment.number,
              content.chapter.title,
            )}
          >
            {/* Chapter divider header. */}
            <div className={segmentIndex === 0 ? "mt-8" : "mt-16"}>
              {segmentIndex > 0 && (
                <div aria-hidden="true" className="mb-2 flex flex-col items-center">
                  <span className="h-8 w-px bg-ink/15 dark:bg-white/20" />
                  <LogoMark className="h-12 w-12" />
                  <span className="font-reader text-lg text-ink/35 dark:text-white/35">❦</span>
                </div>
              )}
              <h2
                className="block w-full min-w-0 select-none break-words px-1 text-center font-reader text-[clamp(1.5rem,6.5vw,2rem)] font-bold leading-[1.2] tracking-[-0.01em] text-ink text-balance [-webkit-touch-callout:none] dark:text-white"
              >
                {formatChapterTitle(
                  content.chapter.chapterLabel,
                  segment.number,
                  content.chapter.title,
                )}
              </h2>
              {segment.mock && (
                <p role="status" className="aks-meta mx-auto mt-4 max-w-md text-center">
                  {mockLabel}
                </p>
              )}
            </div>

            <div
              {...makeChapterCopyProtectionProps({
                novelTitle: content.novel.title,
                novelId: content.novel.id || slug,
                watermark: content.chapter.watermark,
                onAttempt: (kind) =>
                  noteBehaviorAttempt(kind, content.chapter.id),
              })}
              className="mt-8 select-none space-y-5 break-words font-reader text-pretty text-ink/92 [-webkit-touch-callout:none] dark:text-white/92 sm:mt-10 sm:space-y-6"
              // Phone-first default (mobile-first audit): ~16.8px at
              // 320px, ~18.3px at 390px, capped 19.5px on desktop;
              // A−/A+ scale multiplies on top. Weight 450 keeps
              // Newsreader from reading thin on small screens
              // (same call as the UI body weight); line-height
              // default 1.8, adjustable in Kenyamanan.
              style={{
                fontSize: `calc(clamp(1.05rem, 4.7vw, 1.22rem) * ${fontScale})`,
                fontWeight: 450,
                lineHeight,
              }}
            >
              {paragraphs.map((paragraph, index) => {
                const count = segment.paragraphCounts[index] ?? 0;
                const paraKey = `${segment.number}:${index}`;
                const revealed = tappedPara === paraKey || count > 0;
                const isActive =
                  activePara?.chapterNumber === segment.number && activePara.index === index;
                return (
                  <div
                    key={index}
                    data-para={index}
                    className={`group relative -mx-2 rounded-md px-2 transition-colors duration-200 ${
                      isActive ? "bg-ice-soft/60 dark:bg-ice/10" : ""
                    }`}
                  >
                    <div
                      onClick={() =>
                        setTappedPara((prev) => (prev === paraKey ? null : paraKey))
                      }
                    >
                      <FormattedParagraph
                        text={paragraph}
                        lang={lang}
                        obfuscate
                        className="sm:pr-12"
                        indent={shouldIndentParagraph(
                          index === 0 ? null : paragraphs[index - 1],
                        )}
                      />
                      {/* Invisible per-reader watermark (lib/watermark):
                          zero-width token between paragraphs, aria-hidden
                          so TTS/screen readers skip it; DOM-lifted text
                          carries it for source tracing. */}
                      {content.chapter.watermark &&
                        (index % 6 === 5 ||
                          index === paragraphs.length - 1) && (
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute h-px w-px select-text overflow-hidden opacity-0"
                          >
                            {encodeWatermark(content.chapter.watermark)}
                          </span>
                        )}
                    </div>
                    {!segment.mock && (
                      <button
                        type="button"
                        aria-label={`${t.commentOnParagraph}${count > 0 ? ` (${count} ${t.commentsCount})` : ""}`}
                        onClick={(e) =>
                          void openParagraphComments(
                            segment,
                            index,
                            paragraph,
                            e.currentTarget.closest<HTMLElement>("[data-para]"),
                          )
                        }
                        className={`absolute right-0 top-0 flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-md px-2 font-sans text-xs font-semibold tabular-nums transition duration-200 hover:text-ice-deep focus-visible:opacity-100 dark:hover:text-ice-bright ${
                          revealed
                            ? "bg-white/85 text-ice-deep opacity-100 backdrop-blur-sm dark:bg-graphite/85 dark:text-ice-bright sm:bg-transparent sm:backdrop-blur-none dark:sm:bg-transparent"
                            : "pointer-events-none text-ink/40 opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 dark:text-white/40"
                        }`}
                      >
                        <CommentIcon />
                        {count > 0 && <span>{count}</span>}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {content.chapter.authorNote?.trim() && (
              <aside
                {...makeChapterCopyProtectionProps({
                novelTitle: content.novel.title,
                novelId: content.novel.id || slug,
                watermark: content.chapter.watermark,
                onAttempt: (kind) =>
                  noteBehaviorAttempt(kind, content.chapter.id),
              })}
                className="mt-12 select-none border-t border-ink/10 pt-6 [-webkit-touch-callout:none] dark:border-white/10"
              >
                <p className="aks-stat-label">{t.wrAuthorNote}</p>
                <p
                  className="mt-2 whitespace-pre-wrap font-reader italic leading-[1.7] text-ink/85 dark:text-white/85"
                  style={{
                    fontSize: `calc(clamp(1.05rem, 4.7vw, 1.22rem) * ${fontScale} * 0.95)`,
                  }}
                >
                  {content.chapter.authorNote}
                </p>
              </aside>
            )}

            {/* Chapter-end actions: even 2x2 grid on phones (4
                across from sm) instead of ragged centered wraps. */}
            {!segment.mock && (
            <div className="mx-auto mt-10 grid w-full max-w-md grid-cols-2 gap-2.5 sm:max-w-2xl sm:grid-cols-4">
              <LikeButton
                slug={content.novel.slug}
                initialLikes={content.novel.likesCount}
                initialLiked={content.novel.likedByMe}
                className="w-full [&_button]:w-full [&_button]:justify-center"
              />
              <GiftButton
                novelSlug={content.novel.slug}
                authorId={content.novel.authorId}
                authorName={content.novel.authorName}
                className="aks-btn-secondary w-full whitespace-nowrap !px-2"
              />
              <ShareNovelButton
                className="aks-btn-secondary w-full whitespace-nowrap !px-2"
                novel={{
                  slug: content.novel.slug,
                  id: content.novel.id || slug,
                  title: content.novel.title,
                  authorName: content.novel.authorName ?? "Novelovia",
                  coverUrl: null,
                }}
              />
              <button
                type="button"
                aria-expanded={segment.commentsOpen}
                aria-label={t.commentsTitle}
                onClick={() =>
                  setSegments((prev) =>
                    prev.map((s) =>
                      s.number === segment.number
                        ? { ...s, commentsOpen: !s.commentsOpen }
                        : s,
                    ),
                  )
                }
                className="aks-btn-secondary w-full whitespace-nowrap !px-2"
              >
                <CommentIcon className="h-5 w-5" />
                {user && segment.comments !== null
                  ? `${lang === "id" ? "Komen" : "Comments"} (${segment.comments.length})`
                  : lang === "id"
                    ? "Komen"
                    : "Comments"}
              </button>
            </div>
            )}

            {!segment.mock && segment.commentsOpen && (
              <section id={`chapter-comments-${segment.number}`} aria-label={t.commentsTitle} className="mt-8 scroll-mt-24 border-t border-ink/10 pt-6 dark:border-white/10">
                <h3 className="aks-h2 flex items-center gap-2">
                  <CommentIcon className="h-5 w-5 text-ink/50 dark:text-white/50" />
                  {t.commentsTitle}
                  {user && (
                    <span className="aks-meta tabular-nums">
                      ({segment.comments?.length ?? 0})
                    </span>
                  )}
                </h3>
                {user && commentsError && (
                  <p role="alert" className="mt-3 rounded-lg border border-danger/30 bg-danger-soft px-4 py-2.5 text-sm font-medium text-danger dark:border-danger-bright/30 dark:bg-danger/10 dark:text-danger-bright">
                    {t.commentError}
                  </p>
                )}
                <div className="mt-5">
                  {!user ? (
                    <div className="aks-empty">
                      <p className="aks-empty-sub mt-0">
                        {lang === "id"
                          ? "Komentar hanya untuk akun yang sudah masuk."
                          : "Comments are for signed-in accounts."}
                      </p>
                    </div>
                  ) : segment.comments === null ? (
                    <div aria-hidden="true" className="space-y-3">
                      <div className="aks-skeleton h-4 w-2/3" />
                      <div className="aks-skeleton h-4 w-1/2" />
                    </div>
                  ) : segment.comments.length === 0 ? (
                    <div className="aks-empty"><p className="aks-empty-sub mt-0">{t.noComments}</p></div>
                  ) : (
                    <CommentList
                      comments={segment.comments}
                      currentUserId={user?.id}
                      lang={lang}
                      deleteLabel={t.deleteComment}
                      highlightedId={deepLinkComment?.id}
                      onReply={(parent, body) => submitComment(segment, body, null, parent.id)}
                      onDelete={(c) => void removeComment(segment, c)}
                    />
                  )}
                </div>
                {user ? (
                  <CommentComposer
                    placeholder={t.writeComment}
                    submitLabel={t.postComment}
                    submittingLabel={t.postingComment}
                    onSubmit={(body) => submitComment(segment, body, null)}
                  />
                ) : (
                  <p className="aks-meta mt-4">
                    {t.loginToComment}{" "}
                    <Link
                      href={`/login?next=${encodeURIComponent(returnPath)}`}
                      className="aks-link"
                    >
                      {t.login}
                    </Link>
                  </p>
                )}
              </section>
            )}
          </section>
        );
      })}

      {/* Infinite-scroll sentinel + tail states. */}
      <div ref={sentinelRef} aria-hidden="true" className="h-2" />
      {tail.kind === "loading" && <LogoTransition label={t.loadingNextChapter} />}
      {tail.kind === "locked" && (
        <div className="mt-10">
          {lockedCard(tail.number, tail.chapterId, tail.cost, tail.mock, false)}
        </div>
      )}
      {tail.kind === "adult" && <AdultHiddenCard loginNext={returnPath} />}
      {tail.kind === "login" && (
        <div className="mt-10">
          {loginCard(tail.number, () => {
            setTail({ kind: "idle" });
            void loadNext(tail.number);
          })}
        </div>
      )}
      {tail.kind === "staff" && (
        <div className="mt-10">{staffCard(tail.number)}</div>
      )}
      {(tail.kind === "notfound" || tail.kind === "ratelimited") && (
        <div className="mt-10">
          {blockedCard(tail.kind, () => {
            setTail({ kind: "idle" });
            void loadNext(tail.number);
          })}
        </div>
      )}
      {tail.kind === "error" && (
        <div className="aks-empty mt-10 text-left">
          <p role="alert" className="aks-empty-title">{t.readerError}</p>
          <button
            type="button"
            onClick={() => {
              setTail({ kind: "idle" });
              void loadNext(tail.number);
            }}
            className="aks-btn-primary mt-5"
          >
            {t.retry}
          </button>
        </div>
      )}
      {tail.kind === "end" && (
        <section className="mt-14 text-center">
          <LogoTransition label="" small />
          <h2 className="aks-section-title">
            {t.endOfNovelTitle}
          </h2>
          <p className="aks-page-sub mx-auto">
            {t.endOfNovelBody}
          </p>
          <Link href="/library" className="aks-btn-primary mt-6">
            {t.openLibrary}
          </Link>
          {recommendations.length > 0 && (
            <div className="mt-12 text-left">
              <h3 className="aks-section-title">
                {t.recommendedNovels}
              </h3>
              {recommendationsMock && (
                <p role="status" className="aks-meta mt-2">
                  {mockLabel}
                </p>
              )}
              <ul className="mt-5 grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-4 sm:gap-x-5">
                {recommendations.map((novel) => (
                  <li key={novel.slug} className="min-w-0">
                    <NovelCard novel={novel} />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {rewardMsg && (
        <div
          role="status"
          className="aks-toast-centered fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] left-1/2 z-[72] w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 break-words rounded-lg bg-graphite px-4 py-2.5 text-center text-sm font-medium text-white dark:bg-graphite-raised"
        >
          {rewardMsg}
        </div>
      )}

      {/* Floating reader bar varian C (Rizieq, 2026-12-20):
          pill ikon Daftar Bab, Pengaturan, Like, Komen +
          tombol Bab Berikutnya selalu kelihatan. Tenggelam
          saat scroll turun, muncul saat
          scroll naik. Garis progres tipis terpisah di tepi
          paling bawah, selalu kelihatan, tanpa persen. */}
      <div
        className="fixed inset-x-0 bottom-0 z-40 h-[3px] bg-ink/[0.08] dark:bg-white/10"
        role="progressbar"
        aria-valuenow={scrollPercent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={lang === "id" ? "Progres membaca" : "Reading progress"}
      >
        <div
          className="h-full bg-ice-calm transition-all dark:bg-ice"
          style={{ width: `${scrollPercent}%` }}
        />
      </div>
      <nav
        aria-label={lang === "id" ? "Kontrol membaca" : "Reading controls"}
        aria-hidden={!barVisible}
        inert={!barVisible}
        style={{
          transform: barVisible
            ? "translateY(0)"
            : "translateY(calc(100% + 1rem))",
        }}
        className={`fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 mx-auto flex w-auto max-w-xl items-stretch gap-2.5 will-change-transform ${
          barVisible ? "" : "pointer-events-none"
        } motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-out`}
      >
        <div className="flex shrink-0 items-center gap-1 rounded-full border border-ink/10 bg-white/90 px-2 shadow-lift backdrop-blur dark:border-white/10 dark:bg-graphite/90 sm:gap-2 sm:px-3">
          <button
            type="button"
            aria-label={t.chapterList}
            title={t.chapterList}
            aria-haspopup="dialog"
            aria-expanded={chapterSheetOpen}
            onClick={() => { setChapterQuery(""); setChapterSheetOpen(true); }}
            className="flex h-12 w-10 items-center justify-center rounded-full text-ink/70 transition hover:text-ice-deep dark:text-white/70 dark:hover:text-ice-bright"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-[22px] w-[22px]">
              <path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" />
            </svg>
          </button>
          <button
            type="button"
            aria-label={lang === "id" ? "Pengaturan Baca" : "Reading Settings"}
            title={lang === "id" ? "Pengaturan Baca" : "Reading Settings"}
            aria-haspopup="dialog"
            aria-expanded={comfortOpen}
            onClick={() => setComfortOpen(true)}
            className="flex h-12 w-10 items-center justify-center rounded-full text-ink/70 transition hover:text-ice-deep dark:text-white/70 dark:hover:text-ice-bright"
          >
            <span aria-hidden="true" className="font-reader text-[17px] font-bold leading-none">Aa</span>
          </button>
          <div className="flex h-12 items-center justify-center text-ink/70 dark:text-white/70">
            {currentSegment && !currentSegment.mock ? (
              <LikeButton
                slug={currentSegment.content.novel.slug}
                initialLikes={currentSegment.content.novel.likesCount}
                initialLiked={currentSegment.content.novel.likedByMe}
                iconOnly
                className="[&_button]:min-h-0 [&_button]:px-1 [&_button]:py-0"
              />
            ) : (
              <span aria-hidden="true" className="flex h-[22px] w-10 items-center justify-center text-base">♡</span>
            )}
          </div>
          <button
            type="button"
            aria-label={lang === "id" ? "Komen" : "Comments"}
            title={lang === "id" ? "Komen" : "Comments"}
            aria-expanded={currentSegment?.commentsOpen ?? false}
            onClick={() => {
              const target = currentSegment;
              if (!target) return;
              setSegments((prev) =>
                prev.map((seg) =>
                  seg.number === target.number
                    ? { ...seg, commentsOpen: true }
                    : seg,
                ),
              );
              window.setTimeout(() => {
                document
                  .getElementById(`chapter-comments-${target.number}`)
                  ?.scrollIntoView({ block: "start", behavior: "smooth" });
              }, 80);
            }}
            className="flex h-12 w-10 items-center justify-center rounded-full text-ink/70 transition hover:text-ice-deep dark:text-white/70 dark:hover:text-ice-bright"
          >
            <CommentIcon className="h-[22px] w-[22px]" />
          </button>
          <AudiobookSheetButton
            slug={currentSegment?.content.novel.slug ?? slug}
            chapterNumber={currentNumber}
            novelChapterPriceCoins={
              chapters.find((c) => c.number === currentNumber)
                ?.unlockCostCoins ?? null
            }
          />
        </div>
        {chaptersLoaded && !chapters.some((c) => c.number > currentNumber) ? (
          <Link
            href={`/novel/${slug}`}
            className="flex min-h-12 flex-1 items-center justify-center rounded-full bg-ice-calm px-3 text-[13px] font-bold min-[360px]:text-sm text-white shadow-lift transition hover:brightness-110"
          >
            {lang === "id" ? "Selesai" : "Finished"}
          </Link>
        ) : (
          <button
            type="button"
            onClick={goNextChapter}
            className="min-h-12 flex-1 rounded-full bg-ice-calm px-3 text-[13px] font-bold min-[360px]:text-sm text-white shadow-lift transition hover:brightness-110"
          >
            {lang === "id" ? "Bab Berikutnya ›" : "Next Chapter ›"}
          </button>
        )}
      </nav>

      {chapterSheetOpen &&
        createPortal(
          <>
            <div
              aria-hidden="true"
              className="aks-fade-in fixed inset-0 z-[70] bg-ink/45 dark:bg-black/65"
              onClick={() => setChapterSheetOpen(false)}
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-label={t.chapterList}
              className="aks-modal-panel fixed inset-x-0 bottom-0 z-[71] max-h-[85dvh] overflow-y-auto overscroll-contain rounded-t-lg border-t border-ink/10 bg-white p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] dark:border-white/10 dark:bg-graphite-surface sm:mx-auto sm:w-full sm:max-w-md sm:rounded-lg sm:border"
            >
              <div className="flex items-start justify-between gap-3">
                <h2 className="aks-h2">{t.chapterList}</h2>
                <button
                  type="button"
                  aria-label={lang === "id" ? "Tutup daftar bab" : "Close chapter list"}
                  autoFocus
                  onClick={() => setChapterSheetOpen(false)}
                  className="aks-icon-btn shrink-0 text-lg"
                >
                  ×
                </button>
              </div>
              {chaptersMock && (
                <p role="status" className="aks-meta mt-2 border-l-2 border-ice-deep/50 py-0.5 pl-2.5 dark:border-ice-bright/50">
                  {mockLabel}
                </p>
              )}
              {chaptersError ? (
                <div className="py-3">
                  <p role="alert" className="aks-empty-sub mt-0">
                    {lang === "id"
                      ? "Daftar bab gagal dimuat — ini bukan berarti novelnya kosong."
                      : "The chapter list failed to load — that does not mean the novel is empty."}
                  </p>
                  <button
                    type="button"
                    onClick={() => setChaptersReloadKey((k) => k + 1)}
                    className="aks-btn-primary aks-btn-sm mt-3"
                  >
                    {t.retry}
                  </button>
                </div>
              ) : chaptersLoaded && chapters.length === 0 ? (
                <p className="aks-empty-sub py-3">
                  {lang === "id" ? "Belum ada bab terbit." : "No published chapters yet."}
                </p>
              ) : null}
              {chapters.length > 20 && (
                <input
                  value={chapterQuery}
                  onChange={(e) => setChapterQuery(e.target.value)}
                  placeholder={
                    lang === "id"
                      ? "Cari nomor atau judul bab…"
                      : "Search chapter number or title…"
                  }
                  aria-label={
                    lang === "id"
                      ? "Cari nomor atau judul bab"
                      : "Search chapter number or title"
                  }
                  className="aks-input mt-3"
                />
              )}
              <nav aria-label={t.chapterList} className="mt-2">
                {chapters
                  .filter((c) => {
                    const q = chapterQuery.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      String(c.number).includes(q) ||
                      formatChapterTitle(c.chapterLabel, c.number, c.title)
                        .toLowerCase()
                        .includes(q)
                    );
                  })
                  .map((c) => (
                  <Link
                    key={c.id}
                    id={`reader-chapter-${c.number}`}
                    href={`/novel/${slug}/chapter/${c.number}`}
                    aria-current={c.number === currentNumber ? "page" : undefined}
                    onClick={() => setChapterSheetOpen(false)}
                    className={`flex min-h-[44px] items-center justify-between gap-3 rounded-md px-3 py-2 text-sm transition-colors hover:bg-ink/[0.03] dark:hover:bg-white/[0.04] ${
                      c.number === currentNumber
                        ? "font-semibold text-ice-deep dark:text-ice-bright"
                        : "font-medium text-ink/80 dark:text-white/80"
                    }`}
                  >
                    <span className="min-w-0 truncate">
                      {formatChapterTitle(c.chapterLabel, c.number, c.title)}
                    </span>
                    {c.isLocked ? (
                      <span className="aks-badge shrink-0 bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
                        <span className="hidden min-[480px]:inline">{`${t.locked} · `}</span>
                        {`${formatCount(c.unlockCostCoins, lang)} ${t.coins}`}
                      </span>
                    ) : (
                      <span className="aks-badge shrink-0 bg-ink/[0.05] text-ink/55 dark:bg-white/[0.07] dark:text-white/55">
                        {t.free}
                      </span>
                    )}
                  </Link>
                  ))}
                {chapters.length > 0 &&
                  chapterQuery.trim() !== "" &&
                  !chapters.some((c) => {
                    const q = chapterQuery.trim().toLowerCase();
                    return (
                      String(c.number).includes(q) ||
                      formatChapterTitle(c.chapterLabel, c.number, c.title)
                        .toLowerCase()
                        .includes(q)
                    );
                  }) && (
                    <p className="aks-empty-sub py-3">
                      {lang === "id"
                        ? "Tidak ada bab yang cocok."
                        : "No matching chapters."}
                    </p>
                  )}
              </nav>
            </div>
          </>,
          document.body,
        )}

      {comfortOpen &&
        createPortal(
          <>
            <div
              aria-hidden="true"
              className="aks-fade-in fixed inset-0 z-[70] bg-ink/45 dark:bg-black/65"
              onClick={() => setComfortOpen(false)}
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-label={lang === "id" ? "Kenyamanan membaca" : "Reading comfort"}
              className="aks-modal-panel fixed inset-x-0 bottom-0 z-[71] max-h-[85dvh] overflow-y-auto overscroll-contain rounded-t-lg border-t border-ink/10 bg-white p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] dark:border-white/10 dark:bg-graphite-surface sm:mx-auto sm:w-full sm:max-w-md sm:rounded-lg sm:border"
            >
              <div className="flex items-start justify-between gap-3">
                <h2 className="aks-h2">
                  {lang === "id" ? "Kenyamanan membaca" : "Reading comfort"}
                </h2>
                <button
                  type="button"
                  aria-label={lang === "id" ? "Tutup kenyamanan membaca" : "Close reading comfort"}
                  autoFocus
                  onClick={() => setComfortOpen(false)}
                  className="aks-icon-btn shrink-0 text-lg"
                >
                  ×
                </button>
              </div>

              <div className="mt-5 space-y-5">
                <div className="flex items-center justify-between gap-4">
                  <p className="text-sm font-semibold text-ink dark:text-white">
                    {lang === "id" ? "Ukuran huruf" : "Font size"}
                  </p>
                  <span className="inline-flex shrink-0 items-center overflow-hidden rounded-md bg-ink/[0.05] dark:bg-white/[0.07]" role="group" aria-label={lang === "id" ? "Ukuran huruf" : "Font size"}>
                    <button type="button" aria-label={lang === "id" ? "Perkecil huruf" : "Decrease font size"} onClick={() => changeFont(-1)} className="flex min-h-[44px] min-w-[44px] items-center justify-center text-sm font-semibold text-ink/70 transition hover:text-ice-deep dark:text-white/70 dark:hover:text-ice-bright">A−</button>
                    <span className="min-w-[3rem] text-center text-sm font-semibold tabular-nums text-ink/70 dark:text-white/70">
                      {`${Math.round(fontScale * 100)}%`}
                    </span>
                    <button type="button" aria-label={lang === "id" ? "Perbesar huruf" : "Increase font size"} onClick={() => changeFont(1)} className="flex min-h-[44px] min-w-[44px] items-center justify-center text-base font-semibold text-ink/70 transition hover:text-ice-deep dark:text-white/70 dark:hover:text-ice-bright">A+</button>
                  </span>
                </div>

                <div>
                  <p className="text-sm font-semibold text-ink dark:text-white">
                    {lang === "id" ? "Jarak baris" : "Line spacing"}
                  </p>
                  <div className="mt-2 flex gap-2" role="group" aria-label={lang === "id" ? "Jarak baris" : "Line spacing"}>
                    {[
                      { value: 1.65, label: lang === "id" ? "Rapat" : "Compact" },
                      { value: 1.8, label: lang === "id" ? "Normal" : "Normal" },
                      { value: 2, label: lang === "id" ? "Longgar" : "Relaxed" },
                    ].map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        aria-pressed={lineHeight === option.value}
                        onClick={() => changeLineHeight(option.value)}
                        className={`aks-pill flex-1 ${lineHeight === option.value ? "aks-pill-active" : ""}`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="text-sm font-semibold text-ink dark:text-white">
                    {lang === "id" ? "Lebar teks" : "Text width"}
                  </p>
                  <div className="mt-2 flex gap-2" role="group" aria-label={lang === "id" ? "Lebar teks" : "Text width"}>
                    {(
                      [
                        { value: "sempit", label: lang === "id" ? "Sempit" : "Narrow" },
                        { value: "sedang", label: lang === "id" ? "Sedang" : "Medium" },
                        { value: "lebar", label: lang === "id" ? "Lebar" : "Wide" },
                      ] as const
                    ).map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        aria-pressed={textWidth === option.value}
                        onClick={() => changeTextWidth(option.value)}
                        className={`aks-pill flex-1 ${textWidth === option.value ? "aks-pill-active" : ""}`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-4">
                  <p className="text-sm font-semibold text-ink dark:text-white">
                    {lang === "id" ? "Tema" : "Theme"}
                  </p>
                  <ThemeToggle />
                </div>
              </div>
            </div>
          </>,
          document.body,
        )}

      {activePara &&
        createPortal(
          <>
            <div
              aria-hidden="true"
              className={`aks-fade-in fixed inset-0 z-[70] ${paraIsSheet ? "bg-ink/45 dark:bg-black/65" : ""}`}
              onClick={() => setActivePara(null)}
            />
            <div
              ref={paraPanelRef}
              role="dialog"
              aria-modal="true"
              aria-label={t.paragraphComments}
              style={
                paraIsSheet || !paraPlacement
                  ? undefined
                  : { top: paraPlacement.top, left: paraPlacement.left, width: POPOVER_WIDTH }
              }
              className={
                paraIsSheet
                  ? "aks-modal-panel fixed inset-x-0 bottom-0 z-[71] max-h-[85dvh] overflow-y-auto overscroll-contain rounded-t-lg border-t border-ink/10 bg-white p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] min-[375px]:p-6 dark:border-white/10 dark:bg-graphite-surface"
                  : "aks-modal-panel fixed z-[71] max-h-[calc(100dvh-24px)] overflow-y-auto rounded-lg border border-ink/10 bg-white p-5 dark:border-white/10 dark:bg-graphite-surface"
              }
            >
              {!paraIsSheet && paraPlacement && paraPlacement.side !== "below" && (
                <span
                  aria-hidden="true"
                  style={{ top: paraPlacement.arrowTop }}
                  className={`absolute h-3.5 w-3.5 rotate-45 border-ink/10 bg-white dark:border-white/10 dark:bg-graphite-surface ${
                    paraPlacement.side === "right"
                      ? "-left-[7px] border-b border-l"
                      : "-right-[7px] border-r border-t"
                  }`}
                />
              )}
              <div className="flex items-start justify-between gap-3">
                <h2 className="aks-h2 flex items-center gap-2">
                  <CommentIcon className="h-5 w-5 text-ink/50 dark:text-white/50" />
                  {t.paragraphComments}
                  {user && (
                    <span className="aks-meta tabular-nums">
                      (
                      {segments.find((s) => s.number === activePara.chapterNumber)
                        ?.paragraphCounts[activePara.index] ?? paraComments.length}
                      )
                    </span>
                  )}
                </h2>
                <button
                  type="button"
                  aria-label={t.closeComments}
                  autoFocus
                  onClick={() => setActivePara(null)}
                  className="aks-icon-btn shrink-0 text-lg"
                >
                  ×
                </button>
              </div>
              <blockquote className="mt-4 line-clamp-3 border-l-2 border-ink/20 py-0.5 pl-4 font-reader text-[16px] italic leading-[1.7] text-ink/80 dark:border-white/25 dark:text-white/80">
                {stripMarkup(activePara.text.trim())}
              </blockquote>
              {user && commentsError && (
                <p role="alert" className="mt-3 rounded-lg border border-danger/30 bg-danger-soft px-4 py-2.5 text-sm font-medium text-danger dark:border-danger-bright/30 dark:bg-danger/10 dark:text-danger-bright">
                  {t.commentError}
                </p>
              )}
              <div className="mt-5">
                {!user ? (
                  <div className="aks-empty">
                    <p className="aks-empty-sub mt-0">
                      {lang === "id"
                        ? "Komentar paragraf hanya untuk akun yang sudah masuk."
                        : "Paragraph comments are for signed-in accounts."}
                    </p>
                  </div>
                ) : paraLoading ? (
                  <div aria-hidden="true" className="space-y-3">
                    <div className="aks-skeleton h-4 w-2/3" />
                    <div className="aks-skeleton h-4 w-1/2" />
                  </div>
                ) : paraComments.length === 0 ? (
                  <div className="aks-empty"><p className="aks-empty-sub mt-0">{t.noComments}</p></div>
                ) : (
                  <CommentList
                    comments={paraComments}
                    currentUserId={user?.id}
                    lang={lang}
                    deleteLabel={t.deleteComment}
                    highlightedId={deepLinkComment?.id}
                    onReply={(parent, body) => {
                      const segment = segments.find((s) => s.number === activePara.chapterNumber);
                      return segment
                        ? submitComment(segment, body, activePara.index, parent.id)
                        : Promise.resolve(false);
                    }}
                    onDelete={(c) => {
                      const segment = segments.find((s) => s.number === activePara.chapterNumber);
                      if (segment) void removeComment(segment, c);
                    }}
                  />
                )}
              </div>
              {user ? (
                <CommentComposer
                  placeholder={t.writeComment}
                  submitLabel={t.postComment}
                  submittingLabel={t.postingComment}
                  onSubmit={(body) => {
                    const segment = segments.find((s) => s.number === activePara.chapterNumber);
                    return segment
                      ? submitComment(segment, body, activePara.index)
                      : Promise.resolve(false);
                  }}
                />
              ) : (
                <p className="aks-meta mt-4">
                  {t.loginToComment}{" "}
                  <Link
                    href={`/login?next=${encodeURIComponent(returnPath)}`}
                    className="aks-link"
                  >
                    {t.login}
                  </Link>
                </p>
              )}
            </div>
          </>,
          document.body,
        )}
    </article>
  );
}
