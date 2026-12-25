// frontend/lib/microHelpers.ts — writing micro-helpers for the
// AKSPEN RUSA editor: small autocorrect-style transforms, gentle
// writing hints (repeated words, over-long paragraphs/sentences,
// filler words), character-name autocomplete, and quick-insert
// templates. Pure functions only — the editor component owns the
// DOM, selection, and settings persistence, and wires these in.
//
// Wiring sketch (WriteEditorClient):
//   onInput: const fixed = applyMicroHelpers(text, caret, settings);
//            if (fixed) replace block text + restore caret.
//   hints:   const hints = detectWritingHints(text, lang);
//   names:   const names = suggestCharacterNamesAtCaret(text, caret, tokoh);
//   insert:  applyCharacterSuggestion / applyQuickTemplate.
//
// All transforms act at the caret (the spot just typed), never
// rewrite the whole chapter, and never touch protected segments:
// bible tokens [[bible:ID|Name]] and text-box payload lines
// (::chat:: {…} etc., lib/textBoxes.ts). Each transform is
// individually toggleable via MicroHelperSettings.
//
// Unit tested in lib/microHelpers.test.ts
// (`node --test lib/microHelpers.test.ts`).

import { isTextBoxLine } from "./textBoxes.ts";

export {
  lookupSynonyms,
  synonymsFor,
  thesaurusHeadwords,
  type ThesaurusLang,
  type ThesaurusResult,
} from "./thesaurus.ts";

export type MicroLang = "id" | "en";

/** Half-open character range [start, end) in the stored text. */
export interface TextRange {
  start: number;
  end: number;
}

/** A transform outcome: new text plus where the caret lands. */
export interface TransformResult {
  text: string;
  caret: number;
}

// ---------------------------------------------------------------------------
// Settings — one toggle per transform, all on by default.
// ---------------------------------------------------------------------------

export interface MicroHelperSettings {
  /** Capitalize the first letter of a sentence ("halo. dunia" → "Dunia"). */
  autoCapitalize: boolean;
  /** Remove spaces before punctuation ("halo ," → "halo,"). */
  spaceBeforePunctuation: boolean;
  /** Collapse 2+ spaces into one (not leading indentation). */
  collapseDoubleSpaces: boolean;
  /** "--" → em dash "—". */
  emDash: boolean;
  /** "..." → ellipsis "…". */
  ellipsis: boolean;
}

export const DEFAULT_MICRO_HELPERS: MicroHelperSettings = {
  autoCapitalize: true,
  spaceBeforePunctuation: true,
  collapseDoubleSpaces: true,
  emDash: true,
  ellipsis: true,
};

/** Coerce parsed JSON / a partial patch into valid settings. */
export function normalizeMicroHelperSettings(input: unknown): MicroHelperSettings {
  const raw =
    input && typeof input === "object" && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {};
  const bool = (key: keyof MicroHelperSettings): boolean =>
    typeof raw[key] === "boolean" ? (raw[key] as boolean) : DEFAULT_MICRO_HELPERS[key];
  return {
    autoCapitalize: bool("autoCapitalize"),
    spaceBeforePunctuation: bool("spaceBeforePunctuation"),
    collapseDoubleSpaces: bool("collapseDoubleSpaces"),
    emDash: bool("emDash"),
    ellipsis: bool("ellipsis"),
  };
}

// ---------------------------------------------------------------------------
// Protected segments — bible tokens and text-box payload lines.
// Transforms and detection must never rewrite inside these: a token
// name is data, and a box line is JSON.
// ---------------------------------------------------------------------------

const BIBLE_TOKEN_RE = /\[\[bible:[^\]|]+\|(?:[^\]]|\](?!\]))*\]\]/g;

/** All protected ranges in `text`, sorted by start. */
export function protectedRanges(text: string): TextRange[] {
  const ranges: TextRange[] = [];
  // Whole text-box lines (marker + JSON payload).
  let lineStart = 0;
  for (const line of text.split("\n")) {
    if (isTextBoxLine(line)) {
      ranges.push({ start: lineStart, end: lineStart + line.length });
    }
    lineStart += line.length + 1;
  }
  // Bible tokens anywhere else (tokens inside a box line are
  // already covered by the line range; duplicates are harmless).
  for (const match of text.matchAll(BIBLE_TOKEN_RE)) {
    ranges.push({ start: match.index, end: match.index + match[0].length });
  }
  return ranges.sort((a, b) => a.start - b.start);
}

/**
 * True when [start, end) overlaps a protected segment. With no
 * `end`, checks the single caret position `start` (a caret strictly
 * inside a token counts; touching its edges does not).
 */
export function isProtectedSegment(text: string, start: number, end?: number): boolean {
  const rangeEnd = end ?? start;
  return protectedRanges(text).some((r) =>
    end === undefined
      ? start > r.start && start < r.end
      : start < r.end && rangeEnd > r.start,
  );
}

function overlapsProtected(text: string, start: number, end: number): boolean {
  return protectedRanges(text).some((r) => start < r.end && end > r.start);
}

function clampCaret(text: string, caret: number): number {
  return Math.max(0, Math.min(caret, text.length));
}

// ---------------------------------------------------------------------------
// Transforms — each takes (text, caret, settings?) and returns
// { text, caret } or null when nothing applies (including when its
// toggle is off). They only look at the characters just before the
// caret, i.e. what the author just typed.
// ---------------------------------------------------------------------------

const ABBREVIATIONS = new Set([
  "dr", "mr", "mrs", "ms", "prof", "no", "jl", "st", "vs", "etc",
  "dll", "dsb", "dst", "sdr", "sdri", "yth", "hlm", "bab",
]);

/**
 * Capitalize the first letter of the sentence the caret is in —
 * paragraph start, after ". ! ?", or at a dialogue opening
 * (Raka berkata, "pergi…"). Works even when the caret has moved
 * past the first word. Ellipsis does not start a sentence
 * ("tunggu… lalu" stays lowercase), and neither do known
 * abbreviations ("Dr. smith") or decimals.
 */
export function autoCapitalizeSentenceStart(
  text: string,
  caret: number,
  settings: MicroHelperSettings = DEFAULT_MICRO_HELPERS,
): TransformResult | null {
  if (!settings.autoCapitalize) return null;
  caret = clampCaret(text, caret);

  // Find the start of the current sentence by scanning back.
  let boundary = 0;
  for (let i = caret - 1; i >= 0; i--) {
    const ch = text[i];
    if (ch === "\n") {
      boundary = i + 1;
      break;
    }
    if (ch === "“" || ch === "‘" || ch === '"' || ch === "'") {
      // Dialogue opening after , : ; — starts a spoken sentence.
      let prev = i - 1;
      while (prev >= 0 && (text[prev] === " " || text[prev] === "\t")) prev--;
      if (prev >= 0 && /[,:;—–-]/u.test(text[prev])) {
        boundary = i + 1;
        break;
      }
      continue;
    }
    if (/[.!?]/u.test(ch)) {
      if (ch === "." && (text[i - 1] === "." || text[i + 1] === ".")) continue;
      if (ch === "." && /\d/.test(text[i - 1] ?? "") && /\d/.test(text[i + 1] ?? "")) continue;
      let prevStart = i;
      while (prevStart > 0 && /\p{L}/u.test(text[prevStart - 1])) prevStart--;
      const prevWord = text.slice(prevStart, i).toLowerCase();
      if (prevWord && ABBREVIATIONS.has(prevWord)) continue;
      boundary = i + 1;
      break;
    }
  }

  // Skip spaces, opening quotes/brackets, and block/inline markup
  // ("# judul", "> halo", "*halo*") to the first real character.
  let j = boundary;
  while (j < caret && /[ \t“‘"'(\[*_~>#]/u.test(text[j])) j++;
  if (j >= caret) return null;
  const first = text[j];
  if (!/\p{L}/u.test(first)) return null;
  if (first !== first.toLowerCase() || first === first.toUpperCase()) return null;
  if (overlapsProtected(text, j, j + 1)) return null;
  return {
    text: text.slice(0, j) + first.toUpperCase() + text.slice(j + 1),
    caret,
  };
}

/**
 * "halo ," → "halo," when the caret sits right after the
 * punctuation. Ellipsis is excluded on purpose: "halo …" keeps
 * the author's spacing.
 */
export function removeSpaceBeforePunctuation(
  text: string,
  caret: number,
  settings: MicroHelperSettings = DEFAULT_MICRO_HELPERS,
): TransformResult | null {
  if (!settings.spaceBeforePunctuation) return null;
  caret = clampCaret(text, caret);
  if (caret === 0 || !/[,.!?;:%\)\]}”’]/u.test(text[caret - 1])) return null;
  let spaceStart = caret - 1;
  while (spaceStart > 0 && (text[spaceStart - 1] === " " || text[spaceStart - 1] === "\t")) {
    spaceStart--;
  }
  if (spaceStart === caret - 1) return null; // no space to remove
  if (overlapsProtected(text, spaceStart, caret)) return null;
  const removed = caret - 1 - spaceStart;
  return {
    text: text.slice(0, spaceStart) + text.slice(caret - 1),
    caret: caret - removed,
  };
}

/**
 * Collapse 2+ spaces immediately before the caret into one.
 * Leading spaces at a line start (indentation) are preserved.
 */
export function collapseDoubleSpaces(
  text: string,
  caret: number,
  settings: MicroHelperSettings = DEFAULT_MICRO_HELPERS,
): TransformResult | null {
  if (!settings.collapseDoubleSpaces) return null;
  caret = clampCaret(text, caret);
  let spaceStart = caret;
  while (spaceStart > 0 && text[spaceStart - 1] === " ") spaceStart--;
  const count = caret - spaceStart;
  if (count < 2) return null;
  if (spaceStart === 0 || text[spaceStart - 1] === "\n") return null;
  if (overlapsProtected(text, spaceStart, caret)) return null;
  return {
    text: text.slice(0, spaceStart) + " " + text.slice(caret),
    caret: spaceStart + 1,
  };
}

/**
 * "--" just typed → "—". An optional single trailing space is
 * preserved ("-- " → "— ") so wiring on the space key also works.
 * "---" (scene-break-ish) is left alone.
 */
export function emDashTransform(
  text: string,
  caret: number,
  settings: MicroHelperSettings = DEFAULT_MICRO_HELPERS,
): TransformResult | null {
  if (!settings.emDash) return null;
  caret = clampCaret(text, caret);
  const end = text[caret - 1] === " " ? caret - 1 : caret;
  if (end < 2 || text.slice(end - 2, end) !== "--") return null;
  if (text[end - 3] === "-" || text[end] === "-") return null;
  if (overlapsProtected(text, end - 2, caret)) return null;
  return {
    text: text.slice(0, end - 2) + "—" + text.slice(end),
    caret: caret - 1,
  };
}

/**
 * "..." just typed → "…", optional trailing space preserved.
 * "...." (ellipsis + full stop) is left for the author.
 */
export function ellipsisTransform(
  text: string,
  caret: number,
  settings: MicroHelperSettings = DEFAULT_MICRO_HELPERS,
): TransformResult | null {
  if (!settings.ellipsis) return null;
  caret = clampCaret(text, caret);
  const end = text[caret - 1] === " " ? caret - 1 : caret;
  if (end < 3 || text.slice(end - 3, end) !== "...") return null;
  if (text[end - 4] === "." || text[end] === ".") return null;
  if (overlapsProtected(text, end - 3, caret)) return null;
  return {
    text: text.slice(0, end - 3) + "…" + text.slice(end),
    caret: caret - 2,
  };
}

/**
 * Run every enabled transform once, in a safe order (ellipsis and
 * em dash first so their characters are final, spacing next,
 * capitalization last). Returns null when nothing changed, so the
 * editor can skip touching the DOM/history on ordinary keystrokes.
 * Idempotent: applying it to its own output returns null.
 */
export function applyMicroHelpers(
  text: string,
  caret: number,
  settings: MicroHelperSettings = DEFAULT_MICRO_HELPERS,
): TransformResult | null {
  const steps = [
    ellipsisTransform,
    emDashTransform,
    removeSpaceBeforePunctuation,
    collapseDoubleSpaces,
    autoCapitalizeSentenceStart,
  ];
  let current: TransformResult = { text, caret: clampCaret(text, caret) };
  let changed = false;
  for (const step of steps) {
    const next = step(current.text, current.caret, settings);
    if (next) {
      current = next;
      changed = true;
    }
  }
  return changed ? current : null;
}

// ---------------------------------------------------------------------------
// Detection — gentle hints, never auto-fixes. Ranges are exact
// [start, end) offsets into the stored text so the editor can
// underline / jump to them. Protected segments are skipped.
// ---------------------------------------------------------------------------

export interface RepeatedWord {
  /** Lowercased repeated word. */
  word: string;
  first: TextRange;
  second: TextRange;
}

const WORD_RE = /\p{L}[\p{L}'’-]*/gu;

interface WordToken {
  word: string;
  start: number;
  end: number;
}

function wordTokens(text: string): WordToken[] {
  const ranges = protectedRanges(text);
  const tokens: WordToken[] = [];
  for (const match of text.matchAll(WORD_RE)) {
    const start = match.index;
    const end = start + match[0].length;
    if (ranges.some((r) => start < r.end && end > r.start)) continue;
    tokens.push({ word: match[0], start, end });
  }
  return tokens;
}

/**
 * Adjacent repeated words ("yang yang", "the the"), case-
 * insensitive, separated by whitespace only — punctuation between
 * ("Pergi. Pergi lagi") is a new sentence, not a typo. Hyphenated
 * reduplication ("benar-benar") is one token and never flagged.
 */
export function findRepeatedWords(text: string): RepeatedWord[] {
  const tokens = wordTokens(text);
  const found: RepeatedWord[] = [];
  for (let i = 1; i < tokens.length; i++) {
    const prev = tokens[i - 1];
    const curr = tokens[i];
    if (prev.word.toLowerCase() !== curr.word.toLowerCase()) continue;
    if (!/^\s+$/.test(text.slice(prev.end, curr.start))) continue;
    found.push({
      word: curr.word.toLowerCase(),
      first: { start: prev.start, end: prev.end },
      second: { start: curr.start, end: curr.end },
    });
  }
  return found;
}

export interface LengthThresholds {
  /** Paragraph longer than this many words is hinted. Default 180. */
  paragraphWords: number;
  /** Sentence longer than this many words is hinted. Default 40. */
  sentenceWords: number;
}

export const DEFAULT_LENGTH_THRESHOLDS: LengthThresholds = {
  paragraphWords: 180,
  sentenceWords: 40,
};

export interface LongParagraphHint {
  range: TextRange;
  wordCount: number;
  charCount: number;
}

export interface LongSentenceHint {
  range: TextRange;
  wordCount: number;
  charCount: number;
}

function countWords(segment: string): number {
  return segment.match(WORD_RE)?.length ?? 0;
}

/**
 * Paragraphs (one stored line each) over the word threshold.
 * Text-box lines and the "***" divider are not paragraphs.
 */
export function findLongParagraphs(
  text: string,
  thresholds: LengthThresholds = DEFAULT_LENGTH_THRESHOLDS,
): LongParagraphHint[] {
  const hints: LongParagraphHint[] = [];
  let lineStart = 0;
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (trimmed && trimmed !== "***" && !isTextBoxLine(line)) {
      const wordCount = countWords(line);
      if (wordCount > thresholds.paragraphWords) {
        const lead = line.length - line.trimStart().length;
        hints.push({
          range: { start: lineStart + lead, end: lineStart + lead + trimmed.length },
          wordCount,
          charCount: trimmed.length,
        });
      }
    }
    lineStart += line.length + 1;
  }
  return hints;
}

const SENTENCE_RE = /[^.!?…\n]+(?:[.!?…]+["”’)\]]*)?/g;

/**
 * Sentences over the word threshold. Heuristic splitter (terminal
 * punctuation + closing quotes); abbreviations may split early,
 * which only ever *under*-reports — acceptable for a hint.
 * Bible tokens count as their visible name, roughly one word.
 */
export function findLongSentences(
  text: string,
  thresholds: LengthThresholds = DEFAULT_LENGTH_THRESHOLDS,
): LongSentenceHint[] {
  const hints: LongSentenceHint[] = [];
  let lineStart = 0;
  for (const line of text.split("\n")) {
    if (line.trim() && line.trim() !== "***" && !isTextBoxLine(line)) {
      for (const match of line.matchAll(SENTENCE_RE)) {
        const raw = match[0];
        const trimmed = raw.trim();
        if (!trimmed) continue;
        const visible = trimmed.replace(/\[\[bible:[^\]|]+\|((?:[^\]]|\](?!\]))*)\]\]/g, "$1");
        const wordCount = countWords(visible);
        if (wordCount > thresholds.sentenceWords) {
          const lead = raw.length - raw.trimStart().length;
          const start = lineStart + match.index + lead;
          hints.push({
            range: { start, end: start + trimmed.length },
            wordCount,
            charCount: trimmed.length,
          });
        }
      }
    }
    lineStart += line.length + 1;
  }
  return hints;
}

/** Filler / crutch words, Indonesian. Lowercase, most common first. */
export const FILLER_WORDS_ID: readonly string[] = [
  "sangat", "benar-benar", "tiba-tiba", "kemudian", "lalu",
  "sebenarnya", "memang", "begitu", "sekali", "amat", "sungguh",
  "seketika", "mendadak", "akhirnya", "bahkan", "justru",
  "seolah-olah", "seakan-akan", "hanya saja", "tentu saja",
];

/** Filler / crutch words, English. Lowercase, most common first. */
export const FILLER_WORDS_EN: readonly string[] = [
  "very", "really", "suddenly", "just", "actually", "literally",
  "basically", "quite", "rather", "somehow", "eventually",
  "finally", "then", "truly", "simply", "merely",
];

export interface FillerOccurrence {
  /** Text as written (original casing). */
  word: string;
  /** Canonical lowercase filler that matched. */
  canonical: string;
  range: TextRange;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Every filler-word occurrence with its range. Whole-word matches
 * only ("berlalu" does not match "lalu"). `lang: "both"` (default)
 * checks both lists; pass the novel's language to avoid cross-
 * language false positives.
 */
export function findFillerWords(
  text: string,
  lang: MicroLang | "both" = "both",
): FillerOccurrence[] {
  const lists =
    lang === "id" ? [FILLER_WORDS_ID] : lang === "en" ? [FILLER_WORDS_EN] : [FILLER_WORDS_ID, FILLER_WORDS_EN];
  const fillers = [...new Set(lists.flat())].sort((a, b) => b.length - a.length);
  const pattern = new RegExp(
    `(?<![\\p{L}'’-])(?:${fillers.map(escapeRegExp).join("|")})(?![\\p{L}'’-])`,
    "giu",
  );
  const ranges = protectedRanges(text);
  const found: FillerOccurrence[] = [];
  for (const match of text.matchAll(pattern)) {
    const start = match.index;
    const end = start + match[0].length;
    if (ranges.some((r) => start < r.end && end > r.start)) continue;
    found.push({
      word: match[0],
      canonical: match[0].toLowerCase(),
      range: { start, end },
    });
  }
  return found;
}

export interface WritingHints {
  repeated: RepeatedWord[];
  longParagraphs: LongParagraphHint[];
  longSentences: LongSentenceHint[];
  fillers: FillerOccurrence[];
}

/** All detection in one call — what a hints panel would render. */
export function detectWritingHints(
  text: string,
  lang: MicroLang | "both" = "both",
  thresholds: LengthThresholds = DEFAULT_LENGTH_THRESHOLDS,
): WritingHints {
  return {
    repeated: findRepeatedWords(text),
    longParagraphs: findLongParagraphs(text, thresholds),
    longSentences: findLongSentences(text, thresholds),
    fillers: findFillerWords(text, lang),
  };
}

// ---------------------------------------------------------------------------
// Character-name autocomplete — typing "Rak" offers Tokoh "Raka"
// and inserts/links it as a bible token [[bible:ID|Raka]] (or the
// plain name when the entry has no id yet).
// ---------------------------------------------------------------------------

export interface CharacterNameEntry {
  /** Bible entry id; omit for a not-yet-saved Tokoh. */
  id?: string;
  name: string;
}

export interface CharacterSuggestion {
  id?: string;
  name: string;
  /** The typed prefix that matched. */
  matchedPrefix: string;
  /** True when the author already typed the full name. */
  exactMatch: boolean;
  /** Text to insert in place of the prefix. */
  insertText: string;
}

export interface CharacterSuggestOptions {
  /** Minimum typed prefix length. Default 3. */
  minChars?: number;
  /** Maximum suggestions. Default 5. */
  limit?: number;
  /** Bible ids to exclude (e.g. already linked at this spot). */
  excludeIds?: readonly string[];
}

function bibleToken(id: string | undefined, name: string): string {
  return id ? `[[bible:${id}|${name.replace(/\|/g, "").replace(/\]\]/g, "] ]")}]]` : name;
}

/**
 * Suggestions for a typed prefix: case-insensitive prefix match on
 * the full name or on any word of it ("dew" → "Sinta Dewi"),
 * full-name matches first, then shorter names. Prefixes shorter
 * than `minChars` (default 3) return [] so the popup stays quiet
 * while a word is still ambiguous.
 */
export function suggestCharacterNames(
  names: readonly (string | CharacterNameEntry)[],
  prefix: string,
  options: CharacterSuggestOptions = {},
): CharacterSuggestion[] {
  const minChars = options.minChars ?? 3;
  const limit = options.limit ?? 5;
  const needle = prefix.trim().toLowerCase();
  if (needle.length < minChars) return [];
  const excluded = new Set(options.excludeIds ?? []);

  const scored: { suggestion: CharacterSuggestion; rank: number }[] = [];
  const seen = new Set<string>();
  for (const entry of names) {
    const { id, name } = typeof entry === "string" ? { id: undefined, name: entry } : entry;
    const clean = name.trim();
    if (!clean || (id && excluded.has(id))) continue;
    const key = `${id ?? ""}|${clean.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const lower = clean.toLowerCase();
    const fullMatch = lower.startsWith(needle);
    const wordMatch = lower.split(/\s+/).some((w) => w.startsWith(needle));
    if (!fullMatch && !wordMatch) continue;
    scored.push({
      rank: fullMatch ? 0 : 1,
      suggestion: {
        ...(id ? { id } : {}),
        name: clean,
        matchedPrefix: prefix.trim(),
        exactMatch: lower === needle,
        insertText: bibleToken(id, clean),
      },
    });
  }
  return scored
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        a.suggestion.name.length - b.suggestion.name.length ||
        a.suggestion.name.localeCompare(b.suggestion.name),
    )
    .slice(0, limit)
    .map((s) => s.suggestion);
}

/** Word fragment immediately before the caret, or null. */
export function currentWordPrefix(
  text: string,
  caret: number,
): { prefix: string; range: TextRange } | null {
  caret = clampCaret(text, caret);
  let start = caret;
  while (start > 0 && /[\p{L}'’-]/u.test(text[start - 1])) start--;
  if (start === caret) return null;
  return { prefix: text.slice(start, caret), range: { start, end: caret } };
}

/**
 * Caret-aware autocomplete: extracts the current prefix and
 * suggests Tokoh names for it. Returns [] when the caret is
 * inside (or right after) an already-linked bible token, so a
 * linked mention never re-offers itself.
 */
export function suggestCharacterNamesAtCaret(
  text: string,
  caret: number,
  names: readonly (string | CharacterNameEntry)[],
  options: CharacterSuggestOptions = {},
): CharacterSuggestion[] {
  caret = clampCaret(text, caret);
  if (isProtectedSegment(text, caret)) return [];
  const current = currentWordPrefix(text, caret);
  if (!current) return [];
  if (overlapsProtected(text, current.range.start, current.range.end)) return [];
  // Caret glued to the end of a token ("[[bible:1|Raka]]Rak") —
  // the fragment is a suffix of a linked mention, not a new word.
  if (protectedRanges(text).some((r) => r.end === current.range.start)) return [];
  return suggestCharacterNames(names, current.prefix, options);
}

/**
 * Replace the typed prefix at the caret with the suggestion's
 * insert text. A trailing space is added when the next character
 * would otherwise glue onto the token/name; the caret lands
 * after the insertion (and that space).
 */
export function applyCharacterSuggestion(
  text: string,
  caret: number,
  suggestion: CharacterSuggestion,
): TransformResult | null {
  caret = clampCaret(text, caret);
  const current = currentWordPrefix(text, caret);
  if (!current) return null;
  const nextChar = text[caret] ?? "";
  const needsSpace = /[\p{L}\p{N}]/u.test(nextChar);
  const inserted = suggestion.insertText + (needsSpace ? " " : "");
  return {
    text: text.slice(0, current.range.start) + inserted + text.slice(caret),
    caret: current.range.start + inserted.length,
  };
}

// ---------------------------------------------------------------------------
// Quick templates — one-tap inserts (time skip, flashback marker,
// inner monologue, sound effect, scene breaks). `insertText` is
// stored-format text; `caretOffset` is where the caret lands
// relative to the insertion point, so placeholders can be typed
// over immediately. "***" is the canonical scene divider
// (lib/formatChapter.tsx); the other scene-break variants are
// plain ornament lines the author may prefer.
// ---------------------------------------------------------------------------

export type QuickTemplateCategory =
  | "time-skip"
  | "flashback"
  | "inner-monologue"
  | "sound-effect"
  | "scene-break";

export interface QuickTemplate {
  id: string;
  lang: MicroLang | "both";
  category: QuickTemplateCategory;
  label: { id: string; en: string };
  insertText: string;
  caretOffset: number;
}

export const QUICK_TEMPLATES: readonly QuickTemplate[] = [
  // --- Indonesian ---
  {
    id: "time-skip-id",
    lang: "id",
    category: "time-skip",
    label: { id: "Lompat waktu", en: "Time skip" },
    insertText: "***\n\nTiga hari kemudian, ",
    caretOffset: "***\n\nTiga hari kemudian, ".length,
  },
  {
    id: "flashback-id",
    lang: "id",
    category: "flashback",
    label: { id: "Penanda kilas balik", en: "Flashback marker" },
    insertText: "*Tiga tahun lalu…*\n\n",
    caretOffset: "*Tiga tahun lalu…*\n\n".length,
  },
  {
    id: "inner-monologue-id",
    lang: "id",
    category: "inner-monologue",
    label: { id: "Monolog batin (miring)", en: "Inner monologue (italic)" },
    insertText: "**",
    caretOffset: 1,
  },
  {
    id: "sound-effect-id",
    lang: "id",
    category: "sound-effect",
    label: { id: "Efek suara", en: "Sound effect" },
    insertText: "*BRAK!* ",
    caretOffset: "*BRAK!* ".length,
  },
  // --- English ---
  {
    id: "time-skip-en",
    lang: "en",
    category: "time-skip",
    label: { id: "Lompat waktu", en: "Time skip" },
    insertText: "***\n\nThree days later, ",
    caretOffset: "***\n\nThree days later, ".length,
  },
  {
    id: "flashback-en",
    lang: "en",
    category: "flashback",
    label: { id: "Penanda kilas balik", en: "Flashback marker" },
    insertText: "*Three years earlier…*\n\n",
    caretOffset: "*Three years earlier…*\n\n".length,
  },
  {
    id: "inner-monologue-en",
    lang: "en",
    category: "inner-monologue",
    label: { id: "Monolog batin (miring)", en: "Inner monologue (italic)" },
    insertText: "**",
    caretOffset: 1,
  },
  {
    id: "sound-effect-en",
    lang: "en",
    category: "sound-effect",
    label: { id: "Efek suara", en: "Sound effect" },
    insertText: "*CRASH!* ",
    caretOffset: "*CRASH!* ".length,
  },
  // --- Scene breaks (language-neutral) ---
  {
    id: "scene-break-divider",
    lang: "both",
    category: "scene-break",
    label: { id: "Pemisah adegan (***)", en: "Scene break (***)" },
    insertText: "\n\n***\n\n",
    caretOffset: "\n\n***\n\n".length,
  },
  {
    id: "scene-break-ornament",
    lang: "both",
    category: "scene-break",
    label: { id: "Pemisah adegan (❦)", en: "Scene break (❦)" },
    insertText: "\n\n❦\n\n",
    caretOffset: "\n\n❦\n\n".length,
  },
  {
    id: "scene-break-dots",
    lang: "both",
    category: "scene-break",
    label: { id: "Pemisah adegan (· · ·)", en: "Scene break (· · ·)" },
    insertText: "\n\n· · ·\n\n",
    caretOffset: "\n\n· · ·\n\n".length,
  },
];

/** Templates for one language, including language-neutral ones. */
export function quickTemplatesFor(lang: MicroLang): QuickTemplate[] {
  return QUICK_TEMPLATES.filter((t) => t.lang === lang || t.lang === "both");
}

/** Insert a template at the caret (or replacing [start, caret)). */
export function applyQuickTemplate(
  text: string,
  caret: number,
  template: QuickTemplate,
  replaceFrom?: number,
): TransformResult {
  caret = clampCaret(text, caret);
  const from = clampCaret(text, replaceFrom ?? caret);
  return {
    text: text.slice(0, from) + template.insertText + text.slice(caret),
    caret: from + template.caretOffset,
  };
}
