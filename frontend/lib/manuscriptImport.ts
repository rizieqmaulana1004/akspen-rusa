// frontend/lib/manuscriptImport.ts — parse an imported .txt/.md manuscript
// into chapters for the Studio import preview. Pure text in, chapters out;
// the caller creates chapters through the normal author API after the
// author confirms the preview.
//
// Recognized chapter headings (own line, short):
//   Bab 1 / Bab 1: Judul / BAB XII - Judul / Chapter 3. Judul / Episode 2
//   Prolog / Prologue / Epilog / Epilogue / Interlude / Ekstra (+ title)
//   # Judul Bab / ## Bab 4: Judul          (markdown ATX)
//   1. Judul / 2 - Judul / 3: Judul        (numbered, separator required)
// Anything before the first heading is title-page matter: dropped when
// short, kept as a Prolog chapter when it carries real prose (>= 20 words).
// No headings at all -> one chapter holding the whole text.

import { countWords } from "./studioStats.ts";

export { countWords };

export interface ImportedChapter {
  /** "Bab" | "Chapter" | "Prolog" | "Epilog" | … as written/normalized. */
  label: string;
  /** Explicit number when the heading had one; sequential otherwise.
   *  Prolog is 0; Epilog sorts after the last numbered chapter. */
  number: number;
  /** Title part only ("" when the heading had none). */
  title: string;
  body: string;
  wordCount: number;
}

export interface ParseManuscriptOptions {
  /** Label for unnumbered/markdown chapters. Default "Bab". */
  defaultLabel?: string;
  /** Title for the single-chapter fallback. Default "". */
  fallbackTitle?: string;
}

/** `accept` attribute value for the import file input. */
export const MANUSCRIPT_ACCEPT = ".txt,.md,.markdown,text/plain,text/markdown";

export function isSupportedManuscriptFile(name: string, type = ""): boolean {
  if (/\.(txt|md|markdown)$/i.test(name.trim())) return true;
  return type === "text/plain" || type === "text/markdown";
}

const ROMAN_VALUES: Record<string, number> = {
  I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000,
};

/** Strict roman numeral -> number (1-3999), null when not a valid numeral. */
export function romanToNumber(raw: string): number | null {
  const s = raw.toUpperCase();
  if (!/^(M{0,3})(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/.test(s) || !s) {
    return null;
  }
  let total = 0;
  for (let i = 0; i < s.length; i += 1) {
    const cur = ROMAN_VALUES[s[i]];
    const next = ROMAN_VALUES[s[i + 1]] ?? 0;
    total += cur < next ? -cur : cur;
  }
  return total > 0 ? total : null;
}

interface Heading {
  label: string;
  /** Explicit number, or null to assign sequentially. */
  number: number | null;
  title: string;
  /** Sorts before chapter 1 (Prolog) / after everything (Epilog). */
  position: "front" | "body" | "back";
}

const NUMBERED_LABELS: Record<string, string> = {
  bab: "Bab",
  chapter: "Chapter",
  episode: "Episode",
  bagian: "Bagian",
  part: "Part",
};

const SPECIAL_LABELS: Record<string, { label: string; position: Heading["position"] }> = {
  prolog: { label: "Prolog", position: "front" },
  prologue: { label: "Prolog", position: "front" },
  epilog: { label: "Epilog", position: "back" },
  epilogue: { label: "Epilog", position: "back" },
  interlude: { label: "Interlude", position: "body" },
  intermisi: { label: "Interlude", position: "body" },
  ekstra: { label: "Ekstra", position: "back" },
  extra: { label: "Ekstra", position: "back" },
};

// "Bab 12", "Chapter IV: The Fall", "Episode 3 - Judul", "Bagian 2. Judul"
const NUMBERED_RE =
  /^(bab|chapter|episode|bagian|part)\s+(\d{1,4}|[ivxlcdm]{1,7})\b\s*(?:[:.\-–—)]\s*)?(.*)$/i;
// "Prolog", "Epilog: Akhir", "Interlude - Sela"
const SPECIAL_RE =
  /^(prolog|prologue|epilog|epilogue|interlude|intermisi|ekstra|extra)\b\s*(?:(\d{1,4})\b)?\s*(?:[:.\-–—)]\s*)?(.*)$/i;
// "1. Judul" / "2 - Judul" / "3: Judul" (separator required: bare
// "2026 adalah tahun…" prose must never split a chapter).
const PLAIN_NUMBERED_RE = /^(\d{1,4})\s*[.\-–—:)]\s+(\S.*)$/;

const MAX_HEADING_LENGTH = 120;

function cleanTitle(raw: string): string {
  return raw.replace(/\s+/g, " ").replace(/[*_`]+$/g, "").trim();
}

/**
 * Classify one line as a chapter heading. `markdown` relaxes the
 * plain-numbered rule (a "# 1 Judul" line is unambiguous). Returns
 * null for ordinary prose lines.
 */
export function parseChapterHeading(
  line: string,
  defaultLabel = "Bab",
  markdown = false,
): Heading | null {
  const text = line.trim().replace(/^\*\*(.+)\*\*$/, "$1").trim();
  if (!text || text.length > MAX_HEADING_LENGTH) return null;

  const numbered = NUMBERED_RE.exec(text);
  if (numbered) {
    const numRaw = numbered[2];
    const number = /^\d+$/.test(numRaw)
      ? Number(numRaw)
      : romanToNumber(numRaw);
    if (number !== null && number > 0) {
      return {
        label: NUMBERED_LABELS[numbered[1].toLowerCase()],
        number,
        title: cleanTitle(numbered[3] ?? ""),
        position: "body",
      };
    }
  }

  const special = SPECIAL_RE.exec(text);
  if (special) {
    const spec = SPECIAL_LABELS[special[1].toLowerCase()];
    return {
      label: spec.label,
      number: special[2] ? Number(special[2]) : null,
      title: cleanTitle(special[3] ?? ""),
      position: spec.position,
    };
  }

  const plain = PLAIN_NUMBERED_RE.exec(text);
  if (plain && (markdown || plain[2].length <= 80)) {
    return {
      label: defaultLabel,
      number: Number(plain[1]),
      title: cleanTitle(plain[2]),
      position: "body",
    };
  }

  if (markdown) {
    // "# Judul Bab" — a markdown heading that matched nothing above is
    // still a chapter, numbered sequentially by the caller.
    return { label: defaultLabel, number: null, title: cleanTitle(text), position: "body" };
  }
  return null;
}

function tidyBody(lines: string[]): string {
  return lines
    .join("\n")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Split manuscript text into chapters. Empty/whitespace input -> [].
 * Chapters with an empty body are kept (heading-only) so the preview
 * shows exactly what was detected; the UI may drop them on confirm.
 */
export function parseManuscript(
  rawText: string,
  options: ParseManuscriptOptions = {},
): ImportedChapter[] {
  const defaultLabel = options.defaultLabel?.trim() || "Bab";
  const text = (rawText ?? "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (!text.trim()) return [];

  const lines = text.split("\n");
  // A lone H1 above H2/H3 chapter headings is the book title, not a
  // chapter ("# Judul Novel" + "## Bab 1" …).
  const hasSubHeadings = lines.some((l) => /^#{2,3}\s+\S/.test(l.trim()));

  interface Draft extends Heading {
    bodyLines: string[];
  }
  const drafts: Draft[] = [];
  const preamble: string[] = [];
  let current: Draft | null = null;
  let skippedBookTitle = false;

  for (const line of lines) {
    const trimmed = line.trim();
    const md = /^(#{1,3})\s+(.+?)\s*#*$/.exec(trimmed);
    let heading: Heading | null = null;
    if (md) {
      if (md[1].length === 1 && hasSubHeadings && !current && !skippedBookTitle) {
        skippedBookTitle = true;
        continue;
      }
      heading = parseChapterHeading(md[2], defaultLabel, true);
    } else if (trimmed) {
      heading = parseChapterHeading(trimmed, defaultLabel, false);
    }

    if (heading) {
      current = { ...heading, bodyLines: [] };
      drafts.push(current);
    } else if (current) {
      current.bodyLines.push(line);
    } else {
      preamble.push(line);
    }
  }

  if (drafts.length === 0) {
    const body = tidyBody(lines);
    return [
      {
        label: defaultLabel,
        number: 1,
        title: options.fallbackTitle?.trim() ?? "",
        body,
        wordCount: countWords(body),
      },
    ];
  }

  // Preamble prose before the first heading becomes a Prolog; a short
  // title page (title/author lines) is dropped instead.
  const preambleBody = tidyBody(preamble);
  if (preambleBody && countWords(preambleBody) >= 20) {
    drafts.unshift({
      label: "Prolog",
      number: null,
      title: "",
      position: "front",
      bodyLines: preambleBody.split("\n"),
    });
  }

  // Assign numbers: explicit numbers win and move the sequential
  // counter; front matter is 0; back matter continues after the body.
  let next = 1;
  const chapters: ImportedChapter[] = drafts.map((draft) => {
    let number: number;
    if (draft.position === "front" && draft.number === null) {
      number = 0;
    } else if (draft.number !== null) {
      number = draft.number;
      if (draft.position === "body") next = Math.max(next, number + 1);
    } else {
      number = next;
      next += 1;
    }
    const body = tidyBody(draft.bodyLines);
    return {
      label: draft.label,
      number,
      title: draft.title,
      body,
      wordCount: countWords(body),
    };
  });
  return chapters;
}
