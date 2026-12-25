// frontend/lib/resumePosition.ts — "resume exactly where I left":
// caret position (block index + offset inside the block, matching the
// editor's block-per-paragraph DOM) plus the writing column's
// scrollTop, persisted per author + novel + page in localStorage.
// Pure helpers only (unit tested in lib/resumePosition.test.ts); the
// component owns DOM reads/writes and storage I/O.
//
// Page key is the chapter number ("12") or "doc-<uuid>" for private
// free-text documents, so positions never leak across pages.

export interface ResumePosition {
  /** Index of the caret's block among the editor's children. */
  blockIndex: number;
  /** Character offset of the caret inside that block's text. */
  caretOffset: number;
  /** Writing column scrollTop in px. */
  scrollTop: number;
  /** False for structured docs (outline/structure): scroll only. */
  hasCaret: boolean;
  /** Epoch ms of the last save (diagnostics / future pruning). */
  updatedAt: number;
}

function nonNegativeInt(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.max(0, Math.floor(value));
}

/** Coerce unknown input into a valid position, or null if unusable. */
export function normalizeResumePosition(input: unknown): ResumePosition | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const raw = input as Record<string, unknown>;
  const blockIndex = nonNegativeInt(raw.blockIndex);
  const caretOffset = nonNegativeInt(raw.caretOffset);
  const scrollTop =
    typeof raw.scrollTop === "number" && Number.isFinite(raw.scrollTop)
      ? Math.max(0, raw.scrollTop)
      : null;
  if (blockIndex === null || caretOffset === null || scrollTop === null) {
    return null;
  }
  return {
    blockIndex,
    caretOffset,
    scrollTop,
    hasCaret: raw.hasCaret !== false,
    updatedAt: nonNegativeInt(raw.updatedAt) ?? 0,
  };
}

/**
 * Clamp a saved position to the document as it exists now (the author
 * may have edited the chapter on another device meanwhile): block
 * index into range, caret offset to that block's text length.
 * Returns null when there are no blocks to land in.
 */
export function clampResumePosition(
  position: ResumePosition,
  blockCount: number,
  blockTextLength: (blockIndex: number) => number,
): ResumePosition | null {
  if (blockCount <= 0) return null;
  const blockIndex = Math.min(position.blockIndex, blockCount - 1);
  const maxOffset = Math.max(0, blockTextLength(blockIndex));
  return {
    ...position,
    blockIndex,
    caretOffset: Math.min(position.caretOffset, maxOffset),
  };
}

/** localStorage key: per author (device fallback) + novel + page. */
export function resumeStorageKey(
  userId: string | null | undefined,
  slug: string,
  pageKey: string,
): string {
  const id = userId?.trim() || "device";
  return `novelovia-write-resume:${id}:${slug}:${pageKey}`;
}

/** Pin selection key: which document/Tokoh is pinned beside a novel. */
export function pinStorageKey(
  userId: string | null | undefined,
  slug: string,
): string {
  const id = userId?.trim() || "device";
  return `novelovia-write-pin:${id}:${slug}`;
}

export type PinSelection =
  | { kind: "document"; documentId: string }
  | { kind: "bible" };

export function parsePinSelection(raw: string | null): PinSelection | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed.kind === "bible") return { kind: "bible" };
    if (
      parsed.kind === "document" &&
      typeof parsed.documentId === "string" &&
      parsed.documentId.trim()
    ) {
      return { kind: "document", documentId: parsed.documentId };
    }
    return null;
  } catch {
    return null;
  }
}

export function parseResumePosition(raw: string | null): ResumePosition | null {
  if (!raw) return null;
  try {
    return normalizeResumePosition(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function serializeResumePosition(position: ResumePosition): string {
  return JSON.stringify(position);
}

/** True when two positions are close enough that re-saving is noise. */
export function sameResumePosition(
  a: ResumePosition | null,
  b: ResumePosition | null,
): boolean {
  if (!a || !b) return a === b;
  return (
    a.blockIndex === b.blockIndex &&
    a.caretOffset === b.caretOffset &&
    Math.abs(a.scrollTop - b.scrollTop) < 1 &&
    a.hasCaret === b.hasCaret
  );
}
