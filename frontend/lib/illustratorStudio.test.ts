// Unit tests for lib/illustratorStudio.ts —
// run: node --test lib/illustratorStudio.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ISTUDIO_EN,
  ISTUDIO_ID,
  coverUploadProblem,
  deadlineState,
  istudioText,
  movePortfolioItem,
  sortCommissionQueue,
  summarizeIllustratorEarnings,
  type IllustratorContract,
} from "./illustratorStudio.ts";

function contract(
  overrides: Partial<IllustratorContract>,
): IllustratorContract {
  return {
    id: "c1",
    jobId: "j1",
    writer: { id: "w1", displayName: "Penulis" },
    illustrator: { id: "i1", displayName: "Ilustrator" },
    novel: {
      id: "n1",
      slug: "novel",
      title: "Novel",
      language: "id",
      coverUrl: null,
    },
    priceCoins: 250,
    escrow: { total: 250, released: 0, refunded: 0, held: 250 },
    status: "active",
    deliveredCoverUrl: null,
    deliveredCoverPreviewUrl: null,
    coverPreviewWatermarked: false,
    sketch: null,
    createdAt: "2026-12-10T00:00:00Z",
    brief: "brief",
    styleNotes: "",
    deadlineAt: null,
    revisionsIncluded: 2,
    revisionCount: 0,
    rejectReason: "",
    platformFeePercent: 30,
    ...overrides,
  };
}

test("istudio maps have identical keys and placeholders", () => {
  assert.deepEqual(Object.keys(ISTUDIO_EN).sort(), Object.keys(ISTUDIO_ID).sort());
  for (const key of Object.keys(ISTUDIO_ID) as (keyof typeof ISTUDIO_ID)[]) {
    const placeholders = (s: string) =>
      [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    assert.deepEqual(placeholders(ISTUDIO_EN[key]), placeholders(ISTUDIO_ID[key]), key);
  }
});

test("istudioText: dictionary wins, fallback ID/EN, vars filled", () => {
  assert.equal(istudioText({}, "id", "istudio.navQueue"), "Antrean komisi");
  assert.equal(istudioText({}, "en", "istudio.navQueue"), "Commission queue");
  assert.equal(
    istudioText({ "istudio.navQueue": "Dari kamus" }, "id", "istudio.navQueue"),
    "Dari kamus",
  );
  assert.equal(
    istudioText({ istudio: { navQueue: "Nested" } }, "en", "istudio.navQueue"),
    "Nested",
  );
  assert.equal(
    istudioText({}, "id", "istudio.deadlineInDays", { days: 3 }),
    "Tenggat 3 hari lagi",
  );
});

test("deadlineState buckets by whole local days", () => {
  const now = new Date(2026, 11, 14, 10, 0);
  assert.deepEqual(deadlineState(null, now), { kind: "none" });
  assert.deepEqual(deadlineState("bukan-tanggal", now), { kind: "none" });
  assert.deepEqual(deadlineState(new Date(2026, 11, 12).toISOString(), now), {
    kind: "overdue",
    days: 2,
  });
  assert.deepEqual(deadlineState(new Date(2026, 11, 14, 23).toISOString(), now), {
    kind: "today",
  });
  assert.deepEqual(deadlineState(new Date(2026, 11, 16).toISOString(), now), {
    kind: "soon",
    days: 2,
  });
  assert.deepEqual(deadlineState(new Date(2026, 11, 25).toISOString(), now), {
    kind: "later",
    days: 11,
  });
});

test("queue: active first by deadline, delivered next, finished last", () => {
  const sorted = sortCommissionQueue([
    contract({ id: "done", status: "completed" }),
    contract({ id: "waiting", status: "delivered", deadlineAt: "2026-12-15T00:00:00Z" }),
    contract({ id: "active-late", status: "active", deadlineAt: "2026-12-20T00:00:00Z" }),
    contract({ id: "active-none", status: "active" }),
    contract({ id: "active-soon", status: "active", deadlineAt: "2026-12-16T00:00:00Z" }),
  ]);
  assert.deepEqual(
    sorted.map((c) => c.id),
    ["active-soon", "active-late", "active-none", "waiting", "done"],
  );
});

test("earnings summary counts only own illustrator contracts", () => {
  const summary = summarizeIllustratorEarnings(
    [
      contract({
        id: "a",
        status: "completed",
        escrow: { total: 250, released: 250, refunded: 0, held: 0 },
      }),
      contract({ id: "b", status: "active" }),
      contract({
        id: "c",
        illustrator: { id: "lain", displayName: "Lain" },
        status: "active",
      }),
      contract({
        id: "d",
        status: "cancelled",
        escrow: { total: 250, released: 0, refunded: 250, held: 0 },
      }),
    ],
    "i1",
  );
  assert.deepEqual(summary, {
    releasedCoins: 250,
    heldCoins: 250,
    activeCount: 1,
    completedCount: 1,
  });
});

test("portfolio move up/down, edges are no-ops", () => {
  assert.deepEqual(movePortfolioItem(["a", "b", "c"], 1, -1), ["b", "a", "c"]);
  assert.deepEqual(movePortfolioItem(["a", "b", "c"], 1, 1), ["a", "c", "b"]);
  assert.deepEqual(movePortfolioItem(["a", "b"], 0, -1), ["a", "b"]);
  assert.deepEqual(movePortfolioItem(["a", "b"], 1, 1), ["a", "b"]);
});

test("upload rules mirror the server (5MB, jpg/png/webp)", () => {
  assert.equal(coverUploadProblem({ size: 1024, type: "image/png" }), null);
  assert.equal(
    coverUploadProblem({ size: 6 * 1024 * 1024, type: "image/png" }),
    "too_large",
  );
  assert.equal(coverUploadProblem({ size: 1024, type: "image/gif" }), "bad_type");
});
