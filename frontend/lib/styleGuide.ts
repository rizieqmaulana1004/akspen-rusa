// frontend/lib/styleGuide.ts — pure style-guide document helpers.
//
// A style guide is the per-novel reference an author/editor/translator
// agrees on: spelling choices ("di mana", not "dimana"), glossary terms
// (mirrored from the Kata panel), and per-character voice notes. This
// module only shapes/validates/merges the document — storage (API,
// localStorage, file) is the caller's job. JSON parse/serialize is
// defensive: unknown fields are dropped, strings trimmed, duplicates
// merged, so a hand-edited or older document still loads.
// Unit tested in lib/styleGuide.test.ts (node --test).

import { normalizeTerm } from "./editorChecks.ts";

// ---------------------------------------------------------------------------
// Document type
// ---------------------------------------------------------------------------

export interface SpellingChoice {
  /** Preferred spelling, e.g. "di mana" or "Aether". */
  preferred: string;
  /** Spellings to avoid, e.g. ["dimana"]. */
  avoid: string[];
  note: string;
}

export interface GlossaryTerm {
  term: string;
  definition: string;
  /** Accepted alternate spellings/forms (not flagged as variants). */
  aliases: string[];
  /** Optional grouping, e.g. "sihir", "tempat", "gelar". */
  category: string;
  note: string;
}

export interface CharacterVoiceNote {
  /** Tokoh entry id when known; null for a free-text name. */
  characterId: string | null;
  characterName: string;
  /** Overall voice summary, e.g. "formal, kalimat pendek, jarang bercanda". */
  voice: string;
  /** Recurring speech patterns, e.g. ["memanggil orang dengan gelar"]. */
  speechPatterns: string[];
  catchphrases: string[];
  /** Words/habits this character would never use. */
  avoid: string[];
  note: string;
}

export interface StyleGuide {
  version: 1;
  id: string | null;
  novelId: string | null;
  title: string;
  /** "id" | "en" | other BCP-47-ish tag, kept as given. */
  language: string;
  spellingChoices: SpellingChoice[];
  glossary: GlossaryTerm[];
  characterVoices: CharacterVoiceNote[];
  notes: string;
  /** ISO timestamp of last edit; null when never stamped. */
  updatedAt: string | null;
}

/** A Kata panel entry, in whatever shape the caller has it. */
export type KataEntryInput =
  | string
  | {
      id?: string;
      term?: string;
      name?: string;
      title?: string;
      definition?: string;
      meaning?: string;
      description?: string;
      aliases?: readonly string[];
      category?: string;
      note?: string;
    };

// ---------------------------------------------------------------------------
// Normalization (shared by create / parse / merge)
// ---------------------------------------------------------------------------

function cleanString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function cleanStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    const clean = cleanString(item);
    if (!clean) continue;
    const key = normalizeTerm(clean);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeSpellingChoices(value: unknown): SpellingChoice[] {
  if (!Array.isArray(value)) return [];
  const byKey = new Map<string, SpellingChoice>();
  for (const raw of value) {
    if (!isRecord(raw)) continue;
    const preferred = cleanString(raw.preferred);
    if (!preferred) continue;
    const key = normalizeTerm(preferred);
    const avoid = cleanStringList(raw.avoid).filter(
      (a) => normalizeTerm(a) !== key,
    );
    const existing = byKey.get(key);
    if (existing) {
      existing.avoid = cleanStringList([...existing.avoid, ...avoid]).filter(
        (a) => normalizeTerm(a) !== key,
      );
      if (!existing.note) existing.note = cleanString(raw.note);
    } else {
      byKey.set(key, { preferred, avoid, note: cleanString(raw.note) });
    }
  }
  return [...byKey.values()];
}

function normalizeGlossary(value: unknown): GlossaryTerm[] {
  if (!Array.isArray(value)) return [];
  const byKey = new Map<string, GlossaryTerm>();
  for (const raw of value) {
    const entry = kataToGlossaryTerm(raw as KataEntryInput);
    if (!entry) continue;
    const key = normalizeTerm(entry.term);
    const existing = byKey.get(key);
    if (existing) {
      if (!existing.definition) existing.definition = entry.definition;
      if (!existing.category) existing.category = entry.category;
      if (!existing.note) existing.note = entry.note;
      existing.aliases = cleanStringList([
        ...existing.aliases,
        ...entry.aliases,
      ]).filter((a) => normalizeTerm(a) !== key);
    } else {
      byKey.set(key, entry);
    }
  }
  return [...byKey.values()];
}

function normalizeCharacterVoices(value: unknown): CharacterVoiceNote[] {
  if (!Array.isArray(value)) return [];
  const byKey = new Map<string, CharacterVoiceNote>();
  for (const raw of value) {
    if (!isRecord(raw)) continue;
    const characterName = cleanString(raw.characterName ?? raw.name);
    if (!characterName) continue;
    const entry: CharacterVoiceNote = {
      characterId: cleanString(raw.characterId) || null,
      characterName,
      voice: cleanString(raw.voice),
      speechPatterns: cleanStringList(raw.speechPatterns),
      catchphrases: cleanStringList(raw.catchphrases),
      avoid: cleanStringList(raw.avoid),
      note: cleanString(raw.note),
    };
    const key = entry.characterId ?? normalizeTerm(characterName);
    const existing = byKey.get(key);
    if (existing) {
      if (!existing.voice) existing.voice = entry.voice;
      if (!existing.note) existing.note = entry.note;
      existing.speechPatterns = cleanStringList([
        ...existing.speechPatterns,
        ...entry.speechPatterns,
      ]);
      existing.catchphrases = cleanStringList([
        ...existing.catchphrases,
        ...entry.catchphrases,
      ]);
      existing.avoid = cleanStringList([...existing.avoid, ...entry.avoid]);
    } else {
      byKey.set(key, entry);
    }
  }
  return [...byKey.values()];
}

/**
 * Coerce any partial/unknown shape into a valid StyleGuide. Never
 * throws; unusable pieces are dropped. A missing version is treated
 * as version 1 (see parseStyleGuide for strict version rejection).
 */
export function normalizeStyleGuide(input: unknown): StyleGuide {
  const raw = isRecord(input) ? input : {};
  const updatedAt = cleanString(raw.updatedAt);
  return {
    version: 1,
    id: cleanString(raw.id) || null,
    novelId: cleanString(raw.novelId) || null,
    title: cleanString(raw.title),
    language: cleanString(raw.language) || "id",
    spellingChoices: normalizeSpellingChoices(raw.spellingChoices),
    glossary: normalizeGlossary(raw.glossary),
    characterVoices: normalizeCharacterVoices(raw.characterVoices),
    notes: cleanString(raw.notes),
    updatedAt:
      updatedAt && !Number.isNaN(Date.parse(updatedAt)) ? updatedAt : null,
  };
}

/** New empty (or partially seeded) style guide. */
export function createStyleGuide(
  partial: Partial<StyleGuide> = {},
): StyleGuide {
  return normalizeStyleGuide({ language: "id", ...partial, version: 1 });
}

// ---------------------------------------------------------------------------
// JSON parse / serialize
// ---------------------------------------------------------------------------

export type ParseStyleGuideResult =
  | { ok: true; guide: StyleGuide }
  | { ok: false; error: string };

/**
 * Parse a style guide from a JSON string (or an already-parsed value).
 * Returns a result object instead of throwing, so the UI can show the
 * error. Rejects non-object documents and versions other than 1;
 * everything else is normalized leniently.
 */
export function parseStyleGuide(input: string | unknown): ParseStyleGuideResult {
  let value: unknown = input;
  if (typeof input === "string") {
    if (!input.trim()) return { ok: false, error: "empty-document" };
    try {
      value = JSON.parse(input);
    } catch {
      return { ok: false, error: "invalid-json" };
    }
  }
  if (!isRecord(value)) return { ok: false, error: "not-an-object" };
  if (value.version !== undefined && value.version !== 1) {
    return { ok: false, error: `unsupported-version:${String(value.version)}` };
  }
  return { ok: true, guide: normalizeStyleGuide(value) };
}

/** Serialize to JSON (normalized first; pretty by default, 2-space). */
export function serializeStyleGuide(
  guide: StyleGuide,
  pretty = true,
): string {
  const normalized = normalizeStyleGuide(guide);
  return pretty
    ? JSON.stringify(normalized, null, 2)
    : JSON.stringify(normalized);
}

// ---------------------------------------------------------------------------
// Kata glossary merge
// ---------------------------------------------------------------------------

/** Convert one Kata entry (any caller shape) to a GlossaryTerm. */
export function kataToGlossaryTerm(input: KataEntryInput): GlossaryTerm | null {
  if (typeof input === "string") {
    const term = input.trim();
    return term
      ? { term, definition: "", aliases: [], category: "", note: "" }
      : null;
  }
  if (!isRecord(input)) return null;
  const term = cleanString(input.term ?? input.name ?? input.title);
  if (!term) return null;
  return {
    term,
    definition: cleanString(
      input.definition ?? input.meaning ?? input.description,
    ),
    aliases: cleanStringList(input.aliases).filter(
      (a) => normalizeTerm(a) !== normalizeTerm(term),
    ),
    category: cleanString(input.category),
    note: cleanString(input.note),
  };
}

export interface MergeGlossaryOptions {
  /**
   * When true, Kata definitions/categories/notes replace existing
   * glossary values; default false keeps curated guide text and only
   * fills blanks. Aliases are always unioned.
   */
  overwrite?: boolean;
}

/**
 * Merge Kata panel entries into the guide's glossary (immutable —
 * returns a new guide). Matching is case/diacritic-insensitive, so
 * Kata "aether" updates glossary "Aether" instead of duplicating it;
 * the existing term spelling is kept.
 */
export function mergeGlossaryFromKata(
  guide: StyleGuide,
  kataEntries: readonly KataEntryInput[],
  options: MergeGlossaryOptions = {},
): StyleGuide {
  const base = normalizeStyleGuide(guide);
  const glossary = base.glossary.map((g) => ({ ...g, aliases: [...g.aliases] }));
  const indexByKey = new Map(
    glossary.map((g, i) => [normalizeTerm(g.term), i] as const),
  );

  for (const raw of kataEntries) {
    const entry = kataToGlossaryTerm(raw);
    if (!entry) continue;
    const key = normalizeTerm(entry.term);
    const at = indexByKey.get(key);
    if (at === undefined) {
      indexByKey.set(key, glossary.length);
      glossary.push(entry);
      continue;
    }
    const existing = glossary[at];
    const pick = (current: string, incoming: string) =>
      options.overwrite && incoming ? incoming : current || incoming;
    existing.definition = pick(existing.definition, entry.definition);
    existing.category = pick(existing.category, entry.category);
    existing.note = pick(existing.note, entry.note);
    existing.aliases = cleanStringList([
      ...existing.aliases,
      ...entry.aliases,
    ]).filter((a) => normalizeTerm(a) !== key);
  }

  return { ...base, glossary };
}

// ---------------------------------------------------------------------------
// Upserts + lookups
// ---------------------------------------------------------------------------

/** Insert or replace a spelling choice (matched by preferred term). */
export function upsertSpellingChoice(
  guide: StyleGuide,
  choice: SpellingChoice,
): StyleGuide {
  const base = normalizeStyleGuide(guide);
  const key = normalizeTerm(choice.preferred ?? "");
  if (!key) return base;
  const rest = base.spellingChoices.filter(
    (c) => normalizeTerm(c.preferred) !== key,
  );
  return normalizeStyleGuide({
    ...base,
    spellingChoices: [...rest, choice],
  });
}

/** Insert or replace a character voice note (matched by id, else name). */
export function upsertCharacterVoice(
  guide: StyleGuide,
  voice: CharacterVoiceNote,
): StyleGuide {
  const base = normalizeStyleGuide(guide);
  if (!cleanString(voice.characterName)) return base;
  const keyOf = (v: CharacterVoiceNote) =>
    v.characterId ?? normalizeTerm(v.characterName);
  const rest = base.characterVoices.filter((v) => keyOf(v) !== keyOf(voice));
  return normalizeStyleGuide({
    ...base,
    characterVoices: [...rest, voice],
  });
}

/** Case/diacritic-insensitive glossary lookup (term or alias). */
export function findGlossaryTerm(
  guide: StyleGuide,
  term: string,
): GlossaryTerm | null {
  const key = normalizeTerm(term);
  if (!key) return null;
  for (const entry of guide.glossary) {
    if (normalizeTerm(entry.term) === key) return entry;
    if (entry.aliases.some((a) => normalizeTerm(a) === key)) return entry;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Using the guide
// ---------------------------------------------------------------------------

export interface SpellingViolation {
  preferred: string;
  /** The avoided spelling as written in the guide. */
  found: string;
  count: number;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Count occurrences of each "avoid" spelling in a text (whole-word,
 * case-insensitive), so an editor can jump to "dimana" → "di mana"
 * fixes. Only violations with count > 0 are returned.
 */
export function checkSpellingChoices(
  text: string,
  guide: StyleGuide,
): SpellingViolation[] {
  const violations: SpellingViolation[] = [];
  for (const choice of guide.spellingChoices) {
    for (const avoid of choice.avoid) {
      const pattern = new RegExp(
        `(?<![\\p{L}\\p{N}_])${escapeRegExp(avoid)}(?![\\p{L}\\p{N}_])`,
        "giu",
      );
      const count = [...(text ?? "").matchAll(pattern)].length;
      if (count > 0) {
        violations.push({ preferred: choice.preferred, found: avoid, count });
      }
    }
  }
  return violations.sort((a, b) => b.count - a.count);
}

/**
 * Bridge to lib/editorChecks.ts checkConsistency: glossary terms (with
 * aliases) as Kata inputs and voice-note names as Tokoh inputs.
 */
export function styleGuideConsistencyInputs(guide: StyleGuide): {
  glossary: { term: string; aliases: string[] }[];
  characters: { name: string; aliases: string[] }[];
} {
  return {
    glossary: guide.glossary.map((g) => ({
      term: g.term,
      aliases: [...g.aliases],
    })),
    characters: guide.characterVoices.map((v) => ({
      name: v.characterName,
      aliases: [],
    })),
  };
}
