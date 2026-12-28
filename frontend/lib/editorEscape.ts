// frontend/lib/editorEscape.ts — escape paragraphs around boxed
// templates (Rizieq, 2026-12-18): when a text box (chat/document/
// system/note/status), a divider, or a chapter image is the
// first/last block — or two
// of them sit side by side — there is no normal paragraph to click
// into, so the caret stays trapped inside the box and narration
// cannot continue. The editor therefore keeps an empty paragraph
// in those slots. It is editor-only chrome: the serializer drops
// empty blocks, so the stored body never accumulates blank lines.
//
// Pure functions, unit tested in lib/editorEscape.test.ts.

/** Block kinds the caret cannot type narration into directly. */
export const ESCAPE_BLOCK_KINDS: readonly string[] = [
  "chat",
  "document",
  "system",
  "note",
  "status",
  "divider",
  // Gambar bab: blok non-editable, kursor tidak bisa masuk.
  "image",
];

export function isEscapeBlockKind(kind: string | undefined | null): boolean {
  return kind !== undefined && kind !== null && ESCAPE_BLOCK_KINDS.includes(kind);
}

/**
 * Which slots need an empty escape paragraph. Returns one boolean
 * per slot: slot i sits before block i, slot kinds.length after the
 * last block. A slot needs a paragraph when it is at an edge next
 * to a box/divider, or squeezed between two boxes/dividers.
 */
export function escapeParagraphSlots(kinds: readonly string[]): boolean[] {
  const slots: boolean[] = [];
  for (let slot = 0; slot <= kinds.length; slot++) {
    const before = slot > 0 ? kinds[slot - 1] : undefined;
    const after = slot < kinds.length ? kinds[slot] : undefined;
    if (before === undefined) slots.push(isEscapeBlockKind(after));
    else if (after === undefined) slots.push(isEscapeBlockKind(before));
    else slots.push(isEscapeBlockKind(before) && isEscapeBlockKind(after));
  }
  return slots;
}

/**
 * Slot a blank-area click at vertical position y belongs to, given
 * each block's top/bottom edges in the same coordinate space.
 * Clicks above the first block → slot 0, below the last → last
 * slot, in a gap → the slot between the neighbouring blocks.
 */
export function blankClickSlot(
  edges: readonly { top: number; bottom: number }[],
  y: number,
): number {
  for (let i = 0; i < edges.length; i++) {
    if (y < edges[i].top) return i;
    if (y <= edges[i].bottom) return y - edges[i].top < edges[i].bottom - y ? i : i + 1;
  }
  return edges.length;
}
