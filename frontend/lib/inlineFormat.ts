// frontend/lib/inlineFormat.ts — one cycling inline-format button
// (Rizieq, 2026-12-18): bold, italic, and underline used to be
// separate toolbar buttons; now a single button cycles
// normal → tebal → miring → garis bawah → normal, and its
// icon+label show the active mode. The mode is exclusive: moving
// to the next mode turns the other two formats off, so the
// selection (or the next typed text) carries exactly one of them.
// Existing combined formatting in a chapter still renders and
// serializes as before — this only plans the toolbar clicks.
// Pure helpers, unit tested in inlineFormat.test.ts.

export type InlineFormatMode = "none" | "bold" | "italic" | "underline";

export interface InlineFormatMarks {
  bold: boolean;
  italic: boolean;
  underline: boolean;
}

/** Click cycle order: normal → tebal → miring → garis bawah → normal. */
export const INLINE_FORMAT_CYCLE: readonly InlineFormatMode[] = [
  "none",
  "bold",
  "italic",
  "underline",
];

export const INLINE_FORMAT_LABELS: Record<
  InlineFormatMode,
  { id: string; en: string }
> = {
  none: { id: "Normal", en: "Normal" },
  bold: { id: "Tebal", en: "Bold" },
  italic: { id: "Miring", en: "Italic" },
  underline: { id: "Garis bawah", en: "Underline" },
};

/**
 * The mode the button shows for the current marks. Combined marks
 * (older text can be bold+italic) report the furthest mode in the
 * cycle, so the next click moves past all of them instead of
 * re-applying one the text already has.
 */
export function inlineFormatMode(marks: InlineFormatMarks): InlineFormatMode {
  if (marks.underline) return "underline";
  if (marks.italic) return "italic";
  if (marks.bold) return "bold";
  return "none";
}

/** Next mode in the cycle. */
export function nextInlineFormatMode(
  current: InlineFormatMode,
): InlineFormatMode {
  const index = INLINE_FORMAT_CYCLE.indexOf(current);
  return INLINE_FORMAT_CYCLE[(index + 1) % INLINE_FORMAT_CYCLE.length];
}

/**
 * execCommand toggles that move the current marks to exactly the
 * next mode: every active format other than the target is toggled
 * off, and the target is toggled on unless it is already active
 * (combined marks). "none" only turns things off.
 */
export function inlineFormatCycleCommands(
  marks: InlineFormatMarks,
): Array<"bold" | "italic" | "underline"> {
  const next = nextInlineFormatMode(inlineFormatMode(marks));
  const commands: Array<"bold" | "italic" | "underline"> = [];
  for (const format of ["bold", "italic", "underline"] as const) {
    if (marks[format] && format !== next) commands.push(format);
  }
  if (next !== "none" && !marks[next]) commands.push(next);
  return commands;
}
