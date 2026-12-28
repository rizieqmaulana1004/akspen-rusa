// frontend/lib/writeEditor.ts — DOM ⇄ stored-body conversion for the
// dedicated writing editor. Storage format lives in lib/formatChapter.tsx
// (one paragraph per line; ## heading, > quote, *** divider,
// ::center:: legacy (standardized to paragraph), **bold**, *italic*,
// [[bible:ID|Name]] tokens, ![caption](url R2) gambar bab).
//
// Editor DOM shape: the contentEditable root holds one block element per
// paragraph — <p data-kind="paragraph">, <h2 data-kind="heading">,
// <blockquote data-kind="quote">,
// <div data-kind="divider" contenteditable="false">❦</div>,
// <figure data-kind="image" contenteditable="false"
//   data-image-url="…" data-caption="…" data-size-percent="65"
//   style="width:65%"><img><figcaption></figure>
// (gambar bab: objek utuh, caption tidak diedit inline), and boxed
// templates <div data-kind="chat|document|system|note|status"
// class="nv-box">
// with editable name/title/line spans only — a box is a bubble
// object (Rizieq, 2026-12-18): click it to select/edit, and its
// customization (colour, text colour, model, placement, add /
// remove row, delete) lives in the editor toolbar that swaps in
// while it is selected, never as chrome inside the box. Inline:
// <strong>/<em>/<u> and bible token spans
// <span class="nv-bible-token" contenteditable="false"
//       data-bible-id="…" data-bible-name="…">Name</span>.
//
// All author text is HTML-escaped on the way into the DOM; the stored
// text itself is never interpreted as HTML.

import {
  blockPrefix,
  parseBlock,
  parseInline,
  type BlockKind,
  type InlineNode,
} from "./formatChapter";
import {
  serializeTextBox,
  type ChatBubble,
  type StatusSheet,
  type TextBox,
  type TextBoxKind,
} from "./textBoxes";
import { statusBarPercent, statusSheetRenderData } from "./statusSheet";
import {
  isTextBoxColor,
  isTextBoxVariant,
  type TextBoxColor,
  type TextBoxVariant,
} from "./textBoxStyle";
import {
  defaultAlignForKind,
  isTextAlign,
  type TextAlign,
} from "./alignment";
import { escapeParagraphSlots } from "./editorEscape";
import {
  chapterImageLine,
  clampChapterImageSize,
} from "./chapterImage";

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Bible token span HTML (editor-only chrome; readers see plain name). */
export function bibleTokenHtml(id: string, name: string): string {
  return (
    `<span class="nv-bible-token" contenteditable="false" ` +
    `data-bible-id="${escapeHtml(id)}" data-bible-name="${escapeHtml(name)}">` +
    `${escapeHtml(name)}</span>`
  );
}

function inlineNodesToHtml(nodes: InlineNode[]): string {
  return nodes
    .map((node) => {
      switch (node.type) {
        case "text":
          return escapeHtml(node.text);
        case "bible":
          return bibleTokenHtml(node.id, node.name);
        case "bold":
          return `<strong>${inlineNodesToHtml(node.children)}</strong>`;
        case "italic":
          return `<em>${inlineNodesToHtml(node.children)}</em>`;
        case "underline":
          return `<u>${inlineNodesToHtml(node.children)}</u>`;
        case "strike":
          return `<s>${inlineNodesToHtml(node.children)}</s>`;
      }
    })
    .join("");
}

/** Inline stored markup → editor HTML (escaped). */
export function inlineToHtml(text: string): string {
  return inlineNodesToHtml(parseInline(text));
}


// ---------------------------------------------------------------------------
// Boxed text templates (lib/textBoxes.ts) — editor DOM
// ---------------------------------------------------------------------------

export interface TextBoxLabels {
  senderPlaceholder: string;
}

export const TEXT_BOX_LABELS: Record<"id" | "en", TextBoxLabels> = {
  id: { senderPlaceholder: "Nama pengirim" },
  en: { senderPlaceholder: "Sender name" },
};

/** One chat bubble row (also used by the editor's add-bubble action). */
export function chatBubbleHtml(bubble: ChatBubble, labels: TextBoxLabels): string {
  return (
    `<div class="nv-chat-row" data-side="${bubble.side}">` +
    `<span class="nv-box-name" data-placeholder="${escapeHtml(labels.senderPlaceholder)}">${inlineToHtml(bubble.from)}</span>` +
    `<span class="nv-chat-bubble">${inlineToHtml(bubble.text) || "<br>"}</span>` +
    `</div>`
  );
}

/** One document/system/note body line. */
export function boxLineHtml(text: string, labels: TextBoxLabels): string {
  return (
    `<div class="nv-box-line-row">` +
    `<span class="nv-box-line">${inlineToHtml(text) || "<br>"}</span>` +
    `</div>`
  );
}

/** One status-sheet stat row (also used by the editor's add-stat). */
export function statusRowHtml(
  stat: { label: string; value: number; max?: number | null },
  labels: TextBoxLabels,
): string {
  const max = stat.max !== null && stat.max !== undefined && stat.max > 0 ? stat.max : null;
  const percent = max !== null ? statusBarPercent(`${stat.value}/${max}`) : null;
  const display = max !== null ? `${stat.value}/${max}` : `${stat.value}`;
  return (
    `<div class="nv-status-row">` +
    `<span class="nv-status-label">${inlineToHtml(stat.label) || "<br>"}</span>` +
    (percent !== null
      ? `<span class="nv-status-bar" contenteditable="false" aria-hidden="true"><span class="nv-status-fill" style="width:${percent}%"></span></span>`
      : `<span class="nv-status-bar nv-status-bar-empty" contenteditable="false" aria-hidden="true"></span>`) +
    `<span class="nv-status-value">${escapeHtml(display)}</span>` +
    `</div>`
  );
}

/** Appearance attrs for a customized box (colour/text/model). */
function boxLookAttrs(box: TextBox): string {
  const color = box.color ? ` data-box-color="${box.color}"` : "";
  const textColor = box.textColor
    ? ` data-box-text-color="${box.textColor}"`
    : "";
  const variant = box.variant ? ` data-box-variant="${box.variant}"` : "";
  return color + textColor + variant;
}

/** Boxed template → editable editor block HTML. */
export function textBoxToHtml(box: TextBox, labels: TextBoxLabels): string {
  const alignAttr =
    ` data-align="${box.align ?? defaultAlignForKind(box.kind)}"` +
    boxLookAttrs(box);
  if (box.kind === "status") {
    const data = statusSheetRenderData(box.sheet);
    const rows = box.sheet.stats.map((stat) => statusRowHtml(stat, labels)).join("");
    return (
      `<div data-kind="status"${alignAttr} class="nv-box nv-box-status">` +
      `<div class="nv-status-head">` +
      `<span class="nv-box-name nv-status-name" data-placeholder="${escapeHtml(labels.senderPlaceholder)}">${inlineToHtml(box.sheet.name)}</span>` +
      `<span class="nv-status-level">${escapeHtml(data.levelLabel ?? "")}</span></div>` +
      `<div class="nv-box-title nv-status-title">${inlineToHtml(box.sheet.title) || "<br>"}</div>` +
      `${rows}</div>`
    );
  }
  if (box.kind === "chat") {
    const rows = box.bubbles.map((bubble) => chatBubbleHtml(bubble, labels)).join("");
    return (
      `<div data-kind="chat"${alignAttr} class="nv-box nv-box-chat">${rows}</div>`
    );
  }
  const lines = box.lines.map((line) => boxLineHtml(line, labels)).join("");
  return (
    `<div data-kind="${box.kind}"${alignAttr} class="nv-box nv-box-${box.kind}">` +
    `<div class="nv-box-title">${inlineToHtml(box.title) || "<br>"}</div>${lines}</div>`
  );
}

export const EMPTY_BLOCK_HTML = '<p data-kind="paragraph"><br></p>';

export function blockToHtml(line: string, lang: "id" | "en" = "id"): string {
  const block = parseBlock(line);
  if (block.box) return textBoxToHtml(block.box, TEXT_BOX_LABELS[lang]);
  if (block.kind === "divider") {
    return '<div data-kind="divider" contenteditable="false" class="nv-divider" aria-hidden="true">❦</div>';
  }
  if (block.kind === "image" && block.imageUrl) {
    const caption = block.caption ?? "";
    const sizePercent = clampChapterImageSize(
      block.imageSizePercent ?? 85,
    );
    const figcaption = caption
      ? `<figcaption class="nv-chapter-image-caption">${escapeHtml(caption)}</figcaption>`
      : "";
    return (
      `<figure data-kind="image" contenteditable="false" class="nv-chapter-image" ` +
      `data-image-url="${escapeHtml(block.imageUrl)}" data-caption="${escapeHtml(caption)}" ` +
      `data-size-percent="${sizePercent}" style="width:${sizePercent}%">` +
      `<img src="${escapeHtml(block.imageUrl)}" alt="${escapeHtml(caption || "Gambar dalam cerita")}" loading="lazy" draggable="false" />` +
      `${figcaption}</figure>`
    );
  }
  const inner = inlineToHtml(block.text) || "<br>";
  const align = block.align ?? defaultAlignForKind(block.kind);
  const alignAttr = ` data-align="${align}" style="text-align:${align}"`;
  switch (block.kind) {
    case "heading":
      return `<h2 data-kind="heading"${alignAttr}>${inner}</h2>`;
    case "quote":
      return `<blockquote data-kind="quote"${alignAttr}>${inner}</blockquote>`;
    case "center": // legacy kind → centered paragraph
      return `<p data-kind="paragraph" data-align="center" style="text-align:center">${inner}</p>`;
    default:
      return `<p data-kind="paragraph"${alignAttr}>${inner}</p>`;
  }
}

/**
 * Stored body → editor HTML. Blank lines are dropped (the backend
 * ignores them too, so paragraph indexes are unchanged). An empty body
 * yields one empty paragraph block to type into. Escape paragraphs
 * (lib/editorEscape.ts) are added around boxes/dividers at the
 * edges or side by side so narration can always be clicked into;
 * the serializer drops them again while they stay empty.
 */
export function bodyToHtml(body: string, lang: "id" | "en" = "id"): string {
  const lines = body.split("\n").filter((line) => line.trim().length > 0);
  if (lines.length === 0) return EMPTY_BLOCK_HTML;
  const slots = escapeParagraphSlots(lines.map((line) => parseBlock(line).kind));
  let html = "";
  lines.forEach((line, i) => {
    if (slots[i]) html += EMPTY_BLOCK_HTML;
    html += blockToHtml(line, lang);
  });
  if (slots[lines.length]) html += EMPTY_BLOCK_HTML;
  return html;
}

// ---------------------------------------------------------------------------
// Serialize editor DOM → stored body
// ---------------------------------------------------------------------------

/** Structural node shape so the serializer is testable without a DOM. */
export interface DomNodeLike {
  nodeType: number;
  textContent?: string | null;
  tagName?: string;
  dataset?: Record<string, string | undefined>;
  childNodes?: ArrayLike<DomNodeLike>;
  getAttribute?: (name: string) => string | null;
}

interface Marks {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
}

type Run =
  | { kind: "text"; text: string; marks: Marks }
  | { kind: "bible"; id: string; name: string; marks: Marks };

function styleMarks(node: DomNodeLike, marks: Marks): Marks {
  // execCommand with styleWithCSS=false emits <strong>/<em>/<u>, but
  // pasted/restored fragments may carry inline styles instead.
  const style = node.getAttribute?.("style") ?? "";
  if (!style) return marks;
  return {
    bold: marks.bold || /font-weight\s*:\s*(bold|[6-9]00)/i.test(style),
    italic: marks.italic || /font-style\s*:\s*italic/i.test(style),
    underline: marks.underline || /text-decoration[^;]*underline/i.test(style),
    strike: marks.strike || /text-decoration[^;]*line-through/i.test(style),
  };
}

function collectRuns(node: DomNodeLike, marks: Marks, runs: Run[]): void {
  if (node.nodeType === 3) {
    const text = (node.textContent ?? "").replace(/\u00a0/g, " ");
    if (text) runs.push({ kind: "text", text, marks });
    return;
  }
  if (node.nodeType !== 1) return;
  const tag = (node.tagName ?? "").toUpperCase();
  if (tag === "BR") {
    // A line break inside a paragraph (Shift+Enter / empty-block filler)
    // becomes a space: storage is one paragraph per line.
    runs.push({ kind: "text", text: " ", marks });
    return;
  }
  const bibleId = node.dataset?.bibleId ?? node.getAttribute?.("data-bible-id");
  if (bibleId) {
    const name =
      node.dataset?.bibleName ??
      node.getAttribute?.("data-bible-name") ??
      node.textContent ??
      bibleId;
    runs.push({ kind: "bible", id: bibleId, name: name.trim() || bibleId, marks });
    return;
  }
  const next: Marks = styleMarks(node, {
    bold: marks.bold || tag === "STRONG" || tag === "B",
    italic: marks.italic || tag === "EM" || tag === "I",
    underline: marks.underline || tag === "U",
    strike: marks.strike || tag === "S" || tag === "DEL" || tag === "STRIKE",
  });
  const children = node.childNodes ?? [];
  for (let i = 0; i < children.length; i++) {
    collectRuns(children[i], next, runs);
  }
}

function sameMarks(a: Marks, b: Marks): boolean {
  return (
    a.bold === b.bold &&
    a.italic === b.italic &&
    a.underline === b.underline &&
    a.strike === b.strike
  );
}

function emitRun(run: Run): string {
  const core =
    run.kind === "bible"
      ? `[[bible:${run.id}|${run.name.replace(/\|/g, "").replace(/\]\]/g, "] ]")}]]`
      : run.text;
  if (!core.trim() && run.kind === "text") return core;
  let out = core;
  if (run.marks.bold && run.marks.italic) out = `***${out}***`;
  else if (run.marks.bold) out = `**${out}**`;
  else if (run.marks.italic) out = `*${out}*`;
  if (run.marks.underline) out = `__${out}__`;
  if (run.marks.strike) out = `~~${out}~~`;
  return out;
}

function serializeBlockInline(block: DomNodeLike): string {
  const runs: Run[] = [];
  const children = block.childNodes ?? [];
  const base: Marks = { bold: false, italic: false, underline: false, strike: false };
  for (let i = 0; i < children.length; i++) {
    collectRuns(children[i], base, runs);
  }
  // Merge adjacent text runs with identical marks.
  const merged: Run[] = [];
  for (const run of runs) {
    const last = merged[merged.length - 1];
    if (
      last &&
      last.kind === "text" &&
      run.kind === "text" &&
      sameMarks(last.marks, run.marks)
    ) {
      last.text += run.text;
    } else {
      merged.push(run.kind === "text" ? { ...run } : run);
    }
  }
  return merged.map(emitRun).join("").trim();
}

function blockKindOf(node: DomNodeLike): BlockKind {
  const declared = node.dataset?.kind;
  if (
    declared === "heading" ||
    declared === "quote" ||
    declared === "divider" ||
    declared === "image" ||
    declared === "paragraph" ||
    declared === "chat" ||
    declared === "document" ||
    declared === "system" ||
    declared === "note" ||
    declared === "status"
  ) {
    return declared;
  }
  const tag = (node.tagName ?? "").toUpperCase();
  if (tag === "H1" || tag === "H2" || tag === "H3") return "heading";
  if (tag === "BLOCKQUOTE") return "quote";
  const className = node.getAttribute?.("class") ?? "";
  // Pasted alignment styles are standardized away (novel typesetting).
  if (className.includes("nv-divider")) return "divider";
  return "paragraph";
}


const BOX_KINDS: readonly string[] = ["chat", "document", "system", "note", "status"];

function hasClass(node: DomNodeLike, className: string): boolean {
  return (node.getAttribute?.("class") ?? "").split(/\s+/).includes(className);
}

function findByClass(node: DomNodeLike, className: string): DomNodeLike | null {
  const children = node.childNodes ?? [];
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (child.nodeType === 1 && hasClass(child, className)) return child;
  }
  return null;
}

function inlineOf(node: DomNodeLike | null): string {
  return node ? serializeBlockInline(node) : "";
}

function blockAlignOf(node: DomNodeLike, kind: string): TextAlign {
  const raw =
    node.dataset?.align ?? node.getAttribute?.("data-align") ?? undefined;
  return isTextAlign(raw) ? raw : defaultAlignForKind(kind);
}

/** Author-chosen colour/model stamped on the editor box element. */
function boxLookOf(block: DomNodeLike): {
  color?: TextBoxColor;
  textColor?: TextBoxColor;
  variant?: TextBoxVariant;
} {
  const color =
    block.dataset?.boxColor ?? block.getAttribute?.("data-box-color") ?? undefined;
  const textColor =
    block.dataset?.boxTextColor ??
    block.getAttribute?.("data-box-text-color") ??
    undefined;
  const variant =
    block.dataset?.boxVariant ??
    block.getAttribute?.("data-box-variant") ??
    undefined;
  return {
    ...(isTextBoxColor(color) ? { color } : {}),
    ...(isTextBoxColor(textColor) ? { textColor } : {}),
    ...(isTextBoxVariant(variant) ? { variant } : {}),
  };
}

/** Editor box block → its one stored line ("" when completely empty). */
function serializeBoxBlock(block: DomNodeLike, kind: TextBoxKind): string {
  const align = blockAlignOf(block, kind);
  const look = boxLookOf(block);
  const children = block.childNodes ?? [];
  if (kind === "status") {
    let name = "";
    let level: number | null = null;
    let sheetTitle = "";
    const stats: StatusSheet["stats"] = [];
    const walk = (node: DomNodeLike) => {
      const kids = node.childNodes ?? [];
      for (let i = 0; i < kids.length; i++) {
        const child = kids[i];
        if (child.nodeType !== 1) continue;
        if (hasClass(child, "nv-status-name")) name = inlineOf(child);
        else if (hasClass(child, "nv-status-level")) {
          const digits = (child.textContent ?? "").replace(/[^0-9]/g, "");
          level = digits ? Number.parseInt(digits, 10) : null;
        } else if (hasClass(child, "nv-status-title")) sheetTitle = inlineOf(child);
        else if (hasClass(child, "nv-status-row")) {
          const label = inlineOf(findByClass(child, "nv-status-label")).trim();
          const raw = inlineOf(findByClass(child, "nv-status-value")).trim();
          const match = raw.match(/^(-?[0-9]+(?:[.,][0-9]+)?)\s*(?:\/\s*([0-9]+(?:[.,][0-9]+)?))?$/);
          if (label && match) {
            const value = Number(match[1].replace(",", "."));
            const max = match[2] ? Number(match[2].replace(",", ".")) : null;
            stats.push({ label, value, max: max !== null && max > 0 ? max : null });
          }
        } else walk(child);
      }
    };
    walk(block);
    if (!name && stats.length === 0) return "";
    return serializeTextBox({
      kind,
      align,
      ...look,
      sheet: { name, level, title: sheetTitle, stats },
    });
  }
  if (kind === "chat") {
    const bubbles: ChatBubble[] = [];
    for (let i = 0; i < children.length; i++) {
      const row = children[i];
      if (row.nodeType !== 1 || !hasClass(row, "nv-chat-row")) continue;
      const from = inlineOf(findByClass(row, "nv-box-name"));
      const text = inlineOf(findByClass(row, "nv-chat-bubble"));
      if (!from && !text) continue;
      const side =
        row.dataset?.side ?? row.getAttribute?.("data-side") ?? "left";
      bubbles.push({
        from,
        side: side === "right" ? "right" : side === "center" ? "center" : "left",
        text,
      });
    }
    if (bubbles.length === 0) return "";
    return serializeTextBox({ kind, align, ...look, bubbles });
  }
  let title = "";
  const lines: string[] = [];
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (child.nodeType !== 1) continue;
    if (hasClass(child, "nv-box-title")) title = inlineOf(child);
    else if (hasClass(child, "nv-box-line-row")) {
      const line = inlineOf(findByClass(child, "nv-box-line"));
      if (line) lines.push(line);
    } else if (hasClass(child, "nv-box-line")) {
      const line = inlineOf(child);
      if (line) lines.push(line);
    }
  }
  if (!title && lines.length === 0) return "";
  return serializeTextBox({ kind, align, ...look, title, lines });
}

/** Editor image block → its one stored line ("" when the URL is
 *  not a valid chapter-image URL, so a tampered/pasted figure
 *  can never smuggle a foreign image into the stored body). */
function serializeImageBlock(block: DomNodeLike): string {
  let url =
    block.dataset?.imageUrl ??
    block.getAttribute?.("data-image-url") ??
    "";
  let caption =
    block.dataset?.caption ?? block.getAttribute?.("data-caption") ?? "";
  const sizeRaw =
    block.dataset?.sizePercent ??
    block.getAttribute?.("data-size-percent") ??
    "";
  const sizePercent = clampChapterImageSize(
    Number.parseInt(sizeRaw, 10),
  );
  if (!url || !caption) {
    const children = block.childNodes ?? [];
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      const tag = (child.tagName ?? "").toUpperCase();
      if (tag === "IMG" && !url) {
        url = child.getAttribute?.("src") ?? "";
        if (!caption) {
          const alt = child.getAttribute?.("alt") ?? "";
          caption = alt === "Gambar dalam cerita" ? "" : alt;
        }
      } else if (tag === "FIGCAPTION" && !caption) {
        caption = child.textContent ?? "";
      }
    }
  }
  return chapterImageLine(url, caption, sizePercent) ?? "";
}

/**
 * Editor root → stored body (one paragraph per line, empty blocks
 * dropped). Bare text nodes at the root (browser quirks) become their
 * own paragraph lines.
 */
export function serializeEditor(root: {
  childNodes: ArrayLike<DomNodeLike>;
}): string {
  const lines: string[] = [];
  const children = root.childNodes;
  for (let i = 0; i < children.length; i++) {
    const node = children[i];
    if (node.nodeType === 3) {
      const text = (node.textContent ?? "").replace(/\u00a0/g, " ").trim();
      if (text) lines.push(text);
      continue;
    }
    if (node.nodeType !== 1) continue;
    const tag = (node.tagName ?? "").toUpperCase();
    if (tag === "BR") continue;
    const kind = blockKindOf(node);
    if (kind === "divider") {
      lines.push("***");
      continue;
    }
    if (kind === "image") {
      const line = serializeImageBlock(node);
      if (line) lines.push(line);
      continue;
    }
    if ((BOX_KINDS as readonly string[]).includes(kind)) {
      const line = serializeBoxBlock(node, kind as TextBoxKind);
      if (line) lines.push(line);
      continue;
    }
    const inline = serializeBlockInline(node);
    if (!inline) continue;
    lines.push(blockPrefix(kind, blockAlignOf(node, kind)) + inline);
  }
  return lines.join("\n");
}
