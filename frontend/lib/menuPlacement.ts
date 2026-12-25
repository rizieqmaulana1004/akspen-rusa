// Pure placement math for caret-anchored editor menus (slash / @ /
// dialogue / name suggest). The menu flips above the caret when the
// space below is too small, its max-height is capped to the space
// actually available on the chosen side, and x is clamped inside
// the viewport — so it can never overflow the bottom/right edge
// (audit 980x587 + mobile widths). Unit tested in
// menuPlacement.test.ts.

export interface MenuPlacement {
  x: number;
  y: number;
  maxHeight: number;
  flipped: boolean;
}

export const MENU_MARGIN = 8;
export const MENU_GAP = 6;

export function placeMenu(
  anchor: { left: number; top: number; bottom: number },
  viewportWidth: number,
  viewportHeight: number,
  menuWidth = 320,
  preferredMaxHeight = 320,
): MenuPlacement {
  const width = Math.min(menuWidth, Math.max(0, viewportWidth - MENU_MARGIN * 2));
  const x = Math.max(
    MENU_MARGIN,
    Math.min(anchor.left, viewportWidth - width - MENU_MARGIN),
  );
  const spaceBelow = viewportHeight - anchor.bottom - MENU_GAP - MENU_MARGIN;
  const spaceAbove = anchor.top - MENU_GAP - MENU_MARGIN;
  // Flip up only when below cannot show a useful slice and above is
  // roomier; otherwise stay below with a capped height.
  const flipped = spaceBelow < 180 && spaceAbove > spaceBelow;
  const available = flipped ? spaceAbove : spaceBelow;
  const maxHeight = Math.max(96, Math.min(preferredMaxHeight, available));
  const y = flipped
    ? Math.max(MENU_MARGIN, anchor.top - MENU_GAP - maxHeight)
    : Math.max(
        MENU_MARGIN,
        Math.min(anchor.bottom + MENU_GAP, viewportHeight - MENU_MARGIN - maxHeight),
      );
  return { x, y, maxHeight, flipped };
}

/** Group order for the slash menu so category headings never repeat. */
export const MENU_GROUP_ORDER = [
  "format",
  "dialog",
  "tag",
  "insert",
  "box",
  "bible",
  "chapter",
  "app",
] as const;

/**
 * Stable-sort commands by group order (unknown groups last, original
 * order kept inside a group). Extra commands appended after the base
 * list used to interleave groups, repeating category headings.
 */
export function sortCommandsByGroup<T extends { group: string }>(
  commands: readonly T[],
): T[] {
  const rank = (group: string) => {
    const i = (MENU_GROUP_ORDER as readonly string[]).indexOf(group);
    return i === -1 ? MENU_GROUP_ORDER.length : i;
  };
  return commands
    .map((command, index) => ({ command, index }))
    .sort(
      (a, b) =>
        rank(a.command.group) - rank(b.command.group) || a.index - b.index,
    )
    .map(({ command }) => command);
}
