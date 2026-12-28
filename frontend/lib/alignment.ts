// frontend/lib/alignment.ts — per-paragraph / per-box text alignment
// (Maulana, 2026-12-13): alignment returns as ONE cycling icon —
// click cycles kiri → tengah → kanan → rata kanan-kiri → kiri, the
// icon shows the current mode. Default prose stays justified (novel
// typesetting standard); an override is stored per paragraph as a
// marker prefix ("::align-left:: …") and per text box as the payload
// field "a" ("l"|"c"|"r"|"j"). Legacy "::center:: " parses as a
// centered paragraph. Pure helpers, unit tested in alignment.test.ts.

export type TextAlign = "left" | "center" | "right" | "justify";

/** Click cycle order: kiri → tengah → kanan → rata kanan-kiri → kiri. */
export const ALIGN_CYCLE: readonly TextAlign[] = [
  "left",
  "center",
  "right",
  "justify",
];

export const ALIGN_LABELS: Record<TextAlign, { id: string; en: string }> = {
  left: { id: "Rata kiri", en: "Align left" },
  center: { id: "Rata tengah", en: "Align center" },
  right: { id: "Rata kanan", en: "Align right" },
  justify: { id: "Rata kanan-kiri", en: "Justify" },
};

/** Next mode in the cycle; unknown input starts at kiri. */
export function nextAlign(current: TextAlign | null | undefined): TextAlign {
  const index = current ? ALIGN_CYCLE.indexOf(current) : -1;
  return ALIGN_CYCLE[(index + 1) % ALIGN_CYCLE.length];
}

export function isTextAlign(value: unknown): value is TextAlign {
  return (
    value === "left" ||
    value === "center" ||
    value === "right" ||
    value === "justify"
  );
}

/** Compact payload code ("a":"l") ⇄ TextAlign. */
export function alignToCode(align: TextAlign): "l" | "c" | "r" | "j" {
  switch (align) {
    case "left":
      return "l";
    case "center":
      return "c";
    case "right":
      return "r";
    case "justify":
      return "j";
  }
}

export function alignFromCode(value: unknown): TextAlign | null {
  switch (value) {
    case "l":
    case "left":
      return "left";
    case "c":
    case "center":
      return "center";
    case "r":
    case "right":
      return "right";
    case "j":
    case "justify":
      return "justify";
    default:
      return null;
  }
}

/** Tailwind text-align class for a mode. */
export function alignClass(align: TextAlign): string {
  switch (align) {
    case "left":
      return "text-left";
    case "center":
      return "text-center";
    case "right":
      return "text-right";
    case "justify":
      return "text-justify";
  }
}

// ---------------------------------------------------------------------------
// Paragraph marker prefix storage
// ---------------------------------------------------------------------------

const ALIGN_MARKER_RE =
  /^::align-(left|center|right|justify)::[ \t]*/;
const LEGACY_CENTER_RE = /^::center::[ \t]*/;

export interface AlignPrefix {
  align: TextAlign | null;
  /** Line with the marker removed. */
  rest: string;
  /** Characters the marker occupied (anchor offset base). */
  markerLength: number;
}

/** Parse a leading alignment marker (incl. legacy ::center::). */
export function parseAlignPrefix(line: string): AlignPrefix {
  const match = ALIGN_MARKER_RE.exec(line);
  if (match) {
    return {
      align: match[1] as TextAlign,
      rest: line.slice(match[0].length),
      markerLength: match[0].length,
    };
  }
  const legacy = LEGACY_CENTER_RE.exec(line);
  if (legacy) {
    return {
      align: "center",
      rest: line.slice(legacy[0].length),
      markerLength: legacy[0].length,
    };
  }
  return { align: null, rest: line, markerLength: 0 };
}

/**
 * Marker prefix to store for `align` on a block whose default is
 * `defaultAlign`: "" when the mode equals the default (nothing stored,
 * prose stays clean), else "::align-<mode>:: ".
 */
export function alignPrefix(
  align: TextAlign | null | undefined,
  defaultAlign: TextAlign,
): string {
  if (!align || align === defaultAlign) return "";
  return `::align-${align}:: `;
}

/** Default alignment per block/box kind (novel typesetting standard). */
export function defaultAlignForKind(kind: string): TextAlign {
  switch (kind) {
    case "heading":
    case "system":
    case "image":
      return "center";
    case "chat":
    case "note":
    case "status":
      return "left";
    default:
      // paragraph, quote, document — justified prose.
      return "justify";
  }
}
