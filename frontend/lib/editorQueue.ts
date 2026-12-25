// Editor queue + workspace helpers (Studio Editor/Translator batch).
//
// The dashboard endpoint (GET /author/editor-dashboard) now also
// carries per-book queue terms: contract deadline_at,
// revisions_included/used, and milestone rows with the structured
// reject reason/category — so the studio queue (deadline, status,
// revision) renders without a fetch per contract. This module owns
// that richer mapping (lib/api.ts keeps the older shape for other
// callers) plus the pure workspace logic: paragraph anchors,
// changed-paragraph diffing for suggestions, literal find/replace on
// the WORKING copy (never the author's text), and termbase
// consistency flags.

// authFetch is imported lazily inside fetch helpers so the pure
// logic stays unit-testable under plain node --test.
async function authFetch<T>(path: string): Promise<T> {
  const api = await import("./api");
  return api.authFetch<T>(path);
}

import {
  toEditorChapterReview,
  type EditorChapterReview,
} from "./roleWorkflows.ts";

export type { EditorChapterReview };

export interface QueueMilestone {
  id: string;
  chapterNumber: number;
  wordCount: number;
  amountCoins: number;
  status: "delivered" | "accepted" | "rejected";
  deliveredAt: string | null;
  acceptedAt: string | null;
  rejectReason: string;
  rejectCategory: string;
  rejectedAt: string | null;
}

export interface QueueChapter {
  id: string;
  number: number;
  title: string;
  isPublished: boolean;
  isLocked: boolean;
  wordCount: number;
  pendingSuggestions: number;
  myPendingSuggestions: number;
  updatedAt: string;
}

export interface QueueBook {
  contractId: string;
  role: "editor" | "translator";
  contractType: string;
  status: string;
  novel: { id: string; slug: string; title: string; language: string };
  sourceNovel: { id: string; slug: string; title: string; language: string } | null;
  writer: { id: string; displayName: string };
  terms: {
    scheme: string;
    pricePer1000Words: number | null;
    revenueSharePercent: number | null;
    retainerCoinsPerMonth: number;
    chaptersCount: number;
    sourceLanguage: string;
    targetLanguage: string | null;
    platformFeePercent: number;
    escrow: { total: number; released: number; refunded: number; held: number };
    startedAt: string;
    endedAt: string | null;
  };
  chapters: QueueChapter[];
  /** Contract-scoped work chapters from the dashboard
   * (contract_chapters); absent on an older backend — the queue
   * then scopes `chapters` itself (see scopedQueueChapters). */
  contractChapters?: QueueChapter[];
  deadlineAt: string | null;
  revisionsIncluded: number;
  revisionsUsed: number;
  milestones: QueueMilestone[];
  editorReviews: EditorChapterReview[];
  pendingSuggestions: number;
  stats: { proposed: number; accepted: number; rejected: number; pending: number; orphaned: number };
  earningsCoins: number;
}

/** Statistik Tawaran & Penerimaan Job (Rizieq, 2026-12-21):
 * editor tidak punya statistik pembaca — Statistik isinya
 * pendapatan + tawaran job, Analisis per karya juga sama. */
export interface JobOfferTotals {
  role: "editor" | "translator";
  offers: number;
  pending: number;
  accepted: number;
  rejected: number;
  withdrawn: number;
  contractsActive: number;
  contractsCompleted: number;
  contractsCancelled: number;
}

export interface JobOfferPoint {
  date: string;
  role: "editor" | "translator";
  sent: number;
  accepted: number;
  rejected: number;
}

export interface JobOfferWork {
  novel: { id: string; slug: string; title: string; language: string };
  role: "editor" | "translator";
  offers: number;
  pending: number;
  accepted: number;
  rejected: number;
  withdrawn: number;
  contractsActive: number;
  contractsCompleted: number;
  lastOfferAt: string | null;
}

export interface JobOfferStats {
  totals: JobOfferTotals[];
  series: JobOfferPoint[];
  byWork: JobOfferWork[];
}

export const EMPTY_JOB_STATS: JobOfferStats = {
  totals: [],
  series: [],
  byWork: [],
};

/** Tingkat penerimaan tawaran: diterima dari yang sudah diputuskan
 * penulis (diterima + ditolak); null bila belum ada keputusan. */
export function jobAcceptanceRate(row: {
  accepted: number;
  rejected: number;
}): number | null {
  const decided = row.accepted + row.rejected;
  return decided > 0 ? Math.round((row.accepted / decided) * 100) : null;
}

/** Gabung total tawaran untuk peran yang tampil di studio ini. */
export function sumJobTotals(
  totals: JobOfferTotals[],
  roleFilter: "all" | "editor" | "translator",
): Omit<JobOfferTotals, "role"> {
  const rows =
    roleFilter === "all" ? totals : totals.filter((r) => r.role === roleFilter);
  return rows.reduce(
    (acc, r) => ({
      offers: acc.offers + r.offers,
      pending: acc.pending + r.pending,
      accepted: acc.accepted + r.accepted,
      rejected: acc.rejected + r.rejected,
      withdrawn: acc.withdrawn + r.withdrawn,
      contractsActive: acc.contractsActive + r.contractsActive,
      contractsCompleted: acc.contractsCompleted + r.contractsCompleted,
      contractsCancelled: acc.contractsCancelled + r.contractsCancelled,
    }),
    {
      offers: 0,
      pending: 0,
      accepted: 0,
      rejected: 0,
      withdrawn: 0,
      contractsActive: 0,
      contractsCompleted: 0,
      contractsCancelled: 0,
    },
  );
}

export interface EditorQueueData {
  books: QueueBook[];
  stats: QueueBook["stats"];
  jobs: JobOfferStats;
  earnings: { totalEarned: number; byKind: { escrowRelease: number; revenueShare: number; retainer: number } };
}

interface ApiMilestone {
  id: string;
  chapter_number: number;
  word_count?: number;
  amount_coins?: number;
  status: string;
  delivered_at?: string | null;
  accepted_at?: string | null;
  reject_reason?: string;
  reject_category?: string;
  rejected_at?: string | null;
}

export function toQueueMilestone(m: ApiMilestone): QueueMilestone {
  return {
    id: m.id,
    chapterNumber: m.chapter_number,
    wordCount: m.word_count ?? 0,
    amountCoins: m.amount_coins ?? 0,
    status: m.status === "accepted" || m.status === "rejected" ? m.status : "delivered",
    deliveredAt: m.delivered_at ?? null,
    acceptedAt: m.accepted_at ?? null,
    rejectReason: m.reject_reason ?? "",
    rejectCategory: m.reject_category ?? "",
    rejectedAt: m.rejected_at ?? null,
  };
}

function toQueueChapter(c: Record<string, any>): QueueChapter {
  return {
    id: c.id,
    number: c.number,
    title: c.title,
    isPublished: Boolean(c.is_published),
    isLocked: Boolean(c.is_locked),
    wordCount: c.word_count ?? 0,
    pendingSuggestions: c.pending_suggestions ?? 0,
    myPendingSuggestions: c.my_pending_suggestions ?? 0,
    updatedAt: c.updated_at ?? "",
  };
}

/** Richer dashboard mapping; missing queue fields (older backend)
 * degrade to null/empty instead of breaking the studio. */
export async function fetchEditorQueue(): Promise<EditorQueueData> {
  const data = await authFetch<{ dashboard: Record<string, unknown> }>(
    "/api/v1/author/editor-dashboard",
  );
  const dash = (data.dashboard ?? {}) as {
    books?: Record<string, unknown>[];
    stats?: Record<string, number>;
    jobs?: {
      totals?: Record<string, any>[];
      series?: Record<string, any>[];
      by_work?: Record<string, any>[];
    };
    earnings?: { total_earned?: number; by_kind?: Record<string, number> };
  };
  const jobRole = (r: unknown): "editor" | "translator" =>
    r === "translator" ? "translator" : "editor";
  const jobs: JobOfferStats = {
    totals: (dash.jobs?.totals ?? []).map((r) => ({
      role: jobRole(r.role),
      offers: r.offers ?? 0,
      pending: r.pending ?? 0,
      accepted: r.accepted ?? 0,
      rejected: r.rejected ?? 0,
      withdrawn: r.withdrawn ?? 0,
      contractsActive: r.contracts_active ?? 0,
      contractsCompleted: r.contracts_completed ?? 0,
      contractsCancelled: r.contracts_cancelled ?? 0,
    })),
    series: (dash.jobs?.series ?? []).map((r) => ({
      date: r.date ?? "",
      role: jobRole(r.role),
      sent: r.sent ?? 0,
      accepted: r.accepted ?? 0,
      rejected: r.rejected ?? 0,
    })),
    byWork: (dash.jobs?.by_work ?? []).map((r) => ({
      novel: r.novel,
      role: jobRole(r.role),
      offers: r.offers ?? 0,
      pending: r.pending ?? 0,
      accepted: r.accepted ?? 0,
      rejected: r.rejected ?? 0,
      withdrawn: r.withdrawn ?? 0,
      contractsActive: r.contracts_active ?? 0,
      contractsCompleted: r.contracts_completed ?? 0,
      lastOfferAt: r.last_offer_at ?? null,
    })),
  };
  const stats = (s?: Record<string, number>) => ({
    proposed: s?.proposed ?? 0,
    accepted: s?.accepted ?? 0,
    rejected: s?.rejected ?? 0,
    pending: s?.pending ?? 0,
    orphaned: s?.orphaned ?? 0,
  });
  const books = (dash.books ?? []).map((raw): QueueBook => {
    const b = raw as Record<string, any>;
    const terms = (b.terms ?? {}) as Record<string, any>;
    const escrow = (terms.escrow ?? {}) as Record<string, number>;
    return {
      contractId: b.contract_id,
      role: b.role === "translator" ? "translator" : "editor",
      contractType: b.contract_type ?? "",
      status: b.status ?? "",
      novel: b.novel,
      sourceNovel: b.source_novel ?? null,
      writer: { id: b.writer?.id ?? "", displayName: b.writer?.display_name ?? "" },
      terms: {
        scheme: terms.scheme ?? "",
        pricePer1000Words: terms.price_per_1000_words ?? null,
        revenueSharePercent: terms.revenue_share_percent ?? null,
        retainerCoinsPerMonth: terms.retainer_coins_per_month ?? 0,
        chaptersCount: terms.chapters_count ?? 0,
        sourceLanguage: terms.source_language ?? "",
        targetLanguage: terms.target_language ?? null,
        platformFeePercent: terms.platform_fee_percent ?? 0,
        escrow: {
          total: escrow.total ?? 0,
          released: escrow.released ?? 0,
          refunded: escrow.refunded ?? 0,
          held: escrow.held ?? 0,
        },
        startedAt: terms.started_at ?? "",
        endedAt: terms.ended_at ?? null,
      },
      chapters: (b.chapters ?? []).map(toQueueChapter),
      contractChapters: Array.isArray(b.contract_chapters)
        ? b.contract_chapters.map(toQueueChapter)
        : undefined,
      deadlineAt: b.deadline_at ?? null,
      revisionsIncluded: b.revisions_included ?? 2,
      revisionsUsed: b.revisions_used ?? 0,
      milestones: (b.milestones ?? []).map(toQueueMilestone),
      editorReviews: (b.editor_reviews ?? []).map(toEditorChapterReview),
      pendingSuggestions: b.pending_suggestions ?? 0,
      stats: stats(b.stats),
      earningsCoins: b.earnings_coins ?? 0,
    };
  });
  const byKind = dash.earnings?.by_kind ?? {};
  return {
    books,
    stats: stats(dash.stats),
    jobs,
    earnings: {
      totalEarned: dash.earnings?.total_earned ?? 0,
      byKind: {
        escrowRelease: byKind.escrow_release ?? 0,
        revenueShare: byKind.revenue_share ?? 0,
        retainer: byKind.retainer ?? 0,
      },
    },
  };
}

// --- Queue derivation --------------------------------------------------------

export type QueueState =
  | "revision"
  | "editor-revision"
  | "delivered"
  | "accepted"
  | "pending-suggestions"
  | "submitted"
  | "open";

export interface QueueItem {
  book: QueueBook;
  chapter: QueueChapter;
  milestone: QueueMilestone | null;
  /** Editor handover review for this chapter, when one exists. */
  review: EditorChapterReview | null;
  state: QueueState;
  /** Worker's per-chapter deadline, else the contract deadline. */
  deadlineAt: string | null;
  deadlineSource: "contract" | null;
  overdue: boolean;
  dueInDays: number | null;
}

export function milestoneForChapter(
  book: Pick<QueueBook, "milestones">,
  chapterNumber: number,
): QueueMilestone | null {
  return book.milestones.find((m) => m.chapterNumber === chapterNumber) ?? null;
}

const STATE_RANK: Record<QueueState, number> = {
  revision: 0,
  "editor-revision": 0,
  delivered: 1,
  "pending-suggestions": 2,
  open: 3,
  submitted: 4,
  accepted: 5,
};

/**
 * The chapters a contract actually covers (audit HP 2026-12-16).
 * Backend contract_chapters wins. Fallback for an older backend:
 * editor = first chaptersCount chapters by number (a 1-chapter
 * contract must not queue the whole novel, locked chapters
 * included); translator = contracted chapter numbers synthesized
 * from chaptersCount + milestones, merged with any delivered
 * translated chapter of the same number (the translated novel is
 * empty before delivery, so its chapter list alone queued nothing).
 */
export function scopedQueueChapters(book: QueueBook): QueueChapter[] {
  if (book.contractChapters) return book.contractChapters;
  const sorted = [...book.chapters].sort((a, b) => a.number - b.number);
  if (book.role !== "translator") {
    return book.terms.chaptersCount > 0
      ? sorted.slice(0, book.terms.chaptersCount)
      : sorted;
  }
  const byNumber = new Map(sorted.map((c) => [c.number, c]));
  const total = Math.max(
    book.terms.chaptersCount,
    ...book.milestones.map((m) => m.chapterNumber),
    0,
  );
  const rows: QueueChapter[] = [];
  for (let number = 1; number <= total; number++) {
    const existing = byNumber.get(number);
    if (existing) {
      rows.push(existing);
      continue;
    }
    const milestone = book.milestones.find((m) => m.chapterNumber === number);
    rows.push({
      id: `contract-${book.contractId}-chapter-${number}`,
      number,
      title: "",
      isPublished: false,
      isLocked: false,
      wordCount: milestone?.wordCount ?? 0,
      pendingSuggestions: 0,
      myPendingSuggestions: 0,
      updatedAt: milestone?.deliveredAt ?? "",
    });
  }
  return rows;
}

/** Flatten books into one work queue: revisions first, then overdue,
 * then nearest book deadline, then most pending suggestions.
 * Tenggat hanya per buku/kontrak (Rizieq, 2026-12-24): tidak ada
 * tenggat per bab yang diatur pekerja. */
export function buildQueue(
  books: QueueBook[],
  now: Date = new Date(),
): QueueItem[] {
  const items: QueueItem[] = [];
  for (const book of books) {
    if (book.status === "completed" || book.status === "cancelled") continue;
    for (const chapter of scopedQueueChapters(book)) {
      const milestone = milestoneForChapter(book, chapter.number);
      // Handover editor (editorReviews) ikut menentukan status:
      // dulu antrean mengabaikannya, jadi bab yang sudah diserahkan
      // tetap "Baru/Saran" dan permintaan revisi penulis tidak
      // pernah naik prioritas / tampil alasannya.
      const review =
        book.role === "editor"
          ? (book.editorReviews.find(
              (r) => r.chapterNumber === chapter.number,
            ) ?? null)
          : null;
      const state: QueueState =
        milestone?.status === "rejected" || review?.status === "revision"
          ? milestone?.status === "rejected"
            ? "revision"
            : "editor-revision"
          : milestone?.status === "delivered"
            ? "delivered"
            : milestone?.status === "accepted" || review?.status === "accepted"
              ? "accepted"
              : review?.status === "submitted"
                ? "submitted"
                : chapter.pendingSuggestions > 0
                  ? "pending-suggestions"
                  : "open";
      const deadlineAt = book.deadlineAt;
      const dueInDays = deadlineAt
        ? Math.ceil((new Date(deadlineAt).getTime() - now.getTime()) / 86_400_000)
        : null;
      items.push({
        book,
        chapter,
        milestone,
        review,
        state,
        deadlineAt,
        deadlineSource: book.deadlineAt ? "contract" : null,
        overdue:
          dueInDays !== null &&
          dueInDays < 0 &&
          state !== "accepted" &&
          state !== "submitted" &&
          state !== "delivered",
        dueInDays,
      });
    }
  }
  return items.sort((a, b) => {
    if (STATE_RANK[a.state] !== STATE_RANK[b.state])
      return STATE_RANK[a.state] - STATE_RANK[b.state];
    if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
    const ad = a.dueInDays ?? Number.POSITIVE_INFINITY;
    const bd = b.dueInDays ?? Number.POSITIVE_INFINITY;
    if (ad !== bd) return ad - bd;
    if (b.chapter.pendingSuggestions !== a.chapter.pendingSuggestions)
      return b.chapter.pendingSuggestions - a.chapter.pendingSuggestions;
    // Satu tenggat per buku: bab dalam buku yang sama tetap urut
    // nomor bab, bukan acak mengikuti urutan data masuk.
    if (a.book.contractId === b.book.contractId)
      return a.chapter.number - b.chapter.number;
    return a.book.contractId.localeCompare(b.book.contractId);
  });
}

/**
 * Chapter a contract book card opens directly (Rizieq, 2026-12-21:
 * review buku ribet, harusnya langsung masuk). The book's top queue
 * chapter wins (revision/overdue/deadline/pending first, same order
 * as buildQueue); a book with an empty queue (completed/cancelled
 * contract) falls back to its first contract chapter. Null only
 * when the contract has no chapters at all.
 */
export function guestRoomEntryChapter(
  book: QueueBook,
  now: Date = new Date(),
): QueueChapter | null {
  const queued = buildQueue([book], now)[0]?.chapter;
  if (queued) return queued;
  const scoped = [...scopedQueueChapters(book)].sort(
    (a, b) => a.number - b.number,
  );
  return scoped[0] ?? null;
}

export function bookProgress(book: QueueBook): {
  accepted: number;
  delivered: number;
  rejected: number;
  total: number;
  percent: number;
} {
  const total = Math.max(book.terms.chaptersCount, book.milestones.length);
  const accepted = book.milestones.filter((m) => m.status === "accepted").length;
  const delivered = book.milestones.filter((m) => m.status === "delivered").length;
  const rejected = book.milestones.filter((m) => m.status === "rejected").length;
  return {
    accepted,
    delivered,
    rejected,
    total,
    percent: total > 0 ? Math.round((accepted / total) * 100) : 0,
  };
}

// --- Workspace text logic ----------------------------------------------------

export function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

/** Paragraphs exactly as the suggestion anchor counts them:
 * non-empty lines, trimmed, 0-based. */
export function splitParagraphs(body: string): string[] {
  return body
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

export interface ChangedParagraph {
  paragraphIndex: number;
  original: string;
  replacement: string;
}

/** Paragraph-level diff for turning a working copy into suggestions.
 * Only safe when paragraph counts match — a split/merged paragraph
 * cannot anchor honestly, so it reports `aligned: false` and the UI
 * sends the editor to per-span suggestion mode instead. */
export function changedParagraphs(
  originalBody: string,
  workingBody: string,
): { aligned: boolean; changed: ChangedParagraph[] } {
  const original = splitParagraphs(originalBody);
  const working = splitParagraphs(workingBody);
  if (original.length !== working.length) return { aligned: false, changed: [] };
  const changed: ChangedParagraph[] = [];
  for (let i = 0; i < original.length; i++) {
    if (original[i] !== working[i]) {
      changed.push({ paragraphIndex: i, original: original[i], replacement: working[i] });
    }
  }
  return { aligned: true, changed };
}

/** Changed paragraphs that have NOT been sent yet. `submittedBody`
 * is the snapshot of what the last successful submit delivered
 * (paragraphs sent = working text, the rest = author text), so
 * after a submit the banner/button must not flip back to "unsent"
 * and a resubmit must not duplicate suggestions the writer already
 * has. A paragraph edited again after submitting counts as unsent;
 * one reverted to the author text does not. */
export function unsentChangedParagraphs(
  originalBody: string,
  workingBody: string,
  submittedBody: string | null,
): { aligned: boolean; changed: ChangedParagraph[] } {
  const diff = changedParagraphs(originalBody, workingBody);
  if (!diff.aligned || submittedBody === null) return diff;
  const submitted = splitParagraphs(submittedBody);
  if (submitted.length !== splitParagraphs(originalBody).length) return diff;
  return {
    aligned: true,
    changed: diff.changed.filter(
      (row) => submitted[row.paragraphIndex] !== row.replacement,
    ),
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Literal find/replace on a working copy. No regex from the user,
 * no silent partial replace: returns the exact occurrence count so
 * the UI can preview before applying. */
export function findReplaceLiteral(
  text: string,
  find: string,
  replace: string,
  options: { caseSensitive?: boolean; wholeWord?: boolean } = {},
): { result: string; count: number } {
  if (!find) return { result: text, count: 0 };
  const pattern = options.wholeWord
    ? `(?<![\\p{L}\\p{N}_])${escapeRegExp(find)}(?![\\p{L}\\p{N}_])`
    : escapeRegExp(find);
  const re = new RegExp(pattern, options.caseSensitive ? "gu" : "giu");
  let count = 0;
  const result = text.replace(re, () => {
    count += 1;
    return replace;
  });
  return { result, count };
}

export interface TermIssue {
  found: string;
  preferred: string;
  count: number;
  chapterNumbers: number[];
}

/** Termbase consistency for the editor: the source term is the
 * avoided form, the target term the approved form (same-language
 * editing); case variants of the approved form are flagged too. */
export function termConsistency(
  chapters: { number: number; body: string }[],
  terms: { sourceTerm: string; targetTerm: string }[],
): TermIssue[] {
  const issues: TermIssue[] = [];
  for (const term of terms) {
    const source = term.sourceTerm.trim();
    const target = term.targetTerm.trim();
    if (!source || !target) continue;
    const variants = new Map<string, { count: number; chapters: Set<number> }>();
    const note = (found: string, chapter: number) => {
      const row = variants.get(found) ?? { count: 0, chapters: new Set<number>() };
      row.count += 1;
      row.chapters.add(chapter);
      variants.set(found, row);
    };
    for (const chapter of chapters) {
      if (source.toLowerCase() !== target.toLowerCase()) {
        const re = new RegExp(
          `(?<![\\p{L}\\p{N}_])${escapeRegExp(source)}(?![\\p{L}\\p{N}_])`,
          "giu",
        );
        for (const match of chapter.body.matchAll(re)) note(match[0], chapter.number);
      }
      const caseRe = new RegExp(
        `(?<![\\p{L}\\p{N}_])${escapeRegExp(target)}(?![\\p{L}\\p{N}_])`,
        "giu",
      );
      for (const match of chapter.body.matchAll(caseRe)) {
        if (match[0] !== target) note(match[0], chapter.number);
      }
    }
    for (const [found, row] of variants) {
      issues.push({
        found,
        preferred: target,
        count: row.count,
        chapterNumbers: [...row.chapters].sort((a, b) => a - b),
      });
    }
  }
  return issues.sort((a, b) => b.count - a.count);
}

// --- Chapter versions (party read) -------------------------------------------

export interface ChapterVersionMeta {
  id: string;
  title: string;
  wordCount: number;
  source: string;
  createdAt: string;
}

export async function fetchChapterVersions(
  slug: string,
  chapterId: string,
): Promise<ChapterVersionMeta[]> {
  const data = await authFetch<{
    versions?: { id: string; title: string; word_count: number; source: string; created_at: string }[];
  }>(
    `/api/v1/author/novels/${encodeURIComponent(slug)}/chapters/${encodeURIComponent(chapterId)}/versions`,
  );
  return (data.versions ?? []).map((v) => ({
    id: v.id,
    title: v.title,
    wordCount: v.word_count,
    source: v.source,
    createdAt: v.created_at,
  }));
}

export async function fetchChapterVersionBody(
  slug: string,
  chapterId: string,
  versionId: string,
): Promise<{ title: string; body: string }> {
  const data = await authFetch<{ version: { title: string; body: string } }>(
    `/api/v1/author/novels/${encodeURIComponent(slug)}/chapters/${encodeURIComponent(chapterId)}/versions/${encodeURIComponent(versionId)}`,
  );
  return { title: data.version.title, body: data.version.body };
}

// --- Editor working-copy local persistence ----------------------------------
//
// The working copy used to live only in component state: a reload
// silently lost every unsent edit. It is now mirrored to
// localStorage keyed by contract + chapter, stamped with a hash of
// the author body it was based on. On reopen, a matching base
// restores silently; a changed base (author edited meanwhile) is
// surfaced for an explicit restore/discard choice instead of
// silently applying stale edits.

export interface WorkingCopyDraft {
  working: string;
  baseHash: string;
  savedAt: string;
}

/** Small stable hash (FNV-1a) — identity check, not security. */
export function bodyHash(body: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < body.length; i++) {
    hash ^= body.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export function workingCopyKey(contractId: string, chapterId: string): string {
  return `novelovia:editorWorkingCopy:${contractId}:${chapterId}`;
}

export function serializeWorkingCopy(
  working: string,
  baseBody: string,
  savedAt: string,
): string {
  const draft: WorkingCopyDraft = {
    working,
    baseHash: bodyHash(baseBody),
    savedAt,
  };
  return JSON.stringify(draft);
}

/** Parse a stored draft; null when absent/corrupt/unchanged. */
export function parseWorkingCopy(
  raw: string | null,
  baseBody: string,
): { draft: WorkingCopyDraft; baseChanged: boolean } | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<WorkingCopyDraft>;
    if (typeof parsed.working !== "string" || !parsed.working) return null;
    if (parsed.working === baseBody) return null;
    return {
      draft: {
        working: parsed.working,
        baseHash: typeof parsed.baseHash === "string" ? parsed.baseHash : "",
        savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : "",
      },
      baseChanged: parsed.baseHash !== bodyHash(baseBody),
    };
  } catch {
    return null;
  }
}
