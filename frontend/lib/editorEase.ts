// frontend/lib/editorEase.ts — pure helpers that make reviewing
// and editing easier (Novelovia Studio / marketplace):
//
//   1. wordDiff            — original vs edited, LCS over tokens,
//                            with added/removed character ranges.
//   2. findCommonFixes     — dialogue punctuation, double spaces,
//                            sentence capitalization, as proposed
//                            suggestions (never auto-applied).
//   3. Personal dictionary — type + normalize/merge/add/remove +
//                            isKnownWord (+ unknown-word scan).
//   4. searchManuscript    — literal search across chapters.
//   5. reviewProgress      — reviewed/total as a percentage.
//   6. forecastEarnings    — revenue share + retainer scenarios.
//
// Everything is pure and DOM-free; the editor/marketplace UI owns
// rendering, persistence, and applying anything. Stored-body
// conventions follow the rest of lib/: one paragraph per non-blank
// line, bible tokens [[bible:ID|Name]], text-box lines
// (::chat:: {…} etc., lib/textBoxes.ts). Common-fix detection and
// the unknown-word scan never look inside bible tokens or text-box
// payloads (protected segments, lib/microHelpers.ts).
//
// Paragraph anchors: `paragraphIndex` counts non-blank lines
// (editor blocks). Note the reader may chunk very long lines into
// several rendered paragraphs (lib/formatChapter.tsx), so this
// index can differ from the reader paragraph-comment index for
// those lines — it is the right anchor for jumping in the editor.
//
// Unit tested in lib/editorEase.test.ts
// (`node --test lib/editorEase.test.ts`).

import { isTextBoxLine, parseTextBoxLine, textBoxPlainText } from "./textBoxes.ts";
import { protectedRanges } from "./microHelpers.ts";

/** Half-open character range [start, end). */
export interface EaseRange {
  start: number;
  end: number;
}

function clampNonNegative(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

// ---------------------------------------------------------------------------
// 1. Word diff — LCS over tokens.
//
// Tokens are words (internal apostrophes/hyphens kept), numbers,
// whitespace runs, bible tokens (atomic), and single punctuation
// characters, so concatenating token texts reproduces the input
// exactly. Common token prefix/suffix are trimmed before the DP,
// which keeps ordinary chapter edits (a changed sentence in a long
// chapter) exact and fast. If the remaining middle is still huge
// (wholesale rewrite), the result degrades to one removed + one
// added block with `exact: false` instead of allocating an
// unbounded DP table.
// ---------------------------------------------------------------------------

export interface DiffToken {
  text: string;
  start: number;
  end: number;
}

export type DiffSegmentKind = "equal" | "added" | "removed";

export interface DiffSegment {
  kind: DiffSegmentKind;
  /** Segment text (from the edited text for added/equal, original for removed). */
  text: string;
  /**
   * Range in the original text. For "added" this is the insertion
   * point (start === end). For "removed"/"equal" the real span.
   */
  originalRange: EaseRange;
  /**
   * Range in the edited text. For "removed" this is the point
   * where the text was deleted (start === end).
   */
  editedRange: EaseRange;
}

export interface WordDiff {
  segments: DiffSegment[];
  /** Convenience views: the added / removed segments only. */
  added: DiffSegment[];
  removed: DiffSegment[];
  stats: {
    originalWords: number;
    editedWords: number;
    addedWords: number;
    removedWords: number;
    unchangedWords: number;
    /** (added + removed) / max(original, edited) words, 0–100, 1 decimal. */
    changedPercent: number;
  };
  /** False when the coarse large-rewrite fallback was used. */
  exact: boolean;
}

const DIFF_TOKEN_RE =
  /\[\[bible:[^\]|]+\|(?:[^\]]|\](?!\]))*\]\]|\p{L}+(?:['’-]\p{L}+)*|\p{N}+(?:[.,]\p{N}+)?|\s+|./gsu;

/** Tokenize for diffing; token texts concatenate back to `text`. */
export function tokenizeForDiff(text: string): DiffToken[] {
  const tokens: DiffToken[] = [];
  for (const match of text.matchAll(DIFF_TOKEN_RE)) {
    tokens.push({
      text: match[0],
      start: match.index,
      end: match.index + match[0].length,
    });
  }
  return tokens;
}

function isWordToken(token: DiffToken): boolean {
  return /[\p{L}\p{N}]/u.test(token.text);
}

/** DP cell budget (~2000×2000 tokens) before the coarse fallback. */
const MAX_DIFF_CELLS = 4_000_000;

type DiffOp = { kind: DiffSegmentKind; token: DiffToken };

/**
 * Word-level diff of `original` vs `edited` via longest common
 * subsequence over tokens. Comparison is exact (case-sensitive);
 * whitespace changes show up as added/removed segments but do not
 * count in the word stats.
 */
export function wordDiff(original: string, edited: string): WordDiff {
  const a = tokenizeForDiff(original);
  const b = tokenizeForDiff(edited);

  // Trim common prefix/suffix tokens.
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix].text === b[prefix].text) {
    prefix++;
  }
  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix].text === b[b.length - 1 - suffix].text
  ) {
    suffix++;
  }
  const aMid = a.slice(prefix, a.length - suffix);
  const bMid = b.slice(prefix, b.length - suffix);

  const ops: DiffOp[] = [];
  for (let i = 0; i < prefix; i++) ops.push({ kind: "equal", token: a[i] });

  let exact = true;
  if (aMid.length === 0 || bMid.length === 0) {
    for (const token of aMid) ops.push({ kind: "removed", token });
    for (const token of bMid) ops.push({ kind: "added", token });
  } else if ((aMid.length + 1) * (bMid.length + 1) > MAX_DIFF_CELLS) {
    exact = false;
    for (const token of aMid) ops.push({ kind: "removed", token });
    for (const token of bMid) ops.push({ kind: "added", token });
  } else {
    // LCS lengths DP over the middle.
    const n = aMid.length;
    const m = bMid.length;
    const dp = new Uint32Array((n + 1) * (m + 1));
    const at = (i: number, j: number) => i * (m + 1) + j;
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[at(i, j)] =
          aMid[i].text === bMid[j].text
            ? dp[at(i + 1, j + 1)] + 1
            : Math.max(dp[at(i + 1, j)], dp[at(i, j + 1)]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (aMid[i].text === bMid[j].text) {
        ops.push({ kind: "equal", token: aMid[i] });
        i++;
        j++;
      } else if (dp[at(i + 1, j)] >= dp[at(i, j + 1)]) {
        ops.push({ kind: "removed", token: aMid[i] });
        i++;
      } else {
        ops.push({ kind: "added", token: bMid[j] });
        j++;
      }
    }
    while (i < n) ops.push({ kind: "removed", token: aMid[i++] });
    while (j < m) ops.push({ kind: "added", token: bMid[j++] });
  }

  for (let i = 0; i < suffix; i++) {
    ops.push({ kind: "equal", token: a[a.length - suffix + i] });
  }

  // Coalesce consecutive ops of one kind into segments, tracking
  // the cursor in both texts so insertion/deletion points are exact.
  // Equal tokens exist in both texts at possibly different offsets,
  // so their ranges are derived from the cursors, not token offsets.
  const segments: DiffSegment[] = [];
  let originalPos = 0;
  let editedPos = 0;
  for (const op of ops) {
    const len = op.token.text.length;
    const last = segments[segments.length - 1];
    if (last && last.kind === op.kind) {
      last.text += op.token.text;
      if (op.kind !== "added") last.originalRange.end += len;
      if (op.kind !== "removed") last.editedRange.end += len;
    } else {
      segments.push({
        kind: op.kind,
        text: op.token.text,
        originalRange: {
          start: originalPos,
          end: op.kind === "added" ? originalPos : originalPos + len,
        },
        editedRange: {
          start: editedPos,
          end: op.kind === "removed" ? editedPos : editedPos + len,
        },
      });
    }
    if (op.kind !== "added") originalPos += len;
    if (op.kind !== "removed") editedPos += len;
  }

  const countWords = (kind: DiffSegmentKind) =>
    ops.filter((op) => op.kind === kind && isWordToken(op.token)).length;
  const addedWords = countWords("added");
  const removedWords = countWords("removed");
  const unchangedWords = countWords("equal");
  const originalWords = a.filter(isWordToken).length;
  const editedWords = b.filter(isWordToken).length;
  const denom = Math.max(originalWords, editedWords);

  return {
    segments,
    added: segments.filter((s) => s.kind === "added"),
    removed: segments.filter((s) => s.kind === "removed"),
    stats: {
      originalWords,
      editedWords,
      addedWords,
      removedWords,
      unchangedWords,
      changedPercent: denom === 0 ? 0 : round1(((addedWords + removedWords) / denom) * 100),
    },
    exact,
  };
}

// ---------------------------------------------------------------------------
// 2. Common-fix finder — proposed suggestions, never auto-applied.
//
// Rules (all conservative; a missed fix beats a wrong one):
//   dialogue-punctuation
//     - missing comma before a closing quote when a dialogue tag
//       follows:            "Pergi" kata Raka  → "Pergi," kata Raka
//     - full stop instead of comma before a tag:
//                            "Pergi." kata Raka → "Pergi," kata Raka
//     - comma outside the closing quote before a tag:
//                            "Pergi", kata Raka → "Pergi," kata Raka
//     - space just inside an opening/closing quote is removed.
//     - missing space after a closing quote: "Pergi."Raka → …" Raka
//     A following dialogue tag (kata/ujar/said/asked/…, optionally
//     after dia/ia/he/she/they) is required for the comma rules, so
//     quoted terms ("aksara" berarti…) are left alone.
//   double-space
//     - 2+ spaces (or space/tab mixes) between visible characters
//       collapse to one. Leading indentation and trailing spaces
//       are left alone.
//   sentence-capitalization
//     - lowercase letter at a paragraph start, after . ! ?, or at a
//       dialogue opening (, : ; — then a quote) is uppercased.
//       Abbreviations (Dr., dll.), initials, decimals, and ellipsis
//       do not start a sentence; a lowercase dialogue tag after
//       ?"/!" is never capitalized.
//
// Bible tokens and text-box lines are skipped entirely.
// ---------------------------------------------------------------------------

export type CommonFixKind =
  | "dialogue-punctuation"
  | "double-space"
  | "sentence-capitalization";

export interface CommonFixSuggestion {
  /** Deterministic id: `${kind}:${paragraphIndex}:${paragraphOffset}`. */
  id: string;
  kind: CommonFixKind;
  /** 0-based index among non-blank lines (editor blocks). */
  paragraphIndex: number;
  /** Global character offset of `original` in the chapter body. */
  offset: number;
  /** Offset of `original` within its paragraph line. */
  paragraphOffset: number;
  /** The exact text at [offset, offset + original.length). */
  original: string;
  /** Proposed replacement for `original`. */
  replacement: string;
  /** Paragraph context around the fix, ellipsized, for display. */
  quoted: string;
  message: { id: string; en: string };
}

export interface CommonFixOptions {
  /** Which rules to run. Default: all three. */
  kinds?: readonly CommonFixKind[];
  /** Cap on returned suggestions (earliest first). Default: no cap. */
  maxSuggestions?: number;
}

const FIX_MESSAGES: Record<CommonFixKind, { id: string; en: string }> = {
  "dialogue-punctuation": {
    id: "Tanda baca dialog kurang tepat di sini.",
    en: "Dialogue punctuation looks off here.",
  },
  "double-space": {
    id: "Spasi ganda — jadikan satu spasi.",
    en: "Double space — collapse to a single space.",
  },
  "sentence-capitalization": {
    id: "Awal kalimat sebaiknya huruf kapital.",
    en: "Sentences should start with a capital letter.",
  },
};

const DIALOGUE_TAGS = [
  // Indonesian
  "kata", "katanya", "ujar", "ujarnya", "tanya", "tanyanya", "jawab",
  "jawabnya", "seru", "serunya", "bisik", "bisiknya", "gumam", "gumamnya",
  "sahut", "sahutnya", "tutur", "tuturnya", "ucap", "ucapnya", "sambung",
  "sambungnya", "lanjut", "lanjutnya", "tambah", "tambahnya", "pinta",
  "pintanya", "teriak", "teriaknya", "desis", "desisnya", "keluh",
  "keluhnya", "protes", "protesnya", "sela", "selanya",
  "berkata", "bertanya", "menjawab", "berujar", "berseru", "berbisik",
  "bergumam", "menyahut", "mengucapkan", "menyambung", "melanjutkan",
  "menambahkan", "berteriak", "mengeluh", "memprotes", "menyela",
  // English
  "said", "asked", "replied", "whispered", "shouted", "murmured",
  "answered", "cried", "exclaimed", "added", "continued", "muttered",
  "yelled", "sighed", "snapped", "begged", "pleaded", "called",
  "remarked", "observed", "declared", "insisted", "protested",
];

/** Lookahead source: optional pronoun + a dialogue tag word. */
const TAG_LOOKAHEAD = String.raw`(?=\s+(?:(?:dia|ia|he|she|they)\s+)?(?:${DIALOGUE_TAGS.join("|")})\b)`;

const ABBREVIATIONS = new Set([
  "dr", "mr", "mrs", "ms", "prof", "no", "jl", "st", "vs", "etc",
  "dll", "dsb", "dst", "sdr", "sdri", "yth", "hlm", "bab",
]);

interface ParagraphLine {
  text: string;
  /** Global offset of the line start. */
  start: number;
  /** Index among non-blank lines, or -1 for blank lines. */
  paragraphIndex: number;
}

function paragraphLines(body: string): ParagraphLine[] {
  const lines: ParagraphLine[] = [];
  let start = 0;
  let paragraphIndex = 0;
  for (const text of body.split("\n")) {
    const blank = text.trim().length === 0;
    lines.push({ text, start, paragraphIndex: blank ? -1 : paragraphIndex++ });
    start += text.length + 1;
  }
  return lines;
}

function quotedContext(line: string, offset: number, length: number): string {
  const from = Math.max(0, offset - 30);
  const to = Math.min(line.length, offset + length + 30);
  const slice = line.slice(from, to).trim();
  return `${from > 0 ? "…" : ""}${slice}${to < line.length ? "…" : ""}`;
}

/** For a straight quote at `index`, true when it closes a pair. */
function isClosingStraightQuote(line: string, index: number): boolean {
  let count = 0;
  for (let i = 0; i < index; i++) if (line[i] === '"') count++;
  return count % 2 === 1;
}

interface FixCandidate {
  kind: CommonFixKind;
  paragraphIndex: number;
  offset: number;
  paragraphOffset: number;
  original: string;
  replacement: string;
  quoted: string;
  /** Lower wins when candidates overlap. */
  priority: number;
}

/**
 * Scan a chapter body for common fixes and return proposed
 * suggestions sorted by offset, non-overlapping (when rules would
 * touch the same characters, dialogue punctuation wins over
 * capitalization wins over double-space). Nothing is modified;
 * apply chosen ones with applyCommonFixes.
 */
export function findCommonFixes(
  body: string,
  options: CommonFixOptions = {},
): CommonFixSuggestion[] {
  const kinds = new Set<CommonFixKind>(
    options.kinds ?? ["dialogue-punctuation", "double-space", "sentence-capitalization"],
  );
  const protectedSpans = protectedRanges(body);
  const overlapsProtected = (start: number, end: number) =>
    protectedSpans.some((r) => start < r.end && end > r.start);

  const candidates: FixCandidate[] = [];
  const push = (
    kind: CommonFixKind,
    line: ParagraphLine,
    paragraphOffset: number,
    original: string,
    replacement: string,
    priority: number,
  ) => {
    if (!original || original === replacement) return;
    const offset = line.start + paragraphOffset;
    if (overlapsProtected(offset, offset + original.length)) return;
    candidates.push({
      kind,
      paragraphIndex: line.paragraphIndex,
      offset,
      paragraphOffset,
      original,
      replacement,
      quoted: quotedContext(line.text, paragraphOffset, original.length),
      priority,
    });
  };

  for (const line of paragraphLines(body)) {
    if (line.paragraphIndex < 0 || isTextBoxLine(line.text)) continue;
    const text = line.text;

    if (kinds.has("dialogue-punctuation")) {
      // Comma outside the closing quote: "Pergi", kata …
      for (const m of text.matchAll(new RegExp(String.raw`(["”]),${TAG_LOOKAHEAD}`, "gu"))) {
        if (m[1] === '"' && !isClosingStraightQuote(text, m.index)) continue;
        push("dialogue-punctuation", line, m.index, m[0], `,${m[1]}`, 0);
      }
      // Full stop instead of comma before a tag: "Pergi." kata …
      for (const m of text.matchAll(new RegExp(String.raw`\.((?:["”]))${TAG_LOOKAHEAD}`, "gu"))) {
        if (m[1] === '"' && !isClosingStraightQuote(text, m.index + 1)) continue;
        push("dialogue-punctuation", line, m.index, m[0], `,${m[1]}`, 0);
      }
      // Missing comma before the closing quote: "Pergi" kata …
      for (const m of text.matchAll(new RegExp(String.raw`(?<=[\p{L}\p{N}])(["”])${TAG_LOOKAHEAD}`, "gu"))) {
        if (m[1] === '"' && !isClosingStraightQuote(text, m.index)) continue;
        push("dialogue-punctuation", line, m.index, m[0], `,${m[1]}`, 0);
      }
      // Space just inside an opening quote: " pergi"
      for (const m of text.matchAll(/(["“])[ \t]+(?=[\p{L}\p{N}])/gu)) {
        const isOpening =
          m[1] === "“" || !isClosingStraightQuote(text, m.index);
        if (!isOpening) continue;
        const before = text[m.index - 1] ?? "";
        if (before && !/[\s,:;—–(\[]/u.test(before)) continue;
        push("dialogue-punctuation", line, m.index, m[0], m[1], 0);
      }
      // Space just inside a closing quote: "pergi "
      for (const m of text.matchAll(/[ \t]+(["”])(?=[\s,.!?;:]|$)/gu)) {
        const quoteIndex = m.index + m[0].length - 1;
        const isClosing =
          m[1] === "”" || isClosingStraightQuote(text, quoteIndex);
        if (!isClosing) continue;
        const before = text[m.index - 1] ?? "";
        if (!/[\p{L}\p{N}.!?…,]/u.test(before)) continue;
        push("dialogue-punctuation", line, m.index, m[0], m[1], 0);
      }
      // Missing space after a closing quote: "Pergi."Raka …
      for (const m of text.matchAll(/(?<=[\p{L}\p{N}.!?…])(["”])(?=[\p{L}])/gu)) {
        if (m[1] === '"' && !isClosingStraightQuote(text, m.index)) continue;
        push("dialogue-punctuation", line, m.index, m[0], `${m[1]} `, 0);
      }
    }

    if (kinds.has("sentence-capitalization")) {
      const capAt = (index: number) => {
        const ch = text[index];
        if (!ch || !/\p{L}/u.test(ch)) return;
        if (ch === ch.toUpperCase() || ch !== ch.toLowerCase()) return;
        push("sentence-capitalization", line, index, ch, ch.toUpperCase(), 1);
      };
      // Paragraph start (skipping markup/opening quotes/brackets).
      let j = 0;
      while (j < text.length && /[ \t“‘"'(\[*_~>#]/u.test(text[j])) j++;
      capAt(j);
      // After terminal punctuation + space (+ optional opening quote).
      for (const m of text.matchAll(/([.!?])[ \t]+(["“‘']?)([\p{Ll}])/gu)) {
        const punctIndex = m.index;
        if (m[1] === ".") {
          if (text[punctIndex - 1] === "." || text[punctIndex + 1] === ".") continue;
          let wordStart = punctIndex;
          while (wordStart > 0 && /\p{L}/u.test(text[wordStart - 1])) wordStart--;
          const prevWord = text.slice(wordStart, punctIndex).toLowerCase();
          if (prevWord.length === 1 || ABBREVIATIONS.has(prevWord)) continue;
        }
        capAt(m.index + m[0].length - 1);
      }
      // Dialogue opening: , : ; — then a quote then lowercase.
      for (const m of text.matchAll(/[,;:—–][ \t]*(["“])([\p{Ll}])/gu)) {
        capAt(m.index + m[0].length - 1);
      }
    }

    if (kinds.has("double-space")) {
      for (const m of text.matchAll(/ {2,}|\t[ ]+|[ ]+\t+/g)) {
        const before = text[m.index - 1] ?? "";
        const after = text[m.index + m[0].length] ?? "";
        if (!before || !after) continue; // indentation / trailing
        if (/\s/u.test(before) || /\s/u.test(after)) continue;
        push("double-space", line, m.index, m[0], " ", 2);
      }
    }
  }

  candidates.sort(
    (x, y) => x.offset - y.offset || x.priority - y.priority || y.original.length - x.original.length,
  );
  const accepted: FixCandidate[] = [];
  let coveredUntil = -1;
  for (const candidate of candidates) {
    if (candidate.offset < coveredUntil) continue;
    // Exact duplicates (same spot from two patterns) collapse here too.
    accepted.push(candidate);
    coveredUntil = candidate.offset + candidate.original.length;
  }

  const limited =
    options.maxSuggestions === undefined
      ? accepted
      : accepted.slice(0, Math.max(0, Math.floor(options.maxSuggestions)));
  return limited.map((c) => ({
    id: `${c.kind}:${c.paragraphIndex}:${c.paragraphOffset}`,
    kind: c.kind,
    paragraphIndex: c.paragraphIndex,
    offset: c.offset,
    paragraphOffset: c.paragraphOffset,
    original: c.original,
    replacement: c.replacement,
    quoted: c.quoted,
    message: FIX_MESSAGES[c.kind],
  }));
}

export interface ApplyFixesResult {
  text: string;
  /** Ids actually applied, in body order. */
  applied: string[];
  /** Ids skipped because the text at their anchor no longer matches. */
  skipped: string[];
}

/**
 * Apply chosen suggestions to `body`, right to left so earlier
 * offsets stay valid. A suggestion whose `original` no longer sits
 * at its offset (stale anchor after other edits) is skipped, never
 * forced. Pure: returns the new body; persistence is the caller's.
 */
export function applyCommonFixes(
  body: string,
  suggestions: readonly CommonFixSuggestion[],
): ApplyFixesResult {
  const sorted = [...suggestions].sort((x, y) => y.offset - x.offset);
  let text = body;
  const applied: string[] = [];
  const skipped: string[] = [];
  for (const s of sorted) {
    if (text.slice(s.offset, s.offset + s.original.length) !== s.original) {
      skipped.push(s.id);
      continue;
    }
    text = text.slice(0, s.offset) + s.replacement + text.slice(s.offset + s.original.length);
    applied.push(s.id);
  }
  return { text, applied: applied.reverse(), skipped: skipped.reverse() };
}

// ---------------------------------------------------------------------------
// 3. Personal dictionary — words the author/editor has taught the
// spellchecker (names, invented terms). Stored normalized:
// lowercase, surrounding punctuation stripped, deduplicated,
// sorted. Dictionaries are treated as immutable; every helper
// returns a fresh object. `updatedAt` is caller-supplied (ISO
// string) so these functions stay deterministic.
// ---------------------------------------------------------------------------

export interface PersonalDictionary {
  version: 1;
  /** Normalized entries (lowercase), deduplicated and sorted. */
  words: string[];
  /** ISO timestamp of the last change, or null when unknown. */
  updatedAt: string | null;
}

export type DictionaryInput =
  | PersonalDictionary
  | readonly string[]
  | null
  | undefined;

function isWordList(input: DictionaryInput): input is readonly string[] {
  return Array.isArray(input);
}

/**
 * Normalize one entry, or null when it carries no letter.
 * Multi-word entries ("sinta dewi") are kept as phrases.
 */
export function normalizeDictionaryWord(word: string): string | null {
  const cleaned = word
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/^[^\p{L}\p{N}]+/u, "")
    .replace(/[^\p{L}\p{N}]+$/u, "");
  return /\p{L}/u.test(cleaned) ? cleaned : null;
}

function normalizeWordList(words: readonly string[]): string[] {
  const set = new Set<string>();
  for (const word of words) {
    const normalized = normalizeDictionaryWord(word);
    if (normalized) set.add(normalized);
  }
  return [...set].sort((x, y) => x.localeCompare(y));
}

export function createPersonalDictionary(
  words: readonly string[] = [],
  updatedAt: string | null = null,
): PersonalDictionary {
  return { version: 1, words: normalizeWordList(words), updatedAt };
}

/** Coerce parsed JSON / junk into a valid dictionary. */
export function normalizePersonalDictionary(input: unknown): PersonalDictionary {
  if (Array.isArray(input)) {
    return createPersonalDictionary(input.filter((w): w is string => typeof w === "string"));
  }
  if (input && typeof input === "object") {
    const raw = input as Record<string, unknown>;
    const words = Array.isArray(raw.words)
      ? raw.words.filter((w): w is string => typeof w === "string")
      : [];
    return createPersonalDictionary(
      words,
      typeof raw.updatedAt === "string" ? raw.updatedAt : null,
    );
  }
  return createPersonalDictionary();
}

/**
 * Union of any number of dictionaries / word lists. `updatedAt`
 * is the latest non-null timestamp among the inputs (ISO strings
 * compare lexicographically); pass an explicit one via
 * addDictionaryWords when the merge itself is the change.
 */
export function mergePersonalDictionaries(
  ...inputs: DictionaryInput[]
): PersonalDictionary {
  const words: string[] = [];
  let updatedAt: string | null = null;
  for (const input of inputs) {
    if (!input) continue;
    if (isWordList(input)) {
      words.push(...input);
    } else {
      words.push(...input.words);
      if (input.updatedAt && (!updatedAt || input.updatedAt > updatedAt)) {
        updatedAt = input.updatedAt;
      }
    }
  }
  return createPersonalDictionary(words, updatedAt);
}

export function addDictionaryWords(
  dictionary: DictionaryInput,
  words: readonly string[],
  updatedAt: string | null = null,
): PersonalDictionary {
  const merged = mergePersonalDictionaries(dictionary, words);
  return { ...merged, updatedAt: updatedAt ?? merged.updatedAt };
}

export function removeDictionaryWords(
  dictionary: DictionaryInput,
  words: readonly string[],
  updatedAt: string | null = null,
): PersonalDictionary {
  const base = mergePersonalDictionaries(dictionary);
  const drop = new Set(
    words
      .map(normalizeDictionaryWord)
      .filter((w): w is string => w !== null),
  );
  return {
    version: 1,
    words: base.words.filter((w) => !drop.has(w)),
    updatedAt: updatedAt ?? base.updatedAt,
  };
}

// Word-set cache keyed by the (immutable) dictionary/array object,
// so repeated isKnownWord calls in a spellcheck pass stay O(1).
const dictionarySetCache = new WeakMap<object, Set<string>>();

function dictionarySet(input: DictionaryInput): Set<string> {
  if (!input) return new Set();
  const cached = dictionarySetCache.get(input);
  if (cached) return cached;
  const words = isWordList(input) ? normalizeWordList(input) : input.words;
  const set = new Set(words);
  dictionarySetCache.set(input, set);
  return set;
}

export interface IsKnownWordOptions {
  /** Extra vocabulary (e.g. a base wordlist) that also counts as known. */
  knownWords?: Iterable<string>;
  /**
   * Treat a trailing possessive ("Raka's" / "Raka’s") as the base
   * word. Default true. Indonesian clitics (-nya/-ku/-mu) are NOT
   * stripped — too many false positives.
   */
  stripPossessive?: boolean;
}

/**
 * True when `word` is in the personal dictionary (case-insensitive,
 * surrounding punctuation ignored). A hyphenated word counts as
 * known when the whole form is listed or every part is.
 */
export function isKnownWord(
  dictionary: DictionaryInput,
  word: string,
  options: IsKnownWordOptions = {},
): boolean {
  const normalized = normalizeDictionaryWord(word);
  if (!normalized) return false;
  const set = dictionarySet(dictionary);
  const extra = options.knownWords
    ? new Set(
        [...options.knownWords]
          .map(normalizeDictionaryWord)
          .filter((w): w is string => w !== null),
      )
    : null;
  const has = (w: string) => set.has(w) || (extra?.has(w) ?? false);

  if (has(normalized)) return true;
  let candidate = normalized;
  if (options.stripPossessive !== false) {
    candidate = candidate.replace(/['’]s$/u, "");
    if (candidate !== normalized && has(candidate)) return true;
  }
  if (candidate.includes("-")) {
    const parts = candidate.split("-").filter(Boolean);
    if (parts.length > 1 && parts.every(has)) return true;
  }
  return false;
}

export interface UnknownWord {
  /** First-seen form as written. */
  word: string;
  normalized: string;
  count: number;
  /** Global offset / paragraph of the first occurrence. */
  offset: number;
  paragraphIndex: number;
}

export interface UnknownWordOptions {
  /** Ignore words shorter than this. Default 3. */
  minLength?: number;
  /** Cap on distinct unknown words returned. Default: no cap. */
  maxWords?: number;
}

/**
 * Words in `body` known to neither the personal dictionary nor the
 * supplied base vocabulary (`knownWords` — without one, everything
 * is "unknown", so callers must pass their wordlist). Bible tokens
 * and text-box payloads are skipped; all-caps acronyms are ignored.
 * Sorted by count descending, then alphabetically.
 */
export function findUnknownWords(
  body: string,
  dictionary: DictionaryInput,
  knownWords: Iterable<string>,
  options: UnknownWordOptions = {},
): UnknownWord[] {
  const minLength = options.minLength ?? 3;
  const known = [...knownWords];
  const protectedSpans = protectedRanges(body);
  const byNormalized = new Map<string, UnknownWord>();

  for (const line of paragraphLines(body)) {
    if (line.paragraphIndex < 0 || isTextBoxLine(line.text)) continue;
    for (const m of line.text.matchAll(/\p{L}[\p{L}'’-]*/gu)) {
      const raw = m[0].replace(/['’-]+$/u, "");
      if (raw.length < minLength) continue;
      if (raw === raw.toUpperCase() && raw !== raw.toLowerCase()) continue; // acronym
      const offset = line.start + m.index;
      if (protectedSpans.some((r) => offset < r.end && offset + raw.length > r.start)) {
        continue;
      }
      if (isKnownWord(dictionary, raw, { knownWords: known })) continue;
      const normalized = normalizeDictionaryWord(raw);
      if (!normalized) continue;
      const existing = byNormalized.get(normalized);
      if (existing) {
        existing.count++;
      } else {
        byNormalized.set(normalized, {
          word: raw,
          normalized,
          count: 1,
          offset,
          paragraphIndex: line.paragraphIndex,
        });
      }
    }
  }

  const sorted = [...byNormalized.values()].sort(
    (x, y) => y.count - x.count || x.normalized.localeCompare(y.normalized),
  );
  return options.maxWords === undefined
    ? sorted
    : sorted.slice(0, Math.max(0, Math.floor(options.maxWords)));
}

// ---------------------------------------------------------------------------
// 4. Manuscript search — literal text across chapters.
//
// Search runs over the *visible* paragraph text: bible tokens count
// as their display name and text-box lines as their plain text, so
// authors find what they see, not JSON keys or token syntax.
// `paragraphOffset` is the match position in that visible text;
// `offset` is the position in the stored body — exact for ordinary
// prose, and the start of the bible token / text-box line when the
// match is inside one (the jump target the editor can highlight).
// Chapter titles are not searched.
// ---------------------------------------------------------------------------

export interface ManuscriptChapter {
  id: string;
  title?: string;
  /** Display number; `chapterNumber` is accepted as an alias. */
  number?: number;
  chapterNumber?: number;
  body: string;
}

export interface ManuscriptSearchHit {
  chapterId: string;
  /** Index of the chapter in the input array. */
  chapterIndex: number;
  chapterTitle: string | null;
  chapterNumber: number | null;
  paragraphIndex: number;
  /** Stored-body offset (see header note for bible/text-box matches). */
  offset: number;
  /** Match offset within the visible paragraph text. */
  paragraphOffset: number;
  /** The matched text as written. */
  match: string;
  /** Visible context around the match, ellipsized, whitespace collapsed. */
  snippet: string;
  inTextBox: boolean;
}

export interface ManuscriptSearchResult {
  hits: ManuscriptSearchHit[];
  /** Total matches found, including any beyond `limit`. */
  total: number;
  truncated: boolean;
}

export interface ManuscriptSearchOptions {
  caseSensitive?: boolean;
  wholeWord?: boolean;
  /** Max hits returned (total still counts everything). Default 200. */
  limit?: number;
  /** Context characters kept on each side of the match. Default 40. */
  contextChars?: number;
}

const BIBLE_TOKEN_RE = /\[\[bible:[^\]|]+\|((?:[^\]]|\](?!\]))*)\]\]/g;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Visible text of one stored line plus a map from visible index to
 * stored line offset. Bible-token name characters map to the token
 * start; ordinary characters map to themselves.
 */
function visibleLine(line: string): { visible: string; map: number[] } {
  let visible = "";
  const map: number[] = [];
  let cursor = 0;
  for (const m of line.matchAll(BIBLE_TOKEN_RE)) {
    for (let i = cursor; i < m.index; i++) {
      visible += line[i];
      map.push(i);
    }
    for (const ch of m[1]) {
      visible += ch;
      map.push(m.index);
    }
    cursor = m.index + m[0].length;
  }
  for (let i = cursor; i < line.length; i++) {
    visible += line[i];
    map.push(i);
  }
  return { visible, map };
}

export function searchManuscript(
  chapters: readonly ManuscriptChapter[],
  query: string,
  options: ManuscriptSearchOptions = {},
): ManuscriptSearchResult {
  const needle = query.trim();
  if (!needle) return { hits: [], total: 0, truncated: false };
  const limit = options.limit ?? 200;
  const context = Math.max(0, Math.floor(options.contextChars ?? 40));
  const pattern = options.wholeWord
    ? `(?<![\\p{L}\\p{N}_])${escapeRegExp(needle)}(?![\\p{L}\\p{N}_])`
    : escapeRegExp(needle);
  const regex = new RegExp(pattern, options.caseSensitive ? "gu" : "giu");

  const hits: ManuscriptSearchHit[] = [];
  let total = 0;

  chapters.forEach((chapter, chapterIndex) => {
    const body = typeof chapter.body === "string" ? chapter.body : "";
    for (const line of paragraphLines(body)) {
      if (line.paragraphIndex < 0) continue;
      let visible: string;
      let map: number[] | null;
      let inTextBox = false;
      if (isTextBoxLine(line.text)) {
        const box = parseTextBoxLine(line.text);
        if (!box) continue;
        visible = textBoxPlainText(box);
        map = null;
        inTextBox = true;
      } else {
        ({ visible, map } = visibleLine(line.text));
      }
      for (const m of visible.matchAll(regex)) {
        total++;
        if (hits.length >= limit) continue;
        const from = Math.max(0, m.index - context);
        const to = Math.min(visible.length, m.index + m[0].length + context);
        const snippet =
          `${from > 0 ? "…" : ""}` +
          visible.slice(from, to).replace(/\s+/g, " ").trim() +
          `${to < visible.length ? "…" : ""}`;
        hits.push({
          chapterId: chapter.id,
          chapterIndex,
          chapterTitle: chapter.title ?? null,
          chapterNumber: chapter.number ?? chapter.chapterNumber ?? null,
          paragraphIndex: line.paragraphIndex,
          offset: line.start + (map ? (map[m.index] ?? 0) : 0),
          paragraphOffset: m.index,
          match: m[0],
          snippet,
          inTextBox,
        });
      }
    }
  });

  return { hits, total, truncated: total > hits.length };
}

// ---------------------------------------------------------------------------
// 5. Review progress.
// ---------------------------------------------------------------------------

export interface ReviewProgress {
  total: number;
  reviewed: number;
  remaining: number;
  /** 0–100, one decimal. 0/0 counts as 100 (nothing left to review). */
  percent: number;
  /** 0–1 fraction; 0/0 is 1. */
  fraction: number;
  complete: boolean;
}

export function reviewProgress(input: {
  total: number;
  reviewed: number;
}): ReviewProgress {
  const total = clampNonNegative(input.total);
  const reviewed = Math.min(clampNonNegative(input.reviewed), total);
  const fraction = total === 0 ? 0 : reviewed / total;
  return {
    total,
    reviewed,
    remaining: total - reviewed,
    percent: round1(fraction * 100),
    fraction,
    complete: total > 0 && reviewed >= total,
  };
}

/** Statuses that count as reviewed (case-insensitive). */
export const REVIEWED_STATUSES: readonly string[] = [
  "reviewed",
  "accepted",
  "rejected",
  "resolved",
  "done",
  "approved",
  "completed",
];

export interface ReviewItem {
  done?: boolean;
  status?: string;
  /** Weight, e.g. chapter word count. Default 1. */
  weight?: number;
}

/**
 * Progress over items (suggestions, chapters, …), optionally
 * weighted. An item counts as reviewed when `done` is true or its
 * status is in REVIEWED_STATUSES.
 */
export function reviewProgressFromItems(
  items: readonly ReviewItem[],
): ReviewProgress {
  const doneStatuses = new Set(REVIEWED_STATUSES);
  let total = 0;
  let reviewed = 0;
  for (const item of items) {
    const weight = item.weight === undefined ? 1 : clampNonNegative(item.weight);
    total += weight;
    const done =
      item.done === true ||
      (item.status !== undefined && doneStatuses.has(item.status.toLowerCase()));
    if (done) reviewed += weight;
  }
  return reviewProgress({ total, reviewed });
}

export function reviewProgressFromStatuses(
  statuses: readonly string[],
): ReviewProgress {
  return reviewProgressFromItems(statuses.map((status) => ({ status })));
}

// ---------------------------------------------------------------------------
// 6. Earnings forecast from contract terms.
//
//   shareCoins = revenueSharePercent% × projectedUnlocks
//                × unlockPriceCoins   (× (1 − platformFeePercent%)
//                when a fee is deducted before the split)
//   retainerCoins = retainerCoinsPerMonth × retainerMonths
//   totalCoins = shareCoins + retainerCoins + fixedCoins
//
// Assumption: by default the share percent applies to the gross
// unlock price, matching Novelovia splits that already include the
// platform's cut (e.g. 65/20/5/10). Pass platformFeePercent only
// for contracts whose share is defined on the net amount.
// Coin amounts are rounded to whole coins (the ledger is integer);
// this is a projection, not a payout calculation.
// ---------------------------------------------------------------------------

export type ForecastScenarioName = "low" | "base" | "high";

export interface ForecastScenario {
  projectedUnlocks: number;
  /** Unlock revenue before any split: unlocks × price. */
  grossCoins: number;
  /** This party's revenue-share cut, whole coins. */
  shareCoins: number;
  retainerCoins: number;
  fixedCoins: number;
  totalCoins: number;
  /** totalCoins / months, one decimal; null when months is 0/unknown. */
  monthlyAverageCoins: number | null;
}

export interface EarningsForecast {
  scenarios: Record<ForecastScenarioName, ForecastScenario>;
  /** Normalized inputs actually used, for display next to the numbers. */
  assumptions: {
    revenueSharePercent: number;
    unlockPriceCoins: number;
    platformFeePercent: number;
    retainerCoinsPerMonth: number;
    retainerMonths: number;
    fixedCoins: number;
  };
}

export interface EarningsForecastInput {
  /** This party's cut, 0–100 (clamped). Null/omitted = no share. */
  revenueSharePercent?: number | null;
  /** Coins a reader pays to unlock one chapter. */
  unlockPriceCoins: number;
  /**
   * Projected unlocks over the forecast period: either explicit
   * low/base/high numbers (sorted ascending before use), or one
   * base number expanded by scenarioMultipliers.
   */
  projectedUnlocks:
    | number
    | { low: number; base: number; high: number };
  /** For a single-number projection. Defaults: low 0.5×, high 2×. */
  scenarioMultipliers?: { low?: number; high?: number };
  retainerCoinsPerMonth?: number | null;
  /** Months the retainer runs. `months` is accepted as an alias. */
  retainerMonths?: number;
  months?: number;
  /** Fee deducted before the split, 0–100. Default 0 (see header). */
  platformFeePercent?: number;
  /** One-off/direct payment included in every scenario, e.g. escrow. */
  fixedCoins?: number;
}

function clampPercent(value: number | null | undefined): number {
  if (value === null || value === undefined || !Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

export function forecastEarnings(input: EarningsForecastInput): EarningsForecast {
  const revenueSharePercent = clampPercent(input.revenueSharePercent);
  const unlockPriceCoins = clampNonNegative(input.unlockPriceCoins);
  const platformFeePercent = clampPercent(input.platformFeePercent);
  const retainerCoinsPerMonth = clampNonNegative(input.retainerCoinsPerMonth ?? 0);
  const retainerMonths = Math.floor(
    clampNonNegative(input.retainerMonths ?? input.months ?? 0),
  );
  const fixedCoins = Math.round(clampNonNegative(input.fixedCoins ?? 0));
  const retainerCoins = Math.round(retainerCoinsPerMonth * retainerMonths);

  let unlocks: Record<ForecastScenarioName, number>;
  if (typeof input.projectedUnlocks === "number") {
    const base = clampNonNegative(input.projectedUnlocks);
    const lowMult = clampNonNegative(input.scenarioMultipliers?.low ?? 0.5);
    const highMult = clampNonNegative(input.scenarioMultipliers?.high ?? 2);
    unlocks = {
      low: Math.round(base * lowMult),
      base: Math.round(base),
      high: Math.round(base * highMult),
    };
  } else {
    const sorted = [
      clampNonNegative(input.projectedUnlocks.low),
      clampNonNegative(input.projectedUnlocks.base),
      clampNonNegative(input.projectedUnlocks.high),
    ].sort((x, y) => x - y);
    unlocks = {
      low: Math.round(sorted[0]),
      base: Math.round(sorted[1]),
      high: Math.round(sorted[2]),
    };
  }

  const scenario = (projectedUnlocks: number): ForecastScenario => {
    const grossCoins = Math.round(projectedUnlocks * unlockPriceCoins);
    const shareCoins = Math.round(
      grossCoins *
        (1 - platformFeePercent / 100) *
        (revenueSharePercent / 100),
    );
    const totalCoins = shareCoins + retainerCoins + fixedCoins;
    return {
      projectedUnlocks,
      grossCoins,
      shareCoins,
      retainerCoins,
      fixedCoins,
      totalCoins,
      monthlyAverageCoins:
        retainerMonths > 0 ? round1(totalCoins / retainerMonths) : null,
    };
  };

  return {
    scenarios: {
      low: scenario(unlocks.low),
      base: scenario(unlocks.base),
      high: scenario(unlocks.high),
    },
    assumptions: {
      revenueSharePercent,
      unlockPriceCoins,
      platformFeePercent,
      retainerCoinsPerMonth,
      retainerMonths,
      fixedCoins,
    },
  };
}
