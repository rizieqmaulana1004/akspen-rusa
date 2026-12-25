// frontend/lib/symbolCommands.ts — symbol-trigger editor commands
// (Maulana, 2026-12-13): everything in the writing editor must be
// reachable by typing a symbol or tapping, never Ctrl-only, because
// phone writers have no Ctrl key.
//
//   /   command menu — every editor action (format, save, publish,
//       preview, focus, target, new chapter, bible,
//       settings, help, undo/redo, paragraph moves, inserts)
//   @   tokoh & kata mention (characters / frequent terms)
//   `   inline format menu — tebal/miring/garis bawah/coret applied
//       to the word before the caret, the selection, or toggled for
//       the text typed next
//   ~   dialogue & expression helpers — dialogue template, dialogue
//       tags (tanya/sapa/teriak…), em dash, ellipsis, scene breaks
//   ,"  dialogue-tag suggestions after a closing quote (existing,
//       lib/dialogueTags.ts)
//
// Pure functions, unit tested in lib/symbolCommands.test.ts.

export type SymbolTriggerKind = "slash" | "mention" | "format" | "tilde";

export interface SymbolTrigger {
  kind: SymbolTriggerKind;
  /** Filter text typed after the trigger char (may be ""). */
  query: string;
  /** Offset in the before-caret text where the trigger char sits. */
  start: number;
}

export type SymbolCommandGroup =
  | "format"
  | "chapter"
  | "bible"
  | "app"
  | "dialog"
  | "tag"
  | "insert"
  | "box";

export interface SymbolCommand {
  id: string;
  /** Aliases match filtering; shown only as a small hint, never primary. */
  aliases: readonly string[];
  /** i18n dictionary key for the label, resolved by the component. */
  labelKey: string;
  /** Menu section the command belongs to. */
  group: SymbolCommandGroup;
  /** Optional i18n key for a one-line plain-language description. */
  descKey?: string;
}

// ---------------------------------------------------------------------------
// Trigger detection
// ---------------------------------------------------------------------------

// Slash/tilde must start a "word" (block start, after whitespace or an
// opening punctuation) so prose like "dan/atau" or "~5 km" typed
// mid-sentence after a word never opens a menu. A space after the
// trigger closes the menu and leaves the char as literal text — that
// is the cancel path, same as Esc.
const SLASH_RE = /(^|[\s("“])\/([a-zA-Z-]{0,24})$/;
const TILDE_RE = /(^|[\s("“])~([a-zA-Z-]{0,24})$/;
// Backtick may sit right after a word (kata` → format "kata") or at a
// word boundary (toggle typing style). Query is letters/dashes only.
const BACKTICK_RE = /`([a-zA-Z-]{0,24})$/;
const MENTION_RE = /(^|[\s("“])@([^\s@]{0,40})$/;

/**
 * Inspect text before the caret (single text node, as the editor
 * calls it). Returns the active symbol trigger, if any. Mention wins
 * over the others because its query may contain trigger chars.
 */
export function detectSymbolTrigger(before: string): SymbolTrigger | null {
  const mention = before.match(MENTION_RE);
  if (mention) {
    return {
      kind: "mention",
      query: mention[2],
      start: before.length - mention[2].length - 1,
    };
  }
  const slash = before.match(SLASH_RE);
  if (slash) {
    return {
      kind: "slash",
      query: slash[2],
      start: before.length - slash[2].length - 1,
    };
  }
  const tilde = before.match(TILDE_RE);
  if (tilde) {
    return {
      kind: "tilde",
      query: tilde[2],
      start: before.length - tilde[2].length - 1,
    };
  }
  const backtick = before.match(BACKTICK_RE);
  if (backtick) {
    // A backtick that is part of a markdown-ish ``code`` run or sits
    // after another backtick stays literal.
    const start = before.length - backtick[1].length - 1;
    if (start > 0 && before[start - 1] === "`") return null;
    return { kind: "format", query: backtick[1], start };
  }
  return null;
}

/** Word immediately before `end` in `text` (for `format-word). */
export function wordBefore(
  text: string,
  end: number,
): { word: string; start: number } | null {
  const slice = text.slice(0, end);
  const match = slice.match(/[\p{L}\p{N}'’-]+$/u);
  if (!match) return null;
  return { word: match[0], start: end - match[0].length };
}

// ---------------------------------------------------------------------------
// Command catalogs
// ---------------------------------------------------------------------------

/** `/` — every editor action, grouped format → chapter → app. */
export const SLASH_COMMANDS: readonly SymbolCommand[] = [
  { id: "bold", aliases: ["tebal", "bold"], labelKey: "wrBold", group: "format" },
  { id: "italic", aliases: ["miring", "italic"], labelKey: "wrItalic", group: "format" },
  { id: "underline", aliases: ["garis-bawah", "underline", "garisbawah"], labelKey: "wrUnderline", group: "format" },
  { id: "strike", aliases: ["coret", "strike", "strikethrough"], labelKey: "wrStrike", group: "format" },
  { id: "heading", aliases: ["judul", "heading"], labelKey: "wrHeading", group: "format" },
  { id: "quote", aliases: ["kutipan", "quote"], labelKey: "wrQuote", group: "format" },
  { id: "divider", aliases: ["pemisah", "divider"], labelKey: "wrDivider", group: "format", descKey: "wrDividerDesc" },
  { id: "dialogue", aliases: ["dialog", "dialogue"], labelKey: "wrInsertDialogue", group: "dialog", descKey: "wrDialogueTemplateDesc" },
  { id: "boxChat", aliases: ["chat", "pesan", "message"], labelKey: "wrBoxChat", group: "box", descKey: "wrBoxChatDesc" },
  { id: "boxDocument", aliases: ["dokumen", "surat", "kontrak", "document", "letter", "contract"], labelKey: "wrBoxDocument", group: "box", descKey: "wrBoxDocumentDesc" },
  { id: "boxSystem", aliases: ["sistem", "notifikasi", "system", "notification"], labelKey: "wrBoxSystem", group: "box", descKey: "wrBoxSystemDesc" },
  { id: "boxNote", aliases: ["catatan", "diari", "note", "diary"], labelKey: "wrBoxNote", group: "box", descKey: "wrBoxNoteDesc" },
  { id: "save", aliases: ["simpan", "save"], labelKey: "wrSaveNow", group: "chapter" },
  { id: "publish", aliases: ["terbit", "publish"], labelKey: "wrPublish", group: "chapter" },
  { id: "preview", aliases: ["pratinjau", "preview"], labelKey: "wrPreview", group: "chapter" },
  { id: "newChapter", aliases: ["bab-baru", "new-chapter", "babbaru"], labelKey: "wrSlashNewChapter", group: "chapter" },
  { id: "settings", aliases: ["pengaturan", "settings"], labelKey: "wrSettings", group: "app" },
  { id: "character", aliases: ["tokoh", "karakter", "character"], labelKey: "wrBibleKindCharacter", group: "bible" },
  { id: "term", aliases: ["kata", "istilah", "term", "word"], labelKey: "wrBibleKindTerm", group: "bible" },
  { id: "bible", aliases: ["tokoh-kata", "tokoh", "kata"], labelKey: "wrBible", group: "bible" },
  { id: "focus", aliases: ["fokus", "focus"], labelKey: "wrFocus", group: "app", descKey: "wrFocusDesc" },
  { id: "undo", aliases: ["urungkan", "undo"], labelKey: "wrUndo", group: "app" },
  { id: "redo", aliases: ["ulangi", "redo"], labelKey: "wrRedo", group: "app" },
  { id: "duplicate", aliases: ["duplikat", "duplicate"], labelKey: "wrDuplicateParagraph", group: "app" },
  { id: "moveUp", aliases: ["naik", "move-up"], labelKey: "wrMoveUp", group: "app" },
  { id: "moveDown", aliases: ["turun", "move-down"], labelKey: "wrMoveDown", group: "app" },
  { id: "help", aliases: ["bantuan", "help"], labelKey: "wrHelpTitle", group: "app" },
] as const;

/** Backtick — inline formatting for word/selection/next typing. */
export const FORMAT_COMMANDS: readonly SymbolCommand[] = [
  { id: "bold", aliases: ["tebal", "bold"], labelKey: "wrBold", group: "format" },
  { id: "italic", aliases: ["miring", "italic"], labelKey: "wrItalic", group: "format" },
  { id: "underline", aliases: ["garis-bawah", "underline", "garisbawah"], labelKey: "wrUnderline", group: "format" },
  { id: "strike", aliases: ["coret", "strike", "strikethrough"], labelKey: "wrStrike", group: "format" },
] as const;

/**
 * `~` — dialogue & expression helpers. Dialogue tags are passed in
 * from lib/dialogueTags.ts so the list stays in one place; choosing
 * a tag inserts `tag ` ready for a character name (or @mention).
 */
export function tildeCommands(
  dialogueTagList: readonly string[],
): SymbolCommand[] {
  const tags = dialogueTagList.map((tag) => ({
    id: `tag:${tag}`,
    aliases: [tag],
    labelKey: `tag:${tag}`,
    group: "tag" as const,
  }));
  return [
    { id: "dialogue", aliases: ["dialog", "dialogue"], labelKey: "wrInsertDialogue", group: "dialog", descKey: "wrDialogueTemplateDesc" },
    ...tags,
    { id: "emdash", aliases: ["emdash", "dash", "strip"], labelKey: "wrInsertEmDash", group: "insert", descKey: "wrEmDashDesc" },
    { id: "ellipsis", aliases: ["ellipsis", "titik"], labelKey: "wrInsertEllipsis", group: "insert", descKey: "wrEllipsisDesc" },
    { id: "divider", aliases: ["pemisah", "divider", "adegan"], labelKey: "wrDivider", group: "insert", descKey: "wrDividerDesc" },
    { id: "ornament", aliases: ["ornamen", "ornament", "bintang"], labelKey: "wrInsertOrnament", group: "insert", descKey: "wrOrnamentDesc" },
  ];
}

/** Text a tilde command inserts (divider/ornament handled as blocks). */
export function tildeInsertText(id: string, smartQuotes: boolean): string | null {
  if (id === "dialogue") return smartQuotes ? "“”" : '""';
  if (id === "emdash") return "—";
  if (id === "ellipsis") return "…";
  if (id.startsWith("tag:")) return `${id.slice(4)} `;
  return null;
}

/** Filter a catalog by typed query (prefix matches first). */
export function filterCommands(
  commands: readonly SymbolCommand[],
  query: string,
): SymbolCommand[] {
  const q = query.toLowerCase();
  if (!q) return [...commands];
  const starts = commands.filter((cmd) =>
    cmd.aliases.some((alias) => alias.startsWith(q)),
  );
  const contains = commands.filter(
    (cmd) =>
      !starts.includes(cmd) &&
      cmd.aliases.some((alias) => alias.includes(q)),
  );
  return [...starts, ...contains];
}

/** Alias shown as menu hint, in the UI language (aliases are ID-first). */
export function aliasHint(cmd: SymbolCommand, lang: "id" | "en"): string {
  if (lang === "en" && cmd.aliases.length > 1) return cmd.aliases[1];
  return cmd.aliases[0] ?? cmd.id;
}

/** Trigger char shown in menus/help for each kind. */
export const TRIGGER_CHAR: Record<SymbolTriggerKind, string> = {
  slash: "/",
  mention: "@",
  format: "`",
  tilde: "~",
};
