// frontend/lib/textBoxes.ts — boxed text templates (Maulana,
// 2026-12-13): authors often write chat messages, contract/document
// contents, system notifications, and notes that are neither
// narration nor dialogue. Boxed templates render as tidy cards so
// they are easier to read than plain paragraphs.
//
// Storage: ONE stored line per box (paragraph-comment indexes stay
// stable — a box is exactly one paragraph chunk), markdown-ish
// marker + compact JSON payload:
//
//   ::chat:: {"b":[{"f":"Raka","s":"l","t":"Halo, sudah sampai?"},
//                    {"f":"Sinta","s":"r","t":"Sudah!"}]}
//   ::dokumen:: {"t":"Kontrak Sewa","l":["Pasal 1 …","Pasal 2 …"]}
//   ::sistem:: {"t":"Notifikasi Sistem","l":["Level naik!"]}
//   ::catatan:: {"t":"Catatan Harian","l":["Hari ini …"]}
//   ::status:: {"n":"Raka","lv":12,"s":[{"k":"HP","v":80,"m":100}]}
// Appearance (box colour "c", text colour "tc", model "m";
// lib/textBoxStyle.ts) rides in
// the same payload for every kind; absent = classic ice-blue look.
//              (status sheet, format in lib/statusSheet.ts)
//
// English marker aliases (::document::, ::system::, ::note::) parse
// too; serialization always emits the canonical marker above.
// Bubble/line text keeps inline markup (**bold**, *italic*,
// [[bible:ID|Name]]). Parsing is defensive: unknown fields are
// dropped, counts/lengths capped, anything malformed returns null
// and the line falls back to a plain paragraph. The backend
// sanitizer strips raw HTML from the payload like any prose, and
// chunkBody never splits a box line (see backend novels.go).
//
// Pure functions, unit tested in lib/textBoxes.test.ts.

import {
  alignFromCode,
  alignToCode,
  defaultAlignForKind,
  type TextAlign,
} from "./alignment.ts";
import {
  textBoxAppearanceFields,
  textBoxAppearanceFromPayload,
  type TextBoxColor,
  type TextBoxVariant,
} from "./textBoxStyle.ts";
import {
  parseStatusSheetLine,
  serializeStatusSheet,
  statusSheetPlainText,
  statusSheetTemplate,
  type StatusSheet,
} from "./statusSheet.ts";

export type { StatusSheet };
export type { TextAlign };
export type { TextBoxColor, TextBoxVariant };

export type TextBoxKind = "chat" | "document" | "system" | "note" | "status";

export interface ChatBubble {
  /** Sender name (may be ""). */
  from: string;
  side: "left" | "right" | "center";
  /** Bubble text, inline markup allowed. */
  text: string;
}

/** Author-chosen colour/model (lib/textBoxStyle.ts); absent = classic. */
export interface TextBoxLook {
  color?: TextBoxColor;
  textColor?: TextBoxColor;
  variant?: TextBoxVariant;
}

export type TextBox =
  | ({ kind: "chat"; bubbles: ChatBubble[]; align?: TextAlign } & TextBoxLook)
  | ({
      kind: "document" | "system" | "note";
      title: string;
      lines: string[];
      align?: TextAlign;
    } & TextBoxLook)
  | ({ kind: "status"; sheet: StatusSheet; align?: TextAlign } & TextBoxLook);

export const TEXT_BOX_KINDS: readonly TextBoxKind[] = [
  "chat",
  "document",
  "system",
  "note",
  "status",
];

const MARKERS: Record<string, TextBoxKind> = {
  chat: "chat",
  dokumen: "document",
  document: "document",
  sistem: "system",
  system: "system",
  catatan: "note",
  note: "note",
  status: "status",
};

const CANONICAL_MARKER: Record<TextBoxKind, string> = {
  chat: "chat",
  document: "dokumen",
  system: "sistem",
  note: "catatan",
  status: "status",
};

const MAX_BUBBLES = 100;
const MAX_LINES = 100;
const MAX_NAME_CHARS = 80;
const MAX_TITLE_CHARS = 200;
const MAX_TEXT_CHARS = 4000;

const BOX_LINE_RE = /^::([a-z]+)::\s*(\{.*\})\s*$/;

/** True when the line carries a box marker (valid payload or not). */
export function isTextBoxLine(line: string): boolean {
  const match = line.trim().match(/^::([a-z]+)::/);
  return match !== null && match[1] in MARKERS;
}

function cleanString(value: unknown, max: number): string {
  return typeof value === "string" ? value.slice(0, max) : "";
}

/** Parse one stored line into a text box, or null when not a box. */
export function parseTextBoxLine(line: string): TextBox | null {
  const match = line.trim().match(BOX_LINE_RE);
  if (!match) return null;
  const kind = MARKERS[match[1]];
  if (!kind) return null;
  if (kind === "status") {
    const sheet = parseStatusSheetLine(line);
    if (!sheet) return null;
    let align: TextAlign | undefined;
    let look: TextBoxLook = {};
    try {
      const payload = JSON.parse(match[2]) as Record<string, unknown>;
      align = alignFromCode(payload.a) ?? undefined;
      look = textBoxAppearanceFromPayload(payload);
    } catch {
      align = undefined;
    }
    return { kind, sheet, ...(align ? { align } : {}), ...look };
  }
  let payload: unknown;
  try {
    payload = JSON.parse(match[2]);
  } catch {
    return null;
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return null;
  }
  const data = payload as Record<string, unknown>;
  const align = alignFromCode(data.a) ?? undefined;
  const look = textBoxAppearanceFromPayload(data);
  if (kind === "chat") {
    if (!Array.isArray(data.b)) return null;
    const bubbles: ChatBubble[] = [];
    for (const raw of data.b.slice(0, MAX_BUBBLES)) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
      const bubble = raw as Record<string, unknown>;
      const text = cleanString(bubble.t, MAX_TEXT_CHARS);
      const from = cleanString(bubble.f, MAX_NAME_CHARS);
      if (!text.trim() && !from.trim()) continue;
      bubbles.push({
        from,
        side:
          bubble.s === "r" || bubble.s === "right"
            ? "right"
            : bubble.s === "c" || bubble.s === "center"
              ? "center"
              : "left",
        text,
      });
    }
    return bubbles.length > 0
      ? { kind, bubbles, ...(align ? { align } : {}), ...look }
      : null;
  }
  if (!Array.isArray(data.l)) return null;
  const lines = data.l
    .slice(0, MAX_LINES)
    .map((value) => cleanString(value, MAX_TEXT_CHARS))
    .filter((value) => value.trim().length > 0);
  const title = cleanString(data.t, MAX_TITLE_CHARS);
  if (lines.length === 0 && !title.trim()) return null;
  return { kind, title, lines, ...(align ? { align } : {}), ...look };
}

/** Serialize a text box to its one stored line. */
export function serializeTextBox(box: TextBox): string {
  // Alignment override rides in payload field "a", omitted when it
  // equals the kind default so untouched boxes stay byte-identical.
  const alignField =
    box.align && box.align !== defaultAlignForKind(box.kind)
      ? { a: alignToCode(box.align) }
      : {};
  const lookFields = textBoxAppearanceFields(box);
  if (box.kind === "status") {
    return serializeStatusSheet(box.sheet, alignField.a, lookFields);
  }
  const marker = CANONICAL_MARKER[box.kind];
  if (box.kind === "chat") {
    const b = box.bubbles.map((bubble) => ({
      f: bubble.from,
      s: bubble.side === "right" ? "r" : bubble.side === "center" ? "c" : "l",
      t: bubble.text,
    }));
    return `::${marker}:: ${JSON.stringify({ ...alignField, ...lookFields, b })}`;
  }
  return `::${marker}:: ${JSON.stringify({ ...alignField, ...lookFields, t: box.title, l: box.lines })}`;
}

/**
 * Starter content when an author inserts a template. Placeholders
 * are in the author's UI language; they edit inline from there.
 */
export function textBoxTemplate(kind: TextBoxKind, lang: "id" | "en"): TextBox {
  if (kind === "status") return { kind, sheet: statusSheetTemplate(lang) };
  if (kind === "chat") {
    return {
      kind,
      bubbles:
        lang === "id"
          ? [
              { from: "Nama", side: "left", text: "Halo…" },
              { from: "Nama", side: "right", text: "Halo juga…" },
            ]
          : [
              { from: "Name", side: "left", text: "Hello…" },
              { from: "Name", side: "right", text: "Hello…" },
            ],
    };
  }
  const titles: Record<string, { id: string; en: string }> = {
    document: { id: "Dokumen", en: "Document" },
    system: { id: "Notifikasi Sistem", en: "System Notification" },
    note: { id: "Catatan", en: "Note" },
  };
  const bodies: Record<string, { id: string; en: string }> = {
    document: { id: "Isi dokumen…", en: "Document contents…" },
    system: { id: "Isi notifikasi…", en: "Notification contents…" },
    note: { id: "Isi catatan…", en: "Note contents…" },
  };
  return {
    kind,
    title: titles[kind][lang],
    lines: [bodies[kind][lang]],
  };
}

/** Plain text of a box (word counts, comment excerpts, search). */
export function textBoxPlainText(box: TextBox): string {
  if (box.kind === "status") return statusSheetPlainText(box.sheet);
  if (box.kind === "chat") {
    return box.bubbles
      .map((bubble) => [bubble.from, bubble.text].filter(Boolean).join(": "))
      .join(" ");
  }
  return [box.title, ...box.lines].filter(Boolean).join(" ");
}
