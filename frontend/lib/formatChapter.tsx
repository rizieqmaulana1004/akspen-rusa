// frontend/lib/formatChapter.tsx — shared chapter body format.
//
// Chapter body storage format (writing editor, 2026-12-13): markdown-ish
// plain text, ONE paragraph per line. Blank lines are ignored by the
// backend (chunkBody), and the paragraph index used by paragraph
// comments is the order of non-empty lines — so every construct below
// occupies exactly one line and never merges/splits paragraphs.
//
// Block prefixes (line start):
//   "# "           Judul Bagian — the ONE section-heading style
//                  (any # level maps to it; centered small caps)
//   "> "           quote
//   "***"          scene divider  (whole line)
//   "::align-left:: " per-paragraph alignment override (Maulana,
//                  2026-12-13, one cycling icon kiri→tengah→kanan→
//                  rata kanan-kiri); absent = justified novel
//                  standard. Legacy "::center:: " = align-center.
//                  Text boxes store the override in payload "a".
//   "::chat:: {…}" boxed text templates (chat bubbles, document,
//                  system notification, note, status sheet) — one
//                  line per box, format in lib/textBoxes.ts.
//   "![caption](https://media.akspenrusa.my.id/chapters/<32hex>.webp)"
//                  gambar dalam bab (upload R2 penulis, caption
//                  boleh kosong); HANYA host+path persis itu yang
//                  jadi gambar, URL lain tetap teks biasa
//                  (lib/chapterImage.ts). Ukuran tampil opsional
//                  di title markdown: ...webp "65%") = 65% lebar
//                  teks (10-100, clamp); tanpa title = 85%. Editor
//                  slider manual 10-100 + preset Kecil 40/Sedang
//                  65/Besar 85/Penuh 100 sebagai shortcut.
//   (none)         normal paragraph
//
// Inline markup:
//   **bold**  *italic*  ***bold italic***  __underline__  ~~strike~~
//   [[bible:ID|Name]]  story-bible mention token — readers see only
//                       the plain Name; the ID links the editor token
//                       back to its bible entry.
//
// This module is the single parser used by the reader, the editor
// preview, and (via parseInline) the editor's DOM serializer, so what
// the author writes is exactly what the reader renders. Plain legacy
// chapters (no markup) render unchanged.

import type { ReactNode } from "react";
import {
  isTextBoxLine,
  parseTextBoxLine,
  textBoxPlainText,
  type TextBox,
  type TextBoxKind,
} from "./textBoxes";
import { statusSheetRenderData } from "./statusSheet";
import { isChapterImageLine, parseChapterImageLine } from "./chapterImage";
import { splitPhraseChunks } from "./watermark";
import {
  alignClass,
  alignPrefix,
  defaultAlignForKind,
  parseAlignPrefix,
  type TextAlign,
} from "./alignment";

export type { TextAlign };

// ---------------------------------------------------------------------------
// Chapter naming (Maulana, 2026-12-13): the author picks a free label
// (default "Bab"; suggestions Ch, Chapter, Episode, Part, Prolog,
// Epilog) and every chapter displays as "{label} {number} - {title}".
// Only the title part is stored in the backend `title` field; the label
// is stored separately (chapter_label) and shown as-is in both UI
// languages (never translated). Prolog/Epilog labels display without
// the number, though the number is still stored.
// ---------------------------------------------------------------------------

export const CHAPTER_LABEL_SUGGESTIONS = [
  "Bab",
  "Ch",
  "Chapter",
  "Episode",
  "Part",
  "Prolog",
  "Epilog",
] as const;

export const DEFAULT_CHAPTER_LABEL = "Bab";

const CHAPTER_TITLE_PREFIX =
  /^\s*(?:bab|chapter|ch|episode|part|prolog|prologue|epilog|epilogue)\s*\d*\s*[-–—:]\s*/i;

const NUMBERLESS_LABELS = new Set(["prolog", "prologue", "epilog", "epilogue"]);

/** Strip a stored known-label prefix ("Bab 3 -", "Prolog -", …). */
export function stripChapterTitlePrefix(title: string): string {
  return title.replace(CHAPTER_TITLE_PREFIX, "").trim();
}

/**
 * Canonical display title: "Bab 3 - Senja Terakhir", "Episode 3 - …",
 * "Prolog - Awal Mula" (number omitted for Prolog/Epilog). A stored
 * title that already carries a known-label prefix is normalized first,
 * so the prefix never doubles. Empty title part → just "Bab 3".
 */
export function formatChapterTitle(
  label: string | null | undefined,
  number: number,
  title: string | null | undefined,
): string {
  const cleanLabel = (label ?? "").trim() || DEFAULT_CHAPTER_LABEL;
  const part = stripChapterTitlePrefix(title ?? "");
  const head = NUMBERLESS_LABELS.has(cleanLabel.toLowerCase())
    ? cleanLabel
    : `${cleanLabel} ${number}`;
  return part ? `${head} - ${part}` : head;
}

export type BlockKind =
  | "paragraph"
  | "heading"
  | "quote"
  | "divider"
  | "center"
  | "image"
  | TextBoxKind;

export interface ParsedBlock {
  kind: BlockKind;
  /** Line content with the block prefix removed ("" for a divider). */
  text: string;
  /** Parsed payload when kind is a text-box kind. */
  box?: TextBox;
  /** Gambar dalam bab (kind "image"): URL R2 sah + caption. */
  imageUrl?: string;
  caption?: string;
  /** Ukuran gambar: persen lebar teks 10-100 (default 85). */
  imageSizePercent?: number;
  /** Alignment override; absent = the kind default (prose justified). */
  align?: TextAlign;
}

export const CENTER_PREFIX = "::center:: ";
export const HEADING_PREFIX = "# ";
export const QUOTE_PREFIX = "> ";
export const DIVIDER_LINE = "***";

/** Backend chunkBody splits lines longer than this many runes. */
export const MAX_PARAGRAPH_CHARS = 1000;

export function parseBlock(line: string): ParsedBlock {
  const trimmed = line.trim();
  const box = parseTextBoxLine(trimmed);
  if (box)
    return {
      kind: box.kind,
      text: textBoxPlainText(box),
      box,
      ...(box.align ? { align: box.align } : {}),
    };
  if (trimmed === DIVIDER_LINE) return { kind: "divider", text: "" };
  const image = parseChapterImageLine(trimmed);
  if (image) {
    return {
      kind: "image",
      text: "",
      imageUrl: image.imageUrl,
      caption: image.caption,
      imageSizePercent: image.sizePercent,
    };
  }
  // Per-paragraph alignment override marker (incl. legacy ::center::);
  // it may precede a heading/quote prefix too.
  const { align, rest } = parseAlignPrefix(trimmed);
  const alignField = align ? { align } : {};
  const heading = rest.match(/^#{1,6}\s+(.*)$/);
  if (heading) return { kind: "heading", text: heading[1], ...alignField };
  if (rest.startsWith("> ")) return { kind: "quote", text: rest.slice(2), ...alignField };
  if (rest === ">") return { kind: "quote", text: "", ...alignField };
  return { kind: "paragraph", text: rest, ...alignField };
}

/** Effective alignment of a parsed block (override or kind default). */
export function blockAlign(block: ParsedBlock): TextAlign {
  return block.align ?? defaultAlignForKind(block.kind);
}

export function blockPrefix(kind: BlockKind, align?: TextAlign | null): string {
  const marker = alignPrefix(align, defaultAlignForKind(kind));
  switch (kind) {
    case "heading":
      return marker + HEADING_PREFIX;
    case "quote":
      return marker + QUOTE_PREFIX;
    case "center":
      return marker; // legacy kind; alignment marker only
    case "divider":
      return DIVIDER_LINE;
    case "image":
      // Baris gambar utuh dari serializer editor, tanpa prefix.
      return "";
    default:
      return marker;
  }
}

// ---------------------------------------------------------------------------
// Inline parsing
// ---------------------------------------------------------------------------

export type InlineNode =
  | { type: "text"; text: string }
  | { type: "bold" | "italic" | "underline" | "strike"; children: InlineNode[] }
  | { type: "bible"; id: string; name: string };

interface InlinePattern {
  type: "boldItalic" | "bold" | "italic" | "underline" | "strike" | "bible";
  regex: RegExp;
}

// Ordered by priority when several patterns start at the same index.
// Content may not start/end with whitespace, so arithmetic like
// "2 * 3 * 4" or a stray "**" in prose stays literal.
const INLINE_PATTERNS: InlinePattern[] = [
  { type: "bible", regex: /\[\[bible:([^\]|]+)\|((?:[^\]]|\](?!\]))*)\]\]/ },
  { type: "boldItalic", regex: /\*\*\*([^\s*](?:[^*]*[^\s*])?)\*\*\*/ },
  { type: "bold", regex: /\*\*([^\s*](?:[^*]*[^\s*])?)\*\*/ },
  { type: "underline", regex: /__([^\s_](?:[^_]*[^\s_])?)__/ },
  { type: "strike", regex: /~~([^\s~](?:[^~]*[^\s~])?)~~/ },
  { type: "italic", regex: /\*([^\s*](?:[^*]*[^\s*])?)\*/ },
];

export function parseInline(text: string, depth = 0): InlineNode[] {
  if (!text) return [];
  if (depth > 6) return [{ type: "text", text }];
  const nodes: InlineNode[] = [];
  let rest = text;
  while (rest.length > 0) {
    let best: { pattern: InlinePattern; match: RegExpExecArray } | null = null;
    for (const pattern of INLINE_PATTERNS) {
      const match = pattern.regex.exec(rest);
      if (!match) continue;
      if (!best || match.index < best.match.index) {
        best = { pattern, match };
      }
    }
    if (!best) {
      nodes.push({ type: "text", text: rest });
      break;
    }
    const { pattern, match } = best;
    if (match.index > 0) {
      nodes.push({ type: "text", text: rest.slice(0, match.index) });
    }
    if (pattern.type === "bible") {
      nodes.push({ type: "bible", id: match[1], name: match[2] || match[1] });
    } else if (pattern.type === "boldItalic") {
      nodes.push({
        type: "bold",
        children: [{ type: "italic", children: parseInline(match[1], depth + 1) }],
      });
    } else {
      nodes.push({ type: pattern.type, children: parseInline(match[1], depth + 1) });
    }
    rest = rest.slice(match.index + match[0].length);
  }
  return nodes;
}

/** Plain text of an inline string: markup removed, bible tokens → name. */
export function inlinePlainText(text: string): string {
  const walk = (nodes: InlineNode[]): string =>
    nodes
      .map((node) => {
        if (node.type === "text") return node.text;
        if (node.type === "bible") return node.name;
        return walk(node.children);
      })
      .join("");
  return walk(parseInline(text));
}

/** Plain text of one stored line (block prefix + inline markup removed). */
export function stripMarkup(line: string): string {
  const block = parseBlock(line);
  if (block.kind === "divider") return "";
  // Gambar bukan kata: caption pun tidak ikut word count.
  if (block.kind === "image") return "";
  if (block.box) {
    // Box text keeps inline markup per bubble/line; strip it all.
    return inlinePlainText(block.text);
  }
  return inlinePlainText(block.text);
}

/** Word count of a stored body (markup stripped, tokens count as names). */
export function countWords(body: string): number {
  let count = 0;
  for (const line of body.split("\n")) {
    const plain = stripMarkup(line).trim();
    if (plain) count += plain.split(/\s+/).length;
  }
  return count;
}

/** Longest stored line length — >MAX_PARAGRAPH_CHARS splits server-side.
 *  Text-box and image lines are exempt: one chunk however long. */
export function longestLineLength(body: string): number {
  return body
    .split("\n")
    .filter((line) => !isTextBoxLine(line) && !isChapterImageLine(line))
    .reduce((max, line) => Math.max(max, line.trim().length), 0);
}

/**
 * Split any line longer than `max` chars into multiple lines at
 * sentence/space boundaries, mirroring the backend chunkBody split.
 * The editor runs this before saving so one stored line always equals
 * one reader paragraph (paragraph-comment indexes stay stable).
 * Bold/underline markers left unbalanced by a cut are closed on the
 * first part and reopened on the next; bible tokens are never cut.
 */
export function splitLongParagraphs(body: string, max = MAX_PARAGRAPH_CHARS): string {
  const out: string[] = [];
  for (const rawLine of body.split("\n")) {
    let line = rawLine.trim();
    if (!line) continue;
    // A text box is one paragraph chunk; never split its payload.
    // A chapter image line likewise stays whole, never split.
    if (isTextBoxLine(line) || isChapterImageLine(line)) {
      out.push(line);
      continue;
    }
    // Alignment marker rides on every split part, not just the first.
    const { align: lineAlign, rest: lineRest } = parseAlignPrefix(line);
    const lineMarker = alignPrefix(lineAlign, defaultAlignForKind("paragraph"));
    if (lineMarker) line = lineRest;
    while (line.length > max) {
      const window = line.slice(0, max);
      let cut = -1;
      for (let i = window.length - 1; i > max / 2; i--) {
        if (
          (window[i] === "." || window[i] === "!" || window[i] === "?") &&
          line[i + 1] === " "
        ) {
          cut = i + 1;
          break;
        }
      }
      if (cut < 0) cut = window.lastIndexOf(" ");
      if (cut <= 0) cut = max;
      // Never cut inside a bible token: back up to before it.
      const tokenStart = line.lastIndexOf("[[bible:", cut);
      if (tokenStart >= 0) {
        const tokenEnd = line.indexOf("]]", tokenStart);
        if (tokenEnd >= cut && tokenStart > 0) cut = tokenStart;
      }
      let head = line.slice(0, cut).trimEnd();
      let tail = line.slice(cut).trimStart();
      for (const marker of ["**", "__", "~~"]) {
        const occurrences = head.split(marker).length - 1;
        if (occurrences % 2 === 1) {
          head += marker;
          tail = marker + tail;
        }
      }
      out.push(lineMarker + head);
      line = tail;
    }
    if (line) out.push(lineMarker + line);
  }
  return out.join("\n");
}

// ---------------------------------------------------------------------------
// React rendering (reader + editor preview)
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Reader obfuscation (2026-12-18, "sekelas Wattpad"): chapter text
// is not one plain text node a scraper can lift. Each text run is
// split into small phrase spans (2–4 words) with meaningless
// class names, interleaved with hidden decoy words, so raw-HTML /
// textContent scraping yields garbled, non-contiguous text.
// Visual order and wording are identical; decoys are aria-hidden
// + display:none so screen readers and TTS skip them, and Ctrl+F
// still matches within a phrase chunk. Deterministic (hash-seeded)
// so SSR and hydration agree. Opt-in: only the reader enables it;
// editor preview and admin moderation render plain.
// Honest limit: a determined reader can still screenshot/OCR or
// reassemble the spans — this makes bulk scraping impractical,
// it does not make copying impossible.
// ---------------------------------------------------------------------------

const DECOY_WORDS = [
  "senja", "angin", "bulan", "hujan", "bintang", "sungai",
  "daun", "awan", "ombak", "cahaya", "bayang", "fajar",
];

function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function renderObfuscatedText(text: string, key: string): ReactNode {
  const chunks = splitPhraseChunks(text);
  let seed = hashSeed(key + text);
  const next = () => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return seed;
  };
  return (
    <span key={key}>
      {chunks.map((chunk, i) => (
        <span key={i} className={`x${(next() % 89).toString(36)}`}>
          {chunk}
          {i < chunks.length - 1 && (
            <span aria-hidden="true" className="hidden">
              {DECOY_WORDS[next() % DECOY_WORDS.length]}{" "}
            </span>
          )}
        </span>
      ))}
    </span>
  );
}

export function renderInline(
  text: string,
  keyPrefix = "",
  obfuscate = false,
): ReactNode[] {
  const renderNodes = (nodes: InlineNode[], prefix: string): ReactNode[] =>
    nodes.map((node, i) => {
      const key = `${prefix}-${i}`;
      switch (node.type) {
        case "text":
          return obfuscate ? (
            renderObfuscatedText(node.text, key)
          ) : (
            <span key={key}>{node.text}</span>
          );
        case "bible":
          // Readers see the plain name — no token chrome, no link.
          return <span key={key}>{node.name}</span>;
        case "bold":
          return <strong key={key}>{renderNodes(node.children, key)}</strong>;
        case "italic":
          return <em key={key}>{renderNodes(node.children, key)}</em>;
        case "underline":
          return <u key={key}>{renderNodes(node.children, key)}</u>;
        case "strike":
          return <s key={key}>{renderNodes(node.children, key)}</s>;
      }
    });
  return renderNodes(parseInline(text), keyPrefix);
}

/**
 * Render one stored line as its block element. `className` is appended
 * to the block (the reader uses it for comment-icon padding).
 */
/**
 * Standard novel typesetting (Maulana, 2026-12-13): justified text,
 * first-line indent — except the first paragraph and paragraphs after
 * a heading, scene break, quote, text box, or chapter image.
 * Dialogue indents like prose.
 */
export function shouldIndentParagraph(previousLine: string | null): boolean {
  if (previousLine === null) return false;
  const prev = parseBlock(previousLine).kind;
  return prev === "paragraph";
}


const BOX_LABELS: Record<TextBoxKind, { id: string; en: string }> = {
  chat: { id: "Chat", en: "Chat" },
  document: { id: "Dokumen", en: "Document" },
  system: { id: "Notifikasi Sistem", en: "System Notification" },
  note: { id: "Catatan", en: "Note" },
  status: { id: "Status", en: "Status" },
};

/**
 * Boxed text template card (chat / document / system / note) —
 * shared by the reader and the editor preview. Flat ice blue,
 * light = white + ice blue, dark = graphite + ice blue. An
 * author-customized colour/text colour/model (lib/textBoxStyle.ts)
 * stamps data-box-color / data-box-text-color / data-box-variant
 * on the same .nv-box element
 * the editor uses; app/globals.css maps them to --box-* vars, so
 * reader, preview, and editor render the identical look.
 */
export function TextBoxCard({
  box,
  lang = "id",
  className = "",
  obfuscate = false,
}: {
  box: TextBox;
  lang?: "id" | "en";
  className?: string;
  obfuscate?: boolean;
}) {
  // Per-box alignment override (payload "a"); default per kind.
  const align = box.align ?? defaultAlignForKind(box.kind);
  const alignCls = alignClass(align);
  const lookAttrs = {
    ...(box.color ? { "data-box-color": box.color } : {}),
    ...(box.textColor ? { "data-box-text-color": box.textColor } : {}),
    ...(box.variant ? { "data-box-variant": box.variant } : {}),
  };
  if (box.kind === "chat") {
    return (
      <div
        role="group"
        aria-label={BOX_LABELS.chat[lang]}
        {...lookAttrs}
        className={`nv-box nv-box-chat max-w-full min-w-0 break-words rounded-2xl border px-3 py-4 font-sans min-[375px]:px-4 sm:px-5 ${className}`}
      >
        <div className="flex flex-col gap-3">
          {box.bubbles.map((bubble, i) => {
            const right = bubble.side === "right";
            const center = bubble.side === "center";
            return (
              <div
                key={i}
                className={`flex min-w-0 max-w-[88%] flex-col sm:max-w-[85%] ${center ? "self-center items-center" : right ? "self-end items-end" : "self-start items-start"}`}
              >
                {bubble.from.trim() && (
                  <span className="nv-box-name">
                    {renderInline(bubble.from, `cf${i}`, obfuscate)}
                  </span>
                )}
                <span
                  data-side={bubble.side}
                  className={`nv-chat-bubble whitespace-pre-wrap break-words text-[15px] sm:text-base ${alignCls}`}
                >
                  {renderInline(bubble.text, `ct${i}`, obfuscate)}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    );
  }
  if (box.kind === "status") {
    const data = statusSheetRenderData(box.sheet);
    return (
      <div
        role="group"
        aria-label={BOX_LABELS.status[lang]}
        {...lookAttrs}
        className={`nv-box nv-box-status max-w-full min-w-0 break-words rounded-2xl border-2 border-ice bg-ice-soft/60 px-4 py-4 font-sans dark:bg-ice/10 sm:px-6 ${alignCls} ${className}`}
      >
        <div className={`flex flex-wrap items-baseline gap-x-3 gap-y-1 ${align === "center" ? "justify-center" : align === "right" ? "justify-end" : "justify-between"}`}>
          <p className="nv-status-name font-display text-xl font-extrabold leading-tight text-navy dark:text-white">
            {data.name || BOX_LABELS.status[lang]}
            {data.levelLabel && (
              <span className="nv-status-level ml-2 rounded-full bg-ice px-2.5 py-0.5 align-middle text-xs font-extrabold text-navy-deeper">
                {data.levelLabel}
              </span>
            )}
          </p>
          {data.title && (
            <p className="nv-box-title text-[13px] font-semibold text-ice-deep dark:text-ice-bright">
              {data.title}
            </p>
          )}
        </div>
        <dl className="mt-3 space-y-2">
          {data.rows.map((row, i) => (
            <div key={i} className="flex items-center gap-3">
              <dt className="nv-status-label w-11 shrink-0 break-words text-xs font-extrabold uppercase min-[375px]:w-14 min-[375px]:text-sm tracking-wide text-ice-deep dark:text-ice-bright">
                {row.label}
              </dt>
              {row.percent !== null ? (
                <span
                  className="nv-status-bar h-2.5 min-w-0 flex-1 overflow-hidden rounded-full bg-white/80 ring-1 ring-ice-deep/15 dark:bg-graphite dark:ring-white/15"
                  role="progressbar"
                  aria-valuenow={Math.round(row.percent)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`${row.label} ${row.display}`}
                >
                  <span
                    className="nv-status-fill block h-full rounded-full bg-ice"
                    style={{ width: `${row.percent}%` }}
                  />
                </span>
              ) : (
                <span className="min-w-0 flex-1" aria-hidden="true" />
              )}
              <dd className="nv-status-value shrink-0 text-sm font-extrabold tabular-nums text-navy dark:text-white">
                {row.display}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    );
  }
  const title = box.title.trim() || BOX_LABELS[box.kind][lang];
  if (box.kind === "system") {
    return (
      <div
        role="group"
        aria-label={BOX_LABELS.system[lang]}
        {...lookAttrs}
        className={`nv-box nv-box-system max-w-full min-w-0 break-words rounded-2xl border-2 border-ice bg-ice-soft/60 px-4 py-4 font-sans dark:bg-ice/10 ${alignCls} ${className}`}
      >
        <p className="nv-box-title text-xs font-extrabold uppercase tracking-[0.22em] text-ice-deep dark:text-ice-bright">
          {renderInline(title, "st", obfuscate)}
        </p>
        <div className="mt-2 space-y-1.5">
          {box.lines.map((line, i) => (
            <p key={i} className="nv-box-line whitespace-pre-wrap break-words text-[15px] font-semibold leading-relaxed text-ink dark:text-white sm:text-base">
              {renderInline(line, `sl${i}`, obfuscate)}
            </p>
          ))}
        </div>
      </div>
    );
  }
  if (box.kind === "note") {
    return (
      <div
        role="group"
        aria-label={BOX_LABELS.note[lang]}
        {...lookAttrs}
        className={`nv-box nv-box-note max-w-full min-w-0 break-words rounded-2xl border border-dashed border-ice-deep/30 bg-ice-soft/40 px-4 py-4 dark:border-ice/40 dark:bg-ice/5 ${className}`}
      >
        <p className={`nv-box-title font-sans text-xs font-extrabold uppercase tracking-[0.18em] text-ice-deep dark:text-ice-bright ${alignCls}`}>
          {renderInline(title, "nt", obfuscate)}
        </p>
        <div className="mt-2 space-y-2">
          {box.lines.map((line, i) => (
            <p key={i} className={`nv-box-line whitespace-pre-wrap break-words italic leading-relaxed ${alignCls}`}>
              {renderInline(line, `nl${i}`, obfuscate)}
            </p>
          ))}
        </div>
      </div>
    );
  }
  // document / letter / contract — formal card.
  return (
    <div
      role="group"
      aria-label={BOX_LABELS.document[lang]}
      {...lookAttrs}
      className={`nv-box nv-box-document max-w-full min-w-0 break-words rounded-xl border border-ice-deep/25 bg-white px-4 py-5 shadow-sm min-[375px]:px-5 dark:border-white/15 dark:bg-graphite-surface sm:px-7 ${className}`}
    >
      <p className={`nv-box-title border-b border-ice-deep/15 pb-3 font-display text-base font-extrabold uppercase tracking-[0.14em] text-navy dark:border-white/10 dark:text-white sm:text-lg ${box.align ? alignCls : "text-center"}`}>
        {renderInline(title, "dt", obfuscate)}
      </p>
      <div className="mt-3 space-y-2.5">
        {box.lines.map((line, i) => (
          <p key={i} className={`nv-box-line whitespace-pre-wrap break-words leading-relaxed [hyphens:auto] ${alignCls}`}>
            {renderInline(line, `dl${i}`, obfuscate)}
          </p>
        ))}
      </div>
    </div>
  );
}

export function FormattedBlock({
  line,
  className = "",
  indent = false,
  lang = "id",
  obfuscate = false,
}: {
  line: string;
  className?: string;
  indent?: boolean;
  lang?: "id" | "en";
  obfuscate?: boolean;
}) {
  const block = parseBlock(line);
  if (block.box) {
    return (
      <TextBoxCard box={block.box} lang={lang} className={className} obfuscate={obfuscate} />
    );
  }
  switch (block.kind) {
    case "image": {
      const caption = (block.caption ?? "").trim();
      const sizePercent = block.imageSizePercent ?? 85;
      return (
        <figure
          className={`mx-auto max-w-full ${className}`}
          style={{ width: `${sizePercent}%` }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- URL R2 dinamis dari bab, bukan aset statis */}
          <img
            src={block.imageUrl}
            alt={caption || "Gambar dalam cerita"}
            loading="lazy"
            draggable={false}
            className="mx-auto block h-auto w-full max-w-full select-none rounded-lg"
          />
          {caption ? (
            <figcaption className="mt-2 text-center font-sans text-[13px] leading-5 text-ink/60 dark:text-white/60">
              {caption}
            </figcaption>
          ) : null}
        </figure>
      );
    }
    case "divider":
      return (
        <div
          aria-hidden="true"
          className={`select-none text-center font-reader text-ice-deep/70 dark:text-ice-bright/70 ${className}`}
        >
          ❦
        </div>
      );
    case "heading":
      return (
        <h2
          className={`${alignClass(blockAlign(block))} font-display text-lg font-bold uppercase leading-snug tracking-[0.18em] text-navy [font-variant-caps:small-caps] dark:text-white sm:text-xl ${className}`}
        >
          {renderInline(block.text, "h", obfuscate)}
        </h2>
      );
    case "quote":
      return (
        <blockquote
          className={`break-words border-l-4 border-ice pl-4 italic sm:pl-5 text-ink/85 dark:text-white/85 ${alignClass(blockAlign(block))} ${className}`}
        >
          {renderInline(block.text, "q", obfuscate)}
        </blockquote>
      );
    default: {
      const explicit = block.align !== undefined;
      const align = blockAlign(block);
      return (
        <p
          className={`whitespace-pre-wrap break-words [hyphens:auto] [hyphenate-limit-chars:6_3_2] ${
            explicit ? alignClass(align) : "text-left sm:text-justify"
          } ${indent && align === "justify" ? "[text-indent:1.5em]" : ""} ${className}`}
        >
          {renderInline(block.text, "p", obfuscate)}
        </p>
      );
    }
  }
}

/**
 * Render one reader paragraph (one backend chunk). Real chunks are a
 * single stored line; legacy/mock paragraphs may contain single line
 * breaks, rendered as <br/> unless a line carries a block prefix.
 * Paragraph indexing is the caller's array — this never splits or
 * merges entries.
 */
export function FormattedParagraph({
  text,
  className = "",
  indent = false,
  lang = "id",
  obfuscate = false,
}: {
  text: string;
  className?: string;
  indent?: boolean;
  lang?: "id" | "en";
  /** Reader-only anti-scrape span splitting (see renderInline). */
  obfuscate?: boolean;
}) {
  const lines = text.split("\n").filter((line) => line.trim().length > 0);
  if (lines.length <= 1) {
    return <FormattedBlock line={lines[0] ?? ""} className={className} indent={indent} lang={lang} obfuscate={obfuscate} />;
  }
  const hasBlockLine = lines.some((line) => {
    const parsed = parseBlock(line);
    return parsed.kind !== "paragraph" || parsed.align !== undefined;
  });
  if (hasBlockLine) {
    return (
      <div className={`space-y-4 ${className}`}>
        {lines.map((line, i) => (
          <FormattedBlock key={i} line={line} lang={lang} obfuscate={obfuscate} />
        ))}
      </div>
    );
  }
  return (
    <p className={`whitespace-pre-wrap break-words text-left [hyphens:auto] [hyphenate-limit-chars:6_3_2] sm:text-justify ${indent ? "[text-indent:1.5em]" : ""} ${className}`}>
      {lines.map((line, i) => (
        <span key={i}>
          {i > 0 && <br />}
          {renderInline(line.trim(), `l${i}`, obfuscate)}
        </span>
      ))}
    </p>
  );
}
