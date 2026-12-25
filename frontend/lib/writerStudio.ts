// Writer studio tabs (Maulana, 2026-12-17): Beranda | Karya |
// Statistik, replacing the five-section StudioShell taxonomy for
// the writer only. Legacy ?section= links map onto the new tabs so
// old bookmarks still land somewhere sensible.

export type WriterTab = "home" | "works" | "stats" | "offers";

export type WriterPart =
  | "readers"
  | "reader-analysis"
  | "manage"
  | "income"
  | "analysis"
  | "schedule"
  | "work-analysis"
  | "performance"
  // Tab Penawaran sections (2026-12-24): fanfic inbox + author
  // cover/audio bid decisions live there, not under Karya.
  | "fanfic"
  | "cover"
  | "audio";

export interface WriterLocation {
  tab: WriterTab;
  part: WriterPart | null;
}

const TABS: WriterTab[] = ["home", "works", "stats", "offers"];

/** Resolve tab/part from URL params, incl. legacy section/view. */
export function resolveWriterLocation(
  tabParam: string | null,
  partParam: string | null,
  sectionParam: string | null,
  viewParam: string | null,
): WriterLocation {
  // Fanshub moved to Chat (2026-12-18); legacy comment links
  // redirect there via legacyFanshubChatUrl, this is only the
  // fallback landing if that redirect is skipped.
  if (viewParam === "comments") return { tab: "works", part: "schedule" };
  if (viewParam === "dashboard") return { tab: "works", part: "manage" };
  if (viewParam === "earnings") return { tab: "stats", part: "income" };
  // Profil & Portofolio removed 2026-12-18; Performa novel now lives
  // on tab Karya, so old profile links land there.
  if (partParam === "profile" || partParam === "performance")
    return { tab: "works", part: "performance" };
  // Fanfic/cover/audio decisions sit on tab Penawaran; legacy
  // ?tab=works&part=fanfic links land there too instead of
  // dropping the part on the Karya tab.
  if (
    partParam === "fanfic" ||
    partParam === "cover" ||
    partParam === "audio"
  )
    return { tab: "offers", part: partParam };
  if (tabParam && (TABS as string[]).includes(tabParam)) {
    return {
      tab: tabParam as WriterTab,
      part: isWriterPart(partParam) ? partParam : null,
    };
  }
  switch (sectionParam) {
    case "queue":
      return { tab: "works", part: "schedule" };
    case "workspace":
      return { tab: "works", part: "manage" };
    case "jobs":
      return { tab: "works", part: "manage" };
    case "profile":
      return { tab: "works", part: "performance" };
    case "earnings":
      return { tab: "stats", part: "income" };
    default:
      return { tab: "home", part: null };
  }
}

function isWriterPart(value: string | null): value is WriterPart {
  return (
    value === "readers" ||
    value === "reader-analysis" ||
    value === "manage" ||
    value === "income" ||
    value === "analysis" ||
    value === "schedule" ||
    value === "work-analysis" ||
    value === "performance" ||
    value === "fanfic" ||
    value === "cover" ||
    value === "audio"
  );
}

/**
 * Legacy Fanshub deep links (section=queue, view=comments,
 * part=fanshub). Fanshub left Pesan (Rizieq, 2026-12-20), so
 * they land on the plain inbox. Returns the chat URL, or null
 * when the params are not a Fanshub link.
 */
export function legacyFanshubChatUrl(
  partParam: string | null,
  sectionParam: string | null,
  viewParam: string | null,
): string | null {
  if (
    partParam === "fanshub" ||
    sectionParam === "queue" ||
    viewParam === "comments"
  ) {
    return "/chat";
  }
  return null;
}

export function writerLocationUrl(loc: WriterLocation): string {
  const params = new URLSearchParams({ tab: loc.tab });
  if (loc.part) params.set("part", loc.part);
  return `/studio/writer?${params.toString()}`;
}

/** Kelola Karya table: 10 rows per page (Maulana, 2026-12-17). */
export const WORKS_PAGE_SIZE = 10;

export function pageCount(total: number, pageSize = WORKS_PAGE_SIZE): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

export function clampPage(page: number, total: number, pageSize = WORKS_PAGE_SIZE): number {
  return Math.min(Math.max(1, page), pageCount(total, pageSize));
}

export function pageSlice<T>(rows: readonly T[], page: number, pageSize = WORKS_PAGE_SIZE): T[] {
  const current = clampPage(page, rows.length, pageSize);
  return rows.slice((current - 1) * pageSize, current * pageSize);
}

/**
 * Page-number window for << < 1 2 3 4 > >>: up to `size` numbers,
 * centered on the current page, clamped to [1, totalPages].
 */
export function paginationWindow(
  current: number,
  totalPages: number,
  size = 4,
): number[] {
  if (totalPages <= size) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  let start = current - Math.floor(size / 2);
  start = Math.max(1, Math.min(start, totalPages - size + 1));
  return Array.from({ length: size }, (_, i) => start + i);
}

/** Word count for the 200-word synopsis limit (whitespace split). */
export function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed === "" ? 0 : trimmed.split(/\s+/).length;
}

export const SYNOPSIS_MAX_WORDS = 200;
export const TITLE_MAX_WORDS = 15;

/**
 * "Lanjutkan Menulis" chapter, one logic for the Studio gate
 * and Studio Penulis (audit 2026-12-24: the gate said "Bab
 * baru" for a novel with a draft chapter 12 because it never
 * loaded chapters and ignored latestChapterNumber).
 * Returns the chapter number as a string, "new" only when the
 * novel really has no chapters, or null when chapters exist
 * but their numbers are unknown yet (fetch failed) — the UI
 * must not claim "Bab baru" then.
 */
export function resolveContinueChapter(input: {
  /** Chapter from the editor's last-write marker, if any. */
  lastChapter: string | null;
  /** All chapter numbers of the novel (drafts included). */
  chapterNumbers: readonly number[];
  /** Latest PUBLISHED chapter number, when known. */
  latestChapterNumber: number | null;
  /** Published + draft chapter count from the novel row. */
  totalChapters: number;
}): string | null {
  const numbers = input.chapterNumbers.filter(
    (n) => Number.isInteger(n) && n > 0,
  );
  const last =
    input.lastChapter && /^\d+$/.test(input.lastChapter)
      ? Number.parseInt(input.lastChapter, 10)
      : null;
  if (numbers.length > 0) {
    // A stale marker (chapter deleted, or "new") falls back to
    // the highest existing chapter, drafts included.
    if (last !== null && numbers.includes(last)) return String(last);
    return String(Math.max(...numbers));
  }
  if (input.totalChapters <= 0) return "new";
  // Chapter list unavailable: trust the marker (it may point at
  // a draft past the latest published), else latest published.
  if (last !== null) return String(last);
  if (input.latestChapterNumber !== null && input.latestChapterNumber > 0)
    return String(input.latestChapterNumber);
  return null;
}
