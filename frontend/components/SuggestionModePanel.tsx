"use client";

// Suggestion mode (Maulana, 2026-12-13): Google-Docs-style per-span
// suggestions over one chapter. Stabilo highlights are rendered over
// the chapter text; pending markers follow the Editor error type
// (Rizieq, 2026-12-21: typo = yellow, inaccurate = blue, delete =
// red; accepted = faded green, rejected/orphaned = faded grey).
// Selecting text first opens the error-type dialog, then the
// replacement/comment form, and the right
// list is anchored to the same spans (click highlight ⇄ scroll card).
// The novel author accepts/rejects/replies and can accept-all or
// batch-decide by type; editors/translators propose + reply and can
// cancel their own still-pending rows from the Riwayat drawer. The same
// panel serves author, editor, and translator (translated chapters).
//
// Anchor contract (backend 000018): paragraphIndex counts non-empty
// lines (0-based); start/endOffset are RUNE offsets inside the
// trimmed paragraph. The text view therefore renders each trimmed
// paragraph verbatim so offsets stay exact.

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  ApiError,
  acceptAllSuggestions,
  cancelSuggestion,
  createSuggestion,
  decideSuggestion,
  fetchSuggestions,
  replyToSuggestion,
  type ChapterSuggestion,
  type SuggestionCounts,
  type SuggestionErrorType,
} from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { chapterTooShortDetail } from "@/lib/chapterPublish";
import { SkeletonLines } from "@/components/LogoLoader";
import { useConfirm } from "@/components/ConfirmDialog";
import { suggestBatchGroups } from "@/lib/editorChecks";
import { alignClass, parseAlignPrefix } from "@/lib/alignment";
import {
  isTextBoxLine,
  parseTextBoxLine,
  textBoxPlainText,
} from "@/lib/textBoxes";
import {
  findChapterMatches,
  stepFindIndex,
  type ChapterFindMatch,
} from "@/lib/chapterFind";
import {
  buildSelectionSpan,
  expandSelectionSpan,
  type SelectionScope,
  type SelectionSpan,
} from "@/lib/suggestionSelection";
import {
  findCommonFixes,
  reviewProgressFromStatuses,
  wordDiff,
  type CommonFixKind,
} from "@/lib/editorEase";

export interface SuggestionModePanelProps {
  slug: string;
  chapterId: string;
  chapterTitle?: string;
  initialBody: string;
  currentUserId: string | null;
  /** Decide/accept-all are novel-author-only server-side. */
  isNovelAuthor: boolean;
  onClose?: () => void;
  /** Called with the new body after an accept rewrites the chapter. */
  onBodyChanged?: (body: string) => void;
  /** Refetch the live body (after accept-all / batch accepts). */
  fetchBody?: () => Promise<string | null>;
  onPendingChange?: (pending: number) => void;
  /**
   * Guest editor room (Rizieq, 2026-12-21): review owns the full
   * screen beside the sidebar — wider text column. Author/
   * translator surfaces keep the default.
   */
  wide?: boolean;
  /**
   * Guest editor room (Rizieq, 2026-12-21): the filter tabs +
   * comment/suggestion list do NOT sit under/beside the text —
   * they live in the right Riwayat drawer, opened from the guest
   * navbar, so the review text is full-screen and clean. Clicking
   * a highlight opens the drawer to its card; clicking a card
   * jumps to the text (and closes the drawer on phones).
   */
  historyDrawer?: boolean;
  historyOpen?: boolean;
  onHistoryOpenChange?: (open: boolean) => void;
  /**
   * Guest editor room floating pill (Rizieq, 2026-12-21): Find
   * teks + Bab Sebelumnya/Selanjutnya over the full-screen text.
   * Undefined at the contract ends — the button renders disabled.
   */
  onPreviousChapter?: () => void;
  onNextChapter?: () => void;
}

type FilterTab = "all" | "pending" | "comment" | "done";

interface SelectionDraft extends SelectionSpan {
  /** The span as first selected; scope chips expand from here. */
  base: SelectionSpan;
  scope: SelectionScope;
  x: number;
  y: number;
}

const runeLen = (s: string) => [...s].length;
const trimPara = (line: string) => line.replace(/^[ \t\r]+|[ \t\r]+$/g, "");

export interface SuggestionParagraph {
  /** Display text (alignment marker stripped). */
  text: string;
  /** Rune offset of `text` inside the stored trimmed paragraph. */
  offsetBase: number;
  alignClassName: string;
  /** Text-box paragraph: render as a tidy card, never raw markup. */
  box: { title: string; lines: string[] } | null;
}

const stripInlineMarkup = (value: string) =>
  value
    .replace(/\[\[bible:[^\]|]+\|((?:[^\]]|\](?!\]))+)\]\]/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .trim();

/** Human-readable box content; malformed payloads degrade to quoted text. */
function boxDisplay(line: string): { title: string; lines: string[] } | null {
  const box = parseTextBoxLine(line);
  if (box) {
    if (box.kind === "chat") {
      return {
        title: "",
        lines: box.bubbles.map((b) =>
          stripInlineMarkup([b.from, b.text].filter(Boolean).join(": ")),
        ),
      };
    }
    if (box.kind === "status") {
      return { title: "", lines: [stripInlineMarkup(textBoxPlainText(box))] };
    }
    return {
      title: stripInlineMarkup(box.title),
      lines: box.lines.map(stripInlineMarkup).filter(Boolean),
    };
  }
  if (!isTextBoxLine(line)) return null;
  // Malformed/legacy payload (e.g. ::sistem:: [*"Judul"*|"isi"]):
  // never show the raw markup — surface the quoted strings only.
  const quoted = [...line.matchAll(/"([^"]+)"/g)].map((m) =>
    stripInlineMarkup(m[1]),
  );
  const cleaned = quoted.filter(Boolean);
  if (cleaned.length === 0) return { title: "", lines: [] };
  return { title: cleaned[0], lines: cleaned.slice(1) };
}

export function suggestionParagraphs(body: string): SuggestionParagraph[] {
  return body
    .split("\n")
    .map(trimPara)
    .filter((p) => p.length > 0)
    .map((p) => {
      const { align, rest, markerLength } = parseAlignPrefix(p);
      const box = boxDisplay(rest);
      return {
        text: box
          ? [box.title, ...box.lines].filter(Boolean).join("\n")
          : rest,
        offsetBase: runeLen(p.slice(0, markerLength)),
        alignClassName: align ? alignClass(align) : "text-justify",
        box,
      };
    });
}

/** Locate needle (runes) in a paragraph, exact hint first, else nearest. */
function locateSpan(paragraph: string, needle: string, hintStart: number): number {
  if (!needle) return -1;
  const runes = [...paragraph];
  const needleRunes = [...needle];
  const matchesAt = (start: number) =>
    start >= 0 &&
    start + needleRunes.length <= runes.length &&
    needleRunes.every((ch, i) => runes[start + i] === ch);
  if (matchesAt(hintStart)) return hintStart;
  let best = -1;
  let bestDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i + needleRunes.length <= runes.length; i++) {
    if (matchesAt(i)) {
      const dist = Math.abs(i - hintStart);
      if (dist < bestDist) {
        best = i;
        bestDist = dist;
      }
    }
  }
  return best;
}

interface Span {
  suggestion: ChapterSuggestion;
  start: number;
  end: number;
}

/**
 * Highlight spans for a suggestion on the current body. A span
 * crossing paragraphs yields one segment per paragraph so the
 * whole marked sentence/paragraph stays stabilo-highlighted.
 */
function spansFor(
  paragraphs: SuggestionParagraph[],
  sg: ChapterSuggestion,
): { paragraphIndex: number; span: Span }[] {
  // Accepted text suggestions replaced the span: highlight the
  // replacement where it now sits; if it moved/vanished, no highlight.
  const needle =
    sg.status === "accepted" && sg.kind === "suggestion"
      ? sg.replacementText
      : sg.originalText || sg.quotedText;
  if (!needle) return [];
  const segments = needle.split("\n");
  const out: { paragraphIndex: number; span: Span }[] = [];
  segments.forEach((segment, i) => {
    const paragraphIndex = sg.paragraphIndex + i;
    const entry = paragraphs[paragraphIndex];
    if (entry === undefined || !segment) return;
    const hint =
      i === 0 ? sg.startOffset - entry.offsetBase : 0;
    const start = locateSpan(entry.text, segment, hint);
    if (start < 0) return;
    out.push({
      paragraphIndex,
      span: { suggestion: sg, start, end: start + runeLen(segment) },
    });
  });
  return out;
}

function spanPriority(sg: ChapterSuggestion): number {
  if (sg.status === "pending") return sg.kind === "suggestion" ? 0 : 1;
  if (sg.status === "accepted") return 2;
  return 3;
}

/** Stored error type, with legacy empty-replacement rows read as Hapus. */
export function suggestionErrorType(
  sg: ChapterSuggestion,
): SuggestionErrorType | null {
  if (sg.errorType) return sg.errorType;
  if (sg.kind === "suggestion" && sg.replacementText === "") return "delete";
  return null;
}

const ERROR_TYPE_META: Record<
  SuggestionErrorType,
  {
    label: { id: string; en: string };
    hint: { id: string; en: string };
    dot: string;
    chip: string;
    border: string;
    highlight: string;
  }
> = {
  typo: {
    label: { id: "Typo", en: "Typo" },
    hint: { id: "Ejaan / tanda baca", en: "Spelling / punctuation" },
    dot: "bg-[#eab308]",
    chip: "bg-[#fef9c3] text-[#854d0e] dark:bg-warning/15 dark:text-warning-bright",
    border: "border-[#eab308]",
    highlight:
      "bg-[#fef08a]/70 text-inherit underline decoration-[#ca8a04]/70 decoration-2 underline-offset-4 dark:bg-[#facc15]/30 dark:decoration-[#facc15]/70",
  },
  inaccurate: {
    label: { id: "Kurang Tepat", en: "Inaccurate" },
    hint: { id: "Kata / kalimat kurang pas", en: "Word / sentence feels off" },
    dot: "bg-ice-calm",
    chip: "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright",
    border: "border-ice-calm",
    highlight:
      "bg-ice/35 text-inherit underline decoration-ice-deep/70 decoration-2 underline-offset-4 dark:bg-ice/25 dark:decoration-ice-bright/70",
  },
  delete: {
    label: { id: "Hapus", en: "Delete" },
    hint: { id: "Teks ini diusulkan dihapus", en: "Propose removing this text" },
    dot: "bg-danger",
    chip: "bg-danger-soft text-danger dark:bg-danger/15 dark:text-danger-bright",
    border: "border-danger",
    highlight:
      "bg-danger/20 text-inherit line-through decoration-danger/80 decoration-2 dark:bg-danger/25 dark:decoration-danger-bright/80",
  },
};

function highlightClass(sg: ChapterSuggestion, active: boolean): string {
  const ring = active ? " ring-2 ring-ice-deep dark:ring-ice-bright" : "";
  if (sg.status === "pending") {
    const errorType = suggestionErrorType(sg);
    if (errorType) return `${ERROR_TYPE_META[errorType].highlight}${ring}`;
    if (sg.kind === "suggestion")
      return `bg-[#fef08a]/60 text-inherit dark:bg-[#facc15]/30${ring}`;
    return `bg-ice/30 text-inherit underline decoration-ice-deep/70 decoration-2 underline-offset-4 dark:bg-ice/25${ring}`;
  }
  if (sg.status === "accepted")
    return `bg-success/50 text-inherit dark:bg-success/20${ring}`;
  return `bg-ink/15 text-inherit line-through decoration-ink/40 dark:bg-white/10 dark:decoration-white/40${ring}`;
}

const FIX_KIND_LABEL: Record<CommonFixKind, { id: string; en: string }> = {
  "dialogue-punctuation": { id: "Tanda baca dialog", en: "Dialogue punctuation" },
  "double-space": { id: "Spasi ganda", en: "Double spaces" },
  "sentence-capitalization": {
    id: "Kapital awal kalimat",
    en: "Sentence capitalization",
  },
};

export function SuggestionModePanel({
  slug,
  chapterId,
  chapterTitle,
  initialBody,
  currentUserId,
  isNovelAuthor,
  onClose,
  onBodyChanged,
  fetchBody,
  onPendingChange,
  wide = false,
  historyDrawer = false,
  historyOpen = false,
  onHistoryOpenChange,
  onPreviousChapter,
  onNextChapter,
}: SuggestionModePanelProps) {
  const { lang } = useI18n();
  const confirm = useConfirm();
  const L = useCallback(
    (id: string, en: string) => (lang === "id" ? id : en),
    [lang],
  );

  const [body, setBody] = useState(initialBody);
  const [suggestions, setSuggestions] = useState<ChapterSuggestion[]>([]);
  const [counts, setCounts] = useState<SuggestionCounts>({
    pending: 0,
    accepted: 0,
    rejected: 0,
    orphaned: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Gagal muat daftar saran: banner error saja, jangan tampil
  // barengan empty state "Belum ada saran" seolah memang kosong.
  const [loadError, setLoadError] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterTab>("pending");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [confirmAcceptAll, setConfirmAcceptAll] = useState(false);
  const [draft, setDraft] = useState<SelectionDraft | null>(null);
  const [draftErrorType, setDraftErrorType] =
    useState<SuggestionErrorType | null>(null);
  const [draftText, setDraftText] = useState("");
  const [draftComment, setDraftComment] = useState("");
  const [draftBusy, setDraftBusy] = useState(false);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [showFixes, setShowFixes] = useState(false);
  const [showLegend, setShowLegend] = useState(false);
  // Find teks (guest floating pill): query + active result; the
  // highlights render only while the find bar is open.
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [findIndex, setFindIndex] = useState(0);

  // Panel identity: suggestions/body belong to one chapter + user.
  // Async completions from a previous chapter/account are dropped.
  const identity = `${currentUserId ?? "anon"}:${slug}:${chapterId}`;
  const identityRef = useRef(identity);
  identityRef.current = identity;
  const resetIdentityRef = useRef(identity);
  useEffect(() => {
    if (resetIdentityRef.current === identity) return;
    resetIdentityRef.current = identity;
    setBody(initialBody);
    setSuggestions([]);
    setCounts({ pending: 0, accepted: 0, rejected: 0, orphaned: 0 });
    setSelectedId(null);
    setDraft(null);
    setFindOpen(false);
    setFindQuery("");
    setFindIndex(0);
    setConfirmAcceptAll(false);
    setNotice(null);
    setError(null);
    setLoadError(false);
    // initialBody is the new chapter's body at switch time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identity]);

  const cardRefs = useRef(new Map<string, HTMLElement>());
  const highlightRefs = useRef(new Map<string, HTMLElement>());
  const findRefs = useRef(new Map<number, HTMLElement>());
  const findInputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const paragraphs = useMemo(() => suggestionParagraphs(body), [body]);
  const spansByParagraph = useMemo(() => {
    const map = new Map<number, Span[]>();
    for (const sg of suggestions) {
      for (const { paragraphIndex, span } of spansFor(paragraphs, sg)) {
        const list = map.get(paragraphIndex) ?? [];
        list.push(span);
        map.set(paragraphIndex, list);
      }
    }
    return map;
  }, [paragraphs, suggestions]);

  const findMatches = useMemo<ChapterFindMatch[]>(
    () =>
      historyDrawer && findOpen
        ? findChapterMatches(
            paragraphs.map((paragraph) => paragraph.text),
            findQuery,
          )
        : [],
    [historyDrawer, findOpen, paragraphs, findQuery],
  );
  const findByParagraph = useMemo(() => {
    const map = new Map<number, ChapterFindMatch[]>();
    for (const match of findMatches) {
      const list = map.get(match.paragraphIndex) ?? [];
      list.push(match);
      map.set(match.paragraphIndex, list);
    }
    return map;
  }, [findMatches]);
  const activeFind =
    findMatches.length > 0
      ? Math.min(Math.max(findIndex, 0), findMatches.length - 1)
      : -1;

  // Jump to the active find result (typing, Enter, chevrons).
  useEffect(() => {
    if (!findOpen || activeFind < 0) return;
    const frame = window.requestAnimationFrame(() => {
      findRefs.current
        .get(activeFind)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [findOpen, activeFind, findMatches]);

  const openFind = useCallback(() => {
    setFindOpen(true);
    window.setTimeout(() => {
      findInputRef.current?.focus();
      findInputRef.current?.select();
    }, 60);
  }, []);

  const stepFind = useCallback(
    (direction: 1 | -1) => {
      setFindIndex((current) =>
        stepFindIndex(current, findMatches.length, direction),
      );
    },
    [findMatches.length],
  );

  // Ctrl/Cmd+F in the guest room opens Find teks, not the
  // browser find (which cannot see past the drawer/pill chrome).
  useEffect(() => {
    if (!historyDrawer) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        openFind();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [historyDrawer, openFind]);

  const pending = useMemo(
    () => suggestions.filter((s) => s.status === "pending"),
    [suggestions],
  );
  const visible = useMemo(() => {
    const rows = suggestions.filter((s) => {
      if (filter === "pending") return s.status === "pending";
      if (filter === "comment") return s.kind === "comment";
      if (filter === "done") return s.status !== "pending";
      return true;
    });
    return [...rows].sort(
      (a, b) =>
        a.paragraphIndex - b.paragraphIndex ||
        a.startOffset - b.startOffset ||
        a.createdAt.localeCompare(b.createdAt),
    );
  }, [suggestions, filter]);

  const progress = useMemo(
    () => reviewProgressFromStatuses(suggestions.map((s) => s.status)),
    [suggestions],
  );

  const participants = useMemo(() => {
    const names = new Set<string>();
    for (const sg of suggestions) {
      if (sg.authorName) names.add(sg.authorName);
      for (const r of sg.replies) if (r.authorName) names.add(r.authorName);
    }
    return [...names];
  }, [suggestions]);

  const commonFixes = useMemo(() => findCommonFixes(body), [body]);
  const freshFixes = useMemo(
    () =>
      commonFixes.filter(
        (fix) =>
          // Any existing row counts: re-proposing a fix the
          // author already rejected/accepted is spam.
          !suggestions.some(
            (sg) =>
              sg.paragraphIndex === fix.paragraphIndex &&
              sg.originalText === fix.original &&
              sg.replacementText === fix.replacement,
          ),
      ),
    [commonFixes, suggestions],
  );

  const load = useCallback(async () => {
    const forIdentity = identityRef.current;
    setLoading(true);
    setError(null);
    setLoadError(false);
    try {
      const data = await fetchSuggestions(slug, chapterId);
      if (identityRef.current !== forIdentity) return;
      setSuggestions(data.suggestions);
      setCounts(data.counts);
      onPendingChange?.(data.counts.pending);
    } catch (err) {
      if (identityRef.current !== forIdentity) return;
      setLoadError(true);
      setError(
        err instanceof ApiError && err.status === 403
          ? L(
              "Tidak ada akses saran di bab ini.",
              "No suggestion access to this chapter.",
            )
          : L("Gagal memuat saran. Coba lagi.", "Failed to load suggestions. Try again."),
      );
    } finally {
      if (identityRef.current === forIdentity) setLoading(false);
    }
  }, [slug, chapterId, L, onPendingChange]);

  useEffect(() => {
    void load();
  }, [load]);

  // Live penulis-editor (Rizieq, 2026-12-21): saran/komentar dan
  // teks bab yang sama di kedua sisi — keputusan penulis, balasan,
  // dan saran editor lain muncul tanpa reload. Poll diam 20 detik
  // saat tab terlihat + refresh saat fokus balik. Teks live hanya
  // diganti saat tidak ada dialog saran terbuka, biar seleksi yang
  // sedang ditandai tidak lompat.
  const draftOpenRef = useRef(false);
  draftOpenRef.current = draft !== null;
  const fetchBodyRef = useRef(fetchBody);
  fetchBodyRef.current = fetchBody;
  const onPendingChangeRef = useRef(onPendingChange);
  onPendingChangeRef.current = onPendingChange;
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      const forIdentity = identityRef.current;
      fetchSuggestions(slug, chapterId)
        .then((data) => {
          if (identityRef.current !== forIdentity) return;
          setSuggestions(data.suggestions);
          setCounts(data.counts);
          onPendingChangeRef.current?.(data.counts.pending);
        })
        .catch(() => {});
      if (fetchBodyRef.current && !draftOpenRef.current) {
        fetchBodyRef.current()
          .then((fresh) => {
            if (identityRef.current !== forIdentity || fresh === null) return;
            setBody((prev) => (prev === fresh ? prev : fresh));
          })
          .catch(() => {});
      }
    };
    const timer = window.setInterval(refresh, 20000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [slug, chapterId]);

  const refreshBody = useCallback(async () => {
    if (!fetchBody) return;
    const forIdentity = identityRef.current;
    const fresh = await fetchBody().catch(() => null);
    if (identityRef.current !== forIdentity) return;
    if (fresh !== null) {
      setBody(fresh);
      onBodyChanged?.(fresh);
    }
  }, [fetchBody, onBodyChanged]);

  const selectAndScrollCard = useCallback(
    (id: string) => {
      setSelectedId(id);
      // Riwayat drawer: a highlight click opens the drawer to its
      // card; wait a beat for the slide-in before scrolling.
      if (historyDrawer) onHistoryOpenChange?.(true);
      window.setTimeout(
        () =>
          cardRefs.current
            .get(id)
            ?.scrollIntoView({ behavior: "smooth", block: "center" }),
        historyDrawer ? 90 : 0,
      );
    },
    [historyDrawer, onHistoryOpenChange],
  );

  // Escape closes the Riwayat drawer (draft/legend keep priority
  // in onPanelKeyDown when focus is inside the panel).
  useEffect(() => {
    if (!historyDrawer || !historyOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onHistoryOpenChange?.(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [historyDrawer, historyOpen, onHistoryOpenChange]);

  const selectAndScrollHighlight = useCallback((id: string) => {
    setSelectedId(id);
    highlightRefs.current
      .get(id)
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, []);

  // --- Selection → propose popup -------------------------------------------
  // Free-form block selection (Rizieq, 2026-12-21): a word, a
  // sentence, a whole paragraph, or a span crossing paragraphs.
  // On touch the popup must NOT open on touchend — a long-press
  // selects one word first, and opening immediately made it look
  // like only single words could be marked. Instead a floating
  // "Buat saran" pill appears and the editor drags the selection
  // handles as far as needed, then taps it. Mouse drags (desktop)
  // open the popup on release as before.
  const [touchSelection, setTouchSelection] = useState(false);
  const draftRef = useRef<SelectionDraft | null>(null);
  draftRef.current = draft;

  const selectionPoint = useCallback(
    (container: Node, offset: number) => {
      const el =
        container instanceof Element ? container : container.parentElement;
      const paraEl = el?.closest<HTMLElement>("[data-para-index]");
      if (!paraEl) return null;
      const pre = document.createRange();
      pre.selectNodeContents(paraEl);
      pre.setEnd(container, offset);
      return {
        paragraphIndex: Number(paraEl.dataset.paraIndex),
        offset: runeLen(pre.toString()),
      };
    },
    [],
  );

  const captureSelection = useCallback(() => {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0)
      return;
    const range = selection.getRangeAt(0);
    const start = selectionPoint(range.startContainer, range.startOffset);
    const end = selectionPoint(range.endContainer, range.endOffset);
    if (!start || !end) return;
    const span = buildSelectionSpan(
      paragraphs.map((paragraph) => ({
        text: paragraph.text,
        offsetBase: paragraph.offsetBase,
        box: paragraph.box !== null,
      })),
      start,
      end,
    );
    if (span === "empty") return;
    if (span === "box") {
      setNotice(
        L(
          "Kotak teks tidak bisa ditandai.",
          "Text boxes cannot be highlighted.",
        ),
      );
      return;
    }
    const rect = range.getBoundingClientRect();
    setTouchSelection(false);
    setDraft({
      ...span,
      base: span,
      scope: "selection",
      // 320px phones: innerWidth-332 is negative, which used to
      // push the popup off the left edge.
      x: Math.max(12, Math.min(rect.left, window.innerWidth - 332)),
      y: Math.max(12, Math.min(rect.bottom + 8, window.innerHeight - 340)),
    });
    setDraftErrorType(null);
    setDraftText(span.text);
    setDraftComment("");
  }, [L, paragraphs, selectionPoint]);

  const onTextPointerUp = useCallback(
    (e: ReactPointerEvent) => {
      if (e.pointerType === "mouse") {
        captureSelection();
        return;
      }
      // Touch/pen: wait a beat for the native selection to settle,
      // then offer the pill. Dragging the handles keeps the pill;
      // collapsing the selection hides it (selectionchange below).
      window.setTimeout(() => {
        const selection = window.getSelection();
        if (
          selection &&
          !selection.isCollapsed &&
          selection.toString().trim() &&
          !draftRef.current
        ) {
          setTouchSelection(true);
        }
      }, 60);
    },
    [captureSelection],
  );

  useEffect(() => {
    if (!touchSelection) return;
    const onSelectionChange = () => {
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed) setTouchSelection(false);
    };
    document.addEventListener("selectionchange", onSelectionChange);
    return () =>
      document.removeEventListener("selectionchange", onSelectionChange);
  }, [touchSelection]);

  const applyScope = useCallback(
    (scope: SelectionScope) => {
      setDraft((current) => {
        if (!current) return current;
        const span = expandSelectionSpan(
          paragraphs.map((paragraph) => ({
            text: paragraph.text,
            offsetBase: paragraph.offsetBase,
            box: paragraph.box !== null,
          })),
          current.base,
          scope,
        );
        setDraftText(span.text);
        return { ...current, ...span, scope };
      });
    },
    [paragraphs],
  );

  const submitDraft = async () => {
    if (!draft || !draftErrorType || draftBusy) return;
    // Hapus always proposes deleting the span. Typo/Kurang Tepat
    // with an unchanged replacement and a note is a typed comment;
    // a changed replacement is a text suggestion.
    const kind =
      draftErrorType !== "delete" && draftText === draft.text
        ? "comment"
        : "suggestion";
    if (kind === "comment" && !draftComment.trim()) return;
    setDraftBusy(true);
    try {
      const created = await createSuggestion(slug, chapterId, {
        kind,
        errorType: draftErrorType,
        paragraphIndex: draft.paragraphIndex,
        startOffset: draft.startOffset,
        endOffset: draft.endOffset,
        quotedText: draft.text,
        originalText: draft.text,
        replacementText:
          kind === "suggestion"
            ? draftErrorType === "delete"
              ? ""
              : draftText
            : undefined,
        comment: draftComment.trim() || undefined,
      });
      setSuggestions((prev) => [...prev, created]);
      setCounts((prev) => ({ ...prev, pending: prev.pending + 1 }));
      onPendingChange?.(counts.pending + 1);
      setFilter("pending");
      setSelectedId(created.id);
      setDraft(null);
      window.getSelection()?.removeAllRanges();
      setNotice(
        kind === "comment"
          ? L("Komentar terkirim.", "Comment posted.")
          : L("Saran terkirim, menunggu keputusan penulis.", "Suggestion sent, awaiting the author."),
      );
    } catch (err) {
      setNotice(
        err instanceof ApiError && err.data.error === "anchor_not_found"
          ? L(
              "Teks berubah. Muat ulang.",
              "Text changed. Reload and retry.",
            )
          : L("Gagal mengirim. Coba lagi.", "Failed to send. Try again."),
      );
    } finally {
      setDraftBusy(false);
    }
  };

  // --- Decide / reply --------------------------------------------------------
  const decide = useCallback(
    async (sg: ChapterSuggestion, action: "accept" | "reject") => {
      if (busyId) return;
      setBusyId(sg.id);
      try {
        const result = await decideSuggestion(sg.id, action);
        setSuggestions((prev) =>
          prev.map((row) =>
            row.id === sg.id
              ? { ...result.suggestion, replies: row.replies }
              : row,
          ),
        );
        setCounts((prev) => ({
          ...prev,
          pending: Math.max(0, prev.pending - 1),
          [result.suggestion.status]:
            prev[result.suggestion.status] + 1,
        }));
        onPendingChange?.(Math.max(0, counts.pending - 1));
        if (result.chapterBody !== null) {
          setBody(result.chapterBody);
          onBodyChanged?.(result.chapterBody);
        }
        setNotice(
          sg.kind === "comment"
            ? action === "accept"
              ? L("Komentar ditandai selesai.", "Comment resolved.")
              : L("Komentar ditolak.", "Comment rejected.")
            : action === "accept"
              ? result.hasPendingEdit
                ? L("Saran diterima masuk draf perubahan. Pembaca masih membaca versi terbit sampai kamu Terbitkan Perubahan.", "Suggestion accepted into the pending draft. Readers keep the published version until you publish the change.")
                : L("Saran diterima dan diterapkan ke bab.", "Suggestion accepted and applied.")
              : L("Saran ditolak.", "Suggestion rejected."),
        );
      } catch (err) {
        if (err instanceof ApiError && err.data.error === "suggestion_orphaned") {
          setNotice(
            L(
              "Span teksnya sudah tidak ada — saran ditandai terlepas.",
              "The anchored span is gone — the suggestion is marked orphaned.",
            ),
          );
          void load();
        } else if (
          err instanceof ApiError &&
          err.data.error === "chapter_too_short"
        ) {
          const detail = chapterTooShortDetail(err);
          setNotice(
            L(
              `Saran belum diterapkan: bab terbit ini akan turun di bawah 700 kata${detail ? ` ${detail}` : ""}. Saran tetap menunggu — panjangkan babnya dulu.`,
              `Suggestion not applied: this published chapter would drop below 700 words${detail ? ` ${detail}` : ""}. It stays pending — lengthen the chapter first.`,
            ),
          );
        } else {
          setNotice(L("Gagal memutuskan saran.", "Failed to decide the suggestion."));
        }
      } finally {
        setBusyId(null);
      }
    },
    [busyId, counts.pending, L, load, onBodyChanged, onPendingChange],
  );

  const decideBatch = async (
    rows: ChapterSuggestion[],
    action: "accept" | "reject",
  ) => {
    if (batchBusy || rows.length === 0) return;
    setBatchBusy(true);
    let done = 0;
    let orphaned = 0;
    let failed = 0;
    let tooShort = 0;
    let tooShortDetail: string | null = null;
    let landedInDraft = false;
    for (const sg of rows) {
      try {
        const decided = await decideSuggestion(sg.id, action);
        if (decided.hasPendingEdit) landedInDraft = true;
        done += 1;
      } catch (err) {
        if (err instanceof ApiError && err.data.error === "suggestion_orphaned")
          orphaned += 1;
        else if (
          err instanceof ApiError &&
          err.data.error === "chapter_too_short"
        ) {
          tooShort += 1;
          tooShortDetail ??= chapterTooShortDetail(err);
        } else failed += 1;
      }
    }
    setBatchBusy(false);
    setNotice(
      L(
        `${done} saran di bab ini ${action === "accept" ? "diterima" : "ditolak"}${orphaned ? `, ${orphaned} terlepas` : ""}${tooShort ? `, ${tooShort} dilewati karena bab akan di bawah 700 kata${tooShortDetail ? ` ${tooShortDetail}` : ""} (tetap menunggu)` : ""}${failed ? `, ${failed} gagal (masih menunggu, belum berubah)` : ""}.`,
        `${done} suggestion(s) in this chapter ${action === "accept" ? "accepted" : "rejected"}${orphaned ? `, ${orphaned} orphaned` : ""}${tooShort ? `, ${tooShort} skipped because the chapter would drop below 700 words${tooShortDetail ? ` ${tooShortDetail}` : ""} (still pending)` : ""}${failed ? `, ${failed} failed (still pending, unchanged)` : ""}.`,
      ) +
        (landedInDraft
          ? L(
              " Bab ini terbit: yang diterima masuk draf perubahan, pembaca masih membaca versi terbit sampai kamu Terbitkan Perubahan.",
              " This chapter is live: accepted ones landed in the pending draft; readers keep the published version until you publish the change.",
            )
          : ""),
    );
    await load();
    if (action === "accept") await refreshBody();
  };

  const pendingTextCount = pending.filter((s) => s.kind === "suggestion").length;
  const runAcceptAll = async () => {
    if (batchBusy) return;
    setBatchBusy(true);
    try {
      // Per-chapter scope: this panel shows one chapter, so
      // "Terima Semua" applies only this chapter's pending text
      // suggestions — never unseen suggestions in other chapters.
      const result = await acceptAllSuggestions(slug, chapterId);
      setNotice(
        L(
          `Terima semua di bab ini: ${result.applied} diterapkan, ${result.orphaned} terlepas, ${result.skippedComments} komentar dilewati (tetap menunggu)${result.tooShort ? `, ${result.tooShort} dilewati karena bab akan di bawah 700 kata${result.tooShortDetail ? ` ${result.tooShortDetail}` : ""} (tetap menunggu)` : ""}${result.failed ? `, ${result.failed} gagal (masih menunggu)` : ""}. Bab lain tidak berubah.`,
          `Accept all in this chapter: ${result.applied} applied, ${result.orphaned} orphaned, ${result.skippedComments} comment(s) skipped (still pending)${result.tooShort ? `, ${result.tooShort} skipped because the chapter would drop below 700 words${result.tooShortDetail ? ` ${result.tooShortDetail}` : ""} (still pending)` : ""}${result.failed ? `, ${result.failed} failed (still pending)` : ""}. Other chapters are unchanged.`,
        ) +
          (result.hasPendingEdit
            ? L(
                " Saran yang diterima masuk draf perubahan; pembaca masih membaca versi terbit sampai kamu Terbitkan Perubahan.",
                " Accepted suggestions landed in the pending draft; readers keep the published version until you publish the change.",
              )
            : ""),
      );
      setConfirmAcceptAll(false);
      await load();
      await refreshBody();
    } catch {
      setNotice(
        L(
          "Terima semua di bab ini gagal sebelum selesai. Periksa daftar saran — yang sudah diterima tidak akan diterapkan dua kali.",
          "Accept all in this chapter failed before finishing. Check the suggestion list — accepted ones will not be applied twice.",
        ),
      );
      await load();
    } finally {
      setBatchBusy(false);
    }
  };

  const submitReply = async (sg: ChapterSuggestion) => {
    const text = (replyDrafts[sg.id] ?? "").trim();
    if (!text || busyId) return;
    setBusyId(sg.id);
    try {
      const reply = await replyToSuggestion(sg.id, text);
      setSuggestions((prev) =>
        prev.map((row) =>
          row.id === sg.id ? { ...row, replies: [...row.replies, reply] } : row,
        ),
      );
      setReplyDrafts((prev) => ({ ...prev, [sg.id]: "" }));
    } catch {
      setNotice(L("Balasan gagal terkirim.", "Reply failed to send."));
    } finally {
      setBusyId(null);
    }
  };

  // --- Cancel own pending comment/suggestion ---------------------------------
  // Guest Riwayat drawer (Rizieq, 2026-12-21): the editor withdraws
  // their own still-pending row. Confirm first; the server enforces
  // proposer-only + pending-only, so a race with the author's
  // decision surfaces as a notice + reload, never a silent delete.
  const cancelOwn = async (sg: ChapterSuggestion) => {
    if (busyId) return;
    const ok = await confirm(
      sg.kind === "comment"
        ? L(
            "Komentar ini dihapus dan penulis tidak bisa melihatnya lagi.",
            "This comment will be deleted and the author will no longer see it.",
          )
        : L(
            "Saran ini dihapus dan penulis tidak bisa melihatnya lagi.",
            "This suggestion will be deleted and the author will no longer see it.",
          ),
      {
        title:
          sg.kind === "comment"
            ? L("Batalkan komentar?", "Cancel this comment?")
            : L("Batalkan saran?", "Cancel this suggestion?"),
        confirmLabel: L("Ya, batalkan", "Yes, cancel it"),
        destructive: true,
      },
    );
    if (!ok) return;
    setBusyId(sg.id);
    try {
      await cancelSuggestion(sg.id);
      setSuggestions((prev) => prev.filter((row) => row.id !== sg.id));
      setCounts((prev) => ({
        ...prev,
        pending: Math.max(0, prev.pending - 1),
      }));
      onPendingChange?.(Math.max(0, counts.pending - 1));
      if (selectedId === sg.id) setSelectedId(null);
      setNotice(
        sg.kind === "comment"
          ? L("Komentar dibatalkan.", "Comment cancelled.")
          : L("Saran dibatalkan.", "Suggestion cancelled."),
      );
    } catch (err) {
      if (
        err instanceof ApiError &&
        (err.data.error === "suggestion_not_pending" ||
          err.data.error === "suggestion_not_found")
      ) {
        setNotice(
          L(
            "Sudah diputuskan penulis, tidak bisa dibatalkan.",
            "Already decided by the author; it can no longer be cancelled.",
          ),
        );
        void load();
      } else {
        setNotice(
          L("Gagal membatalkan. Coba lagi.", "Failed to cancel. Try again."),
        );
      }
    } finally {
      setBusyId(null);
    }
  };

  // --- Common fixes → batch suggestions --------------------------------------
  const createFixSuggestions = async (kind?: CommonFixKind) => {
    const rows = freshFixes.filter((f) => !kind || f.kind === kind);
    if (rows.length === 0 || batchBusy) return;
    setBatchBusy(true);
    let created = 0;
    let failed = 0;
    const rawLines = body.split("\n");
    const nonEmpty = rawLines
      .map((line) => ({ line, trimmed: trimPara(line) }))
      .filter((r) => r.trimmed.length > 0);
    for (const fix of rows) {
      const para = nonEmpty[fix.paragraphIndex];
      if (!para) continue;
      const lead = para.line.length - para.line.replace(/^[ \t\r]+/, "").length;
      const localStart = fix.paragraphOffset - lead;
      if (localStart < 0) continue;
      const startOffset = runeLen(para.trimmed.slice(0, localStart));
      try {
        await createSuggestion(slug, chapterId, {
          kind: "suggestion",
          errorType: "typo",
          paragraphIndex: fix.paragraphIndex,
          startOffset,
          endOffset: startOffset + runeLen(fix.original),
          quotedText: fix.original,
          originalText: fix.original,
          replacementText: fix.replacement,
          comment: fix.message[lang],
        });
        created += 1;
      } catch {
        // Anchor moved (concurrent edit) — skip, the rest still
        // land, but the count is reported, never hidden as "0".
        failed += 1;
      }
    }
    setBatchBusy(false);
    setNotice(
      L(
        `${created} saran perbaikan umum dibuat${failed ? `, ${failed} gagal (jangkar teks berubah — muat ulang lalu coba lagi)` : ""}.`,
        `${created} common-fix suggestion(s) created${failed ? `, ${failed} failed (anchor moved — reload and retry)` : ""}.`,
      ),
    );
    await load();
  };

  // --- Keyboard review ---------------------------------------------------------
  const onPanelKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key === "Escape") {
      if (findOpen) {
        setFindOpen(false);
        return;
      }
      if (draft) {
        setDraft(null);
        return;
      }
      if (showLegend) {
        setShowLegend(false);
        return;
      }
    }
    const target = e.target as HTMLElement;
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement ||
      target.isContentEditable
    )
      return;
    const list = visible;
    if (list.length === 0) return;
    const index = list.findIndex((s) => s.id === selectedId);
    if (e.key === "j" || e.key === "ArrowDown") {
      e.preventDefault();
      const next = list[Math.min(list.length - 1, index + 1)] ?? list[0];
      selectAndScrollCard(next.id);
      selectAndScrollHighlight(next.id);
    } else if (e.key === "k" || e.key === "ArrowUp") {
      e.preventDefault();
      const prev = list[Math.max(0, index - 1)] ?? list[list.length - 1];
      selectAndScrollCard(prev.id);
      selectAndScrollHighlight(prev.id);
    } else if ((e.key === "a" || e.key === "r" || e.key === "x") && isNovelAuthor) {
      const current = list[index];
      if (current && current.status === "pending") {
        e.preventDefault();
        void decide(current, e.key === "a" ? "accept" : "reject");
      }
    }
  };

  const batchGroups = useMemo(
    () =>
      suggestBatchGroups(
        pending.map((sg) => ({
          id: sg.id,
          type: suggestionErrorType(sg) ?? sg.kind,
          status: sg.status,
        })),
        { minGroupSize: 2 },
      ).byType,
    [pending],
  );
  const proposerGroups = useMemo(() => {
    const map = new Map<string, ChapterSuggestion[]>();
    for (const sg of pending) {
      const key = sg.authorName || sg.authorId;
      map.set(key, [...(map.get(key) ?? []), sg]);
    }
    return [...map.entries()].filter(([, rows]) => rows.length >= 2);
  }, [pending]);

  const findMarkClass = (match: ChapterFindMatch) =>
    match.index === activeFind
      ? "bg-ice-calm px-px text-white shadow-sm dark:bg-ice dark:text-graphite"
      : "bg-ice-soft px-px text-inherit underline decoration-ice-deep/60 decoration-2 underline-offset-4 dark:bg-ice/25 dark:decoration-ice-bright/70";

  const renderParagraph = (paragraph: string, paragraphIndex: number) => {
    const runes = [...paragraph];
    const findSpans = findByParagraph.get(paragraphIndex) ?? [];
    const spans = (spansByParagraph.get(paragraphIndex) ?? [])
      .map((s) => ({
        ...s,
        start: Math.max(0, Math.min(s.start, runes.length)),
        end: Math.max(0, Math.min(s.end, runes.length)),
      }))
      .filter((s) => s.end > s.start)
      .sort((a, b) => spanPriority(a.suggestion) - spanPriority(b.suggestion));
    const boundaries = new Set<number>([0, runes.length]);
    for (const s of spans) {
      boundaries.add(s.start);
      boundaries.add(s.end);
    }
    for (const match of findSpans) {
      boundaries.add(Math.max(0, Math.min(match.start, runes.length)));
      boundaries.add(Math.max(0, Math.min(match.end, runes.length)));
    }
    const points = [...boundaries].sort((a, b) => a - b);
    const nodes: ReactNode[] = [];
    for (let i = 0; i + 1 < points.length; i++) {
      const from = points[i];
      const to = points[i + 1];
      if (to <= from) continue;
      const text = runes.slice(from, to).join("");
      const covering = spans.filter((s) => s.start <= from && s.end >= to);
      const top = covering[0];
      const findMatch = findSpans.find(
        (match) => match.start <= from && match.end >= to,
      );
      let node: ReactNode;
      if (!top) {
        node = <span>{text}</span>;
      } else {
        const sg = top.suggestion;
        node = (
          <mark
            ref={(el) => {
              // Always refresh: after an accept rewrites the body
              // the old node is detached and scroll silently died.
              if (el) highlightRefs.current.set(sg.id, el);
            }}
            data-suggestion-id={sg.id}
            title={`${sg.authorName} · ${
              suggestionErrorType(sg)
                ? ERROR_TYPE_META[suggestionErrorType(sg)!].label[lang]
                : sg.kind === "comment"
                  ? L("Komentar", "Comment")
                  : L("Saran", "Suggestion")
            } · ${statusLabel(sg)}`}
            onClick={() => selectAndScrollCard(sg.id)}
            className={`cursor-pointer rounded-[3px] px-px ${highlightClass(sg, selectedId === sg.id)}`}
          >
            {text}
          </mark>
        );
      }
      nodes.push(
        findMatch ? (
          <mark
            key={i}
            ref={(el) => {
              if (el && from === findMatch.start) {
                findRefs.current.set(findMatch.index, el);
              }
            }}
            data-find-index={findMatch.index}
            className={`rounded-[3px] transition-colors duration-200 ${findMarkClass(findMatch)}`}
          >
            {node}
          </mark>
        ) : (
          <span key={i}>{node}</span>
        ),
      );
    }
    return nodes;
  };

  // Find highlight inside a text-box line: paragraph.text joins
  // title + lines with "\n", so each line knows its rune base.
  const renderFindText = (
    text: string,
    paragraphIndex: number,
    baseOffset: number,
  ): ReactNode => {
    const matches = (findByParagraph.get(paragraphIndex) ?? []).filter(
      (match) =>
        match.end > baseOffset && match.start < baseOffset + runeLen(text),
    );
    if (matches.length === 0) return text;
    const runes = [...text];
    const boundaries = new Set<number>([0, runes.length]);
    for (const match of matches) {
      boundaries.add(Math.max(0, match.start - baseOffset));
      boundaries.add(Math.min(runes.length, match.end - baseOffset));
    }
    const points = [...boundaries].sort((a, b) => a - b);
    const nodes: ReactNode[] = [];
    for (let i = 0; i + 1 < points.length; i++) {
      const from = points[i];
      const to = points[i + 1];
      if (to <= from) continue;
      const segment = runes.slice(from, to).join("");
      const match = matches.find(
        (m) => m.start - baseOffset <= from && m.end - baseOffset >= to,
      );
      nodes.push(
        match ? (
          <mark
            key={i}
            ref={(el) => {
              if (el && baseOffset + from === match.start) {
                findRefs.current.set(match.index, el);
              }
            }}
            data-find-index={match.index}
            className={`rounded-[3px] transition-colors duration-200 ${findMarkClass(match)}`}
          >
            {segment}
          </mark>
        ) : (
          <span key={i}>{segment}</span>
        ),
      );
    }
    return nodes;
  };

  const renderMentionText = (text: string) =>
    text.split(/(@[\p{L}\p{N}_][\p{L}\p{N}_ ]*)/gu).map((part, i) =>
      part.startsWith("@") && part.length > 1 ? (
        <span key={i} className="font-semibold text-ice-deep dark:text-ice-bright">
          {part}
        </span>
      ) : (
        <span key={i}>{part}</span>
      ),
    );

  const statusLabel = (sg: ChapterSuggestion) =>
    sg.status === "pending"
      ? sg.kind === "comment"
        ? L("Komentar terbuka", "Open comment")
        : L("Menunggu", "Pending")
      : sg.status === "accepted"
        ? sg.kind === "comment"
          ? L("Selesai", "Resolved")
          : L("Diterima", "Accepted")
        : sg.status === "rejected"
          ? L("Ditolak", "Rejected")
          : L("Terlepas", "Orphaned");

  return (
    <div
      ref={panelRef}
      tabIndex={0}
      onKeyDown={onPanelKeyDown}
      aria-label={L("Mode saran editor", "Editor suggestion mode")}
      className="flex min-h-0 flex-1 flex-col bg-white outline-none dark:bg-graphite"
    >
      {/* Slim header: title · pending count · quiet actions.
          Legend + keyboard hint live in the (i) popover.
          Guest room (Rizieq, 2026-12-21): this whole strip is
          gone — navbar already names the chapter, Riwayat badge
          carries the pending count, floating pill owns Find +
          chapter navigation. */}
      {!historyDrawer && (
      <div className="relative flex flex-wrap items-center gap-x-1 gap-y-2 border-b border-ink/10 px-4 py-2 dark:border-white/10">
        <h2 className="min-w-0 truncate text-[15px] font-semibold text-ink dark:text-white">
          {L("Mode Saran", "Suggestion Mode")}
          {chapterTitle && (
            <span className="font-medium text-ink/50 dark:text-white/50">
              {" · "}{chapterTitle}
            </span>
          )}
        </h2>
        <span className="ml-2 shrink-0 text-[13px] tabular-nums text-ink/55 dark:text-white/55">
          {`${counts.pending} ${L("menunggu", "pending")}`}
          <span className="hidden sm:inline">
            {` · ${L("Tinjauan", "Review")} ${progress.percent}%`}
          </span>
        </span>

        <span className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-0.5">
          {isNovelAuthor && pending.some((s) => s.kind === "suggestion") &&
            (confirmAcceptAll ? (
              <>
                <span className="max-w-[220px] text-[12px] font-semibold leading-tight text-ink/65 dark:text-white/65">
                  {L(
                    `Terima ${pendingTextCount} saran teks di bab ini saja? Bab lain tidak berubah.`,
                    `Accept ${pendingTextCount} text suggestion(s) in this chapter only? Other chapters won't change.`,
                  )}
                </span>
                <button
                  type="button"
                  disabled={batchBusy}
                  onClick={() => void runAcceptAll()}
                  className="aks-btn-primary aks-btn-sm"
                >
                  {L("Ya, terima semua di bab ini", "Yes, accept all in this chapter")}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmAcceptAll(false)}
                  className="aks-btn-ghost aks-btn-sm"
                >
                  {L("Batal", "Cancel")}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmAcceptAll(true)}
                className="aks-btn-ghost aks-btn-sm text-ice-deep hover:text-ice-deep dark:text-ice-bright dark:hover:text-ice-bright"
              >
                {L("Terima Semua di Bab Ini", "Accept All in This Chapter")}
              </button>
            ))}
          <button
            type="button"
            onClick={() => void load()}
            aria-label={L("Muat ulang", "Reload")}
            title={L("Muat ulang", "Reload")}
            className="aks-icon-btn"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]"><path d="M21 12a9 9 0 1 1-2.6-6.4M21 4v5h-5" /></svg>
          </button>
          <button
            type="button"
            onClick={() => setShowLegend((v) => !v)}
            aria-expanded={showLegend}
            aria-label={L("Keterangan warna & pintasan", "Highlight legend & shortcuts")}
            title={L("Keterangan warna & pintasan", "Highlight legend & shortcuts")}
            className={`aks-icon-btn ${
              showLegend
                ? "text-ice-deep dark:text-ice-bright"
                : "text-ink/55 hover:text-ink dark:text-white/55 dark:hover:text-white"
            }`}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]"><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></svg>
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="aks-btn-ghost aks-btn-sm"
            >
              {L("Tutup", "Close")}
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          )}
        </span>

        {showLegend && (
          <>
            <button
              type="button"
              aria-hidden="true"
              tabIndex={-1}
              onClick={() => setShowLegend(false)}
              className="fixed inset-0 z-40 cursor-default"
            />
            <div className="aks-popover absolute right-4 top-full z-popover mt-1 w-64 max-w-[calc(100vw-32px)] rounded-[24px] border border-ink/10 bg-white/90 p-3.5 shadow-[0_12px_32px_-16px_rgba(16,24,40,0.30)] backdrop-blur dark:border-white/10 dark:bg-graphite-surface/90">
              <p className="aks-kicker">
                {L("Keterangan", "Legend")}
              </p>
              <ul className="mt-2 space-y-1.5 text-[13px] font-medium text-ink/75 dark:text-white/75">
                <li><mark className="mr-1.5 rounded-[3px] bg-[#fef08a]/70 px-1 underline decoration-[#ca8a04]/70 decoration-2 underline-offset-4 dark:bg-[#facc15]/30">Aa</mark>{L("Typo", "Typo")}</li>
                <li><mark className="mr-1.5 rounded-[3px] bg-ice/35 px-1 underline decoration-ice-deep/70 decoration-2 underline-offset-4">Aa</mark>{L("Kurang Tepat", "Inaccurate")}</li>
                <li><mark className="mr-1.5 rounded-[3px] bg-danger/20 px-1 line-through decoration-danger/80 decoration-2">Aa</mark>{L("Hapus", "Delete")}</li>
                <li><mark className="mr-1.5 rounded-[3px] bg-success/50 px-1">Aa</mark>{L("Diterima", "Accepted")}</li>
                <li><mark className="mr-1.5 rounded-[3px] bg-ink/15 px-1 line-through dark:bg-white/10">Aa</mark>{L("Ditolak/terlepas", "Rejected/orphaned")}</li>
              </ul>
              <p className="mt-3 border-t border-ink/[0.08] pt-2.5 text-xs leading-5 text-ink/55 dark:border-white/10 dark:text-white/55">
                {L("Tandai teks · j/k pindah", "Highlight text · j/k to move")}
                {isNovelAuthor ? L(" · a terima · r tolak", " · a accept · r reject") : ""}
              </p>
            </div>
          </>
        )}
      </div>
      )}

      {notice && (
        <p role="status" className="aks-popover mx-4 mt-3 flex items-start gap-2 rounded-[24px] border border-ice-deep/20 bg-ice-soft/70 px-3.5 py-2.5 text-sm font-medium leading-6 text-ice-deep backdrop-blur dark:border-ice/25 dark:bg-ice/10 dark:text-ice-bright">
          <span className="min-w-0 flex-1">{notice}</span>
          <button
            type="button"
            aria-label={L("Tutup pemberitahuan", "Dismiss notice")}
            onClick={() => setNotice(null)}
            className="aks-icon-btn -my-1 h-8 w-8 shrink-0"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </p>
      )}
      {error && (
        <p role="alert" className="aks-popover mx-4 mt-3 rounded-[24px] border border-danger/25 bg-danger-soft/80 px-3.5 py-2.5 text-sm font-medium leading-6 text-danger backdrop-blur dark:border-danger-bright/30 dark:bg-danger/10 dark:text-danger-bright">
          {error}
          {loadError && (
            <>
              <span> </span>
              <button
                type="button"
                onClick={() => void load()}
                className="font-semibold underline underline-offset-4"
              >
                {L("Coba lagi", "Retry")}
              </button>
            </>
          )}
        </p>
      )}

      {/* Phone: chapter text takes the leftover height and the
          card rail hugs its content (capped at 58dvh, then the
          list scrolls) — the old fixed 55/45 split left a tall
          empty void under a single comment card.
          Guest Riwayat drawer: no rail at all — the text owns the
          full screen and the tabs/list overlay from the right. */}
      <div
        className={
          historyDrawer
            ? "relative flex min-h-0 flex-1"
            : `grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto] lg:grid-rows-none ${
                wide
                  ? "lg:grid-cols-[minmax(0,1fr)_440px] xl:grid-cols-[minmax(0,1fr)_480px]"
                  : "lg:grid-cols-[minmax(0,1fr)_400px]"
              }`
        }
      >
        {/* Chapter text with stabilo highlights */}
        <div
          className={`min-h-0 overflow-y-auto px-4 py-4 sm:px-8 sm:py-6 ${wide ? "lg:px-12 lg:py-8" : ""} ${historyDrawer ? "min-w-0 flex-1 !pb-32" : ""}`}
          onPointerUp={onTextPointerUp}
        >
          {paragraphs.length === 0 ? (
            <p className="aks-meta">
              {L("Bab ini masih kosong.", "This chapter is empty.")}
            </p>
          ) : (
            <div
              className={`mx-auto font-reader text-ink/95 dark:text-white/95 ${
                wide
                  ? "max-w-[76ch] text-[17px] leading-[1.85] sm:text-[18px] sm:leading-[1.9]"
                  : "max-w-[68ch] text-[16px] leading-[1.75] sm:text-[17px] sm:leading-[1.85]"
              }`}
            >
              {paragraphs.map((paragraph, i) =>
                paragraph.box ? (
                  <div
                    key={i}
                    data-para-index={i}
                    data-box="true"
                    className="mb-4 rounded-lg border border-ink/10 bg-ink/[0.02] px-4 py-3 dark:border-white/10 dark:bg-white/[0.03]"
                  >
                    {paragraph.box.title && (
                      <p className="font-body text-[13px] font-semibold uppercase tracking-[0.06em] text-ink/70 dark:text-white/70">
                        {renderFindText(paragraph.box.title, i, 0)}
                      </p>
                    )}
                    {paragraph.box.lines.map((line, j) => {
                      const base =
                        (paragraph.box!.title
                          ? runeLen(paragraph.box!.title) + 1
                          : 0) +
                        paragraph.box!.lines
                          .slice(0, j)
                          .reduce((sum, prev) => sum + runeLen(prev) + 1, 0);
                      return (
                        <p
                          key={j}
                          className="mt-1 whitespace-pre-wrap break-words text-[15px] leading-relaxed [overflow-wrap:anywhere]"
                        >
                          {renderFindText(line, i, base)}
                        </p>
                      );
                    })}
                  </div>
                ) : (
                  <p
                    key={i}
                    data-para-index={i}
                    data-offset-base={paragraph.offsetBase}
                    className={`mb-3 whitespace-pre-wrap break-words [overflow-wrap:anywhere] sm:mb-4 ${paragraph.alignClassName}`}
                  >
                    {renderParagraph(paragraph.text, i)}
                  </p>
                ),
              )}
            </div>
          )}
        </div>

        {/* Touch selection pill: long-press selects a word first;
            this waits while the editor drags the handles over a
            sentence/paragraph, then opens the error-type dialog. */}
        {touchSelection && !draft && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex justify-center px-3 [padding-bottom:calc(4.75rem+env(safe-area-inset-bottom))]">
            <button
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={captureSelection}
              className="aks-popover pointer-events-auto flex min-h-[48px] items-center gap-1.5 rounded-full bg-ice-calm px-5 text-sm font-semibold text-white shadow-[0_12px_32px_-12px_rgba(16,24,40,0.45)] transition active:scale-[0.97] dark:bg-ice dark:text-graphite"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]"><path d="m14 4 6 6-8.5 8.5H5.5V12.5zM12 6l6 6" /></svg>
              {L("Buat saran", "Make suggestion")}
            </button>
          </div>
        )}

        {/* Guest floating pill (Rizieq, 2026-12-21): Find teks +
            Bab Sebelumnya/Selanjutnya, pill blur melayang di
            bawah tengah. Find expands into a search bar above it:
            highlight semua hasil, hasil aktif beda warna, Enter /
            chevron lompat antar hasil (wrap). */}
        {historyDrawer && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col items-center gap-2 px-3 [padding-bottom:calc(0.75rem+env(safe-area-inset-bottom))]">
            {findOpen && (
              <div
                role="search"
                aria-label={L("Find teks", "Find text")}
                className="aks-popover pointer-events-auto flex max-w-[calc(100vw-24px)] items-center gap-1 rounded-full border border-ink/10 bg-white/85 py-1 pl-3.5 pr-1 shadow-[0_12px_32px_-12px_rgba(16,24,40,0.35)] backdrop-blur-xl dark:border-white/10 dark:bg-graphite-surface/85"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px] shrink-0 text-ink/50 dark:text-white/50"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.8-3.8" /></svg>
                <input
                  ref={findInputRef}
                  value={findQuery}
                  onChange={(e) => {
                    setFindQuery(e.target.value);
                    setFindIndex(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      stepFind(e.shiftKey ? -1 : 1);
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      setFindOpen(false);
                    }
                  }}
                  placeholder={L("Find teks…", "Find text…")}
                  aria-label={L("Find teks", "Find text")}
                  className="min-h-[44px] w-32 min-w-0 bg-transparent text-sm font-medium text-ink outline-none placeholder:text-ink/40 dark:text-white dark:placeholder:text-white/40 sm:w-52"
                />
                <span
                  aria-live="polite"
                  className="shrink-0 text-[13px] font-semibold tabular-nums text-ink/55 dark:text-white/55"
                >
                  {findQuery.trim()
                    ? `${activeFind + 1}/${findMatches.length}`
                    : "0/0"}
                </span>
                <button
                  type="button"
                  disabled={findMatches.length === 0}
                  onClick={() => stepFind(-1)}
                  aria-label={L("Hasil sebelumnya", "Previous result")}
                  title={L("Hasil sebelumnya", "Previous result")}
                  className="flex h-11 w-9 shrink-0 items-center justify-center rounded-full text-ink/70 transition hover:bg-ice-soft hover:text-ice-deep active:scale-[0.96] disabled:opacity-35 dark:text-white/70 dark:hover:bg-white/10 dark:hover:text-ice-bright"
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]"><path d="m6 15 6-6 6 6" /></svg>
                </button>
                <button
                  type="button"
                  disabled={findMatches.length === 0}
                  onClick={() => stepFind(1)}
                  aria-label={L("Hasil selanjutnya", "Next result")}
                  title={L("Hasil selanjutnya", "Next result")}
                  className="flex h-11 w-9 shrink-0 items-center justify-center rounded-full text-ink/70 transition hover:bg-ice-soft hover:text-ice-deep active:scale-[0.96] disabled:opacity-35 dark:text-white/70 dark:hover:bg-white/10 dark:hover:text-ice-bright"
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]"><path d="m6 9 6 6 6-6" /></svg>
                </button>
                <button
                  type="button"
                  onClick={() => setFindOpen(false)}
                  aria-label={L("Tutup find", "Close find")}
                  title={L("Tutup find", "Close find")}
                  className="flex h-11 w-9 shrink-0 items-center justify-center rounded-full text-ink/70 transition hover:bg-ice-soft hover:text-ice-deep active:scale-[0.96] dark:text-white/70 dark:hover:bg-white/10 dark:hover:text-ice-bright"
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]"><path d="M6 6l12 12M18 6L6 18" /></svg>
                </button>
              </div>
            )}
            <nav
              aria-label={L("Navigasi bab", "Chapter navigation")}
              className="aks-fade-in pointer-events-auto flex max-w-[calc(100vw-24px)] items-center gap-0.5 rounded-full border border-ink/10 bg-white/85 p-1 shadow-[0_12px_32px_-12px_rgba(16,24,40,0.35)] backdrop-blur-xl dark:border-white/10 dark:bg-graphite-surface/85"
            >
              <button
                type="button"
                disabled={!onPreviousChapter}
                onClick={onPreviousChapter}
                aria-label={L("Bab Sebelumnya", "Previous Chapter")}
                title={L("Bab Sebelumnya", "Previous Chapter")}
                className="flex min-h-[44px] items-center gap-0.5 rounded-full px-2.5 text-[13px] font-semibold text-ink/75 transition hover:bg-ice-soft hover:text-ice-deep active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-35 dark:text-white/75 dark:hover:bg-white/10 dark:hover:text-ice-bright sm:px-3.5"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px] shrink-0"><path d="m15 6-6 6 6 6" /></svg>
                <span className="max-[380px]:hidden">{L("Sebelumnya", "Previous")}</span>
              </button>
              <button
                type="button"
                aria-expanded={findOpen}
                onClick={() => (findOpen ? setFindOpen(false) : openFind())}
                aria-label={L("Find teks", "Find text")}
                title={L("Find teks", "Find text")}
                className={`flex min-h-[44px] items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold transition active:scale-[0.97] ${
                  findOpen
                    ? "bg-ice-calm text-white shadow-sm"
                    : "text-ice-deep hover:bg-ice-soft dark:text-ice-bright dark:hover:bg-white/10"
                }`}
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px] shrink-0"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.8-3.8" /></svg>
                Find
              </button>
              <button
                type="button"
                disabled={!onNextChapter}
                onClick={onNextChapter}
                aria-label={L("Bab Selanjutnya", "Next Chapter")}
                title={L("Bab Selanjutnya", "Next Chapter")}
                className="flex min-h-[44px] items-center gap-0.5 rounded-full px-2.5 text-[13px] font-semibold text-ink/75 transition hover:bg-ice-soft hover:text-ice-deep active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-35 dark:text-white/75 dark:hover:bg-white/10 dark:hover:text-ice-bright sm:px-3.5"
              >
                <span className="max-[380px]:hidden">{L("Selanjutnya", "Next")}</span>
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px] shrink-0"><path d="m9 6 6 6-6 6" /></svg>
              </button>
            </nav>
          </div>
        )}

        {/* Right anchored list — or, in the guest room, the
            Riwayat drawer sliding over the full-screen text. */}
        {historyDrawer && (
          <button
            type="button"
            aria-label={L("Tutup riwayat", "Close history")}
            tabIndex={historyOpen ? 0 : -1}
            onClick={() => onHistoryOpenChange?.(false)}
            data-open={historyOpen}
            className="aks-drawer-backdrop absolute inset-0 z-30 h-full w-full cursor-default bg-navy-deeper/40 backdrop-blur-sm dark:bg-black/50"
          />
        )}
        <aside
          role={historyDrawer ? "dialog" : undefined}
          aria-modal={historyDrawer ? true : undefined}
          aria-label={
            historyDrawer ? L("Riwayat", "History") : undefined
          }
          aria-hidden={historyDrawer ? !historyOpen : undefined}
          inert={historyDrawer ? !historyOpen : undefined}
          data-open={historyDrawer ? historyOpen : undefined}
          className={
            historyDrawer
              ? "aks-drawer-panel-right absolute inset-y-2 right-2 z-40 flex w-[min(92vw,400px)] flex-col overflow-hidden rounded-[28px] border border-ink/[0.06] bg-white/85 shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-graphite/85 lg:inset-y-3 lg:right-3 lg:w-[420px]"
              : "flex max-h-[58dvh] min-h-0 flex-col border-t border-ink/10 dark:border-white/10 lg:max-h-none lg:border-l lg:border-t-0"
          }
        >
          {historyDrawer && (
            <div className="flex shrink-0 items-center gap-2 px-4 pb-1 pt-4">
              <h3 className="min-w-0 flex-1 truncate text-[17px] font-bold text-ink dark:text-white">
                {L("Riwayat", "History")}
                <span className="ml-2 text-[13px] font-medium tabular-nums text-ink/50 dark:text-white/50">
                  {`${counts.pending} ${L("menunggu", "pending")}`}
                </span>
              </h3>
              <button
                type="button"
                onClick={() => onHistoryOpenChange?.(false)}
                aria-label={L("Tutup riwayat", "Close history")}
                className="aks-icon-btn !rounded-full bg-ink/[0.04] dark:bg-white/[0.06]"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5"><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            </div>
          )}
          <div className="px-3 pt-3">
          {/* Riwayat tabs like the HP bottom bar (Rizieq,
              2026-12-21): icon only, the label shows only on the
              selected pill, and the pending number is just a
              badge on the Menunggu icon. */}
          <div className="flex gap-1 rounded-full border border-ink/10 bg-ink/[0.03] p-1 backdrop-blur dark:border-white/10 dark:bg-white/[0.04]" role="tablist" aria-label={L("Filter saran", "Suggestion filter")}>
            {(
              [
                ["pending", L("Menunggu", "Pending"), "M12 7v5l3 2M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18Z"],
                ["all", L("Semua", "All"), "M4 6h16M4 12h16M4 18h16"],
                ["comment", L("Komentar", "Comments"), "M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5Z"],
                ["done", L("Selesai", "Done"), "m5 13 4 4L19 7"],
              ] as [FilterTab, string, string][]
            ).map(([tab, label, icon]) => {
              const active = filter === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-label={
                    tab === "pending"
                      ? `${label} (${counts.pending})`
                      : label
                  }
                  title={label}
                  onClick={() => setFilter(tab)}
                  className={`relative flex min-h-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-full text-[13px] transition-all duration-300 [transition-timing-function:cubic-bezier(0.32,0.72,0,1)] active:scale-[0.98] ${
                    active
                      ? "min-w-0 flex-1 bg-ice-calm px-3 font-semibold text-white shadow-sm"
                      : "w-11 shrink-0 font-medium text-ink/60 hover:bg-white hover:text-ink dark:text-white/60 dark:hover:bg-white/10 dark:hover:text-white"
                  }`}
                >
                  <span className="relative shrink-0">
                    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5"><path d={icon} /></svg>
                    {tab === "pending" && counts.pending > 0 && (
                      <span className="absolute -right-2 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-0.5 text-[10px] font-bold tabular-nums leading-none text-white">
                        {counts.pending > 99 ? "99+" : counts.pending}
                      </span>
                    )}
                  </span>
                  {active && <span className="truncate">{label}</span>}
                </button>
              );
            })}
          </div>
          </div>

          {/* Batch by type / proposer (author) + common fixes */}
          <div className="px-4">
            {isNovelAuthor && (batchGroups.length > 0 || proposerGroups.length > 0) && (
              <div className="border-b border-ink/[0.08] py-2.5 dark:border-white/10">
                <p className="aks-kicker">
                  {L("Batch per tipe", "Batch by type")}
                </p>
                <div className="mt-1.5 space-y-1">
                  {batchGroups.map((group) => {
                    const rows = pending.filter(
                      (sg) => (suggestionErrorType(sg) ?? sg.kind) === group.type,
                    );
                    return (
                      <div key={group.key} className="flex items-center gap-1.5 text-sm">
                        <span className="min-w-0 flex-1 text-[13px] font-medium tabular-nums text-ink dark:text-white">
                          {`${
                            group.type === "typo" ||
                            group.type === "inaccurate" ||
                            group.type === "delete"
                              ? ERROR_TYPE_META[group.type].label[lang]
                              : group.type === "comment"
                                ? L("Komentar", "Comments")
                                : L("Saran teks", "Text suggestions")
                          } · ${group.count}`}
                        </span>
                        <button type="button" disabled={batchBusy} onClick={() => void decideBatch(rows, "accept")} className="min-h-[44px] rounded-full px-2.5 text-xs font-semibold text-ice-deep transition-colors hover:bg-ice-soft disabled:opacity-50 dark:text-ice-bright dark:hover:bg-white/10">
                          {rows.every((sg) => sg.kind === "comment") ? L("Selesaikan", "Resolve") : L("Terima", "Accept")}
                        </button>
                        <button type="button" disabled={batchBusy} onClick={() => void decideBatch(rows, "reject")} className="min-h-[44px] rounded-full px-2.5 text-xs font-semibold text-danger transition-colors hover:bg-danger-soft disabled:opacity-50 dark:text-danger-bright dark:hover:bg-danger/10">
                          {L("Tolak", "Reject")}
                        </button>
                      </div>
                    );
                  })}
                  {proposerGroups.map(([name, rows]) => (
                    <div key={name} className="flex items-center gap-1.5 text-sm">
                      <span className="min-w-0 flex-1 truncate text-[13px] font-medium tabular-nums text-ink dark:text-white">
                        {`${name} · ${rows.length}`}
                      </span>
                      <button type="button" disabled={batchBusy} onClick={() => void decideBatch(rows, "accept")} className="min-h-[44px] rounded-full px-2.5 text-xs font-semibold text-ice-deep transition-colors hover:bg-ice-soft disabled:opacity-50 dark:text-ice-bright dark:hover:bg-white/10">
                        {L("Terima", "Accept")}
                      </button>
                      <button type="button" disabled={batchBusy} onClick={() => void decideBatch(rows, "reject")} className="min-h-[44px] rounded-full px-2.5 text-xs font-semibold text-danger transition-colors hover:bg-danger-soft disabled:opacity-50 dark:text-danger-bright dark:hover:bg-danger/10">
                        {L("Tolak", "Reject")}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="border-b border-ink/[0.08] dark:border-white/10">
              <button
                type="button"
                aria-expanded={showFixes}
                onClick={() => setShowFixes((v) => !v)}
                className="flex min-h-[44px] w-full items-center gap-1.5 text-left"
              >
                <span className="text-[13px] font-semibold text-ink dark:text-white">
                  {`${L("Perbaikan umum", "Common fixes")} `}
                </span>
                <span className="text-[13px] font-medium text-ink/45 dark:text-white/45">
                  {`· ${freshFixes.length}`}
                </span>
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={`ml-auto h-4 w-4 shrink-0 text-ink/45 transition-transform duration-200 dark:text-white/45 ${showFixes ? "rotate-180" : "-rotate-90"}`}><path d="m6 9 6 6 6-6" /></svg>
              </button>
              {showFixes && (
                <div className="space-y-1 pb-3">
                  <p className="pb-1 text-xs leading-5 text-ink/55 dark:text-white/55">
                    {L(
                      "Saran batch · penulis yang memutuskan.",
                      "Batch suggestions · writer decides.",
                    )}
                  </p>
                  {(Object.keys(FIX_KIND_LABEL) as CommonFixKind[]).map((kind) => {
                    const rows = freshFixes.filter((f) => f.kind === kind);
                    if (rows.length === 0) return null;
                    return (
                      <div key={kind} className="flex items-center gap-1.5 text-sm">
                        <span className="min-w-0 flex-1 text-[13px] font-medium tabular-nums text-ink dark:text-white">
                          {`${FIX_KIND_LABEL[kind][lang]} · ${rows.length}`}
                        </span>
                        <button type="button" disabled={batchBusy} onClick={() => void createFixSuggestions(kind)} className="min-h-[44px] rounded-full px-2.5 text-xs font-semibold text-ice-deep transition-colors hover:bg-ice-soft disabled:opacity-50 dark:text-ice-bright dark:hover:bg-white/10">
                          {L("Buat saran", "Create")}
                        </button>
                      </div>
                    );
                  })}
                  {freshFixes.length > 0 && (
                    <button type="button" disabled={batchBusy} onClick={() => void createFixSuggestions()} className="aks-btn-primary aks-btn-sm mt-1 w-full">
                      {L(`Buat semua (${freshFixes.length})`, `Create all (${freshFixes.length})`)}
                    </button>
                  )}
                  {freshFixes.length === 0 && (
                    <p className="aks-meta">
                      {L("Tidak ada perbaikan umum baru.", "No new common fixes.")}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-2.5">
            {loading ? (
              <SkeletonLines
                label={L("Memuat saran…", "Loading suggestions…")}
                lines={4}
              />
            ) : visible.length === 0 ? (
              error ? null : (
              <div className="px-1 py-6 text-left">
                <p className="font-reader text-[17px] font-semibold text-ink dark:text-white">
                  {filter === "pending"
                    ? L("Tidak ada yang menunggu.", "Nothing pending.")
                    : L("Belum ada saran.", "No suggestions yet.")}
                </p>
                <p className="mt-1.5 max-w-[36ch] text-[13px] leading-5 text-ink/55 dark:text-white/55">
                  {L("Tandai teks · j/k pindah", "Highlight text · j/k to move")}
                  {isNovelAuthor ? L(" · a terima · r tolak", " · a accept · r reject") : ""}
                </p>
              </div>
              )
            ) : (
              visible.map((sg) => {
                const diff =
                  sg.kind === "suggestion"
                    ? wordDiff(sg.originalText || sg.quotedText, sg.replacementText)
                    : null;
                // Server allows the novel author, the proposer, and
                // active contracted editors/translators; this panel
                // only mounts for the author or a contracted guest.
                const canReply = currentUserId !== null;
                const replyText = replyDrafts[sg.id] ?? "";
                const mentionQuery = /@([\p{L}\p{N}_ ]*)$/u.exec(replyText)?.[1] ?? null;
                return (
                  <article
                    key={sg.id}
                    ref={(el) => {
                      if (el) cardRefs.current.set(sg.id, el);
                    }}
                    onClick={() => {
                      selectAndScrollHighlight(sg.id);
                      // Phone drawer covers the text: close it so
                      // the jump lands visible. Desktop panel
                      // stays open beside the text.
                      if (
                        historyDrawer &&
                        !window.matchMedia("(min-width: 1024px)").matches
                      ) {
                        onHistoryOpenChange?.(false);
                      }
                    }}
                    className={`cursor-pointer rounded-lg border p-3 transition-colors ${
                      selectedId === sg.id
                        ? "border-ice-deep/50 bg-ice-soft/40 ring-1 ring-ice-deep/30 dark:border-ice/50 dark:bg-ice/[0.08] dark:ring-ice/30"
                        : "border-ink/10 hover:border-ink/25 dark:border-white/10 dark:hover:border-white/25"
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      {(() => {
                        const errorType = suggestionErrorType(sg);
                        return (
                          <span className={`aks-badge ${
                            errorType
                              ? ERROR_TYPE_META[errorType].chip
                              : sg.kind === "comment"
                                ? "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
                                : "bg-[#fef9c3] text-[#854d0e] dark:bg-warning/15 dark:text-warning-bright"
                          }`}>
                            {errorType
                              ? ERROR_TYPE_META[errorType].label[lang]
                              : sg.kind === "comment"
                                ? L("Komentar", "Comment")
                                : L("Saran", "Suggestion")}
                          </span>
                        );
                      })()}
                      <span className="font-medium text-ink/55 dark:text-white/55">{statusLabel(sg)}</span>
                      <span className="ml-auto font-medium tabular-nums text-ink/45 dark:text-white/45">
                        ¶{sg.paragraphIndex + 1}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[13px] font-semibold leading-5 text-ink dark:text-white">
                      {sg.authorName || L("Tanpa nama", "Unnamed")}
                    </p>
                    <blockquote className={`mt-1 line-clamp-4 border-l-2 pl-2.5 font-reader text-[15px] italic leading-[1.5] text-ink/75 dark:text-white/75 ${
                      suggestionErrorType(sg)
                        ? ERROR_TYPE_META[suggestionErrorType(sg)!].border
                        : "border-ice-deep/40 dark:border-ice/50"
                    }`}>
                      “{sg.quotedText}”
                    </blockquote>

                    {diff && (
                      <div className="mt-2 rounded-md bg-ink/[0.03] px-2.5 py-1.5 text-sm leading-[1.55] dark:bg-white/[0.04]">
                        <p className="aks-kicker mb-1 tabular-nums">
                          {L("Perubahan", "Diff")} · +{diff.stats.addedWords} / −{diff.stats.removedWords} {L("kata", "words")}
                        </p>
                        <p className="whitespace-pre-wrap break-words">
                          {diff.segments.map((seg, i) =>
                            seg.kind === "equal" ? (
                              <span key={i}>{seg.text}</span>
                            ) : seg.kind === "removed" ? (
                              <del key={i} className="rounded-[3px] bg-danger/15 px-px text-danger line-through dark:bg-danger/25 dark:text-danger-bright">{seg.text}</del>
                            ) : (
                              <ins key={i} className="rounded-[3px] bg-success/60 px-px font-semibold text-success no-underline dark:bg-success/25 dark:text-success-bright">{seg.text}</ins>
                            ),
                          )}
                          {sg.replacementText === "" && (
                            <span className="font-semibold text-danger dark:text-danger-bright"> {L("(hapus span ini)", "(delete this span)")}</span>
                          )}
                        </p>
                      </div>
                    )}
                    {sg.comment && (
                      <p className="mt-1.5 whitespace-pre-wrap break-words text-sm leading-[1.55] text-ink/85 dark:text-white/85">
                        {renderMentionText(sg.comment)}
                      </p>
                    )}

                    {sg.replies.length > 0 && (
                      <ul className="mt-2 space-y-1.5 border-t border-ink/[0.08] pt-2 dark:border-white/10">
                        {sg.replies.map((reply) => (
                          <li key={reply.id} className="text-sm leading-[1.55]">
                            <span className="font-semibold text-ink dark:text-white">{reply.authorName}: </span>
                            <span className="whitespace-pre-wrap break-words text-ink/85 dark:text-white/85">
                              {renderMentionText(reply.body)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}

                    {sg.status === "pending" && isNovelAuthor && (
                      <div className="mt-2.5 flex gap-1.5" onClick={(e) => e.stopPropagation()}>
                        <button type="button" disabled={busyId === sg.id} onClick={() => void decide(sg, "accept")} className="aks-btn-primary flex-1">
                          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]"><path d="m5 13 4 4L19 7" /></svg>
                          {sg.kind === "comment" ? L("Selesaikan", "Resolve") : L("Terima", "Accept")}
                        </button>
                        <button type="button" disabled={busyId === sg.id} onClick={() => void decide(sg, "reject")} className="aks-btn-danger flex-1">
                          {L("Tolak", "Reject")}
                        </button>
                      </div>
                    )}
                    {sg.status === "pending" && !isNovelAuthor && (
                      <div
                        className="mt-1.5 flex items-center gap-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <p className="aks-meta min-w-0 flex-1">
                          {L("Keputusan akhir di penulis novel.", "The novel author decides.")}
                        </p>
                        {currentUserId !== null &&
                          sg.authorId === currentUserId && (
                            <button
                              type="button"
                              disabled={busyId === sg.id}
                              onClick={() => void cancelOwn(sg)}
                              className="min-h-[44px] shrink-0 rounded-full px-2.5 text-xs font-semibold text-danger transition-colors hover:bg-danger-soft disabled:opacity-50 dark:text-danger-bright dark:hover:bg-danger/10"
                            >
                              {busyId === sg.id
                                ? L("Membatalkan…", "Cancelling…")
                                : L("Batalkan", "Cancel")}
                            </button>
                          )}
                      </div>
                    )}

                    {!canReply && sg.kind === "comment" && (
                      <p className="aks-meta mt-1.5">
                        {L(
                          "Masuk untuk membalas utas ini.",
                          "Sign in to reply in this thread.",
                        )}
                      </p>
                    )}
                    {canReply && (
                      <div className="mt-2.5" onClick={(e) => e.stopPropagation()}>
                        {mentionQuery !== null && participants.length > 0 && (
                          <div className="mb-1.5 flex flex-wrap gap-1">
                            {participants
                              .filter((name) =>
                                name.toLowerCase().includes(mentionQuery.trim().toLowerCase()),
                              )
                              .slice(0, 5)
                              .map((name) => (
                                <button
                                  key={name}
                                  type="button"
                                  onClick={() =>
                                    setReplyDrafts((prev) => ({
                                      ...prev,
                                      [sg.id]: replyText.replace(/@[\p{L}\p{N}_ ]*$/u, `@${name} `),
                                    }))
                                  }
                                  className="aks-pill aks-btn-sm"
                                >
                                  @{name}
                                </button>
                              ))}
                          </div>
                        )}
                        <div className="flex gap-1.5">
                          <input
                            value={replyText}
                            maxLength={2000}
                            onChange={(e) =>
                              setReplyDrafts((prev) => ({ ...prev, [sg.id]: e.target.value }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                void submitReply(sg);
                              }
                            }}
                            placeholder={L("Balas… (@ untuk mention)", "Reply… (@ to mention)")}
                            aria-label={L("Balasan", "Reply")}
                            className="aks-input !mt-0 min-w-0 flex-1 text-sm"
                          />
                          <button type="button" disabled={!replyText.trim() || busyId === sg.id} onClick={() => void submitReply(sg)} className="aks-btn-primary shrink-0">
                            {L("Kirim", "Send")}
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </div>
        </aside>
      </div>

      {/* Selection popup (Rizieq, 2026-12-21): pick the error
          type first — Typo yellow, Kurang Tepat blue, Hapus red —
          then the replacement/comment form for that type. */}
      {draft && (
        <div
          role="dialog"
          aria-label={
            draftErrorType
              ? L("Usulkan saran", "Propose a suggestion")
              : L("Pilih tipe kesalahan", "Choose the error type")
          }
          className="aks-popover fixed z-popover max-h-[calc(100dvh-24px)] w-[320px] max-w-[calc(100vw-24px)] overflow-y-auto overscroll-contain rounded-[24px] border border-ink/10 bg-white/90 p-4 shadow-[0_12px_32px_-16px_rgba(16,24,40,0.30)] backdrop-blur dark:border-white/10 dark:bg-graphite-surface/90"
          style={{ left: draft.x, top: Math.max(12, draft.y) }}
        >
          <p className={`max-h-16 overflow-y-auto border-l-2 pl-2.5 font-reader text-[15px] italic leading-6 text-ink/75 dark:text-white/75 ${
            draftErrorType
              ? ERROR_TYPE_META[draftErrorType].border
              : "border-ice-deep/40 dark:border-ice/50"
          }`}>
            “{draft.text}”
          </p>
          {!draftErrorType ? (
            <>
              {/* Scope (Rizieq, 2026-12-21): widen a word selection
                  to its sentence or paragraph in one tap, or keep
                  the free-form block as dragged. */}
              <div
                role="tablist"
                aria-label={L("Cakupan teks", "Text scope")}
                className="mt-3 grid grid-cols-3 gap-1 rounded-full border border-ink/10 bg-ink/[0.03] p-1 dark:border-white/10 dark:bg-white/[0.04]"
              >
                {(
                  [
                    ["selection", L("Pilihan", "Selection")],
                    ["sentence", L("Kalimat", "Sentence")],
                    ["paragraph", L("Paragraf", "Paragraph")],
                  ] as [SelectionScope, string][]
                ).map(([scope, label]) => (
                  <button
                    key={scope}
                    type="button"
                    role="tab"
                    aria-selected={draft.scope === scope}
                    onClick={() => applyScope(scope)}
                    className={`min-h-[44px] min-w-0 whitespace-nowrap rounded-full px-1 text-[13px] transition-all duration-200 active:scale-[0.98] ${
                      draft.scope === scope
                        ? "bg-ice-calm font-semibold text-white shadow-sm"
                        : "font-medium text-ink/60 hover:bg-white hover:text-ink dark:text-white/60 dark:hover:bg-white/10 dark:hover:text-white"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="mt-3 text-[13px] font-semibold text-ink dark:text-white">
                {L("Tipe kesalahan", "Error type")}
              </p>
              <div className="mt-2 grid gap-1.5">
                {(Object.keys(ERROR_TYPE_META) as SuggestionErrorType[]).map(
                  (errorType) => (
                    <button
                      key={errorType}
                      type="button"
                      autoFocus={errorType === "typo"}
                      onClick={() => setDraftErrorType(errorType)}
                      className="flex min-h-[52px] items-center gap-2.5 rounded-2xl border border-ink/10 bg-white/70 px-3 text-left transition-all duration-200 hover:border-ink/25 active:scale-[0.98] dark:border-white/10 dark:bg-white/[0.04] dark:hover:border-white/25"
                    >
                      <span
                        aria-hidden="true"
                        className={`h-3 w-3 shrink-0 rounded-full ${ERROR_TYPE_META[errorType].dot}`}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-ink dark:text-white">
                          {ERROR_TYPE_META[errorType].label[lang]}
                        </span>
                        <span className="block truncate text-xs text-ink/55 dark:text-white/55">
                          {ERROR_TYPE_META[errorType].hint[lang]}
                        </span>
                      </span>
                      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 shrink-0 text-ink/40 dark:text-white/40"><path d="m9 6 6 6-6 6" /></svg>
                    </button>
                  ),
                )}
              </div>
              <button
                type="button"
                onClick={() => setDraft(null)}
                className="aks-btn-ghost mt-3 w-full"
              >
                {L("Batal", "Cancel")}
              </button>
            </>
          ) : (
            <>
              <div className="mt-3 flex items-center gap-2">
                <span className={`aks-badge ${ERROR_TYPE_META[draftErrorType].chip}`}>
                  {ERROR_TYPE_META[draftErrorType].label[lang]}
                </span>
                <button
                  type="button"
                  onClick={() => setDraftErrorType(null)}
                  className="ml-auto min-h-[44px] rounded-full px-2.5 text-xs font-semibold text-ice-deep transition-colors hover:bg-ice-soft dark:text-ice-bright dark:hover:bg-white/10"
                >
                  {L("Ganti tipe", "Change type")}
                </button>
              </div>
              {draftErrorType === "delete" ? (
                <p className="mt-2 rounded-2xl bg-danger-soft/70 px-3 py-2.5 text-sm font-medium leading-6 text-danger dark:bg-danger/10 dark:text-danger-bright">
                  {L(
                    "Teks ini diusulkan dihapus.",
                    "This text is proposed for deletion.",
                  )}
                </p>
              ) : (
                <label className="aks-label mt-3">
                  {L("Teks pengganti", "Replacement text")}
                  <textarea
                    value={draftText}
                    maxLength={10000}
                    onChange={(e) => setDraftText(e.target.value)}
                    rows={3}
                    autoFocus
                    className="aks-input resize-y text-sm leading-6"
                  />
                </label>
              )}
              <label className="aks-label mt-3">
                {draftErrorType === "delete" || draftText !== draft.text
                  ? L("Komentar (opsional)", "Comment (optional)")
                  : L("Komentar", "Comment")}
                <textarea
                  value={draftComment}
                  maxLength={2000}
                  onChange={(e) => setDraftComment(e.target.value)}
                  rows={2}
                  autoFocus={draftErrorType === "delete"}
                  placeholder={L("Kenapa diubah?", "Why this change?")}
                  className="aks-input resize-y text-sm leading-6"
                />
              </label>
              <div className="mt-3 flex gap-1.5">
                <button
                  type="button"
                  disabled={
                    draftBusy ||
                    (draftErrorType !== "delete" &&
                      draftText === draft.text &&
                      !draftComment.trim())
                  }
                  onClick={() => void submitDraft()}
                  className="aks-btn-primary flex-1"
                >
                  {draftErrorType === "delete"
                    ? L("Usulkan Hapus", "Propose Delete")
                    : draftText === draft.text
                      ? L("Kirim komentar", "Post comment")
                      : L("Usulkan", "Propose")}
                </button>
                <button
                  type="button"
                  onClick={() => setDraft(null)}
                  className="aks-btn-ghost"
                >
                  {L("Batal", "Cancel")}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
