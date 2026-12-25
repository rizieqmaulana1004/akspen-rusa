// Free-form suggestion selection (Rizieq, 2026-12-21): an editor
// must be able to mark a word, a sentence, a whole paragraph, or a
// span crossing paragraphs — not just the single word a phone
// long-press selects first. Pure helpers so the anchor math is
// unit-tested without a DOM.
//
// Anchor contract (backend 000018): paragraphIndex counts non-empty
// lines (0-based); start/endOffset are RUNE offsets inside the
// trimmed paragraph. A cross-paragraph span anchors at its first
// paragraph and endOffset = startOffset + rune length of the text
// (paragraphs joined with "\n"); the backend validates the span
// against the live body and tolerates blank-line paragraph breaks.

export interface SelectionParagraph {
  /** Display text (alignment marker stripped). */
  text: string;
  /** Rune offset of `text` inside the stored trimmed paragraph. */
  offsetBase: number;
  /** Text-box paragraph: never markable. */
  box: boolean;
}

export interface SelectionPoint {
  paragraphIndex: number;
  /** Rune offset inside the paragraph's display text. */
  offset: number;
}

export interface SelectionSpan {
  paragraphIndex: number;
  endParagraphIndex: number;
  startOffset: number;
  endOffset: number;
  text: string;
}

export type SelectionScope = "selection" | "sentence" | "paragraph";

const runes = (s: string) => [...s];
const runeLen = (s: string) => [...s].length;
const isSpace = (ch: string | undefined) => ch !== undefined && /\s/.test(ch);

/**
 * Build an anchored span from two selection points (either order).
 * Leading/trailing whitespace is trimmed off the span. Returns
 * "box" when the span touches a text-box paragraph, "empty" when
 * nothing but whitespace is selected.
 */
export function buildSelectionSpan(
  paragraphs: SelectionParagraph[],
  a: SelectionPoint,
  b: SelectionPoint,
): SelectionSpan | "box" | "empty" {
  const [start, end] =
    a.paragraphIndex < b.paragraphIndex ||
    (a.paragraphIndex === b.paragraphIndex && a.offset <= b.offset)
      ? [a, b]
      : [b, a];
  if (
    start.paragraphIndex < 0 ||
    end.paragraphIndex >= paragraphs.length ||
    start.paragraphIndex > end.paragraphIndex
  ) {
    return "empty";
  }
  for (let i = start.paragraphIndex; i <= end.paragraphIndex; i++) {
    if (paragraphs[i].box) return "box";
  }
  let startPara = start.paragraphIndex;
  let startOff = Math.max(
    0,
    Math.min(start.offset, runeLen(paragraphs[startPara].text)),
  );
  let endPara = end.paragraphIndex;
  let endOff = Math.max(
    0,
    Math.min(end.offset, runeLen(paragraphs[endPara].text)),
  );
  // Trim whitespace at both ends, crossing paragraph edges.
  for (;;) {
    const text = runes(paragraphs[startPara].text);
    while (startOff < text.length && isSpace(text[startOff])) startOff++;
    if (startOff < text.length || startPara >= endPara) break;
    startPara++;
    startOff = 0;
  }
  for (;;) {
    const text = runes(paragraphs[endPara].text);
    while (endOff > 0 && isSpace(text[endOff - 1])) endOff--;
    if (endOff > 0 || endPara <= startPara) break;
    endPara--;
    endOff = runeLen(paragraphs[endPara].text);
  }
  if (startPara > endPara || (startPara === endPara && startOff >= endOff)) {
    return "empty";
  }
  const parts: string[] = [];
  for (let i = startPara; i <= endPara; i++) {
    const text = runes(paragraphs[i].text);
    const from = i === startPara ? startOff : 0;
    const to = i === endPara ? endOff : text.length;
    parts.push(text.slice(from, to).join(""));
  }
  const text = parts.join("\n");
  if (!text.trim()) return "empty";
  const startOffset = paragraphs[startPara].offsetBase + startOff;
  return {
    paragraphIndex: startPara,
    endParagraphIndex: endPara,
    startOffset,
    endOffset: startOffset + runeLen(text),
    text,
  };
}

const SENTENCE_END = new Set([".", "!", "?", "…"]);
// Closing quotes/brackets that belong to the sentence they follow.
const CLOSERS = new Set(['"', "”", "'", "’", ")", "]"]);

/** Sentence bounds [start, end) around a rune range in one paragraph. */
export function sentenceBounds(
  paragraph: string,
  from: number,
  to: number,
): [number, number] {
  const text = runes(paragraph);
  let start = Math.max(0, Math.min(from, text.length));
  while (start > 0) {
    const prev = text[start - 1];
    if (SENTENCE_END.has(prev)) {
      // "Dr. Bimo" style abbreviations still split — acceptable;
      // the editor can drag freely instead of using the shortcut.
      break;
    }
    if (CLOSERS.has(prev) && start >= 2 && SENTENCE_END.has(text[start - 2])) {
      break;
    }
    start--;
  }
  while (start < text.length && isSpace(text[start])) start++;
  let end = Math.max(start, Math.min(to, text.length));
  while (end < text.length) {
    const ch = text[end];
    end++;
    if (SENTENCE_END.has(ch)) {
      while (end < text.length && CLOSERS.has(text[end])) end++;
      break;
    }
  }
  while (end > start && isSpace(text[end - 1])) end--;
  return [start, end];
}

/**
 * Expand a span to its sentence(s) or whole paragraph(s). The
 * "selection" scope returns the span untouched.
 */
export function expandSelectionSpan(
  paragraphs: SelectionParagraph[],
  span: SelectionSpan,
  scope: SelectionScope,
): SelectionSpan {
  if (scope === "selection") return span;
  const first = paragraphs[span.paragraphIndex];
  const last = paragraphs[span.endParagraphIndex];
  if (!first || !last) return span;
  const startDisplay = span.startOffset - first.offsetBase;
  if (scope === "paragraph") {
    const built = buildSelectionSpan(
      paragraphs,
      { paragraphIndex: span.paragraphIndex, offset: 0 },
      {
        paragraphIndex: span.endParagraphIndex,
        offset: runeLen(last.text),
      },
    );
    return typeof built === "string" ? span : built;
  }
  // Sentence: widen the first paragraph back to its sentence start
  // and the last paragraph forward to its sentence end. For a
  // single-paragraph span both bounds come from the same text.
  const [sentenceStart] = sentenceBounds(
    first.text,
    startDisplay,
    startDisplay,
  );
  let sentenceEnd: number;
  if (span.endParagraphIndex === span.paragraphIndex) {
    const endDisplay = span.endOffset - first.offsetBase;
    [, sentenceEnd] = sentenceBounds(first.text, startDisplay, endDisplay);
  } else {
    const lastSegment = span.text.split("\n").pop() ?? "";
    [, sentenceEnd] = sentenceBounds(last.text, 0, runeLen(lastSegment));
  }
  const built = buildSelectionSpan(
    paragraphs,
    { paragraphIndex: span.paragraphIndex, offset: sentenceStart },
    { paragraphIndex: span.endParagraphIndex, offset: sentenceEnd },
  );
  return typeof built === "string" ? span : built;
}
