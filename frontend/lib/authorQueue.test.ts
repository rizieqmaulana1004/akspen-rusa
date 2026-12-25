// Unit tests for lib/authorQueue.ts —
// run: node --test lib/authorQueue.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ASTUDIO_EN,
  ASTUDIO_ID,
  astudioText,
  buildAuthorQueue,
  type AuthorQueueInput,
} from "./authorQueue.ts";

const NOW = new Date(2026, 11, 14, 9, 0);

function input(overrides: Partial<AuthorQueueInput>): AuthorQueueInput {
  return {
    userId: "author-1",
    now: NOW,
    calendar: { entries: [], stockpile: [] },
    comments: [],
    notifications: [],
    contracts: [],
    coverContracts: [],
    jobBids: [],
    ...overrides,
  };
}

test("astudio maps have identical keys and placeholders", () => {
  assert.deepEqual(Object.keys(ASTUDIO_EN).sort(), Object.keys(ASTUDIO_ID).sort());
  for (const key of Object.keys(ASTUDIO_ID) as (keyof typeof ASTUDIO_ID)[]) {
    const placeholders = (s: string) =>
      [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    assert.deepEqual(placeholders(ASTUDIO_EN[key]), placeholders(ASTUDIO_ID[key]), key);
  }
  assert.equal(astudioText({}, "en", "astudio.title"), "Today's queue");
  assert.equal(
    astudioText({ astudio: { title: "Nested" } }, "id", "astudio.title"),
    "Nested",
  );
});

test("empty sources produce an honestly empty queue", () => {
  const { items, failedSources } = buildAuthorQueue(input({}));
  assert.deepEqual(items, []);
  assert.deepEqual(failedSources, []);
});

test("failed sources are reported, not faked as empty", () => {
  const { items, failedSources } = buildAuthorQueue(
    input({ calendar: null, comments: null }),
  );
  assert.deepEqual(items, []);
  assert.deepEqual(failedSources.sort(), ["calendar", "comments"]);
});

test("review items first: delivered milestone + delivered cover", () => {
  const { items } = buildAuthorQueue(
    input({
      contracts: [
        {
          id: "ct1",
          status: "active",
          writerId: "author-1",
          workerName: "Penerjemah",
          novelTitle: "Hujan",
          milestones: [
            { chapterNumber: 3, status: "delivered" },
            { chapterNumber: 4, status: "accepted" },
          ],
        },
        {
          // Someone else's contract where I am the worker: not my queue.
          id: "ct2",
          status: "active",
          writerId: "lain",
          workerName: "Saya",
          novelTitle: "Lain",
          milestones: [{ chapterNumber: 1, status: "delivered" }],
        },
      ],
      coverContracts: [
        {
          id: "cv1",
          status: "delivered",
          writerId: "author-1",
          illustratorName: "Ilustrator",
          novelTitle: "Hujan",
          deadlineAt: null,
          hasDelivery: true,
        },
      ],
      comments: [
        {
          id: "cm1",
          authorName: "Pembaca",
          novelSlug: "hujan",
          novelTitle: "Hujan",
          chapterNumber: 2,
          isRead: false,
          createdAt: "2026-12-14T08:00:00Z",
        },
      ],
    }),
  );
  assert.deepEqual(
    items.map((i) => i.kind),
    ["review", "review", "comments"],
  );
  assert.equal(items[0].href, "/contracts/ct1");
  assert.equal(items[1].href, "/studio/writer?tab=offers&part=cover");
});

test("deadline within a week, overdue urgent; far deadline skipped", () => {
  const { items } = buildAuthorQueue(
    input({
      coverContracts: [
        {
          id: "soon",
          status: "active",
          writerId: "author-1",
          illustratorName: "I",
          novelTitle: "Segera",
          deadlineAt: new Date(2026, 11, 16).toISOString(),
          hasDelivery: false,
        },
        {
          id: "far",
          status: "active",
          writerId: "author-1",
          illustratorName: "I",
          novelTitle: "Jauh",
          deadlineAt: new Date(2027, 0, 20).toISOString(),
          hasDelivery: false,
        },
        {
          id: "done",
          status: "completed",
          writerId: "author-1",
          illustratorName: "I",
          novelTitle: "Selesai",
          deadlineAt: new Date(2026, 11, 10).toISOString(),
          hasDelivery: true,
        },
      ],
    }),
  );
  assert.deepEqual(items.map((i) => i.id), ["deadline-cover-soon"]);
  assert.equal(items[0].vars.days, 2);
});

test("scheduled nearest + stock, low stock flagged", () => {
  const { items } = buildAuthorQueue(
    input({
      calendar: {
        entries: [
          {
            novelSlug: "hujan",
            novelTitle: "Hujan",
            chapterNumber: 5,
            status: "scheduled",
            releaseAt: new Date(2026, 11, 16, 19).toISOString(),
          },
          {
            novelSlug: "hujan",
            novelTitle: "Hujan",
            chapterNumber: 6,
            status: "scheduled",
            releaseAt: new Date(2026, 11, 18, 19).toISOString(),
          },
          {
            novelSlug: "hujan",
            novelTitle: "Hujan",
            chapterNumber: 4,
            status: "published",
            releaseAt: new Date(2026, 11, 13, 19).toISOString(),
          },
        ],
        stockpile: [
          { novelSlug: "hujan", novelTitle: "Hujan", scheduledCount: 2, draftCount: 1 },
          { novelSlug: "kering", novelTitle: "Kering", scheduledCount: 0, draftCount: 3 },
        ],
      },
    }),
  );
  const scheduled = items.find((i) => i.id.startsWith("scheduled-hujan"));
  assert.equal(scheduled?.vars.chapter, 5);
  assert.equal(scheduled?.href, "/studio/write/hujan/5");
  assert.ok(items.some((i) => i.id === "scheduled-more"));
  const low = items.find((i) => i.id === "stock-kering");
  assert.equal(low?.textKey, "astudio.stockLow");
  assert.equal(low?.urgent, true);
});

test("suggestions from unread notifications only, capped with +more", () => {
  const notif = (id: string, read: boolean, category = "suggestions") => ({
    id,
    kind: "suggestion_new",
    category,
    href: "/studio/write/hujan/2",
    read,
    createdAt: "2026-12-14T08:00:00Z",
    payload: { actor_name: "Editor", novel_title: "Hujan" },
  });
  const { items } = buildAuthorQueue(
    input({
      notifications: [
        notif("1", false),
        notif("2", false),
        notif("3", false),
        notif("4", false),
        notif("5", true),
        notif("6", false, "comments"),
      ],
    }),
  );
  assert.equal(items.filter((i) => i.kind === "suggestions").length, 4);
  assert.ok(items.some((i) => i.id === "suggestions-more"));
});

test("pending bids only when > 0", () => {
  const { items } = buildAuthorQueue(
    input({
      jobBids: [
        { jobId: "j1", novelTitle: "Hujan", pendingBids: 2, href: "/marketplace/jobs/j1" },
        { jobId: "j2", novelTitle: "Kering", pendingBids: 0, href: "/marketplace/jobs/j2" },
      ],
    }),
  );
  assert.deepEqual(items.map((i) => i.id), ["bids-j1"]);
});
