import assert from "node:assert/strict";
import test from "node:test";
import {
  activeContracts,
  deadlineDays,
  novelTotals,
  topNovels,
} from "./studioSummary.ts";

const novel = (over: Partial<Parameters<typeof topNovels>[0][number]>) => ({
  slug: "x",
  title: "X",
  readsCount: 0,
  likesCount: 0,
  publishedChapters: 0,
  draftChapters: 0,
  earningsCoins: 0,
  likeRating: null,
  updatedAt: "2026-12-01",
  ...over,
});

test("topNovels ranks by readers then likes, capped", () => {
  const rows = topNovels(
    [
      novel({ slug: "a", readsCount: 10, likesCount: 9 }),
      novel({ slug: "b", readsCount: 10, likesCount: 1 }),
      novel({ slug: "c", readsCount: 99 }),
    ],
    2,
  );
  assert.deepEqual(
    rows.map((r) => r.slug),
    ["c", "a"],
  );
});

test("novelTotals sums real fields, zero stays zero", () => {
  assert.deepEqual(novelTotals([]), {
    readers: 0,
    likes: 0,
    publishedChapters: 0,
    draftChapters: 0,
    earningsCoins: 0,
  });
  const totals = novelTotals([
    novel({ readsCount: 3, likesCount: 2, publishedChapters: 4, draftChapters: 1, earningsCoins: 50 }),
    novel({ readsCount: 7, likesCount: 1, publishedChapters: 6, draftChapters: 0, earningsCoins: 10 }),
  ]);
  assert.deepEqual(totals, {
    readers: 10,
    likes: 3,
    publishedChapters: 10,
    draftChapters: 1,
    earningsCoins: 60,
  });
});

test("activeContracts keeps open only, deadline order, disputed first", () => {
  const rows = activeContracts([
    { id: "done", status: "completed", deadlineAt: "2026-12-16", createdAt: "" },
    { id: "none", status: "active", deadlineAt: null, createdAt: "" },
    { id: "late", status: "active", deadlineAt: "2026-12-20", createdAt: "" },
    { id: "soon", status: "active", deadlineAt: "2026-12-17", createdAt: "" },
    { id: "fight", status: "disputed", deadlineAt: "2026-12-17", createdAt: "" },
  ]);
  assert.deepEqual(
    rows.map((r) => r.id),
    ["fight", "soon", "late", "none"],
  );
});

test("deadlineDays handles today, overdue, none", () => {
  const now = new Date(2026, 11, 15, 23, 0);
  assert.equal(deadlineDays("2026-12-15T01:00:00", now), 0);
  assert.equal(deadlineDays("2026-12-13T01:00:00", now), -2);
  assert.equal(deadlineDays(null, now), null);
  assert.equal(deadlineDays("bukan-tanggal", now), null);
});
