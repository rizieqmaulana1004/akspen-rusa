// Unit tests for lib/authorHelpers.ts —
// run: node --test lib/authorHelpers.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  chapterStockpile,
  characterLastAppearances,
  unresolvedPlotThreads,
} from "./authorHelpers.ts";
import type { ConflictGraph } from "./conflictGraph.ts";

test("last appearance: name, alias, bible token, whole-word only", () => {
  const chapters = [
    { id: "c3", number: 3, title: "Pulang", body: "Sinta menunggu. [[bible:b1|Dia]] datang." },
    { id: "c1", number: 1, title: "Awal", body: "Raka dan Sinta bertemu. Rakan bukan Raka." },
    { id: "c2", number: 2, title: "Tengah", body: "Ka berjalan sendiri." },
  ];
  const [raka, sinta, budi] = characterLastAppearances(
    [
      { id: "b1", name: "Raka", aliases: ["Ka"] },
      { name: "Sinta" },
      { name: "Budi" },
    ],
    chapters,
  );
  // Raka: ch1 name, ch2 alias, ch3 bible token.
  assert.equal(raka.lastChapterNumber, 3);
  assert.equal(raka.lastChapterId, "c3");
  assert.equal(raka.mentionChapterCount, 3);
  assert.equal(raka.chaptersSinceLast, 0);
  assert.equal(sinta.lastChapterNumber, 3);
  assert.equal(sinta.mentionChapterCount, 2);
  assert.equal(budi.lastChapterNumber, null);
  assert.equal(budi.chaptersSinceLast, null);
});

test("last appearance: substring does not count", () => {
  const [ana] = characterLastAppearances(
    [{ name: "Ana" }],
    [{ number: 5, body: "Ananda tersenyum." }],
  );
  assert.equal(ana.lastChapterNumber, null);
});

const graph: ConflictGraph = {
  nodes: [
    { id: "k1", type: "clue", title: "Kunci patah", note: "", x: 0, y: 0 },
    { id: "k2", type: "clue", title: "Surat basah", note: "", x: 0, y: 0 },
    { id: "k3", type: "conflict", title: "Pengkhianatan", note: "", x: 0, y: 0 },
    { id: "k4", type: "conflict", title: "Utang lama", note: "", x: 0, y: 0 },
    { id: "e1", type: "event", title: "Kebakaran", note: "", x: 0, y: 0 },
    { id: "r1", type: "revelation", title: "Pelaku terungkap", note: "", x: 0, y: 0 },
  ],
  edges: [
    { id: "a", from: "k1", to: "e1", label: "leads" },
    { id: "b", from: "e1", to: "r1", label: "reveals" },
    { id: "c", from: "k3", to: "e1", label: "causes" },
    // k2: no outgoing. k4 -> k2 dead end.
    { id: "d", from: "k4", to: "k2", label: "related" },
  ],
};

test("unresolved threads: transitive path resolves, dead ends remain", () => {
  const unresolved = unresolvedPlotThreads(graph);
  assert.deepEqual(unresolved.map((u) => u.nodeId).sort(), ["k2", "k4"]);
  assert.equal(unresolved.find((u) => u.nodeId === "k2")?.reason, "no-outgoing");
  assert.equal(unresolved.find((u) => u.nodeId === "k4")?.reason, "no-revelation-path");
});

test("unresolved threads: direct-only mode", () => {
  const unresolved = unresolvedPlotThreads(graph, { transitive: false });
  // k1/k3 only reach revelation via e1, so they count as unresolved.
  assert.deepEqual(unresolved.map((u) => u.nodeId).sort(), ["k1", "k2", "k3", "k4"]);
});

test("stockpile: buffer days at cadence, ignores published/past", () => {
  const now = new Date("2026-12-13T00:00:00Z");
  const chapters = [
    { scheduledAt: "2026-12-14T00:00:00Z", isPublished: false },
    { scheduledAt: "2026-12-16T00:00:00Z", isPublished: false },
    { scheduledAt: "2026-12-18T00:00:00Z", isPublished: false },
    { scheduledAt: "2026-12-20T00:00:00Z", isPublished: true },
    { scheduledAt: "2026-12-01T00:00:00Z", isPublished: false },
    { scheduledAt: null, isPublished: false },
  ];
  const stock = chapterStockpile(chapters, { cadencePerWeek: 3, now });
  assert.equal(stock.scheduledCount, 3);
  assert.ok(Math.abs(stock.intervalDays - 7 / 3) < 1e-9);
  assert.ok(Math.abs(stock.bufferDays - 7) < 1e-9);
  assert.equal(stock.nextScheduledAt, "2026-12-14T00:00:00.000Z");
  assert.equal(stock.status, "healthy");
  assert.ok((stock.daysUntilEmpty ?? 0) > 7);
});

test("stockpile: empty and low", () => {
  const now = new Date("2026-12-13T00:00:00Z");
  assert.equal(chapterStockpile([], { now }).status, "empty");
  const low = chapterStockpile(
    [{ scheduledAt: "2026-12-14T00:00:00Z" }],
    { cadencePerWeek: 7, now },
  );
  assert.equal(low.bufferDays, 1);
  assert.equal(low.status, "low");
});
