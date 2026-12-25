// frontend/lib/authorQueue.ts — "Antrean hari ini" for authors:
// what needs the writer today, gathered from endpoints that already
// exist (release calendar, comments inbox, notifications, marketplace
// contracts/jobs, cover contracts). Pure selectors + text; fetching
// with honest per-source degradation lives in lib/authorQueueApi.ts.
//
// i18n: keys are "astudio.*" and are NOT in lib/dictionaries.ts yet
// (coordinator merges them). astudioText checks the dictionary first
// (flat "astudio.title" key or nested t.astudio.title), then falls
// back to the ID/EN maps below, which are the merge source.

export const ASTUDIO_ID = {
  "astudio.title": "Antrean hari ini",
  "astudio.hint": "Yang menunggu keputusan atau perhatianmu, terpenting di atas.",
  "astudio.empty": "Tidak ada yang menunggu hari ini.",
  "astudio.emptyHint":
    "Bab terjadwal, komentar baru, saran editor, tawaran, dan tenggat kontrak akan muncul di sini.",
  "astudio.partialError":
    "Sebagian data gagal dimuat, jadi antrean ini mungkin belum lengkap.",
  "astudio.retry": "Coba lagi",
  "astudio.scheduledNext": "Rilis terjadwal terdekat",
  "astudio.scheduledItem": "{novel} · Bab {chapter} — {when}",
  "astudio.scheduledMore": "+{count} rilis terjadwal lain",
  "astudio.noScheduled": "Belum ada bab terjadwal. Bab terjadwal terbit otomatis pada waktunya.",
  "astudio.commentsTitle": "Komentar baru",
  "astudio.commentsItem": "{actor} di {novel} Bab {chapter}",
  "astudio.commentsMore": "+{count} komentar belum dibaca lain",
  "astudio.suggestionsTitle": "Saran editor masuk",
  "astudio.suggestionsItem": "{actor} memberi saran di {novel}",
  "astudio.suggestionsMore": "+{count} saran lain belum dibuka",
  "astudio.bidsTitle": "Tawaran menunggu keputusan",
  "astudio.bidsItem": "{count} tawaran di lowongan {novel}",
  "astudio.reviewTitle": "Hasil kerja menunggu diterima",
  "astudio.reviewMilestone": "{worker} mengirim Bab {chapter} {novel}",
  "astudio.reviewCover": "Cover {novel} dari {worker} menunggu diterima",
  "astudio.deadlinesTitle": "Tenggat kontrak",
  "astudio.deadlineItem": "Cover {novel} — {when}",
  "astudio.deadlineOverdue": "lewat {days} hari",
  "astudio.deadlineToday": "hari ini",
  "astudio.deadlineInDays": "{days} hari lagi",
  "astudio.stockTitle": "Stok bab",
  "astudio.stockItem": "{novel}: {scheduled} terjadwal, {drafts} draf",
  "astudio.stockLow": "{novel}: stok terjadwal habis, {drafts} draf menunggu",
  "astudio.actionWrite": "Tulis / jadwalkan",
  "astudio.actionComments": "Buka kotak komentar",
  "astudio.actionOpen": "Buka",
  "astudio.actionReview": "Tinjau",
  "astudio.actionBids": "Lihat tawaran",
} as const;

export type AstudioKey = keyof typeof ASTUDIO_ID;

export const ASTUDIO_EN: Record<AstudioKey, string> = {
  "astudio.title": "Today's queue",
  "astudio.hint": "What needs your decision or attention, most important first.",
  "astudio.empty": "Nothing is waiting today.",
  "astudio.emptyHint":
    "Scheduled chapters, new comments, editor suggestions, bids, and contract deadlines will show up here.",
  "astudio.partialError":
    "Some data failed to load, so this queue may be incomplete.",
  "astudio.retry": "Try again",
  "astudio.scheduledNext": "Next scheduled release",
  "astudio.scheduledItem": "{novel} · Chapter {chapter} — {when}",
  "astudio.scheduledMore": "+{count} more scheduled releases",
  "astudio.noScheduled": "No scheduled chapters yet. Schedule some to keep releases going.",
  "astudio.commentsTitle": "New comments",
  "astudio.commentsItem": "{actor} on {novel} Chapter {chapter}",
  "astudio.commentsMore": "+{count} more unread comments",
  "astudio.suggestionsTitle": "Incoming editor suggestions",
  "astudio.suggestionsItem": "{actor} suggested edits on {novel}",
  "astudio.suggestionsMore": "+{count} more unopened suggestions",
  "astudio.bidsTitle": "Bids awaiting your decision",
  "astudio.bidsItem": "{count} bids on the {novel} job",
  "astudio.reviewTitle": "Work awaiting acceptance",
  "astudio.reviewMilestone": "{worker} delivered Chapter {chapter} of {novel}",
  "astudio.reviewCover": "Cover for {novel} by {worker} awaiting acceptance",
  "astudio.deadlinesTitle": "Contract deadlines",
  "astudio.deadlineItem": "{novel} cover — {when}",
  "astudio.deadlineOverdue": "{days} days overdue",
  "astudio.deadlineToday": "today",
  "astudio.deadlineInDays": "in {days} days",
  "astudio.stockTitle": "Chapter stock",
  "astudio.stockItem": "{novel}: {scheduled} scheduled, {drafts} drafts",
  "astudio.stockLow": "{novel}: scheduled stock is empty, {drafts} drafts waiting",
  "astudio.actionWrite": "Write / schedule",
  "astudio.actionComments": "Open comments inbox",
  "astudio.actionOpen": "Open",
  "astudio.actionReview": "Review",
  "astudio.actionBids": "View bids",
};

export function astudioText(
  dict: Record<string, unknown>,
  lang: string,
  key: AstudioKey,
  vars?: Record<string, string | number>,
): string {
  const flat = dict[key];
  const nested = dict.astudio;
  const nestedValue =
    nested && typeof nested === "object"
      ? (nested as Record<string, unknown>)[key.slice("astudio.".length)]
      : undefined;
  const raw =
    typeof flat === "string"
      ? flat
      : typeof nestedValue === "string"
        ? nestedValue
        : lang === "en"
          ? ASTUDIO_EN[key]
          : ASTUDIO_ID[key];
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}

// ---------------------------------------------------------------------------
// Queue item model. The component localizes via astudioText; lib only
// selects/orders and carries the values + action href.
// ---------------------------------------------------------------------------

export type AuthorQueueKind =
  | "review"
  | "deadline"
  | "bids"
  | "suggestions"
  | "comments"
  | "scheduled"
  | "stock";

export interface AuthorQueueItem {
  id: string;
  kind: AuthorQueueKind;
  /** astudio key for the item line. */
  textKey: AstudioKey;
  vars: Record<string, string | number>;
  href: string;
  actionKey: AstudioKey;
  /** ISO timestamp the item is due/relevant at, when it has one. */
  dueAt: string | null;
  urgent: boolean;
}

export interface QueueCalendarEntry {
  novelSlug: string;
  novelTitle: string;
  chapterNumber: number;
  status: "scheduled" | "published";
  releaseAt: string;
}

export interface QueueStockpile {
  novelSlug: string;
  novelTitle: string;
  scheduledCount: number;
  draftCount: number;
}

export interface QueueComment {
  id: string;
  authorName: string;
  novelId?: string;
  novelSlug: string;
  novelTitle: string;
  chapterNumber: number | null;
  isRead: boolean;
  createdAt: string;
}

export interface QueueNotification {
  id: string;
  kind: string;
  category: string;
  href: string;
  read: boolean;
  createdAt: string;
  payload: { actor_name?: string; novel_title?: string };
}

export interface QueueContract {
  id: string;
  status: string;
  writerId: string;
  workerName: string;
  novelTitle: string;
  milestones: { chapterNumber: number; status: string }[];
}

export interface QueueCoverContract {
  id: string;
  status: string;
  writerId: string;
  illustratorName: string;
  novelTitle: string;
  deadlineAt: string | null;
  hasDelivery: boolean;
}

export interface QueueJobBids {
  jobId: string;
  novelTitle: string;
  pendingBids: number;
  href: string;
}

export interface AuthorQueueInput {
  userId: string;
  now: Date;
  calendar: { entries: QueueCalendarEntry[]; stockpile: QueueStockpile[] } | null;
  comments: QueueComment[] | null;
  notifications: QueueNotification[] | null;
  contracts: QueueContract[] | null;
  coverContracts: QueueCoverContract[] | null;
  jobBids: QueueJobBids[] | null;
}

const DAY_MS = 86_400_000;
const MAX_PER_KIND = 3;

function wholeDaysUntil(iso: string, now: Date): number {
  const startOf = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.round((startOf(new Date(iso)) - startOf(now)) / DAY_MS);
}

/**
 * Build today's queue. Null source = that endpoint failed/absent:
 * its items are skipped (the component shows the partial-error note
 * from `failedSources`), never faked as empty.
 */
export function buildAuthorQueue(input: AuthorQueueInput): {
  items: AuthorQueueItem[];
  failedSources: string[];
} {
  const items: AuthorQueueItem[] = [];
  const failedSources: string[] = [];
  const { now, userId } = input;

  // 1. Work delivered and awaiting the author's accept/reject.
  if (input.contracts === null) failedSources.push("contracts");
  else {
    for (const contract of input.contracts) {
      if (contract.writerId !== userId || contract.status !== "active") continue;
      for (const milestone of contract.milestones) {
        if (milestone.status !== "delivered") continue;
        items.push({
          id: `review-${contract.id}-${milestone.chapterNumber}`,
          kind: "review",
          textKey: "astudio.reviewMilestone",
          vars: {
            worker: contract.workerName,
            chapter: milestone.chapterNumber,
            novel: contract.novelTitle,
          },
          href: `/contracts/${contract.id}`,
          actionKey: "astudio.actionReview",
          dueAt: null,
          urgent: true,
        });
      }
    }
  }
  if (input.coverContracts === null) failedSources.push("coverContracts");
  else {
    for (const contract of input.coverContracts) {
      if (contract.writerId !== userId) continue;
      if (contract.status === "delivered" && contract.hasDelivery) {
        items.push({
          id: `review-cover-${contract.id}`,
          kind: "review",
          textKey: "astudio.reviewCover",
          vars: { novel: contract.novelTitle, worker: contract.illustratorName },
          href: "/studio/writer?tab=offers&part=cover",
          actionKey: "astudio.actionReview",
          dueAt: null,
          urgent: true,
        });
      }
      // 2. Contract deadlines within a week (or overdue).
      if (
        contract.deadlineAt &&
        contract.status !== "completed" &&
        contract.status !== "cancelled"
      ) {
        const days = wholeDaysUntil(contract.deadlineAt, now);
        if (days <= 7) {
          items.push({
            id: `deadline-cover-${contract.id}`,
            kind: "deadline",
            textKey: "astudio.deadlineItem",
            vars: { novel: contract.novelTitle, when: "", days },
            href: "/studio/writer?tab=offers&part=cover",
            actionKey: "astudio.actionOpen",
            dueAt: contract.deadlineAt,
            urgent: days <= 1,
          });
        }
      }
    }
  }

  // 3. Pending bids on the author's own jobs.
  if (input.jobBids === null) failedSources.push("jobBids");
  else {
    for (const job of input.jobBids) {
      if (job.pendingBids <= 0) continue;
      items.push({
        id: `bids-${job.jobId}`,
        kind: "bids",
        textKey: "astudio.bidsItem",
        vars: { count: job.pendingBids, novel: job.novelTitle },
        href: job.href,
        actionKey: "astudio.actionBids",
        dueAt: null,
        urgent: false,
      });
    }
  }

  // 4. Editor suggestions: no author-wide suggestions endpoint exists,
  // so unread suggestion notifications are the honest signal.
  if (input.notifications === null) failedSources.push("notifications");
  else {
    const suggestions = input.notifications
      .filter((n) => !n.read && n.category === "suggestions")
      .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
    for (const notif of suggestions.slice(0, MAX_PER_KIND)) {
      items.push({
        id: `suggestion-${notif.id}`,
        kind: "suggestions",
        textKey: "astudio.suggestionsItem",
        vars: {
          actor: notif.payload.actor_name ?? "—",
          novel: notif.payload.novel_title ?? "—",
        },
        href: notif.href || "/studio/writer",
        actionKey: "astudio.actionOpen",
        dueAt: notif.createdAt,
        urgent: false,
      });
    }
    if (suggestions.length > MAX_PER_KIND) {
      items.push({
        id: "suggestions-more",
        kind: "suggestions",
        textKey: "astudio.suggestionsMore",
        vars: { count: suggestions.length - MAX_PER_KIND },
        href: "/studio/writer",
        actionKey: "astudio.actionOpen",
        dueAt: null,
        urgent: false,
      });
    }
  }

  // 5. Unread reader comments, newest first.
  if (input.comments === null) failedSources.push("comments");
  else {
    const unread = input.comments
      .filter((c) => !c.isRead)
      .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
    for (const comment of unread.slice(0, MAX_PER_KIND)) {
      items.push({
        id: `comment-${comment.id}`,
        kind: "comments",
        textKey: "astudio.commentsItem",
        vars: {
          actor: comment.authorName,
          novel: comment.novelTitle,
          chapter: comment.chapterNumber ?? "—",
        },
        // Chapter itself: the comments inbox left with Fanshub,
        // and section=queue&view=comments now redirects to Pesan.
        href:
          comment.novelId && comment.chapterNumber
            ? `/novel/${encodeURIComponent(comment.novelId)}/chapter/${comment.chapterNumber}`
            : "/studio/writer",
        actionKey: "astudio.actionComments",
        dueAt: comment.createdAt,
        urgent: false,
      });
    }
    if (unread.length > MAX_PER_KIND) {
      items.push({
        id: "comments-more",
        kind: "comments",
        textKey: "astudio.commentsMore",
        vars: { count: unread.length - MAX_PER_KIND },
        href: "/studio/writer",
        actionKey: "astudio.actionComments",
        dueAt: null,
        urgent: false,
      });
    }
  }

  // 6. Nearest scheduled release + 7. chapter stock per novel.
  if (input.calendar === null) failedSources.push("calendar");
  else {
    const scheduled = input.calendar.entries
      .filter(
        (e) => e.status === "scheduled" && +new Date(e.releaseAt) >= +now - DAY_MS,
      )
      .sort((a, b) => +new Date(a.releaseAt) - +new Date(b.releaseAt));
    const next = scheduled[0];
    if (next) {
      items.push({
        id: `scheduled-${next.novelSlug}-${next.chapterNumber}`,
        kind: "scheduled",
        textKey: "astudio.scheduledItem",
        vars: {
          novel: next.novelTitle,
          chapter: next.chapterNumber,
          when: next.releaseAt,
        },
        href: `/studio/write/${next.novelSlug}/${next.chapterNumber}`,
        actionKey: "astudio.actionWrite",
        dueAt: next.releaseAt,
        urgent: wholeDaysUntil(next.releaseAt, now) <= 1,
      });
      if (scheduled.length > 1) {
        items.push({
          id: "scheduled-more",
          kind: "scheduled",
          textKey: "astudio.scheduledMore",
          vars: { count: scheduled.length - 1 },
          href: "/studio/writer",
          actionKey: "astudio.actionOpen",
          dueAt: null,
          urgent: false,
        });
      }
    }
    for (const row of input.calendar.stockpile) {
      const low = row.scheduledCount === 0;
      items.push({
        id: `stock-${row.novelSlug}`,
        kind: "stock",
        textKey: low ? "astudio.stockLow" : "astudio.stockItem",
        vars: {
          novel: row.novelTitle,
          scheduled: row.scheduledCount,
          drafts: row.draftCount,
        },
        href: `/studio/novels/${row.novelSlug}`,
        actionKey: "astudio.actionWrite",
        dueAt: null,
        urgent: low && row.draftCount > 0,
      });
    }
  }

  const kindRank: Record<AuthorQueueKind, number> = {
    review: 0,
    deadline: 1,
    bids: 2,
    suggestions: 3,
    comments: 4,
    scheduled: 5,
    stock: 6,
  };
  items.sort(
    (a, b) =>
      kindRank[a.kind] - kindRank[b.kind] ||
      Number(b.urgent) - Number(a.urgent),
  );
  return { items, failedSources };
}
