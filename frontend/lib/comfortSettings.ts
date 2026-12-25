// frontend/lib/comfortSettings.ts — writing-comfort settings for the
// Studio editor: font size, line spacing, column width, warm night
// tint, focus-mode paragraph dimming, and split-view panel width.
// Pure normalize/parse/serialize helpers (unit tested in
// lib/comfortSettings.test.ts); the component owns localStorage I/O.
//
// Persistence is per author: the storage key carries the user id when
// known, and falls back to a device key before login resolves.
//
// Strings live here as a local ID/EN map until the parent merges them
// into lib/i18n.tsx (parallel workers own that file). Keys already in
// the dictionary (wrFocus, wrBible, wrDocuments, ...) are reused via
// t() in the component instead of duplicated here.

export interface ComfortSettings {
  /** Editor body font size in px. */
  fontSizePx: number;
  /** Editor body line-height multiplier. */
  lineHeight: number;
  /** Writing column max width in px. */
  columnWidthPx: number;
  /** Warm sepia tint over the writing area (night writing). */
  warmTint: boolean;
  /** In focus mode, dim every paragraph except the active one. */
  dimInactiveParagraphs: boolean;
  /** Split-view pinned panel width in px (desktop). */
  splitWidthPx: number;
}

export const COMFORT_RANGES = {
  fontSizePx: { min: 16, max: 24, step: 1 },
  lineHeight: { min: 1.5, max: 2.3, step: 0.05 },
  columnWidthPx: { min: 560, max: 920, step: 20 },
  splitWidthPx: { min: 280, max: 520, step: 10 },
} as const;

/** Matches the pre-comfort-settings look: 20px / 1.9 / 720px column. */
export const DEFAULT_COMFORT: ComfortSettings = {
  fontSizePx: 20,
  lineHeight: 1.9,
  columnWidthPx: 720,
  warmTint: false,
  dimInactiveParagraphs: true,
  splitWidthPx: 360,
};

function clampNumber(
  value: unknown,
  range: { min: number; max: number },
  fallback: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(range.max, Math.max(range.min, value));
}

function boolOr(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

/**
 * Coerce anything (parsed JSON, partial patch, slider output) into a
 * valid ComfortSettings: unknown/missing fields fall back to the
 * defaults, numbers are clamped to their ranges, lineHeight is
 * rounded to 2 decimals so slider steps stay clean.
 */
export function normalizeComfortSettings(input: unknown): ComfortSettings {
  const raw =
    input && typeof input === "object" && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {};
  return {
    fontSizePx: Math.round(
      clampNumber(raw.fontSizePx, COMFORT_RANGES.fontSizePx, DEFAULT_COMFORT.fontSizePx),
    ),
    lineHeight:
      Math.round(
        clampNumber(raw.lineHeight, COMFORT_RANGES.lineHeight, DEFAULT_COMFORT.lineHeight) *
          100,
      ) / 100,
    columnWidthPx: Math.round(
      clampNumber(
        raw.columnWidthPx,
        COMFORT_RANGES.columnWidthPx,
        DEFAULT_COMFORT.columnWidthPx,
      ),
    ),
    warmTint: boolOr(raw.warmTint, DEFAULT_COMFORT.warmTint),
    dimInactiveParagraphs: boolOr(
      raw.dimInactiveParagraphs,
      DEFAULT_COMFORT.dimInactiveParagraphs,
    ),
    splitWidthPx: Math.round(
      clampNumber(
        raw.splitWidthPx,
        COMFORT_RANGES.splitWidthPx,
        DEFAULT_COMFORT.splitWidthPx,
      ),
    ),
  };
}

/** Merge a partial patch over current settings, re-normalized. */
export function patchComfortSettings(
  current: ComfortSettings,
  patch: Partial<ComfortSettings>,
): ComfortSettings {
  return normalizeComfortSettings({ ...current, ...patch });
}

/** localStorage key, per author when the user id is known. */
export function comfortStorageKey(userId?: string | null): string {
  const id = userId?.trim();
  return id
    ? `novelovia-write-comfort:${id}`
    : "novelovia-write-comfort:device";
}

export function parseComfortSettings(raw: string | null): ComfortSettings {
  if (!raw) return { ...DEFAULT_COMFORT };
  try {
    return normalizeComfortSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_COMFORT };
  }
}

export function serializeComfortSettings(settings: ComfortSettings): string {
  return JSON.stringify(normalizeComfortSettings(settings));
}

/** Inline style for the writing column + editor body. */
export function comfortColumnStyle(settings: ComfortSettings): {
  maxWidth: number;
} {
  return { maxWidth: settings.columnWidthPx };
}

export function comfortEditorStyle(settings: ComfortSettings): {
  fontSize: number;
  lineHeight: number;
} {
  return { fontSize: settings.fontSizePx, lineHeight: settings.lineHeight };
}

// ---------------------------------------------------------------------------
// Local ID/EN strings (parent merges into lib/i18n.tsx later).
// ---------------------------------------------------------------------------

export interface ComfortStrings {
  comfort: string;
  comfortHint: string;
  fontSize: string;
  lineSpacing: string;
  columnWidth: string;
  splitWidth: string;
  warmTint: string;
  warmTintHint: string;
  dimParagraphs: string;
  dimParagraphsHint: string;
  resetComfort: string;
  sampleText: string;
  splitView: string;
  pinDocument: string;
  pinHint: string;
  pinned: string;
  unpin: string;
  openPinned: string;
  closePanel: string;
  pinEmpty: string;
  pinLoading: string;
  pinError: string;
  pinRetry: string;
  pinRefresh: string;
  openDocument: string;
  pinReadOnly: string;
  currentChapterBeat: string;
  graphNodes: string;
  graphEdges: string;
  emptyDocument: string;
}

export const COMFORT_STRINGS: Record<"id" | "en", ComfortStrings> = {
  id: {
    comfort: "Kenyamanan Menulis",
    comfortHint: "Tersimpan untuk akunmu di perangkat ini.",
    fontSize: "Ukuran huruf",
    lineSpacing: "Jarak baris",
    columnWidth: "Lebar kolom",
    splitWidth: "Lebar panel samping",
    warmTint: "Tint hangat malam",
    warmTintHint: "Lapisan sepia lembut di area menulis untuk mengurangi silau pada malam hari.",
    dimParagraphs: "Redupkan paragraf lain",
    dimParagraphsHint: "Di mode fokus, hanya paragraf aktif yang terang.",
    resetComfort: "Atur ulang ke bawaan",
    sampleText:
      "Malam turun perlahan di atas atap kota, dan ia menulis satu kalimat lagi sebelum lampu padam.",
    splitView: "Tampilan samping",
    pinDocument: "Sematkan di samping",
    pinHint: "Pilih dokumen privat atau Tokoh untuk tetap terlihat sambil menulis.",
    pinned: "Disematkan",
    unpin: "Lepas sematan",
    openPinned: "Buka panel sematan",
    closePanel: "Tutup panel",
    pinEmpty: "Belum ada dokumen privat. Buat Outline, Struktur Konflik, atau Catatan dulu lewat + Tambah.",
    pinLoading: "Memuat dokumen…",
    pinError: "Dokumen tidak bisa dimuat.",
    pinRetry: "Coba lagi",
    pinRefresh: "Muat ulang isi",
    openDocument: "Buka dokumen",
    pinReadOnly: "Hanya-baca · privat",
    currentChapterBeat: "Beat bab ini",
    graphNodes: "Node",
    graphEdges: "Hubungan",
    emptyDocument: "Dokumen ini masih kosong.",
  },
  en: {
    comfort: "Writing Comfort",
    comfortHint: "Saved for your account on this device.",
    fontSize: "Font size",
    lineSpacing: "Line spacing",
    columnWidth: "Column width",
    splitWidth: "Side panel width",
    warmTint: "Warm night tint",
    warmTintHint: "A soft sepia layer over the writing area to reduce glare at night.",
    dimParagraphs: "Dim other paragraphs",
    dimParagraphsHint: "In focus mode, only the active paragraph stays bright.",
    resetComfort: "Reset to defaults",
    sampleText:
      "Night settled slowly over the rooftops, and she wrote one more sentence before the lamp went out.",
    splitView: "Split view",
    pinDocument: "Pin beside editor",
    pinHint: "Pick a private document or Characters to keep visible while you write.",
    pinned: "Pinned",
    unpin: "Unpin",
    openPinned: "Open pinned panel",
    closePanel: "Close panel",
    pinEmpty: "No private documents yet. Create an Outline, Conflict Structure, or Notes page via + Add first.",
    pinLoading: "Loading document…",
    pinError: "Could not load the document.",
    pinRetry: "Try again",
    pinRefresh: "Refresh content",
    openDocument: "Open document",
    pinReadOnly: "Read-only · private",
    currentChapterBeat: "This chapter's beat",
    graphNodes: "Nodes",
    graphEdges: "Connections",
    emptyDocument: "This document is still empty.",
  },
};

export function comfortStrings(lang: string): ComfortStrings {
  return lang === "en" ? COMFORT_STRINGS.en : COMFORT_STRINGS.id;
}
