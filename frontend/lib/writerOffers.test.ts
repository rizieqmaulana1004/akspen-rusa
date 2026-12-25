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

test("gate + writer studio share semantics and author destinations", () => {
  const hub = read("components/StudioHubClient.tsx");
  const writer = read("components/WriterStudio.tsx");
  const decisions = read("components/WriterOfferDecisions.tsx");
  for (const src of [hub, writer]) {
    assert.ok(src.includes("countWriterOffers"), "shared badge counter");
    assert.ok(
      !src.includes("tab=works&part=fanfic"),
      "no legacy fanfic link",
    );
  }
  // Pure author never routed into role studios for own bids/contracts.
  assert.ok(!writer.includes("/studio/illustrator?section=jobs"), "cover row stays");
  assert.ok(!writer.includes("/studio/voice?section=jobs"), "audio row stays");
  // Gate isi sama semua role (Rizieq, 2026-12-24): author
  // offer rows live in Studio Penulis Penawaran, not on the
  // gate; gate Kontrak aktif is worker-side only.
  assert.ok(!hub.includes("writerOffersHref"), "no author offer rows on gate");
  assert.ok(hub.includes("c.worker.id === user.id"), "gate contracts worker-side");
  assert.ok(hub.includes("c.illustrator.id === user.id"), "gate cover worker-side");
  assert.ok(hub.includes("c.voiceActor.id === user.id"), "gate audio worker-side");
  // Decisions happen author-side with existing server endpoints.
  for (const fn of [
    "acceptCoverBid",
    "acceptAudiobookApplication",
    "acceptCoverContract",
    "rejectCoverContract",
    "VoiceDeliveries",
  ]) {
    assert.ok(decisions.includes(fn), fn);
  }
  // Withdrawable beside Tarik, total labeled separately.
  assert.ok(hub.includes("summary.availableCoins"), "withdrawable source");
  assert.ok(hub.includes('t["payout.available"]'), "withdrawable label");
  assert.ok(hub.includes('"Saldo total"'), "total labeled apart");
  assert.ok(!hub.includes("{t.yourBalance}"), "total not beside Tarik unlabeled");
  // Gate offer fetch failures are honest, not silent.
  assert.ok(hub.includes("gateOffersError"), "gate offers error state");
  assert.ok(hub.includes("hubOffersLoadError"), "gate offers error copy");
});
