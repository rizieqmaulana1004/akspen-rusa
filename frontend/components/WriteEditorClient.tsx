"use client";

import { useConfirm } from "@/components/ConfirmDialog";

// Studio (Maulana, 2026-12-13): the all-in-one workspace — full-screen
// writing editor page; the sidebar also carries novel switching, novel
// settings and marketplace/contracts surfaces.
// outside the app shell — slim top bar, left icon rail, centered
// book-like writing column, overlay chapter sidebar, right slide-over
// panels for chapter settings and Tokoh & Kata (characters/terms).
// "+ Tambah" opens a blank page + type-picker popup: Bab (publishable)
// or private Outline/Struktur/Catatan documents, or a Tokoh entry.
// Kata/Istilah is NOT a page type — it lives in the Tokoh & Kata
// panel (and @ create-new), separate from the + Tambah popup.
//
// Commands are symbol-first (Maulana: phone writers have no Ctrl):
// / = every action, @ = story bible, ` = inline format,
// ~ = dialogue/expression, ," = dialogue tags. Everything is also
// tappable (desktop rail, mobile bottom bar). Ctrl combos remain
// only as an optional desktop bonus. See lib/symbolCommands.ts.
//
// Chapter naming: [label][number] - [title], label free (default
// "Bab", suggestions Ch/Chapter/Episode/Part/Prolog/Epilog), number
// auto-filled and editable (renumber via PATCH, 409 on conflict),
// title part required to publish. Only the title part is stored.
//
// Body storage format: see lib/formatChapter.tsx (one paragraph per
// line, markdown-ish inline, [[bible:ID|Name]] tokens). The editor DOM
// is uncontrolled contentEditable; lib/writeEditor.ts converts DOM ⇄
// stored text. Autosave debounces ~1.5s; a localStorage backup guards
// unsaved work and offers restore when it differs from the server.
//
// Editor comfort (2026-12-13): split view pins a private document or
// Tokoh & Kata beside the chapter (desktop side panel, mobile swipe
// overlay), comfort settings (font/spacing/column/warm tint/focus
// dimming) persist per author (lib/comfortSettings.ts), and
// caret+scroll resume per page (lib/resumePosition.ts).

import Link from "@/components/LocaleLink";
import { useRouter } from "next/navigation";
import { useStudioHost } from "@/components/useStudioHost";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { Logo, LogoMark } from "@/components/Logo";
import { LogoLoader, SkeletonLines } from "@/components/LogoLoader";
import {
  EDITOR_LOAD_SLOW_MS,
  EDITOR_LOAD_TIMEOUT_MS,
} from "@/lib/loadTimeout";
import {
  saveQueueDelayMs,
  saveRetryDelayMs,
  shouldQueueSaveRetry,
  shouldRetrySave,
  sleep,
} from "@/lib/apiRetry";
import { LoginPrompt } from "@/components/MarketplaceUi";
import { studioErrorMessage } from "@/components/StudioUi";
import { chapterPreviewKey } from "@/lib/chapterPreview";
import {
  akspenChapterStatus,
  cancelAkspenNovelChapterSchedule,
  fetchAkspenNovelDetail,
  formatAkspenScheduleWib,
  scheduleAkspenNovelChapter,
  setAkspenNovelChapterPublished,
  type AkspenChapterStatus,
  type AkspenPublicationStatus,
  type AkspenPublishResult,
} from "@/lib/akspenNovel";
import { StructuredDocEditor } from "@/components/StructuredDocEditor";
import {
  ConflictGraphEditor,
  edgeLabelText,
  nodeTypeLabel,
} from "@/components/ConflictGraphEditor";
import { OutlineWizard, type WizardAnswers } from "@/components/OutlineWizard";
import { autofillOutline, type OutlineSources } from "@/lib/outlineAutofill";
import {
  NODE_H,
  NODE_W,
  autoLayoutGraph,
  edgeGeometry,
  emptyGraphNode,
  graphId,
  type ConflictGraph,
  type GraphEdgeLabel,
  type GraphNodeType,
} from "@/lib/conflictGraph";
import {
  COMFORT_RANGES,
  DEFAULT_COMFORT,
  comfortColumnStyle,
  comfortEditorStyle,
  comfortStorageKey,
  comfortStrings,
  parseComfortSettings,
  patchComfortSettings,
  serializeComfortSettings,
  type ComfortSettings,
  type ComfortStrings,
} from "@/lib/comfortSettings";
import {
  parsePinSelection,
  pinStorageKey,
  resumeStorageKey,
  sameResumePosition,
  serializeResumePosition,
  type PinSelection,
  type ResumePosition,
} from "@/lib/resumePosition";
import { starterGraph } from "@/lib/conflictGraph";
import {
  WORLDBUILDING_TABS,
  parseStructuredDoc,
  serializeStructuredDoc,
  structuredWordCount,
  templateForKind,
  type StructuredDoc,
  type WorldbuildingTab,
} from "@/lib/documentFormats";
import { WorldbuildingEditor } from "@/components/WorldbuildingEditor";
import { CharacterPage } from "@/components/CharacterPage";
import { autoPairDecision } from "@/lib/autoPair";
import { createEditorHistory } from "@/lib/editorHistory";
import { isMenuNavKey, nextMenuIndex } from "@/lib/menuNav";
import { placeMenu, sortCommandsByGroup } from "@/lib/menuPlacement";
import {
  isManualScrollUp,
  isWritingPosition,
  nextTypewriterPaused,
  type TypewriterPauseEvent,
} from "@/lib/typewriterPause";
import {
  detectDialogueContext,
  dialogueTags,
  filterDialogueTags,
  planDialogueTagInsert,
  quoteCommaInsertText,
  tagInsertText,
  type DialogueStage,
} from "@/lib/dialogueTags";
import {
  FORMAT_COMMANDS,
  aliasHint,
  SLASH_COMMANDS,
  TRIGGER_CHAR,
  detectSymbolTrigger,
  filterCommands,
  tildeCommands,
  tildeInsertText,
  wordBefore,
  type SymbolCommand,
  type SymbolTriggerKind,
} from "@/lib/symbolCommands";
import {
  ApiError,
  authFetch,
  ChapterConflictError,
  fetchChapterVersion,
  fetchChapterVersions,
  fetchSuggestions,
  fetchTargetComments,
  findReplaceInNovel,
  reorderChapters,
  restoreChapterVersion,
  type ChapterBulkAction,
  type ChapterVersion as ApiChapterVersion,
  type NovelCommentTarget,
} from "@/lib/api";
import {
  characterLastAppearances,
  chapterStockpile,
  unresolvedPlotThreads,
  type LastAppearance,
  type UnresolvedThread,
} from "@/lib/authorHelpers";
import {
  clearDraftBackup,
  decideDraftConflict,
  loadDraftBackup,
  saveDraftBackup,
  type DraftConflictDecision,
} from "@/lib/draftBackup";
import {
  DEFAULT_MICRO_HELPERS,
  applyMicroHelpers,
  detectWritingHints,
  normalizeMicroHelperSettings,
  quickTemplatesFor,
  suggestCharacterNamesAtCaret,
  type CharacterSuggestion,
  type MicroHelperSettings,
  type QuickTemplate,
  type WritingHints,
} from "@/lib/microHelpers";
import { lookupSynonyms } from "@/lib/thesaurus";
import {
  ALIGN_LABELS,
  defaultAlignForKind,
  isTextAlign,
  nextAlign,
  type TextAlign,
} from "@/lib/alignment";
import {
  INLINE_FORMAT_LABELS,
  inlineFormatCycleCommands,
  inlineFormatMode,
  nextInlineFormatMode,
} from "@/lib/inlineFormat";
import { NovelCover } from "@/components/NovelCover";
import { SuggestionModePanel } from "@/components/SuggestionModePanel";
import {
  NovelTargetCommentModal,
  type TargetCommentContext,
} from "@/components/NovelTargetComments";
import type { GeneratedName } from "@/lib/nameGenerator";
import { AuthorInsightsPanel } from "@/components/AuthorInsightsPanel";
import { FindReplacePanel } from "@/components/FindReplacePanel";
import { NameGeneratorPanel } from "@/components/NameGeneratorPanel";
import { StudioEmptyState, useStudio2Text } from "@/components/StudioEmptyState";
import { VersionHistoryPanel } from "@/components/VersionHistoryPanel";
import { StudioAnalysisModal } from "@/components/StudioAnalysisModal";
import { StudioAiPanel } from "@/components/StudioAiPanel";
import { useAuth } from "@/lib/auth";
import {
  DEFAULT_CHAPTER_LABEL,
  FormattedBlock,
  shouldIndentParagraph,
  MAX_PARAGRAPH_CHARS,
  countWords,
  formatChapterTitle,
  longestLineLength,
  splitLongParagraphs,
  stripChapterTitlePrefix,
  stripMarkup,
  type BlockKind,
} from "@/lib/formatChapter";
import { genreLabel, novelStatusLabel, useI18n, type Dict } from "@/lib/i18n";
import {
  BIBLE_KINDS,
  DOCUMENT_KINDS,
  createBibleEntry,
  createChapter,
  createCharacter,
  createDocument,
  deleteBibleEntry,
  deleteChapter,
  deleteCharacter,
  deleteDocument,
  fetchBible,
  fetchCharacters,
  fetchDocument,
  fetchDocuments,
  fetchGuestNovelDetail,
  fetchMyNovels,
  fetchStudioChapter,
  fetchStudioChapters,
  patchBibleEntry,
  patchChapter,
  patchCharacter,
  discardPendingEdit,
  patchDocument,
  type BibleEntry,
  type BibleKind,
  type DocumentKind,
  type GuestNovelDetail,
  type NovelDocument,
  type StudioChapter,
  type StudioChapterMeta,
  type StudioNovel,
} from "@/lib/studio";
import {
  EMPTY_BLOCK_HTML,
  TEXT_BOX_LABELS,
  blockToHtml,
  bodyToHtml,
  boxLineHtml,
  chatBubbleHtml,
  inlineToHtml,
  serializeEditor,
  statusRowHtml,
} from "@/lib/writeEditor";
import { statusBarPercent } from "@/lib/statusSheet";
import { blankClickSlot, isEscapeBlockKind } from "@/lib/editorEscape";
import {
  CHAPTER_IMAGE_ACCEPT,
  CHAPTER_IMAGE_MAX_PER_CHAPTER,
  chapterImageLine,
  chapterImageUploadErrorMessage,
  clampChapterImageSize,
  countChapterImages,
  isChapterImageLine,
  validateChapterImageFile,
} from "@/lib/chapterImage";
import { ChapterImageSizePanel } from "@/components/ChapterImageSizePanel";
import { nextToolbarVisibility } from "@/lib/editorToolbarVisibility";
import {
  serializeTextBox,
  textBoxTemplate,
  type TextBoxKind,
} from "@/lib/textBoxes";
import {
  DEFAULT_TEXT_BOX_COLOR,
  DEFAULT_TEXT_BOX_VARIANT,
  TEXT_BOX_COLORS,
  TEXT_BOX_COLOR_LABELS,
  TEXT_BOX_COLOR_SWATCHES,
  TEXT_BOX_VARIANTS,
  TEXT_BOX_VARIANT_LABELS,
  isTextBoxColor,
  isTextBoxVariant,
  type TextBoxColor,
  type TextBoxVariant,
} from "@/lib/textBoxStyle";

interface WriteEditorClientProps {
  slug: string;
  /**
   * Chapter number as string, "new" (blank page + type-picker popup),
   * "doc-<uuid>" (private outline/structure/worldbuilding/notes
   * document), or "tokoh" (halaman daftar Tokoh per karya).
   */
  chapterParam: string;
}

/** What the open page is. "blank" = new page awaiting the picker. */
type PageKind = "blank" | "chapter" | "document" | "characters";

interface ChapterSettings {
  isLocked: boolean;
  isPublished: boolean;
  scheduledAt: string | null;
  authorNote: string;
  wordTarget: number;
}

const DEFAULT_SETTINGS: ChapterSettings = {
  isLocked: false,
  isPublished: false,
  scheduledAt: null,
  authorNote: "",
  wordTarget: 0,
};

interface LocalBackup {
  label: string;
  number: number;
  title: string;
  body: string;
  settings: ChapterSettings;
  savedAt: string;
}

interface MenuState {
  kind: SymbolTriggerKind;
  query: string;
  x: number;
  y: number;
  maxHeight: number;
  index: number;
  node: Text;
  start: number;
  end: number;
}

interface BibleFormState {
  id: string | null;
  kind: BibleKind;
  name: string;
  summary: string;
  details: string;
}

type LoadState = "loading" | "ready" | "error" | "notfound" | "login" | "guest";
type SaveStatus = "idle" | "dirty" | "saving" | "saved" | "error";
type RightPanel =
  | "bible"
  | "comfort"
  | "versions"
  | "findReplace"
  | "names"
  | "insights"
  | null;

const PLACEHOLDER_TITLES = ["Tanpa Judul", "Untitled"];
const PREFS_KEY = "novelovia-write-prefs";

function bibleKindLabel(t: Dict, kind: BibleKind): string {
  return kind === "character" ? t.wrBibleKindCharacter : t.wrBibleKindTerm;
}

function documentKindLabel(t: Dict, kind: DocumentKind): string {
  switch (kind) {
    case "outline":
      return t.wrDocOutline;
    case "structure":
      return t.wrDocStructure;
    case "worldbuilding":
      return t.wrDocWorldbuilding;
    case "notes":
      return t.wrDocNotes;
  }
}

/** Fallback display title before the real one loads: proper case,
 *  never the raw slug ("pedang-langit" -> "Pedang Langit"). */
function prettifySlug(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

/* ---------- status publikasi bab lapisan AKSPEN ----------
 * Publish novel gratis sesama member hidup di lapisan AKSPEN
 * (akspen-novels), BUKAN flag warisan chapters.is_published yang
 * selalu false. Semua badge/tombol Terbitkan membaca peta ini;
 * null = belum termuat/gagal muat (jangan klaim draf). */
interface AkspenChapterPubState {
  published: boolean;
  scheduledAt: string | null;
}
type AkspenPubMap = Record<number, AkspenChapterPubState>;

function akspenStatusOf(
  pub: AkspenPubMap | null,
  number: number | null,
): AkspenChapterStatus | null {
  if (!pub || number === null) return null;
  const row = pub[number];
  // Bab yang belum ada di detail penulis = belum terbit/terjadwal.
  if (!row) return "draft";
  return akspenChapterStatus(row.published, row.scheduledAt);
}

function akspenStatusLabel(
  status: AkspenChapterStatus,
  lang: string,
): string {
  if (status === "published") return lang === "id" ? "Terbit" : "Published";
  if (status === "scheduled") {
    return lang === "id" ? "Terjadwal" : "Scheduled";
  }
  return lang === "id" ? "Draf" : "Draft";
}

function akspenBadgeClass(status: AkspenChapterStatus): string {
  if (status === "published") {
    return "bg-success/10 text-success dark:bg-success/15 dark:text-success-bright";
  }
  if (status === "scheduled") {
    return "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright";
  }
  return "bg-ink/[0.05] text-ink/55 dark:bg-white/10 dark:text-white/60";
}

/** Nilai input datetime-local dibaca sebagai jam dinding WIB. */
function wibLocalToIso(value: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value.trim());
  if (!m) return null;
  const utc = Date.UTC(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
    Number(m[4]) - 7,
    Number(m[5]),
  );
  const date = new Date(utc);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** ISO -> nilai datetime-local jam dinding WIB. */
function isoToWibLocal(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) =>
    parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

/** Bawaan input jadwal: besok jam 19.00 WIB. */
function defaultScheduleLocal(): string {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const local = isoToWibLocal(tomorrow.toISOString());
  return local ? `${local.slice(0, 11)}19:00` : "";
}

/** Visible viewport (mobile keyboard shrinks visualViewport). */
function viewportSize(): { width: number; height: number } {
  const vv = window.visualViewport;
  return {
    width: vv?.width ?? window.innerWidth,
    height: vv?.height ?? window.innerHeight,
  };
}

/**
 * Height the on-screen keyboard covers at the bottom of the layout
 * viewport (Maulana: the mobile toolbar stayed hidden behind the
 * keyboard). Android Chrome overlays the keyboard without shrinking
 * the layout viewport, so a `fixed bottom-0` bar sits underneath it;
 * visualViewport is the only signal. Returns 0 when no keyboard (or
 * when interactive-widget=resizes-content already shrank the layout,
 * so the bar rises on its own and must not be lifted twice).
 */
function useKeyboardInset(): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    let raf = 0;
    const update = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const covered = window.innerHeight - (vv.height + vv.offsetTop);
        // Ignore browser-chrome wobble; a real keyboard is >80px.
        setInset(covered > 80 ? Math.round(covered) : 0);
      });
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      cancelAnimationFrame(raf);
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, []);
  return inset;
}

function RailIcon({ path }: { path: ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-[22px] w-[22px]"
    >
      {path}
    </svg>
  );
}

/** One cycling alignment icon: bars show the current mode. */
function AlignIcon({ align }: { align: TextAlign }) {
  // Every row differs per mode so the glyph visibly changes on each
  // click (audit: justify->left looked unchanged at rail size).
  const rows: Record<TextAlign, [number, number][]> = {
    left: [[3, 18], [3, 10], [3, 14], [3, 8]],
    center: [[5, 14], [7, 10], [6, 12], [8, 8]],
    right: [[3, 18], [11, 10], [7, 14], [13, 8]],
    justify: [[3, 18], [3, 18], [3, 18], [3, 18]],
  };
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-[22px] w-[22px]" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
      {rows[align].map(([x, w], i) => (
        <line key={i} x1={x} x2={x + w} y1={5 + i * 4.7} y2={5 + i * 4.7} />
      ))}
    </svg>
  );
}

const ICON = {
  quote: <path d="M10 8c-3 1-5 3.5-5 7v1h5v-6H7.5C8 9 9 8.5 10 8.2zM21 8c-3 1-5 3.5-5 7v1h5v-6h-2.5c.5-1 1.5-1.5 2.5-1.8z" />,
  // Speech bubble with dialogue lines — replaces the ❝ glyph,
  // which rendered tiny and high next to the other toolbar icons
  // (Rizieq, 2026-12-18).
  dialogue: (
    <>
      <path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.5L3 21l2-5.6A8.5 8.5 0 1 1 21 11.5z" />
      <path d="M8.5 10.5h7M8.5 13.5h4.5" />
    </>
  ),
  undo: <path d="M9 14 4 9l5-5M4 9h9a7 7 0 0 1 0 14h-3" />,
  redo: <path d="m15 14 5-5-5-5M20 9h-9a7 7 0 0 0 0 14h3" />,
  bible: <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V4a1 1 0 0 0-1-1H6.5A2.5 2.5 0 0 0 4 5.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" />,
  focus: <path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  list: <path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" />,
  plus: <path d="M12 5v14M5 12h14" />,
  box: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <path d="M7 10h7M7 14h10" />
    </>
  ),
  image: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <circle cx="8.5" cy="10" r="1.6" />
      <path d="m5 17 4.5-4.5 3 3L16 12l3 3" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </>
  ),
  pin: <path d="M12 21s-6.5-5.3-6.5-10.2A6.5 6.5 0 0 1 12 4a6.5 6.5 0 0 1 6.5 6.8C18.5 15.7 12 21 12 21zM12 12.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4z" />,
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.8-3.8" />
    </>
  ),
  refresh: <path d="M20 12a8 8 0 1 1-2.3-5.6M20 3v4h-4" />,
  // Clock-with-arrow for the guest room Riwayat button (Rizieq,
  // 2026-12-21): opens the right comment/suggestion drawer.
  history: (
    <>
      <path d="M3 12a9 9 0 1 0 2.6-6.4L3 8" />
      <path d="M3 3v5h5" />
      <path d="M12 7v5l3.5 2" />
    </>
  ),
  // Box-customization toolbar (selected text box, 2026-12-18).
  palette: (
    <>
      <path d="M12 3a9 9 0 1 0 0 18c1.4 0 2-.9 2-1.9 0-.8-.6-1.3-.6-2.1 0-.9.7-1.5 1.8-1.5H17a4.5 4.5 0 0 0 4.5-4.5C21.5 6.6 17.2 3 12 3z" />
      <circle cx="7.5" cy="10.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="12" cy="7.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="16.5" cy="10.5" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  layers: <path d="m12 3 9 5-9 5-9-5 9-5zM3 13l9 5 9-5" />,
  position: <path d="M8 7l-4 5 4 5M16 7l4 5-4 5M12 4v16" />,
  trash: <path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2m3 0-1 13a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1L6 7M10 11v6M14 11v6" />,
  check: <path d="m4.5 12.5 5 5 10-11" />,
  minus: <path d="M5 12h14" />,
  // Gear for Pengaturan beside the back-to-Studio link in the
  // drawer footer (Rizieq, 2026-12-18).
  gear: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </>
  ),
} as const;

/** Selected text box: the bubble object the caret is inside. */
interface SelectedBoxInfo {
  kind: TextBoxKind;
  color: TextBoxColor;
  textColor: TextBoxColor | null;
  variant: TextBoxVariant;
  /** Chat bubble placement at the caret (chat boxes only). */
  side: "left" | "right" | "center" | null;
}

/** Plain-text rendering of a structured doc for the preview pane. */
function structuredPreviewText(doc: StructuredDoc, t: Dict): string {
  const lines: string[] = [];
  const push = (label: string, value: string) => {
    if (value.trim()) lines.push(`## ${label}`, value.trim());
  };
  if (doc.format === "structure-v1") {
    const nodeLabel = (type: string): string =>
      type === "conflict"
        ? t.wrNodeConflict
        : type === "clue"
          ? t.wrNodeClue
          : type === "event"
            ? t.wrNodeEvent
            : type === "character"
              ? t.wrNodeCharacter
              : type === "revelation"
                ? t.wrNodeRevelation
                : type === "chapter"
                  ? t.wrNodeChapter
                  : type;
    const titleOf = new Map(
      doc.graph.nodes.map((n) => [n.id, n.title.trim() || nodeLabel(n.type)]),
    );
    for (const n of doc.graph.nodes) {
      push(`${nodeLabel(n.type)}: ${n.title.trim() || "-"}`, n.note);
    }
    for (const e of doc.graph.edges) {
      lines.push(
        `${titleOf.get(e.from) ?? "?"} — ${e.label} → ${titleOf.get(e.to) ?? "?"}`,
      );
    }
    return lines.join("\n");
  }
  if (doc.format === "worldbuilding-v1") {
    const tabLabel: Record<WorldbuildingTab, string> = {
      characters: "Tokoh",
      places: "Tempat",
      timeline: "Timeline",
      glossary: "Glosarium",
      maps: "Peta",
    };
    for (const tab of WORLDBUILDING_TABS) {
      for (const item of doc[tab]) {
        push(
          `${tabLabel[tab]}: ${item.name.trim() || "-"}`,
          [item.when, item.note, item.link]
            .filter((v) => v.trim())
            .join("\n"),
        );
      }
    }
    return lines.join("\n");
  }
  push(t.wrOutlineLogline, doc.logline);
  push(t.wrOutlinePremise, doc.premise);
  push(t.wrOutlineTheme, doc.theme);
  push(t.wrOutlineGenrePromise, doc.genrePromise);
  push(t.wrOutlineEnding, doc.ending);
  for (const c of doc.characters) {
    push(
      c.name || t.wrNodeCharacter,
      [c.want, c.need, c.wound, c.arc].filter((v) => v.trim()).join("\n"),
    );
  }
  for (const v of doc.volumes) {
    push(
      v.title || t.wrOutlineVolume,
      [v.act1Inciting, v.turningPoint1, v.act2RaisingStakes, v.lowestPoint, v.climax, v.resolution]
        .filter((x) => x.trim())
        .join("\n"),
    );
  }
  for (const b of doc.chapterBeats) {
    push(
      `${t.chapter} ${b.chapter}`,
      [b.goal, b.conflict, b.change, b.closingHook]
        .filter((x) => x.trim())
        .join("\n"),
    );
  }
  return lines.join("\n");
}

/** Notes bodies share the chapter markup; the guest room shows
 *  them as clean plain paragraphs (read-only, no raw markup). */
function plainGuestText(body: string): string {
  return body
    .split("\n")
    .map((line) =>
      line
        .replace(/\[\[bible:[^\]|]+\|((?:[^\]]|\](?!\]))+)\]\]/g, "$1")
        .replace(/\*\*([^*]+)\*\*/g, "$1")
        .replace(/\*([^*]+)\*/g, "$1")
        .trim(),
    )
    .filter(Boolean)
    .join("\n\n");
}

/** One labeled section of a pinned read-only document summary.
 *  In the guest editor room a section/node is clickable and opens
 *  the comment modal (Rizieq, 2026-12-21) — same as clicking a
 *  detail target; the author's pinned panel stays inert. */
function PinnedSection({
  label,
  children,
  highlight = false,
  onClick,
}: {
  label: string;
  children: ReactNode;
  highlight?: boolean;
  onClick?: () => void;
}) {
  const className = `rounded-[20px] border p-3.5 ${
    highlight
      ? "border-ice bg-ice-soft/70 dark:bg-ice/10"
      : "border-ink/10 dark:border-white/10"
  }`;
  const inner = (
    <>
      <span className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-[11px] font-semibold uppercase tracking-[0.16em] text-ice-deep dark:text-ice-bright">
          {label}
        </span>
        {onClick && (
          <span
            aria-hidden="true"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright [&_svg]:h-3.5 [&_svg]:w-3.5"
          >
            <RailIcon path={ICON.dialogue} />
          </span>
        )}
      </span>
      <span className="mt-1.5 block text-sm leading-relaxed text-ink/85 dark:text-white/85">
        {children}
      </span>
    </>
  );
  if (!onClick) {
    return (
      <section aria-label={label} className={className}>
        {inner}
      </section>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={`${className} block w-full text-left transition duration-200 hover:border-ice hover:bg-ice-soft/50 active:scale-[0.99] dark:hover:bg-ice/10`}
    >
      {inner}
    </button>
  );
}

/** Read-only structured outline summary for the split-view panel.
 *  The beat for the chapter being written is pulled to the top. */
function PinnedOutline({
  doc,
  t,
  cs,
  currentChapter,
  onNodeClick,
}: {
  doc: Extract<StructuredDoc, { format: "outline-v1" }>;
  t: Dict;
  cs: ComfortStrings;
  currentChapter: number | null;
  /** Guest room only: clicking a node opens its comment modal. */
  onNodeClick?: (context: TargetCommentContext) => void;
}) {
  const beatText = (b: (typeof doc.chapterBeats)[number]) =>
    [
      b.goal && `${t.wrBeatGoal}: ${b.goal}`,
      b.conflict && `${t.wrBeatConflict}: ${b.conflict}`,
      b.change && `${t.wrBeatChange}: ${b.change}`,
      b.closingHook && `${t.wrBeatHook}: ${b.closingHook}`,
    ]
      .filter(Boolean)
      .join("\n");
  const currentBeat =
    currentChapter !== null
      ? doc.chapterBeats.find(
          (b) => Number.parseInt(b.chapter, 10) === currentChapter,
        )
      : undefined;
  const scalars: [string, string, string][] = [
    ["logline", t.wrOutlineLogline, doc.logline],
    ["premise", t.wrOutlinePremise, doc.premise],
    ["theme", t.wrOutlineTheme, doc.theme],
    ["genre-promise", t.wrOutlineGenrePromise, doc.genrePromise],
    ["ending", t.wrOutlineEnding, doc.ending],
  ];
  return (
    <div className="space-y-3">
      {currentBeat && beatText(currentBeat) && (
        <PinnedSection
          label={cs.currentChapterBeat}
          highlight
          onClick={
            onNodeClick
              ? () =>
                  onNodeClick({
                    key: `beat:${currentBeat.chapter}`,
                    label: `${cs.currentChapterBeat} · ${currentBeat.chapter}`,
                    quote: beatText(currentBeat),
                  })
              : undefined
          }
        >
          <span className="block whitespace-pre-wrap">{beatText(currentBeat)}</span>
        </PinnedSection>
      )}
      {scalars
        .filter(([, , value]) => value.trim())
        .map(([key, label, value]) => (
          <PinnedSection
            key={key}
            label={label}
            onClick={
              onNodeClick
                ? () =>
                    onNodeClick({
                      key: `outline:${key}`,
                      label,
                      quote: value.trim(),
                    })
                : undefined
            }
          >
            <span className="block whitespace-pre-wrap">{value.trim()}</span>
          </PinnedSection>
        ))}
      {doc.characters.some((c) => c.name.trim()) && (
        <PinnedSection label={t.wrOutlineCharacters}>
          <ul className="space-y-2">
            {doc.characters
              .filter((c) => c.name.trim())
              .map((c, i) => {
                const lines = [c.want, c.need, c.wound, c.arc].filter((v) =>
                  v.trim(),
                );
                const inner = (
                  <>
                    <strong className="font-display text-navy dark:text-white">
                      {c.name}
                    </strong>
                    {lines.map((v, j) => (
                      <span key={j} className="block text-ink/70 dark:text-white/70">
                        {v.trim()}
                      </span>
                    ))}
                  </>
                );
                return (
                  <li key={i}>
                    {onNodeClick ? (
                      <button
                        type="button"
                        onClick={() =>
                          onNodeClick({
                            key: `character:${c.name.trim()}`,
                            label: c.name.trim(),
                            quote: lines.map((v) => v.trim()).join("\n"),
                          })
                        }
                        className="block w-full rounded-2xl px-2.5 py-2 text-left transition duration-200 hover:bg-ice-soft/70 active:scale-[0.99] dark:hover:bg-ice/10"
                      >
                        {inner}
                      </button>
                    ) : (
                      inner
                    )}
                  </li>
                );
              })}
          </ul>
        </PinnedSection>
      )}
      {doc.volumes.some((v) =>
        [v.title, v.act1Inciting, v.climax, v.resolution].some((x) => x.trim()),
      ) &&
        doc.volumes.map((v, i) => {
          const lines = [
            v.act1Inciting,
            v.turningPoint1,
            v.act2RaisingStakes,
            v.lowestPoint,
            v.climax,
            v.resolution,
          ].filter((x) => x.trim());
          if (!v.title.trim() && lines.length === 0) return null;
          const volumeLabel = v.title.trim() || `Volume ${i + 1}`;
          return (
            <PinnedSection
              key={i}
              label={volumeLabel}
              onClick={
                onNodeClick
                  ? () =>
                      onNodeClick({
                        key: `volume:${i + 1}`,
                        label: volumeLabel,
                        quote: lines.join("\n"),
                      })
                  : undefined
              }
            >
              <span className="block whitespace-pre-wrap">{lines.join("\n")}</span>
            </PinnedSection>
          );
        })}
      {doc.chapterBeats.some((b) => beatText(b)) && (
        <PinnedSection label={t.wrOutlineChapterBeats}>
          <ul className="space-y-2.5">
            {doc.chapterBeats
              .filter((b) => beatText(b))
              .map((b, i) => {
                const inner = (
                  <>
                    <strong className="text-navy dark:text-white">
                      {b.chapter || i + 1}
                    </strong>
                    <span className="block whitespace-pre-wrap text-ink/75 dark:text-white/75">
                      {beatText(b)}
                    </span>
                  </>
                );
                const rowClass =
                  currentBeat === b
                    ? "rounded-xl bg-ice-soft px-2.5 py-2 dark:bg-ice/15"
                    : "rounded-xl px-2.5 py-2";
                return (
                  <li key={i}>
                    {onNodeClick ? (
                      <button
                        type="button"
                        onClick={() =>
                          onNodeClick({
                            key: `beat:${b.chapter || i + 1}`,
                            label: `${t.chapter} ${b.chapter || i + 1}`,
                            quote: beatText(b),
                          })
                        }
                        className={`${rowClass} block w-full text-left transition duration-200 hover:bg-ice-soft/70 active:scale-[0.99] dark:hover:bg-ice/10`}
                      >
                        {inner}
                      </button>
                    ) : (
                      <div className={rowClass}>{inner}</div>
                    )}
                  </li>
                );
              })}
          </ul>
        </PinnedSection>
      )}
    </div>
  );
}

const GRAPH_NODE_FILL: Record<GraphNodeType, string> = {
  conflict: "#fde68a",
  clue: "#bae6fd",
  event: "#e2e8f0",
  character: "#bbf7d0",
  revelation: "#fbcfe8",
  chapter: "#ddd6fe",
};

function graphNodeTypeLabel(t: Dict, type: GraphNodeType): string {
  switch (type) {
    case "conflict":
      return t.wrNodeConflict;
    case "clue":
      return t.wrNodeClue;
    case "event":
      return t.wrNodeEvent;
    case "character":
      return t.wrNodeCharacter;
    case "revelation":
      return t.wrNodeRevelation;
    case "chapter":
      return t.wrNodeChapter;
  }
}

function graphEdgeLabel(t: Dict, label: GraphEdgeLabel): string {
  switch (label) {
    case "causes":
      return t.wrEdgeCauses;
    case "leads":
      return t.wrEdgeLeads;
    case "reveals":
      return t.wrEdgeReveals;
    case "related":
      return t.wrEdgeRelated;
  }
}

/** Static mini rendering of the Struktur Konflik graph (read-only):
 *  scaled SVG of nodes/edges + a plain list for small screens. */
function PinnedGraph({
  doc,
  t,
  cs,
  onNodeClick,
}: {
  doc: Extract<StructuredDoc, { format: "structure-v1" }>;
  t: Dict;
  cs: ComfortStrings;
  /** Guest room only: clicking a node opens its comment modal. */
  onNodeClick?: (context: TargetCommentContext) => void;
}) {
  const { nodes, edges } = doc.graph;
  if (nodes.length === 0) {
    return (
      <p className="text-sm font-semibold text-ink/60 dark:text-white/60">
        {t.wrGraphEmpty}
      </p>
    );
  }
  const pad = 24;
  const minX = Math.min(...nodes.map((n) => n.x)) - pad;
  const minY = Math.min(...nodes.map((n) => n.y)) - pad;
  const width = Math.max(...nodes.map((n) => n.x + NODE_W)) - minX + pad;
  const height = Math.max(...nodes.map((n) => n.y + NODE_H)) - minY + pad;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const titleOf = (id: string) => {
    const node = byId.get(id);
    return node ? node.title.trim() || graphNodeTypeLabel(t, node.type) : "?";
  };
  const nodeContext = (node: (typeof nodes)[number]): TargetCommentContext => ({
    key: `node:${node.id}`,
    label: `${graphNodeTypeLabel(t, node.type)}: ${titleOf(node.id)}`,
    quote: node.note.trim() || titleOf(node.id),
  });
  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-[20px] border border-ink/10 bg-ice-soft/40 dark:border-white/10 dark:bg-white/5">
        <svg
          viewBox={`${minX} ${minY} ${width} ${height}`}
          className="block h-auto max-h-[320px] w-full"
          role="img"
          aria-label={t.wrDocStructure}
        >
          {edges.map((edge) => {
            const from = byId.get(edge.from);
            const to = byId.get(edge.to);
            if (!from || !to) return null;
            const geo = edgeGeometry(from, to, edge);
            return (
              <g key={edge.id}>
                <path
                  d={geo.d}
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth={3}
                />
                <text
                  x={geo.labelX}
                  y={geo.labelY - 6}
                  textAnchor="middle"
                  fontSize={19}
                  fontWeight={700}
                  fill="#0369a1"
                  stroke="#ffffff"
                  strokeWidth={5}
                  paintOrder="stroke"
                >
                  {graphEdgeLabel(t, edge.label)}
                </text>
              </g>
            );
          })}
          {nodes.map((node) => (
            <g
              key={node.id}
              role={onNodeClick ? "button" : undefined}
              tabIndex={onNodeClick ? 0 : undefined}
              aria-label={onNodeClick ? titleOf(node.id) : undefined}
              onClick={
                onNodeClick ? () => onNodeClick(nodeContext(node)) : undefined
              }
              onKeyDown={
                onNodeClick
                  ? (e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onNodeClick(nodeContext(node));
                      }
                    }
                  : undefined
              }
              className={onNodeClick ? "cursor-pointer" : undefined}
            >
              <rect
                x={node.x}
                y={node.y}
                width={NODE_W}
                height={NODE_H}
                rx={14}
                fill={GRAPH_NODE_FILL[node.type]}
                stroke="#0369a1"
                strokeOpacity={0.35}
                strokeWidth={2}
              />
              <text
                x={node.x + NODE_W / 2}
                y={node.y + 28}
                textAnchor="middle"
                fontSize={17}
                fontWeight={700}
                fill="#0f2a43"
              >
                {(node.title.trim() || graphNodeTypeLabel(t, node.type)).slice(0, 20)}
              </text>
              <text
                x={node.x + NODE_W / 2}
                y={node.y + 52}
                textAnchor="middle"
                fontSize={15}
                fill="#0369a1"
              >
                {graphNodeTypeLabel(t, node.type)}
              </text>
            </g>
          ))}
        </svg>
      </div>
      <PinnedSection label={cs.graphNodes}>
        <ul className="space-y-2">
          {nodes.map((node) => {
            const inner = (
              <>
                <strong className="font-display text-navy dark:text-white">
                  {node.title.trim() || graphNodeTypeLabel(t, node.type)}
                </strong>
                <span className="ml-2 rounded-full bg-ice-soft px-2 py-0.5 text-[11px] font-semibold text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
                  {graphNodeTypeLabel(t, node.type)}
                </span>
                {node.note.trim() && (
                  <span className="block whitespace-pre-wrap text-ink/70 dark:text-white/70">
                    {node.note.trim()}
                  </span>
                )}
              </>
            );
            return (
              <li key={node.id}>
                {onNodeClick ? (
                  <button
                    type="button"
                    onClick={() => onNodeClick(nodeContext(node))}
                    className="block w-full rounded-2xl px-2.5 py-2 text-left transition duration-200 hover:bg-ice-soft/70 active:scale-[0.99] dark:hover:bg-ice/10"
                  >
                    {inner}
                  </button>
                ) : (
                  inner
                )}
              </li>
            );
          })}
        </ul>
      </PinnedSection>
      {edges.length > 0 && (
        <PinnedSection label={cs.graphEdges}>
          <ul className="space-y-1">
            {edges.map((edge) => {
              const inner = (
                <>
                  {`${titleOf(edge.from)} `}
                  <em className="text-ice-deep dark:text-ice-bright">
                    {graphEdgeLabel(t, edge.label)}
                  </em>
                  {` ${titleOf(edge.to)}`}
                </>
              );
              return (
                <li key={edge.id}>
                  {onNodeClick ? (
                    <button
                      type="button"
                      onClick={() =>
                        onNodeClick({
                          key: `edge:${edge.id}`,
                          label: `${titleOf(edge.from)} → ${titleOf(edge.to)}`,
                          quote: `${titleOf(edge.from)} ${graphEdgeLabel(t, edge.label)} ${titleOf(edge.to)}`,
                        })
                      }
                      className="block w-full rounded-2xl px-2.5 py-2 text-left transition duration-200 hover:bg-ice-soft/70 active:scale-[0.99] dark:hover:bg-ice/10"
                    >
                      {inner}
                    </button>
                  ) : (
                    inner
                  )}
                </li>
              );
            })}
          </ul>
        </PinnedSection>
      )}
    </div>
  );
}


/** One collapsible category in the Studio drawer. Alat Tulis and
 *  Novel Ini are pinned at the drawer bottom above the back link
 *  and expand upward when opened (their content scrolls
 *  internally). The chapter list above has no section header. */
function DrawerGroup({
  title,
  icon,
  badge,
  open,
  onToggle,
  contentClassName = "",
  children,
}: {
  title: string;
  icon?: ReactNode;
  badge?: number;
  open: boolean;
  onToggle: () => void;
  contentClassName?: string;
  children: ReactNode;
}) {
  return (
    <div className="py-1">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className={`flex min-h-[44px] w-full items-center gap-2 rounded-full px-4 text-left text-sm font-semibold leading-none transition duration-300 ease-out active:scale-[0.99] ${open ? "bg-ice-soft/80 text-ice-deep shadow-sm dark:bg-ice/15 dark:text-ice-bright" : "text-ink hover:bg-ink/[0.04] dark:text-white dark:hover:bg-white/[0.06]"}`}
      >
        {icon && (
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ice-soft/70 text-ice-deep [&_svg]:h-[17px] [&_svg]:w-[17px] dark:bg-ice/10 dark:text-ice-bright">{icon}</span>
        )}
        <span className="min-w-0 flex-1 truncate">{title}</span>
        {badge !== undefined && badge > 0 && (
          <span className="aks-badge !rounded-full !px-2 bg-white/70 text-ice-deep dark:bg-white/10 dark:text-ice-bright">
            {badge}
          </span>
        )}
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`h-4 w-4 shrink-0 transition-transform duration-300 ease-out ${open ? "rotate-180 text-ice-deep dark:text-ice-bright" : "text-ink/40 dark:text-white/40"}`}
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      <div inert={!open} className={`aks-accordion grid transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] ${open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}>
        <div className="min-h-0 overflow-hidden">
          <div className={`px-1 pb-2 pt-2 ${contentClassName}`}>{children}</div>
        </div>
      </div>
    </div>
  );
}

/** One plain row inside a DrawerGroup. */
function DrawerRow({
  label,
  icon,
  badge,
  badgeClassName = "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright",
  onClick,
}: {
  label: string;
  icon?: ReactNode;
  badge?: number;
  badgeClassName?: string;
  onClick: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className="flex min-h-[42px] w-full items-center gap-3 rounded-full px-3 text-left text-sm font-medium leading-snug text-ink/75 transition duration-200 hover:bg-ink/[0.04] hover:text-ink active:scale-[0.99] dark:text-white/75 dark:hover:bg-white/[0.06] dark:hover:text-white"
      >
        {icon && (
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ice-soft/70 text-ice-deep [&_svg]:h-[17px] [&_svg]:w-[17px] dark:bg-ice/10 dark:text-ice-bright">{icon}</span>
        )}
        <span className="min-w-0 flex-1">{label}</span>
        {badge !== undefined && badge > 0 && (
          <span className={`aks-badge !rounded-full !px-2 ${badgeClassName}`}>
            {badge}
          </span>
        )}
      </button>
    </li>
  );
}

type GuestRoomSection =
  | "review"
  | "detail"
  | "outline"
  | "structure"
  | "notes"
  | "bible";

/**
 * Ruang editor tamu (Rizieq, 2026-12-21): kerangka mirip studio
 * penulis — sidebar kiri berisi Detail Novel, Outline, Struktur
 * Konflik, Catatan, Tokoh & Kata, dan daftar Bab; area review
 * teks full layar bersih,
 * tab + daftar komentar/saran pindah ke drawer kanan Riwayat
 * (tombol navbar, menggantikan Kembali + label Mode tamu).
 * HP sidebar jadi drawer geser. Editor
 * tetap mode tamu: tandai teks, komentar, saran — tidak bisa edit
 * bab/publish/harga/hapus, dan Detail/Outline/Struktur hanya lihat
 * (backend documents/bible read-only untuk editor kontrak, detail
 * lewat guest-detail studio-scoped).
 */
function GuestEditorRoom({
  slug,
  fallbackTitle,
  guestChapter,
  guestChapters,
  currentUserId,
}: {
  slug: string;
  fallbackTitle: string;
  guestChapter: StudioChapter | null;
  guestChapters: StudioChapterMeta[];
  currentUserId: string;
}) {
  const { t, lang } = useI18n();
  const router = useRouter();
  const { href: localizedHref } = useStudioHost();
  const cs = comfortStrings(lang);
  const L = (id: string, en: string) => (lang === "id" ? id : en);
  const [section, setSection] = useState<GuestRoomSection>("review");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  // Riwayat drawer (Rizieq, 2026-12-21): tabs + comment/suggestion
  // list live in the right drawer, opened from the navbar; the
  // review text stays full-screen and clean underneath.
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyPending, setHistoryPending] = useState(0);
  const [isDesktop, setIsDesktop] = useState(false);
  const [detail, setDetail] = useState<GuestNovelDetail | null>(null);
  const [detailState, setDetailState] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [documents, setDocuments] = useState<NovelDocument[]>([]);
  const [documentsState, setDocumentsState] = useState<
    "loading" | "ready" | "error"
  >("loading");
  const [docBodies, setDocBodies] = useState<Record<string, NovelDocument>>({});
  const [docBodyState, setDocBodyState] = useState<
    Record<string, "loading" | "error">
  >({});
  // Click-target comment modal (Rizieq, 2026-12-21): detail bersih
  // seperti pembaca, klik judul/cover/sinopsis/tag/detail atau
  // node outline/struktur/catatan/tokoh membuka modal komentar —
  // bukan form bertumpuk. Counts cuma buat badge di target.
  const [commentModal, setCommentModal] = useState<{
    target: NovelCommentTarget;
    context: TargetCommentContext;
  } | null>(null);
  const [commentCounts, setCommentCounts] = useState<Record<string, number>>(
    {},
  );
  const [bibleEntries, setBibleEntries] = useState<BibleEntry[]>([]);
  const [bibleState, setBibleState] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  // Satu sumber data penulis-editor, live (Rizieq, 2026-12-21):
  // bab/detail/outline/struktur/catatan/tokoh yang dilihat editor
  // adalah baris server yang sama yang diedit penulis — bukan
  // salinan halaman terpisah. Daftar bab ikut di-refresh dari
  // server yang sama, bukan cuma prop awal.
  const [liveChapters, setLiveChapters] =
    useState<StudioChapterMeta[]>(guestChapters);
  useEffect(() => {
    setLiveChapters(guestChapters);
  }, [guestChapters]);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const update = () => setIsDesktop(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (!sidebarOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSidebarOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [sidebarOpen]);

  const loadDetail = useCallback(
    (silent = false) => {
      if (!silent) setDetailState("loading");
      fetchGuestNovelDetail(slug)
        .then((d) => {
          setDetail(d);
          setDetailState("ready");
        })
        .catch(() => {
          if (!silent) setDetailState("error");
        });
    },
    [slug],
  );

  const loadDocuments = useCallback(
    (silent = false) => {
      if (!silent) setDocumentsState("loading");
      return fetchDocuments(slug)
        .then((docs) => {
          setDocuments(docs);
          setDocumentsState("ready");
          return docs;
        })
        .catch(() => {
          if (!silent) setDocumentsState("error");
          return null;
        });
    },
    [slug],
  );

  const loadBible = useCallback(
    (silent = false) => {
      if (!silent) setBibleState("loading");
      fetchBible(slug)
        .then((entries) => {
          setBibleEntries(entries);
          setBibleState("ready");
        })
        .catch(() => {
          if (!silent) setBibleState("error");
        });
    },
    [slug],
  );

  const refreshCounts = useCallback(() => {
    fetchTargetComments(slug)
      .then((rows) => {
        const counts: Record<string, number> = {};
        for (const row of rows) {
          counts[row.target] = (counts[row.target] ?? 0) + 1;
          if (row.contextKey) {
            const key = `${row.target}:${row.contextKey}`;
            counts[key] = (counts[key] ?? 0) + 1;
          }
        }
        setCommentCounts(counts);
      })
      .catch(() => {
        // Badge saja yang hilang; modal tetap fetch sendiri.
      });
  }, [slug]);

  const refreshChapters = useCallback(() => {
    fetchStudioChapters(slug)
      .then((list) => {
        const contracted = list.filter((c) => c.access === "editor_guest");
        if (contracted.length > 0) setLiveChapters(contracted);
      })
      .catch(() => {});
  }, [slug]);

  useEffect(() => {
    loadDetail();
    loadDocuments();
    loadBible();
    refreshCounts();
  }, [loadDetail, loadDocuments, loadBible, refreshCounts]);

  const countFor = (target: NovelCommentTarget, contextKey = "") =>
    contextKey
      ? (commentCounts[`${target}:${contextKey}`] ?? 0)
      : (commentCounts[target] ?? 0);
  const openComment = (
    target: NovelCommentTarget,
    context: TargetCommentContext,
  ) => setCommentModal({ target, context });
  const commentBadge = (target: NovelCommentTarget, contextKey = "") => {
    const count = countFor(target, contextKey);
    if (count === 0) return null;
    return (
      <span className="flex shrink-0 items-center gap-1 rounded-full bg-ice-soft px-2 py-0.5 text-[11px] font-bold tabular-nums text-ice-deep dark:bg-ice/15 dark:text-ice-bright [&_svg]:h-3 [&_svg]:w-3">
        <RailIcon path={ICON.dialogue} />
        {count}
      </span>
    );
  };

  // Outline/Struktur bodies load lazily when their section opens
  // (list endpoint is metadata-only); each doc is fetched once and
  // cached, read-only renderers below never write back.
  const sectionKind: DocumentKind | null =
    section === "outline"
      ? "outline"
      : section === "structure"
        ? "structure"
        : section === "notes"
          ? "notes"
          : null;
  const loadDocBody = useCallback(
    (doc: NovelDocument) => {
      setDocBodyState((prev) => ({ ...prev, [doc.id]: "loading" }));
      fetchDocument(slug, doc.id)
        .then((full) => {
          setDocBodies((prev) => ({ ...prev, [doc.id]: full }));
          setDocBodyState((prev) => {
            const next = { ...prev };
            delete next[doc.id];
            return next;
          });
        })
        .catch(() =>
          setDocBodyState((prev) => ({ ...prev, [doc.id]: "error" })),
        );
    },
    [slug],
  );

  // Isi dokumen yang sedang dibuka ikut live: edit penulis di
  // outline/struktur/catatan yang sama muncul tanpa reload,
  // diganti diam-diam tanpa skeleton (graph tidak kehilangan
  // posisi pan/zoom karena canvas-nya tidak di-remount).
  const refreshDocBodies = useCallback(
    (kind: DocumentKind, docs: NovelDocument[]) => {
      for (const doc of docs.filter((d) => d.kind === kind)) {
        fetchDocument(slug, doc.id)
          .then((full) =>
            setDocBodies((prev) =>
              prev[doc.id]?.body === full.body &&
              prev[doc.id]?.title === full.title
                ? prev
                : { ...prev, [doc.id]: full },
            ),
          )
          .catch(() => {});
      }
    },
    [slug],
  );

  const sectionRef = useRef(section);
  sectionRef.current = section;
  const refreshLive = useCallback(() => {
    if (document.visibilityState !== "visible") return;
    loadDetail(true);
    loadBible(true);
    refreshCounts();
    refreshChapters();
    void loadDocuments(true).then((docs) => {
      const kind =
        sectionRef.current === "outline" ||
        sectionRef.current === "structure" ||
        sectionRef.current === "notes"
          ? sectionRef.current
          : null;
      if (docs && kind) refreshDocBodies(kind, docs);
    });
  }, [
    loadDetail,
    loadBible,
    loadDocuments,
    refreshCounts,
    refreshChapters,
    refreshDocBodies,
  ]);

  useEffect(() => {
    const timer = window.setInterval(refreshLive, 30000);
    window.addEventListener("focus", refreshLive);
    document.addEventListener("visibilitychange", refreshLive);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshLive);
      document.removeEventListener("visibilitychange", refreshLive);
    };
  }, [refreshLive]);

  useEffect(() => {
    if (!sectionKind || documentsState !== "ready") return;
    for (const doc of documents.filter((d) => d.kind === sectionKind)) {
      if (docBodies[doc.id] || docBodyState[doc.id]) continue;
      loadDocBody(doc);
    }
    // docBodies/docBodyState are the cache being filled — re-running
    // on their change would refetch; the guard above dedupes anyway.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sectionKind, documents, documentsState, slug, loadDocBody]);

  const novelTitle = detail?.title || fallbackTitle;
  const guestTitle = guestChapter
    ? `${guestChapter.chapterLabel} ${guestChapter.number} - ${guestChapter.title}`
    : novelTitle;
  const sidebarVisible = sidebarOpen || isDesktop;
  // Floating pill Bab Sebelumnya/Selanjutnya walks the contract
  // chapter list (not number ± 1: contracts can skip chapters).
  const guestChapterIndex = guestChapter
    ? liveChapters.findIndex((c) => c.number === guestChapter.number)
    : -1;
  const previousGuestChapter =
    guestChapterIndex > 0 ? liveChapters[guestChapterIndex - 1] : null;
  const nextGuestChapter =
    guestChapterIndex >= 0 && guestChapterIndex < liveChapters.length - 1
      ? liveChapters[guestChapterIndex + 1]
      : null;
  const goToGuestChapter = (chapter: StudioChapterMeta | null) => {
    if (!chapter) return;
    setSection("review");
    setSidebarOpen(false);
    setHistoryOpen(false);
    router.push(
      localizedHref(`/studio/write/${encodeURIComponent(slug)}/${chapter.number}`),
    );
  };

  const openSection = (next: GuestRoomSection) => {
    setSection(next);
    setSidebarOpen(false);
    setHistoryOpen(false);
    // Buka section = tarik versi penulis terbaru dari server yang
    // sama, bukan cache sejak ruang tamu dibuka.
    refreshCounts();
    if (next === "detail") loadDetail(true);
    if (next === "bible") loadBible(true);
    if (next === "outline" || next === "structure" || next === "notes") {
      void loadDocuments(true).then((docs) => {
        if (docs) refreshDocBodies(next, docs);
      });
    }
    if (next === "review") refreshChapters();
  };

  const navItem = (
    key: GuestRoomSection,
    label: string,
    icon: ReactNode,
    badge?: number,
  ) => (
    <li key={key}>
      <button
        type="button"
        aria-current={section === key ? "page" : undefined}
        onClick={() => openSection(key)}
        className={`flex min-h-[44px] w-full items-center gap-3 rounded-full px-3 text-left text-sm leading-snug transition duration-200 active:scale-[0.99] ${
          section === key
            ? "bg-ice-soft/90 font-semibold text-ice-deep shadow-sm dark:bg-ice/15 dark:text-ice-bright"
            : "font-medium text-ink/75 hover:bg-ink/[0.04] hover:text-ink dark:text-white/75 dark:hover:bg-white/[0.06] dark:hover:text-white"
        }`}
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ice-soft/70 text-ice-deep [&_svg]:h-[17px] [&_svg]:w-[17px] dark:bg-ice/10 dark:text-ice-bright">
          {icon}
        </span>
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {badge !== undefined && badge > 0 && (
          <span className="aks-badge !rounded-full !px-2 bg-ice-soft text-ice-deep dark:bg-white/10 dark:text-ice-bright">
            {badge}
          </span>
        )}
      </button>
    </li>
  );

  const outlineDocs = documents.filter((d) => d.kind === "outline");
  const structureDocs = documents.filter((d) => d.kind === "structure");
  const notesDocs = documents.filter((d) => d.kind === "notes");

  const docSection = (kind: "outline" | "structure" | "notes") => {
    const docs =
      kind === "outline"
        ? outlineDocs
        : kind === "structure"
          ? structureDocs
          : notesDocs;
    const label =
      kind === "outline"
        ? "Outline"
        : kind === "structure"
          ? L("Struktur Konflik", "Conflict Structure")
          : t.wrDocNotes;
    if (documentsState === "loading") {
      return (
        <div className="px-5 py-8 sm:px-8">
          <SkeletonLines
            label={L(`Memuat ${label}…`, `Loading ${label}…`)}
            lines={5}
          />
        </div>
      );
    }
    if (documentsState === "error") {
      return (
        <div className="px-5 py-8 sm:px-8">
          <p role="alert" className="font-semibold text-ink/80 dark:text-white/80">
            {L(
              `${label} gagal dimuat.`,
              `${label} failed to load.`,
            )}
          </p>
          <button
            type="button"
            onClick={() => loadDocuments()}
            className="aks-btn-primary mt-4 !px-5 text-sm"
          >
            {t.retry}
          </button>
        </div>
      );
    }
    if (docs.length === 0) {
      return (
        <div className="flex flex-col items-center px-5 py-14 text-center sm:px-8">
          <Logo />
          <p className="mt-5 max-w-md font-semibold text-ink/75 dark:text-white/75">
            {kind === "outline"
              ? L("Belum ada Outline.", "No Outline yet.")
              : kind === "structure"
                ? L("Belum ada Struktur Konflik.", "No Conflict Structure yet.")
                : L("Belum ada Catatan.", "No Notes yet.")}
          </p>
        </div>
      );
    }
    return (
      <div
        className={`mx-auto w-full space-y-8 px-5 py-6 sm:px-8 sm:py-8 ${
          kind === "structure" ? "max-w-none" : "max-w-4xl"
        }`}
      >
        {docs.map((meta) => {
          const full = docBodies[meta.id];
          const state = docBodyState[meta.id];
          return (
            <section key={meta.id} aria-label={meta.title || label}>
              <button
                type="button"
                onClick={() =>
                  openComment(kind, {
                    label: meta.title.trim() || label,
                  })
                }
                className="flex min-h-[44px] w-full items-center gap-2 rounded-2xl px-2.5 py-1.5 text-left transition duration-200 hover:bg-ice-soft/60 active:scale-[0.99] dark:hover:bg-ice/10"
              >
                <span className="min-w-0 flex-1 truncate font-display text-xl font-bold text-navy dark:text-white">
                  {meta.title.trim() || label}
                </span>
                {commentBadge(kind)}
              </button>
              <p className="px-2.5 text-[13px] font-medium text-ink/55 dark:text-white/55">
                {kind === "notes"
                  ? L("Ketuk catatan buat komentar.", "Tap a note to comment.")
                  : L("Ketuk node buat komentar.", "Tap a node to comment.")}
              </p>
              <div className="mt-4">
                {!full && state === "error" ? (
                  <>
                    <p role="alert" className="font-semibold text-ink/80 dark:text-white/80">
                      {L("Dokumen gagal dimuat.", "Document failed to load.")}
                    </p>
                    <button
                      type="button"
onClick={() => loadDocBody(meta)}
                      className="aks-btn-primary mt-3 !px-5 text-sm"
                    >
                      {t.retry}
                    </button>
                  </>
                ) : !full ? (
                  <SkeletonLines
                    label={L(`Memuat ${label}…`, `Loading ${label}…`)}
                    lines={4}
                  />
                ) : kind === "notes" ? (
                  <button
                    type="button"
                    onClick={() =>
                      openComment("notes", {
                        key: `doc:${meta.id}`,
                        label: meta.title.trim() || label,
                        quote: plainGuestText(full.body),
                      })
                    }
                    className="block w-full rounded-[20px] border border-ink/10 p-4 text-left transition duration-200 hover:border-ice hover:bg-ice-soft/50 active:scale-[0.99] dark:border-white/10 dark:hover:bg-ice/10"
                  >
                    <span className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-sm font-semibold text-navy dark:text-white">
                        {meta.title.trim() || label}
                      </span>
                      {commentBadge("notes", `doc:${meta.id}`)}
                    </span>
                    <span className="mt-2 block whitespace-pre-wrap font-reader text-[15px] leading-[1.75] text-ink/90 dark:text-white/90">
                      {plainGuestText(full.body) ||
                        L("Catatan kosong.", "Empty note.")}
                    </span>
                  </button>
                ) : kind === "outline" ? (
                  <PinnedOutline
                    doc={
                      parseStructuredDoc("outline", full.body) as Extract<
                        StructuredDoc,
                        { format: "outline-v1" }
                      >
                    }
                    t={t}
                    cs={cs}
                    currentChapter={guestChapter?.number ?? null}
                    onNodeClick={(context) => openComment("outline", context)}
                  />
                ) : (
                  (() => {
                    const graphDoc = parseStructuredDoc(
                      "structure",
                      full.body,
                    ) as Extract<StructuredDoc, { format: "structure-v1" }>;
                    const nodeTitle = (id: string) => {
                      const node = graphDoc.graph.nodes.find(
                        (n) => n.id === id,
                      );
                      return node
                        ? node.title.trim() || nodeTypeLabel(t, node.type)
                        : "?";
                    };
                    return (
                      <div className="relative h-[72dvh] min-h-[420px] overflow-hidden rounded-[24px] border border-ink/10 dark:border-white/10">
                        <ConflictGraphEditor
                          graph={graphDoc.graph}
                          t={t}
                          readOnly
                          emptyLabel={L(
                            "Belum ada simpul.",
                            "No nodes yet.",
                          )}
                          onNodeClick={(node) =>
                            openComment("structure", {
                              key: `node:${node.id}`,
                              label: `${nodeTypeLabel(t, node.type)}: ${nodeTitle(node.id)}`,
                              quote: node.note.trim() || nodeTitle(node.id),
                            })
                          }
                          onEdgeClick={(edge) =>
                            openComment("structure", {
                              key: `edge:${edge.id}`,
                              label: `${nodeTitle(edge.from)} → ${nodeTitle(edge.to)}`,
                              quote: `${nodeTitle(edge.from)} ${edgeLabelText(t, edge.label)} ${nodeTitle(edge.to)}`,
                            })
                          }
                        />
                      </div>
                    );
                  })()
                )}
              </div>
            </section>
          );
        })}
      </div>
    );
  };

  // Tokoh & Kata (Rizieq, 2026-12-21): read-only like the rest of
  // the guest room; clicking an entry opens its comment modal.
  const bibleSection = () => {
    if (bibleState === "loading") {
      return (
        <div className="px-5 py-8 sm:px-8">
          <SkeletonLines
            label={L("Memuat Tokoh & Kata…", "Loading Characters & Terms…")}
            lines={5}
          />
        </div>
      );
    }
    if (bibleState === "error") {
      return (
        <div className="px-5 py-8 sm:px-8">
          <p role="alert" className="font-semibold text-ink/80 dark:text-white/80">
            {L("Tokoh & Kata gagal dimuat.", "Characters & Terms failed to load.")}
          </p>
          <button
            type="button"
            onClick={() => loadBible()}
            className="aks-btn-primary mt-4 !px-5 text-sm"
          >
            {t.retry}
          </button>
        </div>
      );
    }
    if (bibleEntries.length === 0) {
      return (
        <div className="flex flex-col items-center px-5 py-14 text-center sm:px-8">
          <Logo />
          <p className="mt-5 max-w-md font-semibold text-ink/75 dark:text-white/75">
            {L("Belum ada Tokoh & Kata.", "No Characters & Terms yet.")}
          </p>
        </div>
      );
    }
    const groups: { kind: BibleEntry["kind"]; label: string }[] = [
      { kind: "character", label: t.wrBibleKindCharacter },
      { kind: "term", label: t.wrBibleKindTerm },
    ];
    return (
      <div className="mx-auto w-full max-w-4xl space-y-8 px-5 py-6 sm:px-8 sm:py-8">
        <p className="text-[13px] font-medium text-ink/55 dark:text-white/55">
          {L("Ketuk tokoh atau kata buat komentar.", "Tap a character or term to comment.")}
        </p>
        {groups.map(({ kind, label }) => {
          const entries = bibleEntries.filter((e) => e.kind === kind);
          if (entries.length === 0) return null;
          return (
            <section key={kind} aria-label={label}>
              <h2 className="aks-kicker">{label}</h2>
              <ul className="mt-3 grid gap-2.5 sm:grid-cols-2">
                {entries.map((entry) => (
                  <li key={entry.id}>
                    <button
                      type="button"
                      onClick={() =>
                        openComment("character", {
                          key: `${entry.kind}:${entry.id}`,
                          label: `${label}: ${entry.name}`,
                          quote: [entry.summary, entry.details]
                            .map((v) => v.trim())
                            .filter(Boolean)
                            .join("\n\n"),
                        })
                      }
                      className="block h-full w-full rounded-[20px] border border-ink/10 p-4 text-left transition duration-200 hover:border-ice hover:bg-ice-soft/50 active:scale-[0.99] dark:border-white/10 dark:hover:bg-ice/10"
                    >
                      <span className="flex items-center gap-2">
                        <span className="min-w-0 flex-1 truncate font-display text-[17px] font-bold text-navy dark:text-white">
                          {entry.name}
                        </span>
                        {commentBadge("character", `${entry.kind}:${entry.id}`)}
                      </span>
                      {entry.summary.trim() && (
                        <span className="mt-1.5 block text-sm leading-relaxed text-ink/80 dark:text-white/80">
                          {entry.summary.trim()}
                        </span>
                      )}
                      {entry.details.trim() && (
                        <span className="mt-1.5 block whitespace-pre-wrap text-sm leading-relaxed text-ink/65 dark:text-white/65">
                          {entry.details.trim()}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    );
  };

  return (
    <div className="aks-page-in relative flex h-dvh bg-white dark:bg-graphite">
        {/* HP drawer backdrop; desktop sidebar is static. */}
        <button
          type="button"
          aria-label={t.menuClose}
          tabIndex={sidebarOpen && !isDesktop ? 0 : -1}
          onClick={() => setSidebarOpen(false)}
          data-open={sidebarOpen && !isDesktop}
          className="aks-drawer-backdrop fixed inset-0 z-[46] h-full w-full cursor-default bg-navy-deeper/50 backdrop-blur-sm dark:bg-black/60 lg:hidden"
        />
        <aside
          role={isDesktop ? undefined : "dialog"}
          aria-modal={isDesktop ? undefined : true}
          aria-label={t.wrOpenChapterList}
          inert={!sidebarVisible}
          data-open={sidebarVisible}
          className="aks-drawer-panel absolute inset-y-0 left-0 z-50 flex h-full w-[320px] max-w-[92vw] shrink-0 flex-col overflow-hidden rounded-r-[28px] border-r border-ink/[0.06] bg-white text-ink shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-graphite dark:text-white lg:static lg:w-[340px] lg:rounded-none lg:shadow-none"
        >
          <div className="flex shrink-0 items-center justify-between px-5 pt-3">
            <Logo markClassName="h-7 w-7" wordmarkClassName="text-[19px]" />
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              aria-label={t.menuClose}
              className="aks-icon-btn -mr-2 !rounded-full bg-ink/[0.04] dark:bg-white/[0.06] [&_svg]:h-5 [&_svg]:w-5 lg:hidden"
            >
              <RailIcon path={ICON.close} />
            </button>
          </div>
          <p
            className="shrink-0 truncate px-5 pt-3 text-[15px] font-semibold leading-snug text-ink dark:text-white"
            title={novelTitle}
          >
            {novelTitle}
          </p>
          <p className="shrink-0 px-5 pt-1 text-[13px] font-medium leading-snug text-ink/55 dark:text-white/55">
            {L(
              "Mode tamu · saran + komentar",
              "Guest mode · suggestions + comments",
            )}
          </p>

          <nav
            aria-label={L("Ruang editor tamu", "Guest editor room")}
            className="shrink-0 px-3 pt-3"
          >
            <ul className="space-y-1">
              {navItem(
                "review",
                L("Saran & Komentar", "Suggestions & Comments"),
                <RailIcon path={ICON.dialogue} />,
              )}
              {navItem(
                "detail",
                L("Detail Novel", "Novel Detail"),
                <RailIcon path={ICON.bible} />,
              )}
              {navItem(
                "outline",
                "Outline",
                <RailIcon path={ICON.list} />,
                outlineDocs.length,
              )}
              {navItem(
                "structure",
                L("Struktur Konflik", "Conflict Structure"),
                <RailIcon path={ICON.layers} />,
                structureDocs.length,
              )}
              {navItem(
                "notes",
                t.wrDocNotes,
                <RailIcon path={ICON.box} />,
                notesDocs.length,
              )}
              {navItem(
                "bible",
                t.wrBible,
                <RailIcon path={ICON.bible} />,
                bibleEntries.length,
              )}
            </ul>
          </nav>

          <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-3 pb-6 pt-5 [scrollbar-width:thin] [scrollbar-color:rgba(3,105,161,0.35)_transparent] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-ice-deep/30 dark:[&::-webkit-scrollbar-thumb]:bg-white/25">
            <p className="aks-kicker px-2 pb-2.5">
              {L("Bab", "Chapters")}
              {liveChapters.length > 0 && (
                <span className="tabular-nums">{` · ${liveChapters.length}`}</span>
              )}
            </p>
            {liveChapters.length === 0 ? (
              <p className="px-2 text-sm font-medium leading-relaxed text-ink/60 dark:text-white/60">
                {L(
                  "Belum ada bab di kontrak ini.",
                  "No chapters in this contract yet.",
                )}
              </p>
            ) : (
              <ul className="space-y-1">
                {liveChapters.map((c) => {
                  const active = guestChapter?.number === c.number;
                  const scheduled =
                    c.scheduledAt &&
                    new Date(c.scheduledAt).getTime() > Date.now();
                  return (
                    <li key={c.id}>
                      <Link
                        href={`/studio/write/${encodeURIComponent(slug)}/${c.number}`}
                        aria-current={active ? "page" : undefined}
                        onClick={() => {
                          setSection("review");
                          setSidebarOpen(false);
                          setHistoryOpen(false);
                        }}
                        className={`flex w-full items-center gap-2 rounded-2xl px-3 py-2.5 transition duration-200 active:scale-[0.99] ${
                          active && section === "review"
                            ? "bg-ice-soft/90 text-ice-deep shadow-sm dark:bg-ice/15 dark:text-ice-bright"
                            : "text-ink/75 hover:bg-ink/[0.04] hover:text-ink dark:text-white/75 dark:hover:bg-white/[0.06] dark:hover:text-white"
                        }`}
                      >
                        <span className="min-w-0 flex-1">
                          <span
                            className={`block truncate text-sm leading-snug ${active ? "font-semibold" : "font-medium"}`}
                          >
                            {`${c.chapterLabel} ${c.number} - ${c.title}`}
                          </span>
                          <span className="mt-0.5 block text-xs font-medium tabular-nums text-ink/50 dark:text-white/50">
                            {`${c.wordCount.toLocaleString(lang === "id" ? "id-ID" : "en-US")} ${t.words}`}
                          </span>
                        </span>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            scheduled
                              ? "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
                              : c.isPublished
                                ? "bg-success-soft text-success dark:bg-success/15 dark:text-success-bright"
                                : "bg-ink/[0.05] text-ink/55 dark:bg-white/[0.07] dark:text-white/55"
                          }`}
                          title={
                            scheduled
                              ? formatAkspenScheduleWib(c.scheduledAt, lang)
                              : undefined
                          }
                        >
                          {scheduled
                            ? L("Terjadwal", "Scheduled")
                            : c.isPublished
                              ? L("Terbit", "Published")
                              : L("Draf", "Draft")}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="shrink-0 border-t border-ink/[0.06] bg-transparent px-3 py-2 backdrop-blur [padding-bottom:calc(0.5rem+env(safe-area-inset-bottom))] dark:border-white/[0.08]">
            <Link
              href="/studio/editor"
              className="flex min-h-[44px] items-center rounded-full px-3 text-sm font-semibold leading-none text-ink/70 transition duration-200 hover:bg-ink/[0.04] hover:text-ink dark:text-white/70 dark:hover:bg-white/[0.06] dark:hover:text-white"
            >
              {`← ${L("Studio Editor", "Editor Studio")}`}
            </Link>
          </div>
        </aside>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="relative z-[45] mx-2 mt-2 flex min-h-[52px] shrink-0 items-center gap-1.5 rounded-full border border-ink/10 bg-white/85 px-2 shadow-[0_12px_32px_-16px_rgba(16,24,40,0.30)] backdrop-blur-xl dark:border-white/10 dark:bg-graphite-surface/85 sm:mx-3 sm:mt-2 sm:gap-2 sm:px-3">
        <button
          type="button"
          onClick={() => setSidebarOpen(true)}
          aria-label={t.wrOpenChapterList}
          title={t.wrOpenChapterList}
          className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full px-2.5 text-sm font-semibold text-navy transition hover:bg-ice-soft hover:text-ice-deep active:scale-[0.98] dark:text-white dark:hover:bg-white/10 dark:hover:text-ice-bright lg:hidden"
        >
          <RailIcon path={ICON.list} />
          <span className="max-sm:hidden">{t.wrOpenChapterList}</span>
        </button>
        <p
          className="min-w-0 flex-1 truncate text-center text-sm font-semibold text-ink dark:text-white"
          title={section === "review" ? guestTitle : novelTitle}
        >
          {section === "review"
            ? guestTitle
            : section === "detail"
              ? L("Detail Novel", "Novel Detail")
              : section === "outline"
                ? "Outline"
                : section === "structure"
                  ? L("Struktur Konflik", "Conflict Structure")
                  : section === "notes"
                    ? t.wrDocNotes
                    : t.wrBible}
        </p>
        {guestChapter && section === "review" && (
          <span
            className="hidden shrink-0 rounded-full bg-ink/[0.04] px-2.5 py-1 text-[11px] font-semibold text-ink/60 dark:bg-white/[0.06] dark:text-white/60 sm:inline"
            title={
              guestChapter.scheduledAt &&
              new Date(guestChapter.scheduledAt).getTime() > Date.now()
                ? formatAkspenScheduleWib(guestChapter.scheduledAt, lang)
                : undefined
            }
          >
            {guestChapter.scheduledAt &&
            new Date(guestChapter.scheduledAt).getTime() > Date.now()
              ? L("Terjadwal", "Scheduled")
              : guestChapter.isPublished
                ? L("Terbit", "Published")
                : L("Draf", "Draft")}
          </span>
        )}
        {/* Riwayat (Rizieq, 2026-12-21): icon saja, tombol
            transparan, badge menunggu tetap — opens the right
            drawer with the filter tabs + comment/suggestion
            list. Back to Studio Editor lives in the left
            sidebar footer. */}
        <button
          type="button"
          disabled={!guestChapter}
          aria-haspopup="dialog"
          aria-expanded={historyOpen}
          aria-label={L("Riwayat", "History")}
          title={L("Riwayat", "History")}
          onClick={() => {
            setSection("review");
            setHistoryOpen((open) => !open);
          }}
          className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-transparent text-ice-deep transition hover:bg-ink/[0.04] active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-40 dark:text-ice-bright dark:hover:bg-white/[0.06] [&_svg]:h-5 [&_svg]:w-5"
        >
          <RailIcon path={ICON.history} />
          {historyPending > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-ice-calm px-1 text-[11px] font-bold tabular-nums leading-none text-white">
              {historyPending}
            </span>
          )}
        </button>
      </header>

        <main className="flex min-h-0 min-w-0 flex-1 flex-col">
          {section === "review" && (
            <div key="review" className="aks-fade-in flex min-h-0 flex-1 flex-col">
              {guestChapter ? (
                <SuggestionModePanel
                  key={guestChapter.id}
                  slug={slug}
                  chapterId={guestChapter.id}
                  chapterTitle={guestTitle}
                  initialBody={guestChapter.body}
                  currentUserId={currentUserId}
                  isNovelAuthor={false}
                  wide
                  historyDrawer
                  historyOpen={historyOpen}
                  onHistoryOpenChange={setHistoryOpen}
                  onPendingChange={setHistoryPending}
                  onPreviousChapter={
                    previousGuestChapter
                      ? () => goToGuestChapter(previousGuestChapter)
                      : undefined
                  }
                  onNextChapter={
                    nextGuestChapter
                      ? () => goToGuestChapter(nextGuestChapter)
                      : undefined
                  }
                  fetchBody={async () => {
                    const fresh = await fetchStudioChapter(
                      slug,
                      guestChapter.number,
                    );
                    return fresh.access === "editor_guest" ? fresh.body : null;
                  }}
                />
              ) : (
                <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-4 text-center">
                  <Logo />
                  <p className="mt-5 max-w-md font-semibold text-ink/75 dark:text-white/75">
                    {L(
                      "Pilih bab.",
                      "Pick a chapter.",
                    )}
                  </p>
                  <button
                    type="button"
                    onClick={() => setSidebarOpen(true)}
                    className="aks-btn-primary mt-5 !px-5 text-sm lg:hidden"
                  >
                    {t.wrOpenChapterList}
                  </button>
                </div>
              )}
            </div>
          )}

          {section === "detail" && (
            <div
              key="detail"
              className="aks-fade-in min-h-0 flex-1 overflow-y-auto overscroll-contain"
            >
              {detailState === "loading" ? (
                <div className="px-5 py-8 sm:px-8">
                  <SkeletonLines
                    label={L("Memuat Detail Novel…", "Loading Novel Detail…")}
                    lines={5}
                  />
                </div>
              ) : detailState === "error" || !detail ? (
                <div className="px-5 py-8 sm:px-8">
                  <p role="alert" className="font-semibold text-ink/80 dark:text-white/80">
                    {L("Detail Novel gagal dimuat.", "Novel Detail failed to load.")}
                  </p>
                  <button
                    type="button"
                    onClick={() => loadDetail()}
                    className="aks-btn-primary mt-4 !px-5 text-sm"
                  >
                    {t.retry}
                  </button>
                </div>
              ) : (
                <article className="mx-auto w-full max-w-3xl px-5 py-6 sm:px-8 sm:py-8">
                  {/* Detail bersih seperti pembaca (Rizieq,
                      2026-12-21): klik judul/cover/sinopsis/tag/
                      detail membuka modal komentar, sama kayak
                      editor bab — bukan form bertumpuk. */}
                  <p className="mb-4 flex items-center gap-1.5 text-[13px] font-medium text-ink/55 dark:text-white/55 [&_svg]:h-4 [&_svg]:w-4">
                    <RailIcon path={ICON.dialogue} />
                    {L(
                      "Ketuk judul, cover, sinopsis, atau tag buat komentar.",
                      "Tap the title, cover, synopsis, or a tag to comment.",
                    )}
                  </p>
                  <div className="flex flex-col gap-5 sm:flex-row sm:gap-7">
                    <button
                      type="button"
                      onClick={() =>
                        openComment("cover", {
                          label: L("Cover", "Cover"),
                          quote: detail.title,
                        })
                      }
                      aria-label={L("Komentar Cover", "Comment on Cover")}
                      className="relative w-36 shrink-0 overflow-hidden rounded-[20px] shadow-lift transition duration-200 hover:ring-2 hover:ring-ice active:scale-[0.99] sm:w-44"
                    >
                      <NovelCover
                        title={detail.title}
                        author={detail.authorName}
                        genre={genreLabel(t, detail.genre)}
                        coverUrl={detail.coverUrl}
                        coverTone=""
                        bare
                        className="aspect-[2/3] w-full"
                      />
                      <span className="absolute right-2 top-2">
                        {commentBadge("cover")}
                      </span>
                    </button>
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() =>
                          openComment("title", {
                            label: L("Judul", "Title"),
                            quote: detail.title,
                          })
                        }
                        className="flex w-full items-start gap-2 rounded-2xl px-2.5 py-1.5 text-left transition duration-200 hover:bg-ice-soft/60 active:scale-[0.99] dark:hover:bg-ice/10"
                      >
                        <span className="min-w-0 flex-1 font-display text-2xl font-bold leading-tight text-navy dark:text-white sm:text-3xl">
                          {detail.title}
                        </span>
                        {commentBadge("title")}
                      </button>
                      {detail.authorName && (
                        <p className="mt-1.5 px-2.5 text-sm font-semibold text-ink/65 dark:text-white/65">
                          {detail.authorName}
                        </p>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          openComment("detail", {
                            label: L("Detail Novel", "Novel Detail"),
                            quote: detail.title,
                          })
                        }
                        aria-label={L("Komentar Detail Novel", "Comment on Novel Detail")}
                        className="mt-2 flex w-full flex-wrap items-center gap-1.5 rounded-2xl px-2.5 py-2 text-left transition duration-200 hover:bg-ice-soft/60 active:scale-[0.99] dark:hover:bg-ice/10"
                      >
                        {[
                          genreLabel(t, detail.genre),
                          novelStatusLabel(t, detail.status),
                          detail.isPublic
                            ? L("Publik", "Public")
                            : L("Privat", "Private"),
                          ...(detail.isAdult ? ["18+"] : []),
                          `${detail.totalChapters.toLocaleString(lang === "id" ? "id-ID" : "en-US")} ${L("bab terbit", "published chapters")}`,
                          `${liveChapters.length.toLocaleString(lang === "id" ? "id-ID" : "en-US")} ${L("bab kontrak", "contract chapters")}`,
                        ].map((chip) => (
                          <span
                            key={chip}
                            className="rounded-full bg-ice-soft px-2.5 py-1 text-xs font-semibold tabular-nums text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
                          >
                            {chip}
                          </span>
                        ))}
                        {commentBadge("detail")}
                      </button>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      openComment("synopsis", {
                        label: L("Sinopsis", "Synopsis"),
                        quote: detail.synopsis.trim(),
                      })
                    }
                    className="mt-6 block w-full rounded-[20px] px-3.5 py-3 text-left transition duration-200 hover:bg-ice-soft/50 active:scale-[0.99] dark:hover:bg-ice/10"
                  >
                    <span className="flex items-center gap-2">
                      <span className="aks-kicker min-w-0 flex-1 truncate">
                        {L("Sinopsis", "Synopsis")}
                      </span>
                      {commentBadge("synopsis")}
                    </span>
                    <span className="mt-2 block whitespace-pre-wrap font-reader text-[16px] leading-[1.8] text-ink/90 dark:text-white/90">
                      {detail.synopsis.trim() ||
                        L("Belum ada sinopsis.", "No synopsis yet.")}
                    </span>
                  </button>
                  <section className="mt-4 px-3.5">
                    <h3 className="aks-kicker">Tag</h3>
                    {detail.tags.length > 0 ? (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {detail.tags.map((tag) => {
                          const tagLabel =
                            lang === "id" ? tag.labelId : tag.labelEn;
                          const contextKey = `tag:${tag.facet}:${tag.slug}`;
                          return (
                            <button
                              key={contextKey}
                              type="button"
                              onClick={() =>
                                openComment("tag", {
                                  key: contextKey,
                                  label: `Tag: ${tagLabel}`,
                                  quote: tagLabel,
                                })
                              }
                              className="flex min-h-[36px] items-center gap-1.5 rounded-full border border-ink/10 px-3 py-1.5 text-xs font-semibold text-ink/70 transition duration-200 hover:border-ice hover:bg-ice-soft/60 hover:text-ice-deep active:scale-[0.98] dark:border-white/15 dark:text-white/70 dark:hover:bg-ice/10 dark:hover:text-ice-bright"
                            >
                              {tagLabel}
                              {commentBadge("tag", contextKey)}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          openComment("tag", { label: "Tag" })
                        }
                        className="mt-2 flex min-h-[44px] w-full items-center gap-2 rounded-2xl px-2.5 py-2 text-left text-sm font-medium text-ink/55 transition duration-200 hover:bg-ice-soft/60 active:scale-[0.99] dark:text-white/55 dark:hover:bg-ice/10"
                      >
                        <span className="min-w-0 flex-1">
                          {L("Belum ada tag.", "No tags yet.")}
                        </span>
                        {commentBadge("tag")}
                      </button>
                    )}
                  </section>
                </article>
              )}
            </div>
          )}

          {(section === "outline" ||
            section === "structure" ||
            section === "notes") && (
            <div
              key={section}
              className="aks-fade-in min-h-0 flex-1 overflow-y-auto overscroll-contain"
            >
              {docSection(section)}
            </div>
          )}

          {section === "bible" && (
            <div
              key="bible"
              className="aks-fade-in min-h-0 flex-1 overflow-y-auto overscroll-contain"
            >
              {bibleSection()}
            </div>
          )}
        </main>
        </div>
      {commentModal && (
        <NovelTargetCommentModal
          slug={slug}
          target={commentModal.target}
          context={commentModal.context}
          currentUserId={currentUserId}
          onClose={() => setCommentModal(null)}
          onCreated={() =>
            setCommentCounts((prev) => {
              const next = { ...prev };
              next[commentModal.target] =
                (next[commentModal.target] ?? 0) + 1;
              if (commentModal.context.key) {
                const key = `${commentModal.target}:${commentModal.context.key}`;
                next[key] = (next[key] ?? 0) + 1;
              }
              return next;
            })
          }
        />
      )}
    </div>
  );
}

export function WriteEditorClient({ slug, chapterParam }: WriteEditorClientProps) {
  const { t, lang } = useI18n();
  const confirm = useConfirm();
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const { href: localizedHref } = useStudioHost();

  const [loadState, setLoadState] = useState<LoadState>("loading");
  // Honest load progress: "slow" warning + retry after a few
  // seconds, hard timeout -> error state (watchdog effect below).
  // loadAttempt restarts the watchdog on every load() call, even
  // when loadState stays "loading" across a retry.
  const [loadSlow, setLoadSlow] = useState(false);
  const [loadTimedOut, setLoadTimedOut] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [novelTitle, setNovelTitle] = useState(() => prettifySlug(slug));
  const [myNovels, setMyNovels] = useState<StudioNovel[]>([]);
  const [chapters, setChapters] = useState<StudioChapterMeta[]>([]);
  // Guest editor room (Rizieq 2026-12-21): a contracted editor
  // enters the writer's editor room as a guest — read the live
  // manuscript, stabilo-mark text, comment, suggest per-sentence
  // changes. No direct edit/autosave/publish/price/delete; the
  // server also refuses PATCH with editor_suggestion_only.
  const [guestChapter, setGuestChapter] = useState<StudioChapter | null>(null);
  const [guestChapters, setGuestChapters] = useState<StudioChapterMeta[]>([]);
  // Chapter-list load failure is NOT an empty list: the drawer
  // shows error+retry and a new chapter never defaults to "Bab 1".
  const [chaptersError, setChaptersError] = useState(false);
  const chaptersErrorRef = useRef(false);
  const [chapterNumber, setChapterNumber] = useState<number | null>(null);
  const [label, setLabel] = useState(DEFAULT_CHAPTER_LABEL);
  const [numberInput, setNumberInput] = useState("1");
  const [title, setTitle] = useState("");
  const [titleError, setTitleError] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);
  const [settings, setSettings] = useState<ChapterSettings>(DEFAULT_SETTINGS);
  // Status publikasi lapisan AKSPEN per nomor bab; null = belum
  // termuat/gagal (badge disembunyikan, tombol tetap bisa coba).
  const [akspenPub, setAkspenPub] = useState<AkspenPubMap | null>(null);
  const [akspenPublicationStatus, setAkspenPublicationStatus] =
    useState<AkspenPublicationStatus | null>(null);
  // Dialog Terbitkan Bab (header/fokus/menu ⋯/slash publish).
  const [publishDialog, setPublishDialog] = useState<{
    number: number;
    heading: string;
    /** Bab yang sedang dibuka di editor (perlu flushSave dulu). */
    active: boolean;
  } | null>(null);
  const [scheduleInput, setScheduleInput] = useState("");
  const [publishBusy, setPublishBusy] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  // Toast sukses dialog saat drawer tertutup (chapterActionNotice
  // hanya tampil di dalam drawer).
  const [publishToast, setPublishToast] = useState<string | null>(null);
  // Document pages: blank (picker) / chapter / private document.
  const [pageKind, setPageKind] = useState<PageKind>(
    chapterParam === "new"
      ? "blank"
      : chapterParam === "tokoh"
        ? "characters"
        : chapterParam.startsWith("doc-")
          ? "document"
          : "chapter",
  );
  const [documentId, setDocumentId] = useState<string | null>(null);
  const [documentKind, setDocumentKind] = useState<DocumentKind>("notes");
  const [documents, setDocuments] = useState<NovelDocument[]>([]);
  const [documentsError, setDocumentsError] = useState(false);
  // Outline/structure pages edit a structured form, not free text.
  const [structuredDoc, setStructuredDoc] = useState<StructuredDoc | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  // Picker opened over an existing page (drawer "+ Tambah") vs on the
  // blank /new page: Batal/Esc returns to the editor in the first
  // case instead of navigating away or looping.
  const [pickerOverlay, setPickerOverlay] = useState(false);
  // Navigation feedback: label of the page being opened (save +
  // route change), shown as a top progress bar until load finishes.
  const [navPending, setNavPending] = useState<string | null>(null);
  const [pickerBusy, setPickerBusy] = useState(false);
  const [pickerError, setPickerError] = useState<string | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [wordCount, setWordCount] = useState(0);
  const [isEmpty, setIsEmpty] = useState(true);
  const [longParagraph, setLongParagraph] = useState(false);
  const [restoreBackup, setRestoreBackup] = useState<LocalBackup | null>(null);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  // Pintu Kirim Analisis Admin (menu ⋯): snapshot salinan teks
  // bab utuh + teks terpilih saat menu diklik; modal mengirim
  // salinan itu, naskah di editor tidak diubah.
  const [analysisDoor, setAnalysisDoor] = useState<{
    wholeText: string;
    selectedText: string;
  } | null>(null);
  // Panel AI Studio (menu ⋯): snapshot teks bab + seleksi saat
  // menu diklik; konteks karya diambil server dari DB.
  const [studioAiDoor, setStudioAiDoor] = useState<{
    wholeText: string;
    selectedText: string;
  } | null>(null);
  // Cari bab/dokumen di drawer (area C): menyaring daftar saja,
  // urutkan/pilih massal dimatikan selama pencarian aktif supaya
  // reorder tidak memindah baris yang sedang tersembunyi.
  const [drawerQuery, setDrawerQuery] = useState("");
  const drawerPanelRef = useRef<HTMLDivElement>(null);
  const drawerTriggerRef = useRef<HTMLElement | null>(null);
  // Drawer: chapter list directly in the scroll area up top (no
  // section header); Alat Tulis / Novel Ini sit pinned at the
  // bottom above the back link, one open at a time, expanding
  // upward so the chapter list keeps scrolling above them.
  const [drawerBottomGroup, setDrawerBottomGroup] = useState<string | null>(null);
  useEffect(() => {
    if (sidebarOpen) {
      setDrawerBottomGroup(null);
    }
  }, [sidebarOpen]);
  const toggleDrawerBottomGroup = useCallback((id: string) => {
    setDrawerBottomGroup((prev) => (prev === id ? null : id));
  }, []);
  // Per-chapter ⋯ menu in the drawer (fixed-position so the
  // drawer's scroll area never clips it).
  const [chapterMenu, setChapterMenu] = useState<{
    chapter: StudioChapterMeta;
    top: number;
    left: number;
  } | null>(null);
  const [chapterMenuBusy, setChapterMenuBusy] = useState(false);
  // Draf perubahan bab terbit (000082): live chapter edited into a
  // pending draft; readers keep the live version until published.
  const [hasPendingEdit, setHasPendingEdit] = useState(false);
  const hasPendingEditRef = useRef(false);
  const [pendingBusy, setPendingBusy] = useState(false);
  const [chapterActionNotice, setChapterActionNotice] = useState<{
    kind: "ok" | "error";
    message: string;
  } | null>(null);
  useEffect(() => {
    if (!chapterMenu) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setChapterMenu(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [chapterMenu]);
  useEffect(() => {
    if (!sidebarOpen) setChapterMenu(null);
  }, [sidebarOpen]);
  // Drawer trap/Esc/fokus (area C): buka = fokus masuk panel,
  // Tab berputar di dalam, tutup = fokus balik ke pemicu.
  // Escape ditangani handler keyboard global yang sudah ada.
  useEffect(() => {
    if (!sidebarOpen) return;
    drawerTriggerRef.current = document.activeElement as HTMLElement | null;
    const panel = drawerPanelRef.current;
    const focusTimer = window.setTimeout(() => {
      panel
        ?.querySelector<HTMLElement>("[data-drawer-search]")
        ?.focus({ preventScroll: true });
    }, 60);
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Tab" || !drawerPanelRef.current) return;
      const focusables = Array.from(
        drawerPanelRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.getClientRects().length > 0);
      if (focusables.length === 0) {
        e.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;
      const inside = active !== null && drawerPanelRef.current.contains(active);
      if (!inside) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus({ preventScroll: true });
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus({ preventScroll: true });
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus({ preventScroll: true });
      }
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKeyDown, true);
      const trigger = drawerTriggerRef.current;
      if (trigger?.isConnected && document.activeElement !== trigger) {
        trigger.focus({ preventScroll: true });
      }
    };
  }, [sidebarOpen]);
  const [rightPanel, setRightPanel] = useState<RightPanel>(null);
  const [focusMode, setFocusMode] = useState(false);
  // Focus mode chrome (2026-12-20): UI hides, a tap or mouse
  // move brings a floating pill back for a few seconds.
  const [focusChrome, setFocusChrome] = useState(false);
  useEffect(() => {
    if (!focusMode) { setFocusChrome(false); return; }
    setFocusChrome(true);
    let timer = window.setTimeout(() => setFocusChrome(false), 2600);
    const reveal = () => {
      setFocusChrome(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setFocusChrome(false), 2600);
    };
    window.addEventListener("mousemove", reveal);
    window.addEventListener("touchstart", reveal, { passive: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("mousemove", reveal);
      window.removeEventListener("touchstart", reveal);
    };
  }, [focusMode]);
  const keyboardInset = useKeyboardInset();
  // Smart quotes default ON (Rizieq); a saved preference —
  // including turning it off — always wins.
  const [smartQuotes, setSmartQuotes] = useState(true);
  // Writing comfort (lib/comfortSettings.ts), split-view pin
  // (lib/resumePosition.ts PinSelection), quick jump (Ctrl/Cmd+P),
  // and the active block for focus-mode paragraph dimming.
  const cs = comfortStrings(lang);
  const userId = user?.id ?? null;
  const [comfort, setComfort] = useState<ComfortSettings>(DEFAULT_COMFORT);
  const [pin, setPin] = useState<PinSelection | null>(null);
  const [pinnedDoc, setPinnedDoc] = useState<NovelDocument | null>(null);
  const [pinState, setPinState] = useState<"idle" | "loading" | "ready" | "error">(
    "idle",
  );
  const [pinPickerOpen, setPinPickerOpen] = useState(false);
  const [pinnedMobileOpen, setPinnedMobileOpen] = useState(false);
  const [activeBlockIndex, setActiveBlockIndex] = useState(0);
  // Selected text box (bubble object): while set, the writing
  // toolbar swaps to box customization (Rizieq, 2026-12-18).
  const [selectedBox, setSelectedBox] = useState<SelectedBoxInfo | null>(null);
  // Floating mobile toolbar visibility (Rizieq, 2026-12-18), same
  // pattern as Struktur Konflik: sinks on scroll down, rises on
  // scroll up / tap on empty editor area / keyboard opening.
  // Box customization always stays while a box is selected.
  const [toolbarVisible, setToolbarVisible] = useState(true);
  useEffect(() => {
    if (keyboardInset > 0) setToolbarVisible(true);
  }, [keyboardInset]);
  const [boxPanel, setBoxPanel] = useState<"color" | "model" | "position" | null>(null);
  const [boxDeleteArmed, setBoxDeleteArmed] = useState(false);
  const [preview, setPreview] = useState<{
    body: string;
    heading: string;
    authorNote: string;
  } | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [dialogueMenu, setDialogueMenu] = useState<{
    stage: DialogueStage;
    query: string;
    index: number;
    node: Text;
    replaceStart: number;
    hadSpace: boolean;
    x: number;
    y: number;
    maxHeight: number;
  } | null>(null);
  const dialogueDismissedRef = useRef<string | null>(null);
  const [tokenPopover, setTokenPopover] = useState<{
    entry: BibleEntry | null;
    name: string;
    x: number;
    y: number;
  } | null>(null);
  const [marks, setMarks] = useState<{
    bold: boolean;
    italic: boolean;
    underline: boolean;
    strike: boolean;
    kind: BlockKind;
    align: TextAlign;
  }>({
    bold: false,
    italic: false,
    underline: false,
    strike: false,
    kind: "paragraph",
    align: "justify",
  });

  const [bibleEntries, setBibleEntries] = useState<BibleEntry[]>([]);
  const [bibleError, setBibleError] = useState(false);
  const [bibleSearch, setBibleSearch] = useState("");
  const [bibleForm, setBibleForm] = useState<BibleFormState | null>(null);
  const [bibleSaving, setBibleSaving] = useState(false);
  const [bibleFormError, setBibleFormError] = useState<string | null>(null);

  // Studio tools (2026-12-13 wiring): version history, find & replace,
  // name generator, insights, bulk chapter actions, drag reorder,
  // autosave conflict, and the
  // writing micro-helpers (autocorrect / hints / name autocomplete /
  // synonyms). Panel components are props-driven; this client owns
  // the API calls and persistence.
  const s2 = useStudio2Text();
  const [conflict, setConflict] = useState<{ serverUpdatedAt: string | null } | null>(null);
  const [draftDecision, setDraftDecision] = useState<DraftConflictDecision | null>(null);
  const [toolsNotice, setToolsNotice] = useState<string | null>(null);
  const [bulkMode, setBulkMode] = useState(false);
  const [bulkSelected, setBulkSelected] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [reorderMode, setReorderMode] = useState(false);
  const [dragChapterId, setDragChapterId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [versions, setVersions] = useState<ApiChapterVersion[]>([]);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [versionsError, setVersionsError] = useState<string | null>(null);
  const [restoringVersionId, setRestoringVersionId] = useState<string | null>(null);
  const [frCounts, setFrCounts] = useState<Record<string, number>>({});
  const [frBusy, setFrBusy] = useState(false);
  const [insights, setInsights] = useState<{
    lastAppearances: LastAppearance[];
    unresolvedThreads: UnresolvedThread[];
  } | null>(null);
  const [insightsLoading, setInsightsLoading] = useState(false);
  const [suggestionMode, setSuggestionMode] = useState<{
    chapterId: string;
    body: string;
  } | null>(null);
  const [pendingSuggestions, setPendingSuggestions] = useState<number | null>(null);
  const [microSettings, setMicroSettings] =
    useState<MicroHelperSettings>(DEFAULT_MICRO_HELPERS);
  const [hintsEnabled, setHintsEnabled] = useState(true);
  const [nameSuggestEnabled, setNameSuggestEnabled] = useState(true);
  const [writingHints, setWritingHints] = useState<WritingHints | null>(null);
  const [hintsOpen, setHintsOpen] = useState(false);
  const [nameSuggest, setNameSuggest] = useState<{
    suggestions: CharacterSuggestion[];
    index: number;
    node: Text;
    start: number;
    end: number;
    x: number;
    y: number;
    maxHeight: number;
  } | null>(null);
  const [synonymPopup, setSynonymPopup] = useState<{
    word: string;
    synonyms: string[];
    node: Text;
    start: number;
    end: number;
    x: number;
    y: number;
  } | null>(null);

  const editorRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLElement>(null);
  // Always-on typewriter centering, smart-paused during manual
  // review (lib/typewriterPause.ts). No toggle UI.
  // Paused on open (editor starts at the title, scroll top) until
  // the author actually types / returns to the writing position.
  const typewriterPausedRef = useRef(true);
  const lastScrollTopRef = useRef(0);
  const programmaticScrollAtRef = useRef(0);
  const touchStartYRef = useRef<number | null>(null);
  const menuListRef = useRef<HTMLDivElement>(null);
  const dialogueListRef = useRef<HTMLDivElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const loadedKeyRef = useRef<string | null>(null);
  const chapterNumberRef = useRef<number | null>(null);
  const pageKindRef = useRef<PageKind>("chapter");
  const documentIdRef = useRef<string | null>(null);
  const documentKindRef = useRef<DocumentKind>("notes");
  const structuredDocRef = useRef<StructuredDoc | null>(null);
  // Picker chose Tokoh: after the entry saves, leave the blank
  // page for the latest chapter (or reopen the picker if none).
  const pickerBibleReturnRef = useRef(false);
  // "+ Tambah" -> Bab from an existing page navigates to /new; this
  // tells load() the choice is already made (no picker loop).
  const pendingNewChapterRef = useRef(false);
  const dirtyRef = useRef(false);
  const autosaveTimerRef = useRef<number | null>(null);
  const backupTimerRef = useRef<number | null>(null);
  const statsTimerRef = useRef<number | null>(null);
  const saveInFlightRef = useRef<Promise<boolean> | null>(null);
  // Background autosave queue: after inline retries, a transiently
  // failed PATCH keeps retrying with capped backoff until it lands
  // (lib/apiRetry shouldQueueSaveRetry). Timer/attempt/queued flag.
  const saveQueueTimerRef = useRef<number | null>(null);
  const saveQueueAttemptRef = useRef(0);
  const saveQueuedRef = useRef(false);
  const savedRangeRef = useRef<Range | null>(null);
  const pendingMentionRef = useRef<MenuState | null>(null);
  const hoverTimerRef = useRef<number | null>(null);
  const historyRef = useRef(createEditorHistory());
  const historyTimerRef = useRef<number | null>(null);
  const restoringHistoryRef = useRef(false);
  const [historyState, setHistoryState] = useState({ canUndo: false, canRedo: false });
  const [boxMenuOpen, setBoxMenuOpen] = useState(false);
  // Upload gambar dalam bab (R2): state tombol + notice sticky
  // (toolsNotice di atas kolom bisa di luar layar saat penulis
  // di tengah bab), input file tersembunyi, dan blok jangkar
  // tempat gambar disisipkan setelah upload selesai.
  const [imageUploading, setImageUploading] = useState(false);
  const [imageNotice, setImageNotice] = useState<{
    kind: "error" | "success";
    text: string;
  } | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const imageAnchorRef = useRef<HTMLElement | null>(null);
  // Blok gambar aktif: panel ukuran (slider 10-100% lebar teks
  // + preset shortcut) tampil sesudah sisip / saat gambar diklik.
  const [selectedImageSize, setSelectedImageSize] =
    useState<number | null>(null);
  const selectedImageRef = useRef<HTMLElement | null>(null);
  // Rail tooltip: label + viewport Y of the hovered/focused button.
  // Rendered position:fixed because the rail clips overflow, and the
  // native title tooltip is too slow/invisible to identify icons.
  const [railTip, setRailTip] = useState<{ label: string; top: number } | null>(null);
  const comfortRef = useRef(comfort);
  comfortRef.current = comfort;
  const userIdRef = useRef<string | null>(userId);
  userIdRef.current = userId;
  const pinRef = useRef<PinSelection | null>(pin);
  pinRef.current = pin;
  const pinnedDocCacheRef = useRef(new Map<string, NovelDocument>());
  const pinTouchXRef = useRef<number | null>(null);
  const activeBlockRef = useRef(0);
  const resumeTimerRef = useRef<number | null>(null);
  const lastResumeRef = useRef<{ key: string; position: ResumePosition } | null>(
    null,
  );
  const chapterIdRef = useRef<string | null>(null);
  const baseUpdatedAtRef = useRef<string | null>(null);
  // Last body/title known to be on the server (load or own save), used
  // to recognize a false conflict against our own previous save.
  const lastSavedRef = useRef<{ body: string; title: string } | null>(null);
  const conflictRef = useRef(false);
  const microSettingsRef = useRef(microSettings);
  microSettingsRef.current = microSettings;
  const hintsEnabledRef = useRef(hintsEnabled);
  hintsEnabledRef.current = hintsEnabled;
  const nameSuggestEnabledRef = useRef(nameSuggestEnabled);
  nameSuggestEnabledRef.current = nameSuggestEnabled;
  const nameSuggestDismissedRef = useRef<string | null>(null);
  const bibleEntriesRef = useRef<BibleEntry[]>([]);
  bibleEntriesRef.current = bibleEntries;
  // Load generation + page identity (user/slug/chapter): every
  // async completion and timer is bound to the identity it started
  // for, so an account switch or navigation can never apply the
  // previous page's text/state to the new one.
  const loadGenerationRef = useRef(0);
  // Key (user/slug/chapter) whose load reached a terminal state.
  // The load effect's cleanup uses it to tell "completed, never
  // reload over unsaved text" from "invalidated mid-flight
  // (StrictMode remount, dep change), must restart".
  const loadCompletedKeyRef = useRef<string | null>(null);
  const pageIdentityRef = useRef<string>("");
  const mountedRef = useRef(true);
  // Last serialized body for the CURRENT page identity. After
  // unmount editorRef is null; serializeBody must return this
  // instead of "" (an empty serialize fed autosave/backup and
  // wiped the chapter + its backup).
  const lastBodyRef = useRef<{ identity: string; body: string }>({
    identity: "",
    body: "",
  });
  const clearEditorTimers = useCallback(() => {
    for (const ref of [
      autosaveTimerRef,
      backupTimerRef,
      statsTimerRef,
      historyTimerRef,
      hoverTimerRef,
      resumeTimerRef,
      saveQueueTimerRef,
    ]) {
      if (ref.current) window.clearTimeout(ref.current);
      ref.current = null;
    }
    saveQueuedRef.current = false;
    saveQueueAttemptRef.current = 0;
  }, []);

  const parsedNumber = Number.parseInt(numberInput, 10);
  const displayNumber = Number.isFinite(parsedNumber) && parsedNumber > 0
    ? parsedNumber
    : (chapterNumber ?? 1);
  const cleanTitle = stripChapterTitlePrefix(title);
  const isPlaceholderTitle = PLACEHOLDER_TITLES.includes(cleanTitle);
  const headingPreview =
    pageKind === "characters"
      ? t.wrBibleKindCharacter
      : pageKind === "document"
        ? title.trim() || documentKindLabel(t, documentKind)
        : pageKind === "blank"
        ? t.wrNewPageTitle
        : formatChapterTitle(
            label,
            displayNumber,
            cleanTitle && !isPlaceholderTitle ? cleanTitle : t.wrUntitled,
          );
  const readMinutes = Math.max(1, Math.round(wordCount / 200));
  // Status bab aktif di lapisan AKSPEN (null = belum termuat).
  const activePubNumber =
    pageKind === "chapter" ? (chapterNumber ?? displayNumber) : null;
  const activePubStatus = akspenStatusOf(akspenPub, activePubNumber);
  const activeScheduledAt =
    activePubNumber !== null
      ? (akspenPub?.[activePubNumber]?.scheduledAt ?? null)
      : null;
  const publishButtonLabel =
    activePubStatus === "published"
      ? lang === "id"
        ? "✓ Terbit"
        : "✓ Published"
      : activePubStatus === "scheduled"
        ? lang === "id"
          ? "Terjadwal"
          : "Scheduled"
        : lang === "id"
          ? "Terbitkan"
          : "Publish";

  // Local backups are per-account: on a shared device another user
  // must neither see, restore, overwrite, nor delete this text.
  // (Pre-fix unscoped keys are deliberately not read: they cannot
  // be attributed to an account safely.)
  const backupKeyFor = useCallback(
    (num: number | null, forUserId: string | null = userIdRef.current) =>
      `novelovia-write:${forUserId ?? "anon"}:${slug}:${num ?? "new"}`,
    [slug],
  );

  const clearBackup = useCallback(
    (num: number | null, forUserId: string | null = userIdRef.current) => {
      if (!forUserId) return;
      try {
        localStorage.removeItem(backupKeyFor(num, forUserId));
      } catch {
        // Ignore.
      }
      clearDraftBackup(forUserId, slug, num ?? "new");
    },
    [backupKeyFor, slug],
  );

  const serializeBody = useCallback((): string => {
    if (editorRef.current) {
      const body = serializeEditor(editorRef.current);
      lastBodyRef.current = { identity: pageIdentityRef.current, body };
      return body;
    }
    // Unmounted / editor not rendered: return the last known body
    // for THIS page, never "" for a chapter that has content.
    return lastBodyRef.current.identity === pageIdentityRef.current
      ? lastBodyRef.current.body
      : "";
  }, []);

  const updateStats = useCallback(() => {
    if (structuredDocRef.current) {
      setWordCount(structuredWordCount(structuredDocRef.current));
      setIsEmpty(false);
      setLongParagraph(false);
      return;
    }
    const body = serializeBody();
    setWordCount(
      structuredDocRef.current
        ? structuredWordCount(structuredDocRef.current)
        : countWords(body),
    );
    setIsEmpty(body.trim().length === 0);
    setLongParagraph(longestLineLength(body) > MAX_PARAGRAPH_CHARS);
    setWritingHints(
      hintsEnabledRef.current ? detectWritingHints(body, lang) : null,
    );
  }, [lang, serializeBody]);

  // Latest-state snapshot for timers/async saves (avoids stale closures).
  const snapshotRef = useRef({
    label,
    numberInput,
    title,
    settings,
    chapterNumber,
    pageKind,
    documentId,
    documentKind,
    structuredDoc,
  });
  snapshotRef.current = {
    label,
    numberInput,
    title,
    settings,
    chapterNumber,
    pageKind,
    documentId,
    documentKind,
    structuredDoc,
  };
  structuredDocRef.current = structuredDoc;
  pageKindRef.current = pageKind;
  documentIdRef.current = documentId;
  documentKindRef.current = documentKind;

  const writeBackup = useCallback(
    (forUserId: string | null = userIdRef.current) => {
      if (!forUserId) return;
      if (pageKindRef.current !== "chapter") return;
      try {
        const snap = snapshotRef.current;
        const body = serializeBody();
        // Never overwrite a non-empty backup (or the last saved
        // body) with an empty one: an empty serialize is exactly
        // how unmount/navigation used to destroy the safety net.
        if (!body.trim() && !snap.title.trim()) return;
        if (!body.trim() && lastSavedRef.current?.body.trim()) return;
        if (!body.trim()) {
          const existing = loadDraftBackup(
            forUserId,
            slug,
            chapterNumberRef.current ?? "new",
          );
          if (existing?.body.trim()) return;
        }
        const backup: LocalBackup = {
          label: snap.label,
          number: Number.parseInt(snap.numberInput, 10) || 1,
          title: snap.title,
          body,
          settings: snap.settings,
          savedAt: new Date().toISOString(),
        };
        localStorage.setItem(
          backupKeyFor(chapterNumberRef.current, forUserId),
          JSON.stringify(backup),
        );
        saveDraftBackup({
          userId: forUserId,
          novelSlug: slug,
          chapterKey: chapterNumberRef.current ?? "new",
          title: backup.title,
          body: backup.body,
          baseUpdatedAt: baseUpdatedAtRef.current,
        });
      } catch {
        // Storage unavailable/full: server autosave still protects work.
      }
    },
    [backupKeyFor, serializeBody, slug],
  );

  // Unmount: cancel every pending timer so nothing fires into a
  // dead editor (the old autosave timer serialized "" after
  // unmount, PATCHed an empty body, then deleted the backup).
  // Flush the local backup synchronously first if dirty.
  const writeBackupRef = useRef(writeBackup);
  writeBackupRef.current = writeBackup;
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      if (dirtyRef.current) writeBackupRef.current();
      mountedRef.current = false;
      loadGenerationRef.current += 1;
      clearEditorTimers();
    };
  }, [clearEditorTimers]);

  type SaveOpts = {
    publish?: boolean;
    unpublish?: boolean;
    manual?: boolean;
    force?: boolean;
    recovered?: boolean;
    /** Internal: transient-failure retry count for this save. */
    saveAttempt?: number;
  };
  const saveNowRef = useRef<(opts?: SaveOpts) => Promise<boolean>>(
    async () => false,
  );
  const doSaveRef = useRef<(opts?: SaveOpts) => Promise<boolean>>(
    async () => false,
  );

  const markDirty = useCallback(() => {
    dirtyRef.current = true;
    setSaveStatus((prev) => (prev === "saving" ? prev : "dirty"));
    // Timers are bound to the page identity + account they were
    // scheduled for; a switch/navigation invalidates them even if
    // a clearTimeout was missed somewhere.
    const identity = pageIdentityRef.current;
    const forUserId = userIdRef.current;
    const stillCurrent = () =>
      mountedRef.current &&
      pageIdentityRef.current === identity &&
      userIdRef.current === forUserId;
    if (backupTimerRef.current) window.clearTimeout(backupTimerRef.current);
    backupTimerRef.current = window.setTimeout(() => {
      if (stillCurrent()) writeBackup(forUserId);
    }, 400);
    if (statsTimerRef.current) window.clearTimeout(statsTimerRef.current);
    statsTimerRef.current = window.setTimeout(() => {
      if (stillCurrent()) updateStats();
    }, 250);
    if (!restoringHistoryRef.current) {
      if (historyTimerRef.current) window.clearTimeout(historyTimerRef.current);
      historyTimerRef.current = window.setTimeout(() => {
        if (!stillCurrent()) return;
        historyRef.current.push(serializeBody());
        setHistoryState({
          canUndo: historyRef.current.canUndo(),
          canRedo: historyRef.current.canRedo(),
        });
      }, 700);
    }
    if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = window.setTimeout(() => {
      if (stillCurrent()) void saveNowRef.current();
    }, 1500);
  }, [serializeBody, updateStats, writeBackup]);

  // Heal mention chips whose stored token label predates the
  // bracket-preserving serializer (e.g. "[AUDIT] X" saved as
  // "[AUDIT X"): sync chip labels from the bible entries once
  // both are loaded; autosave then rewrites the token intact.
  useEffect(() => {
    if (loadState !== "ready" || bibleEntries.length === 0) return;
    const editor = editorRef.current;
    if (!editor) return;
    const byId = new Map(bibleEntries.map((entry) => [entry.id, entry.name]));
    let changed = false;
    editor
      .querySelectorAll<HTMLElement>(".nv-bible-token[data-bible-id]")
      .forEach((token) => {
        const name = byId.get(token.dataset.bibleId ?? "");
        if (name && token.dataset.bibleName !== name) {
          token.dataset.bibleName = name;
          token.textContent = name;
          changed = true;
        }
      });
    if (changed) markDirty();
  }, [bibleEntries, loadState, markDirty]);

  // -------------------------------------------------------------------------
  // Load
  // -------------------------------------------------------------------------

  // Terminal load transition: record completion so the load
  // effect never restarts over a settled page (unsaved text), and
  // clear navigation feedback on EVERY exit path.
  const settleLoad = useCallback((key: string, state: LoadState) => {
    loadCompletedKeyRef.current = key;
    loadedKeyRef.current = key;
    setLoadSlow(false);
    setNavPending(null);
    setLoadState(state);
  }, []);

  const load = useCallback(async () => {
    const generation = ++loadGenerationRef.current;
    const forUserId = userId;
    const identity = `${forUserId ?? "anon"}:${slug}:${chapterParam}`;
    const key = `${forUserId}/${slug}/${chapterParam}`;
    setLoadAttempt((attempt) => attempt + 1);
    setLoadSlow(false);
    setLoadTimedOut(false);
    // Never claim saved for a page that has not loaded: the
    // previous chapter's "Tersimpan pukul …" must not ride along
    // into this load (it did — header kept it while the overlay
    // said "Memuat editor…").
    setSaveStatus("idle");
    setLastSavedAt(null);
    // Flush the outgoing page's backup under ITS account before
    // anything is cleared, then cancel its timers.
    if (dirtyRef.current && pageIdentityRef.current && pageIdentityRef.current !== identity) {
      const prevUserId = pageIdentityRef.current.split(":")[0];
      writeBackup(prevUserId === "anon" ? null : prevUserId);
    }
    clearEditorTimers();
    pageIdentityRef.current = identity;
    lastBodyRef.current = { identity, body: "" };
    dirtyRef.current = false;
    // Clear the previous page/account's content immediately: it
    // must not stay visible (or saveable) while this load runs.
    if (editorRef.current) editorRef.current.innerHTML = "";
    setChapters([]);
    setGuestChapter(null);
    setGuestChapters([]);
    setChaptersError(false);
    chaptersErrorRef.current = false;
    setDocuments([]);
    setDocumentsError(false);
    setBibleEntries([]);
    setMyNovels([]);
    setTitle("");
    setRestoreBackup(null);
    setLoadState("loading");
    // Modal open-state is never persisted: a reload/navigation always
    // starts with publish/wizard/picker closed (picker reopens below
    // only for a genuinely blank page).
    setPublishDialog(null);
    setPublishError(null);
    // Status publikasi novel sebelumnya tidak boleh menempel.
    setAkspenPub(null);
    setAkspenPublicationStatus(null);
    setWizardOpen(false);
    setPickerOverlay(false);
    typewriterPausedRef.current = true;
    setMenu(null);
    setTokenPopover(null);
    setRestoreBackup(null);
    setDraftDecision(null);
    setConflict(null);
    conflictRef.current = false;
    setSaveError(null);
    setTitleError(false);
    const isNew = chapterParam === "new";
    const isCharacters = chapterParam === "tokoh";
    const docId = chapterParam.startsWith("doc-")
      ? chapterParam.slice(4)
      : null;
    const num =
      isNew || isCharacters || docId !== null
        ? null
        : Number.parseInt(chapterParam, 10);
    if (!isNew && !isCharacters && docId === null && (!num || num < 1)) {
      settleLoad(key, "error");
      return;
    }
    // Essential vs secondary: only the chapter list + the chapter
    // (or document) itself gate "ready"/typable. Novels/bible/
    // documents feed drawers and panels — awaiting all six via
    // allSettled made the editor wait for the SLOWEST panel fetch
    // (and its retries) before a single keystroke was possible.
    // Secondary results apply whenever they land, generation-guarded.
    const settled = <T,>(p: Promise<T>) =>
      p.then(
        (value) => ({ status: "fulfilled" as const, value }),
        (reason: unknown) => ({ status: "rejected" as const, reason }),
      );
    const novelsResP = settled(fetchMyNovels());
    const bibleResP = settled(fetchBible(slug));
    // Halaman Tokoh: daftar tokoh dari endpoint characters
    // final, digabung dedupe id ke bibleEntries (sumber @).
    const charactersResP = settled(fetchCharacters(slug));
    const documentsResP = settled(fetchDocuments(slug));
    const [chaptersRes, chapterRes, documentRes] = await Promise.all([
      settled(fetchStudioChapters(slug)),
      settled(
        num !== null ? fetchStudioChapter(slug, num) : Promise.resolve(null),
      ),
      settled(
        docId !== null ? fetchDocument(slug, docId) : Promise.resolve(null),
      ),
    ]);
    void Promise.all([
      novelsResP,
      bibleResP,
      charactersResP,
      documentsResP,
    ]).then(
      ([novelsRes, bibleRes, charactersRes, documentsRes]) => {
        if (
          generation !== loadGenerationRef.current ||
          userIdRef.current !== forUserId ||
          pageIdentityRef.current !== identity
        ) {
          return;
        }
        if (novelsRes.status === "fulfilled") {
          setMyNovels(novelsRes.value);
          const novel = novelsRes.value.find((n) => n.slug === slug);
          setNovelTitle(novel ? novel.title : prettifySlug(slug));
        }
        if (
          bibleRes.status === "fulfilled" ||
          charactersRes.status === "fulfilled"
        ) {
          // Tokoh dari endpoint characters menang per id;
          // Kata/Istilah + tokoh lama dari bible tetap ikut.
          const byId = new Map<string, BibleEntry>();
          if (bibleRes.status === "fulfilled") {
            for (const entry of bibleRes.value) byId.set(entry.id, entry);
          }
          if (charactersRes.status === "fulfilled") {
            for (const entry of charactersRes.value) {
              byId.set(entry.id, entry);
            }
          }
          setBibleEntries([...byId.values()]);
          setBibleError(false);
        } else {
          setBibleEntries([]);
          setBibleError(true);
        }
        setDocuments(
          documentsRes.status === "fulfilled" ? documentsRes.value : [],
        );
        setDocumentsError(documentsRes.status !== "fulfilled");
      },
    );
    // Stale load (account switch / navigation / unmount): drop it
    // entirely — applying it would show/save the previous text.
    // Dropping is only safe because whoever invalidated this
    // generation either starts a newer load or (StrictMode
    // remount / dep change) the load effect's cleanup clears the
    // in-flight key so the effect restarts it. Previously the key
    // stayed set, the restart was skipped, and this drop left
    // "Memuat editor…" on screen forever until a manual reload.
    if (
      generation !== loadGenerationRef.current ||
      userIdRef.current !== forUserId ||
      pageIdentityRef.current !== identity
    ) {
      return;
    }
    if (
      chaptersRes.status === "rejected" &&
      chaptersRes.reason instanceof ApiError &&
      chaptersRes.reason.status === 401
    ) {
      settleLoad(key, "login");
      return;
    }
    const chaptersFailed = chaptersRes.status !== "fulfilled";
    const chapterList = chaptersRes.status === "fulfilled" ? chaptersRes.value : [];
    // AKSPEN has no Editor role and no contracted-editor guest
    // room (2026-12-25): a chapter the API only exposes as
    // editor_guest is not this member's manuscript, so the
    // writing editor answers not-found instead of mounting the
    // inherited guest room. Only the author opens this surface.
    if (
      chapterList.some((c) => c.access === "editor_guest") ||
      (chapterRes.status === "fulfilled" &&
        chapterRes.value?.access === "editor_guest")
    ) {
      settleLoad(key, "notfound");
      return;
    }
    setChapters(chapterList);
    setChaptersError(chaptersFailed);
    chaptersErrorRef.current = chaptersFailed;
    if (chaptersFailed && isNew) {
      // Next chapter number is unknown without the list; never
      // present a false "Bab 1" or risk creating a duplicate.
      // Error page offers retry.
      settleLoad(key, "error");
      return;
    }
    // Studio landing reopens the last edited novel/chapter.
    // Per-account key: another user on this device must not be
    // routed into this account's novel. (Dashboard reader of the
    // old unscoped key needs the matching per-user key.)
    try {
      if (forUserId) {
        localStorage.setItem(
          `novelovia:lastWrite:${forUserId}`,
          JSON.stringify({ slug, chapter: chapterParam, at: Date.now() }),
        );
      }
      localStorage.removeItem("novelovia:lastWrite");
    } catch {
      // Private mode etc.: landing falls back to most recent novel.
    }
    let body = "";
    let loadedLabel = DEFAULT_CHAPTER_LABEL;
    let loadedTitle = "";
    let loadedSettings = DEFAULT_SETTINGS;
    let loadedHasPendingEdit = false;
    let loadedNumber: number;
    let loadedPageKind: PageKind = isNew
      ? pendingNewChapterRef.current
        ? "chapter"
        : "blank"
      : isCharacters
        ? "characters"
        : docId !== null
          ? "document"
          : "chapter";
    pendingNewChapterRef.current = false;
    let loadedDocumentKind: DocumentKind = "notes";
    if (docId !== null) {
      if (documentRes.status !== "fulfilled" || !documentRes.value) {
        const reason =
          documentRes.status === "rejected" ? documentRes.reason : null;
        settleLoad(
          key,
          reason instanceof ApiError && reason.status === 404
            ? "notfound"
            : "error",
        );
        return;
      }
      const doc = documentRes.value;
      loadedTitle = doc.title;
      loadedDocumentKind = doc.kind;
      if (
        doc.kind === "outline" ||
        doc.kind === "structure" ||
        doc.kind === "worldbuilding"
      ) {
        const parsed = parseStructuredDoc(doc.kind, doc.body);
        setStructuredDoc(parsed);
        structuredDocRef.current = parsed;
        body = "";
      } else {
        setStructuredDoc(null);
        structuredDocRef.current = null;
        body = doc.body;
      }
      loadedNumber = chaptersFailed
        ? 0
        : chapterList.length > 0
          ? Math.max(...chapterList.map((c) => c.number)) + 1
          : 1;
    } else if (num !== null) {
      if (chapterRes.status !== "fulfilled" || !chapterRes.value) {
        const reason = chapterRes.status === "rejected" ? chapterRes.reason : null;
        settleLoad(
          key,
          reason instanceof ApiError && reason.status === 404 ? "notfound" : "error",
        );
        return;
      }
      const chapter = chapterRes.value;
      chapterIdRef.current = chapter.id;
      baseUpdatedAtRef.current = chapter.updatedAt || null;
      lastSavedRef.current = { body: chapter.body, title: chapter.title };
      body = chapter.body;
      loadedLabel = chapter.chapterLabel || DEFAULT_CHAPTER_LABEL;
      const stripped = stripChapterTitlePrefix(chapter.title);
      loadedTitle = PLACEHOLDER_TITLES.includes(stripped) ? "" : stripped;
      loadedSettings = {
        isLocked: false,
        isPublished: chapter.isPublished,
        scheduledAt: chapter.scheduledAt,
        authorNote: chapter.authorNote,
        wordTarget: chapter.wordTarget,
      };
      loadedNumber = chapter.number;
      loadedHasPendingEdit = chapter.hasPendingEdit;
    } else {
      // Halaman Tokoh: daftar dari bibleEntries (dimuat
      // sekunder di atas), tidak ada body/judul bab.
      if (isCharacters) loadedTitle = "Tokoh";
      chapterIdRef.current = null;
      baseUpdatedAtRef.current = null;
      loadedNumber = chaptersFailed
        ? 0
        : chapterList.length > 0
          ? Math.max(...chapterList.map((c) => c.number)) + 1
          : 1;
    }
    if (loadedPageKind !== "document") {
      setStructuredDoc(null);
      structuredDocRef.current = null;
    }
    chapterNumberRef.current = num;
    setChapterNumber(num);
    setPageKind(loadedPageKind);
    pageKindRef.current = loadedPageKind;
    setDocumentId(docId);
    documentIdRef.current = docId;
    setDocumentKind(loadedDocumentKind);
    documentKindRef.current = loadedDocumentKind;
    // Blank page: the type-picker popup appears immediately.
    setPickerOpen(loadedPageKind === "blank");
    setPickerError(null);
    setLabel(loadedLabel);
    setNumberInput(String(loadedNumber));
    setTitle(loadedTitle);
    setSettings(loadedSettings);
    hasPendingEditRef.current = loadedHasPendingEdit;
    setHasPendingEdit(loadedHasPendingEdit);
    snapshotRef.current = {
      label: loadedLabel,
      numberInput: String(loadedNumber),
      title: loadedTitle,
      settings: loadedSettings,
      chapterNumber: num,
      pageKind: loadedPageKind,
      documentId: docId,
      documentKind: loadedDocumentKind,
      structuredDoc: structuredDocRef.current,
    };
    if (editorRef.current) {
      editorRef.current.innerHTML = bodyToHtml(body, lang);
    }
    lastBodyRef.current = { identity, body };
    historyRef.current.reset(body);
    setHistoryState({ canUndo: false, canRedo: false });
    dirtyRef.current = false;
    setSaveStatus("idle");
    setLastSavedAt(null);
    setWordCount(countWords(body));
    setIsEmpty(body.trim().length === 0);
    setLongParagraph(longestLineLength(body) > MAX_PARAGRAPH_CHARS);

    // Open at the title: scroll top, typewriter paused until typing
    // (resume-position restore used to open mid-chapter, past the
    // title and the restore banner).
    const scrollTopOnOpen = () => {
      requestAnimationFrame(() => {
        if (generation !== loadGenerationRef.current) return;
        if (scrollRef.current) scrollRef.current.scrollTop = 0;
        lastScrollTopRef.current = 0;
      });
    };
    // Local backup differing from the server copy = unsaved work.
    // (Chapters only; documents autosave straight to the server,
    // halaman Tokoh CRUD langsung ke bible API.)
    if (loadedPageKind === "document" || loadedPageKind === "characters") {
      settleLoad(key, "ready");
      scrollTopOnOpen();
      return;
    }
    if (loadedPageKind === "blank") {
      // Unsaved NEW chapter backup ("new" key): offer restore
      // instead of the type picker — previously this branch returned
      // early and the backup was never offered (P0-1).
      try {
        const rawNew = localStorage.getItem(backupKeyFor(null));
        const legacyNew = rawNew ? (JSON.parse(rawNew) as LocalBackup) : null;
        const draftNew = loadDraftBackup(forUserId, slug, "new");
        const candidate: LocalBackup | null =
          legacyNew && (legacyNew.body.trim() || legacyNew.title.trim())
            ? legacyNew
            : draftNew && (draftNew.body.trim() || draftNew.title.trim())
              ? {
                  label: loadedLabel,
                  number: loadedNumber,
                  title: draftNew.title,
                  body: draftNew.body,
                  settings: loadedSettings,
                  savedAt: draftNew.savedAt,
                }
              : null;
        if (candidate) {
          setPageKind("chapter");
          pageKindRef.current = "chapter";
          snapshotRef.current = { ...snapshotRef.current, pageKind: "chapter" };
          setPickerOpen(false);
          setDraftDecision("restore-local");
          setRestoreBackup(candidate);
        }
      } catch {
        // Corrupt backup: picker opens as usual.
      }
      settleLoad(key, "ready");
      scrollTopOnOpen();
      return;
    }
    try {
      const raw = localStorage.getItem(backupKeyFor(num));
      const legacy = raw ? (JSON.parse(raw) as LocalBackup) : null;
      const draft = loadDraftBackup(forUserId, slug, num ?? "new");
      const decision = decideDraftConflict({
        local: draft,
        serverUpdatedAt: baseUpdatedAtRef.current,
        serverBody: body,
      });
      if (
        draft &&
        (decision === "restore-local" || decision === "conflict-both-changed") &&
        (draft.body.trim() || draft.title.trim())
      ) {
        setDraftDecision(decision);
        setRestoreBackup(
          legacy && legacy.body === draft.body
            ? legacy
            : {
                label: loadedLabel,
                number: loadedNumber,
                title: draft.title,
                body: draft.body,
                settings: loadedSettings,
                savedAt: draft.savedAt,
              },
        );
      } else if (draft) {
        // Server copy is newer (or identical): the local backup is
        // stale and must not be offered over it.
        clearBackup(num, forUserId);
      } else if (legacy) {
        const differs =
          legacy.body !== body ||
          stripChapterTitlePrefix(legacy.title ?? "") !== loadedTitle ||
          (legacy.label ?? DEFAULT_CHAPTER_LABEL) !== loadedLabel ||
          legacy.number !== loadedNumber;
        if (differs && (legacy.body.trim() || legacy.title.trim())) {
          setDraftDecision("restore-local");
          setRestoreBackup(legacy);
        } else {
          clearBackup(num, forUserId);
        }
      }
    } catch {
      // Corrupt backup: ignore it.
    }
    settleLoad(key, "ready");
    scrollTopOnOpen();
  }, [backupKeyFor, chapterParam, clearBackup, clearEditorTimers, settleLoad, slug, userId, writeBackup]);

  // load() with a catch-all: an unexpected throw inside load
  // (malformed payload, parse failure) must land on the error
  // state with retry, not strand "Memuat editor…" forever.
  // load() bumps the generation synchronously, so capturing it
  // right after the call identifies exactly this attempt.
  const startLoad = useCallback(() => {
    const attempt = load();
    const generation = loadGenerationRef.current;
    void attempt.catch(() => {
      if (generation !== loadGenerationRef.current) return;
      if (!mountedRef.current) return;
      loadCompletedKeyRef.current = null;
      loadedKeyRef.current = null;
      setLoadSlow(false);
      setNavPending(null);
      setSaveStatus("idle");
      setLastSavedAt(null);
      setLoadState("error");
    });
  }, [load]);

  // Explicit retry (error screen / slow-load overlay): forget the
  // settled/in-flight key first so the fresh attempt is not
  // mistaken for the old one.
  const retryLoad = useCallback(() => {
    loadedKeyRef.current = null;
    loadCompletedKeyRef.current = null;
    startLoad();
  }, [startLoad]);

  useEffect(() => {
    if (!userId) {
      // Logged out / account removed: invalidate pending loads and
      // timers so nothing from the old account can fire or apply.
      loadGenerationRef.current += 1;
      clearEditorTimers();
      loadedKeyRef.current = null;
      loadCompletedKeyRef.current = null;
      return;
    }
    const key = `${userId}/${slug}/${chapterParam}`;
    if (loadedKeyRef.current === key) return;
    loadedKeyRef.current = key;
    startLoad();
    return () => {
      // Cleanup before this load settled (React StrictMode's
      // mount-unmount-remount in dev, or a dep change): the
      // unmount path bumps the generation, so the in-flight load
      // will drop itself as stale. Clear the in-flight key so
      // the remount/re-run actually restarts the load instead of
      // skipping it and hanging on "Memuat editor…" until reload.
      // A settled load keeps its key: re-running this effect
      // (auth refresh, roles update) must never reload over
      // unsaved text.
      if (
        loadCompletedKeyRef.current !== key &&
        loadedKeyRef.current === key
      ) {
        loadedKeyRef.current = null;
      }
    };
    // userId, not the user object: fetchMe/roles updates replace
    // the object without changing identity and must not restart
    // (or, via cleanup, invalidate) a load.
  }, [userId, slug, chapterParam, startLoad, clearEditorTimers]);

  // Load watchdog: a load that neither settles nor errors (hung
  // socket, wedged refresh lock in another tab) gets an honest
  // slow warning with retry, then a hard timeout into the error
  // state. The generation bump makes any late response drop
  // itself instead of flipping error -> ready behind the author.
  useEffect(() => {
    if (loadState !== "loading") {
      setLoadSlow(false);
      return;
    }
    const slowTimer = window.setTimeout(
      () => setLoadSlow(true),
      EDITOR_LOAD_SLOW_MS,
    );
    const timeoutTimer = window.setTimeout(() => {
      loadGenerationRef.current += 1;
      loadCompletedKeyRef.current = null;
      loadedKeyRef.current = null;
      setLoadSlow(false);
      setLoadTimedOut(true);
      setNavPending(null);
      setSaveStatus("idle");
      setLastSavedAt(null);
      setLoadState("error");
    }, EDITOR_LOAD_TIMEOUT_MS);
    return () => {
      window.clearTimeout(slowTimer);
      window.clearTimeout(timeoutTimer);
    };
  }, [loadState, loadAttempt]);

  // Drawer list retries fetch ONLY the list — a full load() would
  // clear the editor and lose unsaved text.
  const retryChapterList = useCallback(async () => {
    const forIdentity = pageIdentityRef.current;
    try {
      const list = await fetchStudioChapters(slug);
      if (pageIdentityRef.current !== forIdentity) return;
      setChapters(list);
      setChaptersError(false);
      chaptersErrorRef.current = false;
    } catch {
      if (pageIdentityRef.current !== forIdentity) return;
      setChaptersError(true);
      chaptersErrorRef.current = true;
    }
  }, [slug]);

  const retryDocumentList = useCallback(async () => {
    const forIdentity = pageIdentityRef.current;
    try {
      const list = await fetchDocuments(slug);
      if (pageIdentityRef.current !== forIdentity) return;
      setDocuments(list);
      setDocumentsError(false);
    } catch {
      if (pageIdentityRef.current !== forIdentity) return;
      setDocumentsError(true);
    }
  }, [slug]);

  // Editor preferences (smart quotes). Typewriter centering is
  // always on (Maulana) — no toggle anywhere.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (raw) {
        const prefs = JSON.parse(raw) as { smartQuotes?: boolean };
        if (typeof prefs.smartQuotes === "boolean") {
          setSmartQuotes(prefs.smartQuotes);
        }
      }
    } catch {
      // Default stays on.
    }
    // Tags (<strong>/<em>/<u>) instead of styled spans; <p> blocks.
    try {
      document.execCommand("styleWithCSS", false, "false");
      document.execCommand("defaultParagraphSeparator", false, "p");
    } catch {
      // Older engines: serializer handles span styles too.
    }
  }, []);

  const savePrefs = useCallback((next: { smartQuotes: boolean }) => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(next));
    } catch {
      // Ignore.
    }
  }, []);

  // Writing comfort: loaded per author (device fallback before the
  // session resolves), saved on every change.
  useEffect(() => {
    try {
      setComfort(
        parseComfortSettings(localStorage.getItem(comfortStorageKey(userId))),
      );
    } catch {
      // Defaults stay.
    }
  }, [userId]);

  const updateComfort = useCallback(
    (patch: Partial<ComfortSettings>) => {
      const next = patchComfortSettings(comfortRef.current, patch);
      comfortRef.current = next;
      setComfort(next);
      try {
        localStorage.setItem(
          comfortStorageKey(userIdRef.current),
          serializeComfortSettings(next),
        );
      } catch {
        // Storage unavailable: settings still apply for this session.
      }
    },
    [],
  );

  // Split-view pin: remembered per author + novel. The sidebar list
  // is metadata-only, so a pinned document's body is fetched on pin
  // (and cached; the panel's refresh button re-fetches).
  useEffect(() => {
    try {
      setPin(parsePinSelection(localStorage.getItem(pinStorageKey(userId, slug))));
    } catch {
      setPin(null);
    }
  }, [userId, slug]);

  const choosePin = useCallback(
    (next: PinSelection | null) => {
      setPin(next);
      pinRef.current = next;
      setPinPickerOpen(false);
      try {
        if (next) {
          localStorage.setItem(pinStorageKey(userIdRef.current, slug), JSON.stringify(next));
        } else {
          localStorage.removeItem(pinStorageKey(userIdRef.current, slug));
        }
      } catch {
        // Ignore.
      }
      // Desktop shows the side panel immediately; on smaller screens
      // open the overlay so the choice is visible right away.
      if (next && window.innerWidth < 1024) setPinnedMobileOpen(true);
      if (!next) setPinnedMobileOpen(false);
    },
    [slug],
  );

  const loadPinnedDoc = useCallback(
    async (force = false) => {
      const current = pinRef.current;
      if (current?.kind !== "document") return;
      const id = current.documentId;
      const cached = pinnedDocCacheRef.current.get(id);
      if (cached && !force) {
        setPinnedDoc(cached);
        setPinState("ready");
        return;
      }
      setPinState("loading");
      try {
        const doc = await fetchDocument(slug, id);
        pinnedDocCacheRef.current.set(id, doc);
        // Ignore a late response if the pin changed meanwhile.
        if (pinRef.current?.kind === "document" && pinRef.current.documentId === id) {
          setPinnedDoc(doc);
          setPinState("ready");
        }
      } catch {
        if (pinRef.current?.kind === "document" && pinRef.current.documentId === id) {
          setPinState("error");
        }
      }
    },
    [slug],
  );

  useEffect(() => {
    if (pin?.kind === "document") {
      void loadPinnedDoc();
    } else {
      setPinnedDoc(null);
      setPinState("idle");
    }
  }, [pin, loadPinnedDoc]);

  // Drag the split panel's left edge (desktop); width persists via
  // comfort settings. Arrow keys on the separator do the same.
  const startSplitDrag = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      const startX = e.clientX;
      const startWidth = comfortRef.current.splitWidthPx;
      const onMove = (event: PointerEvent) => {
        updateComfort({
          splitWidthPx: startWidth - (event.clientX - startX),
        });
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [updateComfort],
  );

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    function onBeforeUnload(e: BeforeUnloadEvent) {
      if (dirtyRef.current) e.preventDefault();
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  // -------------------------------------------------------------------------
  // Save / publish
  // -------------------------------------------------------------------------

  const blockPublishForTitle = useCallback(() => {
    setRightPanel(null);
    setTitleError(true);
    setShakeKey((k) => k + 1);
    setSaveError(t.wrTitleRequired);
    setSaveStatus("error");
    titleInputRef.current?.focus();
  }, [t]);

  const clearQueuedSaveRetry = useCallback(() => {
    if (saveQueueTimerRef.current) {
      window.clearTimeout(saveQueueTimerRef.current);
      saveQueueTimerRef.current = null;
    }
    saveQueuedRef.current = false;
    saveQueueAttemptRef.current = 0;
  }, []);

  // Queue a transiently failed PATCH save for background retry
  // until it succeeds. Status stays honest meanwhile: "error"
  // with a message that says it is retrying automatically and the
  // text is safe in the local backup — never a silent "saved".
  const scheduleQueuedSaveRetry = useCallback(
    (
      forUserId: string | null,
      forIdentity: string,
      retryOpts?: { publish?: boolean; unpublish?: boolean; force?: boolean },
    ) => {
      if (saveQueueTimerRef.current) {
        window.clearTimeout(saveQueueTimerRef.current);
      }
      const attempt = saveQueueAttemptRef.current;
      saveQueueAttemptRef.current = attempt + 1;
      saveQueuedRef.current = true;
      setSaveStatus("error");
      setSaveError(
        s2(
          "saveQueuedRetry",
          "Belum tersimpan — koneksi ke server bermasalah. Mencoba lagi otomatis… teksmu aman di cadangan lokal.",
          "Not saved yet — connection to the server is having trouble. Retrying automatically… your text is safe in the local backup.",
        ),
      );
      saveQueueTimerRef.current = window.setTimeout(() => {
        saveQueueTimerRef.current = null;
        saveQueuedRef.current = false;
        if (
          mountedRef.current &&
          userIdRef.current === forUserId &&
          pageIdentityRef.current === forIdentity &&
          dirtyRef.current &&
          !conflictRef.current
        ) {
          void saveNowRef.current(retryOpts);
        }
      }, saveQueueDelayMs(attempt));
    },
    [s2],
  );

  // Connectivity returning flushes the queue immediately instead
  // of waiting out the backoff.
  useEffect(() => {
    const onOnline = () => {
      if (!saveQueuedRef.current || conflictRef.current) return;
      if (saveQueueTimerRef.current) {
        window.clearTimeout(saveQueueTimerRef.current);
        saveQueueTimerRef.current = null;
      }
      saveQueuedRef.current = false;
      if (dirtyRef.current) void saveNowRef.current();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, []);

  const doSave = useCallback(
    async (opts?: {
      publish?: boolean;
      unpublish?: boolean;
      manual?: boolean;
      force?: boolean;
      recovered?: boolean;
      saveAttempt?: number;
    }): Promise<boolean> => {
      if (loadState !== "ready") return false;
      if (!mountedRef.current) return false;
      // Unresolved autosave conflict: never retry blindly — the
      // author picks "load server" or "keep mine" (force) first.
      if (conflictRef.current && !opts?.force) return false;
      const saveUserId = userIdRef.current;
      const saveIdentity = pageIdentityRef.current;
      const stillCurrent = () =>
        mountedRef.current &&
        userIdRef.current === saveUserId &&
        pageIdentityRef.current === saveIdentity;
      const snap = snapshotRef.current;
      if (snap.pageKind === "blank") return false;
      // Halaman Tokoh: CRUD langsung ke bible API, tidak ada
      // body halaman yang diautosave.
      if (snap.pageKind === "characters") {
        dirtyRef.current = false;
        return true;
      }
      if (snap.pageKind === "document") {
        // Private document: same autosave rhythm, never publishable.
        if (!snap.documentId) return false;
        const rawDocBody = snap.structuredDoc
          ? serializeStructuredDoc(snap.structuredDoc)
          : serializeBody();
        const docBody = snap.structuredDoc
          ? rawDocBody
          : splitLongParagraphs(rawDocBody);
        const docTitle = snap.title.trim();
        setSaveStatus("saving");
        setSaveError(null);
        try {
          const savedDoc = await patchDocument(slug, snap.documentId, {
            kind: snap.documentKind,
            title: docTitle,
            body: docBody,
          });
          if (!stillCurrent()) return true;
          clearQueuedSaveRetry();
          setDocuments((prev) =>
            prev.map((d) =>
              d.id === savedDoc.id ? { ...savedDoc, body: "" } : d,
            ),
          );
          // Keep a pinned copy of this document fresh after edits.
          pinnedDocCacheRef.current.set(savedDoc.id, savedDoc);
          if (
            pinRef.current?.kind === "document" &&
            pinRef.current.documentId === savedDoc.id
          ) {
            setPinnedDoc(savedDoc);
            setPinState("ready");
          }
          setLastSavedAt(new Date());
          const nowSnap = snapshotRef.current;
          const currentBody = nowSnap.structuredDoc
            ? serializeStructuredDoc(nowSnap.structuredDoc)
            : serializeBody();
          if (currentBody === rawDocBody && nowSnap.title === snap.title) {
            dirtyRef.current = false;
            setSaveStatus("saved");
          } else {
            setSaveStatus("dirty");
            if (autosaveTimerRef.current)
              window.clearTimeout(autosaveTimerRef.current);
            autosaveTimerRef.current = window.setTimeout(() => {
              if (stillCurrent()) void saveNowRef.current();
            }, 1500);
          }
          return true;
        } catch (err) {
          // API briefly down while typing: retry the PATCH with
          // backoff before declaring an error — the text then
          // saves itself when the API returns, no manual retry.
          const attempt = opts?.saveAttempt ?? 0;
          if (stillCurrent() && shouldRetrySave(err, attempt, "patch")) {
            await sleep(saveRetryDelayMs(attempt));
            if (stillCurrent()) {
              return doSaveRef.current({
                ...opts,
                saveAttempt: attempt + 1,
              });
            }
            return false;
          }
          if (stillCurrent() && shouldQueueSaveRetry(err, "patch")) {
            scheduleQueuedSaveRetry(saveUserId, pageIdentityRef.current, opts);
          } else if (stillCurrent()) {
            setSaveStatus("error");
            setSaveError(t.wrSaveError);
          }
          return false;
        }
      }
      const number = Number.parseInt(snap.numberInput, 10);
      if (!Number.isInteger(number) || number < 1) {
        setSaveError(t.wrNumberInvalid);
        setSaveStatus("error");
        return false;
      }
      const cleanSnapTitle = stripChapterTitlePrefix(snap.title);
      const hasRealTitle =
        cleanSnapTitle.length > 0 && !PLACEHOLDER_TITLES.includes(cleanSnapTitle);
      // Autosave tidak menyentuh publikasi: flag warisan selalu
      // false, status terbit/terjadwal hidup di lapisan AKSPEN
      // (dialog Terbitkan Bab) dan tidak berubah oleh save.
      const wantPublish = false;
      const rawBody = serializeBody();
      const bodyToSave = splitLongParagraphs(rawBody);
      const currentNumber = chapterNumberRef.current;
      if (
        currentNumber === null &&
        countWords(rawBody) === 0 &&
        !hasRealTitle
      ) {
        // No draft row yet and literally nothing written (no title,
        // no body): nothing to save — settle back to idle instead of
        // sitting in "Belum tersimpan" forever. A title alone DOES
        // autosave (creates the draft), so work is never stranded.
        if (opts?.manual || opts?.publish) {
          setSaveError(t.wrNeedBody);
          setSaveStatus("error");
        } else {
          dirtyRef.current = false;
          setSaveStatus("idle");
          setSaveError(null);
        }
        return false;
      }
      if (
        currentNumber !== null &&
        !bodyToSave.trim() &&
        lastSavedRef.current?.body.trim()
      ) {
        // NEVER PATCH an empty body over an existing chapter with
        // content. This is the unmount/navigation serialize-"" bug
        // (and also blocks an accidental select-all-delete autosave
        // from silently wiping a published chapter). Keep the
        // local backup; surface an error instead of saving.
        writeBackup(saveUserId);
        if (stillCurrent()) {
          setSaveStatus("error");
          setSaveError(
            s2(
              "emptyBodyBlocked",
              "Isi bab kosong, jadi tidak disimpan — teks sebelumnya tetap aman di server dan cadangan lokal. Tulis isi bab dulu, atau pulihkan dari cadangan.",
              "The chapter body is empty, so it was not saved — the previous text stays safe on the server and in the local backup. Write the chapter body first, or restore from backup.",
            ),
          );
        }
        return false;
      }
      if (currentNumber === null && chaptersErrorRef.current) {
        // Chapter list unknown: creating now could collide with an
        // existing number. Retry the list load first (drawer).
        writeBackup(saveUserId);
        if (stillCurrent()) {
          setSaveStatus("error");
          setSaveError(
            s2(
              "chapterListUnknownSave",
              "Daftar bab belum berhasil dimuat, jadi bab baru belum bisa dibuat (nomornya belum pasti). Muat ulang daftar bab di panel daftar bab.",
              "The chapter list has not loaded, so a new chapter cannot be created yet (its number is uncertain). Reload the chapter list in the Chapters & Documents panel.",
            ),
          );
        }
        return false;
      }
      const titleToSave = hasRealTitle ? cleanSnapTitle : t.wrUntitled;
      const cleanLabel = snap.label.trim() || DEFAULT_CHAPTER_LABEL;
      setSaveStatus("saving");
      setSaveError(null);
      try {
        let saved: StudioChapterMeta;
        if (currentNumber === null) {
          const created = await createChapter(slug, {
            number,
            chapterLabel: cleanLabel,
            title: titleToSave,
            body: bodyToSave,
            isLocked: false,
            isPublished: false,
          });
          if (userIdRef.current !== saveUserId) return true;
          chapterNumberRef.current = created.number;
          chapterIdRef.current = created.id;
          baseUpdatedAtRef.current = created.updatedAt || null;
          setChapterNumber(created.number);
          loadedKeyRef.current = `${saveUserId}/${slug}/${created.number}`;
          pageIdentityRef.current = `${saveUserId ?? "anon"}:${slug}:${created.number}`;
          // Backup is NOT deleted here: the settings PATCH below
          // can still fail, and a failed save must keep the backup.
          if (mountedRef.current) {
            router.replace(localizedHref(`/studio/write/${slug}/${created.number}`));
          }
          // Persist settings the create contract may not carry.
          saved = await patchChapter(slug, created.number, {
            chapterLabel: cleanLabel,
            title: titleToSave,
            body: bodyToSave,
            isLocked: false,
            isPublished: wantPublish,
            authorNote: snap.settings.authorNote,
            wordTarget: snap.settings.wordTarget,
            scheduledAt: null,
            baseUpdatedAt: baseUpdatedAtRef.current ?? undefined,
          });
        } else {
          saved = await patchChapter(slug, currentNumber, {
            ...(number !== currentNumber ? { number } : {}),
            chapterLabel: cleanLabel,
            title: titleToSave,
            body: bodyToSave,
            isLocked: false,
            isPublished: wantPublish,
            authorNote: snap.settings.authorNote,
            wordTarget: snap.settings.wordTarget,
            scheduledAt: null,
            // Optimistic concurrency: stale base -> ChapterConflictError
            // instead of clobbering a newer edit. Force = author chose
            // "keep mine" in the conflict banner.
            baseUpdatedAt: opts?.force
              ? undefined
              : (baseUpdatedAtRef.current ?? undefined),
          });
          if (saved.number !== currentNumber && userIdRef.current === saveUserId) {
            chapterNumberRef.current = saved.number;
            setChapterNumber(saved.number);
            loadedKeyRef.current = `${saveUserId}/${slug}/${saved.number}`;
            pageIdentityRef.current = `${saveUserId ?? "anon"}:${slug}:${saved.number}`;
            if (mountedRef.current) {
              router.replace(localizedHref(`/studio/write/${slug}/${saved.number}`));
            }
          }
        }
        if (userIdRef.current !== saveUserId) return true;
        clearQueuedSaveRetry();
        chapterIdRef.current = saved.id;
        hasPendingEditRef.current = saved.hasPendingEdit;
        setHasPendingEdit(saved.hasPendingEdit);
        baseUpdatedAtRef.current = saved.updatedAt || baseUpdatedAtRef.current;
        lastSavedRef.current = { body: bodyToSave, title: titleToSave };
        if (opts?.force) {
          conflictRef.current = false;
          setConflict(null);
        }
        setChapters((prev) => {
          const rest = prev.filter(
            (c) => c.number !== currentNumber && c.number !== saved.number,
          );
          return [...rest, saved].sort(
            (a, b) => a.sortOrder - b.sortOrder || a.number - b.number,
          );
        });
        if (wantPublish !== snap.settings.isPublished) {
          setSettings((prev) => ({ ...prev, isPublished: wantPublish }));
        }
        setLastSavedAt(new Date());
        // Changed again while saving? Stay dirty and reschedule.
        const nowSnap = snapshotRef.current;
        const unchanged =
          serializeBody() === rawBody &&
          nowSnap.title === snap.title &&
          nowSnap.label === snap.label &&
          nowSnap.numberInput === snap.numberInput &&
          JSON.stringify(nowSnap.settings) ===
            JSON.stringify({ ...snap.settings, isPublished: wantPublish });
        if (unchanged) {
          dirtyRef.current = false;
          setSaveStatus("saved");
          // Successful save of exactly what's on screen: backup is
          // now redundant. (Empty-body saves never reach here for
          // existing chapters; failed saves keep their backup.)
          clearBackup(chapterNumberRef.current, saveUserId);
          clearBackup(null, saveUserId);
        } else {
          setSaveStatus("dirty");
          writeBackup(saveUserId);
          if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
          autosaveTimerRef.current = window.setTimeout(() => {
            if (mountedRef.current && userIdRef.current === saveUserId) {
              void saveNowRef.current();
            }
          }, 1500);
        }
        return true;
      } catch (err) {
        if (err instanceof ChapterConflictError && !opts?.recovered && currentNumber !== null) {
          // False conflict check: if the server copy is exactly our
          // own last save (or the body we just sent), nobody else
          // edited — adopt its updated_at and retry once instead of
          // banner + lost text.
          try {
            const server = await fetchStudioChapter(slug, currentNumber);
            const norm = (v: string) =>
              v.split("\n").map((l) => l.trim()).filter(Boolean).join("\n");
            const own =
              norm(server.body) === norm(bodyToSave) ||
              (lastSavedRef.current !== null &&
                norm(server.body) === norm(lastSavedRef.current.body));
            if (own && userIdRef.current === saveUserId) {
              baseUpdatedAtRef.current = server.updatedAt || null;
              lastSavedRef.current = { body: server.body, title: server.title };
              return doSaveRef.current({ ...opts, recovered: true });
            }
          } catch {
            // Fall through to the real conflict banner.
          }
        }
        if (err instanceof ChapterConflictError) {
          writeBackup(saveUserId);
          if (userIdRef.current !== saveUserId || !mountedRef.current) return false;
          conflictRef.current = true;
          setConflict({ serverUpdatedAt: err.serverUpdatedAt });
          setSaveStatus("error");
          setSaveError(
            s2(
              "conflictSaveError",
              "Bab ini berubah di tempat lain. Pilih versi yang dipakai di banner di atas editor.",
              "This chapter changed elsewhere. Pick which version to keep in the banner above the editor.",
            ),
          );
          return false;
        }
        // Transient failure on an EXISTING chapter's PATCH (API
        // died briefly mid-typing): back off and retry before
        // showing an error, so the text saves itself when the API
        // returns. Create-POST failures never replay (duplicate
        // risk); conflict/validation answers are definitive.
        const attempt = opts?.saveAttempt ?? 0;
        if (
          stillCurrent() &&
          shouldRetrySave(
            err,
            attempt,
            // chapterNumberRef covers create-succeeded-then-PATCH-
            // failed: the retry then PATCHes the created row.
            currentNumber !== null || chapterNumberRef.current !== null
              ? "patch"
              : "create",
          )
        ) {
          writeBackup(saveUserId);
          await sleep(saveRetryDelayMs(attempt));
          if (stillCurrent()) {
            return doSaveRef.current({ ...opts, saveAttempt: attempt + 1 });
          }
          return false;
        }
        // Failed save: backup is kept (and refreshed), never deleted.
        writeBackup(saveUserId);
        if (
          userIdRef.current === saveUserId &&
          mountedRef.current &&
          shouldQueueSaveRetry(
            err,
            currentNumber !== null || chapterNumberRef.current !== null
              ? "patch"
              : "create",
          )
        ) {
          // Inline retries exhausted but the failure is transient:
          // keep retrying in the background until it lands.
          scheduleQueuedSaveRetry(saveUserId, pageIdentityRef.current, opts);
        } else if (userIdRef.current === saveUserId && mountedRef.current) {
          setSaveStatus("error");
          setSaveError(
            err instanceof ApiError && err.code === "chapter_too_short"
              ? // Includes the server counts (640/700, -60): a live
                // chapter edited under the floor must say by how much.
                studioErrorMessage(t, err)
              : err instanceof ApiError && err.status === 409
                ? t.wrNumberConflict
                : t.wrSaveError,
          );
        }
        return false;
      }
    },
    [blockPublishForTitle, clearBackup, clearQueuedSaveRetry, loadState, router, localizedHref, s2, scheduleQueuedSaveRetry, serializeBody, slug, t, writeBackup],
  );

  doSaveRef.current = doSave;

  const saveNow = useCallback(
    async (opts?: {
      publish?: boolean;
      unpublish?: boolean;
      manual?: boolean;
      force?: boolean;
    }): Promise<boolean> => {
      if (saveInFlightRef.current) {
        const ok = await saveInFlightRef.current;
        if (!ok) return false;
        if (!dirtyRef.current && !opts?.publish && !opts?.unpublish) return true;
      }
      const promise = doSave(opts);
      saveInFlightRef.current = promise;
      try {
        return await promise;
      } finally {
        if (saveInFlightRef.current === promise) saveInFlightRef.current = null;
      }
    },
    [doSave],
  );
  saveNowRef.current = saveNow;

  // Flush pending edits before leaving this page. Loops because a
  // save can finish with newer edits still dirty; gives up (and
  // the caller stays put) when a save fails — conflict, empty
  // body, network — instead of navigating away from unsaved text.
  const flushSave = useCallback(async (): Promise<boolean> => {
    for (let attempt = 0; attempt < 3 && dirtyRef.current; attempt += 1) {
      const ok = await saveNow({ manual: true });
      if (!ok) return false;
    }
    return !dirtyRef.current;
  }, [saveNow]);

  const flushAndNavigate = useCallback(
    async (href: string, label: string): Promise<boolean> => {
      setNavPending(label);
      const ok = await flushSave();
      if (!ok) {
        setNavPending(null);
        setToolsNotice(t.wrSaveError);
        return false;
      }
      setSidebarOpen(false);
      setChapterMenu(null);
      router.push(localizedHref(href));
      return true;
    },
    [flushSave, router, localizedHref, t],
  );
  const flushAndNavigateRef = useRef(flushAndNavigate);
  flushAndNavigateRef.current = flushAndNavigate;

  // Replace the editor with the server's current chapter (conflict
  // "load server", version restore, find & replace sweep).
  const reloadCurrentChapter = useCallback(async (): Promise<boolean> => {
    const num = chapterNumberRef.current;
    if (num === null) return false;
    const forIdentity = pageIdentityRef.current;
    const forUserId = userIdRef.current;
    try {
      const chapter = await fetchStudioChapter(slug, num);
      if (
        pageIdentityRef.current !== forIdentity ||
        userIdRef.current !== forUserId ||
        !mountedRef.current
      ) {
        return false;
      }
      chapterIdRef.current = chapter.id;
      baseUpdatedAtRef.current = chapter.updatedAt || null;
      lastSavedRef.current = { body: chapter.body, title: chapter.title };
      const stripped = stripChapterTitlePrefix(chapter.title);
      setLabel(chapter.chapterLabel || DEFAULT_CHAPTER_LABEL);
      setNumberInput(String(chapter.number));
      setTitle(PLACEHOLDER_TITLES.includes(stripped) ? "" : stripped);
      setSettings({
        isLocked: false,
        isPublished: chapter.isPublished,
        scheduledAt: chapter.scheduledAt,
        authorNote: chapter.authorNote,
        wordTarget: chapter.wordTarget,
      });
      if (editorRef.current) {
        editorRef.current.innerHTML = bodyToHtml(chapter.body, lang);
      }
      lastBodyRef.current = { identity: forIdentity, body: chapter.body };
      historyRef.current.reset(chapter.body);
      setHistoryState({ canUndo: false, canRedo: false });
      dirtyRef.current = false;
      conflictRef.current = false;
      setConflict(null);
      setSaveStatus("saved");
      setSaveError(null);
      setLastSavedAt(new Date());
      // Explicit "load server" decision after a successful fetch:
      // the local backup is intentionally superseded.
      clearBackup(num, forUserId);
      setChapters((prev) =>
        prev.map((c) => (c.id === chapter.id ? { ...chapter } : c)),
      );
      updateStats();
      return true;
    } catch {
      if (pageIdentityRef.current === forIdentity && mountedRef.current) {
        setSaveStatus("error");
        setSaveError(t.wrSaveError);
      }
      return false;
    }
  }, [clearBackup, lang, slug, t, updateStats]);

  const resolveConflictKeepMine = useCallback(async () => {
    conflictRef.current = false;
    const ok = await saveNow({ manual: true, force: true });
    if (!ok) conflictRef.current = true;
  }, [saveNow]);

  // -------------------------------------------------------------------------
  // Studio tools wiring
  // -------------------------------------------------------------------------

  // Micro-helper settings persist per author (device fallback).
  useEffect(() => {
    try {
      const raw = localStorage.getItem(
        `novelovia:microHelpers:${userId ?? "device"}`,
      );
      if (raw) {
        const parsed = JSON.parse(raw) as {
          helpers?: unknown;
          hints?: boolean;
          nameSuggest?: boolean;
        };
        setMicroSettings(normalizeMicroHelperSettings(parsed.helpers));
        if (typeof parsed.hints === "boolean") setHintsEnabled(parsed.hints);
        if (typeof parsed.nameSuggest === "boolean") {
          setNameSuggestEnabled(parsed.nameSuggest);
        }
      }
    } catch {
      // Defaults stay.
    }
  }, [userId]);

  const persistMicro = useCallback(
    (next: {
      helpers: MicroHelperSettings;
      hints: boolean;
      nameSuggest: boolean;
    }) => {
      try {
        localStorage.setItem(
          `novelovia:microHelpers:${userIdRef.current ?? "device"}`,
          JSON.stringify(next),
        );
      } catch {
        // Session-only settings.
      }
    },
    [],
  );

  const updateMicroSetting = useCallback(
    (key: keyof MicroHelperSettings, value: boolean) => {
      setMicroSettings((prev) => {
        const next = { ...prev, [key]: value };
        microSettingsRef.current = next;
        persistMicro({
          helpers: next,
          hints: hintsEnabledRef.current,
          nameSuggest: nameSuggestEnabledRef.current,
        });
        return next;
      });
    },
    [persistMicro],
  );

  const loadVersions = useCallback(async () => {
    const chapterId = chapterIdRef.current;
    if (!chapterId) {
      setVersions([]);
      setVersionsError(
        s2(
          "versionsNeedSave",
          "Simpan bab ini dulu — riwayat versi muncul setelah bab tersimpan di server.",
          "Save this chapter first — version history appears once it exists on the server.",
        ),
      );
      return;
    }
    const forIdentity = pageIdentityRef.current;
    setVersionsLoading(true);
    setVersionsError(null);
    try {
      const rows = await fetchChapterVersions(slug, chapterId);
      if (pageIdentityRef.current !== forIdentity) return;
      setVersions(rows);
    } catch {
      if (pageIdentityRef.current !== forIdentity) return;
      setVersionsError(
        s2(
          "versionsLoadError",
          "Riwayat versi gagal dimuat (khusus penulis pemilik novel).",
          "Could not load version history (novel owner only).",
        ),
      );
    } finally {
      if (pageIdentityRef.current === forIdentity) setVersionsLoading(false);
    }
  }, [s2, slug]);

  const loadInsights = useCallback(async () => {
    const forIdentity = pageIdentityRef.current;
    setInsightsLoading(true);
    try {
      const characters = bibleEntriesRef.current.filter(
        (entry) => entry.kind === "character",
      );
      // Last appearance scans chapter bodies; cap the sweep so a huge
      // novel does not fire hundreds of requests at once.
      const metas = chapters.slice(-300);
      const bodies = await Promise.allSettled(
        metas.map((meta) => fetchStudioChapter(slug, meta.number)),
      );
      const chapterBodies = bodies.flatMap((result, i) =>
        result.status === "fulfilled"
          ? [
              {
                id: metas[i].id,
                number: metas[i].number,
                title: metas[i].title,
                body:
                  metas[i].number === chapterNumberRef.current
                    ? serializeBody()
                    : result.value.body,
              },
            ]
          : [],
      );
      let threads: UnresolvedThread[] = [];
      const structureMeta = documents.find((d) => d.kind === "structure");
      if (structureMeta) {
        try {
          const doc = await fetchDocument(slug, structureMeta.id);
          const parsed = parseStructuredDoc("structure", doc.body);
          if (parsed.format === "structure-v1") {
            threads = unresolvedPlotThreads(parsed.graph);
          }
        } catch {
          threads = [];
        }
      }
      if (pageIdentityRef.current !== forIdentity) return;
      setInsights({
        lastAppearances: characterLastAppearances(
          characters.map((entry) => ({ id: entry.id, name: entry.name })),
          chapterBodies,
        ),
        unresolvedThreads: threads,
      });
    } finally {
      if (pageIdentityRef.current === forIdentity) setInsightsLoading(false);
    }
  }, [chapters, documents, serializeBody, slug]);

  // Suggestion mode (editor/translator/author): save first so anchors
  // match the server body, then open the stabilo panel overlay.
  const openSuggestionMode = useCallback(async () => {
    const chapterId = chapterIdRef.current;
    if (!chapterId || pageKindRef.current !== "chapter") return;
    if (dirtyRef.current) {
      const ok = await saveNow({ manual: true });
      if (!ok) return;
    }
    setSuggestionMode({ chapterId, body: serializeBody() });
    setSidebarOpen(false);
  }, [saveNow, serializeBody]);

  const openToolsPanel = useCallback(
    (panel: RightPanel) => {
      setRightPanel(panel);
      setSidebarOpen(false);
      if (panel === "versions") void loadVersions();
      if (panel === "insights") void loadInsights();
    },
    [loadInsights, loadVersions],
  );

  const restoreVersion = useCallback(
    async (versionId: string) => {
      const chapterId = chapterIdRef.current;
      if (!chapterId) return;
      if (dirtyRef.current) {
        const ok = await saveNow({ manual: true });
        if (!ok) throw new Error("save_failed");
      }
      setRestoringVersionId(versionId);
      try {
        await restoreChapterVersion(slug, chapterId, versionId);
        await reloadCurrentChapter();
        await loadVersions();
        setToolsNotice(
          s2("versionRestored", "Versi dipulihkan.", "Version restored."),
        );
      } finally {
        setRestoringVersionId(null);
      }
    },
    [loadVersions, reloadCurrentChapter, s2, saveNow, slug],
  );

  const previewVersion = useCallback(
    async (versionId: string) => {
      const chapterId = chapterIdRef.current;
      if (!chapterId) return;
      try {
        const version = await fetchChapterVersion(slug, chapterId, versionId);
        setPreview({
          body: version.body ?? "",
          heading: version.title || headingPreview,
          authorNote: "",
        });
      } catch {
        setVersionsError(
          s2(
            "versionPreviewError",
            "Pratinjau versi gagal dimuat.",
            "Could not load the version preview.",
          ),
        );
      }
    },
    [headingPreview, s2, slug],
  );

  // Find & replace runs server-side, case-sensitive, whole novel.
  const [frError, setFrError] = useState<string | null>(null);
  const frSearchSeqRef = useRef(0);
  const searchFindReplace = useCallback(
    async (query: string) => {
      const seq = ++frSearchSeqRef.current;
      if (!query) {
        setFrCounts({});
        setFrError(null);
        return;
      }
      try {
        const result = await findReplaceInNovel(slug, {
          find: query,
          replace: "",
          dryRun: true,
        });
        if (seq !== frSearchSeqRef.current) return;
        setFrError(null);
        setFrCounts(
          Object.fromEntries(
            result.chapters.map((row) => [row.chapterId, row.matches]),
          ),
        );
      } catch {
        if (seq !== frSearchSeqRef.current) return;
        // Never present failed counts as "0 matches everywhere".
        setFrCounts({});
        setFrError(
          s2(
            "findReplaceCountError",
            "Jumlah kemunculan di bab lain gagal dihitung. Bab yang sedang dibuka tetap dihitung dari editor. Coba ketik ulang kata carinya.",
            "Match counts for other chapters failed to load. The open chapter is still counted from the editor. Retype the search term to retry.",
          ),
        );
      }
    },
    [s2, slug],
  );

  const applyFindReplace = useCallback(
    async (query: string, replacement: string) => {
      setFrBusy(true);
      try {
        if (dirtyRef.current) {
          const ok = await saveNow({ manual: true });
          if (!ok) throw new Error("save_failed");
        }
        const result = await findReplaceInNovel(slug, {
          find: query,
          replace: replacement,
          dryRun: false,
        });
        // result.chapters counts what was REPLACED, not what still
        // matches — recount with a dry run so the preview never
        // shows already-replaced hits as remaining matches.
        await searchFindReplace(query);
        const fresh = await fetchStudioChapters(slug).catch(() => null);
        if (fresh) setChapters(fresh);
        // The open chapter may have been rewritten by the sweep.
        await reloadCurrentChapter();
        setToolsNotice(
          s2(
            "findReplaceApplied",
            "{count} kemunculan diganti di seluruh novel.",
            "{count} occurrences replaced across the novel.",
            { count: result.totalMatches },
          ),
        );
      } finally {
        setFrBusy(false);
      }
    },
    [reloadCurrentChapter, s2, saveNow, searchFindReplace, slug],
  );

  const insertGeneratedCharacter = useCallback(
    async (name: GeneratedName) => {
      try {
        const saved = await createBibleEntry(slug, {
          kind: "character",
          name: name.full,
          summary: "",
          details: "",
        });
        setBibleEntries((prev) =>
          [...prev, saved].sort((a, b) => a.name.localeCompare(b.name)),
        );
        setToolsNotice(
          s2(
            "nameInserted",
            "{name} sekarang jadi Tokoh — panggil dengan @ di teks.",
            "{name} is now a character — mention them with @ in the text.",
            { name: saved.name },
          ),
        );
      } catch {
        setToolsNotice(
          s2(
            "nameInsertError",
            "Gagal menyimpan Tokoh. Coba lagi.",
            "Could not save the character. Try again.",
          ),
        );
      }
    },
    [s2, slug],
  );

  const applyChapterOrder = useCallback(
    async (ordered: StudioChapterMeta[]) => {
      const previous = chapters;
      const renumbered = ordered.map((chapter, i) => ({
        ...chapter,
        sortOrder: i + 1,
      }));
      setChapters(renumbered);
      try {
        await reorderChapters(
          slug,
          renumbered.map((chapter) => chapter.id),
        );
        setToolsNotice(
          s2("reorderDone", "Urutan bab disimpan.", "Chapter order saved."),
        );
      } catch {
        setChapters(previous);
        setToolsNotice(
          s2(
            "reorderError",
            "Urutan gagal disimpan (khusus penulis pemilik novel).",
            "Could not save the order (novel owner only).",
          ),
        );
      }
    },
    [chapters, s2, slug],
  );

  const moveChapterInList = useCallback(
    (chapterId: string, direction: -1 | 1) => {
      const index = chapters.findIndex((c) => c.id === chapterId);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= chapters.length) return;
      const ordered = [...chapters];
      const [moved] = ordered.splice(index, 1);
      ordered.splice(target, 0, moved);
      void applyChapterOrder(ordered);
    },
    [applyChapterOrder, chapters],
  );

  /* ---------- publikasi bab lapisan AKSPEN ----------
   * Status dimuat dari detail penulis (semua bab + flag per bab)
   * tiap editor terbuka; gagal muat = status tidak diketahui
   * (akspenPub null), badge disembunyikan, tombol tetap bisa
   * coba dan respons mutasi mengisi peta lagi. */
  useEffect(() => {
    if (loadState !== "ready" || !userId) return;
    let cancelled = false;
    void (async () => {
      try {
        const detail = await fetchAkspenNovelDetail(slug);
        if (cancelled) return;
        const map: AkspenPubMap = {};
        for (const chapter of detail.chapters) {
          map[chapter.number] = {
            published: chapter.published,
            scheduledAt: chapter.scheduledAt,
          };
        }
        setAkspenPub(map);
        setAkspenPublicationStatus(detail.novel.publicationStatus);
      } catch {
        if (!cancelled) {
          setAkspenPub(null);
          setAkspenPublicationStatus(null);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadState, slug, userId]);

  /** Gabung respons mutasi ke peta status. Daftar terbit/terjadwal
   *  dari backend otoritatif; fallback = keadaan bab target bila
   *  ia sekadar absen dari kedua daftar (jadikan draf/batal). */
  const applyPublishResult = useCallback(
    (
      result: AkspenPublishResult,
      fallbackNumber?: number,
      fallbackState?: AkspenChapterPubState,
    ) => {
      setAkspenPub((prev) => {
        const next: AkspenPubMap = { ...(prev ?? {}) };
        for (const number of result.publishedChapterNumbers) {
          next[number] = { published: true, scheduledAt: null };
        }
        for (const row of result.scheduledChapters) {
          next[row.number] = {
            published: false,
            scheduledAt: row.scheduledAt,
          };
        }
        if (fallbackNumber !== undefined && fallbackState) {
          const listed =
            result.publishedChapterNumbers.includes(fallbackNumber) ||
            result.scheduledChapters.some(
              (row) => row.number === fallbackNumber,
            );
          if (!listed) next[fallbackNumber] = fallbackState;
        }
        return next;
      });
      if (result.publicationStatus) {
        setAkspenPublicationStatus(result.publicationStatus);
      }
    },
    [],
  );

  const openPublishDialog = useCallback(
    (number: number, heading: string, active: boolean) => {
      const scheduledAt = akspenPub?.[number]?.scheduledAt;
      setScheduleInput(
        scheduledAt ? isoToWibLocal(scheduledAt) : defaultScheduleLocal(),
      );
      setPublishError(null);
      setChapterMenu(null);
      setPublishDialog({ number, heading, active });
    },
    [akspenPub],
  );

  type ChapterPublishAction =
    | "publish"
    | "unpublish"
    | "schedule"
    | "cancelSchedule";

  /** Satu pintu aksi terbit/draf/jadwal/batal untuk dialog dan
   *  menu ⋯. Bab aktif di-flush dulu supaya isi terbaru yang
   *  terbit; bab lain tidak menyentuh editor. */
  const performChapterPublishAction = useCallback(
    async (args: {
      number: number;
      active: boolean;
      action: ChapterPublishAction;
      scheduledAtIso?: string;
    }): Promise<
      | { ok: true; message: string }
      | { ok: false; message: string }
    > => {
      const { action } = args;
      let number = args.number;
      const fail = (id: string, en: string) => ({
        ok: false as const,
        message: lang === "id" ? id : en,
      });
      if (action === "publish" || action === "schedule") {
        if (action === "schedule") {
          const when = args.scheduledAtIso
            ? Date.parse(args.scheduledAtIso)
            : NaN;
          if (Number.isNaN(when) || when <= Date.now()) {
            return fail(
              "Pilih waktu jadwal yang masih di masa depan (WIB).",
              "Pick a schedule time that is still in the future (WIB).",
            );
          }
        }
        // Judul + isi wajib ada sebelum terbit/terjadwal.
        if (args.active) {
          const clean = stripChapterTitlePrefix(title);
          if (!clean || PLACEHOLDER_TITLES.includes(clean)) {
            setTitleError(true);
            return fail(
              "Judul bab belum diisi. Isi judul bab dulu, baru terbitkan.",
              "The chapter title is empty. Fill in the chapter title first, then publish.",
            );
          }
          if (countWords(serializeBody()) === 0) {
            return fail(
              "Isi bab masih kosong. Tulis isi bab dulu, baru terbitkan.",
              "The chapter body is still empty. Write the chapter first, then publish.",
            );
          }
        } else {
          const meta = chapters.find((c) => c.number === number);
          const clean = meta ? stripChapterTitlePrefix(meta.title) : "";
          if (!clean || PLACEHOLDER_TITLES.includes(clean)) {
            return fail(
              `Judul Bab ${number} belum diisi. Buka bab itu dan isi judulnya dulu, baru terbitkan.`,
              `Chapter ${number} has no title yet. Open it and fill in the title first, then publish.`,
            );
          }
          if (!meta || meta.wordCount === 0) {
            return fail(
              `Isi Bab ${number} masih kosong. Buka bab itu dan tulis isinya dulu, baru terbitkan.`,
              `Chapter ${number} is still empty. Open it and write the body first, then publish.`,
            );
          }
        }
        if (args.active) {
          // Isi terbaru yang terbit: flush autosave (bab baru
          // yang belum tersimpan dibuat dulu oleh save manual).
          const saved =
            chapterNumberRef.current === null
              ? await saveNow({ manual: true })
              : await flushSave();
          if (!saved || chapterNumberRef.current === null) {
            return fail(
              "Perubahan belum tersimpan, jadi bab belum diterbitkan. Simpan dulu, lalu coba lagi.",
              "Changes are not saved yet, so the chapter was not published. Save first, then try again.",
            );
          }
          number = chapterNumberRef.current;
        }
      }
      try {
        const result =
          action === "publish"
            ? await setAkspenNovelChapterPublished(slug, number, true)
            : action === "unpublish"
              ? await setAkspenNovelChapterPublished(slug, number, false)
              : action === "schedule"
                ? await scheduleAkspenNovelChapter(
                    slug,
                    number,
                    args.scheduledAtIso as string,
                  )
                : await cancelAkspenNovelChapterSchedule(slug, number);
        applyPublishResult(
          result,
          number,
          action === "publish"
            ? { published: true, scheduledAt: null }
            : action === "schedule"
              ? {
                  published: false,
                  scheduledAt: args.scheduledAtIso ?? null,
                }
              : { published: false, scheduledAt: null },
        );
        const message =
          action === "publish"
            ? lang === "id"
              ? `Bab ${number} terbit. Member AKSPEN RUSA sudah bisa membacanya.`
              : `Chapter ${number} is published. AKSPEN RUSA members can read it now.`
            : action === "unpublish"
              ? lang === "id"
                ? `Bab ${number} dijadikan draf. Member tidak bisa membacanya lagi.`
                : `Chapter ${number} moved to draft. Members can no longer read it.`
              : action === "schedule"
                ? lang === "id"
                  ? `Bab ${number} terjadwal terbit ${formatAkspenScheduleWib(args.scheduledAtIso, lang)}.`
                  : `Chapter ${number} scheduled for ${formatAkspenScheduleWib(args.scheduledAtIso, lang)}.`
                : lang === "id"
                  ? `Jadwal Bab ${number} dibatalkan. Bab kembali jadi draf.`
                  : `Schedule for chapter ${number} cancelled. It is a draft again.`;
        return { ok: true, message };
      } catch (err) {
        return { ok: false, message: studioErrorMessage(t, err) };
      }
    },
    [
      applyPublishResult,
      chapters,
      flushSave,
      lang,
      saveNow,
      serializeBody,
      slug,
      t,
      title,
    ],
  );

  // Pilih massal -> Jadikan Draf di lapisan AKSPEN (tarik terbit
  // sekaligus batalkan jadwal), satu per satu; respons tiap bab
  // memperbarui peta status.
  const runBulkAction = useCallback(
    async (action: ChapterBulkAction) => {
      if (action !== "draft") return;
      if (bulkSelected.length === 0 || bulkBusy) return;
      const targets = chapters.filter((c) => bulkSelected.includes(c.id));
      if (targets.length === 0) return;
      setBulkBusy(true);
      setChapterActionNotice(null);
      let done = 0;
      let failure: string | null = null;
      for (const chapter of targets) {
        try {
          const result = await setAkspenNovelChapterPublished(
            slug,
            chapter.number,
            false,
          );
          applyPublishResult(result, chapter.number, {
            published: false,
            scheduledAt: null,
          });
          done += 1;
        } catch (err) {
          failure = studioErrorMessage(t, err);
          break;
        }
      }
      setBulkBusy(false);
      if (failure) {
        setChapterActionNotice({
          kind: "error",
          message:
            done > 0
              ? `${done} bab dijadikan draf, sisanya gagal: ${failure}`
              : failure,
        });
        return;
      }
      setChapterActionNotice({
        kind: "ok",
        message: s2(
          "bulkDone",
          "{count} bab dijadikan draf.",
          "{count} chapters moved to draft.",
          { count: done },
        ),
      });
      setBulkSelected([]);
      setBulkMode(false);
    },
    [applyPublishResult, bulkBusy, bulkSelected, chapters, s2, slug, t],
  );

  // Menu ⋯ per bab: Terbitkan / Jadikan Draf / Batalkan Jadwal
  // langsung di lapisan AKSPEN; Jadwalkan… membuka dialog.
  const runChapterMenuAction = useCallback(
    async (
      action: "publish" | "unpublish" | "cancelSchedule",
      chapter: StudioChapterMeta,
    ) => {
      if (chapterMenuBusy) return;
      setChapterMenuBusy(true);
      setChapterActionNotice(null);
      const result = await performChapterPublishAction({
        number: chapter.number,
        active: chapter.number === chapterNumberRef.current,
        action,
      });
      setChapterMenuBusy(false);
      setChapterMenu(null);
      setChapterActionNotice({
        kind: result.ok ? "ok" : "error",
        message: result.message,
      });
    },
    [chapterMenuBusy, performChapterPublishAction],
  );

  const deleteChapterFromMenu = useCallback(
    async (chapter: StudioChapterMeta) => {
      if (chapterMenuBusy) return;
      const message = t.studioConfirmDeleteChapter
        .replace("{number}", String(chapter.number))
        .replace("{title}", chapter.title);
      if (!(await confirm(message, { destructive: true }))) return;
      setChapterMenuBusy(true);
      setChapterActionNotice(null);
      try {
        await deleteChapter(slug, chapter.number);
        clearBackup(chapter.number);
        if (chapter.number === chapterNumberRef.current) {
          dirtyRef.current = false;
          clearEditorTimers();
        }
        const remaining = chapters.filter((c) => c.id !== chapter.id);
        setChapters(remaining);
        setAkspenPub((prev) => {
          if (!prev || !(chapter.number in prev)) return prev;
          const next = { ...prev };
          delete next[chapter.number];
          return next;
        });
        setChapterMenu(null);
        setChapterActionNotice({
          kind: "ok",
          message: t.studioChapterDeleted,
        });
        if (chapter.number === chapterNumberRef.current) {
          const next = remaining[0];
          setSidebarOpen(false);
          router.push(
            localizedHref(
              next
                ? `/studio/write/${slug}/${next.number}`
                : `/studio/write/${slug}/new`,
            ),
          );
        }
      } catch (err) {
        // e.g. 409 chapter_has_unlocks: readers paid for this
        // chapter, backend refuses; show the clear reason.
        setChapterMenu(null);
        setChapterActionNotice({
          kind: "error",
          message: studioErrorMessage(t, err),
        });
      } finally {
        setChapterMenuBusy(false);
      }
    },
    [chapterMenuBusy, chapters, clearBackup, clearEditorTimers, router, localizedHref, slug, t],
  );

  const stockpile = chapterStockpile(
    chapters.map((chapter) => {
      const pub = akspenPub?.[chapter.number];
      return {
        scheduledAt: pub?.scheduledAt ?? null,
        isPublished: pub?.published ?? false,
      };
    }),
  );

  // Tombol kanan header + mode fokus + slash /terbit: buka
  // dialog Terbitkan Bab untuk bab aktif.
  const publishToggle = useCallback(() => {
    if (pageKindRef.current !== "chapter") return;
    openPublishDialog(activePubNumber ?? displayNumber, headingPreview, true);
  }, [activePubNumber, displayNumber, headingPreview, openPublishDialog]);

  // Banner perubahan tersimpan: simpan saja. Bab yang sudah
  // terbit di lapisan AKSPEN langsung terlihat pembaca begitu
  // tersimpan, jadi tidak ada janji "draf perubahan".
  const publishChanges = useCallback(async () => {
    if (pendingBusy) return;
    setPendingBusy(true);
    try {
      const saved = await saveNow({ manual: true });
      if (saved) {
        hasPendingEditRef.current = false;
        setHasPendingEdit(false);
        setChapterActionNotice({
          kind: "ok",
          message: s2(
            "pendingSaved",
            "Perubahan tersimpan.",
            "Changes saved.",
          ),
        });
      }
    } finally {
      setPendingBusy(false);
    }
  }, [pendingBusy, s2, saveNow]);

  // Buang Perubahan (000082): drop the pending draft and reload
  // the live version into the editor.
  const discardChanges = useCallback(async () => {
    const number = chapterNumberRef.current;
    if (number === null || pendingBusy) return;
    const ok = await confirm(
      s2(
        "pendingDiscardConfirm",
        "Buang perubahan terakhir? Editor akan kembali ke versi tersimpan sebelumnya di akunmu.",
        "Discard the latest changes? The editor will return to the previously saved version in your account.",
      ),
      { destructive: true },
    );
    if (!ok) return;
    setPendingBusy(true);
    try {
      await discardPendingEdit(slug, number);
      clearBackup(number);
      dirtyRef.current = false;
      window.location.reload();
    } catch (err) {
      setPendingBusy(false);
      setChapterActionNotice({
        kind: "error",
        message: studioErrorMessage(t, err),
      });
    }
  }, [clearBackup, confirm, pendingBusy, s2, slug]);

  const openBibleForm = useCallback(
    (preset?: { kind?: BibleKind; name?: string; entry?: BibleEntry }) => {
      setBibleFormError(null);
      if (preset?.entry) {
        setBibleForm({
          id: preset.entry.id,
          kind: preset.entry.kind,
          name: preset.entry.name,
          summary: preset.entry.summary,
          details: preset.entry.details,
        });
      } else {
        setBibleForm({
          id: null,
          kind: preset?.kind ?? "character",
          name: preset?.name ?? "",
          summary: "",
          details: "",
        });
      }
      setRightPanel("bible");
    },
    [],
  );

  const goToPage = useCallback(
    async (target: number | "new" | string) => {
      const current = chapterNumberRef.current;
      if (typeof target === "number" && target === current && pageKindRef.current === "chapter") {
        setSidebarOpen(false);
        return;
      }
      if (
        typeof target === "string" &&
        target === `doc-${documentIdRef.current}` &&
        pageKindRef.current === "document"
      ) {
        setSidebarOpen(false);
        return;
      }
      if (target === "tokoh" && pageKindRef.current === "characters") {
        setSidebarOpen(false);
        return;
      }
      if (target === "new" && pageKindRef.current === "blank") {
        setSidebarOpen(false);
        setPickerOverlay(false);
        setPickerOpen(true);
        return;
      }
      if (target === "new" && chapterParam === "new") {
        // Already on /new (unsaved chapter): pushing the same route
        // is a no-op and the picker never appeared (P0-4). Open the
        // type picker as an overlay over the current draft instead.
        setSidebarOpen(false);
        setPickerOverlay(true);
        setPickerError(null);
        setPickerOpen(true);
        return;
      }
      setNavPending(
        target === "new"
          ? t.wrNewPageTitle
          : target === "tokoh"
            ? t.wrBibleKindCharacter
            : typeof target === "number"
              ? `${label} ${target}`
              : t.wrDocuments,
      );
      const ok = await flushSave();
      if (!ok) {
        // Stay, but say why visibly (drawer notice + save status)
        // instead of "+ Tambah"/chapter click doing nothing.
        setNavPending(null);
        setToolsNotice(t.wrSaveError);
        return;
      }
      setSidebarOpen(false);
      setChapterMenu(null);
      router.push(localizedHref(`/studio/write/${slug}/${target}`));
    },
    [chapterParam, flushSave, label, router, localizedHref, slug, t],
  );

  // Drawer "+ Tambah": open the page-type popup immediately as an
  // overlay (Bab/Outline/Struktur Konflik/Catatan/Tokoh). It must
  // not depend on navigating to /new first — that navigation is a
  // no-op when already there and silently blocked when a dirty save
  // failed, which read as "button does nothing" (P0-4).
  const openNewPagePicker = useCallback(() => {
    setSidebarOpen(false);
    setPickerError(null);
    setPickerOverlay(pageKindRef.current !== "blank");
    setPickerOpen(true);
  }, []);

  const goToChapter = useCallback(
    (target: number | "new") => goToPage(target),
    [goToPage],
  );

  // Novel switch (quick-jump, top-bar select, drawer select):
  // always flush first; a failed save keeps the author here.
  const goToNovel = useCallback(
    async (novel: StudioNovel) => {
      if (novel.slug === slug) return;
      setNavPending(novel.title);
      const ok = await flushSave();
      if (!ok) {
        setNavPending(null);
        setToolsNotice(t.wrSaveError);
        return;
      }
      setSidebarOpen(false);
      setChapterMenu(null);
      router.push(
        localizedHref(
          `/studio/write/${novel.slug}/${novel.latestChapterNumber ?? "new"}`,
        ),
      );
    },
    [flushSave, router, localizedHref, slug, t],
  );

  // "+ Tambah": immediately a new blank page; the popup asks what it
  // becomes (Bab / Outline / Struktur Konflik / Catatan / Tokoh).
  // Kata/Istilah deliberately absent — managed in Tokoh & Kata panel.
  const chooseNewPage = useCallback(
    async (choice: "chapter" | DocumentKind | "character") => {
      if (pickerBusy) return;
      if (choice === "chapter") {
        if (pickerOverlay && chapterParam !== "new") {
          // From an existing chapter/document: save, then open the
          // blank chapter page with the choice already made.
          setPickerBusy(true);
          setPickerError(null);
          try {
            if (dirtyRef.current) {
              const ok = await saveNow({ manual: true });
              if (!ok) {
                setPickerError(t.wrSaveError);
                return;
              }
            }
            pendingNewChapterRef.current = true;
            setPickerOpen(false);
            setPickerOverlay(false);
            setNavPending(t.wrNewPageTitle);
            router.push(localizedHref(`/studio/write/${slug}/new`));
          } finally {
            setPickerBusy(false);
          }
          return;
        }
        setStructuredDoc(null);
        structuredDocRef.current = null;
        setPickerOpen(false);
        setPickerOverlay(false);
        setPageKind("chapter");
        pageKindRef.current = "chapter";
        window.setTimeout(() => titleInputRef.current?.focus(), 50);
        return;
      }
      if (choice === "outline") {
        // Guided setup first; blank outline stays one tap away
        // inside the wizard (Maulana: fill needs, outline auto-fills).
        setPickerOpen(false);
        setWizardOpen(true);
        return;
      }
      if (choice === "character") {
        // Tokoh = halaman daftar tokoh per karya (Rizieq,
        // 2026-12-29), bukan form satu tokoh lagi. Simpan
        // halaman sekarang dulu, lalu buka halaman Tokoh;
        // datanya entri Tokoh & Kata kind character yang sama.
        if (chapterParam === "tokoh") {
          setPickerOpen(false);
          setPickerOverlay(false);
          return;
        }
        setPickerBusy(true);
        setPickerError(null);
        try {
          if (dirtyRef.current) {
            const ok = await saveNow({ manual: true });
            if (!ok) {
              setPickerError(t.wrSaveError);
              return;
            }
          }
          setPickerOpen(false);
          setPickerOverlay(false);
          setNavPending(t.wrBibleKindCharacter);
          router.push(localizedHref(`/studio/write/${slug}/tokoh`));
        } finally {
          setPickerBusy(false);
        }
        return;
      }
      setPickerBusy(true);
      setPickerError(null);
      if (pickerOverlay && dirtyRef.current) {
        const ok = await saveNow({ manual: true });
        if (!ok) {
          setPickerBusy(false);
          setPickerError(
            conflictRef.current
              ? s2(
                  "docCreateBlockedConflict",
                  "Bab saat ini belum tersimpan karena konflik versi. Selesaikan banner konflik di editor dulu, lalu buat dokumen lagi — teksmu aman di cadangan lokal.",
                  "The current chapter is unsaved due to a version conflict. Resolve the conflict banner in the editor first, then create the document again — your text is safe in the local backup.",
                )
              : t.wrSaveError,
          );
          return;
        }
      }
      try {
        // Outline goes through the guided wizard above; here
        // Struktur Konflik (starter graph), Worldbuilding
        // (tab kosong), and Catatan (free text).
        const template =
          choice === "structure"
            ? {
                format: "structure-v1" as const,
                graph: starterGraph({
                  conflict: t.wrGraphStarterConflict,
                  clue: t.wrGraphStarterClue,
                  revelation: t.wrGraphStarterRevelation,
                }),
              }
            : choice === "worldbuilding"
              ? templateForKind("worldbuilding")
              : null;
        const doc = await createDocument(slug, {
          kind: choice,
          title: documentKindLabel(t, choice),
          body: template ? serializeStructuredDoc(template) : "",
        });
        setStructuredDoc(template);
        structuredDocRef.current = template;
        setDocuments((prev) => [{ ...doc, body: "" }, ...prev]);
        setPageKind("document");
        pageKindRef.current = "document";
        setDocumentId(doc.id);
        documentIdRef.current = doc.id;
        setDocumentKind(doc.kind);
        documentKindRef.current = doc.kind;
        setTitle(doc.title);
        setPickerOpen(false);
        setPickerOverlay(false);
        loadedKeyRef.current = `${userIdRef.current}/${slug}/doc-${doc.id}`;
      pageIdentityRef.current = `${userIdRef.current ?? "anon"}:${slug}:doc-${doc.id}`;
        router.replace(localizedHref(`/studio/write/${slug}/doc-${doc.id}`));
        window.setTimeout(() => titleInputRef.current?.focus(), 50);
      } catch (err) {
        // Surface the real reason (validation/auth/network), not a
        // generic failure the author cannot act on.
        const detail = studioErrorMessage(t, err);
        setPickerError(
          detail && detail !== t.errGeneric
            ? `${t.wrDocCreateError} ${detail}`
            : t.wrDocCreateError,
        );
      } finally {
        setPickerBusy(false);
      }
    },
    [chapterParam, openBibleForm, pickerBusy, pickerOverlay, router, localizedHref, s2, saveNow, slug, t],
  );

  // Sources for outline auto-fill: novel metadata + Tokoh/Kata +
  // Struktur Konflik graph (fetched fresh so re-sync sees latest).
  const outlineSources = useCallback(
    async (wizard?: WizardAnswers): Promise<OutlineSources> => {
      const novel = myNovels.find((n) => n.slug === slug);
      let graph: ConflictGraph | null = null;
      const structureMeta = documents.find((d) => d.kind === "structure");
      if (structureMeta) {
        try {
          const structureDoc = await fetchDocument(slug, structureMeta.id);
          const parsed = parseStructuredDoc("structure", structureDoc.body);
          if (parsed.format === "structure-v1") graph = parsed.graph;
        } catch {
          graph = null;
        }
      }
      return {
        novel: novel
          ? { title: novel.title, genre: novel.genre, synopsis: novel.synopsis }
          : undefined,
        characters: bibleEntries
          .filter((e) => e.kind === "character")
          .map((e) => ({ name: e.name, summary: e.summary, details: e.details })),
        terms: bibleEntries
          .filter((e) => e.kind === "term")
          .map((e) => ({ name: e.name })),
        graph,
        wizard,
      };
    },
    [bibleEntries, documents, myNovels, slug],
  );

  const finishWizard = useCallback(
    async (answers: WizardAnswers) => {
      if (pickerBusy) return;
      setPickerBusy(true);
      setPickerError(null);
      try {
        // 1) Tokoh from the wizard become Tokoh entries (@-mentionable).
        const known = new Set(
          bibleEntries
            .filter((e) => e.kind === "character")
            .map((e) => e.name.trim().toLowerCase()),
        );
        for (const character of answers.characters) {
          if (known.has(character.name.trim().toLowerCase())) continue;
          const saved = await createBibleEntry(slug, {
            kind: "character",
            name: character.name,
            summary: character.want,
            details: character.arc,
          });
          setBibleEntries((prev) => [...prev, saved]);
        }
        // 2) Conflict nodes join (or create) the Struktur Konflik graph.
        let graph: ConflictGraph | null = null;
        if (answers.nodes.length > 0) {
          const structureMeta = documents.find((d) => d.kind === "structure");
          let existing: ConflictGraph = { nodes: [], edges: [] };
          if (structureMeta) {
            const structureDoc = await fetchDocument(slug, structureMeta.id);
            const parsed = parseStructuredDoc("structure", structureDoc.body);
            if (parsed.format === "structure-v1") existing = parsed.graph;
          }
          const fresh = answers.nodes.map((node, i) =>
            emptyGraphNode(node.type, 40 + i * 266, 320, node.title),
          );
          const chain = fresh.slice(1).map((node, i) => ({
            id: graphId("e"),
            from: fresh[i].id,
            to: node.id,
            label: "leads" as const,
          }));
          graph = {
            nodes: autoLayoutGraph({
              nodes: [...existing.nodes, ...fresh],
              edges: [...existing.edges, ...chain],
            }),
            edges: [...existing.edges, ...chain],
          };
          const body = serializeStructuredDoc({
            format: "structure-v1",
            graph,
          });
          if (structureMeta) {
            await patchDocument(slug, structureMeta.id, { body });
          } else {
            const created = await createDocument(slug, {
              kind: "structure",
              title: documentKindLabel(t, "structure"),
              body,
            });
            setDocuments((prev) => [{ ...created, body: "" }, ...prev]);
          }
        }
        // 3) Outline auto-fills from everything; merge if already open.
        const sources = await outlineSources(answers);
        if (graph) sources.graph = graph;
        const current = structuredDocRef.current;
        if (
          pageKindRef.current === "document" &&
          documentKindRef.current === "outline" &&
          current?.format === "outline-v1"
        ) {
          const merged = autofillOutline(current, sources);
          setStructuredDoc(merged);
          structuredDocRef.current = merged;
          setWizardOpen(false);
          setPickerOverlay(false);
          markDirty();
          return;
        }
        const template = templateForKind("outline");
        if (template.format !== "outline-v1") return;
        const filled = autofillOutline(template, sources);
        const doc = await createDocument(slug, {
          kind: "outline",
          title: documentKindLabel(t, "outline"),
          body: serializeStructuredDoc(filled),
        });
        setStructuredDoc(filled);
        structuredDocRef.current = filled;
        setDocuments((prev) => [{ ...doc, body: "" }, ...prev]);
        setPageKind("document");
        pageKindRef.current = "document";
        setDocumentId(doc.id);
        documentIdRef.current = doc.id;
        setDocumentKind("outline");
        documentKindRef.current = "outline";
        setTitle(doc.title);
        setWizardOpen(false);
        setPickerOverlay(false);
        loadedKeyRef.current = `${userIdRef.current}/${slug}/doc-${doc.id}`;
        pageIdentityRef.current = `${userIdRef.current ?? "anon"}:${slug}:doc-${doc.id}`;
        router.replace(localizedHref(`/studio/write/${slug}/doc-${doc.id}`));
      } catch {
        setPickerError(t.wrDocCreateError);
      } finally {
        setPickerBusy(false);
      }
    },
    [bibleEntries, documents, markDirty, outlineSources, pickerBusy, router, localizedHref, slug, t],
  );

  const directOutline = useCallback(async () => {
    if (pickerBusy) return;
    setPickerBusy(true);
    setPickerError(null);
    try {
      const template = templateForKind("outline");
      const doc = await createDocument(slug, {
        kind: "outline",
        title: documentKindLabel(t, "outline"),
        body: serializeStructuredDoc(template),
      });
      setStructuredDoc(template);
      structuredDocRef.current = template;
      setDocuments((prev) => [{ ...doc, body: "" }, ...prev]);
      setPageKind("document");
      pageKindRef.current = "document";
      setDocumentId(doc.id);
      documentIdRef.current = doc.id;
      setDocumentKind("outline");
      documentKindRef.current = "outline";
      setTitle(doc.title);
      setWizardOpen(false);
      loadedKeyRef.current = `${userIdRef.current}/${slug}/doc-${doc.id}`;
        pageIdentityRef.current = `${userIdRef.current ?? "anon"}:${slug}:doc-${doc.id}`;
      router.replace(localizedHref(`/studio/write/${slug}/doc-${doc.id}`));
    } catch {
      setPickerError(t.wrDocCreateError);
    } finally {
      setPickerBusy(false);
    }
  }, [pickerBusy, router, localizedHref, slug, t]);

  const resyncOutline = useCallback(async () => {
    const current = structuredDocRef.current;
    if (!current || current.format !== "outline-v1") return;
    const merged = autofillOutline(current, await outlineSources());
    setStructuredDoc(merged);
    structuredDocRef.current = merged;
    markDirty();
  }, [markDirty, outlineSources]);

  const cancelNewPage = useCallback(() => {
    setPickerOpen(false);
    if (pickerOverlay) {
      // Opened over an existing page: Batal returns to the editor.
      setPickerOverlay(false);
      return;
    }
    if (chapters.length > 0) {
      const latest = [...chapters].sort((a, b) => b.number - a.number)[0];
      void goToPage(latest.number);
    } else {
      // Nothing to go back to: the blank page becomes a chapter draft.
      setPageKind("chapter");
      pageKindRef.current = "chapter";
    }
  }, [chapters, goToPage, pickerOverlay]);

  const removeCurrentDocument = useCallback(async () => {
    const id = documentIdRef.current;
    if (!id) return;
    const name = title.trim() || documentKindLabel(t, documentKindRef.current);
    if (!(await confirm(t.wrDocDeleteConfirm.replace("{title}", name), { destructive: true }))) return;
    try {
      await deleteDocument(slug, id);
      setDocuments((prev) => prev.filter((d) => d.id !== id));
      dirtyRef.current = false;
      if (chapters.length > 0) {
        const latest = [...chapters].sort((a, b) => b.number - a.number)[0];
        router.replace(localizedHref(`/studio/write/${slug}/${latest.number}`));
      } else {
        router.replace(localizedHref(`/studio/write/${slug}/new`));
      }
    } catch {
      setSaveStatus("error");
      setSaveError(t.wrSaveError);
    }
  }, [chapters, router, localizedHref, slug, t, title]);

  const applyRestore = useCallback(() => {
    if (!restoreBackup) return;
    setLabel(restoreBackup.label || DEFAULT_CHAPTER_LABEL);
    setNumberInput(String(restoreBackup.number || displayNumber));
    setTitle(stripChapterTitlePrefix(restoreBackup.title ?? ""));
    setSettings({ ...DEFAULT_SETTINGS, ...restoreBackup.settings });
    if (editorRef.current) {
      editorRef.current.innerHTML = bodyToHtml(restoreBackup.body, lang);
    }
    setRestoreBackup(null);
    setDraftDecision(null);
    updateStats();
    markDirty();
  }, [displayNumber, markDirty, restoreBackup, updateStats]);

  const discardRestore = useCallback(() => {
    // Explicit user decision to discard this account's backup.
    clearBackup(chapterNumberRef.current);
    setRestoreBackup(null);
    setDraftDecision(null);
  }, [clearBackup]);

  // -------------------------------------------------------------------------
  // Editor DOM helpers
  // -------------------------------------------------------------------------

  const focusEditor = useCallback(() => {
    editorRef.current?.focus();
  }, []);

  const currentBlock = useCallback((): HTMLElement | null => {
    const editor = editorRef.current;
    const sel = window.getSelection();
    if (!editor || !sel?.anchorNode) return null;
    let node: Node | null = sel.anchorNode;
    if (node === editor) {
      const child = editor.childNodes[Math.min(sel.anchorOffset, editor.childNodes.length - 1)];
      return child instanceof HTMLElement ? child : null;
    }
    while (node && node.parentNode !== editor) node = node.parentNode;
    return node instanceof HTMLElement ? node : null;
  }, []);

  const caretOffsetInBlock = useCallback((block: HTMLElement): number => {
    const sel = window.getSelection();
    if (!sel?.rangeCount) return 0;
    const range = sel.getRangeAt(0).cloneRange();
    range.selectNodeContents(block);
    range.setEnd(sel.anchorNode as Node, sel.anchorOffset);
    return range.toString().length;
  }, []);

  const placeCaret = useCallback((block: HTMLElement, offset: number) => {
    const sel = window.getSelection();
    if (!sel) return;
    const range = document.createRange();
    let remaining = offset;
    let placed = false;
    const walk = (node: Node): boolean => {
      if (node.nodeType === 3) {
        const len = node.textContent?.length ?? 0;
        if (remaining <= len) {
          range.setStart(node, remaining);
          return true;
        }
        remaining -= len;
        return false;
      }
      if (node instanceof HTMLElement && node.dataset.bibleId) {
        const len = node.textContent?.length ?? 0;
        if (remaining <= len) {
          range.setStartAfter(node);
          return true;
        }
        remaining -= len;
        return false;
      }
      for (const child of Array.from(node.childNodes)) {
        if (walk(child)) return true;
      }
      return false;
    };
    placed = walk(block);
    if (!placed) {
      range.selectNodeContents(block);
      range.collapse(false);
    } else {
      range.collapse(true);
    }
    sel.removeAllRanges();
    sel.addRange(range);
    editorRef.current?.focus();
  }, []);

  // Resume exactly where the author left: caret (block + offset) and
  // scroll, per author + novel + page (lib/resumePosition.ts). Saved
  // throttled on selection/scroll, flushed on pagehide; restored
  // once per page after load. Structured docs keep scroll only.
  const resumePageKey = useCallback((): string | null => {
    if (pageKindRef.current === "chapter" && chapterNumberRef.current !== null) {
      return String(chapterNumberRef.current);
    }
    if (pageKindRef.current === "document" && documentIdRef.current) {
      return `doc-${documentIdRef.current}`;
    }
    return null;
  }, []);

  const saveResumeNow = useCallback(() => {
    const pageKey = resumePageKey();
    if (!pageKey) return;
    const key = resumeStorageKey(userIdRef.current, slug, pageKey);
    const editor = editorRef.current;
    const block = editor ? currentBlock() : null;
    let blockIndex = 0;
    let caretOffset = 0;
    let hasCaret = false;
    if (editor && block) {
      blockIndex = Math.max(0, Array.from(editor.children).indexOf(block));
      caretOffset = caretOffsetInBlock(block);
      hasCaret = true;
    } else if (lastResumeRef.current?.key === key) {
      // Scroll-only save (title focused, structured doc): keep the
      // last known caret instead of resetting it to the top.
      ({ blockIndex, caretOffset, hasCaret } = lastResumeRef.current.position);
    }
    const position: ResumePosition = {
      blockIndex,
      caretOffset,
      scrollTop: scrollRef.current?.scrollTop ?? 0,
      hasCaret,
      updatedAt: Date.now(),
    };
    if (
      lastResumeRef.current?.key === key &&
      sameResumePosition(lastResumeRef.current.position, position)
    ) {
      return;
    }
    lastResumeRef.current = { key, position };
    try {
      localStorage.setItem(key, serializeResumePosition(position));
    } catch {
      // Storage unavailable: resume just won't persist.
    }
  }, [caretOffsetInBlock, currentBlock, resumePageKey, slug]);

  const scheduleResumeSave = useCallback(() => {
    if (resumeTimerRef.current) return;
    const identity = pageIdentityRef.current;
    resumeTimerRef.current = window.setTimeout(() => {
      resumeTimerRef.current = null;
      if (mountedRef.current && pageIdentityRef.current === identity) {
        saveResumeNow();
      }
    }, 350);
  }, [saveResumeNow]);

  useEffect(() => {
    const flush = () => saveResumeNow();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") saveResumeNow();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibility);
      if (resumeTimerRef.current) window.clearTimeout(resumeTimerRef.current);
      saveResumeNow();
    };
  }, [saveResumeNow]);

  // NOTE: no resume scroll/caret restore on open — the editor opens
  // at the title (scroll top) with typewriter paused until typing.
  // Resume positions are still recorded above for last-read use.

  // Bring the caret back into the editor before any toolbar command.
  // Block commands used to silently no-op when the selection was
  // outside the editor (title field focused, editor never focused,
  // tap after blur) while inline exec() restored it — that is why
  // only bold/italic/underline appeared to work. Every command now
  // goes through here first. Returns true when a caret is in place.
  const restoreSelection = useCallback((): boolean => {
    const editor = editorRef.current;
    if (!editor) return false;
    editor.focus();
    const sel = window.getSelection();
    if (sel?.anchorNode && editor.contains(sel.anchorNode)) return true;
    const saved = savedRangeRef.current;
    if (saved && editor.contains(saved.startContainer)) {
      sel?.removeAllRanges();
      sel?.addRange(saved.cloneRange());
      return true;
    }
    const last = editor.lastElementChild;
    if (last instanceof HTMLElement && last.dataset.kind !== "divider") {
      placeCaret(last, (last.textContent ?? "").length);
      return true;
    }
    const p = document.createElement("p");
    p.dataset.kind = "paragraph";
    p.innerHTML = "<br>";
    editor.appendChild(p);
    placeCaret(p, 0);
    return true;
  }, [placeCaret]);

  // Current block, restoring the selection first; never null while
  // the editor exists, so toolbar commands always have a target.
  const ensureBlock = useCallback((): HTMLElement | null => {
    restoreSelection();
    const block = currentBlock();
    if (block) return block;
    const editor = editorRef.current;
    if (!editor) return null;
    const last = editor.lastElementChild;
    if (last instanceof HTMLElement) return last;
    const p = document.createElement("p");
    p.dataset.kind = "paragraph";
    p.innerHTML = "<br>";
    editor.appendChild(p);
    placeCaret(p, 0);
    return p;
  }, [currentBlock, placeCaret, restoreSelection]);

  // Escape paragraphs around boxes/dividers (lib/editorEscape.ts,
  // Rizieq 2026-12-18): a box at the edge or two boxes side by side
  // left nowhere to click for normal narration — the caret stayed
  // trapped inside the box. Empty paragraphs in those slots are
  // editor-only; the serializer drops them while they stay empty,
  // so the stored body never accumulates blank lines.
  const makeEscapeParagraph = useCallback((): HTMLElement => {
    const p = document.createElement("p");
    p.dataset.kind = "paragraph";
    p.innerHTML = "<br>";
    return p;
  }, []);

  const ensureEscapeAround = useCallback(
    (block: HTMLElement) => {
      const prev = block.previousElementSibling;
      if (!(prev instanceof HTMLElement) || isEscapeBlockKind(prev.dataset.kind)) {
        block.before(makeEscapeParagraph());
      }
      const next = block.nextElementSibling;
      if (!(next instanceof HTMLElement) || isEscapeBlockKind(next.dataset.kind)) {
        block.after(makeEscapeParagraph());
      }
    },
    [makeEscapeParagraph],
  );

  /** Paragraph right after a box, created when missing; caret in it. */
  const exitBoxToParagraph = useCallback(
    (box: HTMLElement) => {
      let next = box.nextElementSibling;
      if (!(next instanceof HTMLElement) || isEscapeBlockKind(next.dataset.kind)) {
        next = makeEscapeParagraph();
        box.after(next);
      }
      placeCaret(next as HTMLElement, 0);
    },
    [makeEscapeParagraph, placeCaret],
  );

  // Backspace/Delete at a paragraph edge next to a box/divider must
  // not merge narration into the box or eat the box (surprising
  // data loss); the boundary is simply solid. Returns true when
  // the delete was swallowed.
  const guardBoxBoundaryDelete = useCallback(
    (forward: boolean): boolean => {
      const sel = window.getSelection();
      if (!sel?.isCollapsed) return false;
      const block = currentBlock();
      if (!block || block.classList.contains("nv-box")) return false;
      const length = (block.textContent ?? "").length;
      const offset = caretOffsetInBlock(block);
      if (!forward && offset === 0) {
        const prev = block.previousElementSibling;
        return prev instanceof HTMLElement && isEscapeBlockKind(prev.dataset.kind);
      }
      if (forward && offset >= length) {
        const next = block.nextElementSibling;
        return next instanceof HTMLElement && isEscapeBlockKind(next.dataset.kind);
      }
      return false;
    },
    [caretOffsetInBlock, currentBlock],
  );

  const convertBlock = useCallback(
    (block: HTMLElement, kind: BlockKind): HTMLElement => {
      if (block.dataset.kind === kind) return block;
      const tag =
        kind === "heading"
          ? "h2"
          : kind === "quote"
            ? "blockquote"
            : kind === "divider"
              ? "div"
              : "p";
      const next = document.createElement(tag);
      next.dataset.kind = kind;
      if (kind !== "divider" && block.dataset.align) {
        next.dataset.align = block.dataset.align;
        next.style.textAlign = block.dataset.align;
      }
      if (kind === "divider") {
        next.className = "nv-divider";
        next.contentEditable = "false";
        next.setAttribute("aria-hidden", "true");
        next.textContent = "❦";
      } else if (block.dataset.kind === "divider") {
        next.innerHTML = "<br>";
      } else {
        while (block.firstChild) next.appendChild(block.firstChild);
        if (!next.firstChild) next.innerHTML = "<br>";
      }
      block.replaceWith(next);
      return next;
    },
    [],
  );

  const setBlockKind = useCallback(
    (kind: BlockKind) => {
      const editor = editorRef.current;
      if (!editor || !restoreSelection()) return;
      const sel = window.getSelection();
      if (!sel?.rangeCount) return;
      const range = sel.getRangeAt(0);
      const blocks = Array.from(editor.children).filter(
        (child): child is HTMLElement =>
          child instanceof HTMLElement && range.intersectsNode(child),
      );
      const fallback = ensureBlock();
      const targets = blocks.length > 0 ? blocks : fallback ? [fallback] : [];
      if (targets.length === 0) return;
      const first = targets[0];
      const offset = caretOffsetInBlock(first);
      let convertedFirst: HTMLElement | null = null;
      for (const block of targets) {
        if (block.classList.contains("nv-box")) continue;
        // Gambar bab objek utuh: jangan pernah dikonversi.
        if (block.dataset.kind === "image") continue;
        if (block.dataset.kind === "divider" && kind !== "paragraph") continue;
        const converted = convertBlock(block, kind);
        if (!convertedFirst) convertedFirst = converted;
      }
      if (convertedFirst && kind !== "divider") placeCaret(convertedFirst, offset);
      markDirty();
    },
    [caretOffsetInBlock, convertBlock, ensureBlock, markDirty, placeCaret, restoreSelection],
  );

  // ONE cycling alignment icon (Maulana, 2026-12-13): click cycles
  // kiri → tengah → kanan → rata kanan-kiri → kiri on the selected
  // paragraph(s) and especially text-box content; the override is
  // stored per paragraph (marker prefix) / per box (payload "a")
  // by the serializer. Default prose stays justified.
  const cycleAlign = useCallback(() => {
    const editor = editorRef.current;
    if (!editor || !restoreSelection()) return;
    const sel = window.getSelection();
    const range = sel?.rangeCount ? sel.getRangeAt(0) : null;
    const selected = range
      ? Array.from(editor.children).filter(
          (child): child is HTMLElement =>
            child instanceof HTMLElement &&
            child.dataset.kind !== "divider" &&
            child.dataset.kind !== "image" &&
            range.intersectsNode(child),
        )
      : [];
    // Fallback target is the ACTIVE block, not the last block:
    // aligning a paragraph the author is not looking at read as
    // "label changes, paragraph doesn't move".
    const active = editor.children[activeBlockRef.current];
    const fallback =
      active instanceof HTMLElement &&
      active.dataset.kind !== "divider" &&
      active.dataset.kind !== "image"
        ? active
        : ensureBlock();
    const targets = selected.length > 0 ? selected : fallback ? [fallback] : [];
    const first = targets.find((b) => b.dataset.kind !== "divider");
    if (!first) return;
    const current: TextAlign = isTextAlign(first.dataset.align)
      ? first.dataset.align
      : defaultAlignForKind(first.dataset.kind ?? "paragraph");
    const next = nextAlign(current);
    for (const block of targets) {
      if (block.dataset.kind === "divider" || block.dataset.kind === "image")
        continue;
      block.dataset.align = next;
      // Inline style as well as data-align: guarantees the paragraph
      // visibly moves even if a stylesheet rule loses specificity;
      // the serializer persists from data-align.
      block.style.textAlign = next;
    }
    setMarks((prev) => ({ ...prev, align: next, kind: (first.dataset.kind as BlockKind) || prev.kind }));
    markDirty();
  }, [ensureBlock, markDirty, restoreSelection]);

  const insertDivider = useCallback(() => {
    const block = ensureBlock();
    if (!block) return;
    const isEmptyBlock = (block.textContent ?? "").trim().length === 0;
    const divider = isEmptyBlock
      ? convertBlock(block, "divider")
      : (() => {
          const el = document.createElement("div");
          el.dataset.kind = "divider";
          el.className = "nv-divider";
          el.contentEditable = "false";
          el.setAttribute("aria-hidden", "true");
          el.textContent = "❦";
          block.after(el);
          return el;
        })();
    const next = document.createElement("p");
    next.dataset.kind = "paragraph";
    next.innerHTML = "<br>";
    divider.after(next);
    placeCaret(next, 0);
    markDirty();
  }, [convertBlock, ensureBlock, markDirty, placeCaret]);

  const exec = useCallback(
    (command: string) => {
      if (command === "undo" || command === "redo") {
        // Own snapshot history: the native undo stack breaks after
        // our DOM manipulations, which made the icons look dead.
        if (historyTimerRef.current) {
          window.clearTimeout(historyTimerRef.current);
          historyTimerRef.current = null;
          historyRef.current.push(serializeBody());
        }
        const state =
          command === "undo" ? historyRef.current.undo() : historyRef.current.redo();
        setHistoryState({
          canUndo: historyRef.current.canUndo(),
          canRedo: historyRef.current.canRedo(),
        });
        if (state === null || !editorRef.current) return;
        restoringHistoryRef.current = true;
        editorRef.current.innerHTML = bodyToHtml(state, lang);
        const last = editorRef.current.lastElementChild;
        if (last instanceof HTMLElement && last.dataset.kind !== "divider") {
          placeCaret(last, (last.textContent ?? "").length);
        } else {
          focusEditor();
        }
        markDirty();
        restoringHistoryRef.current = false;
        updateStats();
        return;
      }
      if (!restoreSelection()) return;
      try {
        document.execCommand(command);
      } catch {
        // Unsupported command: ignore.
      }
      markDirty();
    },
    [focusEditor, markDirty, placeCaret, restoreSelection, serializeBody, updateStats],
  );

  // One cycling format button (Rizieq, 2026-12-18): normal →
  // tebal → miring → garis bawah → normal. Reads the live marks
  // at the caret/selection, toggles to exactly the next mode
  // (the other two go off), and updates the button immediately —
  // execCommand alone does not always fire selectionchange for a
  // collapsed caret, so the icon would lag a click behind.
  const cycleInlineFormat = useCallback(() => {
    if (!restoreSelection()) return;
    let current = { bold: false, italic: false, underline: false };
    try {
      current = {
        bold: document.queryCommandState("bold"),
        italic: document.queryCommandState("italic"),
        underline: document.queryCommandState("underline"),
      };
    } catch {
      // queryCommandState unsupported: fall back to shown marks.
      current = {
        bold: marks.bold,
        italic: marks.italic,
        underline: marks.underline,
      };
    }
    for (const command of inlineFormatCycleCommands(current)) {
      try {
        document.execCommand(command);
      } catch {
        // Unsupported command: ignore.
      }
    }
    const next = nextInlineFormatMode(inlineFormatMode(current));
    setMarks((prev) => ({
      ...prev,
      bold: next === "bold",
      italic: next === "italic",
      underline: next === "underline",
    }));
    markDirty();
  }, [markDirty, marks.bold, marks.italic, marks.underline, restoreSelection]);

  const moveBlock = useCallback(
    (direction: -1 | 1) => {
      const block = ensureBlock();
      if (!block) return;
      const sibling =
        direction === -1 ? block.previousElementSibling : block.nextElementSibling;
      if (!(sibling instanceof HTMLElement)) return;
      const offset = caretOffsetInBlock(block);
      if (direction === -1) sibling.before(block);
      else sibling.after(block);
      placeCaret(block, offset);
      markDirty();
    },
    [caretOffsetInBlock, ensureBlock, markDirty, placeCaret],
  );

  const duplicateBlock = useCallback(() => {
    const block = ensureBlock();
    if (!block) return;
    if (
      block.dataset.kind === "image" &&
      countChapterImages(serializeBody()) >= CHAPTER_IMAGE_MAX_PER_CHAPTER
    ) {
      setImageNotice({
        kind: "error",
        text: `Bab ini sudah punya ${CHAPTER_IMAGE_MAX_PER_CHAPTER} gambar, batas maksimal per bab.`,
      });
      return;
    }
    const offset = caretOffsetInBlock(block);
    const clone = block.cloneNode(true) as HTMLElement;
    block.after(clone);
    placeCaret(clone, offset);
    markDirty();
  }, [caretOffsetInBlock, currentBlock, ensureBlock, markDirty, placeCaret, serializeBody]);

  const insertTokenAtRange = useCallback(
    (range: Range, entry: BibleEntry) => {
      range.deleteContents();
      const token = document.createElement("span");
      token.className = "nv-bible-token";
      token.contentEditable = "false";
      token.dataset.bibleId = entry.id;
      token.dataset.bibleName = entry.name;
      token.textContent = entry.name;
      const space = document.createTextNode(" ");
      range.insertNode(space);
      range.insertNode(token);
      const sel = window.getSelection();
      const caret = document.createRange();
      caret.setStartAfter(space);
      caret.collapse(true);
      sel?.removeAllRanges();
      sel?.addRange(caret);
      focusEditor();
      markDirty();
    },
    [focusEditor, markDirty],
  );

  const insertToken = useCallback(
    (entry: BibleEntry) => {
      const editor = editorRef.current;
      if (!editor) return;
      let range = savedRangeRef.current?.cloneRange() ?? null;
      if (!range || !editor.contains(range.startContainer)) {
        const block = editor.lastElementChild;
        if (!(block instanceof HTMLElement) || block.dataset.kind === "divider") {
          const p = document.createElement("p");
          p.dataset.kind = "paragraph";
          p.innerHTML = "<br>";
          editor.appendChild(p);
          range = document.createRange();
          range.setStart(p, 0);
          range.collapse(true);
        } else {
          range = document.createRange();
          range.selectNodeContents(block);
          range.collapse(false);
        }
      }
      insertTokenAtRange(range, entry);
    },
    [insertTokenAtRange],
  );

  // -------------------------------------------------------------------------
  // @-mention + slash menus
  // -------------------------------------------------------------------------

  // Symbol command catalogs (lib/symbolCommands.ts). Labels resolve
  // through i18n; dialogue-tag labels are the tag word itself.
  const commandLabel = useCallback(
    (cmd: SymbolCommand): string => {
      if (cmd.labelKey.startsWith("tag:")) return cmd.labelKey.slice(4);
      if (cmd.labelKey.startsWith("lit:")) return cmd.labelKey.slice(4);
      const value = (t as unknown as Record<string, string>)[cmd.labelKey];
      const base = value ?? cmd.aliases[0];
      // Tokoh/Kata creation commands read clearer with their home named.
      if (["character", "term"].includes(cmd.id)) {
        return `${base} — ${t.wrBible}`;
      }
      return base;
    },
    [t],
  );

  const extraSlashCommands = useMemo((): SymbolCommand[] => {
    const id = lang === "id";
    const lit = (labelId: string, labelEn: string) =>
      `lit:${id ? labelId : labelEn}`;
    const templates: SymbolCommand[] = quickTemplatesFor(lang).map(
      (template) => ({
        id: `template:${template.id}`,
        aliases: [
          template.id.replace(/-(id|en)$/, ""),
          template.category,
          "template",
          "cepat",
        ],
        labelKey: `lit:${template.label[lang]}`,
        group: "insert" as const,
        descKey: lit("Template cepat", "Quick template"),
      }),
    );
    return [
      {
        id: "chapterImage",
        aliases: ["gambar", "image", "foto", "ilustrasi", "upload-gambar"],
        labelKey: lit("Gambar dalam bab", "Chapter image"),
        group: "insert" as const,
        descKey: lit(
          "Unggah JPG/PNG/WebP maks 8 MB, maks 10 gambar per bab",
          "Upload JPG/PNG/WebP up to 8 MB, max 10 images per chapter",
        ),
      },
      {
        id: "boxStatus",
        aliases: ["status", "stat", "level", "hp"],
        labelKey: lit("Kotak Status (stat tokoh)", "Status Box (character stats)"),
        group: "box",
        descKey: lit(
          "Kartu HP/MP/STR gaya LitRPG dengan bar",
          "LitRPG HP/MP/STR card with bars",
        ),
      },
      {
        id: "synonym",
        aliases: ["sinonim", "synonym", "tesaurus", "thesaurus"],
        labelKey: lit("Sinonim kata terpilih", "Synonym for selected word"),
        group: "insert",
      },
      {
        id: "versions",
        aliases: ["riwayat", "versi", "history", "versions"],
        labelKey: lit("Riwayat Versi", "Version History"),
        group: "chapter",
      },
      {
        id: "findReplace",
        aliases: ["cari-ganti", "find-replace", "ganti", "replace"],
        labelKey: lit("Cari & Ganti (seluruh novel)", "Find & Replace (whole novel)"),
        group: "chapter",
      },
      {
        id: "names",
        aliases: ["nama", "generator-nama", "name-generator"],
        labelKey: lit("Generator Nama Tokoh", "Character Name Generator"),
        group: "bible",
      },
      {
        id: "insights",
        aliases: ["wawasan", "insights", "stok-bab"],
        labelKey: lit("Wawasan Penulis", "Author Insights"),
        group: "app",
      },
      ...templates,
    ];
  }, [lang]);

  const menuCommands = useMemo((): SymbolCommand[] => {
    if (!menu || menu.kind === "mention") return [];
    if (menu.kind === "slash") {
      // Sorted by group: appended extra commands used to interleave
      // groups and repeat category headings.
      const catalog = [...SLASH_COMMANDS, ...extraSlashCommands].filter(
        (cmd) =>
          cmd.id !== "publish" &&
          (pageKind === "chapter" ||
            (cmd.id !== "preview" && cmd.id !== "chapterImage")),
      );
      return sortCommandsByGroup(filterCommands(catalog, menu.query));
    }
    if (menu.kind === "format") return filterCommands(FORMAT_COMMANDS, menu.query);
    return filterCommands(tildeCommands(dialogueTags(lang)), menu.query);
  }, [extraSlashCommands, lang, menu, pageKind]);

  const mentionOptions = useMemo((): ({ type: "entry"; entry: BibleEntry } | { type: "create"; name: string; kind: BibleKind })[] => {
    if (!menu || menu.kind !== "mention") return [];
    const q = menu.query.toLowerCase();
    // @ memanggil daftar tokoh halaman Tokoh duluan (Rizieq,
    // 2026-12-29), Kata/Istilah Tokoh & Kata tetap ikut di
    // bawahnya supaya data lama tidak rusak. Pilih = nama
    // tokoh tersisip sebagai token di teks bab.
    const matches: ({ type: "entry"; entry: BibleEntry } | { type: "create"; name: string; kind: BibleKind })[] =
      [...bibleEntries]
        .sort((a, b) =>
          a.kind === b.kind
            ? a.name.localeCompare(b.name, "id")
            : a.kind === "character"
              ? -1
              : 1,
        )
        .filter((entry) => !q || entry.name.toLowerCase().includes(q))
        .slice(0, 8)
        .map((entry) => ({ type: "entry" as const, entry }));
    const exact = bibleEntries.some(
      (entry) => entry.name.toLowerCase() === q && q.length > 0,
    );
    if (!exact) {
      // Also when query is empty / no entries yet: @ must offer
      // creating a Tokoh instead of a dead "no results" state.
      matches.push(
        { type: "create", name: menu.query.trim(), kind: "character" },
        { type: "create", name: menu.query.trim(), kind: "term" },
      );
    }
    return matches;
  }, [bibleEntries, menu]);

  const commandDesc = useCallback(
    (cmd: SymbolCommand): string | null => {
      if (!cmd.descKey) return null;
      if (cmd.descKey.startsWith("lit:")) return cmd.descKey.slice(4);
      return (t as unknown as Record<string, string>)[cmd.descKey] ?? null;
    },
    [t],
  );

  const groupLabel = useCallback(
    (group: SymbolCommand["group"]): string =>
      ({
        format: t.wrGroupFormat,
        chapter: t.wrGroupChapter,
        bible: t.wrGroupBible,
        app: t.wrGroupApp,
        dialog: t.wrGroupDialog,
        tag: t.wrGroupTag,
        insert: t.wrGroupInsert,
        box: t.wrGroupBox,
      })[group],
    [t],
  );

  // Keep the highlighted menu item scrolled into view (arrows, Page
  // keys, Home/End) — the list is taller than the popover.
  useEffect(() => {
    if (!menu) return;
    menuListRef.current
      ?.querySelector<HTMLElement>(`[data-menu-index="${menu.index}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [menu]);

  useEffect(() => {
    if (!dialogueMenu) return;
    dialogueListRef.current
      ?.querySelector<HTMLElement>(`[data-menu-index="${dialogueMenu.index}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [dialogueMenu]);

  const openMenuAtCaret = useCallback(
    (kind: MenuState["kind"], query: string, node: Text, start: number, end: number) => {
      const range = document.createRange();
      range.setStart(node, end);
      range.collapse(true);
      let rect = range.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0 && node.parentElement) {
        rect = node.parentElement.getBoundingClientRect();
      }
      const vp = viewportSize();
      const placed = placeMenu(rect, vp.width, vp.height, 320, 340);
      setMenu((prev) => ({
        kind,
        query,
        x: placed.x,
        y: placed.y,
        maxHeight: placed.maxHeight,
        index:
          prev && prev.kind === kind && prev.query === query
            ? Math.min(prev.index, 20)
            : 0,
        node,
        start,
        end,
      }));
    },
    [],
  );

  const detectMenu = useCallback(() => {
    const editor = editorRef.current;
    const sel = window.getSelection();
    if (!editor || !sel?.isCollapsed || !sel.anchorNode) {
      setMenu(null);
      return;
    }
    const node = sel.anchorNode;
    if (node.nodeType !== 3 || !editor.contains(node)) {
      setMenu(null);
      return;
    }
    const offset = sel.anchorOffset;
    const before = (node.textContent ?? "").slice(0, offset);
    const trigger = detectSymbolTrigger(before);
    if (!trigger) {
      setMenu(null);
      return;
    }
    openMenuAtCaret(trigger.kind, trigger.query, node as Text, trigger.start, offset);
  }, [openMenuAtCaret]);

  const removeMenuText = useCallback((m: MenuState) => {
    if (!m.node.isConnected) return;
    const range = document.createRange();
    range.setStart(m.node, Math.min(m.start, m.node.length));
    range.setEnd(m.node, Math.min(m.end, m.node.length));
    range.deleteContents();
    const sel = window.getSelection();
    const caret = document.createRange();
    caret.setStart(m.node, Math.min(m.start, m.node.length));
    caret.collapse(true);
    sel?.removeAllRanges();
    sel?.addRange(caret);
    focusEditor();
  }, [focusEditor]);

  // Insert plain text at the caret (restoring the saved range when
  // focus was on a toolbar button, e.g. the mobile symbol bar).
  const insertTextAtCaret = useCallback(
    (text: string, caretBack = 0) => {
      const editor = editorRef.current;
      if (!editor) return;
      editor.focus();
      const sel = window.getSelection();
      const inEditor = sel?.anchorNode && editor.contains(sel.anchorNode);
      if (!inEditor) {
        const saved = savedRangeRef.current;
        if (saved && editor.contains(saved.startContainer)) {
          sel?.removeAllRanges();
          sel?.addRange(saved.cloneRange());
        } else {
          const last = editor.lastElementChild;
          if (last instanceof HTMLElement && last.dataset.kind !== "divider") {
            placeCaret(last, (last.textContent ?? "").length);
          }
        }
      }
      document.execCommand("insertText", false, text);
      if (caretBack > 0) {
        const caret = window.getSelection();
        if (caret?.anchorNode?.nodeType === 3 && caret.anchorOffset >= caretBack) {
          caret.collapse(caret.anchorNode, caret.anchorOffset - caretBack);
        }
      }
      markDirty();
    },
    [markDirty, placeCaret],
  );

  const INLINE_EXEC: Record<string, string> = {
    bold: "bold",
    italic: "italic",
    underline: "underline",
    strike: "strikeThrough",
  };

  // Backtick menu: format the word right before the trigger when
  // there is one (kata`tebal), otherwise toggle the typing style.
  const applyInlineFormat = useCallback(
    (commandId: string, m: MenuState) => {
      const command = INLINE_EXEC[commandId];
      if (!command) return;
      const nodeText = m.node.isConnected ? (m.node.textContent ?? "") : "";
      const word = wordBefore(nodeText, m.start);
      removeMenuText(m);
      if (word && m.node.isConnected) {
        const range = document.createRange();
        range.setStart(m.node, word.start);
        range.setEnd(m.node, word.start + word.word.length);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
        try {
          document.execCommand(command);
        } catch {
          // Unsupported: ignore.
        }
        const caret = window.getSelection();
        if (caret?.rangeCount) {
          const after = caret.getRangeAt(0).cloneRange();
          after.collapse(false);
          caret.removeAllRanges();
          caret.addRange(after);
        }
      } else {
        exec(command);
      }
      markDirty();
    },
    // INLINE_EXEC is a constant map.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [exec, markDirty, removeMenuText],
  );

  const insertDialogueTemplate = useCallback(() => {
    insertTextAtCaret(smartQuotes ? "“”" : '""', 1);
  }, [insertTextAtCaret, smartQuotes]);

  const insertOrnament = useCallback(() => {
    const block = ensureBlock();
    if (!block) return;
    const ornament = document.createElement("div");
    ornament.dataset.kind = "divider";
    ornament.className = "nv-divider";
    ornament.contentEditable = "false";
    ornament.setAttribute("aria-hidden", "true");
    ornament.textContent = "❦";
    if ((block.textContent ?? "").trim().length === 0) {
      block.replaceWith(ornament);
    } else {
      block.after(ornament);
    }
    const next = document.createElement("p");
    next.dataset.kind = "paragraph";
    next.innerHTML = "<br>";
    ornament.after(next);
    placeCaret(next, 0);
    markDirty();
  }, [ensureBlock, markDirty, placeCaret]);

  // Boxed text templates (chat/document/system/note): insert the
  // card after the current block (replacing it when empty), keep a
  // trailing paragraph to write on, focus the first editable field
  // with its placeholder selected.
  const insertTextBox = useCallback(
    (kind: TextBoxKind) => {
      setBoxMenuOpen(false);
      const block = ensureBlock();
      if (!block) return;
      const holder = document.createElement("div");
      holder.innerHTML = blockToHtml(
        serializeTextBox(textBoxTemplate(kind, lang)),
        lang,
      );
      const box = holder.firstElementChild as HTMLElement | null;
      if (!box) return;
      if (
        block.dataset.kind === "paragraph" &&
        (block.textContent ?? "").trim().length === 0
      ) {
        block.replaceWith(box);
      } else {
        block.after(box);
      }
      // Normal narration must stay clickable before/after the box.
      ensureEscapeAround(box);
      const first = box.querySelector<HTMLElement>(
        ".nv-status-name, .nv-box-name, .nv-box-title",
      );
      if (first) {
        editorRef.current?.focus();
        const range = document.createRange();
        range.selectNodeContents(first);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
      }
      markDirty();
    },
    [ensureBlock, ensureEscapeAround, lang, markDirty],
  );

  // Gambar dalam bab (upload R2, 2026-12-28): tombol Gambar di
  // rail desktop + menu Kotak/sisip (HP bar tetap 7 tombol) +
  // perintah /gambar. File picker -> validasi klien (format,
  // maks 8MB, maks 10 gambar di bab aktif) -> POST multipart ->
  // sisip blok gambar di blok aktif (mengganti paragraf kosong,
  // selain itu sesudahnya) -> markDirty, autosave jalan seperti
  // sisip blok lain. Caption kosong ![](url): tanpa popup.
  const selectChapterImage = useCallback(
    (figure: HTMLElement | null) => {
      editorRef.current
        ?.querySelectorAll<HTMLElement>(".nv-chapter-image")
        .forEach((el) => {
          el.dataset.active = el === figure ? "true" : "false";
        });
      selectedImageRef.current = figure;
      setSelectedImageSize(
        figure
          ? clampChapterImageSize(
              Number.parseInt(figure.dataset.sizePercent ?? "", 10),
            )
          : null,
      );
    },
    [],
  );

  // Ganti bab/dokumen: panel ukuran gambar lama jangan nyangkut.
  useEffect(() => {
    selectChapterImage(null);
  }, [slug, chapterParam, selectChapterImage]);

  const applyChapterImageSize = useCallback(
    (percent: number) => {
      const figure = selectedImageRef.current;
      if (!figure?.isConnected) {
        selectChapterImage(null);
        return;
      }
      const size = clampChapterImageSize(percent);
      figure.dataset.sizePercent = String(size);
      figure.style.width = `${size}%`;
      setSelectedImageSize(size);
      // markDirty men-debounce autosave 1,5 dtk: geser slider
      // terus-menerus tidak menembak server tiap persen.
      markDirty();
    },
    [markDirty, selectChapterImage],
  );

  const deleteSelectedChapterImage = useCallback(() => {
    const figure = selectedImageRef.current;
    if (!figure?.isConnected) {
      selectChapterImage(null);
      return;
    }
    const next = figure.nextElementSibling;
    const prev = figure.previousElementSibling;
    figure.remove();
    selectChapterImage(null);
    const target =
      next instanceof HTMLElement && next.dataset.kind === "paragraph"
        ? next
        : prev instanceof HTMLElement && prev.dataset.kind === "paragraph"
          ? prev
          : null;
    if (target) placeCaret(target, 0);
    else focusEditor();
    markDirty();
  }, [focusEditor, markDirty, placeCaret, selectChapterImage]);

  const openChapterImagePicker = useCallback(() => {
    setBoxMenuOpen(false);
    if (imageUploading) return;
    if (pageKindRef.current !== "chapter") {
      setImageNotice({
        kind: "error",
        text:
          lang === "id"
            ? "Gambar hanya bisa disisipkan di bab, bukan di dokumen pribadi."
            : "Images can only be inserted in a chapter, not a private document.",
      });
      return;
    }
    if (
      countChapterImages(serializeBody()) >= CHAPTER_IMAGE_MAX_PER_CHAPTER
    ) {
      setImageNotice({
        kind: "error",
        text: `Bab ini sudah punya ${CHAPTER_IMAGE_MAX_PER_CHAPTER} gambar, batas maksimal per bab. Hapus salah satu dulu kalau mau mengganti.`,
      });
      return;
    }
    setImageNotice(null);
    // Jangkar = blok aktif saat tombol ditekan; upload async
    // tidak boleh menyisip ke posisi kursor yang sudah pindah.
    imageAnchorRef.current = ensureBlock();
    imageInputRef.current?.click();
  }, [ensureBlock, imageUploading, lang, serializeBody]);

  const uploadChapterImage = useCallback(
    async (file: File) => {
      if (imageUploading) return;
      const identity = pageIdentityRef.current;
      const forUserId = userIdRef.current;
      const invalid = validateChapterImageFile(
        file,
        countChapterImages(serializeBody()),
      );
      if (invalid) {
        setImageNotice({ kind: "error", text: invalid });
        return;
      }
      setImageUploading(true);
      setImageNotice(null);
      try {
        const form = new FormData();
        form.append("image", file);
        const data = await authFetch<{ image_url?: string }>(
          "/api/v1/author/chapter-image-upload",
          { method: "POST", body: form },
        );
        // Bab/akun sudah berganti selama upload: jangan sisip
        // gambar bab lama ke bab yang sekarang terbuka.
        if (
          !mountedRef.current ||
          pageIdentityRef.current !== identity ||
          userIdRef.current !== forUserId
        ) {
          return;
        }
        const line = chapterImageLine(data.image_url ?? "");
        if (!line) {
          setImageNotice({
            kind: "error",
            text: "Gambar terunggah, tapi alamatnya tidak dikenali. Hubungi admin AKSPEN.",
          });
          return;
        }
        // Hitung ulang: penulis bisa saja menyisip gambar lain
        // (mis. tempel) selama upload berjalan.
        if (
          countChapterImages(serializeBody()) >=
          CHAPTER_IMAGE_MAX_PER_CHAPTER
        ) {
          setImageNotice({
            kind: "error",
            text: `Bab ini sudah punya ${CHAPTER_IMAGE_MAX_PER_CHAPTER} gambar, batas maksimal per bab. Gambar yang baru diunggah tidak disisipkan.`,
          });
          return;
        }
        const holder = document.createElement("div");
        holder.innerHTML = blockToHtml(line, lang);
        const figure = holder.firstElementChild as HTMLElement | null;
        if (!figure) return;
        const anchor =
          imageAnchorRef.current?.isConnected &&
          editorRef.current?.contains(imageAnchorRef.current)
            ? imageAnchorRef.current
            : ensureBlock();
        if (!anchor) return;
        if (
          anchor.dataset.kind === "paragraph" &&
          (anchor.textContent ?? "").trim().length === 0
        ) {
          anchor.replaceWith(figure);
        } else {
          anchor.after(figure);
        }
        // Narasi harus tetap bisa diklik sebelum/sesudah gambar.
        ensureEscapeAround(figure);
        // Langsung aktif: panel ukuran tampil buat diatur.
        selectChapterImage(figure);
        const next = figure.nextElementSibling;
        if (next instanceof HTMLElement && next.dataset.kind === "paragraph") {
          placeCaret(next, 0);
        } else {
          focusEditor();
        }
        setImageNotice({
          kind: "success",
          text:
            lang === "id"
              ? "Gambar tersisip di bab. Tersimpan otomatis seperti tulisan lain."
              : "Image inserted into the chapter. It autosaves like the rest.",
        });
        markDirty();
      } catch (err) {
        if (!mountedRef.current) return;
        setImageNotice({
          kind: "error",
          text: chapterImageUploadErrorMessage(
            err instanceof ApiError
              ? { status: err.status, code: err.code, message: err.message }
              : {},
          ),
        });
      } finally {
        if (mountedRef.current) setImageUploading(false);
        imageAnchorRef.current = null;
      }
    },
    [
      ensureBlock,
      ensureEscapeAround,
      focusEditor,
      imageUploading,
      lang,
      markDirty,
      placeCaret,
      selectChapterImage,
      serializeBody,
    ],
  );

  const focusBoxField = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    editorRef.current?.focus();
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  }, []);

  // Add a bubble/line inside a box (after `afterRow`, else at the
  // end). Chat bubbles alternate side; sender name starts empty.
  const addBoxRow = useCallback(
    (box: HTMLElement, afterRow?: HTMLElement | null) => {
      const labels = TEXT_BOX_LABELS[lang];
      const holder = document.createElement("div");
      if (box.dataset.kind === "status") {
        holder.innerHTML = statusRowHtml(
          { label: "", value: 0, max: null },
          labels,
        );
      } else if (box.dataset.kind === "chat") {
        const rows = box.querySelectorAll<HTMLElement>(".nv-chat-row");
        const prev = afterRow ?? rows[rows.length - 1] ?? null;
        const side = prev?.dataset.side === "right" ? "left" : "right";
        holder.innerHTML = chatBubbleHtml(
          { from: "", side: rows.length === 0 ? "left" : side, text: "" },
          labels,
        );
      } else {
        holder.innerHTML = boxLineHtml("", labels);
      }
      const row = holder.firstElementChild as HTMLElement | null;
      if (!row) return;
      if (afterRow) afterRow.after(row);
      else box.appendChild(row);
      focusBoxField(
        row.querySelector<HTMLElement>(
          ".nv-status-label, .nv-box-name, .nv-box-line",
        ),
      );
      markDirty();
    },
    [focusBoxField, lang, markDirty],
  );

  // Status-box bars are rendered once from the initial value; keep
  // each fill following the value/maximum as the author edits it
  // (clamped 0..max by statusBarPercent, empty without a maximum).
  const syncStatusBars = useCallback(() => {
    const root = editorRef.current;
    if (!root) return;
    root.querySelectorAll<HTMLElement>(".nv-status-row").forEach((row) => {
      const bar = row.querySelector<HTMLElement>(".nv-status-bar");
      const value = row.querySelector<HTMLElement>(".nv-status-value");
      if (!bar || !value) return;
      const percent = statusBarPercent(value.textContent ?? "");
      let fill = bar.querySelector<HTMLElement>(".nv-status-fill");
      if (percent === null) {
        fill?.remove();
        bar.classList.add("nv-status-bar-empty");
        return;
      }
      bar.classList.remove("nv-status-bar-empty");
      if (!fill) {
        fill = document.createElement("span");
        fill.className = "nv-status-fill";
        bar.appendChild(fill);
      }
      fill.style.width = `${percent}%`;
    });
  }, []);

  // --- Selected-box customization toolbar (Rizieq, 2026-12-18) ---
  // A text box is a bubble object: click it and the caret edits its
  // contents while the writing toolbar swaps to customization
  // (colour, text colour, model, placement, add/remove row,
  // delete). Click outside and normal narration + toolbar return.
  // Toolbar buttons preventDefault on mousedown, so the selection
  // (and therefore the box) survives every tap.
  const currentBox = useCallback((): HTMLElement | null => {
    const block = currentBlock();
    if (block?.classList.contains("nv-box")) return block;
    const saved = savedRangeRef.current;
    const node =
      saved?.startContainer instanceof HTMLElement
        ? saved.startContainer
        : saved?.startContainer.parentElement;
    return node?.closest<HTMLElement>(".nv-box") ?? null;
  }, [currentBlock]);

  const currentBoxRow = useCallback(
    (box: HTMLElement): HTMLElement | null => {
      const sel = window.getSelection();
      const anchor =
        sel?.anchorNode instanceof HTMLElement
          ? sel.anchorNode
          : sel?.anchorNode?.parentElement;
      const row = anchor?.closest<HTMLElement>(
        ".nv-chat-row, .nv-box-line-row, .nv-status-row",
      );
      if (row && box.contains(row)) return row;
      const rows = box.querySelectorAll<HTMLElement>(
        ".nv-chat-row, .nv-box-line-row, .nv-status-row",
      );
      return rows[rows.length - 1] ?? null;
    },
    [],
  );

  /** Mirror the box element's look into toolbar state. */
  const syncSelectedBox = useCallback((box: HTMLElement | null) => {
    if (!box) {
      setSelectedBox((prev) => (prev === null ? prev : null));
      setBoxPanel(null);
      setBoxDeleteArmed(false);
      return;
    }
    const sel = window.getSelection();
    const anchor =
      sel?.anchorNode instanceof HTMLElement
        ? sel.anchorNode
        : sel?.anchorNode?.parentElement;
    const row = anchor?.closest<HTMLElement>(".nv-chat-row");
    const side =
      box.dataset.kind === "chat"
        ? row?.dataset.side === "right"
          ? "right"
          : row?.dataset.side === "center"
            ? "center"
            : "left"
        : null;
    const next: SelectedBoxInfo = {
      kind: (box.dataset.kind as TextBoxKind) ?? "note",
      color: isTextBoxColor(box.dataset.boxColor)
        ? box.dataset.boxColor
        : DEFAULT_TEXT_BOX_COLOR,
      textColor: isTextBoxColor(box.dataset.boxTextColor)
        ? box.dataset.boxTextColor
        : null,
      variant: isTextBoxVariant(box.dataset.boxVariant)
        ? box.dataset.boxVariant
        : DEFAULT_TEXT_BOX_VARIANT,
      side,
    };
    setSelectedBox((prev) =>
      prev &&
      prev.kind === next.kind &&
      prev.color === next.color &&
      prev.textColor === next.textColor &&
      prev.variant === next.variant &&
      prev.side === next.side
        ? prev
        : next,
    );
  }, []);

  const applyBoxLook = useCallback(
    (
      field: "color" | "textColor" | "variant",
      value: TextBoxColor | TextBoxVariant | null,
    ) => {
      const box = currentBox();
      if (!box) return;
      // Stamp the choice on the box element; the serializer stores
      // it in the payload ("c"/"tc"/"m") and the shared CSS
      // repaints editor + reader identically.
      if (field === "color") {
        if (value) box.dataset.boxColor = value;
        else delete box.dataset.boxColor;
      } else if (field === "textColor") {
        if (value) box.dataset.boxTextColor = value;
        else delete box.dataset.boxTextColor;
      } else if (value) {
        box.dataset.boxVariant = value;
      }
      syncSelectedBox(box);
      markDirty();
    },
    [currentBox, markDirty, syncSelectedBox],
  );

  const setBoxSide = useCallback(
    (side: "left" | "right" | "center") => {
      const box = currentBox();
      if (!box || box.dataset.kind !== "chat") return;
      const row = currentBoxRow(box);
      if (!row) return;
      row.dataset.side = side;
      syncSelectedBox(box);
      markDirty();
    },
    [currentBox, currentBoxRow, markDirty, syncSelectedBox],
  );

  const addSelectedBoxRow = useCallback(() => {
    const box = currentBox();
    if (!box) return;
    addBoxRow(box, currentBoxRow(box));
  }, [addBoxRow, currentBox, currentBoxRow]);

  const removeSelectedBoxRow = useCallback(() => {
    const box = currentBox();
    if (!box) return;
    const row = currentBoxRow(box);
    if (!row) return;
    const rows = box.querySelectorAll(
      ".nv-chat-row, .nv-box-line-row, .nv-status-row",
    );
    if (rows.length <= 1) {
      // Last row: clear it instead of leaving a broken box.
      row
        .querySelectorAll<HTMLElement>(
          ".nv-box-name, .nv-chat-bubble, .nv-box-line, .nv-status-label, .nv-status-value",
        )
        .forEach((field) => {
          field.innerHTML = "<br>";
        });
      focusBoxField(
        row.querySelector<HTMLElement>(
          ".nv-box-name, .nv-chat-bubble, .nv-box-line, .nv-status-label",
        ),
      );
    } else {
      const prev = row.previousElementSibling;
      row.remove();
      if (prev instanceof HTMLElement) {
        focusBoxField(
          prev.querySelector<HTMLElement>(
            ".nv-chat-bubble, .nv-box-line, .nv-status-label",
          ),
        );
      }
    }
    syncStatusBars();
    markDirty();
  }, [currentBox, currentBoxRow, focusBoxField, markDirty, syncStatusBars]);

  const deleteSelectedBox = useCallback(() => {
    const box = currentBox();
    if (!box) return;
    if (!boxDeleteArmed) {
      setBoxDeleteArmed(true);
      return;
    }
    setBoxDeleteArmed(false);
    setBoxPanel(null);
    // Land the caret on the narration paragraph after (or before)
    // the box so writing continues seamlessly.
    let target = box.nextElementSibling;
    if (!(target instanceof HTMLElement) || isEscapeBlockKind(target.dataset.kind)) {
      target = box.previousElementSibling;
    }
    box.remove();
    if (target instanceof HTMLElement && !isEscapeBlockKind(target.dataset.kind)) {
      placeCaret(target, 0);
    } else {
      const p = makeEscapeParagraph();
      editorRef.current?.appendChild(p);
      placeCaret(p, 0);
    }
    setSelectedBox(null);
    markDirty();
  }, [boxDeleteArmed, currentBox, makeEscapeParagraph, markDirty, placeCaret]);

  const finishBoxEditing = useCallback(() => {
    const box = currentBox();
    setBoxPanel(null);
    setBoxDeleteArmed(false);
    if (box) exitBoxToParagraph(box);
  }, [currentBox, exitBoxToParagraph]);

  // Enter inside a box: title/name → first body field; bubble/line →
  // new bubble/line below. Returns true when handled.
  const handleBoxEnter = useCallback((): boolean => {
    const block = currentBlock();
    if (!block || !block.classList.contains("nv-box")) return false;
    const sel = window.getSelection();
    const anchor =
      sel?.anchorNode instanceof HTMLElement
        ? sel.anchorNode
        : sel?.anchorNode?.parentElement;
    if (!anchor) return false;
    if (anchor.closest(".nv-status-name") || anchor.closest(".nv-status-level")) {
      focusBoxField(block.querySelector<HTMLElement>(".nv-status-title"));
      return true;
    }
    if (anchor.closest(".nv-status-title")) {
      focusBoxField(block.querySelector<HTMLElement>(".nv-status-label"));
      return true;
    }
    const statusRow = anchor.closest<HTMLElement>(".nv-status-row");
    if (statusRow) {
      // Enter on an empty last stat row leaves the box for normal
      // narration below (the empty row is dropped, never stored).
      const rows = block.querySelectorAll<HTMLElement>(".nv-status-row");
      const label = (
        statusRow.querySelector(".nv-status-label")?.textContent ?? ""
      ).trim();
      if (!label && statusRow === rows[rows.length - 1]) {
        if (rows.length > 1) statusRow.remove();
        exitBoxToParagraph(block);
        markDirty();
        return true;
      }
      if (anchor.closest(".nv-status-label")) {
        focusBoxField(statusRow.querySelector<HTMLElement>(".nv-status-value"));
      } else {
        addBoxRow(block, statusRow);
      }
      return true;
    }
    if (anchor.closest(".nv-box-title")) {
      focusBoxField(block.querySelector<HTMLElement>(".nv-box-line"));
      return true;
    }
    if (anchor.closest(".nv-box-name")) {
      const row = anchor.closest<HTMLElement>(".nv-chat-row");
      focusBoxField(row?.querySelector<HTMLElement>(".nv-chat-bubble") ?? null);
      return true;
    }
    const row = anchor.closest<HTMLElement>(".nv-chat-row, .nv-box-line-row");
    if (row) {
      // Enter on an empty last bubble/line leaves the box for
      // normal narration below instead of adding rows forever.
      const rows = block.querySelectorAll<HTMLElement>(
        ".nv-chat-row, .nv-box-line-row",
      );
      const rowText = Array.from(
        row.querySelectorAll(".nv-box-name, .nv-chat-bubble, .nv-box-line"),
      )
        .map((el) => el.textContent ?? "")
        .join("")
        .trim();
      if (rowText.length === 0 && row === rows[rows.length - 1]) {
        if (rows.length > 1) row.remove();
        exitBoxToParagraph(block);
        markDirty();
        return true;
      }
      addBoxRow(block, row);
      return true;
    }
    return false;
  }, [addBoxRow, currentBlock, exitBoxToParagraph, focusBoxField, markDirty]);

  // Quick templates (lib/microHelpers.ts) from the / menu: inline
  // ones type at the caret; multi-line ones become blocks.
  const insertQuickTemplate = useCallback(
    (template: QuickTemplate) => {
      if (!template.insertText.includes("\n")) {
        insertTextAtCaret(
          template.insertText,
          template.insertText.length - template.caretOffset,
        );
        return;
      }
      const block = ensureBlock();
      if (!block) return;
      const lines = template.insertText
        .split("\n")
        .filter((line) => line.trim().length > 0);
      const holder = document.createElement("div");
      holder.innerHTML = lines.map((line) => blockToHtml(line, lang)).join("");
      const blocks = Array.from(holder.children) as HTMLElement[];
      if (blocks.length === 0) return;
      let anchor: HTMLElement;
      if (
        block.dataset.kind === "paragraph" &&
        (block.textContent ?? "").trim().length === 0
      ) {
        block.replaceWith(blocks[0]);
        anchor = blocks[0];
        for (const next of blocks.slice(1)) {
          anchor.after(next);
          anchor = next;
        }
      } else {
        anchor = block;
        for (const next of blocks) {
          anchor.after(next);
          anchor = next;
        }
      }
      const trailing = template.insertText.endsWith("\n");
      if (trailing || anchor.dataset.kind === "divider") {
        const next = document.createElement("p");
        next.dataset.kind = "paragraph";
        next.innerHTML = "<br>";
        anchor.after(next);
        placeCaret(next, 0);
      } else {
        placeCaret(anchor, (anchor.textContent ?? "").length);
      }
      markDirty();
    },
    [ensureBlock, insertTextAtCaret, lang, markDirty, placeCaret],
  );

  // Synonym popup for the selected word (or the word before the
  // caret when invoked from the / menu).
  const openSynonyms = useCallback((): boolean => {
    const editor = editorRef.current;
    const sel = window.getSelection();
    if (!editor || !sel?.rangeCount || !sel.anchorNode) return false;
    if (!editor.contains(sel.anchorNode)) return false;
    let node: Text | null = null;
    let start = 0;
    let end = 0;
    if (!sel.isCollapsed && sel.anchorNode.nodeType === 3) {
      const range = sel.getRangeAt(0);
      if (range.startContainer === range.endContainer) {
        node = range.startContainer as Text;
        start = range.startOffset;
        end = range.endOffset;
      }
    }
    if (!node && sel.anchorNode.nodeType === 3) {
      node = sel.anchorNode as Text;
      const text = node.textContent ?? "";
      start = sel.anchorOffset;
      while (start > 0 && /[\p{L}'’-]/u.test(text[start - 1])) start--;
      end = sel.anchorOffset;
      while (end < text.length && /[\p{L}'’-]/u.test(text[end])) end++;
    }
    if (!node || end <= start) return false;
    const word = (node.textContent ?? "").slice(start, end);
    const result = lookupSynonyms(word, lang);
    if (!result || result.synonyms.length === 0) return false;
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, end);
    const rect = range.getBoundingClientRect();
    setSynonymPopup({
      word,
      synonyms: result.synonyms.slice(0, 8),
      node,
      start,
      end,
      x: Math.max(8, Math.min(rect.left, window.innerWidth - 328)),
      y: Math.min(rect.bottom + 8, window.innerHeight - 220),
    });
    return true;
  }, [lang]);

  const applySynonym = useCallback(
    (synonym: string) => {
      if (!synonymPopup || !synonymPopup.node.isConnected) return;
      const { node, start, end, word } = synonymPopup;
      const capitalized =
        word.charAt(0) === word.charAt(0).toUpperCase() &&
        word.charAt(0) !== word.charAt(0).toLowerCase()
          ? synonym.charAt(0).toUpperCase() + synonym.slice(1)
          : synonym;
      const range = document.createRange();
      range.setStart(node, Math.min(start, node.length));
      range.setEnd(node, Math.min(end, node.length));
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
      document.execCommand("insertText", false, capitalized);
      setSynonymPopup(null);
      markDirty();
    },
    [markDirty, synonymPopup],
  );

  const executeCommand = useCallback(
    (command: SymbolCommand) => {
      if (!menu) return;
      const m = menu;
      setMenu(null);
      if (m.kind === "format") {
        applyInlineFormat(command.id, m);
        return;
      }
      removeMenuText(m);
      if (m.kind === "tilde") {
        if (command.id === "divider") insertDivider();
        else if (command.id === "ornament") insertOrnament();
        else if (command.id === "dialogue") insertDialogueTemplate();
        else if (command.id.startsWith("tag:")) {
          // Ready-made `," {tag} ` format (Maulana): author only
          // fills dialogue + name (name via @ if they want).
          const block = currentBlock();
          const before = block
            ? (block.textContent ?? "").slice(0, caretOffsetInBlock(block))
            : "";
          const plan = planDialogueTagInsert(
            before,
            command.id.slice(4),
            smartQuotes,
          );
          if (plan.deleteBefore > 0) {
            const sel = window.getSelection();
            const node = sel?.anchorNode;
            if (node?.nodeType === 3 && sel) {
              const range = document.createRange();
              range.setStart(
                node,
                Math.max(0, sel.anchorOffset - plan.deleteBefore),
              );
              range.setEnd(node, sel.anchorOffset);
              range.deleteContents();
              const caret = document.createRange();
              caret.setStart(node, Math.max(0, sel.anchorOffset - plan.deleteBefore));
              caret.collapse(true);
              sel.removeAllRanges();
              sel.addRange(caret);
            }
          }
          insertTextAtCaret(plan.text, plan.text.length - plan.caretOffset);
        } else {
          const text = tildeInsertText(command.id, smartQuotes);
          if (text) insertTextAtCaret(text);
        }
        markDirty();
        return;
      }
      switch (command.id) {
        case "bold":
        case "italic":
        case "underline":
        case "strike":
          exec(INLINE_EXEC[command.id]);
          break;
        case "heading":
          setBlockKind("heading");
          break;
        case "quote":
          setBlockKind("quote");
          break;
        case "divider":
          insertDivider();
          break;
        case "dialogue":
          insertDialogueTemplate();
          break;
        case "boxChat":
          insertTextBox("chat");
          break;
        case "boxDocument":
          insertTextBox("document");
          break;
        case "boxSystem":
          insertTextBox("system");
          break;
        case "boxNote":
          insertTextBox("note");
          break;
        case "boxStatus":
          insertTextBox("status");
          break;
        case "chapterImage":
          openChapterImagePicker();
          break;
        case "synonym":
          if (!openSynonyms()) {
            setToolsNotice(
              s2(
                "synonymNone",
                "Pilih satu kata dulu — sinonimnya belum ada di tesaurus.",
                "Select one word first — no synonyms in the mini thesaurus for it.",
              ),
            );
          }
          break;
        case "versions":
          openToolsPanel("versions");
          break;
        case "findReplace":
          openToolsPanel("findReplace");
          break;
        case "names":
          openToolsPanel("names");
          break;
        case "insights":
          openToolsPanel("insights");
          break;
        default: {
          if (command.id.startsWith("template:")) {
            const template = quickTemplatesFor(lang).find(
              (entry) => entry.id === command.id.slice("template:".length),
            );
            if (template) insertQuickTemplate(template);
          }
          break;
        }
        case "character":
          openBibleForm({ kind: "character" });
          break;
        case "term":
          openBibleForm({ kind: "term" });
          break;
        case "bible":
          setRightPanel("bible");
          break;
        case "settings":
          setRightPanel("comfort");
          break;
        case "publish":
          publishToggle();
          break;
        case "focus":
          setFocusMode(true);
          break;
        case "preview":
          openPreview();
          break;
        case "save":
          void saveNow({ manual: true });
          break;
        case "newChapter":
          void goToChapter("new");
          break;
        case "undo":
          exec("undo");
          break;
        case "redo":
          exec("redo");
          break;
        case "duplicate":
          duplicateBlock();
          break;
        case "moveUp":
          moveBlock(-1);
          break;
        case "moveDown":
          moveBlock(1);
          break;
        case "help":
          void flushAndNavigateRef.current("/panduan/studio", lang === "id" ? "Panduan Editor" : "Editor Guide");
          break;
      }
      // Panel/navigation/save commands do not edit the text:
      // marking dirty here scheduled an autosave (and, after
      // navigating away, an empty-body PATCH) for no change.
      const NON_EDITING_COMMANDS = new Set([
        "versions", "findReplace", "names", "insights",
        "character", "term", "bible",
        "settings", "publish", "focus", "preview", "save",
        "newChapter", "help", "synonym",
        // Gambar baru mengedit teks setelah upload berhasil
        // (markDirty di uploadChapterImage), bukan saat picker dibuka.
        "chapterImage",
      ]);
      if (!NON_EDITING_COMMANDS.has(command.id)) markDirty();
    },
    // openPreview is defined below; referenced through closure at call time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      applyInlineFormat,
      caretOffsetInBlock,
      currentBlock,
      duplicateBlock,
      exec,
      goToChapter,
      insertDialogueTemplate,
      insertDivider,
      insertTextBox,
      openChapterImagePicker,
      insertOrnament,
      insertTextAtCaret,
      markDirty,
      insertQuickTemplate,
      lang,
      menu,
      moveBlock,
      openBibleForm,
      openSynonyms,
      publishToggle,
      openToolsPanel,
      removeMenuText,
      s2,
      saveNow,
      savePrefs,
      setBlockKind,
      smartQuotes,
    ],
  );

  // Mobile symbol bar: type the trigger for the author, then let the
  // same detection open the menu. A leading space is added when the
  // caret sits right after a word and the trigger needs a boundary.
  const insertTrigger = useCallback(
    (char: "/" | "@" | "`" | "~") => {
      const editor = editorRef.current;
      if (!editor) return;
      editor.focus();
      const sel = window.getSelection();
      const inEditor = sel?.anchorNode && editor.contains(sel.anchorNode);
      if (!inEditor) {
        const saved = savedRangeRef.current;
        if (saved && editor.contains(saved.startContainer)) {
          sel?.removeAllRanges();
          sel?.addRange(saved.cloneRange());
        }
      }
      const node = window.getSelection()?.anchorNode;
      const offset = window.getSelection()?.anchorOffset ?? 0;
      const before =
        node?.nodeType === 3 ? (node.textContent ?? "").slice(0, offset) : "";
      const needsSpace =
        char !== "`" && before.length > 0 && !/[\s("“]$/.test(before);
      insertTextAtCaret(needsSpace ? ` ${char}` : char);
      window.setTimeout(detectMenu, 0);
    },
    [detectMenu, insertTextAtCaret],
  );

  const selectMention = useCallback(
    (option: { type: "entry"; entry: BibleEntry } | { type: "create"; name: string; kind: BibleKind }) => {
      if (!menu) return;
      const m = menu;
      setMenu(null);
      if (option.type === "entry") {
        if (!m.node.isConnected) return;
        const range = document.createRange();
        range.setStart(m.node, Math.min(m.start, m.node.length));
        range.setEnd(m.node, Math.min(m.end, m.node.length));
        insertTokenAtRange(range, option.entry);
      } else {
        pendingMentionRef.current = m;
        openBibleForm({ kind: option.kind, name: option.name });
      }
    },
    [insertTokenAtRange, menu, openBibleForm],
  );

  // -------------------------------------------------------------------------
  // Bible CRUD
  // -------------------------------------------------------------------------

  const submitBibleForm = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      if (!bibleForm || bibleSaving) return;
      if (!bibleForm.name.trim()) {
        setBibleFormError(t.wrBibleNameRequired);
        return;
      }
      setBibleSaving(true);
      setBibleFormError(null);
      try {
        const input = {
          kind: bibleForm.kind,
          name: bibleForm.name,
          summary: bibleForm.summary,
          details: bibleForm.details,
        };
        const saved = bibleForm.id
          ? await patchBibleEntry(slug, bibleForm.id, input)
          : await createBibleEntry(slug, input);
        setBibleEntries((prev) => {
          const rest = prev.filter((entry) => entry.id !== saved.id);
          return [...rest, saved].sort((a, b) => a.name.localeCompare(b.name));
        });
        setBibleError(false);
        // Rename: refresh token labels already in the text.
        const editor = editorRef.current;
        if (editor) {
          let changed = false;
          editor
            .querySelectorAll<HTMLElement>(`.nv-bible-token[data-bible-id="${CSS.escape(saved.id)}"]`)
            .forEach((token) => {
              if (token.dataset.bibleName !== saved.name) {
                token.dataset.bibleName = saved.name;
                token.textContent = saved.name;
                changed = true;
              }
            });
          if (changed) markDirty();
        }
        // Create-from-mention: replace the typed @query with the token.
        const pending = pendingMentionRef.current;
        pendingMentionRef.current = null;
        setBibleForm(null);
        if (pending && pending.node.isConnected) {
          const text = pending.node.textContent ?? "";
          if (text.slice(pending.start, pending.start + 1) === "@") {
            const range = document.createRange();
            range.setStart(pending.node, pending.start);
            range.setEnd(pending.node, Math.min(pending.end, pending.node.length));
            setRightPanel(null);
            insertTokenAtRange(range, saved);
          }
        }
        // Created from the new-page picker: leave the blank page.
        if (pickerBibleReturnRef.current) {
          pickerBibleReturnRef.current = false;
          setRightPanel(null);
          if (chapters.length > 0) {
            const latest = [...chapters].sort((a, b) => b.number - a.number)[0];
            void goToPage(latest.number);
          } else {
            setPickerOpen(true);
          }
        }
      } catch {
        setBibleFormError(t.wrBibleLoadError);
      } finally {
        setBibleSaving(false);
      }
    },
    [bibleForm, bibleSaving, chapters, goToPage, insertTokenAtRange, markDirty, slug, t],
  );

  const removeBibleEntry = useCallback(
    async (entry: BibleEntry) => {
      const message = t.wrBibleDeleteConfirm.replace("{name}", entry.name);
      if (!(await confirm(message, { destructive: true }))) return;
      try {
        await deleteBibleEntry(slug, entry.id);
        setBibleEntries((prev) => prev.filter((e) => e.id !== entry.id));
        if (bibleForm?.id === entry.id) setBibleForm(null);
        setTokenPopover(null);
      } catch {
        setBibleError(true);
      }
    },
    [bibleForm, slug, t],
  );

  // Preview is its own full page (Maulana, 2026-12-15), not a modal
  // over the editor: flush autosave, hand the exact text over via
  // sessionStorage, and navigate to .../preview where Terbitkan and
  // Kembali ke Editor live.
  const openPreview = useCallback(async () => {
    // Private documents (Struktur Konflik/Outline/Catatan/Tokoh) are
    // not chapters: no preview, no publish (Maulana, 2026-12-15).
    if (snapshotRef.current.pageKind !== "chapter") return;
    const ok = await flushSave();
    if (!ok) {
      setToolsNotice(t.wrSaveError);
      return;
    }
    const snap = snapshotRef.current;
    const number =
      chapterNumberRef.current ??
      (Number.parseInt(snap.numberInput, 10) || 1);
    // Status dari lapisan AKSPEN, bukan settings warisan.
    const pubRow = akspenPub?.[number];
    const pubStatus = akspenStatusOf(akspenPub, number);
    const clean = stripChapterTitlePrefix(snap.title);
    const body = snap.structuredDoc
      ? structuredPreviewText(snap.structuredDoc, t)
      : serializeBody();
    try {
      sessionStorage.setItem(
        chapterPreviewKey(slug, chapterParam),
        JSON.stringify({
          novelTitle,
          body,
          heading:
            snap.pageKind === "document"
              ? snap.title.trim() || documentKindLabel(t, snap.documentKind)
              : formatChapterTitle(
                  snap.label,
                  number,
                  clean && !PLACEHOLDER_TITLES.includes(clean) ? clean : t.wrUntitled,
                ),
          authorNote: snap.pageKind === "chapter" ? snap.settings.authorNote : "",
          wordCount: countWords(body),
          isChapter: snap.pageKind === "chapter",
          isPublished: pubStatus === "published",
          isLocked: false,
          scheduledAt:
            pubStatus === "scheduled" ? (pubRow?.scheduledAt ?? null) : null,
          statusKnown: pubStatus !== null,
          hasPendingEdit: hasPendingEditRef.current,
        }),
      );
    } catch {
      // Preview page falls back to fetching the saved chapter.
    }
    router.push(localizedHref(`/studio/write/${slug}/${chapterParam}/preview`));
  }, [akspenPub, chapterParam, flushSave, novelTitle, router, localizedHref, serializeBody, slug, t]);

  // -------------------------------------------------------------------------
  // Typing: autoformat, smart quotes, paste, shortcuts
  // -------------------------------------------------------------------------

  const applyInlineAutoformat = useCallback(() => {
    const sel = window.getSelection();
    if (!sel?.isCollapsed || !sel.anchorNode || sel.anchorNode.nodeType !== 3) return;
    const node = sel.anchorNode as Text;
    const offset = sel.anchorOffset;
    const before = (node.textContent ?? "").slice(0, offset);
    const patterns: { regex: RegExp; tag: string }[] = [
      { regex: /\*\*([^\s*](?:[^*]*[^\s*])?)\*\*$/, tag: "strong" },
      { regex: /__([^\s_](?:[^_]*[^\s_])?)__$/, tag: "u" },
      { regex: /~~([^\s~](?:[^~]*[^\s~])?)~~$/, tag: "s" },
      { regex: /\*([^\s*](?:[^*]*[^\s*])?)\*$/, tag: "em" },
    ];
    for (const { regex, tag } of patterns) {
      const match = before.match(regex);
      if (!match) continue;
      const start = offset - match[0].length;
      // Don't turn the first closing * of **bold** into italic.
      if (tag === "em" && start > 0 && before[start - 1] === "*") continue;
      if (tag === "em" && before[start + 1] === "*") continue;
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, offset);
      range.deleteContents();
      const el = document.createElement(tag);
      el.textContent = match[1];
      range.insertNode(el);
      const caret = document.createRange();
      caret.setStartAfter(el);
      caret.collapse(true);
      sel.removeAllRanges();
      sel.addRange(caret);
      return;
    }
  }, []);

  const applySmartQuotes = useCallback(
    (data: string | null) => {
      if (!smartQuotes || (data !== '"' && data !== "'")) return;
      const sel = window.getSelection();
      if (!sel?.isCollapsed || !sel.anchorNode || sel.anchorNode.nodeType !== 3) return;
      const node = sel.anchorNode as Text;
      const offset = sel.anchorOffset;
      const text = node.textContent ?? "";
      if (text[offset - 1] !== data) return;
      const prevChar = offset >= 2 ? text[offset - 2] : "";
      const opening = prevChar === "" || /[\s("“—-]/.test(prevChar);
      const replacement =
        data === '"' ? (opening ? "“" : "”") : opening ? "‘" : "’";
      node.textContent = text.slice(0, offset - 1) + replacement + text.slice(offset);
      const caret = document.createRange();
      caret.setStart(node, offset);
      caret.collapse(true);
      sel.removeAllRanges();
      sel.addRange(caret);
    },
    [smartQuotes],
  );

  const dialogueOptions = dialogueMenu
    ? filterDialogueTags(lang, dialogueMenu.query).slice(0, 6)
    : [];

  const detectDialogue = useCallback(() => {
    const editor = editorRef.current;
    const sel = window.getSelection();
    if (!editor || !sel?.isCollapsed || !sel.anchorNode || sel.anchorNode.nodeType !== 3) {
      setDialogueMenu(null);
      return;
    }
    const node = sel.anchorNode as Text;
    if (!editor.contains(node)) {
      setDialogueMenu(null);
      return;
    }
    const before = (node.textContent ?? "").slice(0, sel.anchorOffset);
    const ctx = detectDialogueContext(before, lang);
    if (!ctx) {
      dialogueDismissedRef.current = null;
      setDialogueMenu(null);
      return;
    }
    if (dialogueDismissedRef.current === before) {
      setDialogueMenu(null);
      return;
    }
    const range = document.createRange();
    range.setStart(node, sel.anchorOffset);
    range.collapse(true);
    let rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0 && node.parentElement) {
      rect = node.parentElement.getBoundingClientRect();
    }
    const vp = viewportSize();
    const placed = placeMenu(rect, vp.width, vp.height, 260, 300);
    setDialogueMenu((prev) => ({
      stage: ctx.stage,
      query: ctx.query,
      index:
        prev && prev.stage === ctx.stage && prev.query === ctx.query ? prev.index : 0,
      node,
      replaceStart: ctx.replaceStart,
      hadSpace: /\s$/.test(before.slice(0, ctx.replaceStart)) || ctx.query.length > 0,
      x: placed.x,
      y: placed.y,
      maxHeight: placed.maxHeight,
    }));
  }, [lang]);

  const chooseDialogue = useCallback(
    (value: string) => {
      if (!dialogueMenu || !dialogueMenu.node.isConnected) return;
      const { node, replaceStart, stage, hadSpace } = dialogueMenu;
      const sel = window.getSelection();
      const range = document.createRange();
      range.setStart(node, Math.min(replaceStart, node.length));
      if (stage === "comma") {
        // Comma trigger: replace ",query" with the ready-made
        // `"," {tag} ` format, caret inside the quotes so the
        // author just types the dialogue (name via @ if wanted).
        range.setEnd(
          node,
          Math.min(replaceStart + 1 + dialogueMenu.query.length, node.length),
        );
        sel?.removeAllRanges();
        sel?.addRange(range);
        const plan = planDialogueTagInsert("", value, smartQuotes);
        document.execCommand("insertText", false, plan.text);
        const caret = window.getSelection();
        const caretBack = plan.text.length - plan.caretOffset;
        if (
          caret?.anchorNode?.nodeType === 3 &&
          caret.anchorOffset >= caretBack
        ) {
          caret.collapse(caret.anchorNode, caret.anchorOffset - caretBack);
        }
      } else if (stage === "quoteComma") {
        // Author typed the comma after the closing quote
        // ("Pergi sana",): rewrite `",` (+ spaces/query) into
        // `," {tag} ` — just the tag is added, their comma moves
        // inside the quote, no duplicated `,"`.
        const quoteChar = (node.textContent ?? "")[replaceStart] ?? '"';
        range.setEnd(
          node,
          Math.min(
            replaceStart + 2 + dialogueMenu.query.length +
              ((node.textContent ?? "")
                .slice(replaceStart + 2)
                .match(/^\s*/)?.[0].length ?? 0),
            node.length,
          ),
        );
        sel?.removeAllRanges();
        sel?.addRange(range);
        document.execCommand(
          "insertText",
          false,
          quoteCommaInsertText(quoteChar, value),
        );
      } else {
        range.setEnd(node, Math.min(replaceStart + dialogueMenu.query.length, node.length));
        sel?.removeAllRanges();
        sel?.addRange(range);
        document.execCommand(
          "insertText",
          false,
          tagInsertText(value, hadSpace),
        );
      }
      setDialogueMenu(null);
      markDirty();
    },
    [dialogueMenu, markDirty, smartQuotes],
  );

  // Dialog button (mobile bar + desktop rail): type the comma
  // trigger for the author — with a leading space when the caret
  // sits right after a word — then let detection open the tag menu.
  const openDialogueHelper = useCallback(() => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();
    const sel = window.getSelection();
    const inEditor = sel?.anchorNode && editor.contains(sel.anchorNode);
    if (!inEditor) {
      const saved = savedRangeRef.current;
      if (saved && editor.contains(saved.startContainer)) {
        sel?.removeAllRanges();
        sel?.addRange(saved.cloneRange());
      }
    }
    const node = window.getSelection()?.anchorNode;
    const offset = window.getSelection()?.anchorOffset ?? 0;
    const before =
      node?.nodeType === 3 ? (node.textContent ?? "").slice(0, offset) : "";
    const needsSpace = before.length > 0 && !/\s$/.test(before);
    insertTextAtCaret(needsSpace ? " ," : ",");
    window.setTimeout(detectDialogue, 0);
  }, [detectDialogue, insertTextAtCaret]);

  // Auto-pair (brackets/quotes) shared by keydown (desktop) and
  // beforeinput (mobile virtual keyboards, where keydown reports
  // key="Unidentified" and only beforeinput/input carry the typed
  // character). Desktop: keydown preventDefault stops beforeinput,
  // so the pair is never inserted twice. Also works when the caret
  // sits in an empty paragraph (anchor is the <p>, not a text node)
  // — previously that silently skipped pairing at paragraph start.
  const handleAutoPair = useCallback(
    (key: string, preventDefault: () => void): boolean => {
      const sel = window.getSelection();
      const editor = editorRef.current;
      if (!sel?.rangeCount || !editor || !sel.anchorNode) return false;
      if (!editor.contains(sel.anchorNode)) return false;
      const range = sel.getRangeAt(0);
      const node = sel.anchorNode;
      const inText = node.nodeType === 3;
      const text = inText ? (node.textContent ?? "") : "";
      const offset = inText ? sel.anchorOffset : 0;
      const action = autoPairDecision({
        key,
        before: inText && offset > 0 ? text[offset - 1] : "",
        after: inText && offset < text.length ? text[offset] : "",
        hasSelection: !sel.isCollapsed,
        smartQuotes,
        unmatchedQuote: (() => {
          const blockText = currentBlock()?.textContent ?? "";
          const smartOpens = (blockText.match(/“/g) ?? []).length;
          const smartCloses = (blockText.match(/”/g) ?? []).length;
          const straight = (blockText.match(/"/g) ?? []).length;
          return smartOpens > smartCloses || straight % 2 === 1;
        })(),
      });
      if (action.kind === "insert-pair") {
        preventDefault();
        document.execCommand("insertText", false, action.open + action.close);
        const caret = window.getSelection();
        if (caret?.anchorNode?.nodeType === 3 && caret.anchorOffset > 0) {
          caret.collapse(caret.anchorNode, caret.anchorOffset - 1);
        }
        markDirty();
        return true;
      }
      if (action.kind === "overtype" && inText) {
        preventDefault();
        sel.collapse(node, offset + 1);
        // No input event follows a preventDefault, so run the
        // dialogue/menu detection manually — this is the ," moment.
        window.setTimeout(() => {
          detectMenu();
          detectDialogue();
        }, 0);
        return true;
      }
      if (action.kind === "delete-pair" && inText) {
        preventDefault();
        const del = document.createRange();
        del.setStart(node, offset - 1);
        del.setEnd(node, offset + 1);
        sel.removeAllRanges();
        sel.addRange(del);
        document.execCommand("delete");
        markDirty();
        return true;
      }
      if (action.kind === "wrap") {
        preventDefault();
        const endRange = range.cloneRange();
        endRange.collapse(false);
        endRange.insertNode(document.createTextNode(action.close));
        const startRange = range.cloneRange();
        startRange.collapse(true);
        const openNode = document.createTextNode(action.open);
        startRange.insertNode(openNode);
        const inner = document.createRange();
        inner.setStartAfter(openNode);
        inner.setEndBefore(endRange.startContainer);
        sel.removeAllRanges();
        sel.addRange(inner);
        markDirty();
        return true;
      }
      return false;
    },
    [currentBlock, detectDialogue, detectMenu, markDirty, smartQuotes],
  );

  // beforeinput: the reliable typed-character channel on mobile.
  // Handles auto-pair, pair-backspace, and Enter leaving
  // heading/quote blocks (mobile Enter may not keydown).
  const onEditorBeforeInput = useCallback(
    (e: FormEvent<HTMLDivElement>) => {
      const native = e.nativeEvent as InputEvent;
      if (native.isComposing) return;
      if (native.inputType === "insertText" && native.data?.length === 1) {
        handleAutoPair(native.data, () => e.preventDefault());
        return;
      }
      if (native.inputType === "deleteContentBackward") {
        if (guardBoxBoundaryDelete(false)) {
          e.preventDefault();
          return;
        }
        handleAutoPair("Backspace", () => e.preventDefault());
        return;
      }
      if (native.inputType === "deleteContentForward") {
        if (guardBoxBoundaryDelete(true)) e.preventDefault();
        return;
      }
      if (native.inputType === "insertParagraph") {
        if (handleBoxEnter()) {
          e.preventDefault();
          return;
        }
        const block = currentBlock();
        if (!block) return;
        const blockText = (block.textContent ?? "").trim();
        const atEnd =
          caretOffsetInBlock(block) >= (block.textContent ?? "").length;
        if (blockText === "***") {
          e.preventDefault();
          block.innerHTML = "<br>";
          insertDivider();
          return;
        }
        const kind = block.dataset.kind;
        if (
          (kind === "heading" || kind === "quote") &&
          atEnd
        ) {
          e.preventDefault();
          const next = document.createElement("p");
          next.dataset.kind = "paragraph";
          next.innerHTML = "<br>";
          block.after(next);
          placeCaret(next, 0);
          markDirty();
        }
      }
    },
    [caretOffsetInBlock, currentBlock, guardBoxBoundaryDelete, handleAutoPair, handleBoxEnter, insertDivider, markDirty, placeCaret],
  );

  const setTypewriterPause = useCallback((event: TypewriterPauseEvent) => {
    typewriterPausedRef.current = nextTypewriterPaused(
      typewriterPausedRef.current,
      event,
    );
  }, []);

  const caretAtWritingPosition = useCallback((): boolean => {
    const editor = editorRef.current;
    const block = currentBlock();
    if (!editor || !block) return false;
    const blocks = Array.from(editor.children);
    return isWritingPosition(
      blocks.indexOf(block),
      blocks.length,
      caretOffsetInBlock(block),
      (block.textContent ?? "").length,
    );
  }, [caretOffsetInBlock, currentBlock]);

  // Typewriter centering is ALWAYS on (Maulana: "itu mah wajib
  // kali") — no toggle, icon, or command. The active caret LINE
  // (not the whole paragraph) is kept at the vertical center of
  // the writing area with a smooth scroll; a small deadzone keeps
  // same-line typing from jittering. Smart pause: manual scroll
  // up / caret into earlier text pauses it for review; typing,
  // returning to the writing position, or End resumes it.
  const centerCaretLine = useCallback(() => {
    if (typewriterPausedRef.current) return;
    const editor = editorRef.current;
    const scroller = scrollRef.current;
    const sel = window.getSelection();
    if (!editor || !scroller || !sel?.anchorNode) return;
    if (!editor.contains(sel.anchorNode)) return;
    const range = document.createRange();
    range.setStart(sel.anchorNode, sel.anchorOffset);
    range.collapse(true);
    let rect = range.getBoundingClientRect();
    if (rect.height === 0 && sel.anchorNode.parentElement) {
      rect = sel.anchorNode.parentElement.getBoundingClientRect();
    }
    const view = scroller.getBoundingClientRect();
    const delta = rect.top + rect.height / 2 - (view.top + view.height / 2);
    if (Math.abs(delta) > 18) {
      programmaticScrollAtRef.current = Date.now();
      scroller.scrollBy({ top: delta, behavior: "smooth" });
    }
  }, []);

  // Writing micro-helpers (lib/microHelpers.ts): autocorrect-style
  // transforms on space/punctuation, inside the current text node
  // only so markup and bible tokens are never rewritten. The
  // pre-transform body is pushed to history first, so one undo
  // reverts just the transform.
  const applyMicroAtCaret = useCallback((typed: string) => {
    if (!/^[ .,!?;:%]$/.test(typed)) return;
    const sel = window.getSelection();
    if (!sel?.isCollapsed || !sel.anchorNode || sel.anchorNode.nodeType !== 3) {
      return;
    }
    const node = sel.anchorNode as Text;
    const block = currentBlock();
    if (!block || block.classList.contains("nv-box")) return;
    const text = node.textContent ?? "";
    const caret = sel.anchorOffset;
    // The dialogue comma trigger (" ," after a word) must keep its
    // space or detectDialogueContext never sees it.
    if (typed === "," && /(^|\s),$/.test(text.slice(0, caret))) return;
    const fixed = applyMicroHelpers(text, caret, microSettingsRef.current);
    if (!fixed || fixed.text === text) return;
    historyRef.current.push(serializeBody());
    node.textContent = fixed.text;
    const range = document.createRange();
    range.setStart(node, Math.min(fixed.caret, node.length));
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
    setHistoryState({
      canUndo: historyRef.current.canUndo(),
      canRedo: historyRef.current.canRedo(),
    });
  }, [currentBlock, serializeBody]);

  // Character-name autocomplete: typing a Tokoh prefix offers to
  // link it as a bible token (Tab/click accepts, Esc dismisses).
  const detectNameSuggest = useCallback(() => {
    if (!nameSuggestEnabledRef.current) {
      setNameSuggest(null);
      return;
    }
    const editor = editorRef.current;
    const sel = window.getSelection();
    if (!editor || !sel?.isCollapsed || !sel.anchorNode || sel.anchorNode.nodeType !== 3) {
      setNameSuggest(null);
      return;
    }
    const node = sel.anchorNode as Text;
    if (!editor.contains(node)) {
      setNameSuggest(null);
      return;
    }
    const block = currentBlock();
    if (!block || block.classList.contains("nv-box")) {
      setNameSuggest(null);
      return;
    }
    const text = node.textContent ?? "";
    const caret = sel.anchorOffset;
    const characters = bibleEntriesRef.current.filter(
      (entry) => entry.kind === "character",
    );
    const suggestions = suggestCharacterNamesAtCaret(
      text,
      caret,
      characters.map((entry) => ({ id: entry.id, name: entry.name })),
    ).filter((suggestion) => !suggestion.exactMatch);
    if (suggestions.length === 0) {
      setNameSuggest(null);
      return;
    }
    const prefix = suggestions[0].matchedPrefix;
    if (nameSuggestDismissedRef.current === `${prefix}@${caret}`) {
      setNameSuggest(null);
      return;
    }
    const range = document.createRange();
    range.setStart(node, caret);
    range.collapse(true);
    let rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0 && node.parentElement) {
      rect = node.parentElement.getBoundingClientRect();
    }
    setNameSuggest((prev) => ({
      suggestions,
      index:
        prev && prev.node === node && prev.end === caret
          ? Math.min(prev.index, suggestions.length - 1)
          : 0,
      node,
      start: caret - prefix.length,
      end: caret,
      ...(() => {
        const vp = viewportSize();
        const placed = placeMenu(rect, vp.width, vp.height, 280, 280);
        return { x: placed.x, y: placed.y, maxHeight: placed.maxHeight };
      })(),
    }));
  }, [currentBlock]);

  const acceptNameSuggest = useCallback(
    (suggestion: CharacterSuggestion) => {
      if (!nameSuggest || !nameSuggest.node.isConnected) return;
      const entry = bibleEntriesRef.current.find(
        (candidate) => candidate.id === suggestion.id,
      );
      const { node, start, end } = nameSuggest;
      setNameSuggest(null);
      if (!entry) return;
      const range = document.createRange();
      range.setStart(node, Math.min(start, node.length));
      range.setEnd(node, Math.min(end, node.length));
      insertTokenAtRange(range, entry);
    },
    [insertTokenAtRange, nameSuggest],
  );

  const onEditorInput = useCallback(
    (e: FormEvent<HTMLDivElement>) => {
      const native = e.nativeEvent as InputEvent;
      if (native.inputType === "insertText") {
        applySmartQuotes(native.data);
        applyInlineAutoformat();
        if (native.data && native.data.length === 1) {
          applyMicroAtCaret(native.data);
        }
        // Block autoformat after space — desktop keydown handles it
        // before the space lands; mobile keyboards only reach here.
        if (native.data === " ") {
          const block = currentBlock();
          const blockText = (block?.textContent ?? "").trim();
          const atEnd =
            block !== null &&
            caretOffsetInBlock(block) >= (block.textContent ?? "").length;
          if (block && atEnd) {
            if (/^#{1,6}$/.test(blockText)) {
              block.innerHTML = "<br>";
              placeCaret(convertBlock(block, "heading"), 0);
            } else if (blockText === ">") {
              block.innerHTML = "<br>";
              placeCaret(convertBlock(block, "quote"), 0);
            } else if (blockText === "-") {
              block.textContent = "• ";
              placeCaret(block, 2);
            } else if (blockText === "***") {
              block.innerHTML = "<br>";
              insertDivider();
            }
          }
        }
      }
      detectMenu();
      detectDialogue();
      detectNameSuggest();
      // Typing new text resumes centering after a review pause.
      if (
        native.inputType === "insertText" ||
        native.inputType === "insertParagraph" ||
        native.inputType === "insertFromPaste"
      ) {
        setTypewriterPause("type");
      }
      centerCaretLine();
      syncStatusBars();
      setIsEmpty((editorRef.current?.textContent ?? "").trim().length === 0);
      markDirty();
    },
    [
      applyInlineAutoformat,
      applyMicroAtCaret,
      applySmartQuotes,
      caretOffsetInBlock,
      centerCaretLine,
      convertBlock,
      currentBlock,
      detectDialogue,
      detectMenu,
      detectNameSuggest,
      insertDivider,
      markDirty,
      placeCaret,
      setTypewriterPause,
      syncStatusBars,
    ],
  );

  const onEditorKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLDivElement>) => {
      // Character-name autocomplete: Tab accepts, arrows pick, Esc
      // dismisses (Enter stays a paragraph break).
      if (nameSuggest && !menu && !dialogueMenu) {
        if (e.key === "Tab") {
          e.preventDefault();
          acceptNameSuggest(
            nameSuggest.suggestions[
              Math.min(nameSuggest.index, nameSuggest.suggestions.length - 1)
            ],
          );
          return;
        }
        if (e.key === "Escape") {
          e.preventDefault();
          nameSuggestDismissedRef.current = `${nameSuggest.suggestions[0]?.matchedPrefix ?? ""}@${nameSuggest.end}`;
          setNameSuggest(null);
          return;
        }
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          setNameSuggest((prev) =>
            prev
              ? {
                  ...prev,
                  index:
                    (prev.index +
                      (e.key === "ArrowDown" ? 1 : -1) +
                      prev.suggestions.length) %
                    prev.suggestions.length,
                }
              : prev,
          );
          return;
        }
      }
      // Menu navigation wins over everything else.
      if (menu) {
        const optionsCount =
          menu.kind === "mention" ? mentionOptions.length : menuCommands.length;
        if (isMenuNavKey(e.key)) {
          e.preventDefault();
          const key = e.key;
          setMenu((prev) =>
            prev
              ? { ...prev, index: nextMenuIndex(prev.index, key, optionsCount) }
              : prev,
          );
          return;
        }
        if (e.key === "Enter" || e.key === "Tab") {
          if (optionsCount > 0) {
            e.preventDefault();
            const index = Math.min(menu.index, optionsCount - 1);
            if (menu.kind === "mention") selectMention(mentionOptions[index]);
            else executeCommand(menuCommands[index]);
            return;
          }
          setMenu(null);
        }
        if (e.key === "Escape") {
          e.preventDefault();
          setMenu(null);
          return;
        }
      }

      if (dialogueMenu) {
        // Esc always cancels (comma stays literal), even when the
        // typed filter matches no tag.
        if (e.key === "Escape") {
          e.preventDefault();
          const sel = window.getSelection();
          if (sel?.anchorNode?.nodeType === 3) {
            dialogueDismissedRef.current = (
              sel.anchorNode.textContent ?? ""
            ).slice(0, sel.anchorOffset);
          }
          setDialogueMenu(null);
          return;
        }
      }
      if (dialogueMenu && dialogueOptions.length > 0) {
        if (isMenuNavKey(e.key)) {
          e.preventDefault();
          const key = e.key;
          setDialogueMenu((prev) =>
            prev
              ? {
                  ...prev,
                  index: nextMenuIndex(prev.index, key, dialogueOptions.length),
                }
              : prev,
          );
          return;
        }
        if (e.key === "Enter" || e.key === "Tab") {
          e.preventDefault();
          chooseDialogue(
            dialogueOptions[Math.min(dialogueMenu.index, dialogueOptions.length - 1)],
          );
          return;
        }
      }

      if (e.key === "PageDown" || e.key === "PageUp") {
        const scroller = scrollRef.current;
        if (scroller) {
          e.preventDefault();
          if (e.key === "PageUp") setTypewriterPause("manualScrollUp");
          programmaticScrollAtRef.current = Date.now();
          scroller.scrollBy({
            top:
              (e.key === "PageDown" ? 1 : -1) *
              Math.max(240, scroller.clientHeight * 0.9),
            behavior: "smooth",
          });
          return;
        }
      }
      if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
        e.preventDefault();
        moveBlock(e.key === "ArrowUp" ? -1 : 1);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        exec(e.shiftKey ? "redo" : "undo");
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        exec("redo");
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
        e.preventDefault();
        duplicateBlock();
        return;
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        ["b", "i", "u"].includes(e.key.toLowerCase())
      ) {
        e.preventDefault();
        const command =
          e.key.toLowerCase() === "b"
            ? "bold"
            : e.key.toLowerCase() === "i"
              ? "italic"
              : "underline";
        try {
          document.execCommand(command);
        } catch {
          // Unsupported: ignore.
        }
        markDirty();
        return;
      }

      // Backspace/Delete at a box boundary never merges narration
      // into the box or eats the box.
      if (
        (e.key === "Backspace" || e.key === "Delete") &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        guardBoxBoundaryDelete(e.key === "Delete")
      ) {
        e.preventDefault();
        return;
      }

      // Auto-pair brackets/quotes (lib/autoPair.ts). Desktop path;
      // mobile keyboards reach the same handler via beforeinput.
      if (
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.nativeEvent.isComposing &&
        (e.key.length === 1 || e.key === "Backspace")
      ) {
        if (handleAutoPair(e.key, () => e.preventDefault())) return;
      }

      const block = currentBlock();
      if (!block) return;
      const blockText = (block.textContent ?? "").trim();
      const atEnd = caretOffsetInBlock(block) >= (block.textContent ?? "").length;

      if (e.key === " " && atEnd) {
        if (/^#{1,6}$/.test(blockText)) {
          e.preventDefault();
          block.innerHTML = "<br>";
          const converted = convertBlock(block, "heading");
          placeCaret(converted, 0);
          markDirty();
          return;
        }
        if (blockText === ">") {
          e.preventDefault();
          block.innerHTML = "<br>";
          const converted = convertBlock(block, "quote");
          placeCaret(converted, 0);
          markDirty();
          return;
        }
        if (blockText === "-") {
          e.preventDefault();
          block.textContent = "• ";
          placeCaret(block, 2);
          markDirty();
          return;
        }
        if (blockText === "***") {
          e.preventDefault();
          block.innerHTML = "<br>";
          insertDivider();
          return;
        }
      }
      if (e.key === "Enter" && !e.shiftKey) {
        if (handleBoxEnter()) {
          e.preventDefault();
          return;
        }
        if (blockText === "***") {
          e.preventDefault();
          block.innerHTML = "<br>";
          insertDivider();
          return;
        }
        const kind = block.dataset.kind;
        if ((kind === "heading" || kind === "quote") && atEnd) {
          e.preventDefault();
          const next = document.createElement("p");
          next.dataset.kind = "paragraph";
          next.innerHTML = "<br>";
          block.after(next);
          placeCaret(next, 0);
          markDirty();
          return;
        }
      }
    },
    [
      caretOffsetInBlock,
      chooseDialogue,
      convertBlock,
      dialogueMenu,
      dialogueOptions,
      currentBlock,
      duplicateBlock,
      exec,
      executeCommand,
      guardBoxBoundaryDelete,
      handleBoxEnter,
      menuCommands,
      insertDivider,
      markDirty,
      mentionOptions,
      menu,
      moveBlock,
      acceptNameSuggest,
      handleAutoPair,
      nameSuggest,
      placeCaret,
      selectMention,
      setTypewriterPause,
    ],
  );

  const onEditorKeyUp = useCallback(
    (e: ReactKeyboardEvent<HTMLDivElement>) => {
      if (e.key === "ArrowUp" || e.key === "ArrowLeft" || e.key === "Home") {
        // Caret into earlier text: pause, let them read/edit above.
        setTypewriterPause("caretEarlier");
        return;
      }
      if (e.key === "End") {
        setTypewriterPause("pressEnd");
        centerCaretLine();
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowRight") {
        if (caretAtWritingPosition()) {
          setTypewriterPause("caretAtWritingPosition");
        }
        centerCaretLine();
      }
    },
    [caretAtWritingPosition, centerCaretLine, setTypewriterPause],
  );

  const onEditorPaste = useCallback(
    (e: React.ClipboardEvent<HTMLDivElement>) => {
      e.preventDefault();
      const text = e.clipboardData.getData("text/plain");
      if (!text) return;
      const lines = text
        .replace(/\r\n/g, "\n")
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
      if (lines.length === 0) return;
      const block = currentBlock();
      // First line goes in at the caret (markup parsed, HTML escaped);
      // remaining lines become new blocks after the current one.
      // Baris gambar bab hasil paste jadi figure inline beneran,
      // bukan teks markdown/URL mentah di editor.
      if ((lines[0].startsWith("::") || isChapterImageLine(lines[0])) && block) {
        const holder = document.createElement("div");
        holder.innerHTML = blockToHtml(lines[0], lang);
        const el = holder.firstElementChild as HTMLElement;
        if (el.classList.contains("nv-box") || el.classList.contains("nv-chapter-image")) {
          if ((block.textContent ?? "").trim().length === 0) block.replaceWith(el);
          else block.after(el);
          let anchor: HTMLElement = el;
          for (const line of lines.slice(1)) {
            const h = document.createElement("div");
            h.innerHTML = blockToHtml(line, lang);
            const next = h.firstElementChild as HTMLElement;
            anchor.after(next);
            anchor = next;
          }
          ensureEscapeAround(el);
          if (el.classList.contains("nv-chapter-image") && lines.length === 1) {
            selectChapterImage(el);
            const next = el.nextElementSibling;
            if (next instanceof HTMLElement && next.dataset.kind === "paragraph") {
              placeCaret(next, 0);
            }
          } else {
            placeCaret(anchor, (anchor.textContent ?? "").length);
          }
          markDirty();
          return;
        }
      }
      document.execCommand("insertHTML", false, inlineToHtml(lines[0].replace(/^(##?|>|::center::)\s+/, "")));
      if (lines.length > 1 && block) {
        let anchor: HTMLElement = block;
        for (const line of lines.slice(1)) {
          const holder = document.createElement("div");
          holder.innerHTML = blockToHtml(line, lang);
          const el = holder.firstElementChild as HTMLElement;
          anchor.after(el);
          anchor = el;
        }
        placeCaret(anchor, (anchor.textContent ?? "").length);
      }
      markDirty();
    },
    [currentBlock, ensureEscapeAround, lang, markDirty, placeCaret, selectChapterImage],
  );

  // Selection tracking: rail active states + saved range for inserts.
  useEffect(() => {
    let raf = 0;
    function onSelectionChange() {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const editor = editorRef.current;
        const sel = window.getSelection();
        if (!editor || !sel?.rangeCount || !sel.anchorNode) return;
        if (!editor.contains(sel.anchorNode)) {
          // Caret left the editor: no box stays selected and the
          // customization toolbar swaps back to writing tools.
          editor.querySelectorAll<HTMLElement>(".nv-box").forEach((box) => {
            if (box.dataset.active !== "false") box.dataset.active = "false";
          });
          syncSelectedBox(null);
          return;
        }
        savedRangeRef.current = sel.getRangeAt(0).cloneRange();
        const block = currentBlock();
        // The selected text box (bubble object) gets the ice
        // outline and the customization toolbar.
        editor.querySelectorAll<HTMLElement>(".nv-box").forEach((box) => {
          const active = box === block ? "true" : "false";
          if (box.dataset.active !== active) box.dataset.active = active;
        });
        syncSelectedBox(
          block?.classList.contains("nv-box") ? block : null,
        );
        if (block) {
          const index = Array.from(editor.children).indexOf(block);
          if (index >= 0 && index !== activeBlockRef.current) {
            activeBlockRef.current = index;
            setActiveBlockIndex(index);
          }
        }
        scheduleResumeSave();
        let bold = false;
        let italic = false;
        let underline = false;
        let strike = false;
        try {
          bold = document.queryCommandState("bold");
          italic = document.queryCommandState("italic");
          underline = document.queryCommandState("underline");
          strike = document.queryCommandState("strikeThrough");
        } catch {
          // queryCommandState unsupported: rail just shows inactive.
        }
        setMarks({
          bold,
          italic,
          underline,
          strike,
          kind: (block?.dataset.kind as BlockKind) || "paragraph",
          align: isTextAlign(block?.dataset.align)
            ? block.dataset.align
            : defaultAlignForKind(block?.dataset.kind ?? "paragraph"),
        });
        // Synonym toolbar: a single selected word with thesaurus
        // hits offers replacements right at the selection.
        if (
          !sel.isCollapsed &&
          sel.anchorNode.nodeType === 3 &&
          sel.focusNode === sel.anchorNode
        ) {
          const range = sel.getRangeAt(0);
          const word = range.toString().trim();
          if (/^[\p{L}'’-]+$/u.test(word)) {
            const result = lookupSynonyms(word, lang);
            if (result && result.synonyms.length > 0) {
              const rect = range.getBoundingClientRect();
              setSynonymPopup((prev) =>
                prev &&
                prev.word === word &&
                prev.node === (range.startContainer as Text) &&
                prev.start === range.startOffset
                  ? prev
                  : {
                      word,
                      synonyms: result.synonyms.slice(0, 8),
                      node: range.startContainer as Text,
                      start: range.startOffset,
                      end: range.endOffset,
                      x: Math.max(
                        8,
                        Math.min(rect.left, window.innerWidth - 328),
                      ),
                      y: Math.min(rect.bottom + 8, window.innerHeight - 220),
                    },
              );
            } else {
              setSynonymPopup(null);
            }
          } else {
            setSynonymPopup(null);
          }
        } else if (sel.isCollapsed) {
          setSynonymPopup(null);
        }
      });
    }
    document.addEventListener("selectionchange", onSelectionChange);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("selectionchange", onSelectionChange);
    };
  }, [currentBlock, lang, scheduleResumeSave, syncSelectedBox]);

  // Focus mode polish: optionally dim every paragraph except the
  // active one, with a smooth opacity transition. The editor DOM is
  // uncontrolled, so this paints inline styles on its block children
  // and clears them when dimming turns off.
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const dim = focusMode && comfort.dimInactiveParagraphs;
    Array.from(editor.children).forEach((child, i) => {
      const el = child as HTMLElement;
      el.style.transition = "opacity 350ms ease";
      el.style.opacity = dim && i !== activeBlockIndex ? "0.32" : "";
    });
  }, [activeBlockIndex, comfort.dimInactiveParagraphs, focusMode, loadState, pageKind]);

  // Global shortcuts for the editor page.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const inField =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        Boolean(target?.isContentEditable);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void saveNow({ manual: true });
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setRightPanel("findReplace");
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setFocusMode((prev) => !prev);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "/") {
        e.preventDefault();
        void flushAndNavigateRef.current("/panduan/studio", lang === "id" ? "Panduan Editor" : "Editor Guide");
        return;
      }
      if (e.key === "?" && !inField) {
        e.preventDefault();
        void flushAndNavigateRef.current("/panduan/studio", lang === "id" ? "Panduan Editor" : "Editor Guide");
        return;
      }
      if (e.key === "Escape") {
        // Dialog Terbitkan Bab closes first; drawer/focus stay.
        if (publishDialog) {
          if (!publishBusy) setPublishDialog(null);
        }
        // Chapter ⋯ menu closes next; the drawer stays open.
        else if (chapterMenu) setChapterMenu(null);
        else if (pickerOpen) cancelNewPage();
        else if (pinPickerOpen) setPinPickerOpen(false);
        else if (boxMenuOpen) setBoxMenuOpen(false);
        else if (menu) setMenu(null);
        else if (tokenPopover) setTokenPopover(null);
        else if (preview) setPreview(null);
        else if (rightPanel) setRightPanel(null);
        else if (pinnedMobileOpen) setPinnedMobileOpen(false);
        else if (sidebarOpen) setSidebarOpen(false);
        else if (focusMode) setFocusMode(false);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [
    cancelNewPage,
    boxMenuOpen,
    chapterMenu,
    focusMode,
    menu,
    pickerOpen,
    pinPickerOpen,
    pinnedMobileOpen,
    preview,
    publishBusy,
    publishDialog,
    rightPanel,
    router, localizedHref,
    saveNow,
    sidebarOpen,
    tokenPopover,
  ]);

  // Click outside closes menu/popover.
  useEffect(() => {
    if (!menu && !tokenPopover && !synonymPopup && !nameSuggest && !boxMenuOpen) return;
    function onDown(e: MouseEvent) {
      const target = e.target as HTMLElement;
      if (target.closest("[data-editor-menu]")) return;
      if (target.closest("[data-box-menu]")) {
        // Clicking the Kotak toggle itself toggles via its handler;
        // clicks inside the panel keep it open until an item runs.
        return;
      }
      setBoxMenuOpen(false);
      if (target.closest(".nv-bible-token")) return;
      setMenu(null);
      setTokenPopover(null);
      setSynonymPopup(null);
      setNameSuggest(null);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [boxMenuOpen, menu, nameSuggest, synonymPopup, tokenPopover]);

  const openTokenPopover = useCallback(
    (token: HTMLElement) => {
      const id = token.dataset.bibleId ?? "";
      const name = token.dataset.bibleName ?? token.textContent ?? "";
      const entry = bibleEntries.find((e) => e.id === id) ?? null;
      const rect = token.getBoundingClientRect();
      setTokenPopover({
        entry,
        name,
        x: Math.max(8, Math.min(rect.left, window.innerWidth - 328)),
        y: Math.min(rect.bottom + 8, window.innerHeight - 240),
      });
    },
    [bibleEntries],
  );

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  if (authLoading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-white dark:bg-graphite">
        <LogoLoader label={t.wrLoading} />
      </div>
    );
  }
  if (!user || loadState === "login") {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-white px-4 dark:bg-graphite">
        <Logo />
        <p className="mt-4 max-w-md text-center font-semibold text-ink/70 dark:text-white/70">
          {t.wrLoginBody}
        </p>
        <LoginPrompt next={`/studio/write/${slug}/${chapterParam}`} />
      </div>
    );
  }
  if (loadState === "error" || loadState === "notfound") {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-white px-4 text-center dark:bg-graphite">
        <Logo />
        <p role="alert" className="mt-6 max-w-md font-semibold text-ink/80 dark:text-white/80">
          {loadState === "notfound"
            ? t.notFoundTitle
            : loadTimedOut
              ? s2(
                  "loadTimeout",
                  "Editor terlalu lama dimuat, jadi berhenti menunggu. Teks di server tidak berubah — coba muat lagi.",
                  "The editor took too long to load, so it stopped waiting. Nothing on the server changed — try loading again.",
                )
              : t.wrLoadError}
        </p>
        <div className="mt-5 flex gap-3">
          <button
            type="button"
            onClick={retryLoad}
            className="aks-btn-primary !px-5 text-sm"
          >
            {t.retry}
          </button>
          <Link href={`/studio/novels/${slug}`} className="aks-btn-secondary !px-5 text-sm">
            {t.wrBackToStudio}
          </Link>
        </div>
      </div>
    );
  }

  // Until loadState is "ready" there is nothing saved to report:
  // show no save status at all rather than the previous page's.
  const saveStatusText =
    loadState !== "ready"
      ? ""
      : saveStatus === "saving"
        ? t.wrSaving
        : saveStatus === "dirty"
          ? t.wrUnsaved
          : saveStatus === "saved" && lastSavedAt
            ? t.wrSavedAt.replace(
                "{time}",
                lastSavedAt.toLocaleTimeString(lang === "id" ? "id-ID" : "en-US", {
                  hour: "2-digit",
                  minute: "2-digit",
                }),
              )
            : saveStatus === "error"
              ? s2("saveFailedShort", "Gagal menyimpan", "Save failed")
              : "";
  // Top bar: no "Tersimpan HH.MM" (Rizieq) — that lives under the
  // chapter title only. The bar still surfaces loading / saving /
  // unsaved / save-failed so a failed save is never silent.
  const topSaveStatusText =
    loadState !== "ready"
      ? t.wrLoading
      : saveStatus === "saving" || saveStatus === "dirty" || saveStatus === "error"
        ? saveStatusText
        : "";
  const targetPercent =
    settings.wordTarget > 0
      ? Math.min(100, Math.round((wordCount / settings.wordTarget) * 100))
      : 0;
  const numberless = ["prolog", "prologue", "epilog", "epilogue"].includes(
    label.trim().toLowerCase(),
  );

  // Cycling format button state: icon+label follow the active
  // mode (Normal/Tebal/Miring/Garis bawah), one click advances.
  const formatMode = inlineFormatMode(marks);
  const formatModeLabel = INLINE_FORMAT_LABELS[formatMode][lang];
  const formatCycleHint =
    lang === "id"
      ? "klik untuk ganti format: Tebal → Miring → Garis bawah → Normal"
      : "click to cycle format: Bold → Italic → Underline → Normal";
  const formatModeIcon =
    formatMode === "bold" ? (
      <span aria-hidden="true" className="text-[17px] font-semibold leading-none">B</span>
    ) : formatMode === "italic" ? (
      <span aria-hidden="true" className="font-reader text-[18px] italic leading-none">I</span>
    ) : formatMode === "underline" ? (
      <span aria-hidden="true" className="text-[17px] leading-none underline decoration-2 underline-offset-4">U</span>
    ) : (
      <span aria-hidden="true" className="text-[17px] leading-none">A</span>
    );

  const railButton = (
    labelText: string,
    content: ReactNode,
    onClick: () => void,
    active = false,
    disabled = false,
    marker?: string,
  ) => (
    <button
      key={labelText}
      {...(marker ? { [marker]: true } : {})}
      type="button"
      aria-label={labelText}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onMouseEnter={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setRailTip({ label: labelText, top: r.top + r.height / 2 });
      }}
      onMouseLeave={() => setRailTip(null)}
      onFocus={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setRailTip({ label: labelText, top: r.top + r.height / 2 });
      }}
      onBlur={() => setRailTip(null)}
      onClick={onClick}
      // Fluid height: 15 rail buttons share the space under the
      // 48px header (minus dividers/padding/spacer), capped at 36px,
      // so the whole rail fits without scrolling down to ~470px
      // viewport height. Mobile uses the 48px bottom bar instead.
      className={`flex h-[clamp(26px,calc((100dvh_-_5.5rem)/15),36px)] w-9 shrink-0 items-center justify-center rounded-lg text-[16px] leading-none transition duration-150 active:scale-95 disabled:cursor-not-allowed disabled:opacity-30 disabled:saturate-0 [&_svg]:h-[clamp(18px,3.4dvh,22px)] [&_svg]:w-[clamp(18px,3.4dvh,22px)] ${
        active && !disabled
          ? "bg-ice-soft font-semibold text-ice-deep dark:bg-ice/20 dark:text-ice-bright"
          : "text-ink/80 hover:bg-ice-soft/70 hover:text-ice-deep dark:text-white/80 dark:hover:bg-white/10 dark:hover:text-ice-bright"
      }`}
    >
      {content}
    </button>
  );
  const railDivider = (
    <span aria-hidden="true" className="my-px h-px w-6 shrink-0 bg-ice-deep/15 max-sm:mx-1 max-sm:h-6 max-sm:w-px dark:bg-white/15" />
  );

  // Box-customization tools: replace the writing toolbar while a
  // text box is selected (mobile bottom bar + desktop rail alike).
  const boxTools: {
    key: string;
    label: string;
    short: string;
    icon: ReactNode;
    onClick: () => void;
    active?: boolean;
    danger?: boolean;
  }[] = selectedBox
    ? [
        {
          key: "color",
          label: t.wrBoxColor,
          short: t.wrBoxColor,
          icon: <RailIcon path={ICON.palette} />,
          onClick: () =>
            setBoxPanel((panel) => (panel === "color" ? null : "color")),
          active: boxPanel === "color",
        },
        {
          key: "model",
          label: t.wrBoxModel,
          short: t.wrBoxModel,
          icon: <RailIcon path={ICON.layers} />,
          onClick: () =>
            setBoxPanel((panel) => (panel === "model" ? null : "model")),
          active: boxPanel === "model",
        },
        ...(selectedBox.kind === "chat"
          ? [
              {
                key: "position",
                label: t.wrBoxPosition,
                short: t.wrBoxPosition,
                icon: <RailIcon path={ICON.position} />,
                onClick: () =>
                  setBoxPanel((panel) =>
                    panel === "position" ? null : "position",
                  ),
                active: boxPanel === "position",
              },
            ]
          : [
              {
                key: "align",
                label: `${ALIGN_LABELS[marks.align][lang]} — ${t.alignCycleHint}`,
                short: lang === "id" ? "Rata" : "Align",
                icon: <AlignIcon align={marks.align} />,
                onClick: cycleAlign,
                active: marks.align !== defaultAlignForKind(marks.kind),
              },
            ]),
        {
          key: "add",
          label:
            selectedBox.kind === "chat"
              ? t.wrBoxAddBubble
              : selectedBox.kind === "status"
                ? lang === "id"
                  ? "+ Stat"
                  : "+ Stat"
                : t.wrBoxAddLine,
          short: t.wrBoxAdd,
          icon: <RailIcon path={ICON.plus} />,
          onClick: addSelectedBoxRow,
        },
        {
          key: "remove-row",
          label: t.wrBoxRemoveRow,
          short: lang === "id" ? "Baris" : "Row",
          icon: <RailIcon path={ICON.minus} />,
          onClick: removeSelectedBoxRow,
        },
        {
          key: "delete",
          label: boxDeleteArmed ? t.wrBoxDeleteConfirm : t.wrBoxDelete,
          short: boxDeleteArmed
            ? t.wrBoxDeleteConfirm
            : lang === "id"
              ? "Hapus"
              : "Delete",
          icon: <RailIcon path={ICON.trash} />,
          onClick: deleteSelectedBox,
          active: boxDeleteArmed,
          danger: true,
        },
        {
          key: "done",
          label: t.wrBoxDone,
          short: t.wrBoxDone,
          icon: <RailIcon path={ICON.check} />,
          onClick: finishBoxEditing,
        },
      ]
    : [];

  const boxSwatch = (
    value: TextBoxColor | null,
    pressed: boolean,
    label: string,
    onPick: () => void,
  ) => (
    <button
      key={value ?? "default"}
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onPick}
      style={
        value
          ? { background: TEXT_BOX_COLOR_SWATCHES[value] }
          : undefined
      }
      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ring-1 transition active:scale-95 ${
        value
          ? "ring-black/10 dark:ring-white/20"
          : "bg-white text-ink/60 ring-ice-deep/25 dark:bg-graphite dark:text-white/60 dark:ring-white/25"
      } ${pressed ? "ring-2 ring-ice-deep ring-offset-2 ring-offset-white dark:ring-ice-bright dark:ring-offset-graphite" : ""}`}
    >
      {value ? null : "∅"}
    </button>
  );

  // Aksi dari dialog Terbitkan Bab: sukses menutup dialog +
  // notice (drawer) / toast (drawer tertutup); gagal tetap di
  // dialog dengan pesan jelas.
  const runPublishDialogAction = async (
    action: "publish" | "unpublish" | "schedule" | "cancelSchedule",
  ) => {
    if (!publishDialog || publishBusy) return;
    let scheduledAtIso: string | undefined;
    if (action === "schedule") {
      const iso = wibLocalToIso(scheduleInput);
      if (!iso || Date.parse(iso) <= Date.now()) {
        setPublishError(
          lang === "id"
            ? "Pilih waktu jadwal yang masih di masa depan (WIB)."
            : "Pick a schedule time that is still in the future (WIB).",
        );
        return;
      }
      scheduledAtIso = iso;
    }
    setPublishBusy(true);
    setPublishError(null);
    const result = await performChapterPublishAction({
      number: publishDialog.number,
      active: publishDialog.active,
      action,
      scheduledAtIso,
    });
    setPublishBusy(false);
    if (result.ok) {
      setPublishDialog(null);
      setChapterActionNotice({ kind: "ok", message: result.message });
      if (!sidebarOpen) setPublishToast(result.message);
    } else {
      setPublishError(result.message);
    }
  };

  useEffect(() => {
    if (!publishToast) return;
    const timer = window.setTimeout(() => setPublishToast(null), 6000);
    return () => window.clearTimeout(timer);
  }, [publishToast]);


  const chapterListItem = (chapter: StudioChapterMeta) => {
    const active = chapter.number === chapterNumber;
    // Badge dari lapisan AKSPEN; null = belum termuat (sembunyi,
    // jangan klaim draf dari flag warisan).
    const pubStatus = akspenStatusOf(akspenPub, chapter.number);
    const pubScheduledAt = akspenPub?.[chapter.number]?.scheduledAt ?? null;
    const selected = bulkSelected.includes(chapter.id);
    return (
      <li
        key={chapter.id}
        onDragOver={(e) => {
          if (!dragChapterId || dragChapterId === chapter.id) return;
          e.preventDefault();
          setDragOverId(chapter.id);
        }}
        onDrop={(e) => {
          e.preventDefault();
          const draggedId = dragChapterId;
          setDragChapterId(null);
          setDragOverId(null);
          if (!draggedId || draggedId === chapter.id) return;
          const from = chapters.findIndex((c) => c.id === draggedId);
          const to = chapters.findIndex((c) => c.id === chapter.id);
          if (from < 0 || to < 0) return;
          const ordered = [...chapters];
          const [moved] = ordered.splice(from, 1);
          ordered.splice(to, 0, moved);
          void applyChapterOrder(ordered);
        }}
        className={
          dragOverId === chapter.id && dragChapterId !== chapter.id
            ? "rounded-2xl ring-2 ring-ice"
            : undefined
        }
      >
        <div
          className={`flex w-full items-center gap-1 rounded-2xl px-1 py-1 transition duration-200 ${
            active
              ? "bg-ice-soft/90 text-ice-deep shadow-sm dark:bg-ice/15 dark:text-ice-bright"
              : "text-ink/75 hover:bg-ink/[0.04] hover:text-ink dark:text-white/75 dark:hover:bg-white/[0.06] dark:hover:text-white"
          }`}
        >
          {bulkMode ? (
            <input
              type="checkbox"
              checked={selected}
              aria-label={formatChapterTitle(
                chapter.chapterLabel,
                chapter.number,
                chapter.title,
              )}
              onChange={(e) =>
                setBulkSelected((prev) =>
                  e.target.checked
                    ? [...prev, chapter.id]
                    : prev.filter((id) => id !== chapter.id),
                )
              }
              className="ml-2 h-4 w-4 shrink-0 accent-[#0369a1]"
            />
          ) : reorderMode ? (
            <span
              draggable
              role="button"
              aria-label={s2(
                "dragChapter",
                "Seret untuk mengurutkan",
                "Drag to reorder",
              )}
              title={s2("dragChapter", "Seret untuk mengurutkan", "Drag to reorder")}
              onDragStart={(e) => {
                setDragChapterId(chapter.id);
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", chapter.id);
              }}
              onDragEnd={() => {
                setDragChapterId(null);
                setDragOverId(null);
              }}
              className="flex h-9 w-7 shrink-0 cursor-grab items-center justify-center rounded-full text-ink/40 active:cursor-grabbing dark:text-white/40"
            >
              ⠿
            </span>
          ) : null}
          <button
            type="button"
            aria-current={active ? "true" : undefined}
            onClick={() =>
              bulkMode
                ? setBulkSelected((prev) =>
                    selected
                      ? prev.filter((id) => id !== chapter.id)
                      : [...prev, chapter.id],
                  )
                : void goToChapter(chapter.number)
            }
            title={formatChapterTitle(chapter.chapterLabel, chapter.number, chapter.title)}
            className="flex min-w-0 flex-1 items-center gap-2 rounded-2xl px-2.5 py-2 text-left"
          >
            <span
              className={`min-w-0 flex-1 break-words text-sm leading-snug [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:2] overflow-hidden ${active ? "font-semibold" : "font-medium"}`}
            >
              {formatChapterTitle(chapter.chapterLabel, chapter.number, chapter.title)}
            </span>
            {chapter.hasPendingEdit && (
              <span
                className="aks-badge shrink-0 !rounded-full !px-2 !py-[3px] !text-[10px] bg-warning/15 text-warning dark:bg-warning/15 dark:text-warning-bright"
                title={s2("pendingBadge", "Ada perubahan tersimpan", "Saved changes")}
              >
                {s2("pendingShort", "Perubahan", "Edited")}
              </span>
            )}
            {pubStatus && (
              <span
                className={`aks-badge shrink-0 !rounded-full !px-2 !py-[3px] !text-[10px] ${akspenBadgeClass(pubStatus)}`}
                title={
                  pubStatus === "scheduled"
                    ? formatAkspenScheduleWib(pubScheduledAt, lang)
                    : undefined
                }
              >
                {akspenStatusLabel(pubStatus, lang)}
              </span>
            )}
          </button>
          {!bulkMode && (
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={chapterMenu?.chapter.id === chapter.id}
              aria-label={`${s2("chapterMenu", "Menu bab", "Chapter menu")}: ${formatChapterTitle(chapter.chapterLabel, chapter.number, chapter.title)}`}
              title={s2("chapterMenu", "Menu bab", "Chapter menu")}
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const menuWidth = 208;
                // Maks 4 x 44px item + divider + padding.
                const menuHeight = 212;
                const left = Math.max(
                  8,
                  Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8),
                );
                // Flip within the DRAWER's bounds, not just the
                // viewport: opening downward over the next group
                // header (or past the drawer footer) reads as the
                // menu swallowing the drawer chrome.
                const drawerRect = e.currentTarget
                  .closest<HTMLElement>("[data-drawer-scroll]")
                  ?.getBoundingClientRect();
                const boundTop = Math.max(8, drawerRect?.top ?? 8);
                const boundBottom = Math.min(
                  window.innerHeight - 8,
                  drawerRect?.bottom ?? window.innerHeight - 8,
                );
                const belowTop = rect.bottom + 4;
                const aboveTop = rect.top - menuHeight - 4;
                const top =
                  belowTop + menuHeight <= boundBottom
                    ? belowTop
                    : aboveTop >= boundTop
                      ? aboveTop
                      : Math.max(
                          boundTop,
                          Math.min(belowTop, boundBottom - menuHeight),
                        );
                setChapterMenu((prev) =>
                  prev?.chapter.id === chapter.id
                    ? null
                    : { chapter, top, left },
                );
              }}
              className="mr-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-base font-semibold leading-none text-ink/50 transition hover:bg-ink/[0.06] hover:text-ink active:scale-95 dark:text-white/50 dark:hover:bg-white/10 dark:hover:text-white"
            >
              <span aria-hidden="true">⋯</span>
            </button>
          )}
          {reorderMode && !bulkMode && (
            <span className="flex shrink-0 flex-col">
              <button
                type="button"
                aria-label={s2("moveChapterUp", "Naikkan bab", "Move chapter up")}
                onClick={() => moveChapterInList(chapter.id, -1)}
                className="flex h-5 w-7 items-center justify-center rounded-full text-sm font-semibold text-ice-deep transition hover:bg-ice-soft active:scale-95 dark:text-ice-bright dark:hover:bg-ice/15"
              >
                ↑
              </button>
              <button
                type="button"
                aria-label={s2("moveChapterDown", "Turunkan bab", "Move chapter down")}
                onClick={() => moveChapterInList(chapter.id, 1)}
                className="flex h-5 w-7 items-center justify-center rounded-full text-sm font-semibold text-ice-deep transition hover:bg-ice-soft active:scale-95 dark:text-ice-bright dark:hover:bg-ice/15"
              >
                ↓
              </button>
            </span>
          )}
        </div>
      </li>
    );
  };

  const filteredBible = bibleEntries.filter((entry) => {
    const q = bibleSearch.trim().toLowerCase();
    return (
      !q ||
      entry.name.toLowerCase().includes(q) ||
      entry.summary.toLowerCase().includes(q)
    );
  });

  // ---- Split view (pinned private document / Tokoh beside editor) ----
  const pinnedMeta =
    pin?.kind === "document"
      ? documents.find((d) => d.id === pin.documentId)
      : undefined;
  const pinnedTitle =
    pin?.kind === "bible"
      ? t.wrBible
      : pinnedDoc?.title.trim() ||
        pinnedMeta?.title.trim() ||
        (pinnedDoc
          ? documentKindLabel(t, pinnedDoc.kind)
          : pinnedMeta
            ? documentKindLabel(t, pinnedMeta.kind)
            : cs.splitView);
  const pinnedKindLabel =
    pin?.kind === "bible"
      ? t.wrBibleKindCharacter
      : pinnedDoc
        ? documentKindLabel(t, pinnedDoc.kind)
        : pinnedMeta
          ? documentKindLabel(t, pinnedMeta.kind)
          : cs.splitView;

  const pinnedContent = (() => {
    if (!pin) return null;
    if (pin.kind === "bible") {
      const characters = bibleEntries.filter((e) => e.kind === "character");
      const terms = bibleEntries.filter((e) => e.kind === "term");
      if (bibleEntries.length === 0) {
        return (
          <p className="text-sm font-semibold leading-relaxed text-ink/60 dark:text-white/60">
            {t.wrBibleEmpty}
          </p>
        );
      }
      return (
        <div className="space-y-4">
          {characters.length > 0 && (
            <div className="space-y-3">
              {characters.map((entry) => (
                <PinnedSection key={entry.id} label={entry.name}>
                  {entry.summary && <p>{entry.summary}</p>}
                  {entry.details && (
                    <p className="mt-1 whitespace-pre-wrap text-ink/70 dark:text-white/70">
                      {entry.details}
                    </p>
                  )}
                </PinnedSection>
              ))}
            </div>
          )}
          {terms.length > 0 && (
            <PinnedSection label={t.wrBibleKindTerm}>
              <ul className="space-y-1.5">
                {terms.map((entry) => (
                  <li key={entry.id}>
                    <strong className="text-navy dark:text-white">{entry.name}</strong>
                    {entry.summary && (
                      <span className="text-ink/70 dark:text-white/70">
                        {` — ${entry.summary}`}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </PinnedSection>
          )}
        </div>
      );
    }
    if (pinState === "loading" && !pinnedDoc) {
      return <SkeletonLines label={cs.pinLoading} lines={4} />;
    }
    if (pinState === "error" && !pinnedDoc) {
      return (
        <div>
          <p role="alert" className="text-sm font-semibold text-danger dark:text-danger-bright">
            {cs.pinError}
          </p>
          <button
            type="button"
            onClick={() => void loadPinnedDoc(true)}
            className="mt-3 inline-flex min-h-[44px] items-center rounded-full bg-ice px-4 text-sm font-semibold text-navy-deeper transition hover:bg-ice-bright active:scale-[0.98]"
          >
            {cs.pinRetry}
          </button>
        </div>
      );
    }
    if (!pinnedDoc) return null;
    if (
      pinnedDoc.kind === "outline" ||
      pinnedDoc.kind === "structure" ||
      pinnedDoc.kind === "worldbuilding"
    ) {
      const parsed = parseStructuredDoc(pinnedDoc.kind, pinnedDoc.body);
      return parsed.format === "outline-v1" ? (
        <PinnedOutline doc={parsed} t={t} cs={cs} currentChapter={chapterNumber} />
      ) : parsed.format === "worldbuilding-v1" ? (
        <WorldbuildingEditor doc={parsed} readOnly />
      ) : (
        <PinnedGraph doc={parsed} t={t} cs={cs} />
      );
    }
    const lines = pinnedDoc.body
      .split("\n")
      .filter((line) => line.trim().length > 0);
    if (lines.length === 0) {
      return (
        <p className="text-sm font-semibold text-ink/60 dark:text-white/60">
          {cs.emptyDocument}
        </p>
      );
    }
    return (
      <div className="space-y-4 font-reader text-[17px] leading-[1.8] text-ink/90 dark:text-white/90">
        {lines.map((line, i) => (
          <FormattedBlock
            key={i}
            line={line}
            lang={lang}
            indent={shouldIndentParagraph(i === 0 ? null : lines[i - 1])}
          />
        ))}
      </div>
    );
  })();

  const pinnedHeader = (onClose?: () => void) => (
    <div className="flex shrink-0 flex-wrap items-start gap-x-2 gap-y-1 border-b border-ink/10 px-4 py-3 dark:border-white/10">
      <span className="mt-0.5 hidden shrink-0 text-ice-deep dark:text-ice-bright min-[420px]:block">
        <RailIcon path={ICON.pin} />
      </span>
      <div className="min-w-[150px] flex-1">
        <p className="truncate font-display text-[16px] font-semibold leading-tight text-navy dark:text-white" title={pinnedTitle}>
          {pinnedTitle}
        </p>
        <p className="truncate text-xs font-semibold text-ink/55 dark:text-white/55">
          {pinnedKindLabel} · {cs.pinReadOnly}
        </p>
      </div>
      {pin?.kind === "document" && (
        <>
          <button
            type="button"
            title={cs.pinRefresh}
            aria-label={cs.pinRefresh}
            onClick={() => void loadPinnedDoc(true)}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-ink/70 transition hover:bg-ice-soft hover:text-ice-deep active:scale-95 dark:text-white/70 dark:hover:bg-white/10 dark:hover:text-ice-bright"
          >
            <RailIcon path={ICON.refresh} />
          </button>
          <button
            type="button"
            title={cs.openDocument}
            onClick={() => {
              setPinnedMobileOpen(false);
              void goToPage(`doc-${pin.documentId}`);
            }}
            className="inline-flex min-h-[44px] shrink-0 items-center rounded-full px-3 text-[13px] font-semibold text-ice-deep transition hover:bg-ice-soft active:scale-[0.98] dark:text-ice-bright dark:hover:bg-ice/15"
          >
            {cs.openDocument}
          </button>
        </>
      )}
      <button
        type="button"
        title={cs.unpin}
        aria-label={cs.unpin}
        onClick={() => choosePin(null)}
        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-ink/70 transition hover:bg-danger-soft hover:text-danger active:scale-95 dark:text-white/70 dark:hover:bg-danger/10 dark:hover:text-danger-bright"
      >
        <RailIcon path={ICON.close} />
      </button>
      {onClose && (
        <button
          type="button"
          title={cs.closePanel}
          aria-label={cs.closePanel}
          onClick={onClose}
          className="inline-flex min-h-[44px] shrink-0 items-center rounded-full bg-ice-soft px-3 text-[13px] font-semibold text-ice-deep transition active:scale-[0.98] dark:bg-ice/15 dark:text-ice-bright"
        >
          {cs.closePanel}
        </button>
      )}
    </div>
  );

  const comfortSlider = (
    idKey: string,
    label: string,
    value: number,
    range: { min: number; max: number; step: number },
    format: (value: number) => string,
    onChange: (value: number) => void,
  ) => (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <label className="text-sm font-semibold text-navy dark:text-white" htmlFor={`wr-comfort-${idKey}`}>
          {label}
        </label>
        <span className="text-sm font-semibold tabular-nums text-ice-deep dark:text-ice-bright">
          {format(value)}
        </span>
      </div>
      <input
        id={`wr-comfort-${idKey}`}
        type="range"
        min={range.min}
        max={range.max}
        step={range.step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-2 min-h-[44px] w-full accent-[#0369a1]"
      />
    </div>
  );

  const inputClass =
    "mt-1.5 min-h-[44px] w-full rounded-2xl border border-ice-deep/25 bg-white px-3.5 py-2.5 text-base text-ink outline-none transition placeholder:text-ink/40 focus:border-ice focus:ring-4 focus:ring-ice/20 dark:border-white/15 dark:bg-graphite dark:text-white dark:placeholder:text-white/40";
  // Struktur Konflik is a truly full-screen canvas (Maulana,
  // 2026-12-15; headbar removed 2026-12-16): no headbar, no
  // word-count bar, no badge/big title eating space above it —
  // the canvas owns the whole viewport and only minimal floating
  // controls ride over it (daftar bab + compact title top-left,
  // autosave + ⋯ top-right, graph tools bottom-center in
  // ConflictGraphEditor), none overlapping each other. No comfort
  // max-width, no typewriter bottom padding, no page scroll (the
  // canvas pans/zooms itself), no chapter mobile bar over it.
  const isStructureDoc =
    pageKind === "document" && structuredDoc?.format === "structure-v1";
  // Floating pill chrome for the structure controls (the header
  // itself is a pointer-events-none overlay in that mode).
  const floatPill = isStructureDoc
    ? "pointer-events-auto border border-ice-deep/15 bg-white/85 shadow-lift backdrop-blur dark:border-white/10 dark:bg-graphite-surface/85"
    : "";
  const labelClass = "block text-sm font-semibold tracking-wide text-navy dark:text-white";

  return (
    <div className="relative flex h-dvh flex-col overflow-hidden bg-white text-ink transition-colors duration-300 dark:bg-graphite dark:text-white">
      {/* Slim top bar — except Struktur Konflik, where there is no
          headbar at all: the same controls float as pills over the
          full-screen canvas (pointer-events-none shell, each pill
          re-enables events) so nothing shrinks the canvas. */}
      {!focusMode && (
        // z-[45]: the ⋯ menu lives in this header's stacking context,
        // so the header itself must outrank the Struktur Konflik
        // floating toolbar (z-30, later in DOM), the mobile symbol
        // bar (z-30) and the floating pinned-doc button (z-40).
        // Drawers/panels (z-50+) still sit above it.
        <header
          className={
            isStructureDoc
              ? "pointer-events-none absolute inset-x-0 top-0 z-[45] flex items-start gap-1.5 px-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:gap-2 sm:px-3"
              : "relative z-[45] mx-2 mt-2 flex h-12 shrink-0 items-center gap-1.5 rounded-full border border-ice-deep/10 bg-white/85 px-2 shadow-lift backdrop-blur dark:border-white/10 dark:bg-graphite/85 sm:mx-3 sm:gap-2 sm:px-3"
          }
        >
          {/* Labeled chapter-list opener (discoverable, not just a logo) */}
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            aria-label={t.wrOpenChapterList}
            title={t.wrOpenChapterList}
            className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full px-2 text-sm font-semibold text-navy transition hover:bg-ice-soft hover:text-ice-deep active:scale-[0.98] dark:text-white dark:hover:bg-white/10 dark:hover:text-ice-bright sm:px-2.5 ${floatPill}`}
          >
            <RailIcon path={ICON.list} />
            <span className="max-sm:hidden">{t.wrOpenChapterList}</span>
          </button>
          {isStructureDoc ? (
            /* Compact floating document title (the big title +
               badge above the canvas are gone; novel switching
               stays in the daftar bab drawer, novel/kind/private
               context lives in the ⋯ menu footer). */
            <input
              ref={titleInputRef}
              aria-label={t.wrDocTitlePlaceholder}
              title={`${novelTitle} · ${documentKindLabel(t, documentKind)} · ${t.wrDocPrivate}`}
              value={title}
              placeholder={t.wrDocTitlePlaceholder}
              maxLength={200}
              onChange={(e) => {
                setTitle(e.target.value);
                markDirty();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  e.currentTarget.blur();
                }
              }}
              className={`h-10 min-w-[64px] max-w-[300px] flex-1 rounded-full px-4 text-sm font-semibold text-navy outline-none transition placeholder:text-ink/35 focus:border-ice focus:ring-4 focus:ring-ice/20 dark:text-white dark:placeholder:text-white/35 ${floatPill}`}
            />
          ) : (
          /* Novel switcher / title — proper case, never the slug */
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            {myNovels.length > 1 ? (
              <>
                <label className="sr-only" htmlFor="wr-novel-switcher-top">
                  {t.studioSwitchNovel}
                </label>
                <select
                  id="wr-novel-switcher-top"
                  value={slug}
                  title={novelTitle}
                  onChange={(e) => {
                    const next = myNovels.find((n) => n.slug === e.target.value);
                    if (next) void goToNovel(next);
                  }}
                  className="min-h-[36px] min-w-0 flex-1 truncate rounded-lg bg-transparent px-1 text-sm font-semibold text-navy outline-none transition hover:bg-ice-soft focus:bg-ice-soft dark:text-white dark:hover:bg-white/10 sm:max-w-[260px]"
                >
                  {myNovels.map((n) => (
                    <option key={n.id} value={n.slug}>
                      {n.title}
                    </option>
                  ))}
                </select>
              </>
            ) : (
              <p
                className="min-w-0 flex-1 truncate px-1 text-sm font-semibold leading-tight text-navy dark:text-white"
                title={novelTitle}
              >
                {novelTitle}
              </p>
            )}
            {(pageKind !== "chapter" || activePubStatus) && (
              <span
                title={
                  pageKind === "chapter" && activePubStatus === "scheduled"
                    ? formatAkspenScheduleWib(activeScheduledAt, lang)
                    : pageKind === "chapter" && activePubStatus === "published"
                      ? lang === "id"
                        ? "Bab terbit, member AKSPEN RUSA bisa membacanya"
                        : "Published chapter, AKSPEN RUSA members can read it"
                      : pageKind === "chapter"
                        ? lang === "id"
                          ? "Bab draf, belum terbit"
                          : "Draft chapter, not published yet"
                        : undefined
                }
                className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold leading-tight max-[360px]:hidden ${
                  pageKind === "chapter" && activePubStatus
                    ? akspenBadgeClass(activePubStatus)
                    : "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
                }`}
              >
                {pageKind === "document"
                  ? documentKindLabel(t, documentKind)
                  : pageKind === "characters"
                    ? t.wrBibleKindCharacter
                    : pageKind === "blank"
                      ? t.wrNewPageTitle
                      : activePubStatus
                        ? akspenStatusLabel(activePubStatus, lang)
                        : ""}
              </span>
            )}
          </div>
          )}
          {isStructureDoc && (
            <span aria-hidden="true" className="min-w-1 flex-1" />
          )}
          {/* Save status needing attention only — top bar, or
              floating pill on the full-screen Struktur Konflik
              canvas. "Tersimpan HH.MM" stays under the title. */}
          {topSaveStatusText && (
          <span
            role="status"
            aria-live="polite"
            title={saveStatus === "error" ? (saveError ?? t.wrSaveError) : topSaveStatusText}
            className={`inline-flex shrink items-center gap-1.5 truncate text-xs font-medium ${
              isStructureDoc
                ? `min-h-[44px] max-w-[148px] rounded-full px-3 sm:max-w-[190px] ${floatPill}`
                : "max-w-[180px] px-1 max-[560px]:max-w-[110px] max-[420px]:hidden"
            } ${
              saveStatus === "error"
                ? "font-semibold text-danger dark:text-danger-bright"
                : saveStatus === "dirty" || saveStatus === "saving"
                  ? "text-ice-deep dark:text-ice-bright"
                  : "text-ink/50 dark:text-white/50"
            }`}
          >
            <span className="truncate">{topSaveStatusText}</span>
            {saveStatus === "error" && (
              <button
                type="button"
                onClick={() => void saveNow({ manual: true })}
                className="shrink-0 rounded-full bg-danger px-2 py-0.5 text-[11px] font-semibold text-white transition hover:bg-danger active:scale-95"
              >
                {t.retry}
              </button>
            )}
          </span>
          )}
          {/* Overflow: everything secondary lives behind one ⋯ menu
              so the bar stays Daftar bab · judul/status · Terbitkan. */}
          <details
            data-dropdown
            className={`group relative shrink-0 ${isStructureDoc ? "pointer-events-auto" : ""}`}
          >
            <summary
              aria-label={lang === "id" ? "Menu lainnya" : "More actions"}
              title={lang === "id" ? "Menu lainnya" : "More actions"}
              className={`flex h-10 w-10 cursor-pointer list-none items-center justify-center rounded-full text-xl font-semibold leading-none text-navy transition hover:bg-ice-soft hover:text-ice-deep active:scale-95 dark:text-white dark:hover:bg-white/10 dark:hover:text-ice-bright [&::-webkit-details-marker]:hidden ${floatPill}`}
            >
              <span aria-hidden="true">⋯</span>
              {pendingSuggestions !== null && pendingSuggestions > 0 && (
                <span aria-hidden="true" className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-[#facc15] ring-2 ring-white dark:ring-graphite" />
              )}
            </summary>
            <div
              role="menu"
              // HP: fixed sheet bounded by the viewport. Struktur
              // Konflik has no headbar/rail anymore — the menu just
              // opens below the floating top row (safe-area aware)
              // and above the bottom graph toolbar.
              className={`aks-popover fixed inset-x-3 z-50 w-auto max-w-[calc(100vw-24px)] overflow-y-auto overscroll-contain rounded-[20px] border border-ice-deep/15 bg-white p-1.5 shadow-lift backdrop-blur dark:border-white/10 dark:bg-graphite-surface sm:absolute sm:inset-x-auto sm:right-0 sm:top-[calc(100%+6px)] sm:w-64 ${
                isStructureDoc
                  ? "top-[calc(3.625rem+env(safe-area-inset-top))] max-h-[calc(100dvh-8.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))]"
                  : "top-[52px] max-h-[calc(100dvh-64px)]"
              }`}
            >
              <button type="button" role="menuitem" onClick={(e) => { e.currentTarget.closest("details")?.removeAttribute("open"); void flushAndNavigate("/studio/writer?tab=works", lang === "id" ? "Ekspor Karya" : "Export Work"); }} className="flex min-h-[44px] w-full items-center gap-2.5 rounded-2xl px-3 text-left text-sm font-semibold text-ink/85 transition hover:bg-ice-soft hover:text-ice-deep dark:text-white/85 dark:hover:bg-white/10 dark:hover:text-ice-bright">
                <span aria-hidden="true" className="w-6 shrink-0 text-center text-base">{"↓"}</span>
                <span className="min-w-0 flex-1">{lang === "id" ? "Ekspor karya (PDF/DOCX/TXT/MD/EPUB)" : "Export work (PDF/DOCX/TXT/MD/EPUB)"}</span>
              </button>
              {pageKind !== "blank" && !isStructureDoc && (
              <button type="button" role="menuitem" onClick={(e) => { e.currentTarget.closest("details")?.removeAttribute("open"); const sel = window.getSelection(); const selectedText = sel && editorRef.current && sel.anchorNode && editorRef.current.contains(sel.anchorNode) ? sel.toString().trim() : ""; const wholeText = serializeBody().split("\n").map((line) => stripMarkup(line).trim()).filter(Boolean).join("\n\n"); setStudioAiDoor({ wholeText, selectedText }); }} className="flex min-h-[44px] w-full items-center gap-2.5 rounded-2xl px-3 text-left text-sm font-semibold text-ink/85 transition hover:bg-ice-soft hover:text-ice-deep dark:text-white/85 dark:hover:bg-white/10 dark:hover:text-ice-bright">
                <span aria-hidden="true" className="w-6 shrink-0 text-center text-base">✦</span>
                <span className="min-w-0 flex-1">{lang === "id" ? "AI Studio (tahu konteks karya)" : "Studio AI (knows this work)"}</span>
              </button>
              )}
              {pageKind !== "blank" && !isStructureDoc && (
              <button type="button" role="menuitem" onClick={(e) => { e.currentTarget.closest("details")?.removeAttribute("open"); const sel = window.getSelection(); const selectedText = sel && editorRef.current && sel.anchorNode && editorRef.current.contains(sel.anchorNode) ? sel.toString().trim() : ""; const wholeText = serializeBody().split("\n").map((line) => stripMarkup(line).trim()).filter(Boolean).join("\n\n"); setAnalysisDoor({ wholeText, selectedText }); }} className="flex min-h-[44px] w-full items-center gap-2.5 rounded-2xl px-3 text-left text-sm font-semibold text-ink/85 transition hover:bg-ice-soft hover:text-ice-deep dark:text-white/85 dark:hover:bg-white/10 dark:hover:text-ice-bright">
                <span aria-hidden="true" className="w-6 shrink-0 text-center text-base">✦</span>
                <span className="min-w-0 flex-1">{lang === "id" ? "Kirim Analisis Admin" : "Send for Admin Analysis"}</span>
              </button>
              )}
              {pageKind === "chapter" && (
              <button type="button" role="menuitem" onClick={(e) => { e.currentTarget.closest("details")?.removeAttribute("open"); openPreview(); }} className="flex min-h-[44px] w-full items-center gap-2.5 rounded-2xl px-3 text-left text-sm font-semibold text-ink/85 transition hover:bg-ice-soft hover:text-ice-deep dark:text-white/85 dark:hover:bg-white/10 dark:hover:text-ice-bright">
                <span aria-hidden="true" className="w-6 shrink-0 text-center text-base">◉</span>
                <span className="min-w-0 flex-1">{t.wrPreview}</span>
              </button>
              )}
              <button type="button" role="menuitem" onClick={(e) => { e.currentTarget.closest("details")?.removeAttribute("open"); setRightPanel("comfort"); }} className="flex min-h-[44px] w-full items-center gap-2.5 rounded-2xl px-3 text-left text-sm font-semibold text-ink/85 transition hover:bg-ice-soft hover:text-ice-deep dark:text-white/85 dark:hover:bg-white/10 dark:hover:text-ice-bright">
                <span aria-hidden="true" className="w-6 shrink-0 text-center text-sm font-semibold">Aa</span>
                <span className="min-w-0 flex-1">{cs.comfort}</span>
              </button>
              <div aria-hidden="true" className="mx-2 my-1.5 h-px bg-ice-deep/10 dark:bg-white/10" />
              <button type="button" role="menuitem" onClick={(e) => { e.currentTarget.closest("details")?.removeAttribute("open"); setRightPanel("bible"); }} className="flex min-h-[44px] w-full items-center gap-2.5 rounded-2xl px-3 text-left text-sm font-semibold text-ink/85 transition hover:bg-ice-soft hover:text-ice-deep dark:text-white/85 dark:hover:bg-white/10 dark:hover:text-ice-bright">
                <span aria-hidden="true" className="flex w-6 shrink-0 justify-center"><RailIcon path={ICON.bible} /></span>
                <span className="min-w-0 flex-1">{t.wrBible}</span>
              </button>
              <button type="button" role="menuitem" onClick={(e) => { e.currentTarget.closest("details")?.removeAttribute("open"); setPinPickerOpen(true); }} className="flex min-h-[44px] w-full items-center gap-2.5 rounded-2xl px-3 text-left text-sm font-semibold text-ink/85 transition hover:bg-ice-soft hover:text-ice-deep dark:text-white/85 dark:hover:bg-white/10 dark:hover:text-ice-bright">
                <span aria-hidden="true" className="flex w-6 shrink-0 justify-center"><RailIcon path={ICON.pin} /></span>
                <span className="min-w-0 flex-1">{cs.pinDocument}</span>
              </button>
              <button type="button" role="menuitem" onClick={(e) => { e.currentTarget.closest("details")?.removeAttribute("open"); setFocusMode(true); }} className="flex min-h-[44px] w-full items-center gap-2.5 rounded-2xl px-3 text-left text-sm font-semibold text-ink/85 transition hover:bg-ice-soft hover:text-ice-deep dark:text-white/85 dark:hover:bg-white/10 dark:hover:text-ice-bright">
                <span aria-hidden="true" className="flex w-6 shrink-0 justify-center"><RailIcon path={ICON.focus} /></span>
                <span className="min-w-0 flex-1">{t.wrFocus}</span>
              </button>
              <button type="button" role="menuitem" onClick={(e) => { e.currentTarget.closest("details")?.removeAttribute("open"); void flushAndNavigate("/panduan/studio", lang === "id" ? "Panduan Editor" : "Editor Guide"); }} className="flex min-h-[44px] w-full items-center gap-2.5 rounded-2xl px-3 text-left text-sm font-semibold text-ink/85 transition hover:bg-ice-soft hover:text-ice-deep dark:text-white/85 dark:hover:bg-white/10 dark:hover:text-ice-bright">
                <span aria-hidden="true" className="w-6 shrink-0 text-center text-base font-semibold">?</span>
                <span className="min-w-0 flex-1">{t.wrShortcuts}</span>
              </button>
              {pageKind === "document" && (
                <>
                  <div aria-hidden="true" className="mx-2 my-1.5 h-px bg-ice-deep/10 dark:bg-white/10" />
                  <button type="button" role="menuitem" onClick={(e) => { e.currentTarget.closest("details")?.removeAttribute("open"); void removeCurrentDocument(); }} className="flex min-h-[44px] w-full items-center gap-2.5 rounded-2xl px-3 text-left text-sm font-semibold text-danger transition hover:bg-danger-soft dark:text-danger-bright dark:hover:bg-danger/10">
                    <span aria-hidden="true" className="w-6 shrink-0 text-center text-base">⌫</span>
                    <span className="min-w-0 flex-1">{t.wrDocDelete}</span>
                  </button>
                </>
              )}
              {isStructureDoc && (
                <p className="truncate px-3 pt-2 text-xs font-semibold text-ink/60 dark:text-white/60" title={novelTitle}>
                  {`${novelTitle} · ${documentKindLabel(t, documentKind)} · ${t.wrDocPrivate}`}
                </p>
              )}
              <p className="px-3 pb-1.5 pt-2 text-xs font-medium text-ink/50 dark:text-white/50">
                {`${wordCount.toLocaleString(lang === "id" ? "id-ID" : "en-US")} ${t.words}`} · {t.wrReadMinutes.replace("{count}", String(readMinutes))}
                {pageKind === "chapter" && settings.wordTarget > 0 &&
                  ` · ${t.wrTargetProgress.replace("{count}", String(wordCount)).replace("{target}", String(settings.wordTarget))} (${targetPercent}%)`}
              </p>
            </div>
          </details>
          {pageKind === "chapter" && (
          <button
            type="button"
            onClick={publishToggle}
            aria-haspopup="dialog"
            aria-label={
              activePubStatus === "published"
                ? lang === "id"
                  ? "Bab terbit. Buka pilihan terbitkan bab"
                  : "Chapter published. Open publish options"
                : activePubStatus === "scheduled"
                  ? lang === "id"
                    ? `Bab terjadwal terbit ${formatAkspenScheduleWib(activeScheduledAt, lang)}. Buka pilihan terbitkan bab`
                    : `Chapter scheduled for ${formatAkspenScheduleWib(activeScheduledAt, lang)}. Open publish options`
                  : lang === "id"
                    ? "Terbitkan bab"
                    : "Publish chapter"
            }
            title={
              activePubStatus === "scheduled"
                ? formatAkspenScheduleWib(activeScheduledAt, lang)
                : undefined
            }
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center whitespace-nowrap px-2 text-sm font-bold leading-none text-ice-deep transition hover:text-ice-calm active:scale-[0.98] dark:text-ice-bright"
          >
            {publishButtonLabel}
          </button>
          )}
        </header>
      )}

      {studioAiDoor && (
        <StudioAiPanel
          slug={slug}
          chapterNumber={pageKind === "chapter" ? chapterNumber : null}
          wholeText={studioAiDoor.wholeText}
          selectedText={studioAiDoor.selectedText}
          onClose={() => setStudioAiDoor(null)}
        />
      )}

      {analysisDoor && (
        <StudioAnalysisModal
          wholeText={analysisDoor.wholeText}
          selectedText={analysisDoor.selectedText}
          workTitle={novelTitle}
          chapterTitle={pageKind === "chapter"
            ? formatChapterTitle(label, chapterNumber ?? (Number(numberInput) || 1), title)
            : title}
          defaultKind={pageKind === "chapter" ? "bab" : "narasi"}
          onClose={() => setAnalysisDoor(null)}
        />
      )}

      {/* Dialog Terbitkan Bab: terbit sekarang / jadwalkan /
          jadikan draf / batalkan jadwal, gratis sesama member.
          Popup 90% + blur konsisten AKSPEN. */}
      {publishDialog && (() => {
        const dialogStatus = akspenStatusOf(akspenPub, publishDialog.number);
        const dialogScheduledAt =
          akspenPub?.[publishDialog.number]?.scheduledAt ?? null;
        const takenDown = akspenPublicationStatus === "taken_down";
        const primaryClass =
          "flex min-h-[48px] w-full items-center justify-center rounded-full bg-ice-deep px-4 text-sm font-bold text-white transition hover:bg-ice-calm active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50";
        const secondaryClass =
          "flex min-h-[48px] w-full items-center justify-center rounded-full bg-ink/[0.05] px-4 text-sm font-semibold text-ink/80 transition hover:bg-ink/[0.08] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-white/[0.07] dark:text-white/85 dark:hover:bg-white/10";
        return (
          <div
            className="aks-modal-backdrop fixed inset-0 z-[80] flex items-center justify-center bg-navy-deeper/50 p-3 backdrop-blur-md dark:bg-black/60 sm:p-6"
            role="dialog"
            aria-modal="true"
            aria-label={lang === "id" ? "Terbitkan Bab" : "Publish Chapter"}
            onClick={() => {
              if (!publishBusy) setPublishDialog(null);
            }}
          >
            <div
              className="aks-modal-panel max-h-[calc(100dvh-1.5rem)] w-full max-w-sm overflow-y-auto overscroll-contain rounded-[20px] border border-ice-deep/15 bg-white p-5 shadow-lift backdrop-blur dark:border-white/10 dark:bg-graphite"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <h2 className="text-base font-semibold tracking-tight text-navy dark:text-white">
                    {lang === "id" ? "Terbitkan Bab" : "Publish Chapter"}
                  </h2>
                  <p className="mt-0.5 truncate text-sm font-medium text-ink/60 dark:text-white/60" title={publishDialog.heading}>
                    {publishDialog.heading}
                  </p>
                </div>
                {dialogStatus && (
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${akspenBadgeClass(dialogStatus)}`}
                    title={
                      dialogStatus === "scheduled"
                        ? formatAkspenScheduleWib(dialogScheduledAt, lang)
                        : undefined
                    }
                  >
                    {akspenStatusLabel(dialogStatus, lang)}
                  </span>
                )}
                <button
                  type="button"
                  disabled={publishBusy}
                  onClick={() => setPublishDialog(null)}
                  aria-label={t.menuClose}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-ink/60 transition hover:bg-ink/[0.05] hover:text-ink active:scale-95 disabled:opacity-50 dark:text-white/60 dark:hover:bg-white/10 dark:hover:text-white [&_svg]:h-5 [&_svg]:w-5"
                >
                  <RailIcon path={ICON.close} />
                </button>
              </div>

              <p className="mt-3 text-sm font-medium leading-relaxed text-ink/65 dark:text-white/65">
                {dialogStatus === "published"
                  ? lang === "id"
                    ? "Bab ini sudah terbit dan bisa dibaca member AKSPEN RUSA."
                    : "This chapter is published and AKSPEN RUSA members can read it."
                  : dialogStatus === "scheduled"
                    ? lang === "id"
                      ? `Bab ini terjadwal terbit ${formatAkspenScheduleWib(dialogScheduledAt, lang)}.`
                      : `This chapter is scheduled for ${formatAkspenScheduleWib(dialogScheduledAt, lang)}.`
                    : dialogStatus === "draft"
                      ? lang === "id"
                        ? "Setelah terbit, member AKSPEN RUSA bisa membaca bab ini."
                        : "Once published, AKSPEN RUSA members can read this chapter."
                      : lang === "id"
                        ? "Status bab belum termuat. Kamu tetap bisa mencoba; hasil aksi akan memperbarui statusnya."
                        : "Chapter status has not loaded. You can still try; the result will update the status."}
              </p>

              {takenDown && (
                <p role="alert" className="mt-3 rounded-2xl bg-danger-soft px-3.5 py-2.5 text-sm font-medium leading-snug text-danger dark:bg-danger/10 dark:text-danger-bright">
                  {lang === "id"
                    ? "Novel ini sedang diturunkan admin, jadi bab belum bisa diterbitkan atau dijadwalkan."
                    : "This novel is currently taken down by an admin, so chapters cannot be published or scheduled yet."}
                </p>
              )}
              {publishError && (
                <p role="alert" className="mt-3 rounded-2xl bg-danger-soft px-3.5 py-2.5 text-sm font-medium leading-snug text-danger dark:bg-danger/10 dark:text-danger-bright">
                  {publishError}
                </p>
              )}

              <div className="mt-4 space-y-2">
                {dialogStatus !== "published" && (
                  <button
                    type="button"
                    disabled={publishBusy || takenDown}
                    onClick={() => void runPublishDialogAction("publish")}
                    className={primaryClass}
                  >
                    {publishBusy
                      ? lang === "id"
                        ? "Memproses…"
                        : "Working…"
                      : lang === "id"
                        ? "Terbitkan Sekarang"
                        : "Publish Now"}
                  </button>
                )}
                {dialogStatus === "published" && (
                  <button
                    type="button"
                    disabled={publishBusy}
                    onClick={() => void runPublishDialogAction("unpublish")}
                    className={secondaryClass}
                  >
                    {publishBusy
                      ? lang === "id"
                        ? "Memproses…"
                        : "Working…"
                      : s2("bulkDraft", "Jadikan Draf", "Move to Draft")}
                  </button>
                )}
                {dialogStatus !== "published" && (
                  <div className="rounded-[20px] border border-ice-deep/10 bg-white/50 p-3.5 dark:border-white/10 dark:bg-white/[0.04]">
                    <label
                      htmlFor="akspen-schedule-input"
                      className="block text-sm font-semibold text-navy dark:text-white"
                    >
                      {lang === "id"
                        ? "Jadwalkan terbit (WIB)"
                        : "Schedule publication (WIB)"}
                    </label>
                    <input
                      id="akspen-schedule-input"
                      type="datetime-local"
                      value={scheduleInput}
                      disabled={publishBusy || takenDown}
                      onChange={(e) => setScheduleInput(e.target.value)}
                      className="mt-2 min-h-[48px] w-full rounded-2xl border border-ice-deep/15 bg-white/80 px-3.5 text-sm font-medium text-ink outline-none transition focus:border-ice focus:ring-4 focus:ring-ice/20 disabled:opacity-50 dark:border-white/10 dark:bg-graphite/80 dark:text-white"
                    />
                    <button
                      type="button"
                      disabled={publishBusy || takenDown}
                      onClick={() => void runPublishDialogAction("schedule")}
                      className={`${secondaryClass} mt-2`}
                    >
                      {dialogStatus === "scheduled"
                        ? lang === "id"
                          ? "Ubah Jadwal"
                          : "Change Schedule"
                        : lang === "id"
                          ? "Jadwalkan"
                          : "Schedule"}
                    </button>
                  </div>
                )}
                {dialogStatus === "scheduled" && (
                  <button
                    type="button"
                    disabled={publishBusy}
                    onClick={() =>
                      void runPublishDialogAction("cancelSchedule")
                    }
                    className={secondaryClass}
                  >
                    {lang === "id" ? "Batalkan Jadwal" : "Cancel Schedule"}
                  </button>
                )}
                <button
                  type="button"
                  disabled={publishBusy}
                  onClick={() => setPublishDialog(null)}
                  className="flex min-h-[44px] w-full items-center justify-center rounded-full px-4 text-sm font-semibold text-ink/60 transition hover:bg-ink/[0.04] hover:text-ink active:scale-[0.98] disabled:opacity-50 dark:text-white/60 dark:hover:bg-white/[0.06] dark:hover:text-white"
                >
                  {lang === "id" ? "Batal" : "Cancel"}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {publishToast && (
        <p
          role="status"
          className="aks-fade-in fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] left-1/2 z-[85] w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-full border border-ice-deep/15 bg-white px-4 py-2.5 text-center text-sm font-semibold text-ice-deep shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-graphite dark:text-ice-bright"
        >
          {publishToast}
        </p>
      )}

      {focusMode && focusChrome && (
        <div className="aks-fade-in fixed left-1/2 top-[max(0.75rem,env(safe-area-inset-top))] z-[60] flex -translate-x-1/2 items-center gap-2 rounded-full border border-ice-deep/15 bg-white/85 py-1.5 pl-4 pr-1.5 shadow-lift backdrop-blur dark:border-white/10 dark:bg-graphite/85">
          <span className="whitespace-nowrap text-xs font-semibold text-ink/65 dark:text-white/65">
            {`${wordCount.toLocaleString(lang === "id" ? "id-ID" : "en-US")} ${t.words}`}
          </span>
          {pageKind === "chapter" && (
            <button type="button" onClick={publishToggle} aria-haspopup="dialog" title={activePubStatus === "scheduled" ? formatAkspenScheduleWib(activeScheduledAt, lang) : undefined} className="inline-flex min-h-[44px] items-center whitespace-nowrap px-2 text-sm font-bold text-ice-deep transition hover:text-ice-calm active:scale-[0.98] dark:text-ice-bright">
              {publishButtonLabel}
            </button>
          )}
          <button type="button" onClick={() => setFocusMode(false)} aria-label={s2("exitFocus", "Keluar mode fokus", "Exit focus mode")} className="inline-flex min-h-[36px] items-center whitespace-nowrap rounded-full px-3 text-[13px] font-semibold text-ice-deep transition hover:bg-ice-soft active:scale-[0.98] dark:text-ice-bright dark:hover:bg-white/10">
            {s2("exitFocus", "Keluar fokus", "Exit focus")}
          </button>
        </div>
      )}

      {/* Perubahan tersimpan (000082): simpan/buang. Bab terbit di
          lapisan AKSPEN langsung terlihat pembaca begitu tersimpan,
          jadi banner tidak menjanjikan draf perubahan. */}
      {pageKind === "chapter" && hasPendingEdit && !focusMode && (
        <div
          role="status"
          className="aks-fade-in z-20 mx-3 mt-1.5 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-[20px] border border-warning/25 bg-warning/10 px-4 py-2 backdrop-blur dark:border-warning-bright/20 dark:bg-warning/10"
        >
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-warning dark:text-warning-bright">
            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-warning" />
            {s2("pendingBadge", "Ada perubahan tersimpan", "Saved changes")}
          </span>
          <span className="min-w-0 flex-1 text-xs font-medium text-ink/60 dark:text-white/60">
            {activePubStatus === "published"
              ? lang === "id"
                ? "Bab ini terbit: perubahan yang tersimpan langsung terlihat pembaca."
                : "This chapter is published: saved changes are visible to readers right away."
              : s2(
                  "pendingHint",
                  "Simpan untuk menerapkan perubahan ini.",
                  "Save to apply these changes.",
                )}
          </span>
          <button
            type="button"
            disabled={pendingBusy}
            onClick={() => void discardChanges()}
            className="inline-flex min-h-[44px] items-center rounded-full px-3 text-[13px] font-semibold text-ink/70 transition hover:bg-white/60 active:scale-[0.98] disabled:opacity-50 dark:text-white/70 dark:hover:bg-white/10"
          >
            {s2("pendingDiscard", "Buang Perubahan", "Discard Changes")}
          </button>
          <button
            type="button"
            disabled={pendingBusy}
            onClick={() => void publishChanges()}
            className="inline-flex min-h-[44px] items-center rounded-full bg-ice-deep px-3.5 text-[13px] font-bold text-white transition hover:bg-ice-calm active:scale-[0.98] disabled:opacity-50"
          >
            {pendingBusy
              ? s2("pendingPublishing", "Menyimpan…", "Saving…")
              : lang === "id"
                ? "Simpan Perubahan"
                : "Save Changes"}
          </button>
        </div>
      )}

      {/* Word count + 700-word publish floor: ALWAYS visible
          (Batch D), not buried in the ⋯ menu. Chapter pages show
          the floor status; documents just show their count.
          Exception: Struktur Konflik — a "0 kata" bar over a
          full-screen canvas is pure waste (Maulana 2026-12-16);
          its count stays in the ⋯ menu footer. */}
      {!isStructureDoc && !focusMode && pageKind !== "characters" && (
      <div className="z-20 mx-3 mt-1.5 flex shrink-0 items-center gap-3 rounded-full bg-white/70 px-4 py-1.5 backdrop-blur dark:bg-graphite/70 text-xs font-semibold text-ink/65 dark:text-white/65 sm:px-4">
        <span role="status" className="min-w-0 truncate tabular-nums">
          {`${wordCount.toLocaleString(lang === "id" ? "id-ID" : "en-US")} ${t.words}${
            pageKind === "chapter" && activePubStatus
              ? ` · ${akspenStatusLabel(activePubStatus, lang)}${
                  activePubStatus === "scheduled"
                    ? ` ${formatAkspenScheduleWib(activeScheduledAt, lang)}`
                    : ""
                }`
              : ""
          }`}
        </span>
      </div>
      )}

      {navPending && (
        <div
          role="status"
          aria-live="polite"
          className={
            isStructureDoc
              ? "aks-fade-in absolute left-1/2 top-[calc(3.625rem+env(safe-area-inset-top))] z-40 flex max-w-[calc(100vw-24px)] -translate-x-1/2 items-center gap-2 rounded-full border border-ice/30 bg-ice-soft px-3.5 py-1.5 text-[13px] font-semibold text-ice-deep shadow-lift dark:bg-ice/15 dark:text-ice-bright"
              : "aks-fade-in z-40 flex shrink-0 items-center gap-2 border-b border-ice/30 bg-ice-soft px-4 py-1.5 text-[13px] font-semibold text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
          }
        >
          <span aria-hidden="true" className="aks-pop inline-block h-2 w-2 rounded-full bg-ice-deep dark:bg-ice-bright" />
          <span className="min-w-0 truncate">
            {s2("navOpening", "Membuka {page}…", "Opening {page}…", { page: navPending })}
          </span>
        </div>
      )}
      <div className="relative flex min-h-0 flex-1">
        {/* Left icon rail (bottom bar on small screens). Struktur
            Konflik has no text formatting — full-screen canvas,
            only its floating graph toolbar over it. */}
        {!focusMode && !isStructureDoc && pageKind !== "characters" && (
          <nav
            aria-label={selectedBox ? t.wrBoxToolbar : t.wrShortcuts}
            className="z-30 my-auto ml-2 flex max-h-[calc(100%-1rem)] min-h-0 w-11 shrink-0 flex-col items-center gap-0 overflow-y-auto overflow-x-hidden overscroll-contain rounded-full border border-ice-deep/10 bg-white/85 px-1 py-2 shadow-lift backdrop-blur [scrollbar-width:none] dark:border-white/10 dark:bg-graphite/85 max-sm:hidden [@media(max-height:640px)]:py-1 [&::-webkit-scrollbar]:hidden"
          >
            {selectedBox ? (
              <>
                {boxTools.map((tool) =>
                  railButton(tool.label, tool.icon, tool.onClick, tool.active),
                )}
              </>
            ) : (
              <>
            {railButton(`${formatModeLabel} — ${formatCycleHint}`, formatModeIcon, cycleInlineFormat, formatMode !== "none")}
            {railButton(`${t.wrStrike} (\`${t.cmdAliasStrike})`, <span className="text-[17px] leading-none line-through decoration-2">S</span>, () => exec("strikeThrough"), marks.strike)}
            {railDivider}
            {railButton(t.wrHeading, <span className="font-display text-[18px] font-semibold leading-none">§</span>, () =>
              setBlockKind(marks.kind === "heading" ? "paragraph" : "heading"),
              marks.kind === "heading",
            )}
            {railButton(t.wrQuote, <RailIcon path={ICON.quote} />, () =>
              setBlockKind(marks.kind === "quote" ? "paragraph" : "quote"),
              marks.kind === "quote",
            )}
            {railButton(t.wrDivider, <span aria-hidden="true" className="text-[18px] leading-none">❦</span>, insertDivider)}
            {railDivider}
            {railButton(`${t.wrDialogButton} (${t.dialogAtStartShort})`, <RailIcon path={ICON.dialogue} />, openDialogueHelper, dialogueMenu !== null)}
            {railButton(t.wrBox, <RailIcon path={ICON.box} />, () => setBoxMenuOpen((open) => !open), boxMenuOpen, false, "data-box-menu")}
            {pageKind === "chapter"
              ? railButton(
                  imageUploading
                    ? lang === "id"
                      ? "Mengunggah gambar…"
                      : "Uploading image…"
                    : lang === "id"
                      ? "Gambar dalam bab"
                      : "Chapter image",
                  imageUploading ? (
                    <span aria-hidden="true" className="aks-pop inline-block h-2 w-2 rounded-full bg-ice-deep dark:bg-ice-bright" />
                  ) : (
                    <RailIcon path={ICON.image} />
                  ),
                  openChapterImagePicker,
                  imageUploading,
                  imageUploading,
                )
              : null}
            {railButton(`${ALIGN_LABELS[marks.align][lang]} — ${t.alignCycleHint}`, <AlignIcon align={marks.align} />, cycleAlign, marks.align !== defaultAlignForKind(marks.kind))}
            {railDivider}
            {railButton(`${t.wrUndo} (/${t.cmdAliasUndo})`, <RailIcon path={ICON.undo} />, () => exec("undo"), false, !historyState.canUndo)}
            {railButton(`${t.wrRedo} (/${t.cmdAliasRedo})`, <RailIcon path={ICON.redo} />, () => exec("redo"), false, !historyState.canRedo)}
            <span aria-hidden="true" className="min-h-1 flex-1 max-sm:hidden" />
            {railButton(t.wrBible, <RailIcon path={ICON.bible} />, () => setRightPanel("bible"), rightPanel === "bible")}
            {railButton(cs.pinDocument, <RailIcon path={ICON.pin} />, () => setPinPickerOpen(true), pin !== null)}
              </>
            )}
          </nav>
        )}

        {railTip && !focusMode && !isStructureDoc && (
          <span
            role="tooltip"
            aria-hidden="true"
            style={{ top: railTip.top }}
            className="pointer-events-none fixed left-[4.25rem] z-[70] -translate-y-1/2 whitespace-nowrap rounded-md bg-graphite px-2.5 py-1.5 text-xs font-semibold text-white shadow-lift dark:bg-white dark:text-graphite max-sm:hidden"
          >
            {railTip.label}
          </span>
        )}

        {/* Mobile symbol bar: every command reachable by tap, riding
            on top of the on-screen keyboard via visualViewport
            (keyboardInset), safe-area aware. Desktop uses the rail. */}
        {!focusMode && !isStructureDoc && pageKind !== "characters" && (
          <nav
            aria-label={selectedBox ? t.wrBoxToolbar : t.wrMobileBarLabel}
            inert={!(toolbarVisible || selectedBox)}
            style={{
              transform: `translateY(calc(-${keyboardInset}px + ${
                toolbarVisible || selectedBox ? "0%" : "110%"
              }))`,
            }}
            className={`fixed inset-x-2 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-30 rounded-[24px] border border-ice-deep/15 bg-white/85 px-1.5 py-1 aks-editor-toolbar shadow-lift backdrop-blur transition-[transform,opacity] duration-[380ms] ease-[cubic-bezier(0.32,0.72,0,1)] will-change-transform dark:border-white/10 dark:bg-graphite/85 sm:hidden ${
              toolbarVisible || selectedBox
                ? "opacity-100"
                : "pointer-events-none opacity-0"
            } ${
              selectedBox
                ? "flex gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                : "grid grid-cols-7 gap-0.5"
            }`}
          >
            {selectedBox ? (
              boxTools.map((tool) => (
                <button
                  key={tool.key}
                  type="button"
                  aria-label={tool.label}
                  aria-pressed={tool.active}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={tool.onClick}
                  className={`flex min-h-[44px] min-w-[52px] flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl px-0.5 [&_svg]:h-[18px] [&_svg]:w-[18px] transition active:scale-95 ${
                    tool.active
                      ? tool.danger
                        ? "bg-danger-soft text-danger dark:bg-danger/20 dark:text-danger-bright"
                        : "bg-ice-soft text-ice-deep dark:bg-ice/20 dark:text-ice-bright"
                      : tool.danger
                        ? "text-danger/80 dark:text-danger-bright/80"
                        : "text-ink/75 dark:text-white/75"
                  }`}
                >
                  {tool.icon}
                  <span aria-hidden="true" className="whitespace-nowrap text-[10px] font-semibold leading-none tracking-[-0.02em]">
                    {tool.short}
                  </span>
                </button>
              ))
            ) : (
              <>
            {/* Dialog is the most-used helper and ~ is buried in
                phone keyboards — prominent tap button instead
                (Maulana). Typing , at paragraph start works too. */}
            <button
              type="button"
              aria-label={`${t.wrDialogButton} — ${t.dialogAtParagraphStart}`}
              title={`${t.wrDialogButton} — ${t.dialogAtParagraphStart}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={openDialogueHelper}
              className="flex min-h-[44px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-2xl px-0 [&_svg]:h-[18px] [&_svg]:w-[18px] bg-ice-calm px-1 text-[11px] font-semibold text-white transition active:scale-95 dark:bg-ice-calmDark"
            >
              <RailIcon path={ICON.dialogue} />
              <span aria-hidden="true" className="text-[10px] font-semibold leading-none tracking-[-0.02em]">{t.wrDialogButton}</span>
            </button>
            {/* Cmd removed from the bar (Rizieq 2026-12-20): the /
                command menu still opens by typing / on the keyboard,
                the remaining seven get roomier targets. */}
            {(
              [
                { char: "@" as const, label: t.wrMentionDesc, short: lang === "id" ? "Tokoh" : "Mention" },
              ]
            ).map((item) => (
              <button
                key={item.char}
                type="button"
                aria-label={`${item.char} — ${item.label}`}
                title={`${item.char} — ${item.label}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insertTrigger(item.char)}
                className="flex min-h-[44px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-2xl px-0 [&_svg]:h-[18px] [&_svg]:w-[18px] bg-ice-soft text-ice-deep transition active:scale-95 dark:bg-ice/15 dark:text-ice-bright"
              >
                <span aria-hidden="true" className="font-mono text-lg font-semibold leading-none">{item.char}</span>
                <span aria-hidden="true" className="text-[10px] font-semibold leading-none tracking-[-0.02em]">{item.short}</span>
              </button>
            ))}
            <button
              type="button"
              data-box-menu
              aria-label={t.wrBox}
              aria-pressed={boxMenuOpen}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setBoxMenuOpen((open) => !open)}
              className={`flex min-h-[44px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-2xl px-0 [&_svg]:h-[18px] [&_svg]:w-[18px] transition active:scale-95 ${boxMenuOpen ? "bg-ice-soft text-ice-deep dark:bg-ice/20 dark:text-ice-bright" : "text-ink/75 dark:text-white/75"}`}
            >
              <RailIcon path={ICON.box} />
              <span aria-hidden="true" className="text-[10px] font-semibold leading-none tracking-[-0.02em]">{lang === "id" ? "Kotak" : "Box"}</span>
            </button>
            {/* One row of seven (Rizieq 2026-12-20): Dialog,
                Tokoh, Kotak, Urung, format, Rata, Ulang. */}
            <button
              type="button"
              aria-label={t.wrUndo}
              disabled={!historyState.canUndo}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => exec("undo")}
              className="flex min-h-[44px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-2xl px-0 [&_svg]:h-[18px] [&_svg]:w-[18px] text-ink/75 transition active:scale-95 disabled:opacity-30 dark:text-white/75"
            >
              <RailIcon path={ICON.undo} />
              <span aria-hidden="true" className="text-[10px] font-semibold leading-none tracking-[-0.02em]">{lang === "id" ? "Urung" : "Undo"}</span>
            </button>
            <button
              type="button"
              aria-label={`${formatModeLabel} — ${formatCycleHint}`}
              title={`${formatModeLabel} — ${formatCycleHint}`}
              aria-pressed={formatMode !== "none"}
              onMouseDown={(e) => e.preventDefault()}
              onClick={cycleInlineFormat}
              className={`flex min-h-[44px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-2xl px-0 [&_svg]:h-[18px] [&_svg]:w-[18px] transition active:scale-95 ${formatMode !== "none" ? "bg-ice-soft text-ice-deep dark:bg-ice/20 dark:text-ice-bright" : "text-ink/75 dark:text-white/75"}`}
            >
              {formatModeIcon}
              <span aria-hidden="true" className="whitespace-nowrap text-[10px] font-semibold leading-none tracking-[-0.02em]">{formatMode === "underline" ? (lang === "id" ? "Garis" : "Under") : formatModeLabel}</span>
            </button>
            <button
              type="button"
              aria-label={`${ALIGN_LABELS[marks.align][lang]} — ${t.alignCycleHint}`}
              title={`${ALIGN_LABELS[marks.align][lang]} — ${t.alignCycleHint}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={cycleAlign}
              className={`flex min-h-[44px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-2xl px-0 [&_svg]:h-[18px] [&_svg]:w-[18px] transition active:scale-95 ${marks.align !== defaultAlignForKind(marks.kind) ? "bg-ice-soft text-ice-deep dark:bg-ice/20 dark:text-ice-bright" : "text-ink/75 dark:text-white/75"}`}
            >
              <AlignIcon align={marks.align} />
              <span aria-hidden="true" className="text-[10px] font-semibold leading-none tracking-[-0.02em]">{lang === "id" ? "Rata" : "Align"}</span>
            </button>
            <button
              type="button"
              aria-label={t.wrRedo}
              disabled={!historyState.canRedo}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => exec("redo")}
              className="flex min-h-[44px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-2xl px-0 [&_svg]:h-[18px] [&_svg]:w-[18px] text-ink/75 transition active:scale-95 disabled:opacity-30 dark:text-white/75"
            >
              <RailIcon path={ICON.redo} />
              <span aria-hidden="true" className="text-[10px] font-semibold leading-none tracking-[-0.02em]">{lang === "id" ? "Ulang" : "Redo"}</span>
            </button>
              </>
            )}
          </nav>
        )}

        {/* Panel ukuran gambar bab aktif: komponen bersama
            ChapterImageSizePanel (sama persis editor Materi).
            Nempel di atas toolbar HP; mode fokus juga tampil
            supaya klik gambar tetap bisa scale manual di sana. */}
        {selectedImageSize !== null && !isStructureDoc && (
          <ChapterImageSizePanel
            sizePercent={selectedImageSize}
            lang={lang}
            onChange={applyChapterImageSize}
            onDelete={deleteSelectedChapterImage}
            onDone={() => selectChapterImage(null)}
            style={
              keyboardInset > 0
                ? { transform: `translateY(-${keyboardInset}px)` }
                : undefined
            }
            className="fixed bottom-[5.75rem] left-2 right-2 z-40 sm:bottom-6 sm:left-16 sm:right-auto sm:w-80"
          />
        )}

        {/* Box customization popover: colour (box + text), model,
            or chat placement for the selected box. Rides above the
            keyboard with the toolbar on phones. */}
        {selectedBox && boxPanel && !focusMode && !isStructureDoc && (
          <div
            role="group"
            aria-label={
              boxPanel === "color"
                ? t.wrBoxColor
                : boxPanel === "model"
                  ? t.wrBoxModel
                  : t.wrBoxPosition
            }
            style={
              keyboardInset > 0
                ? { transform: `translateY(-${keyboardInset}px)` }
                : undefined
            }
            className="aks-popover aks-menu-panel fixed bottom-[5.75rem] left-2 right-2 z-40 rounded-[20px] border border-ice-deep/15 bg-white p-3 shadow-lift backdrop-blur transition-transform duration-150 dark:border-white/10 dark:bg-graphite-surface sm:bottom-6 sm:left-16 sm:right-auto sm:w-80"
          >
            {boxPanel === "color" && (
              <div className="space-y-3">
                <div>
                  <p className="pb-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-ice-deep dark:text-ice-bright">
                    {t.wrBoxColorBox}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {TEXT_BOX_COLORS.map((color) =>
                      boxSwatch(
                        color,
                        selectedBox.color === color,
                        TEXT_BOX_COLOR_LABELS[color][lang],
                        () => applyBoxLook("color", color),
                      ),
                    )}
                  </div>
                </div>
                <div>
                  <p className="pb-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-ice-deep dark:text-ice-bright">
                    {t.wrBoxColorText}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {boxSwatch(
                      null,
                      selectedBox.textColor === null,
                      t.wrBoxColorDefault,
                      () => applyBoxLook("textColor", null),
                    )}
                    {TEXT_BOX_COLORS.map((color) =>
                      boxSwatch(
                        color,
                        selectedBox.textColor === color,
                        TEXT_BOX_COLOR_LABELS[color][lang],
                        () => applyBoxLook("textColor", color),
                      ),
                    )}
                  </div>
                </div>
              </div>
            )}
            {boxPanel === "model" && (
              <div className="flex flex-wrap gap-2">
                {TEXT_BOX_VARIANTS.map((variant) => (
                  <button
                    key={variant}
                    type="button"
                    aria-pressed={selectedBox.variant === variant}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => applyBoxLook("variant", variant)}
                    className={`min-h-[44px] rounded-full border px-3.5 text-sm font-semibold transition active:scale-95 ${
                      selectedBox.variant === variant
                        ? "border-ice-deep bg-ice-soft text-ice-deep dark:border-ice-bright dark:bg-ice/15 dark:text-ice-bright"
                        : "border-ice-deep/20 text-ink/70 dark:border-white/15 dark:text-white/70"
                    }`}
                  >
                    {TEXT_BOX_VARIANT_LABELS[variant][lang]}
                  </button>
                ))}
              </div>
            )}
            {boxPanel === "position" && (
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    ["left", t.wrBoxSideLeft],
                    ["center", t.wrBoxSideCenter],
                    ["right", t.wrBoxSideRight],
                  ] as const
                ).map(([side, label]) => (
                  <button
                    key={side}
                    type="button"
                    aria-pressed={selectedBox.side === side}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => setBoxSide(side)}
                    className={`min-h-[44px] flex-1 rounded-full border px-3.5 text-sm font-semibold transition active:scale-95 ${
                      selectedBox.side === side
                        ? "border-ice-deep bg-ice-soft text-ice-deep dark:border-ice-bright dark:bg-ice/15 dark:text-ice-bright"
                        : "border-ice-deep/20 text-ink/70 dark:border-white/15 dark:text-white/70"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Boxed-template picker (rail desktop / bottom bar phone) */}
        {boxMenuOpen && !focusMode && (
          <div
            data-box-menu
            role="menu"
            aria-label={t.wrBox}
            style={
              keyboardInset > 0
                ? { transform: `translateY(-${keyboardInset}px)` }
                : undefined
            }
            className="aks-popover aks-menu-panel fixed bottom-[5.25rem] left-2 right-2 z-40 rounded-[20px] border border-ice-deep/15 bg-white p-2 shadow-lift backdrop-blur transition-transform duration-150 dark:border-white/10 dark:bg-graphite-surface sm:bottom-6 sm:left-16 sm:right-auto sm:w-80 [@media(max-height:600px)]:bottom-20"
          >
            <p className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-[0.16em] text-ice-deep dark:text-ice-bright">
              {t.wrBox}
            </p>
            {pageKind === "chapter" ? (
              <button
                type="button"
                role="menuitem"
                disabled={imageUploading}
                onMouseDown={(e) => e.preventDefault()}
                onClick={openChapterImagePicker}
                className="flex min-h-[48px] w-full flex-col items-start justify-center rounded-[20px] px-3 py-2 text-left transition hover:bg-ice-soft active:scale-[0.99] disabled:opacity-50 dark:hover:bg-ice/10"
              >
                <span className="text-sm font-semibold text-ink dark:text-white">
                  {imageUploading
                    ? lang === "id"
                      ? "Mengunggah gambar…"
                      : "Uploading image…"
                    : lang === "id"
                      ? "Gambar dalam bab"
                      : "Chapter image"}
                </span>
                <span className="text-xs font-semibold text-ink/60 dark:text-white/60">
                  {lang === "id"
                    ? "Unggah JPG/PNG/WebP maks 8 MB, maks 10 gambar per bab"
                    : "Upload JPG/PNG/WebP up to 8 MB, max 10 images per chapter"}
                </span>
              </button>
            ) : null}
            {(
              [
                { kind: "chat" as const, label: t.wrBoxChat, desc: t.wrBoxChatDesc },
                { kind: "document" as const, label: t.wrBoxDocument, desc: t.wrBoxDocumentDesc },
                { kind: "system" as const, label: t.wrBoxSystem, desc: t.wrBoxSystemDesc },
                { kind: "note" as const, label: t.wrBoxNote, desc: t.wrBoxNoteDesc },
                {
                  kind: "status" as const,
                  label: s2("boxStatus", "Kotak Status", "Status Box"),
                  desc: s2(
                    "boxStatusDesc",
                    "Kartu stat tokoh gaya LitRPG: HP/MP dengan bar, STR/AGI angka",
                    "LitRPG character stat card: HP/MP bars, STR/AGI numbers",
                  ),
                },
              ]
            ).map((item) => (
              <button
                key={item.kind}
                type="button"
                role="menuitem"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insertTextBox(item.kind)}
                className="flex min-h-[48px] w-full flex-col items-start justify-center rounded-[20px] px-3 py-2 text-left transition hover:bg-ice-soft active:scale-[0.99] dark:hover:bg-ice/10"
              >
                <span className="text-sm font-semibold text-ink dark:text-white">{item.label}</span>
                <span className="text-xs font-semibold text-ink/60 dark:text-white/60">{item.desc}</span>
              </button>
            ))}
          </div>
        )}

        {/* Writing column */}
        <main
          ref={scrollRef}
          className={
            isStructureDoc
              ? "min-h-0 min-w-0 flex-1 overflow-hidden"
              : "min-w-0 flex-1 overflow-x-hidden overflow-y-auto"
          }
          onWheel={(e) => {
            if (e.deltaY < 0) setTypewriterPause("manualScrollUp");
          }}
          onTouchStart={(e) => {
            touchStartYRef.current = e.touches[0]?.clientY ?? null;
          }}
          onTouchMove={(e) => {
            const startY = touchStartYRef.current;
            const y = e.touches[0]?.clientY;
            // Finger dragging down = scrolling up to review.
            if (startY !== null && y !== undefined && y - startY > 24) {
              setTypewriterPause("manualScrollUp");
            }
          }}
          onScroll={(e) => {
            const top = e.currentTarget.scrollTop;
            if (
              isManualScrollUp(
                top,
                lastScrollTopRef.current,
                Date.now(),
                programmaticScrollAtRef.current,
              )
            ) {
              setTypewriterPause("manualScrollUp");
            }
            setToolbarVisible((visible) =>
              nextToolbarVisibility({
                visible,
                scrollTop: top,
                lastScrollTop: lastScrollTopRef.current,
                now: Date.now(),
                lastProgrammaticAt: programmaticScrollAtRef.current,
                boxSelected: selectedBox !== null,
              }),
            );
            lastScrollTopRef.current = top;
            scheduleResumeSave();
          }}
          onClick={(e) => {
            // Tap on empty editor area (outside the text blocks)
            // brings the floating toolbar back, like clicking
            // empty canvas in Struktur Konflik. Selecting text
            // also brings it back for the format button.
            const target = e.target as HTMLElement;
            const selection = window.getSelection();
            if (
              target === e.currentTarget ||
              target === editorRef.current ||
              (selection && !selection.isCollapsed)
            ) {
              setToolbarVisible(true);
            }
          }}
        >
          <div
            style={isStructureDoc ? undefined : comfortColumnStyle(comfort)}
            className={
              isStructureDoc
                ? "relative flex h-full min-h-0 w-full flex-col"
                : "mx-auto w-full px-5 pb-[45vh] pt-6 transition-[max-width] duration-300 max-sm:pb-[50vh] sm:px-8 sm:pt-9"
            }
          >
            {/* Heading: chapter = [label] [number] - [title];
                document = kind chip + plain title; blank = picker.
                Struktur Konflik: none of it — badge/big title/word
                count over the canvas are gone, the compact title
                floats in the top-left pill instead. */}
            {isStructureDoc ? null : pageKind !== "chapter" ? (
              <div>
                {pageKind === "document" && (
                  <span className="inline-flex items-center rounded-full bg-ice-soft px-3 py-1 text-xs font-semibold text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
                    {`${documentKindLabel(t, documentKind)} · ${t.wrDocPrivate}`}
                  </span>
                )}
                {pageKind === "characters" ? (
                  <>
                    <span className="inline-flex items-center rounded-full bg-ice-soft px-3 py-1 text-xs font-semibold text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
                      {`${t.wrBibleKindCharacter} · ${t.wrDocPrivate}`}
                    </span>
                    <h1 className="mt-2 font-display text-[22px] font-bold leading-tight tracking-tight text-navy dark:text-white sm:text-[26px]">
                      {t.wrBibleKindCharacter}
                    </h1>
                  </>
                ) : (
                <input
                  ref={titleInputRef}
                  aria-label={t.wrDocTitlePlaceholder}
                  value={title}
                  placeholder={
                    pageKind === "blank"
                      ? t.wrNewPageTitle
                      : t.wrDocTitlePlaceholder
                  }
                  maxLength={200}
                  disabled={pageKind === "blank"}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    markDirty();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      focusEditor();
                    }
                  }}
                  className="mt-2 w-full border-b-2 border-transparent bg-transparent px-0 font-display text-[22px] font-bold leading-tight tracking-tight text-navy outline-none transition placeholder:text-ink/30 focus:border-ice dark:text-white dark:placeholder:text-white/30 sm:text-[26px]"
                />
                )}
                {pageKind !== "characters" && (
                <p
                  role="status"
                  className="mt-2 hidden text-xs font-semibold text-ink/55 max-[560px]:block dark:text-white/55"
                >
                  {saveStatusText}
                  {saveStatusText ? " · " : ""}
                  {`${wordCount.toLocaleString(lang === "id" ? "id-ID" : "en-US")} ${t.words}`}
                </p>
                )}
              </div>
            ) : (
            <div
              key={shakeKey}
              className={shakeKey > 0 && titleError ? "aks-shake" : undefined}
            >
              <div className="flex flex-nowrap items-baseline gap-x-2 font-display text-[22px] font-bold leading-tight tracking-tight text-navy dark:text-white sm:text-[26px]">
                <input
                  aria-label={t.wrChapterLabel}
                  title={t.wrChapterLabel}
                  value={label}
                  maxLength={24}
                  onChange={(e) => {
                    setLabel(e.target.value);
                    markDirty();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      focusEditor();
                    }
                  }}
                  className="shrink-0 border-b-2 border-transparent bg-transparent px-0 text-ice-deep outline-none transition placeholder:text-ink/30 focus:border-ice dark:text-ice-bright"
                  style={{ width: `${Math.max(3, label.length + 0.5)}ch` }}
                />
                <input
                  aria-label={t.wrChapterNumberField}
                  title={numberless ? t.wrNumberlessHint : t.wrChapterNumberField}
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={numberInput}
                  onChange={(e) => {
                    setNumberInput(e.target.value.replace(/\D/g, ""));
                    markDirty();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      focusEditor();
                    }
                  }}
                  style={{ width: `${Math.max(1.5, numberInput.length + 0.5)}ch` }}
                  className={`shrink-0 border-b-2 border-transparent bg-transparent px-0 text-center text-ice-deep outline-none transition focus:border-ice dark:text-ice-bright ${numberless ? "opacity-40" : ""}`}
                />
                <span aria-hidden="true" className="shrink-0 text-ink/40 dark:text-white/40">-</span>
                <input
                  ref={titleInputRef}
                  aria-label={t.wrTitlePlaceholder}
                  aria-invalid={titleError}
                  value={title}
                  placeholder={t.wrTitlePlaceholder}
                  maxLength={200}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    if (e.target.value.trim()) {
                      setTitleError(false);
                      setSaveError((prev) => (prev === t.wrTitleRequired ? null : prev));
                    }
                    markDirty();
                  }}
                  onBlur={() => setTitle((prev) => stripChapterTitlePrefix(prev))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      focusEditor();
                      const first = editorRef.current?.firstElementChild;
                      if (first instanceof HTMLElement) placeCaret(first, 0);
                    }
                  }}
                  className={`min-w-0 flex-1 border-b-2 bg-transparent px-0 outline-none transition placeholder:text-ink/30 dark:placeholder:text-white/30 ${
                    titleError
                      ? "border-danger/40"
                      : "border-transparent focus:border-ice"
                  }`}
                />
              </div>
              {titleError && (
                <p role="alert" className="mt-2 text-sm font-semibold text-danger dark:text-danger-bright">
                  {t.wrTitleRequired}
                </p>
              )}
              {numberless && (
                <p className="mt-2 text-[13px] font-medium text-ink/55 dark:text-white/55">
                  {t.wrNumberlessHint}
                </p>
              )}
              <p
                role="status"
                className={`mt-2 hidden text-xs font-semibold max-[560px]:block ${
                  saveStatus === "error"
                    ? "text-danger dark:text-danger-bright"
                    : "text-ink/55 dark:text-white/55"
                }`}
              >
                {saveStatusText}
                {saveStatusText ? " · " : ""}
                {`${wordCount.toLocaleString(lang === "id" ? "id-ID" : "en-US")} ${t.words}`}
                {settings.wordTarget > 0 &&
                  ` · ${t.wrTargetProgress.replace("{count}", String(wordCount)).replace("{target}", String(settings.wordTarget))}`}
                {saveStatus === "error" && (
                  <button
                    type="button"
                    onClick={() => void saveNow({ manual: true })}
                    className="ml-2 rounded-full bg-danger px-2.5 py-1 text-[11px] font-semibold text-white active:scale-95"
                  >
                    {t.retry}
                  </button>
                )}
              </p>
            </div>
            )}

            {/* Alerts: in-flow on text pages; on the full-screen
                Struktur Konflik canvas they float as one stack
                below the top pills instead of shrinking it. */}
            <div
              className={
                isStructureDoc
                  ? "pointer-events-none absolute inset-x-3 top-[calc(3.625rem+env(safe-area-inset-top))] z-40 mx-auto flex max-w-xl flex-col gap-2 [&>*]:pointer-events-auto [&>*]:!mt-0"
                  : "contents"
              }
            >
            {conflict && (
              <div
                role="alert"
                className="aks-fade-in sticky top-3 z-20 mt-6 rounded-[20px] border border-danger/40 bg-danger-soft px-4 py-3 text-sm font-semibold text-danger shadow-card dark:border-danger-bright/40 dark:bg-danger/10 dark:text-danger-bright"
              >
                <p>
                  {s2(
                    "conflictBanner",
                    "Bab ini baru saja berubah di tempat lain (tab/perangkat lain atau editor). Simpan otomatis berhenti supaya tidak menimpa versi itu. Versi kamu aman di sini.",
                    "This chapter just changed elsewhere (another tab/device or an editor). Autosave paused so it does not overwrite that version. Your text is safe here.",
                  )}
                  {conflict.serverUpdatedAt &&
                    ` ${s2("conflictServerAt", "Versi server: {time}.", "Server version: {time}.", {
                      time: new Date(conflict.serverUpdatedAt).toLocaleString(
                        lang === "id" ? "id-ID" : "en-US",
                      ),
                    })}`}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void reloadCurrentChapter()}
                    className="inline-flex min-h-[44px] items-center rounded-full bg-ice px-4 font-semibold text-navy-deeper transition hover:bg-ice-bright active:scale-[0.98]"
                  >
                    {s2("conflictLoadServer", "Muat Versi Server", "Load Server Version")}
                  </button>
                  <button
                    type="button"
                    onClick={() => void resolveConflictKeepMine()}
                    className="inline-flex min-h-[44px] items-center rounded-full px-4 font-semibold text-danger ring-1 ring-danger/40 transition hover:bg-white/60 active:scale-[0.98] dark:text-danger-bright dark:hover:bg-white/10"
                  >
                    {s2("conflictKeepMine", "Timpa dengan Punyaku", "Overwrite with Mine")}
                  </button>
                </div>
              </div>
            )}

            {toolsNotice && !sidebarOpen && (
              <p
                role="status"
                className="aks-fade-in mt-6 rounded-[20px] border border-ice/40 bg-ice-soft px-4 py-3 text-sm font-semibold text-ice-deep dark:bg-ice/10 dark:text-ice-bright"
              >
                {toolsNotice}
              </p>
            )}

            {/* Notice upload gambar: sticky supaya error/sukses
                kelihatan walau penulis di tengah bab. */}
            {imageNotice && (
              <div
                role={imageNotice.kind === "error" ? "alert" : "status"}
                className={`aks-fade-in sticky top-3 z-20 mt-6 flex flex-wrap items-center gap-3 rounded-[20px] border px-4 py-3 text-sm font-semibold shadow-card ${
                  imageNotice.kind === "error"
                    ? "border-danger/40 bg-danger-soft text-danger dark:border-danger-bright/40 dark:bg-danger/10 dark:text-danger-bright"
                    : "border-ice/40 bg-ice-soft text-ice-deep dark:bg-ice/10 dark:text-ice-bright"
                }`}
              >
                <span className="min-w-0 flex-1">{imageNotice.text}</span>
                <button
                  type="button"
                  aria-label={lang === "id" ? "Tutup pemberitahuan" : "Dismiss"}
                  onClick={() => setImageNotice(null)}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full transition hover:bg-white/60 active:scale-95 dark:hover:bg-white/10"
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-4 w-4"><path d="M6 6l12 12M18 6L6 18" /></svg>
                </button>
              </div>
            )}
            {imageUploading && (
              <p
                role="status"
                className="aks-fade-in sticky top-3 z-20 mt-6 flex items-center gap-2 rounded-[20px] border border-ice/40 bg-ice-soft px-4 py-3 text-sm font-semibold text-ice-deep shadow-card dark:bg-ice/10 dark:text-ice-bright"
              >
                <span aria-hidden="true" className="aks-pop inline-block h-2 w-2 shrink-0 rounded-full bg-ice-deep dark:bg-ice-bright" />
                {lang === "id" ? "Mengunggah gambar…" : "Uploading image…"}
              </p>
            )}
            <input
              ref={imageInputRef}
              type="file"
              accept={CHAPTER_IMAGE_ACCEPT}
              className="hidden"
              aria-hidden="true"
              tabIndex={-1}
              onChange={(e) => {
                const file = e.target.files?.[0];
                // Kosongkan supaya file yang sama bisa dipilih lagi.
                e.target.value = "";
                if (file) void uploadChapterImage(file);
              }}
            />

            {saveStatus === "error" && saveError && !conflict && (
              <div
                role="alert"
                className="aks-fade-in sticky top-3 z-20 mt-6 flex flex-wrap items-center gap-3 rounded-[20px] border border-danger/40 bg-danger-soft px-4 py-3 text-sm font-semibold text-danger shadow-card dark:border-danger-bright/40 dark:bg-danger/10 dark:text-danger-bright"
              >
                <span className="min-w-0 flex-1">{saveError}</span>
                <button
                  type="button"
                  onClick={() => void saveNow({ manual: true })}
                  className="inline-flex min-h-[44px] items-center rounded-full bg-danger px-4 font-semibold text-white transition hover:bg-danger active:scale-[0.98]"
                >
                  {t.retry}
                </button>
              </div>
            )}

            {restoreBackup && (
              <div
                role="status"
                className="aks-fade-in sticky top-3 z-20 mt-6 flex flex-wrap items-center gap-3 rounded-[20px] border border-ice/40 bg-ice-soft px-4 py-3 text-sm font-semibold text-ice-deep shadow-card dark:bg-ice/10 dark:text-ice-bright"
              >
                <span className="min-w-0 flex-1">
                  {draftDecision === "conflict-both-changed"
                    ? s2(
                        "draftConflictBanner",
                        "Draf lokal ({time}) dan versi server sama-sama berubah sejak terakhir kamu buka. Pulihkan draf lokal, atau buang dan tetap pakai versi server?",
                        "Your local draft ({time}) and the server version both changed since you last opened this. Restore the local draft, or discard it and keep the server version?",
                        {
                          time: new Date(restoreBackup.savedAt).toLocaleString(
                            lang === "id" ? "id-ID" : "en-US",
                          ),
                        },
                      )
                    : t.wrRestoreBanner.replace(
                        "{time}",
                        new Date(restoreBackup.savedAt).toLocaleString(
                          lang === "id" ? "id-ID" : "en-US",
                        ),
                      )}
                </span>
                <button
                  type="button"
                  onClick={applyRestore}
                  className="inline-flex min-h-[44px] items-center rounded-full bg-ice px-4 font-semibold text-navy-deeper transition hover:bg-ice-bright active:scale-[0.98]"
                >
                  {t.wrRestore}
                </button>
                <button
                  type="button"
                  onClick={discardRestore}
                  className="inline-flex min-h-[44px] items-center rounded-full px-3 font-semibold transition hover:bg-white/60 dark:hover:bg-white/10"
                >
                  {t.wrDiscardLocal}
                </button>
              </div>
            )}

            {longParagraph && (
              <p
                role="status"
                className="mt-6 rounded-[20px] border border-ice/40 bg-ice-soft px-4 py-3 text-sm font-semibold text-ice-deep dark:bg-ice/10 dark:text-ice-bright"
              >
                {t.wrLongParagraph}
              </p>
            )}

            {hintsEnabled &&
              writingHints &&
              (writingHints.repeated.length > 0 ||
                writingHints.fillers.length > 0 ||
                writingHints.longParagraphs.length > 0 ||
                writingHints.longSentences.length > 0) && (
                <div className="mt-4 rounded-[20px] border border-ice-deep/15 bg-ice-soft/40 px-4 py-2.5 text-sm dark:border-white/10 dark:bg-white/5">
                  <button
                    type="button"
                    aria-expanded={hintsOpen}
                    onClick={() => setHintsOpen((prev) => !prev)}
                    className="flex min-h-[36px] w-full items-center gap-2 text-left font-semibold text-ice-deep dark:text-ice-bright"
                  >
                    <span className="min-w-0 flex-1">
                      {s2("hintsTitle", "Petunjuk menulis", "Writing hints")}
                    </span>
                    <span className="shrink-0 rounded-full bg-ice px-2 py-0.5 text-xs font-semibold text-navy-deeper">
                      {writingHints.repeated.length +
                        writingHints.fillers.length +
                        writingHints.longParagraphs.length +
                        writingHints.longSentences.length}
                    </span>
                    <span aria-hidden="true">{hintsOpen ? "▾" : "▸"}</span>
                  </button>
                  {hintsOpen && (
                    <ul className="space-y-1.5 pb-2 pt-1 font-medium leading-relaxed text-ink/75 dark:text-white/75">
                      {writingHints.repeated.slice(0, 5).map((hint, i) => (
                        <li key={`rep-${i}`}>
                          {s2(
                            "hintRepeated",
                            "Kata berulang berurutan: “{word} {word}”",
                            "Repeated word in a row: “{word} {word}”",
                            { word: hint.word },
                          )}
                        </li>
                      ))}
                      {writingHints.fillers.length > 0 && (
                        <li>
                          {s2(
                            "hintFillers",
                            "Kata pengisi ({count}): {words}",
                            "Filler words ({count}): {words}",
                            {
                              count: writingHints.fillers.length,
                              words: [
                                ...new Set(
                                  writingHints.fillers.map((f) => f.word),
                                ),
                              ]
                                .slice(0, 8)
                                .join(", "),
                            },
                          )}
                        </li>
                      )}
                      {writingHints.longParagraphs.length > 0 && (
                        <li>
                          {s2(
                            "hintLongParagraphs",
                            "{count} paragraf sangat panjang — pertimbangkan memecahnya.",
                            "{count} very long paragraphs — consider splitting them.",
                            { count: writingHints.longParagraphs.length },
                          )}
                        </li>
                      )}
                      {writingHints.longSentences.length > 0 && (
                        <li>
                          {s2(
                            "hintLongSentences",
                            "{count} kalimat sangat panjang — pembaca bisa kehabisan napas.",
                            "{count} very long sentences — readers may run out of breath.",
                            { count: writingHints.longSentences.length },
                          )}
                        </li>
                      )}
                    </ul>
                  )}
                </div>
              )}
            </div>

            {pageKind === "characters" ? (
              <div className="mt-8">
                <CharacterPage
                  entries={bibleEntries.filter(
                    (entry) => entry.kind === "character",
                  )}
                  loadError={bibleError}
                  onRetryLoad={() => {
                    setBibleError(false);
                    fetchCharacters(slug)
                      .then((characters) =>
                        setBibleEntries((prev) => {
                          const byId = new Map(
                            prev.map((entry) => [entry.id, entry]),
                          );
                          for (const entry of characters) {
                            byId.set(entry.id, entry);
                          }
                          return [...byId.values()];
                        }),
                      )
                      .catch(() => setBibleError(true));
                  }}
                  onSave={async (draft) => {
                    const input = {
                      name: draft.name,
                      summary: draft.summary,
                      details: draft.details,
                    };
                    const saved = draft.id
                      ? await patchCharacter(slug, draft.id, input)
                      : await createCharacter(slug, input);
                    setBibleEntries((prev) =>
                      draft.id
                        ? prev.map((entry) =>
                            entry.id === saved.id ? saved : entry,
                          )
                        : [...prev, saved],
                    );
                  }}
                  onDelete={async (entry) => {
                    await deleteCharacter(slug, entry.id);
                    setBibleEntries((prev) =>
                      prev.filter((e) => e.id !== entry.id),
                    );
                  }}
                />
              </div>
            ) : structuredDoc && pageKind === "document" ? (
              <div
                className={
                  structuredDoc.format === "structure-v1"
                    ? "min-h-0 flex-1"
                    : "mt-8"
                }
              >
                {structuredDoc.format === "outline-v1" && (
                  <div className="mb-4 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void resyncOutline()}
                      title={t.wrOutlineResyncHint}
                      className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-ice-deep/25 px-4 text-sm font-semibold text-ice-deep transition hover:border-ice hover:bg-ice-soft active:scale-[0.98] dark:border-white/20 dark:text-ice-bright dark:hover:bg-ice/10"
                    >
                      ↻ {t.wrOutlineResync}
                    </button>
                    <button
                      type="button"
                      onClick={() => setWizardOpen(true)}
                      className="inline-flex min-h-[44px] items-center justify-center rounded-full px-4 text-sm font-semibold text-ink/70 transition hover:bg-ice-soft hover:text-ice-deep active:scale-[0.98] dark:text-white/70 dark:hover:bg-white/10 dark:hover:text-ice-bright"
                    >
                      {t.wrWizardOpen}
                    </button>
                  </div>
                )}
                <StructuredDocEditor
                  doc={structuredDoc}
                  t={t}
                  onChange={(next) => {
                    setStructuredDoc(next);
                    structuredDocRef.current = next;
                    markDirty();
                  }}
                />
              </div>
            ) : (
            <div
              ref={editorRef}
              contentEditable
              suppressContentEditableWarning
              role="textbox"
              aria-multiline="true"
              aria-label={headingPreview}
              data-placeholder={t.wrBodyPlaceholder}
              data-empty={isEmpty}
              spellCheck
              onBeforeInput={onEditorBeforeInput}
              onInput={onEditorInput}
              onKeyDown={onEditorKeyDown}
              onKeyUp={onEditorKeyUp}
              onPaste={onEditorPaste}
              onMouseDown={(e) => {
                // Click/tap on blank editor area outside any block
                // (below/above the text, gaps between blocks): the
                // browser would drop the caret inside the nearest
                // box, trapping narration there. Put it in the
                // normal paragraph at that slot instead, creating
                // the escape paragraph when the slot borders a
                // box/divider (Rizieq, 2026-12-18).
                if (e.target !== e.currentTarget) return;
                const editor = e.currentTarget;
                const blocks = Array.from(editor.children).filter(
                  (el): el is HTMLElement => el instanceof HTMLElement,
                );
                if (blocks.length === 0) return;
                const slot = blankClickSlot(
                  blocks.map((el) => {
                    const rect = el.getBoundingClientRect();
                    return { top: rect.top, bottom: rect.bottom };
                  }),
                  e.clientY,
                );
                const before = slot > 0 ? blocks[slot - 1] : undefined;
                const after = slot < blocks.length ? blocks[slot] : undefined;
                const bordersBox =
                  isEscapeBlockKind(before?.dataset.kind) ||
                  isEscapeBlockKind(after?.dataset.kind);
                if (!bordersBox && before && after) return; // plain gap: native caret is fine
                e.preventDefault();
                editor.focus();
                if (after && !isEscapeBlockKind(after.dataset.kind)) {
                  placeCaret(after, 0);
                } else if (before && !isEscapeBlockKind(before.dataset.kind)) {
                  placeCaret(before, (before.textContent ?? "").length);
                } else {
                  const p = makeEscapeParagraph();
                  if (after) after.before(p);
                  else editor.appendChild(p);
                  placeCaret(p, 0);
                }
              }}
              onClick={(e) => {
                // Klik gambar bab: aktifkan panel ukurannya.
                // Klik blok lain: panel ditutup.
                const figure = (e.target as HTMLElement).closest<HTMLElement>(
                  ".nv-chapter-image",
                );
                selectChapterImage(figure);
                const token = (e.target as HTMLElement).closest<HTMLElement>(".nv-bible-token");
                if (token) openTokenPopover(token);
                // Clicking into earlier text pauses centering for
                // review; clicking back to the writing position
                // (end of chapter) resumes it.
                window.setTimeout(() => {
                  if (caretAtWritingPosition()) {
                    setTypewriterPause("caretAtWritingPosition");
                  } else {
                    setTypewriterPause("caretEarlier");
                  }
                }, 0);
              }}
              onMouseOver={(e) => {
                const token = (e.target as HTMLElement).closest<HTMLElement>(".nv-bible-token");
                if (!token) return;
                if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
                hoverTimerRef.current = window.setTimeout(
                  () => openTokenPopover(token),
                  400,
                );
              }}
              onMouseOut={(e) => {
                if ((e.target as HTMLElement).closest(".nv-bible-token")) {
                  if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
                }
              }}
              style={comfortEditorStyle(comfort)}
              className="nv-editor mt-8 min-h-[50vh] font-reader text-ink/95 transition-[font-size,line-height] duration-200 dark:text-white/95"
            />
            )}
          </div>
        </main>

        {/* Warm night tint over the writing area only (not the rail
            or pinned panel); pointer-events-none so writing is
            unaffected. */}
        {comfort.warmTint && (
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-y-0 right-0 z-10 bg-[#f2b544]/10 mix-blend-multiply transition-opacity duration-300 dark:bg-[#d97706]/15 ${
              focusMode ? "left-0" : "left-0 sm:left-14"
            }`}
          />
        )}

        {/* Split view: pinned private document / Tokoh beside the
            chapter (desktop). Drag the left edge or use arrow keys
            on it to resize; width persists in comfort settings. */}
        {pin && !focusMode && (
          <aside
            aria-label={`${cs.splitView}: ${pinnedTitle}`}
            style={{ width: `min(${comfort.splitWidthPx}px, 42vw)` }}
            className="aks-fade-in relative z-30 my-2 mr-2 hidden shrink-0 flex-col overflow-hidden rounded-[24px] border border-ice-deep/15 bg-white/95 shadow-card backdrop-blur dark:border-white/10 dark:bg-graphite/95 lg:flex"
          >
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label={cs.splitWidth}
              aria-valuenow={comfort.splitWidthPx}
              aria-valuemin={COMFORT_RANGES.splitWidthPx.min}
              aria-valuemax={COMFORT_RANGES.splitWidthPx.max}
              tabIndex={0}
              onPointerDown={startSplitDrag}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                  e.preventDefault();
                  updateComfort({
                    splitWidthPx:
                      comfort.splitWidthPx + (e.key === "ArrowLeft" ? 20 : -20),
                  });
                }
              }}
              className="group absolute inset-y-0 left-0 z-10 w-3 -translate-x-1/2 cursor-col-resize touch-none outline-none transition hover:bg-ice/30 focus-visible:bg-ice/40"
            >
              {/* Visible grip so the resize handle is discoverable. */}
              <span
                aria-hidden="true"
                className="absolute left-1/2 top-1/2 flex h-14 w-[6px] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-ice-deep/35 transition group-hover:bg-ice-deep/70 group-focus-visible:bg-ice-deep dark:bg-ice/40 dark:group-hover:bg-ice"
              >
                <span className="h-6 w-[2px] rounded-full bg-white" />
              </span>
            </div>
            {pinnedHeader()}
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4">
              {pinnedContent}
            </div>
          </aside>
        )}

        {loadState === "loading" && (
          <div
            role="status"
            aria-busy="true"
            aria-label={t.wrLoading}
            className="absolute inset-0 z-40 flex items-center justify-center bg-white dark:bg-graphite"
          >
            <div className="px-4 text-center">
              <LogoLoader label={t.wrLoading} className="h-16 w-16" />
              <div aria-hidden="true" className="mx-auto mt-5 w-64 max-w-full space-y-2.5">
                <div className="aks-skeleton mx-auto h-3 w-40 max-w-full" />
                <div className="aks-skeleton h-3 w-full" />
                <div className="aks-skeleton mx-auto h-3 w-48 max-w-full" />
              </div>
              {loadSlow && (
                <div className="aks-fade-in mt-6">
                  <p className="mx-auto max-w-sm text-sm font-semibold text-ink/70 dark:text-white/70">
                    {s2(
                      "loadSlow",
                      "Memuatnya lebih lama dari biasanya. Kamu bisa menunggu sebentar lagi atau coba muat ulang — teks di server tidak berubah.",
                      "This is taking longer than usual. You can wait a bit more or retry — nothing on the server has changed.",
                    )}
                  </p>
                  <button
                    type="button"
                    onClick={retryLoad}
                    className="aks-btn-primary mt-4 !px-5 text-sm"
                  >
                    {t.retry}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Focus-mode floating exit */}
      {focusMode && (
        <button
          type="button"
          onClick={() => setFocusMode(false)}
          title={t.wrExitFocus}
          aria-label={t.wrExitFocus}
          className={`aks-fade-in fixed right-5 z-40 inline-flex min-h-[44px] items-center gap-2 rounded-full bg-ice-calm px-4 text-sm font-semibold text-white transition hover:bg-ice-deep active:scale-[0.98] ${
            // Above the Struktur graph toolbar, not on top of it.
            isStructureDoc
              ? "bottom-[calc(6rem+env(safe-area-inset-bottom))]"
              : "bottom-5"
          }`}
        >
          <RailIcon path={ICON.focus} />
          {t.wrExitFocus}
          <kbd className="rounded-md bg-navy-deeper/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold [@media(pointer:coarse)]:hidden">
            Esc
          </kbd>
        </button>
      )}

      {/* New-page type picker: "+ Tambah" opened a blank page, this
          popup asks what it becomes (Maulana, 2026-12-13). */}
      {pickerOpen && (
        <div
          className="aks-modal-backdrop fixed inset-0 z-[70] flex items-center justify-center bg-navy-deeper/50 p-3 backdrop-blur-md dark:bg-black/60 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={t.wrNewPageTitle}
          onClick={() => {
            if (!pickerBusy) cancelNewPage();
          }}
        >
          <div
            className="aks-modal-panel flex max-h-[calc(100dvh-1rem)] w-full max-w-sm flex-col overflow-hidden rounded-[20px] border border-ice-deep/15 bg-white shadow-lift backdrop-blur dark:border-white/10 dark:bg-graphite sm:max-h-[92dvh] [@media(max-height:600px)]:max-h-[calc(100dvh-1rem)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pb-2">
            <h2 className="text-base font-semibold tracking-tight text-navy dark:text-white">
              {t.wrNewPageTitle}
            </h2>
            <p className="mt-0.5 text-xs font-medium leading-relaxed text-ink/55 dark:text-white/55 [@media(max-height:600px)]:hidden">
              {t.wrNewPageHint}
            </p>
            {pickerError && (
              <p role="alert" className="mt-3 rounded-xl bg-danger-soft px-3 py-2 text-sm font-semibold text-danger dark:bg-danger/10 dark:text-danger-bright">
                {pickerError}
              </p>
            )}
            <ul className="mt-3 space-y-0.5">
              {(
                [
                  { choice: "chapter" as const, icon: "§", label: t.wrPageChapter, desc: t.wrPageChapterDesc },
                  { choice: "outline" as const, icon: "≡", label: t.wrDocOutline, desc: t.wrDocOutlineDesc },
                  { choice: "structure" as const, icon: "⑂", label: t.wrDocStructure, desc: t.wrDocStructureDesc },
                  { choice: "worldbuilding" as const, icon: "◎", label: t.wrDocWorldbuilding, desc: t.wrDocWorldbuildingDesc },
                  { choice: "notes" as const, icon: "✎", label: t.wrDocNotes, desc: t.wrDocNotesDesc },
                  { choice: "character" as const, icon: "☺", label: t.wrBibleKindCharacter, desc: t.wrDocCharacterDesc },
                ]
              ).map((option) => (
                <li key={option.choice}>
                  <button
                    type="button"
                    disabled={pickerBusy}
                    onClick={() => void chooseNewPage(option.choice)}
                    className="flex min-h-[48px] w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition hover:bg-ice-soft/70 active:scale-[0.99] disabled:opacity-60 dark:hover:bg-ice/10"
                  >
                    <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-ice-soft text-sm font-semibold text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
                      {option.icon}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-navy dark:text-white">
                        {option.label}
                      </span>
                      <span className="block truncate text-xs font-medium leading-snug text-ink/55 dark:text-white/55 [@media(max-height:600px)]:hidden">
                        {option.desc}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            </div>
            {/* Sticky footer: Batal always visible at 587px height. */}
            <div className="shrink-0 border-t border-ice-deep/10 bg-transparent px-4 py-2 [padding-bottom:calc(0.5rem+env(safe-area-inset-bottom))] dark:border-white/10">
              <button
                type="button"
                disabled={pickerBusy}
                onClick={cancelNewPage}
                className="aks-btn-ghost w-full font-semibold ring-1 ring-ice-deep/20 dark:ring-white/20"
              >
                {t.wrNewPageCancel}
              </button>
            </div>
          </div>
        </div>
      )}

      {wizardOpen && (
        <OutlineWizard
          t={t}
          busy={pickerBusy}
          error={pickerError}
          initialPremise={
            myNovels.find((n) => n.slug === slug)?.synopsis ?? ""
          }
          onFinish={(answers) => void finishWizard(answers)}
          onDirect={() => void directOutline()}
          onCancel={() => {
            setWizardOpen(false);
            setPickerOverlay(false);
            if (pageKind === "blank") {
              // Batal returns to the editor (blank chapter draft),
              // not back into the picker (loop).
              setPageKind("chapter");
              pageKindRef.current = "chapter";
              window.setTimeout(() => titleInputRef.current?.focus(), 50);
            }
          }}
        />
      )}

      {/* Overlay chapter sidebar */}
      <div
        inert={!sidebarOpen}
        className={`fixed inset-0 z-50 ${sidebarOpen ? "" : "pointer-events-none"}`}
      >
        <button
          type="button"
          aria-label={t.menuClose}
          tabIndex={sidebarOpen ? 0 : -1}
          onClick={() => setSidebarOpen(false)}
          data-open={sidebarOpen}
          className="aks-drawer-backdrop absolute inset-0 h-full w-full cursor-default bg-navy-deeper/50 backdrop-blur-sm dark:bg-black/60"
        />
        <div
          ref={drawerPanelRef}
          role="dialog"
          aria-modal="true"
          aria-label={t.wrOpenChapterList}
          inert={!sidebarOpen}
          data-open={sidebarOpen}
          className="aks-drawer-panel absolute inset-y-2 left-2 flex h-auto max-h-[calc(100dvh-1rem)] w-[320px] max-w-[calc(100vw-1rem)] flex-col overflow-hidden rounded-[28px] border border-ink/[0.06] bg-white text-ink shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-graphite dark:text-white lg:inset-y-3 lg:left-3 lg:w-[340px]"
        >
          {/* Logo headline stays (Rizieq corrected 2026-12-18:
              the "Bab & Dokumen" header goes, not the logo). */}
          <div className="flex shrink-0 items-center justify-between px-5 pt-4">
            <Logo markClassName="h-7 w-7" wordmarkClassName="text-[19px]" />
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              aria-label={t.menuClose}
              className="aks-icon-btn -mr-2 !rounded-full bg-ink/[0.04] dark:bg-white/[0.06] [&_svg]:h-5 [&_svg]:w-5"
            >
              <RailIcon path={ICON.close} />
            </button>
          </div>
          <p className="shrink-0 truncate px-5 pt-4 text-[15px] font-semibold leading-snug text-ink dark:text-white" title={novelTitle}>
            {novelTitle}
          </p>
          {myNovels.length > 1 && (
            <div className="shrink-0 px-5 pt-3">
              <label className="sr-only" htmlFor="wr-novel-switcher">
                {t.studioSwitchNovel}
              </label>
              <select
                id="wr-novel-switcher"
                value={slug}
                onChange={(e) => {
                  const next = myNovels.find((n) => n.slug === e.target.value);
                  if (next) void goToNovel(next);
                }}
                className="min-h-[44px] w-full rounded-full border border-transparent bg-ink/[0.04] px-4 text-sm font-medium text-ink outline-none backdrop-blur transition duration-200 hover:bg-ink/[0.06] focus:border-ice/40 focus:ring-2 focus:ring-ice/25 dark:bg-white/[0.06] dark:text-white dark:hover:bg-white/[0.09]"
              >
                {myNovels.map((n) => (
                  <option key={n.id} value={n.slug}>
                    {n.title}
                  </option>
                ))}
              </select>
            </div>
          )}
          {/* + Tambah lives in the fixed header block, outside the
              scroll area: inside the chapter group it painted over
              the novel title / group header while scrolling. */}
          <div className="shrink-0 px-5 pb-3 pt-4">
            <input
              type="search"
              data-drawer-search
              value={drawerQuery}
              onChange={(e) => setDrawerQuery(e.target.value)}
              placeholder={lang === "id" ? "Cari bab atau dokumen…" : "Search chapters or documents…"}
              aria-label={lang === "id" ? "Cari bab atau dokumen" : "Search chapters or documents"}
              className="mb-2 min-h-[44px] w-full rounded-full border border-transparent bg-ink/[0.04] px-4 text-sm font-medium text-ink outline-none backdrop-blur transition focus:border-ice/40 focus:ring-2 focus:ring-ice/25 dark:bg-white/[0.06] dark:text-white"
            />
            <button
              type="button"
              onClick={openNewPagePicker}
              className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-full bg-ice-calm px-4 text-sm font-semibold leading-none text-white shadow-sm transition duration-200 hover:bg-ice-calmHover active:scale-[0.98] [&_svg]:h-[17px] [&_svg]:w-[17px]"
            >
              <RailIcon path={ICON.plus} />
              {t.wrAddMenu}
            </button>
          </div>
          {/* Chapter order has its OWN scroll container (Rizieq,
              2026-12-18): hundreds of chapters scroll here only.
              Logo/title/+ Tambah above and Alat Tulis/Novel Ini +
              back/gear below are shrink-0 outside it, so they stay
              put; overscroll-contain stops scroll chaining. */}
          <div data-drawer-scroll onScroll={() => setChapterMenu(null)} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-3 pb-6 pt-2 [scroll-padding-block:1rem] [scrollbar-width:thin] [scrollbar-color:rgba(3,105,161,0.35)_transparent] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-ice-deep/30 hover:[&::-webkit-scrollbar-thumb]:bg-ice-deep/50 dark:[&::-webkit-scrollbar-thumb]:bg-white/25 dark:hover:[&::-webkit-scrollbar-thumb]:bg-white/40">
            {/* Chapter list directly, no "Bab & Dokumen" section
                header (Rizieq, 2026-12-18): the drawer opens
                straight into the chapter order. Alat Tulis and
                Novel Ini stay pinned at the bottom. */}
            <div className="py-1">
            {pageKind === "chapter" && chapterNumber === null && (
              <>
                <p className="aks-kicker px-2 pb-2">
                  {t.wrDrafts}
                </p>
                <ul className="mb-5">
                  <li>
                    <span
                      aria-current="true"
                      className="flex items-center gap-2 rounded-2xl bg-ice-soft/90 px-3 py-2.5 font-semibold shadow-sm text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
                    >
                      <span className="min-w-0 flex-1 truncate text-sm leading-snug">
                        {headingPreview}
                      </span>
                    </span>
                  </li>
                </ul>
              </>
            )}
            {chapterActionNotice && (
              <p
                role={chapterActionNotice.kind === "error" ? "alert" : "status"}
                className={`mb-3 rounded-2xl px-3 py-2.5 text-sm font-medium leading-snug ${
                  chapterActionNotice.kind === "error"
                    ? "bg-danger-soft text-danger dark:bg-danger/10 dark:text-danger-bright"
                    : "bg-ice-soft text-ice-deep dark:bg-ice/10 dark:text-ice-bright"
                }`}
              >
                {chapterActionNotice.message}
              </p>
            )}
            {chaptersError && (
              <div className="mb-3 rounded-2xl bg-danger-soft px-3 py-2.5 text-sm font-medium leading-snug text-danger dark:bg-danger/10 dark:text-danger-bright">
                <p role="alert">
                  {s2(
                    "chapterListLoadError",
                    "Daftar bab gagal dimuat — ini bukan berarti novelnya belum punya bab.",
                    "The chapter list failed to load — that does not mean the novel has no chapters.",
                  )}
                </p>
                <button
                  type="button"
                  onClick={() => void retryChapterList()}
                  className="mt-2 inline-flex min-h-[36px] items-center rounded-full bg-white px-3.5 text-sm font-semibold text-danger ring-1 ring-danger/40 transition hover:bg-danger-soft dark:bg-white/10 dark:text-danger-bright dark:ring-danger-bright/40"
                >
                  {t.retry}
                </button>
              </div>
            )}
            {documentsError && (
              <div className="mb-3 rounded-2xl bg-danger-soft px-3 py-2.5 text-sm font-medium leading-snug text-danger dark:bg-danger/10 dark:text-danger-bright">
                <p role="alert">
                  {s2(
                    "documentListLoadError",
                    "Daftar dokumen gagal dimuat — dokumenmu tidak hilang, daftarnya saja yang belum tampil.",
                    "The document list failed to load — your documents are not gone, only the list is missing.",
                  )}
                </p>
                <button
                  type="button"
                  onClick={() => void retryDocumentList()}
                  className="mt-2 inline-flex min-h-[36px] items-center rounded-full bg-white px-3.5 text-sm font-semibold text-danger ring-1 ring-danger/40 transition hover:bg-danger-soft dark:bg-white/10 dark:text-danger-bright dark:ring-danger-bright/40"
                >
                  {t.retry}
                </button>
              </div>
            )}
            {chapters.length > 0 && (
              <>
                <div className="flex items-center gap-1.5 px-2 pb-2.5 pt-1">
                  <p className="aks-kicker min-w-0 flex-1">
                    {s2("chapterListTitle", "Daftar Bab", "Chapters")}
                  </p>
                  <button
                    type="button"
                    aria-pressed={reorderMode}
                    disabled={drawerQuery.trim() !== ""}
                    title={drawerQuery.trim() !== "" ? (lang === "id" ? "Kosongkan pencarian dulu untuk mengurutkan" : "Clear search to reorder") : undefined}
                    onClick={() => setReorderMode((prev) => !prev)}
                    className={`inline-flex min-h-[32px] items-center rounded-full px-3 text-xs font-semibold leading-none transition duration-200 active:scale-[0.98] ${
                      reorderMode
                        ? "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
                        : "text-ink/55 hover:bg-ink/[0.04] hover:text-ink dark:text-white/55 dark:hover:bg-white/[0.06] dark:hover:text-white"
                    }`}
                  >
                    {s2("reorderMode", "Urutkan", "Reorder")}
                  </button>
                  <button
                    type="button"
                    aria-pressed={bulkMode}
                    disabled={drawerQuery.trim() !== ""}
                    title={drawerQuery.trim() !== "" ? (lang === "id" ? "Kosongkan pencarian dulu untuk memilih" : "Clear search to select") : undefined}
                    onClick={() => {
                      setBulkMode((prev) => !prev);
                      setBulkSelected([]);
                    }}
                    className={`inline-flex min-h-[32px] items-center rounded-full px-3 text-xs font-semibold leading-none transition duration-200 active:scale-[0.98] ${
                      bulkMode
                        ? "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
                        : "text-ink/55 hover:bg-ink/[0.04] hover:text-ink dark:text-white/55 dark:hover:bg-white/[0.06] dark:hover:text-white"
                    }`}
                  >
                    {s2("bulkMode", "Pilih", "Select")}
                  </button>
                </div>
                {bulkMode && (
                  <div className="aks-fade-in mb-3 rounded-[20px] border border-ink/[0.06] bg-white/60 px-3 py-3 backdrop-blur dark:border-white/10 dark:bg-white/[0.04]">
                    <p className="text-sm font-semibold text-navy dark:text-white">
                      {s2(
                        "bulkSelectedCount",
                        "{count} bab dipilih",
                        "{count} chapters selected",
                        { count: bulkSelected.length },
                      )}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        disabled={bulkBusy || bulkSelected.length === 0}
                        onClick={() => void runBulkAction("draft")}
                        className="aks-btn-secondary aks-btn-sm !rounded-full disabled:opacity-50"
                      >
                        {s2("bulkDraft", "Jadikan Draf", "Move to Draft")}
                      </button>
                    </div>
                  </div>
                )}
                {(() => {
                  const q = drawerQuery.trim().toLowerCase();
                  const visible = q
                    ? chapters.filter((c) =>
                        formatChapterTitle(c.chapterLabel, c.number, c.title)
                          .toLowerCase()
                          .includes(q),
                      )
                    : chapters;
                  return visible.length === 0 ? (
                    <p className="px-2 py-3 text-sm font-medium text-ink/55 dark:text-white/55">
                      {lang === "id" ? "Tidak ada bab yang cocok." : "No chapters match."}
                    </p>
                  ) : (
                    <ul className="space-y-1">{visible.map(chapterListItem)}</ul>
                  );
                })()}
              </>
            )}
            {chapters.length === 0 && chapterNumber !== null && !chaptersError && (
              <StudioEmptyState
                compact
               
                title={t.studioNoChapters}
                hint={s2(
                  "noChaptersHint",
                  "Bab pertamamu akan muncul di sini.",
                  "Your first chapter will appear here.",
                )}
              />
            )}
            {(
              <div className="pt-5">
                {/* Halaman Tokoh per karya: selalu ada, isinya
                    daftar tokoh yang dipanggil @ di bab. */}
                <div className="mb-4">
                  <p className="px-2 pb-1 text-xs font-semibold leading-none text-ink/55 dark:text-white/55">
                    {t.wrBibleKindCharacter}
                  </p>
                  <ul className="space-y-0.5">
                    <li
                      className={`flex items-center gap-1 rounded-2xl px-1 py-0.5 transition duration-200 ${
                        pageKind === "characters"
                          ? "bg-ice-soft/90 text-ice-deep shadow-sm dark:bg-ice/15 dark:text-ice-bright"
                          : "text-ink/75 hover:bg-ink/[0.04] hover:text-ink dark:text-white/75 dark:hover:bg-white/[0.06] dark:hover:text-white"
                      }`}
                    >
                      <button
                        type="button"
                        aria-current={
                          pageKind === "characters" ? "true" : undefined
                        }
                        onClick={() => void goToPage("tokoh")}
                        className="flex min-w-0 flex-1 items-center gap-2 rounded-2xl px-2.5 py-2 text-left"
                      >
                        <span
                          className={`min-w-0 flex-1 break-words text-sm leading-snug ${pageKind === "characters" ? "font-semibold" : "font-medium"}`}
                        >
                          {`${t.wrBibleKindCharacter}${bibleEntries.filter((e) => e.kind === "character").length > 0 ? ` (${bibleEntries.filter((e) => e.kind === "character").length})` : ""}`}
                        </span>
                      </button>
                    </li>
                  </ul>
                </div>
                {DOCUMENT_KINDS.map((kind) => {
                  const docs = documents.filter((d) => d.kind === kind);
                  if (docs.length === 0) return null;
                  return (
                    <div key={kind} className="mb-4 last:mb-1">
                      <p className="px-2 pb-1 text-xs font-semibold leading-none text-ink/55 dark:text-white/55">
                        {documentKindLabel(t, kind)}
                      </p>
                      <ul className="space-y-0.5">
                        {docs
                          .filter((doc) =>
                            (doc.title.trim() || documentKindLabel(t, doc.kind))
                              .toLowerCase()
                              .includes(drawerQuery.trim().toLowerCase()),
                          )
                          .map((doc) => {
                          const active =
                            pageKind === "document" && doc.id === documentId;
                          const isPinned =
                            pin?.kind === "document" && pin.documentId === doc.id;
                          return (
                            <li
                              key={doc.id}
                              className={`flex items-center gap-1 rounded-2xl px-1 py-0.5 transition duration-200 ${
                                active
                                  ? "bg-ice-soft/90 text-ice-deep shadow-sm dark:bg-ice/15 dark:text-ice-bright"
                                  : "text-ink/75 hover:bg-ink/[0.04] hover:text-ink dark:text-white/75 dark:hover:bg-white/[0.06] dark:hover:text-white"
                              }`}
                            >
                              <button
                                type="button"
                                aria-current={active ? "true" : undefined}
                                onClick={() => void goToPage(`doc-${doc.id}`)}
                                className="flex min-w-0 flex-1 items-center gap-2 rounded-2xl px-2.5 py-2 text-left"
                              >
                                <span
                                  className={`min-w-0 flex-1 break-words text-sm leading-snug ${active ? "font-semibold" : "font-medium"}`}
                                >
                                  {doc.title.trim() ||
                                    documentKindLabel(t, doc.kind)}
                                </span>
                              </button>
                              <button
                                type="button"
                                aria-pressed={isPinned}
                                title={isPinned ? cs.unpin : cs.pinDocument}
                                aria-label={`${isPinned ? cs.unpin : cs.pinDocument}: ${`${doc.title.trim() || documentKindLabel(t, doc.kind)} `}`}
                                onClick={() => {
                                  setSidebarOpen(false);
                                  choosePin(
                                    isPinned
                                      ? null
                                      : { kind: "document", documentId: doc.id },
                                  );
                                }}
                                className={`mr-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition duration-200 active:scale-95 [&_svg]:h-[18px] [&_svg]:w-[18px] ${
                                  isPinned
                                    ? "text-ice-deep dark:text-ice-bright"
                                    : "text-ink/40 hover:bg-ink/[0.06] hover:text-ink dark:text-white/40 dark:hover:bg-white/10 dark:hover:text-white"
                                }`}
                              >
                                <RailIcon path={ICON.pin} />
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  );
                })}
              </div>
            )}
            </div>
          </div>
          {/* Alat Tulis + Novel Ini: pinned at the drawer bottom,
              directly above the back link. Closed, only their
              headers show; opened, the group rises into the space
              above (chapter list shrinks and keeps scrolling) and
              its own content scrolls internally. */}
          <div
            data-drawer-bottom-groups
            className="shrink-0 border-t border-ink/[0.06] bg-transparent px-3 py-1.5 backdrop-blur dark:border-white/[0.08]"
          >
            <DrawerGroup
              title={t.fixWritingTools}
              icon={<RailIcon path={ICON.palette} />}
              badge={pendingSuggestions ?? 0}
              open={drawerBottomGroup === "tools"}
              onToggle={() => toggleDrawerBottomGroup("tools")}
              contentClassName="max-h-[max(0px,min(40dvh,calc(100dvh_-_26rem)))] overflow-x-hidden overflow-y-auto overscroll-contain [scrollbar-width:thin] [scrollbar-color:rgba(3,105,161,0.35)_transparent] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-ice-deep/30 dark:[&::-webkit-scrollbar-thumb]:bg-white/25"
            >
              <ul className="space-y-1">
                <DrawerRow label={t.wrBible} icon={<RailIcon path={ICON.bible} />} onClick={() => openToolsPanel("bible")} />
                <DrawerRow
                  label={cs.pinDocument}
                  icon={<RailIcon path={ICON.pin} />}
                  onClick={() => {
                    setSidebarOpen(false);
                    setPinPickerOpen(true);
                  }}
                />
                {pageKind === "chapter" && (
                  <DrawerRow
                    label={t.wrPreview}
                    icon={<RailIcon path={ICON.focus} />}
                    onClick={() => {
                      setSidebarOpen(false);
                      openPreview();
                    }}
                  />
                )}
                <DrawerRow
                  label={s2("findReplaceTitle", "Cari & Ganti", "Find & Replace")}
                  icon={<RailIcon path={ICON.search} />}
                  onClick={() => openToolsPanel("findReplace")}
                />
                <DrawerRow
                  label={s2("versionHistoryTitle", "Riwayat Versi", "Version History")}
                  icon={<RailIcon path={ICON.refresh} />}
                  onClick={() => openToolsPanel("versions")}
                />
                <DrawerRow
                  label={s2("nameGenTitle", "Generator Nama Tokoh", "Character Name Generator")}
                  icon={<RailIcon path={ICON.palette} />}
                  onClick={() => openToolsPanel("names")}
                />
                <DrawerRow
                  label={s2("insightsTitle", "Wawasan Penulis", "Author Insights")}
                  icon={<RailIcon path={ICON.layers} />}
                  onClick={() => openToolsPanel("insights")}
                />
                <li>
                  <Link
                    href="/studio/writer?tab=works"
                    onClick={(e) => {
                      e.preventDefault();
                      void flushAndNavigate(
                        "/studio/writer?tab=works",
                        s2("exportImport", "Ekspor & Impor Naskah", "Export & Import Manuscript"),
                      );
                    }}
                    className="flex min-h-[42px] items-center gap-3 rounded-full px-3 text-sm font-medium leading-snug text-ink/75 transition duration-200 hover:bg-ink/[0.04] hover:text-ink dark:text-white/75 dark:hover:bg-white/[0.06] dark:hover:text-white"
                  >
                    {s2("exportImport", "Ekspor & Impor Naskah", "Export & Import Manuscript")}
                  </Link>
                </li>
              </ul>
              {toolsNotice && (
                <p
                  role="status"
                  className="aks-fade-in mt-3 rounded-2xl bg-ice-soft px-3 py-2.5 text-sm font-medium leading-snug text-ice-deep dark:bg-ice/10 dark:text-ice-bright"
                >
                  {toolsNotice}
                </p>
              )}
            </DrawerGroup>
          </div>
          {/* Back link + Pengaturan side by side (Rizieq,
              2026-12-18): the gear opens writing-comfort settings
              (focus mode, font size, spacing, column, tint) — NOT
              chapter settings panel is gone (Rizieq, 2026-12-18):
              price/schedule live in the Terbitkan Bab dialog. */}
          <div className="flex shrink-0 items-center gap-2 border-t border-ink/[0.06] bg-transparent px-3 py-2 backdrop-blur [padding-bottom:calc(0.5rem+env(safe-area-inset-bottom))] dark:border-white/[0.08]">
            <Link
              href="/studio"
              onClick={(e) => {
                e.preventDefault();
                void flushAndNavigate("/studio", t.navStudio);
              }}
              className="flex min-h-[44px] min-w-0 flex-1 items-center rounded-full px-3 text-sm font-semibold leading-none text-ink/70 transition duration-200 hover:bg-ink/[0.04] hover:text-ink dark:text-white/70 dark:hover:bg-white/[0.06] dark:hover:text-white"
            >
              ← {t.navStudio}
            </Link>
            <button
              type="button"
              onClick={() => openToolsPanel("comfort")}
              className="flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full bg-ink/[0.04] px-3.5 text-sm font-semibold leading-none text-ink/70 transition duration-200 hover:bg-ink/[0.07] hover:text-ink active:scale-[0.98] dark:bg-white/[0.06] dark:text-white/70 dark:hover:bg-white/[0.09] dark:hover:text-white [&_svg]:h-[17px] [&_svg]:w-[17px]"
            >
              <RailIcon path={ICON.gear} />
              {t.wrSettings}
            </button>
          </div>
        </div>
      </div>

      {/* Per-chapter ⋯ menu: fixed so drawer scroll never clips it;
          backdrop click / Esc closes. */}
      {chapterMenu && (
        <>
          <button
            type="button"
            aria-label={t.menuClose}
            onClick={() => setChapterMenu(null)}
            className="fixed inset-0 z-[65] cursor-default"
          />
          <div
            role="menu"
            aria-label={formatChapterTitle(
              chapterMenu.chapter.chapterLabel,
              chapterMenu.chapter.number,
              chapterMenu.chapter.title,
            )}
            style={{ top: chapterMenu.top, left: chapterMenu.left }}
            className="aks-popover fixed z-[66] w-52 rounded-[24px] border border-ink/[0.06] bg-white p-1.5 shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-graphite-surface"
          >
            {(() => {
              const menuChapter = chapterMenu.chapter;
              const menuStatus = akspenStatusOf(akspenPub, menuChapter.number);
              const menuItemClass =
                "flex min-h-[44px] w-full items-center rounded-2xl px-3.5 text-left text-sm font-semibold text-ink/85 transition hover:bg-ice-soft hover:text-ice-deep disabled:opacity-40 dark:text-white/85 dark:hover:bg-white/10 dark:hover:text-ice-bright";
              return (
                <>
                  {menuStatus !== "published" && (
                    <button
                      type="button"
                      role="menuitem"
                      disabled={chapterMenuBusy}
                      onClick={() =>
                        void runChapterMenuAction("publish", menuChapter)
                      }
                      className={menuItemClass}
                    >
                      {lang === "id" ? "Terbitkan" : "Publish"}
                    </button>
                  )}
                  {menuStatus === "published" && (
                    <button
                      type="button"
                      role="menuitem"
                      disabled={chapterMenuBusy}
                      onClick={() =>
                        void runChapterMenuAction("unpublish", menuChapter)
                      }
                      className={menuItemClass}
                    >
                      {s2("bulkDraft", "Jadikan Draf", "Move to Draft")}
                    </button>
                  )}
                  {menuStatus !== "published" && (
                    <button
                      type="button"
                      role="menuitem"
                      disabled={chapterMenuBusy}
                      onClick={() =>
                        openPublishDialog(
                          menuChapter.number,
                          formatChapterTitle(
                            menuChapter.chapterLabel,
                            menuChapter.number,
                            menuChapter.title,
                          ),
                          menuChapter.number === chapterNumber,
                        )
                      }
                      className={menuItemClass}
                    >
                      {lang === "id" ? "Jadwalkan…" : "Schedule…"}
                    </button>
                  )}
                  {menuStatus === "scheduled" && (
                    <button
                      type="button"
                      role="menuitem"
                      disabled={chapterMenuBusy}
                      onClick={() =>
                        void runChapterMenuAction(
                          "cancelSchedule",
                          menuChapter,
                        )
                      }
                      className={menuItemClass}
                    >
                      {lang === "id" ? "Batalkan Jadwal" : "Cancel Schedule"}
                    </button>
                  )}
                </>
              );
            })()}
            <div aria-hidden="true" className="mx-2 my-1.5 h-px bg-ice-deep/10 dark:bg-white/10" />
            <button
              type="button"
              role="menuitem"
              disabled={chapterMenuBusy}
              onClick={() => void deleteChapterFromMenu(chapterMenu.chapter)}
              className="flex min-h-[44px] w-full items-center rounded-2xl px-3.5 text-left text-sm font-semibold text-danger transition hover:bg-danger-soft disabled:opacity-40 dark:text-danger-bright dark:hover:bg-danger/10"
            >
              {t.studioDeleteChapter}
            </button>
          </div>
        </>
      )}

      {/* Right slide-over: settings / story bible */}
      <div
        inert={!rightPanel}
        className={`fixed inset-0 z-50 ${rightPanel ? "" : "pointer-events-none"}`}
      >
        <button
          type="button"
          aria-label={t.menuClose}
          tabIndex={rightPanel ? 0 : -1}
          onClick={() => setRightPanel(null)}
          data-open={Boolean(rightPanel)}
          className="aks-drawer-backdrop absolute inset-0 h-full w-full cursor-default bg-navy-deeper/50 dark:bg-black/60"
        />
        <div
          role="dialog"
          aria-modal="true"
          aria-label={
            rightPanel === "bible"
              ? t.wrBible
              : rightPanel === "comfort"
                ? cs.comfort
                : rightPanel === "versions"
                  ? s2("versionHistoryTitle", "Riwayat Versi", "Version History")
                  : rightPanel === "findReplace"
                    ? s2("findReplaceTitle", "Cari & Ganti", "Find & Replace")
                    : rightPanel === "names"
                      ? s2("nameGenTitle", "Generator Nama Tokoh", "Character Name Generator")
                          : rightPanel === "insights"
                            ? s2("insightsTitle", "Wawasan Penulis", "Author Insights")
                              : cs.comfort
          }
          inert={!rightPanel}
          data-open={Boolean(rightPanel)}
          className="aks-drawer-panel-right absolute inset-y-2 right-2 flex h-auto w-[380px] max-w-[92vw] flex-col overflow-hidden rounded-[24px] border border-ice-deep/15 bg-white text-ink shadow-lift backdrop-blur dark:border-white/10 dark:bg-graphite dark:text-white"
        >
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-ice-deep/10 px-5 pb-2 pt-4 dark:border-white/10">
            <h2 className="min-w-0 flex-1 truncate font-display text-xl font-bold text-navy dark:text-white">
              {rightPanel === "bible"
                ? t.wrBible
                : rightPanel === "comfort"
                  ? cs.comfort
                  : rightPanel === "versions"
                    ? s2("versionHistoryTitle", "Riwayat Versi", "Version History")
                    : rightPanel === "findReplace"
                      ? s2("findReplaceTitle", "Cari & Ganti", "Find & Replace")
                      : rightPanel === "names"
                        ? s2("nameGenTitle", "Generator Nama Tokoh", "Character Name Generator")
                            : rightPanel === "insights"
                              ? s2("insightsTitle", "Wawasan Penulis", "Author Insights")
                                : cs.comfort}
            </h2>
            <button
              type="button"
              onClick={() => setRightPanel(null)}
              aria-label={t.menuClose}
              className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-ink/75 transition hover:bg-ice-soft hover:text-ice-deep active:scale-95 dark:text-white/75 dark:hover:bg-white/10 dark:hover:text-ice-bright"
            >
              <RailIcon path={ICON.close} />
            </button>
          </div>

          {rightPanel === "comfort" && (
            <div className="min-h-0 flex-1 space-y-6 overflow-x-hidden overflow-y-auto overscroll-contain px-5 py-5 [scroll-padding-block:1.25rem]">
              <p className="text-sm font-medium leading-relaxed text-ink/65 dark:text-white/65">
                {cs.comfortHint}
              </p>
              <label className="flex min-h-[48px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-ice-deep/15 px-4 py-2 dark:border-white/10">
                <span>
                  <span className="block text-sm font-semibold text-navy dark:text-white">
                    {t.wrFocus}
                  </span>
                  <span className="block text-[13px] font-medium text-ink/55 dark:text-white/55">
                    {t.wrFocusDesc}
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={focusMode}
                  onChange={(e) => {
                    setFocusMode(e.target.checked);
                    if (e.target.checked) setRightPanel(null);
                  }}
                  className="h-5 w-5 shrink-0 accent-[#0369a1]"
                />
              </label>
              <label className="flex min-h-[48px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-ice-deep/15 px-4 py-2 dark:border-white/10">
                <span className="text-sm font-semibold text-navy dark:text-white">
                  {t.wrSmartQuotes}
                </span>
                <input
                  type="checkbox"
                  checked={smartQuotes}
                  onChange={(e) => {
                    setSmartQuotes(e.target.checked);
                    savePrefs({ smartQuotes: e.target.checked });
                  }}
                  className="h-5 w-5 shrink-0 accent-[#0369a1]"
                />
              </label>
              {comfortSlider(
                "font-size",
                cs.fontSize,
                comfort.fontSizePx,
                COMFORT_RANGES.fontSizePx,
                (v) => `${v}px`,
                (v) => updateComfort({ fontSizePx: v }),
              )}
              {comfortSlider(
                "line-spacing",
                cs.lineSpacing,
                comfort.lineHeight,
                COMFORT_RANGES.lineHeight,
                (v) => v.toFixed(2),
                (v) => updateComfort({ lineHeight: v }),
              )}
              {comfortSlider(
                "column-width",
                cs.columnWidth,
                comfort.columnWidthPx,
                COMFORT_RANGES.columnWidthPx,
                (v) => `${v}px`,
                (v) => updateComfort({ columnWidthPx: v }),
              )}
              {comfortSlider(
                "split-width",
                cs.splitWidth,
                comfort.splitWidthPx,
                COMFORT_RANGES.splitWidthPx,
                (v) => `${v}px`,
                (v) => updateComfort({ splitWidthPx: v }),
              )}
              <div
                aria-hidden="true"
                style={comfortEditorStyle(comfort)}
                className={`rounded-[20px] border border-ink/10 px-4 py-3 font-reader text-ink/90 transition-colors duration-300 dark:border-white/10 dark:text-white/90 ${
                  comfort.warmTint
                    ? "bg-[#fdf3d8] dark:bg-[#33270f]"
                    : "bg-ice-soft/40 dark:bg-white/5"
                }`}
              >
                {cs.sampleText}
              </div>
              <label className="flex min-h-[48px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-ice-deep/15 px-4 py-2 dark:border-white/10">
                <span>
                  <span className="block text-sm font-semibold text-navy dark:text-white">
                    {cs.warmTint}
                  </span>
                  <span className="block text-[13px] font-medium text-ink/55 dark:text-white/55">
                    {cs.warmTintHint}
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={comfort.warmTint}
                  onChange={(e) => updateComfort({ warmTint: e.target.checked })}
                  className="h-5 w-5 shrink-0 accent-[#0369a1]"
                />
              </label>
              <label className="flex min-h-[48px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-ice-deep/15 px-4 py-2 dark:border-white/10">
                <span>
                  <span className="block text-sm font-semibold text-navy dark:text-white">
                    {cs.dimParagraphs}
                  </span>
                  <span className="block text-[13px] font-medium text-ink/55 dark:text-white/55">
                    {cs.dimParagraphsHint}
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={comfort.dimInactiveParagraphs}
                  onChange={(e) =>
                    updateComfort({ dimInactiveParagraphs: e.target.checked })
                  }
                  className="h-5 w-5 shrink-0 accent-[#0369a1]"
                />
              </label>
              <button
                type="button"
                onClick={() => setPinPickerOpen(true)}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full px-4 text-sm font-semibold text-ice-deep ring-1 ring-ice-deep/30 transition hover:bg-ice-soft active:scale-[0.98] dark:text-ice-bright dark:ring-ice/40 dark:hover:bg-ice/10"
              >
                <RailIcon path={ICON.pin} />
                {cs.pinDocument}
              </button>
              <div className="space-y-2 border-t border-ice-deep/10 pt-5 dark:border-white/10">
                <h3 className="text-sm font-semibold uppercase tracking-wide text-ink/55 dark:text-white/55">
                  {s2("microTitle", "Bantuan Menulis Otomatis", "Writing Helpers")}
                </h3>
                <p className="text-[13px] font-medium leading-relaxed text-ink/55 dark:text-white/55">
                  {s2(
                    "microHint",
                    "Berlaku saat kamu mengetik spasi/tanda baca. Satu kali urungkan (undo) membatalkan perbaikannya.",
                    "Applies as you type space/punctuation. One undo reverts the fix.",
                  )}
                </p>
                {(
                  [
                    {
                      key: "autoCapitalize" as const,
                      label: s2("microCapitalize", "Huruf besar awal kalimat", "Capitalize sentence starts"),
                    },
                    {
                      key: "spaceBeforePunctuation" as const,
                      label: s2("microSpacePunct", "Hapus spasi sebelum tanda baca", "Remove space before punctuation"),
                    },
                    {
                      key: "collapseDoubleSpaces" as const,
                      label: s2("microDoubleSpace", "Rapikan spasi ganda", "Collapse double spaces"),
                    },
                    {
                      key: "emDash" as const,
                      label: s2("microEmDash", "-- menjadi — (em dash)", "-- becomes — (em dash)"),
                    },
                    {
                      key: "ellipsis" as const,
                      label: s2("microEllipsis", "... menjadi … (elipsis)", "... becomes … (ellipsis)"),
                    },
                  ]
                ).map((row) => (
                  <label
                    key={row.key}
                    className="flex min-h-[48px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-ice-deep/15 px-4 py-2 dark:border-white/10"
                  >
                    <span className="text-sm font-semibold text-navy dark:text-white">
                      {row.label}
                    </span>
                    <input
                      type="checkbox"
                      checked={microSettings[row.key]}
                      onChange={(e) => updateMicroSetting(row.key, e.target.checked)}
                      className="h-5 w-5 shrink-0 accent-[#0369a1]"
                    />
                  </label>
                ))}
                <label className="flex min-h-[48px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-ice-deep/15 px-4 py-2 dark:border-white/10">
                  <span className="text-sm font-semibold text-navy dark:text-white">
                    {s2("microHints", "Petunjuk menulis (kata berulang, pengisi, kalimat panjang)", "Writing hints (repeated/filler/long)")}
                  </span>
                  <input
                    type="checkbox"
                    checked={hintsEnabled}
                    onChange={(e) => {
                      setHintsEnabled(e.target.checked);
                      hintsEnabledRef.current = e.target.checked;
                      if (!e.target.checked) setWritingHints(null);
                      persistMicro({
                        helpers: microSettingsRef.current,
                        hints: e.target.checked,
                        nameSuggest: nameSuggestEnabledRef.current,
                      });
                    }}
                    className="h-5 w-5 shrink-0 accent-[#0369a1]"
                  />
                </label>
                <label className="flex min-h-[48px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-ice-deep/15 px-4 py-2 dark:border-white/10">
                  <span className="text-sm font-semibold text-navy dark:text-white">
                    {s2("microNameSuggest", "Saran nama Tokoh saat mengetik", "Character name suggestions while typing")}
                  </span>
                  <input
                    type="checkbox"
                    checked={nameSuggestEnabled}
                    onChange={(e) => {
                      setNameSuggestEnabled(e.target.checked);
                      nameSuggestEnabledRef.current = e.target.checked;
                      if (!e.target.checked) setNameSuggest(null);
                      persistMicro({
                        helpers: microSettingsRef.current,
                        hints: hintsEnabledRef.current,
                        nameSuggest: e.target.checked,
                      });
                    }}
                    className="h-5 w-5 shrink-0 accent-[#0369a1]"
                  />
                </label>
              </div>
              <button
                type="button"
                onClick={() => updateComfort(DEFAULT_COMFORT)}
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-full px-4 text-sm font-semibold text-ink/70 transition hover:bg-ice-soft hover:text-ice-deep active:scale-[0.98] dark:text-white/70 dark:hover:bg-white/10 dark:hover:text-ice-bright"
              >
                {cs.resetComfort}
              </button>
            </div>
          )}

          {rightPanel === "bible" && (
            <div className="flex min-h-0 flex-1 flex-col">
              {bibleForm ? (
                <form
                  onSubmit={(e) => void submitBibleForm(e)}
                  className="min-h-0 flex-1 space-y-5 overflow-x-hidden overflow-y-auto overscroll-contain px-5 py-5 [scroll-padding-block:1.25rem]"
                  noValidate
                >
                  <button
                    type="button"
                    onClick={() => {
                      pendingMentionRef.current = null;
                      setBibleForm(null);
                      if (pickerBibleReturnRef.current) {
                        pickerBibleReturnRef.current = false;
                        setRightPanel(null);
                        setPickerOpen(true);
                      }
                    }}
                    className="inline-flex min-h-[44px] items-center rounded-full px-2 text-sm font-semibold text-ice-deep transition hover:bg-ice-soft dark:text-ice-bright dark:hover:bg-ice/15"
                  >
                    ← {t.wrBible}
                  </button>
                  <div>
                    <label className={labelClass} htmlFor="wr-bible-kind">
                      {t.wrBibleKind}
                    </label>
                    <select
                      id="wr-bible-kind"
                      value={bibleForm.kind}
                      onChange={(e) =>
                        setBibleForm((prev) =>
                          prev ? { ...prev, kind: e.target.value as BibleKind } : prev,
                        )
                      }
                      className={inputClass}
                    >
                      {BIBLE_KINDS.map((kind) => (
                        <option key={kind} value={kind}>
                          {bibleKindLabel(t, kind)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={labelClass} htmlFor="wr-bible-name">
                      {t.wrBibleName}
                    </label>
                    <input
                      id="wr-bible-name"
                      value={bibleForm.name}
                      maxLength={120}
                      autoFocus={!bibleForm.name}
                      onChange={(e) =>
                        setBibleForm((prev) => (prev ? { ...prev, name: e.target.value } : prev))
                      }
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass} htmlFor="wr-bible-summary">
                      {t.wrBibleSummary}
                    </label>
                    <textarea
                      id="wr-bible-summary"
                      rows={3}
                      value={bibleForm.summary}
                      placeholder={t.wrBibleSummaryPlaceholder}
                      onChange={(e) =>
                        setBibleForm((prev) =>
                          prev ? { ...prev, summary: e.target.value } : prev,
                        )
                      }
                      className={`${inputClass} resize-y`}
                    />
                  </div>
                  <div>
                    <label className={labelClass} htmlFor="wr-bible-details">
                      {t.wrBibleDetails}
                    </label>
                    <textarea
                      id="wr-bible-details"
                      rows={7}
                      value={bibleForm.details}
                      placeholder={t.wrBibleDetailsPlaceholder}
                      onChange={(e) =>
                        setBibleForm((prev) =>
                          prev ? { ...prev, details: e.target.value } : prev,
                        )
                      }
                      className={`${inputClass} resize-y`}
                    />
                  </div>
                  {bibleFormError && (
                    <p role="alert" className="rounded-xl bg-danger-soft px-4 py-2.5 text-sm font-semibold text-danger dark:bg-danger/10 dark:text-danger-bright">
                      {bibleFormError}
                    </p>
                  )}
                  <button
                    type="submit"
                    disabled={bibleSaving}
                    className="aks-btn-primary w-full disabled:opacity-60"
                  >
                    {bibleSaving ? t.studioSaving : t.wrBibleSave}
                  </button>
                  {bibleForm.id && (
                    <button
                      type="button"
                      onClick={() => {
                        const entry = bibleEntries.find((e) => e.id === bibleForm.id);
                        if (entry) void removeBibleEntry(entry);
                      }}
                      className="inline-flex min-h-[44px] w-full items-center justify-center rounded-full border border-danger/40 px-4 text-sm font-semibold text-danger transition hover:bg-danger-soft dark:border-danger-bright/40 dark:text-danger-bright dark:hover:bg-danger/10"
                    >
                      {t.wrBibleDelete}
                    </button>
                  )}
                </form>
              ) : (
                <>
                  <div className="space-y-3 px-5 pt-4">
                    <input
                      type="search"
                      value={bibleSearch}
                      onChange={(e) => setBibleSearch(e.target.value)}
                      placeholder={t.wrBibleSearch}
                      aria-label={t.wrBibleSearch}
                      className={inputClass}
                    />
                    {/* Kata/Istilah lives here, separate from the
                        + Tambah page popup (Maulana, 2026-12-13). */}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => openBibleForm({ kind: "character" })}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full bg-ice-calm px-3 text-sm font-semibold text-white transition hover:bg-ice-deep active:scale-[0.98]"
                      >
                        <RailIcon path={ICON.plus} />
                        {t.wrBibleNewCharacter}
                      </button>
                      <button
                        type="button"
                        onClick={() => openBibleForm({ kind: "term" })}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full px-3 text-sm font-semibold text-ice-deep ring-1 ring-ice-deep/30 transition hover:bg-ice-soft active:scale-[0.98] dark:text-ice-bright dark:ring-ice/40 dark:hover:bg-ice/10"
                      >
                        <RailIcon path={ICON.plus} />
                        {t.wrBibleNewTerm}
                      </button>
                    </div>
                    <button
                      type="button"
                      aria-pressed={pin?.kind === "bible"}
                      onClick={() => {
                        setRightPanel(null);
                        choosePin(pin?.kind === "bible" ? null : { kind: "bible" });
                      }}
                      className={`inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full px-3 text-sm font-semibold transition active:scale-[0.98] ${
                        pin?.kind === "bible"
                          ? "bg-ice-soft text-ice-deep ring-1 ring-ice dark:bg-ice/15 dark:text-ice-bright"
                          : "text-ice-deep ring-1 ring-ice-deep/30 hover:bg-ice-soft dark:text-ice-bright dark:ring-ice/40 dark:hover:bg-ice/10"
                      }`}
                    >
                      <RailIcon path={ICON.pin} />
                      {pin?.kind === "bible" ? cs.unpin : `${cs.pinDocument}: ${t.wrBible}`}
                    </button>
                    {bibleError && (
                      <p role="alert" className="rounded-xl bg-danger-soft px-4 py-2.5 text-sm font-semibold text-danger dark:bg-danger/10 dark:text-danger-bright">
                        {t.wrBibleLoadError}
                      </p>
                    )}
                  </div>
                  <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-5 py-4 [scroll-padding-block:1rem]">
                    {bibleEntries.length === 0 && !bibleError ? (
                      <StudioEmptyState
                        compact
                       
                        title={t.wrBible}
                        hint={t.wrBibleEmpty}
                        ctaLabel={t.wrBibleNew}
                        onCta={() => openBibleForm()}
                      />
                    ) : filteredBible.length === 0 ? (
                      <p className="text-sm font-semibold text-ink/60 dark:text-white/60">
                        {t.wrBibleNoResults}
                      </p>
                    ) : (
                      BIBLE_KINDS.map((kind) => {
                        const group = filteredBible.filter((e) => e.kind === kind);
                        if (group.length === 0) return null;
                        return (
                          <section key={kind} className="mb-5">
                            <h3 className="pb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-ink/50 dark:text-white/50">
                              {bibleKindLabel(t, kind)}
                            </h3>
                            <ul className="space-y-2">
                              {group.map((entry) => (
                                <li
                                  key={entry.id}
                                  className="rounded-[20px] border border-ice-deep/15 p-3.5 dark:border-white/10"
                                >
                                  <p className="font-display text-[16px] font-semibold text-navy dark:text-white">
                                    {entry.name}
                                  </p>
                                  {entry.summary && (
                                    <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-ink/70 dark:text-white/70">
                                      {entry.summary}
                                    </p>
                                  )}
                                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setRightPanel(null);
                                        insertToken(entry);
                                      }}
                                      className="inline-flex min-h-[36px] items-center rounded-full bg-ice-soft px-3 text-[13px] font-semibold text-ice-deep transition hover:bg-ice/25 dark:bg-ice/15 dark:text-ice-bright"
                                    >
                                      @ {t.wrBibleInsert}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => openBibleForm({ entry })}
                                      className="inline-flex min-h-[36px] items-center rounded-full px-3 text-[13px] font-semibold text-ink/75 ring-1 ring-ice-deep/20 transition hover:text-ice-deep dark:text-white/75 dark:ring-white/20 dark:hover:text-ice-bright"
                                    >
                                      {t.studioEdit}
                                    </button>
                                    <button
                                      type="button"
                                      aria-label={`${t.wrBibleDelete}: ${entry.name}`}
                                      onClick={() => void removeBibleEntry(entry)}
                                      className="inline-flex min-h-[36px] items-center rounded-full px-3 text-[13px] font-semibold text-danger ring-1 ring-danger/40 transition hover:bg-danger-soft dark:text-danger-bright dark:ring-danger-bright/40 dark:hover:bg-danger/10"
                                    >
                                      {t.studioDelete}
                                    </button>
                                  </div>
                                </li>
                              ))}
                            </ul>
                          </section>
                        );
                      })
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {rightPanel === "versions" && (
            <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-4 py-4 [scroll-padding-block:1rem] [padding-bottom:calc(1rem+env(safe-area-inset-bottom))]">
              {versionsLoading ? (
                <SkeletonLines label={t.wrLoading} lines={4} />
              ) : versionsError ? (
                <div>
                  <p role="alert" className="rounded-xl bg-danger-soft px-4 py-2.5 text-sm font-semibold text-danger dark:bg-danger/10 dark:text-danger-bright">
                    {versionsError}
                  </p>
                  <button
                    type="button"
                    onClick={() => void loadVersions()}
                    className="mt-3 inline-flex min-h-[44px] items-center rounded-full bg-ice px-4 text-sm font-semibold text-navy-deeper transition hover:bg-ice-bright active:scale-[0.98]"
                  >
                    {t.retry}
                  </button>
                </div>
              ) : (
                <VersionHistoryPanel
                  embedded
                  versions={versions.map((version) => ({
                    id: version.id,
                    createdAt: version.createdAt,
                    source: version.source,
                    wordCount: version.wordCount,
                    title: version.title,
                  }))}
                  currentWordCount={wordCount}
                  restoringId={restoringVersionId}
                  onRestore={(version) => restoreVersion(version.id)}
                  onPreview={(version) => void previewVersion(version.id)}
                />
              )}
            </div>
          )}

          {rightPanel === "findReplace" && (
            <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-4 py-4 [scroll-padding-block:1rem] [padding-bottom:calc(1rem+env(safe-area-inset-bottom))]">
              <p className="mb-3 text-[13px] font-medium leading-relaxed text-ink/60 dark:text-white/60">
                {s2(
                  "findReplaceServerNote",
                  "Seluruh novel, selalu peka huruf besar/kecil dan mencocokkan potongan kata. Bab yang sedang kamu buka dihitung dari isi editor saat ini (termasuk yang belum tersimpan) dan disimpan dulu sebelum penggantian. Bab yang berubah disimpan sebagai versi, jadi bisa dipulihkan.",
                  "Whole novel, always case-sensitive and substring-based. The chapter you are editing is counted from its current editor content (including unsaved text) and saved first before replacing. Changed chapters are snapshotted, so they can be restored.",
                )}
              </p>
              {frError && (
                <p role="alert" className="mb-3 rounded-[20px] bg-danger-soft px-4 py-3 text-sm font-semibold text-danger dark:bg-danger/10 dark:text-danger-bright">
                  {frError}
                </p>
              )}
              <FindReplacePanel
                embedded
                chapters={[
                  // Current chapter counted from the live (possibly
                  // unsaved) editor body; a brand-new unsaved chapter
                  // gets its own row even before it exists server-side.
                  ...(pageKind === "chapter" && chapterNumber === null
                    ? [
                        {
                          id: "current-unsaved",
                          label: `${label} ${displayNumber}`,
                          title: title.trim() || t.wrUntitled,
                          body: serializeBody(),
                        },
                      ]
                    : []),
                  ...chapters.map((chapter) =>
                    pageKind === "chapter" && chapter.number === chapterNumber
                      ? {
                          id: chapter.id,
                          label: `${chapter.chapterLabel} ${chapter.number}`,
                          title: title.trim() || chapter.title,
                          body: serializeBody(),
                        }
                      : {
                          id: chapter.id,
                          label: `${chapter.chapterLabel} ${chapter.number}`,
                          title: chapter.title,
                          matchCount: frCounts[chapter.id] ?? 0,
                        },
                  ),
                ]}
                busy={frBusy}
                onSearch={searchFindReplace}
                onReplaceAll={(query, replacement) =>
                  applyFindReplace(query, replacement)
                }
              />
            </div>
          )}

          {rightPanel === "names" && (
            <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-4 py-4 [scroll-padding-block:1rem] [padding-bottom:calc(1rem+env(safe-area-inset-bottom))]">
              <NameGeneratorPanel
                excludeNames={bibleEntries
                  .filter((entry) => entry.kind === "character")
                  .map((entry) => entry.name)}
                onInsertCharacter={(name) => void insertGeneratedCharacter(name)}
              />
              {toolsNotice && (
                <p role="status" className="mt-3 rounded-xl bg-ice-soft px-3 py-2.5 text-sm font-semibold text-ice-deep dark:bg-ice/10 dark:text-ice-bright">
                  {toolsNotice}
                </p>
              )}
            </div>
          )}

          {rightPanel === "insights" && (
            <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-4 py-4 [scroll-padding-block:1rem] [padding-bottom:calc(1rem+env(safe-area-inset-bottom))]">
              {insightsLoading && !insights ? (
                <SkeletonLines label={t.wrLoading} lines={4} />
              ) : (
                <AuthorInsightsPanel
                  lastAppearances={insights?.lastAppearances ?? []}
                  unresolvedThreads={insights?.unresolvedThreads ?? []}
                  stockpile={stockpile}
                  onSelectCharacter={(appearance) => {
                    if (appearance.lastChapterNumber !== null) {
                      setRightPanel(null);
                      void goToChapter(appearance.lastChapterNumber);
                    }
                  }}
                  onSelectThread={() => {
                    const structure = documents.find(
                      (d) => d.kind === "structure",
                    );
                    if (structure) {
                      setRightPanel(null);
                      void goToPage(`doc-${structure.id}`);
                    }
                  }}
                />
              )}
              <button
                type="button"
                onClick={() => void loadInsights()}
                className="mt-3 inline-flex min-h-[44px] items-center rounded-full px-4 text-sm font-semibold text-ice-deep ring-1 ring-ice-deep/30 transition hover:bg-ice-soft active:scale-[0.98] dark:text-ice-bright dark:ring-ice/40 dark:hover:bg-ice/10"
              >
                {s2("insightsRefresh", "Muat Ulang", "Refresh")}
              </button>
            </div>
          )}

        </div>
      </div>

      {/* Symbol dropdown: @ mention · / commands · ` format · ~ dialogue */}
      {menu && (
        <div
          ref={menuListRef}
          data-editor-menu
          role="listbox"
          aria-label={
            menu.kind === "mention"
              ? t.wrMentionDesc
              : menu.kind === "format"
                ? t.wrSymbolFormatDesc
                : menu.kind === "tilde"
                  ? t.wrSymbolTildeDesc
                  : t.wrSymbolSlashDesc
          }
          className="aks-popover fixed z-[60] flex w-[320px] max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded-[20px] bg-white shadow-lift ring-1 backdrop-blur ring-ice-deep/15 dark:bg-graphite-surface dark:ring-white/15"
          style={{ left: menu.x, top: menu.y, maxHeight: menu.maxHeight }}
        >
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5">
          <div className="px-3 pb-1.5 pt-2">
            <p className="text-sm font-semibold text-navy dark:text-white">
              {menu.kind === "mention"
                ? t.wrMenuMentionTitle
                : menu.kind === "format"
                  ? t.wrMenuFormatTitle
                  : menu.kind === "tilde"
                    ? t.wrMenuTildeTitle
                    : t.wrMenuSlashTitle}
            </p>
            <p className="text-[11px] font-semibold text-ink/50 dark:text-white/50">
              {t.wrMenuHint}
            </p>
          </div>
          {menu.kind === "mention" &&
            (mentionOptions.length === 0 ? (
              <p className="px-3 py-2.5 text-sm font-semibold text-ink/60 dark:text-white/60">
                {t.wrBibleNoResults}
              </p>
            ) : (
              mentionOptions.map((option, i) => (
                <button
                  key={option.type === "entry" ? option.entry.id : `create-${option.kind}-${option.name}`}
                  type="button"
                  role="option"
                  data-menu-index={i}
                  aria-selected={i === menu.index}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setMenu((prev) => (prev ? { ...prev, index: i } : prev))}
                  onClick={() => selectMention(option)}
                  className={`flex min-h-[44px] w-full items-center gap-2 rounded-xl px-3 text-left transition ${
                    i === menu.index
                      ? "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
                      : "text-ink/85 dark:text-white/85"
                  }`}
                >
                  {option.type === "entry" ? (
                    <>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold">
                          {option.entry.name}
                        </span>
                        {option.entry.summary && (
                          <span className="block truncate text-xs font-medium opacity-70">
                            {option.entry.summary}
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 rounded-full bg-ice/20 px-2 py-0.5 text-[11px] font-semibold">
                        {bibleKindLabel(t, option.entry.kind)}
                      </span>
                    </>
                  ) : (
                    <span className="text-sm font-semibold">
                      + {option.name
                        ? (option.kind === "character" ? t.wrBibleCreateCharacter : t.wrBibleCreateTerm).replace("{name}", option.name)
                        : option.kind === "character"
                          ? s2("mentionCreateCharacter", "Buat Tokoh baru", "Create a new character")
                          : s2("mentionCreateTerm", "Buat Kata/Istilah baru", "Create a new term")}
                    </span>
                  )}
                </button>
              ))
            ))}
          {menu.kind !== "mention" &&
            (menuCommands.length === 0 ? (
              <p className="px-3 py-2.5 text-sm font-semibold text-ink/60 dark:text-white/60">
                {t.wrBibleNoResults}
              </p>
            ) : (
              menuCommands.map((command, i) => {
                const showGroup =
                  !menu.query &&
                  (i === 0 || menuCommands[i - 1].group !== command.group);
                const desc = commandDesc(command);
                return (
                  <div key={command.id}>
                    {showGroup && (
                      <p className="px-3 pb-1 pt-2.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink/50 dark:text-white/50">
                        {groupLabel(command.group)}
                      </p>
                    )}
                    <button
                      type="button"
                      role="option"
                      data-menu-index={i}
                      aria-selected={i === menu.index}
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() =>
                        setMenu((prev) => (prev ? { ...prev, index: i } : prev))
                      }
                      onClick={() => executeCommand(command)}
                      className={`flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 py-1.5 text-left transition ${
                        i === menu.index
                          ? "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
                          : "text-ink/85 dark:text-white/85"
                      }`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold">
                          {commandLabel(command)}
                        </span>
                        {desc && (
                          <span className="block truncate text-xs font-medium opacity-70">
                            {desc}
                          </span>
                        )}
                      </span>
                      <code className="shrink-0 font-mono text-[11px] font-semibold opacity-45">
                        {TRIGGER_CHAR[menu.kind]}
                        {aliasHint(command, lang)}
                      </code>
                    </button>
                  </div>
                );
              })
            ))}
          </div>
          <p className="shrink-0 border-t border-ice-deep/10 px-3 py-2 text-[11px] font-semibold text-ink/50 dark:border-white/10 dark:text-white/50">
            ↑↓ {lang === "id" ? "pilih" : "select"} · Enter {lang === "id" ? "pakai" : "use"} · Esc {lang === "id" ? "tutup" : "close"}
          </p>
        </div>
      )}

      {/* Character-name autocomplete (Tab accepts) */}
      {nameSuggest && !menu && !dialogueMenu && (
        <div
          data-editor-menu
          role="listbox"
          aria-label={s2("nameSuggestTitle", "Saran Tokoh", "Character suggestions")}
          className="aks-popover fixed z-[60] w-[280px] max-w-[calc(100vw-16px)] overflow-y-auto overscroll-contain rounded-[20px] bg-white p-1.5 shadow-lift ring-1 backdrop-blur ring-ice-deep/15 dark:bg-graphite-surface dark:ring-white/15"
          style={{ left: nameSuggest.x, top: nameSuggest.y, maxHeight: nameSuggest.maxHeight }}
        >
          <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink/50 dark:text-white/50">
            {s2("nameSuggestTitle", "Saran Tokoh", "Character suggestions")} · Tab
          </p>
          {nameSuggest.suggestions.map((suggestion, i) => (
            <button
              key={suggestion.id ?? suggestion.name}
              type="button"
              role="option"
              aria-selected={i === nameSuggest.index}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() =>
                setNameSuggest((prev) => (prev ? { ...prev, index: i } : prev))
              }
              onClick={() => acceptNameSuggest(suggestion)}
              className={`flex min-h-[44px] w-full items-center gap-2 rounded-xl px-3 text-left transition ${
                i === nameSuggest.index
                  ? "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
                  : "text-ink/85 dark:text-white/85"
              }`}
            >
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                {suggestion.name}
              </span>
              <span className="shrink-0 rounded-full bg-ice/20 px-2 py-0.5 text-[11px] font-semibold">
                {t.wrBibleKindCharacter}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Synonym toolbar for the selected word */}
      {synonymPopup && (
        <div
          data-editor-menu
          role="dialog"
          aria-label={s2("synonymTitle", "Sinonim {word}", "Synonyms for {word}", {
            word: synonymPopup.word,
          })}
          className="aks-popover aks-menu-panel fixed z-[60] w-[320px] max-w-[calc(100vw-16px)] rounded-[20px] bg-white p-3 shadow-lift ring-1 backdrop-blur ring-ice-deep/15 dark:bg-graphite-surface dark:ring-white/15"
          style={{ left: synonymPopup.x, top: synonymPopup.y }}
        >
          <p className="px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink/50 dark:text-white/50">
            {s2("synonymTitle", "Sinonim {word}", "Synonyms for {word}", {
              word: synonymPopup.word,
            })}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {synonymPopup.synonyms.map((synonym) => (
              <button
                key={synonym}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applySynonym(synonym)}
                className="inline-flex min-h-[44px] items-center rounded-full bg-ice-soft px-3 text-[13px] font-semibold leading-none text-ice-deep transition hover:bg-ice/25 active:scale-[0.98] dark:bg-ice/15 dark:text-ice-bright"
              >
                {synonym}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Dialogue tag suggestions (, at start / ," / ." ) */}
      {dialogueMenu && dialogueOptions.length > 0 && !menu && (
        <div
          ref={dialogueListRef}
          data-editor-menu
          role="listbox"
          aria-label={t.wrDialogueTags}
          className="aks-popover fixed z-[60] w-[260px] max-w-[calc(100vw-16px)] overflow-y-auto overscroll-contain rounded-[20px] bg-white p-1.5 shadow-lift ring-1 backdrop-blur ring-ice-deep/15 dark:bg-graphite-surface dark:ring-white/15"
          style={{ left: dialogueMenu.x, top: dialogueMenu.y, maxHeight: dialogueMenu.maxHeight }}
        >
          <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink/50 dark:text-white/50">
            {t.wrDialogueTags} · <span className="normal-case tracking-normal">{t.dialogAtParagraphStart}</span>
          </p>
          {dialogueOptions.map((option, i) => (
            <button
              key={option}
              type="button"
              role="option"
              data-menu-index={i}
              aria-selected={i === dialogueMenu.index}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() =>
                setDialogueMenu((prev) => (prev ? { ...prev, index: i } : prev))
              }
              onClick={() => chooseDialogue(option)}
              className={`flex min-h-[36px] w-full items-center rounded-xl px-3 text-left text-sm font-semibold transition ${
                i === dialogueMenu.index
                  ? "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
                  : "text-ink/85 dark:text-white/85"
              }`}
            >
              {dialogueMenu.stage === "comma" ? `," ${option}` : option}
            </button>
          ))}
        </div>
      )}

      {/* Bible token popover */}
      {tokenPopover && (
        <div
          data-editor-menu
          role="dialog"
          aria-label={tokenPopover.name}
          className="aks-popover aks-menu-panel fixed z-[60] w-[320px] max-w-[calc(100vw-16px)] rounded-[20px] bg-white p-4 shadow-lift ring-1 backdrop-blur ring-ice-deep/15 dark:bg-graphite-surface dark:ring-white/15"
          style={{ left: tokenPopover.x, top: tokenPopover.y }}
          onMouseLeave={() => setTokenPopover(null)}
        >
          {tokenPopover.entry ? (
            <>
              <p className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-display text-lg font-semibold text-navy dark:text-white">
                  {`${tokenPopover.entry.name} `}
                </span>
                <span className="shrink-0 rounded-full bg-ice-soft px-2 py-0.5 text-[11px] font-semibold text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
                  {bibleKindLabel(t, tokenPopover.entry.kind)}
                </span>
              </p>
              {tokenPopover.entry.summary && (
                <p className="mt-2 text-sm leading-relaxed text-ink/80 dark:text-white/80">
                  {tokenPopover.entry.summary}
                </p>
              )}
              {tokenPopover.entry.details && (
                <p className="mt-2 line-clamp-4 whitespace-pre-wrap text-sm leading-relaxed text-ink/65 dark:text-white/65">
                  {tokenPopover.entry.details}
                </p>
              )}
              <button
                type="button"
                onClick={() => {
                  const entry = tokenPopover.entry;
                  setTokenPopover(null);
                  if (entry) openBibleForm({ entry });
                }}
                className="mt-3 inline-flex min-h-[44px] items-center rounded-full bg-ice-soft px-4 text-sm font-semibold text-ice-deep transition hover:bg-ice/25 dark:bg-ice/15 dark:text-ice-bright"
              >
                {t.wrBibleEdit}
              </button>
            </>
          ) : (
            <p className="text-sm font-semibold text-ink/70 dark:text-white/70">
              <strong className="text-navy dark:text-white">{tokenPopover.name}</strong>
              <span className="mt-1 block">{t.wrTokenMissing}</span>
            </p>
          )}
        </div>
      )}

      {/* Split-view pin picker: private documents + Tokoh & Kata */}
      {pinPickerOpen && (
        <div
          className="aks-fade-in fixed inset-0 z-[70] flex items-center justify-center bg-navy-deeper/50 p-3 backdrop-blur-md dark:bg-black/60 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={cs.pinDocument}
          onClick={() => setPinPickerOpen(false)}
        >
          <div
            className="aks-modal-panel max-h-[calc(100dvh-1rem)] w-full max-w-lg overflow-y-auto overscroll-contain rounded-[20px] border border-ice-deep/15 bg-white p-5 shadow-lift backdrop-blur dark:border-white/10 dark:bg-graphite sm:max-h-[92dvh] sm:p-6 [@media(max-height:600px)]:p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="font-display text-xl font-bold tracking-tight text-navy dark:text-white">
              {cs.pinDocument}
            </h2>
            <p className="mt-1.5 text-sm font-medium leading-relaxed text-ink/65 dark:text-white/65">
              {cs.pinHint}
            </p>
            <ul className="mt-4 space-y-2">
              <li>
                <button
                  type="button"
                  aria-pressed={pin?.kind === "bible"}
                  onClick={() => choosePin({ kind: "bible" })}
                  className={`flex min-h-[52px] w-full items-center gap-3 rounded-[20px] border px-4 py-3 text-left transition active:scale-[0.99] ${
                    pin?.kind === "bible"
                      ? "border-ice bg-ice-soft dark:bg-ice/15"
                      : "border-ice-deep/20 hover:border-ice hover:bg-ice-soft/60 dark:border-white/15 dark:hover:bg-ice/10"
                  }`}
                >
                  <span className="shrink-0 text-ice-deep dark:text-ice-bright">
                    <RailIcon path={ICON.bible} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold text-navy dark:text-white">
                      {`${t.wrBible} `}
                    </span>
                    <span className="block text-[13px] font-medium text-ink/60 dark:text-white/60">
                      {`${t.wrBibleKindCharacter} · ${t.wrBibleKindTerm}`}
                    </span>
                  </span>
                  {pin?.kind === "bible" && (
                    <span className="shrink-0 rounded-full bg-ice-calm px-2.5 py-1 text-[11px] font-semibold text-white dark:bg-ice-calmDark">
                      {cs.pinned}
                    </span>
                  )}
                </button>
              </li>
              {DOCUMENT_KINDS.map((kind) =>
                documents
                  .filter((doc) => doc.kind === kind)
                  .map((doc) => {
                    const isPinned =
                      pin?.kind === "document" && pin.documentId === doc.id;
                    return (
                      <li key={doc.id}>
                        <button
                          type="button"
                          aria-pressed={isPinned}
                          onClick={() =>
                            choosePin({ kind: "document", documentId: doc.id })
                          }
                          className={`flex min-h-[52px] w-full items-center gap-3 rounded-[20px] border px-4 py-3 text-left transition active:scale-[0.99] ${
                            isPinned
                              ? "border-ice bg-ice-soft dark:bg-ice/15"
                              : "border-ice-deep/20 hover:border-ice hover:bg-ice-soft/60 dark:border-white/15 dark:hover:bg-ice/10"
                          }`}
                        >
                          <span className="shrink-0 text-ice-deep dark:text-ice-bright">
                            <RailIcon path={ICON.pin} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[15px] font-semibold text-navy dark:text-white">
                              {`${doc.title.trim() || documentKindLabel(t, doc.kind)} `}
                            </span>
                            <span className="block text-[13px] font-medium text-ink/60 dark:text-white/60">
                              {`${documentKindLabel(t, doc.kind)} · ${t.wrDocPrivate}`}
                            </span>
                          </span>
                          {isPinned && (
                            <span className="shrink-0 rounded-full bg-ice-calm px-2.5 py-1 text-[11px] font-semibold text-white dark:bg-ice-calmDark">
                              {cs.pinned}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  }),
              )}
            </ul>
            {documents.length === 0 && (
              <p className="mt-3 text-sm font-semibold leading-relaxed text-ink/60 dark:text-white/60">
                {cs.pinEmpty}
              </p>
            )}
            {pin && (
              <button
                type="button"
                onClick={() => choosePin(null)}
                className="aks-btn-danger mt-4 w-full px-4 text-sm font-semibold"
              >
                {cs.unpin}
              </button>
            )}
            <button
              type="button"
              onClick={() => setPinPickerOpen(false)}
              className="aks-btn-ghost mt-2 w-full font-semibold"
            >
              {t.wrNewPageCancel}
            </button>
          </div>
        </div>
      )}

      {/* Split view on small screens: overlay panel, swipe right or
          tap outside / close button to dismiss; floating toggle
          reopens it. Desktop uses the side panel instead. */}
      {pin && !focusMode && !pinnedMobileOpen && (
        <button
          type="button"
          onClick={() => setPinnedMobileOpen(true)}
          aria-label={`${cs.openPinned}: ${pinnedTitle}`}
          title={`${cs.openPinned}: ${pinnedTitle}`}
          // Normal menu-item size (44px, text-sm, 18px icon, capped
          // width) — the old 48px/70vw pill floated huge over the
          // Struktur Konflik canvas and the open ⋯ menu (z-40 stays
          // under the header menu). On Struktur it sits above the
          // bottom-center graph toolbar, never overlapping it.
          className={`aks-fade-in fixed right-4 z-40 inline-flex min-h-[44px] max-w-[min(60vw,220px)] items-center gap-1.5 rounded-full bg-ice-calm px-3.5 text-sm font-semibold text-white shadow-lift transition hover:bg-ice-deep active:scale-[0.98] lg:hidden [&_svg]:h-[18px] [&_svg]:w-[18px] ${
            isStructureDoc
              ? "bottom-[calc(6rem+env(safe-area-inset-bottom))]"
              : "bottom-[calc(4.75rem+env(safe-area-inset-bottom))]"
          }`}
        >
          <RailIcon path={ICON.pin} />
          <span className="truncate">{pinnedTitle}</span>
        </button>
      )}
      {pin && pinnedMobileOpen && !focusMode && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            aria-label={cs.closePanel}
            onClick={() => setPinnedMobileOpen(false)}
            className="aks-fade-in absolute inset-0 h-full w-full cursor-default bg-navy-deeper/50 dark:bg-black/60"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${cs.splitView}: ${pinnedTitle}`}
            onTouchStart={(e) => {
              pinTouchXRef.current = e.touches[0]?.clientX ?? null;
            }}
            onTouchEnd={(e) => {
              const startX = pinTouchXRef.current;
              const endX = e.changedTouches[0]?.clientX;
              pinTouchXRef.current = null;
              // Swipe right dismisses the overlay panel.
              if (startX !== null && endX !== undefined && endX - startX > 64) {
                setPinnedMobileOpen(false);
              }
            }}
            className="aks-drawer-panel-right absolute inset-y-0 right-0 flex h-dvh w-full flex-col overflow-hidden min-[480px]:w-[min(88vw,380px)] border-l border-ice-deep/15 bg-white text-ink shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-graphite dark:text-white"
            data-open="true"
          >
            {pinnedHeader(() => setPinnedMobileOpen(false))}
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 [padding-bottom:calc(1rem+env(safe-area-inset-bottom))]">
              {pinnedContent}
            </div>
          </div>
        </div>
      )}

      {/* Suggestion mode overlay (stabilo highlights + right list) */}
      {suggestionMode && (
        <div
          className="aks-fade-in fixed inset-0 z-[85] flex flex-col bg-white dark:bg-graphite"
          role="dialog"
          aria-modal="true"
          aria-label={s2("suggestionMode", "Mode Saran", "Suggestions")}
        >
          <SuggestionModePanel
            slug={slug}
            chapterId={suggestionMode.chapterId}
            chapterTitle={headingPreview}
            initialBody={suggestionMode.body}
            currentUserId={userId}
            isNovelAuthor={myNovels.some((n) => n.slug === slug)}
            onClose={() => setSuggestionMode(null)}
            onPendingChange={setPendingSuggestions}
            fetchBody={async () => {
              const num = chapterNumberRef.current;
              if (num === null) return null;
              const chapter = await fetchStudioChapter(slug, num);
              return chapter.body;
            }}
            onBodyChanged={() => {
              void reloadCurrentChapter();
            }}
          />
        </div>
      )}

      {/* Preview modal (reader-faithful) */}
      {preview && (
        <div
          className="aks-fade-in fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto bg-navy-deeper/50 p-3 backdrop-blur-md dark:bg-black/60 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={t.wrPreview}
          onClick={() => setPreview(null)}
        >
          <div
            className="aks-modal-panel my-auto max-h-[calc(100dvh-1.5rem)] w-full max-w-[760px] overflow-y-auto overscroll-contain rounded-[24px] bg-white px-5 py-6 shadow-lift dark:bg-graphite-surface sm:max-h-[calc(100dvh-3rem)] sm:px-12 sm:py-10"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 z-10 -mx-1 flex items-start justify-between gap-3 bg-transparent px-1 pb-2 backdrop-blur-xl">
              <p className="aks-kicker">{t.wrPreview}</p>
              <button
                type="button"
                onClick={() => setPreview(null)}
                aria-label={t.close}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-ink/60 transition hover:bg-ice-soft hover:text-ice-deep dark:text-white/60 dark:hover:bg-white/10 dark:hover:text-ice-bright"
              >
                <RailIcon path={ICON.close} />
              </button>
            </div>
            <p className="mt-2 text-center text-[11px] font-semibold uppercase tracking-[0.18em] text-ice-deep dark:text-ice-bright">
              {novelTitle}
            </p>
            <h2 className="mt-3 text-center font-display text-[28px] font-bold leading-[1.15] tracking-tight text-navy dark:text-white sm:text-4xl">
              {preview.heading}
            </h2>
            <div className="mt-10 space-y-6 font-reader text-lg leading-[1.85] text-ink/95 dark:text-white/95 sm:text-xl sm:leading-[1.9]">
              {(() => {
                const lines = preview.body
                  .split("\n")
                  .filter((line) => line.trim().length > 0);
                return lines.map((line, i) => (
                  <FormattedBlock
                    key={i}
                    line={line}
                    lang={lang}
                    indent={shouldIndentParagraph(i === 0 ? null : lines[i - 1])}
                  />
                ));
              })()}
            </div>
            {preview.authorNote.trim() && (
              <aside className="mt-12 border-t border-ice-deep/15 pt-6 dark:border-white/10">
                <p className="aks-kicker">{t.wrAuthorNote}</p>
                <p className="mt-2 whitespace-pre-wrap font-reader text-[17px] italic leading-relaxed text-ink/85 dark:text-white/85">
                  {preview.authorNote}
                </p>
              </aside>
            )}
          </div>
        </div>
      )}

    </div>
  );
}
