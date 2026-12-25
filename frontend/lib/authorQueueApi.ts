// frontend/lib/authorQueueApi.ts — fetch today's author queue from
// existing endpoints only. Every source is independent: a failed
// endpoint yields null for that source (buildAuthorQueue reports it
// in failedSources and the UI says the queue may be incomplete)
// instead of failing the whole queue or faking an empty state.

import {
  fetchAuthorComments,
  fetchNotifications,
  fetchReleaseCalendar,
} from "./api";
import { fetchIllustratorContracts } from "./illustratorApi";
import { fetchJob, fetchJobs, fetchMyContracts } from "./marketplace";
import { fetchCoverJob, fetchCoverJobs } from "./studio";
import {
  buildAuthorQueue,
  type AuthorQueueItem,
  type QueueJobBids,
} from "./authorQueue";

export interface AuthorQueueResult {
  items: AuthorQueueItem[];
  failedSources: string[];
  /** True when the calendar loaded and nothing is scheduled. */
  noScheduled: boolean;
}

const MAX_BID_JOBS_CHECKED = 6;

/**
 * Pending bids on the author's own open jobs (marketplace +
 * cover). There is no "my jobs with bid counts" endpoint, so this
 * lists open jobs, keeps the author's, and reads bids for the
 * first few. A job whose bids fail to load is skipped, not zeroed.
 */
async function fetchOwnJobBids(userId: string): Promise<QueueJobBids[]> {
  const [marketJobs, coverJobs] = await Promise.allSettled([
    fetchJobs({ status: "open" }),
    fetchCoverJobs(true),
  ]);
  const checks: Promise<QueueJobBids | null>[] = [];
  if (marketJobs.status === "fulfilled") {
    for (const job of marketJobs.value
      .filter((j) => j.writer.id === userId && j.bidCount > 0)
      .slice(0, MAX_BID_JOBS_CHECKED)) {
      checks.push(
        fetchJob(job.id)
          .then(({ bids }) => ({
            jobId: job.id,
            novelTitle: job.novel.title,
            pendingBids: bids.filter((b) => b.status === "pending").length,
            href: `/marketplace/jobs/${job.id}`,
          }))
          .catch(() => null),
      );
    }
  }
  if (coverJobs.status === "fulfilled") {
    for (const job of coverJobs.value
      .filter((j) => j.status === "open" && j.bidCount > 0)
      .slice(0, MAX_BID_JOBS_CHECKED)) {
      checks.push(
        fetchCoverJob(job.id)
          .then(({ bids }) => ({
            jobId: job.id,
            novelTitle: job.novel.title,
            pendingBids: bids.filter((b) => b.status === "pending").length,
            href: "/studio/writer?tab=offers&part=cover",
          }))
          .catch(() => null),
      );
    }
  }
  if (marketJobs.status === "rejected" && coverJobs.status === "rejected") {
    throw marketJobs.reason;
  }
  const rows = await Promise.all(checks);
  return rows.filter((r): r is QueueJobBids => r !== null);
}

export async function fetchAuthorQueue(
  userId: string,
): Promise<AuthorQueueResult> {
  const [calendar, comments, notifications, contracts, coverContracts, jobBids] =
    await Promise.allSettled([
      fetchReleaseCalendar(),
      fetchAuthorComments({ unreadOnly: true, limit: 50 }),
      fetchNotifications(),
      fetchMyContracts(),
      fetchIllustratorContracts(),
      fetchOwnJobBids(userId),
    ]);

  const { items, failedSources } = buildAuthorQueue({
    userId,
    now: new Date(),
    calendar:
      calendar.status === "fulfilled"
        ? {
            entries: calendar.value.entries.map((e) => ({
              novelSlug: e.novelSlug,
              novelTitle: e.novelTitle,
              chapterNumber: e.chapterNumber,
              status: e.status,
              releaseAt: e.releaseAt,
            })),
            stockpile: calendar.value.stockpile.map((row) => ({
              novelSlug: row.novelSlug,
              novelTitle: row.novelTitle,
              scheduledCount: row.scheduledCount,
              draftCount: row.draftCount,
            })),
          }
        : null,
    comments:
      comments.status === "fulfilled"
        ? comments.value.comments.map((c) => ({
            id: c.id,
            authorName: c.author.displayName,
            novelId: c.novelId,
            novelSlug: c.novelSlug,
            novelTitle: c.novelTitle,
            chapterNumber: c.chapterNumber,
            isRead: c.isRead,
            createdAt: c.createdAt,
          }))
        : null,
    notifications:
      notifications.status === "fulfilled"
        ? notifications.value.notifications.map((n) => ({
            id: n.id,
            kind: n.kind,
            category: n.category,
            href: n.href,
            read: n.read,
            createdAt: n.createdAt,
            payload: n.payload,
          }))
        : null,
    contracts:
      contracts.status === "fulfilled"
        ? contracts.value.map((c) => ({
            id: c.id,
            status: c.status,
            writerId: c.writer.id,
            workerName: c.worker.displayName,
            novelTitle: c.novel.title,
            milestones: c.milestones.map((m) => ({
              chapterNumber: m.chapterNumber,
              status: m.status,
            })),
          }))
        : null,
    coverContracts:
      coverContracts.status === "fulfilled"
        ? coverContracts.value.map((c) => ({
            id: c.id,
            status: c.status,
            writerId: c.writer.id,
            illustratorName: c.illustrator.displayName,
            novelTitle: c.novel.title,
            deadlineAt: c.deadlineAt,
            hasDelivery: Boolean(
              c.deliveredCoverUrl || c.deliveredCoverPreviewUrl,
            ),
          }))
        : null,
    jobBids: jobBids.status === "fulfilled" ? jobBids.value : null,
  });

  const noScheduled =
    calendar.status === "fulfilled" &&
    !calendar.value.entries.some((e) => e.status === "scheduled");
  return { items, failedSources, noScheduled };
}
