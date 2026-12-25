// frontend/lib/editorChecks.ts — pure editor/review helpers for Studio.
//
// No I/O, no React: callers pass chapter bodies + Tokoh/Kata entries in
// and render whatever comes back. Covers:
//   1. Consistency checker — spelling/case/diacritic variants of glossary
//      (Kata) terms and character (Tokoh) names across chapters.
//   2. Dialogue punctuation checker — missing comma before a closing
//      quote with a dialogue tag, quote pairing per paragraph, and
//      dialogue-tag capitalization.
//   3. Readability hint per chapter — average sentence length, long
//      sentence %, dialogue ratio, and a score with ID/EN labels.
//   4. Review checklist (alur/dialog/ejaan/konsistensi) + completion.
//   5. Deadline queue — chapters sorted by scheduled publish time with
//      overdue flags.
//   6. Batch grouping suggestions by page type / status.
// Unit tested in lib/editorChecks.test.ts (node --test).

import { dialogueTags } from "./dialogueTags.ts";

export type CheckLang = "id" | "en";

export interface BilingualLabel {
  id: string;
  en: string;
}

// ---------------------------------------------------------------------------
// Shared text utilities
// ---------------------------------------------------------------------------

/** Strip combining diacritics: "Séna" -> "Sena", "naïve" -> "naive". */
export function stripDiacritics(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

/** Lowercase + diacritic-free + whitespace-collapsed comparison form. */
export function normalizeTerm(text: string): string {
  return stripDiacritics(text.trim().toLowerCase()).replace(/\s+/g, " ");
}

/** Classic Levenshtein edit distance (insert/delete/substitute = 1). */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = cur;
  }
  return prev[b.length];
}

function countWordsIn(text: string): number {
  let count = 0;
  for (const token of text.split(/\s+/)) {
    if (/[\p{L}\p{N}]/u.test(token)) count += 1;
  }
  return count;
}

// ---------------------------------------------------------------------------
// 1. Consistency checker (Kata glossary + Tokoh names across chapters)
// ---------------------------------------------------------------------------

export interface CheckChapter {
  id?: string;
  number: number;
  title?: string;
  body: string;
}

/** A Kata entry: bare term, or an object with accepted aliases. */
export type GlossaryTermInput =
  | string
  | { term?: string; name?: string; aliases?: readonly string[] };

/** A Tokoh entry: bare name, or an object with accepted aliases. */
export type CharacterNameInput =
  | string
  | { name?: string; term?: string; aliases?: readonly string[] };

export type ConsistencyKind = "kata" | "tokoh";
export type ConsistencyReason = "case" | "diacritic" | "spelling";

export interface ConsistencyChapterHit {
  chapterId: string | null;
  chapterNumber: number;
  chapterTitle: string | null;
  count: number;
}

export interface ConsistencyIssue {
  /** The canonical spelling from the glossary / Tokoh list. */
  canonical: string;
  kind: ConsistencyKind;
  /** The variant actually found in the manuscript. */
  variant: string;
  reason: ConsistencyReason;
  /** Edit distance on normalized forms (0 for case/diacritic-only). */
  distance: number;
  totalCount: number;
  chapters: ConsistencyChapterHit[];
  /** Suggested replacement — always the canonical spelling. */
  suggestion: string;
}

export interface ConsistencyOptions {
  glossary?: readonly GlossaryTermInput[];
  characters?: readonly CharacterNameInput[];
  /**
   * Max edit distance for a spelling variant. Default is adaptive:
   * 1 for terms up to 5 chars, 2 for longer terms.
   */
  maxDistance?: number;
  /** Terms shorter than this never produce spelling variants. Default 4. */
  minSpellingLength?: number;
  /** Spelling variants must share the canonical's first letter. Default true. */
  requireSameInitial?: boolean;
}

interface CanonicalEntry {
  canonical: string;
  kind: ConsistencyKind;
  aliases: string[];
  wordCount: number;
  normalized: string;
}

function toCanonical(
  input: GlossaryTermInput | CharacterNameInput,
  kind: ConsistencyKind,
): CanonicalEntry | null {
  const raw =
    typeof input === "string" ? input : (input.term ?? input.name ?? "");
  const canonical = raw.trim().replace(/\s+/g, " ");
  if (!canonical) return null;
  const aliases =
    typeof input === "string"
      ? []
      : (input.aliases ?? [])
          .map((a) => a.trim().replace(/\s+/g, " "))
          .filter(Boolean);
  return {
    canonical,
    kind,
    aliases,
    wordCount: canonical.split(" ").length,
    normalized: normalizeTerm(canonical),
  };
}

interface Token {
  text: string;
  sentenceStart: boolean;
}

const TOKEN_RE = /[\p{L}\p{M}]+(?:['’-][\p{L}\p{M}]+)*/gu;

function tokenize(body: string): Token[] {
  const tokens: Token[] = [];
  for (const match of body.matchAll(TOKEN_RE)) {
    const start = match.index ?? 0;
    // Sentence start = nothing but space/quotes/brackets since the last
    // sentence ender (or the start of the body / a paragraph break).
    let i = start - 1;
    while (i >= 0 && /[\s"“”'‘’()[\]]/.test(body[i]) && body[i] !== "\n") i--;
    const sentenceStart =
      i < 0 || ".!?…\n".includes(body[i]);
    tokens.push({ text: match[0], sentenceStart });
  }
  return tokens;
}

/** Comparison core: drop EN possessive 's and ID clitics -nya/-ku/-mu. */
function tokenCore(text: string): string {
  return text
    .replace(/['’]s$/i, "")
    .replace(/-(nya|ku|mu)$/i, "");
}

interface NgramStat {
  variant: string;
  count: number;
  /** Occurrences NOT at a sentence start. */
  midSentenceCount: number;
}

function isCapitalizedForm(variant: string, canonical: string): boolean {
  // "mana" -> "Mana" (only the first letter uppercased).
  return (
    variant ===
    canonical.charAt(0).toUpperCase() + canonical.slice(1)
  );
}

/**
 * Find near-variants of every glossary term / character name across all
 * chapters: case differences ("raka" for "Raka"), diacritic differences
 * ("Sena" for "Séna"), and spelling near-misses within edit distance
 * ("Rakka", "Aetherr"). Exact canonical spellings and declared aliases
 * are never flagged; a lowercase term capitalized only at sentence
 * starts ("Mana" opening a sentence for term "mana") is also fine.
 * Results aggregate per variant with per-chapter counts, most frequent
 * first. This is a suggestion list — common words near a name can
 * appear, the author/editor decides.
 */
export function checkConsistency(
  chapters: readonly CheckChapter[],
  options: ConsistencyOptions = {},
): ConsistencyIssue[] {
  const entries: CanonicalEntry[] = [];
  const seenEntry = new Set<string>();
  const add = (input: GlossaryTermInput | CharacterNameInput, kind: ConsistencyKind) => {
    const entry = toCanonical(input, kind);
    if (!entry) return;
    const key = `${kind}|${entry.normalized}`;
    const existing = entries.find((e) => `${e.kind}|${e.normalized}` === key);
    if (existing) {
      for (const alias of entry.aliases) {
        if (!existing.aliases.includes(alias)) existing.aliases.push(alias);
      }
      return;
    }
    if (seenEntry.has(key)) return;
    seenEntry.add(key);
    entries.push(entry);
  };
  for (const g of options.glossary ?? []) add(g, "kata");
  for (const c of options.characters ?? []) add(c, "tokoh");
  if (entries.length === 0 || chapters.length === 0) return [];

  // Anything that is an exact/lowercase match of some canonical or alias
  // is a known-correct spelling and never a spelling variant of another.
  const knownNormalized = new Set<string>();
  for (const e of entries) {
    knownNormalized.add(e.normalized);
    for (const alias of e.aliases) knownNormalized.add(normalizeTerm(alias));
  }

  const lengths = [...new Set(entries.map((e) => e.wordCount))];
  const minSpellingLength = options.minSpellingLength ?? 4;
  const requireSameInitial = options.requireSameInitial ?? true;

  // variant key -> issue accumulator
  const issues = new Map<string, ConsistencyIssue>();

  for (const chapter of chapters) {
    const tokens = tokenize(chapter.body ?? "");
    // Unique n-grams per needed length, so comparison cost scales with
    // vocabulary size, not manuscript length.
    const ngramsByLength = new Map<number, Map<string, NgramStat>>();
    for (const len of lengths) {
      const map = new Map<string, NgramStat>();
      for (let i = 0; i + len <= tokens.length; i++) {
        const slice = tokens.slice(i, i + len);
        const variant = slice.map((t) => tokenCore(t.text)).join(" ");
        const stat = map.get(variant) ?? {
          variant,
          count: 0,
          midSentenceCount: 0,
        };
        stat.count += 1;
        if (!slice[0].sentenceStart) stat.midSentenceCount += 1;
        map.set(variant, stat);
      }
      ngramsByLength.set(len, map);
    }

    for (const entry of entries) {
      const ngrams = ngramsByLength.get(entry.wordCount);
      if (!ngrams) continue;
      const maxDistance =
        options.maxDistance ??
        (entry.normalized.replace(/ /g, "").length <= 5 ? 1 : 2);
      const aliasLower = new Set(entry.aliases.map((a) => a.toLowerCase()));

      for (const stat of ngrams.values()) {
        const { variant } = stat;
        if (variant === entry.canonical) continue;
        if (aliasLower.has(variant.toLowerCase())) continue;

        let reason: ConsistencyReason | null = null;
        let distance = 0;
        const variantLower = variant.toLowerCase();
        const canonicalLower = entry.canonical.toLowerCase();
        const variantNorm = normalizeTerm(variant);

        if (variantLower === canonicalLower) {
          // Case-only difference. A lowercase canonical capitalized at
          // every occurrence's sentence start is ordinary prose.
          const sentenceCaseOnly =
            entry.canonical === canonicalLower &&
            isCapitalizedForm(variant, entry.canonical) &&
            stat.midSentenceCount === 0;
          if (!sentenceCaseOnly) reason = "case";
        } else if (variantNorm === entry.normalized) {
          reason = "diacritic";
        } else if (
          entry.normalized.replace(/ /g, "").length >= minSpellingLength &&
          !knownNormalized.has(variantNorm) &&
          (!requireSameInitial ||
            variantNorm.charAt(0) === entry.normalized.charAt(0)) &&
          Math.abs(variantNorm.length - entry.normalized.length) <= maxDistance
        ) {
          distance = editDistance(variantNorm, entry.normalized);
          if (distance >= 1 && distance <= maxDistance) reason = "spelling";
        }
        if (!reason) continue;

        const key = `${entry.kind}|${entry.canonical}|${variant}|${reason}`;
        let issue = issues.get(key);
        if (!issue) {
          issue = {
            canonical: entry.canonical,
            kind: entry.kind,
            variant,
            reason,
            distance: reason === "spelling" ? distance : 0,
            totalCount: 0,
            chapters: [],
            suggestion: entry.canonical,
          };
          issues.set(key, issue);
        }
        issue.totalCount += stat.count;
        issue.chapters.push({
          chapterId: chapter.id ?? null,
          chapterNumber: chapter.number,
          chapterTitle: chapter.title ?? null,
          count: stat.count,
        });
      }
    }
  }

  return [...issues.values()]
    .map((issue) => ({
      ...issue,
      chapters: [...issue.chapters].sort(
        (a, b) => a.chapterNumber - b.chapterNumber,
      ),
    }))
    .sort(
      (a, b) =>
        b.totalCount - a.totalCount ||
        a.canonical.localeCompare(b.canonical) ||
        a.variant.localeCompare(b.variant),
    );
}

// ---------------------------------------------------------------------------
// 2. Dialogue punctuation checker
// ---------------------------------------------------------------------------

export type DialogueIssueKind =
  | "missing-comma-before-closing-quote"
  | "comma-outside-quote"
  | "unpaired-quote"
  | "tag-capitalization";

export interface DialogueIssue {
  kind: DialogueIssueKind;
  /** 0-based paragraph index within the body. */
  paragraphIndex: number;
  /** Character offset of the problem within the body. */
  index: number;
  excerpt: string;
  message: BilingualLabel;
  suggestion: BilingualLabel;
}

export interface ChapterDialogueIssue extends DialogueIssue {
  chapterId: string | null;
  chapterNumber: number;
  chapterTitle: string | null;
}

const DIALOGUE_MESSAGES: Record<
  DialogueIssueKind,
  { message: BilingualLabel; suggestion: BilingualLabel }
> = {
  "missing-comma-before-closing-quote": {
    message: {
      id: "Dialog yang diikuti tag dialog perlu koma sebelum tanda kutip penutup.",
      en: "Dialogue followed by a dialogue tag needs a comma before the closing quote.",
    },
    suggestion: {
      id: 'Contoh: "Pergi sana," kata Raka.',
      en: 'Example: "Go away," said Raka.',
    },
  },
  "comma-outside-quote": {
    message: {
      id: "Koma dialog diletakkan di luar tanda kutip penutup.",
      en: "The dialogue comma sits outside the closing quote.",
    },
    suggestion: {
      id: 'Pindahkan koma ke dalam kutip: "Pergi sana," kata Raka.',
      en: 'Move the comma inside the quote: "Go away," said Raka.',
    },
  },
  "unpaired-quote": {
    message: {
      id: "Tanda kutip di paragraf ini tidak berpasangan.",
      en: "Quotes in this paragraph are not paired.",
    },
    suggestion: {
      id: "Periksa kutip buka/tutup di paragraf ini.",
      en: "Check the opening/closing quotes in this paragraph.",
    },
  },
  "tag-capitalization": {
    message: {
      id: "Tag dialog setelah koma/tanda seru/tanya ditulis huruf kecil.",
      en: "A dialogue tag after a comma/exclamation/question mark stays lowercase.",
    },
    suggestion: {
      id: 'Contoh: "Pergi sana," kata Raka — bukan "Kata".',
      en: 'Example: "Go away," said Raka — not "Said".',
    },
  },
};

function excerptOf(paragraph: string): string {
  const clean = paragraph.trim().replace(/\s+/g, " ");
  return clean.length > 120 ? `${clean.slice(0, 117)}…` : clean;
}

/**
 * Check one chapter body for dialogue punctuation problems:
 * - missing comma before the closing quote when a dialogue tag follows
 *   (`"Pergi sana" kata Raka.` / `"Pergi sana." kata Raka.`), while
 *   `!`/`?` endings are correct as-is;
 * - comma placed after the closing quote (`"Pergi sana", kata Raka.`);
 * - unpaired quotes within a paragraph (straight `"` counted, smart
 *   `“…”` must nest in order);
 * - capitalized dialogue tag after `,"` / `!"` / `?"`
 *   (`"Pergi sana," Kata Raka.`).
 * Tag words come from lib/dialogueTags.ts for the given language.
 */
export function checkDialoguePunctuation(
  body: string,
  lang: CheckLang = "id",
): DialogueIssue[] {
  const tags = new Set(dialogueTags(lang).map((t) => t.toLowerCase()));
  const issues: DialogueIssue[] = [];
  const paragraphs = (body ?? "").split(/\n+/);
  let offset = 0;

  paragraphs.forEach((paragraph, paragraphIndex) => {
    const push = (kind: DialogueIssueKind, localIndex: number) => {
      issues.push({
        kind,
        paragraphIndex,
        index: offset + localIndex,
        excerpt: excerptOf(paragraph),
        message: DIALOGUE_MESSAGES[kind].message,
        suggestion: DIALOGUE_MESSAGES[kind].suggestion,
      });
    };

    // Quote pairing per paragraph.
    let smartDepth = 0;
    let smartBrokenAt = -1;
    let straightCount = 0;
    let lastStraightAt = -1;
    for (let i = 0; i < paragraph.length; i++) {
      const ch = paragraph[i];
      if (ch === "“") smartDepth += 1;
      else if (ch === "”") {
        smartDepth -= 1;
        if (smartDepth < 0 && smartBrokenAt < 0) smartBrokenAt = i;
      } else if (ch === '"') {
        straightCount += 1;
        lastStraightAt = i;
      }
    }
    if (smartDepth !== 0 || smartBrokenAt >= 0) {
      push("unpaired-quote", smartBrokenAt >= 0 ? smartBrokenAt : 0);
    }
    if (straightCount % 2 === 1) {
      push("unpaired-quote", lastStraightAt >= 0 ? lastStraightAt : 0);
    }

    // Comma outside the closing quote, before a tag: `"Pergi", kata …`
    for (const match of paragraph.matchAll(
      /(["”]),\s+([\p{L}]+)/gu,
    )) {
      if (tags.has(match[2].toLowerCase())) {
        push("comma-outside-quote", match.index ?? 0);
      }
    }

    // Closing quote (non-space before it) followed by a tag word.
    for (const match of paragraph.matchAll(
      /([^\s"“”])(["”])\s+([\p{L}]+)/gu,
    )) {
      const before = match[1];
      const tagWord = match[3];
      if (!tags.has(tagWord.toLowerCase())) continue;
      const at = (match.index ?? 0) + 1; // position of the closing quote
      const tagCapitalized =
        tagWord.charAt(0) === tagWord.charAt(0).toUpperCase() &&
        tagWord.charAt(0) !== tagWord.charAt(0).toLowerCase();

      if (/[\p{L}\p{N}]/u.test(before) || before === ";" || before === ":") {
        // No (or wrong) punctuation before the closing quote.
        push("missing-comma-before-closing-quote", at);
      } else if (before === "." && !tagCapitalized) {
        // `"Pergi sana." kata Raka.` — period should be a comma when the
        // sentence continues into a lowercase tag.
        push("missing-comma-before-closing-quote", at);
      } else if (
        (before === "," || before === "!" || before === "?") &&
        tagCapitalized
      ) {
        push("tag-capitalization", at);
      }
    }

    offset += paragraph.length + 1;
  });

  return issues.sort((a, b) => a.index - b.index);
}

/** Dialogue punctuation across chapters, each issue tagged with its chapter. */
export function checkDialoguePunctuationChapters(
  chapters: readonly CheckChapter[],
  lang: CheckLang = "id",
): ChapterDialogueIssue[] {
  const out: ChapterDialogueIssue[] = [];
  for (const chapter of [...chapters].sort((a, b) => a.number - b.number)) {
    for (const issue of checkDialoguePunctuation(chapter.body ?? "", lang)) {
      out.push({
        ...issue,
        chapterId: chapter.id ?? null,
        chapterNumber: chapter.number,
        chapterTitle: chapter.title ?? null,
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 3. Readability hint
// ---------------------------------------------------------------------------

export type ReadabilityLevel =
  | "empty"
  | "very-light"
  | "light"
  | "balanced"
  | "dense"
  | "very-dense";

export interface ReadabilityHint {
  wordCount: number;
  sentenceCount: number;
  /** Mean words per sentence (0 when empty). */
  avgSentenceLength: number;
  longSentenceCount: number;
  /** Share of sentences over the long threshold, 0-100. */
  longSentencePercent: number;
  dialogueWordCount: number;
  /** Share of words inside quotes, 0-1. */
  dialogueRatio: number;
  dialoguePercent: number;
  /** 0-100 hint score; higher = lighter to read. Not a quality grade. */
  score: number;
  level: ReadabilityLevel;
  label: BilingualLabel;
  /** One-line explanation of the main drag on the score, ID/EN. */
  hint: BilingualLabel;
}

export interface ReadabilityOptions {
  /** Words above which a sentence counts as long. Default 25. */
  longSentenceWords?: number;
}

const READABILITY_LABELS: Record<ReadabilityLevel, BilingualLabel> = {
  empty: { id: "Kosong", en: "Empty" },
  "very-light": { id: "Sangat ringan", en: "Very light" },
  light: { id: "Ringan", en: "Light" },
  balanced: { id: "Seimbang", en: "Balanced" },
  dense: { id: "Padat", en: "Dense" },
  "very-dense": { id: "Sangat padat", en: "Very dense" },
};

function splitSentences(body: string): string[] {
  const matches = body.match(/[^.!?…\n]+[.!?…]+["”'’)]?|[^.!?…\n]+$/gm) ?? [];
  return matches.filter((s) => /[\p{L}\p{N}]/u.test(s));
}

/**
 * Readability hint for one chapter body. Score starts at 100 and loses
 * points for long average sentences, a high share of long sentences,
 * and very choppy (sub-6-word average) prose. Dialogue ratio is
 * reported, not scored — dialogue-heavy chapters are a style choice.
 */
export function readabilityHint(
  body: string,
  options: ReadabilityOptions = {},
): ReadabilityHint {
  const longThreshold = options.longSentenceWords ?? 25;
  const text = body ?? "";
  const wordCount = countWordsIn(text);
  const sentences = splitSentences(text);
  const sentenceCount = sentences.length;

  let dialogueWordCount = 0;
  for (const match of text.matchAll(/"([^"]*)"|“([^”]*)”/g)) {
    dialogueWordCount += countWordsIn(match[1] ?? match[2] ?? "");
  }
  const dialogueRatio = wordCount > 0 ? dialogueWordCount / wordCount : 0;

  if (wordCount === 0 || sentenceCount === 0) {
    return {
      wordCount,
      sentenceCount,
      avgSentenceLength: 0,
      longSentenceCount: 0,
      longSentencePercent: 0,
      dialogueWordCount,
      dialogueRatio: 0,
      dialoguePercent: 0,
      score: 0,
      level: "empty",
      label: READABILITY_LABELS.empty,
      hint: {
        id: "Belum ada teks untuk dinilai.",
        en: "No text to assess yet.",
      },
    };
  }

  const sentenceWords = sentences.map(countWordsIn);
  const avgSentenceLength =
    sentenceWords.reduce((sum, n) => sum + n, 0) / sentenceCount;
  const longSentenceCount = sentenceWords.filter(
    (n) => n > longThreshold,
  ).length;
  const longSentencePercent = (longSentenceCount / sentenceCount) * 100;

  const avgPenalty = Math.min(45, Math.max(0, avgSentenceLength - 15) * 3);
  const longPenalty = Math.min(35, longSentencePercent * 0.6);
  const choppyPenalty =
    avgSentenceLength < 6 ? Math.min(15, (6 - avgSentenceLength) * 3) : 0;
  const score = Math.round(
    Math.max(0, Math.min(100, 100 - avgPenalty - longPenalty - choppyPenalty)),
  );

  const level: ReadabilityLevel =
    score >= 85
      ? "very-light"
      : score >= 70
        ? "light"
        : score >= 55
          ? "balanced"
          : score >= 40
            ? "dense"
            : "very-dense";

  const hint: BilingualLabel =
    longPenalty >= avgPenalty && longPenalty >= choppyPenalty && longPenalty > 5
      ? {
          id: `Banyak kalimat panjang (>${longThreshold} kata) — coba pecah sebagian.`,
          en: `Many long sentences (>${longThreshold} words) — consider splitting some.`,
        }
      : avgPenalty > 5
        ? {
            id: "Rata-rata kalimat cukup panjang — variasikan ritmenya.",
            en: "Sentences run long on average — vary the rhythm.",
          }
        : choppyPenalty > 5
          ? {
              id: "Kalimat sangat pendek-pendek — terasa patah-patah.",
              en: "Sentences are very short — the prose may feel choppy.",
            }
          : {
              id: "Ritme kalimat terasa nyaman dibaca.",
              en: "Sentence rhythm reads comfortably.",
            };

  return {
    wordCount,
    sentenceCount,
    avgSentenceLength: Math.round(avgSentenceLength * 10) / 10,
    longSentenceCount,
    longSentencePercent: Math.round(longSentencePercent * 10) / 10,
    dialogueWordCount,
    dialogueRatio: Math.round(dialogueRatio * 1000) / 1000,
    dialoguePercent: Math.round(dialogueRatio * 1000) / 10,
    score,
    level,
    label: READABILITY_LABELS[level],
    hint,
  };
}

/** Readability per chapter, in chapter-number order. */
export function readabilityForChapters(
  chapters: readonly CheckChapter[],
  options: ReadabilityOptions = {},
): { chapterId: string | null; chapterNumber: number; hint: ReadabilityHint }[] {
  return [...chapters]
    .sort((a, b) => a.number - b.number)
    .map((chapter) => ({
      chapterId: chapter.id ?? null,
      chapterNumber: chapter.number,
      hint: readabilityHint(chapter.body ?? "", options),
    }));
}

// ---------------------------------------------------------------------------
// 4. Review checklist (alur / dialog / ejaan / konsistensi)
// ---------------------------------------------------------------------------

export type ReviewCategory = "alur" | "dialog" | "ejaan" | "konsistensi";

export const REVIEW_CATEGORIES: readonly ReviewCategory[] = [
  "alur",
  "dialog",
  "ejaan",
  "konsistensi",
];

export const REVIEW_CATEGORY_LABELS: Record<ReviewCategory, BilingualLabel> = {
  alur: { id: "Alur", en: "Plot" },
  dialog: { id: "Dialog", en: "Dialogue" },
  ejaan: { id: "Ejaan", en: "Spelling & punctuation" },
  konsistensi: { id: "Konsistensi", en: "Consistency" },
};

export interface ReviewChecklistItem {
  id: string;
  category: ReviewCategory;
  label: BilingualLabel;
  done: boolean;
  note: string;
}

export interface ReviewChecklist {
  chapterId: string | null;
  items: ReviewChecklistItem[];
}

const DEFAULT_ITEMS: { id: string; category: ReviewCategory; label: BilingualLabel }[] = [
  { id: "alur-1", category: "alur", label: { id: "Bab memajukan konflik atau tujuan tokoh", en: "Chapter advances the conflict or a character goal" } },
  { id: "alur-2", category: "alur", label: { id: "Tidak ada lubang logika / sebab-akibat yang janggal", en: "No plot holes or broken cause-and-effect" } },
  { id: "alur-3", category: "alur", label: { id: "Akhir bab memberi alasan lanjut baca", en: "Chapter ending gives a reason to keep reading" } },
  { id: "dialog-1", category: "dialog", label: { id: "Suara tiap tokoh bisa dibedakan", en: "Each character's voice is distinguishable" } },
  { id: "dialog-2", category: "dialog", label: { id: "Tag dialog bervariasi, tidak monoton", en: "Dialogue tags vary, not monotonous" } },
  { id: "dialog-3", category: "dialog", label: { id: "Tidak ada dialog info-dump yang kaku", en: "No stiff info-dump dialogue" } },
  { id: "ejaan-1", category: "ejaan", label: { id: "Tanda baca dialog sudah benar", en: "Dialogue punctuation is correct" } },
  { id: "ejaan-2", category: "ejaan", label: { id: "Tidak ada typo / kata berulang tak sengaja", en: "No typos or accidental repeated words" } },
  { id: "ejaan-3", category: "ejaan", label: { id: "Huruf kapital & paragraf rapi", en: "Capitalization and paragraphs are tidy" } },
  { id: "konsistensi-1", category: "konsistensi", label: { id: "Nama tokoh & istilah Kata konsisten ejaannya", en: "Character names and Kata terms are spelled consistently" } },
  { id: "konsistensi-2", category: "konsistensi", label: { id: "Fakta dunia/timeline tidak bertabrakan bab sebelumnya", en: "World facts/timeline don't clash with earlier chapters" } },
  { id: "konsistensi-3", category: "konsistensi", label: { id: "POV & tense konsisten sepanjang bab", en: "POV and tense stay consistent through the chapter" } },
];

/** Fresh checklist from the default template; `doneIds` pre-checks items. */
export function createReviewChecklist(
  chapterId: string | null = null,
  doneIds: readonly string[] = [],
): ReviewChecklist {
  const done = new Set(doneIds);
  return {
    chapterId,
    items: DEFAULT_ITEMS.map((item) => ({
      ...item,
      label: { ...item.label },
      done: done.has(item.id),
      note: "",
    })),
  };
}

/** Immutable toggle (or explicit set when `done` is given). */
export function toggleReviewItem(
  checklist: ReviewChecklist,
  itemId: string,
  done?: boolean,
): ReviewChecklist {
  return {
    ...checklist,
    items: checklist.items.map((item) =>
      item.id === itemId ? { ...item, done: done ?? !item.done } : item,
    ),
  };
}

/** Immutable note update for one item. */
export function setReviewItemNote(
  checklist: ReviewChecklist,
  itemId: string,
  note: string,
): ReviewChecklist {
  return {
    ...checklist,
    items: checklist.items.map((item) =>
      item.id === itemId ? { ...item, note } : item,
    ),
  };
}

export interface ReviewCompletion {
  total: number;
  done: number;
  /** 0-100, rounded. Empty checklist = 0 (not complete). */
  percent: number;
  complete: boolean;
  byCategory: Record<
    ReviewCategory,
    { total: number; done: number; percent: number; complete: boolean }
  >;
}

export function reviewCompletion(
  checklist: ReviewChecklist,
): ReviewCompletion {
  const byCategory = Object.fromEntries(
    REVIEW_CATEGORIES.map((category) => {
      const items = checklist.items.filter((i) => i.category === category);
      const done = items.filter((i) => i.done).length;
      return [
        category,
        {
          total: items.length,
          done,
          percent: items.length ? Math.round((done / items.length) * 100) : 0,
          complete: items.length > 0 && done === items.length,
        },
      ];
    }),
  ) as ReviewCompletion["byCategory"];

  const total = checklist.items.length;
  const done = checklist.items.filter((i) => i.done).length;
  return {
    total,
    done,
    percent: total ? Math.round((done / total) * 100) : 0,
    complete: total > 0 && done === total,
    byCategory,
  };
}

// ---------------------------------------------------------------------------
// 5. Batch grouping suggestions by type / status
// ---------------------------------------------------------------------------

export interface BatchItemLike {
  id?: string;
  /** Page type: "bab" | "outline" | "konflik" | "catatan" | "tokoh" | … */
  type?: string | null;
  /** e.g. "draft" | "published" | "scheduled" | "review". */
  status?: string | null;
}

export interface BatchGroup<T extends BatchItemLike = BatchItemLike> {
  dimension: "type+status" | "type" | "status";
  key: string;
  type: string | null;
  status: string | null;
  count: number;
  itemIds: (string | null)[];
  items: T[];
  label: BilingualLabel;
  suggestion: BilingualLabel;
}

export interface BatchGrouping<T extends BatchItemLike = BatchItemLike> {
  byTypeAndStatus: BatchGroup<T>[];
  byType: BatchGroup<T>[];
  byStatus: BatchGroup<T>[];
}

export interface BatchGroupingOptions {
  /** Groups smaller than this are not suggested as a batch. Default 2. */
  minGroupSize?: number;
}

function batchLabel(
  dimension: BatchGroup["dimension"],
  type: string | null,
  status: string | null,
  count: number,
): { label: BilingualLabel; suggestion: BilingualLabel } {
  const typeId = type ?? "tanpa tipe";
  const typeEn = type ?? "untyped";
  const statusId = status ?? "tanpa status";
  const statusEn = status ?? "no status";
  if (dimension === "type+status") {
    return {
      label: {
        id: `${count} × ${typeId} · ${statusId}`,
        en: `${count} × ${typeEn} · ${statusEn}`,
      },
      suggestion: {
        id: `Proses ${count} item ${typeId} berstatus ${statusId} sebagai satu batch.`,
        en: `Process the ${count} ${statusEn} ${typeEn} items as one batch.`,
      },
    };
  }
  if (dimension === "type") {
    return {
      label: { id: `${count} × ${typeId}`, en: `${count} × ${typeEn}` },
      suggestion: {
        id: `Kelompokkan ${count} item tipe ${typeId} untuk dikerjakan bersama.`,
        en: `Group the ${count} ${typeEn} items to work through together.`,
      },
    };
  }
  return {
    label: { id: `${count} × ${statusId}`, en: `${count} × ${statusEn}` },
    suggestion: {
      id: `Kelompokkan ${count} item berstatus ${statusId} untuk dikerjakan bersama.`,
      en: `Group the ${count} ${statusEn} items to work through together.`,
    },
  };
}

/**
 * Suggest batches of pages/chapters sharing a type and/or status, so an
 * author/editor can e.g. review all draft "bab" pages in one pass.
 * Each dimension is sorted largest group first; groups below
 * `minGroupSize` (default 2) are omitted — a singleton is not a batch.
 */
export function suggestBatchGroups<T extends BatchItemLike>(
  items: readonly T[],
  options: BatchGroupingOptions = {},
): BatchGrouping<T> {
  const minGroupSize = Math.max(1, options.minGroupSize ?? 2);

  const build = (
    dimension: BatchGroup["dimension"],
    keyOf: (item: T) => { key: string; type: string | null; status: string | null },
  ): BatchGroup<T>[] => {
    const groups = new Map<string, BatchGroup<T>>();
    for (const item of items) {
      const { key, type, status } = keyOf(item);
      let group = groups.get(key);
      if (!group) {
        group = {
          dimension,
          key,
          type,
          status,
          count: 0,
          itemIds: [],
          items: [],
          label: { id: "", en: "" },
          suggestion: { id: "", en: "" },
        };
        groups.set(key, group);
      }
      group.items.push(item);
      group.itemIds.push(item.id ?? null);
      group.count = group.items.length;
    }
    return [...groups.values()]
      .filter((g) => g.count >= minGroupSize)
      .map((g) => ({ ...g, ...batchLabel(dimension, g.type, g.status, g.count) }))
      .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
  };

  const norm = (v: string | null | undefined) => {
    const clean = (v ?? "").trim().toLowerCase();
    return clean || null;
  };

  return {
    byTypeAndStatus: build("type+status", (item) => {
      const type = norm(item.type);
      const status = norm(item.status);
      return { key: `${type ?? ""}|${status ?? ""}`, type, status };
    }),
    byType: build("type", (item) => {
      const type = norm(item.type);
      return { key: type ?? "", type, status: null };
    }),
    byStatus: build("status", (item) => {
      const status = norm(item.status);
      return { key: status ?? "", type: null, status };
    }),
  };
}
