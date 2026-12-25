import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  countWriterOffers,
  isFanficMyTurn,
  writerOffersHref,
} from "./writerOffers.ts";

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("fanfic my-turn: incoming pending + outgoing countered only", () => {
  assert.equal(isFanficMyTurn({ direction: "incoming", status: "pending" }), true);
  assert.equal(isFanficMyTurn({ direction: "outgoing", status: "countered" }), true);
  // Incoming countered = author countered, waiting on the other
  // side — the gate used to overcount this.
  assert.equal(isFanficMyTurn({ direction: "incoming", status: "countered" }), false);
  assert.equal(isFanficMyTurn({ direction: "outgoing", status: "pending" }), false);
  assert.equal(isFanficMyTurn({ direction: "incoming", status: "accepted" }), false);
});

test("badge counts: cover+audio pending included, closed jobs excluded", () => {
  const counts = countWriterOffers({
    fanfic: [
      { direction: "incoming", status: "pending" },
      { direction: "incoming", status: "countered" },
      { direction: "outgoing", status: "countered" },
    ],
    marketJobs: [
      { status: "open", bidCount: 2 },
      { status: "filled", bidCount: 5 },
    ],
    coverJobs: [
      { status: "open", pendingBidCount: 3 },
      { status: "filled", pendingBidCount: 4 },
    ],
    audioJobs: [
      { status: "open", pendingApplicationCount: 1 },
      { status: "cancelled", pendingApplicationCount: 9 },
    ],
    adaptationOffers: [
      { direction: "incoming", status: "pending" },
      { direction: "incoming", status: "countered" },
      { direction: "outgoing", status: "pending" },
      { direction: "outgoing", status: "countered" },
    ],
  });
  assert.deepEqual(counts, {
    fanfic: 2,
    adaptation: 1,
    market: 2,
    cover: 3,
    audio: 1,
    jobs: 6,
    total: 9,
  });
  assert.deepEqual(countWriterOffers({}), {
    fanfic: 0,
    adaptation: 0,
    market: 0,
    cover: 0,
    audio: 0,
    jobs: 0,
    total: 0,
  });
});

test("author offers href stays in Studio Penulis", () => {
  assert.equal(writerOffersHref(), "/studio/writer?tab=offers");
  assert.equal(
    writerOffersHref("fanfic"),
    "/studio/writer?tab=offers&part=fanfic",
  );
  assert.equal(
    writerOffersHref("cover", { job: "j 1" }),
    "/studio/writer?tab=offers&part=cover&job=j+1",
  );
});

test("writer studio has no offers tab; gate has no offers or payout", () => {
  const hub = read("components/StudioHubClient.tsx");
  const writer = read("components/WriterStudio.tsx");
  // AKSPEN: Penawaran (fanfic/adaptasi/marketplace) dicabut.
  // Studio Penulis hanya Beranda/Karya/Statistik; tidak ada
  // badge penawaran, dan gerbang tidak membawa baris penawaran,
  // kontrak worker, atau saldo/Tarik.
  assert.ok(!writer.includes("countWriterOffers"), "no writer offer badge");
  assert.ok(!writer.includes("tab=works&part=fanfic"), "no legacy fanfic link");
  assert.ok(!writer.includes('key: "offers"'), "no Penawaran tab");
  for (const tab of ['key: "home"', 'key: "works"', 'key: "stats"']) {
    assert.ok(writer.includes(tab), `writer tab ${tab}`);
  }
  assert.ok(!hub.includes("countWriterOffers"), "no offers on the gate");
  assert.ok(!hub.includes("writerOffersHref"), "no author offer rows on gate");
  assert.ok(!hub.includes("c.worker.id === user.id"), "no gate worker contracts");
  assert.ok(!hub.includes("gateOffersError"), "no gate offers fetch");
  // No marketplace job bids from Editor/Translator/Ilustrator/VO.
  for (const gone of [
    "fetchJobs",
    "fetchCoverJobs",
    "fetchAudiobookJobs",
    "/marketplace/jobs/",
    "WriterOfferDecisions",
  ]) {
    assert.ok(!writer.includes(gone), `writer studio must not carry ${gone}`);
  }
  // Tanpa monetisasi: tidak ada saldo bisa ditarik/total di gerbang.
  assert.ok(!hub.includes("summary.availableCoins"), "no withdrawable source");
  assert.ok(!hub.includes('t["payout.available"]'), "no withdrawable label");
  assert.ok(!hub.includes('"Saldo total"'), "no total balance label");
  assert.ok(!hub.includes("{t.yourBalance}"), "no coin balance on gate");
});
