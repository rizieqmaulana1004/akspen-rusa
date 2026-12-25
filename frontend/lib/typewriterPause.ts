// frontend/lib/typewriterPause.ts — smart pause for the always-on
// typewriter centering (Maulana): centering must not fight manual
// review. Scrolling up by hand (wheel/touch/scrollbar/PageUp) or
// moving the caret into earlier text pauses centering so the author
// can read above freely; typing new text, returning the caret to
// the writing position (end of the chapter), or pressing End
// resumes it. No toggle UI — pause is automatic only.
// Pure functions, unit tested in lib/typewriterPause.test.ts.

export type TypewriterPauseEvent =
  | "manualScrollUp"
  | "caretEarlier"
  | "type"
  | "caretAtWritingPosition"
  | "pressEnd";

/** Next paused state after an event. */
export function nextTypewriterPaused(
  paused: boolean,
  event: TypewriterPauseEvent,
): boolean {
  switch (event) {
    case "manualScrollUp":
    case "caretEarlier":
      return true;
    case "type":
    case "caretAtWritingPosition":
    case "pressEnd":
      return false;
    default:
      return paused;
  }
}

/**
 * Is the caret at the writing position — the end of the last block,
 * where new text continues? blockIndex/blockCount count editor
 * blocks; offset/blockLength are caret position inside the block.
 */
export function isWritingPosition(
  blockIndex: number,
  blockCount: number,
  offset: number,
  blockLength: number,
): boolean {
  if (blockCount <= 0 || blockIndex < 0) return false;
  return blockIndex >= blockCount - 1 && offset >= blockLength;
}

/**
 * Did a scroll event come from the author dragging/scrolling up by
 * hand, rather than our own programmatic centering scroll?
 * lastProgrammaticAt is when centerCaretLine last scrolled.
 */
export function isManualScrollUp(
  scrollTop: number,
  lastScrollTop: number,
  now: number,
  lastProgrammaticAt: number,
): boolean {
  if (now - lastProgrammaticAt < 450) return false;
  return scrollTop < lastScrollTop - 4;
}
