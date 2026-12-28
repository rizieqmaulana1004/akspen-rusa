// Handoff from the editor to the dedicated preview page
// (/studio/write/[slug]/[chapter]/preview). The editor flushes its
// autosave, stashes the exact text being previewed here, and
// navigates; the preview page reads it so unsaved/new chapters and
// structured documents preview faithfully. Direct visits fall back
// to fetching the chapter from the API.
export interface ChapterPreviewPayload {
  novelTitle: string;
  heading: string;
  body: string;
  authorNote: string;
  wordCount: number;
  isChapter: boolean;
  isPublished: boolean;
  isLocked: boolean;
  /** Future schedule when the chapter is scheduled, else null/absent.
   *  isPublished/scheduledAt = status lapisan AKSPEN. */
  scheduledAt?: string | null;
  /** false = status publikasi belum termuat di editor; halaman
   *  preview memuatnya sendiri, badge tidak mengklaim draf. */
  statusKnown?: boolean;
  /** Live chapter previewing its unpublished pending draft (000082). */
  hasPendingEdit?: boolean;
}

export function chapterPreviewKey(slug: string, chapter: string): string {
  return `novelovia:chapterPreview:${slug}:${chapter}`;
}
