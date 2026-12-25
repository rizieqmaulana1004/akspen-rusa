// frontend/lib/dialogueTags.ts — dialogue-tag suggestions for the
// writing editor. Two entry points (Maulana, 2026-12-13):
//   1. Comma alone with no letter before it (paragraph start or
//      after a space) — dialogue is the most-used helper but ~ is
//      buried in phone keyboards, while , sits on the first page.
//      Opens the tag menu; choosing a tag inserts the ready-made
//      `"," {tag} ` format with the caret inside the quotes.
//      Esc/space cancels and leaves the literal comma.
//   2. After a closing dialogue quote with comma/period (," or ."
//      — straight or smart quotes): "Pergi sana," teriak Raka.
//   3. Comma typed AFTER the closing quote ("Pergi sana",) — same
//      tag menu, but insertion is just the tag: the author's own
//      comma moves inside the quote, no duplicated `,"`.
// A comma right after a letter/word is ordinary punctuation and
// never triggers. No character-name suggestion follows a tag —
// the author calls a character themselves via @ mention if wanted.
// Pure functions, unit tested in lib/dialogueTags.test.ts.

// Most common first; the menu is filterable, so a generous list is
// fine (Maulana asked whether the tags were complete — now 60 ID /
// 57 EN natural novel dialogue verbs).
export const DIALOGUE_TAGS_ID = [
  "kata",
  "tanya",
  "jawab",
  "sapa",
  "seru",
  "teriak",
  "bisik",
  "gumam",
  "desah",
  "bentak",
  "panggil",
  "sahut",
  "ujar",
  "celetuk",
  "keluh",
  "hardik",
  "tegur",
  "protes",
  "sindir",
  "bujuk",
  "tukas",
  "timpal",
  "sambung",
  "lanjut",
  "imbuh",
  "potong",
  "sela",
  "jerit",
  "pekik",
  "raung",
  "ratap",
  "rengek",
  "rintih",
  "mohon",
  "perintah",
  "larang",
  "ancam",
  "bantah",
  "sangkal",
  "tuduh",
  "ejek",
  "ledek",
  "puji",
  "canda",
  "gerutu",
  "dengus",
  "desis",
  "isak",
  "menangis",
  "tertawa",
  "papar",
  "ungkap",
  "akui",
  "janji",
  "ingatkan",
  "desak",
  "tegas",
  "setuju",
  "tolak",
  "ragu",
] as const;

export const DIALOGUE_TAGS_EN = [
  "said",
  "asked",
  "answered",
  "greeted",
  "exclaimed",
  "shouted",
  "whispered",
  "murmured",
  "sighed",
  "snapped",
  "called",
  "replied",
  "muttered",
  "hissed",
  "growled",
  "pleaded",
  "teased",
  "warned",
  "added",
  "continued",
  "retorted",
  "chimed",
  "resumed",
  "interrupted",
  "interjected",
  "screamed",
  "shrieked",
  "roared",
  "wailed",
  "whined",
  "groaned",
  "begged",
  "ordered",
  "forbade",
  "threatened",
  "objected",
  "denied",
  "accused",
  "mocked",
  "taunted",
  "praised",
  "joked",
  "grumbled",
  "snorted",
  "sobbed",
  "cried",
  "laughed",
  "explained",
  "revealed",
  "admitted",
  "promised",
  "reminded",
  "insisted",
  "asserted",
  "agreed",
  "refused",
  "hesitated",
] as const;

export type DialogueStage = "tag" | "comma" | "quoteComma";

export interface DialogueContext {
  stage: DialogueStage;
  /** Partial word typed so far (filter query), may be "". */
  query: string;
  /** Offset in the before-caret text where the query starts. */
  replaceStart: number;
}

export function dialogueTags(lang: string): readonly string[] {
  return lang === "en" ? DIALOGUE_TAGS_EN : DIALOGUE_TAGS_ID;
}

/**
 * Inspect text before the caret. Returns a context when:
 * - tag stage: right after `,"` / `."` (+ optional space + partial
 *   tag word), or
 * - comma stage: a comma with NO letter immediately before it
 *   (paragraph start, or after space/newline) + optional partial
 *   tag word typed to filter (,| ,ta|). A space right after the
 *   comma cancels — it stays literal punctuation.
 * Once a tag is chosen the flow ends — no name suggestion.
 */
export function detectDialogueContext(
  before: string,
  lang: string,
): DialogueContext | null {
  void lang;
  // Tag stage: ,"|  ," |  ," ta|
  const tagMatch = before.match(/[,.]["”](\s+)([\p{L}-]*)$/u);
  if (tagMatch) {
    return {
      stage: "tag",
      query: tagMatch[2],
      replaceStart: before.length - tagMatch[2].length,
    };
  }
  // Just typed the closing quote, no space yet: ,"|
  if (/[,.]["”]$/.test(before)) {
    return { stage: "tag", query: "", replaceStart: before.length };
  }
  // Quote-comma stage: "Pergi sana",|  ", |  ",te| — comma typed
  // after the closing quote. replaceStart points at the quote so
  // choosing a tag rewrites `",` into `," {tag} ` (comma moves
  // inside, never duplicated).
  const quoteCommaMatch = before.match(/["”],(\s*)([\p{L}-]{0,24})$/u);
  if (quoteCommaMatch) {
    return {
      stage: "quoteComma",
      query: quoteCommaMatch[2],
      replaceStart:
        before.length - quoteCommaMatch[1].length - quoteCommaMatch[2].length - 2,
    };
  }
  // Comma stage: ,| at start, or " ,|" / "\n,ta|" — the char before
  // the comma must be start-of-text or whitespace, never a letter,
  // so "kata," / "1,5" stay ordinary punctuation.
  const commaMatch = before.match(/(^|\s),([\p{L}-]{0,24})$/u);
  if (commaMatch) {
    return {
      stage: "comma",
      query: commaMatch[2],
      replaceStart: before.length - commaMatch[2].length - 1,
    };
  }
  return null;
}

export function filterDialogueTags(lang: string, query: string): string[] {
  const q = query.toLowerCase();
  const tags = dialogueTags(lang);
  if (!q) return [...tags];
  const starts = tags.filter((tag) => tag.startsWith(q));
  const contains = tags.filter((tag) => !tag.startsWith(q) && tag.includes(q));
  return [...starts, ...contains];
}

/** Text inserted when a tag is chosen (replaces the query). */
export function tagInsertText(tag: string, hadSpaceBefore: boolean): string {
  return `${hadSpaceBefore ? "" : " "}${tag} `;
}

/**
 * Replacement for `",` (+ spaces/query) when a tag is chosen in the
 * quote-comma stage: the author's comma moves inside the quote and
 * only the tag is added — `"Pergi sana",` + teriak becomes
 * `"Pergi sana," teriak `, never a duplicated `,"`.
 */
export function quoteCommaInsertText(quoteChar: string, tag: string): string {
  return `,${quoteChar} ${tag} `;
}

export interface DialogueTagInsertPlan {
  /** Chars immediately before the caret to remove first. */
  deleteBefore: number;
  /** Text to insert. */
  text: string;
  /** Caret offset inside the inserted text after insertion. */
  caretOffset: number;
}

/**
 * Ready-made `," {tag} ` insertion for lazy writers (Maulana).
 * - Empty/start: full template `"," {tag} ` (smart: `“,” {tag} `),
 *   caret inside the quotes so the author just types the dialogue.
 * - After dialogue text: appends `," {tag} `, caret at the end,
 *   ready for the author to type/@mention a name themselves.
 * - Already closed `,"` / `."`: only ` {tag} ` is added.
 */
export function planDialogueTagInsert(
  before: string,
  tag: string,
  smartQuotes: boolean,
): DialogueTagInsertPlan {
  const open = smartQuotes ? "“" : '"';
  const close = smartQuotes ? "”" : '"';
  if (before.trim().length === 0) {
    const text = `${open},${close} ${tag} `;
    return { deleteBefore: 0, text, caretOffset: 1 };
  }
  const closed = before.match(/[,]["”](\s*)$/);
  if (closed) {
    const spaces = closed[1].length;
    const text = spaces > 0 ? `${tag} ` : ` ${tag} `;
    return { deleteBefore: 0, text, caretOffset: text.length };
  }
  if (/["”]$/.test(before)) {
    const text = `,${close} ${tag} `;
    return { deleteBefore: 1, text, caretOffset: text.length };
  }
  if (/,$/.test(before)) {
    const text = `${close} ${tag} `;
    return { deleteBefore: 0, text, caretOffset: text.length };
  }
  const trailingSpaces = before.match(/\s+$/)?.[0].length ?? 0;
  const text = `,${close} ${tag} `;
  return { deleteBefore: trailingSpaces, text, caretOffset: text.length };
}
