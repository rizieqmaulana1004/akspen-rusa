// Pure placement math for the paragraph-comment popover (ReaderClient).
// Desktop: side popover anchored to the clicked paragraph, flipped to the
// other side when space runs out, clamped inside the viewport.
// Mobile (< breakpoint): bottom sheet, handled by CSS in the component.

export interface RectLike {
  top: number;
  left: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface Placement {
  top: number;
  left: number;
  side: "right" | "left" | "below";
  /** Arrow offset (px) from the popover's top edge, pointing at the paragraph. */
  arrowTop: number;
}

export const POPOVER_WIDTH = 380;
export const POPOVER_GAP = 14;
export const VIEWPORT_MARGIN = 12;

export function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(max, Math.max(min, value));
}

export function placePopover(
  anchor: RectLike,
  popoverHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  width: number = POPOVER_WIDTH,
): Placement {
  const spaceRight = viewportWidth - anchor.right - POPOVER_GAP - VIEWPORT_MARGIN;
  const spaceLeft = anchor.left - POPOVER_GAP - VIEWPORT_MARGIN;

  let side: Placement["side"];
  let left: number;
  if (spaceRight >= width) {
    side = "right";
    left = anchor.right + POPOVER_GAP;
  } else if (spaceLeft >= width) {
    side = "left";
    left = anchor.left - POPOVER_GAP - width;
  } else if (viewportWidth >= 900) {
    // Reader column is centered, so on laptop widths neither margin fits
    // the full card: anchor to the paragraph's right edge, clamped into
    // the viewport (slight overlap of the text edge is fine and keeps
    // the popover visibly attached to the paragraph).
    side = "right";
    left = viewportWidth - width - VIEWPORT_MARGIN;
  } else {
    // Narrow screens: drop below the paragraph, horizontally clamped.
    side = "below";
    left = clamp(
      anchor.left,
      VIEWPORT_MARGIN,
      viewportWidth - width - VIEWPORT_MARGIN,
    );
  }

  const idealTop =
    side === "below" ? anchor.bottom + POPOVER_GAP : anchor.top - 8;
  const top = clamp(
    idealTop,
    VIEWPORT_MARGIN,
    viewportHeight - popoverHeight - VIEWPORT_MARGIN,
  );

  // Arrow aims at the paragraph's vertical center, kept inside the card.
  const anchorCenterY = anchor.top + Math.min(anchor.height, 64) / 2;
  const arrowTop = clamp(anchorCenterY - top, 20, Math.max(20, popoverHeight - 28));

  return { top, left, side, arrowTop };
}
