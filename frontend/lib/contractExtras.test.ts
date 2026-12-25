// Contract-extras helpers: deadline countdown parts, extension
// decision rights (only the other party decides), history labels.
// Run: node --test lib/contractExtras.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  canDecideExtension,
  deadlineParts,
  hasPendingExtension,
  historyChapterNumber,
  historyLabelKey,
  remainingSecondsUntil,
} from "./contractExtras.ts";

test("deadlineParts splits remaining time into days/hours/minutes", () => {
  assert.deepEqual(deadlineParts(3 * 86400 + 5 * 3600 + 20 * 60), {
    overdue: false,
    days: 3,
    hours: 5,
    minutes: 20,
  });
  assert.deepEqual(deadlineParts(3600 + 30 * 60), {
    overdue: false,
    days: 0,
    hours: 1,
    minutes: 30,
  });
  // Sub-minute: all zeros so the UI says "under 1 minute".
  assert.deepEqual(deadlineParts(45), {
    overdue: false,
    days: 0,
    hours: 0,
    minutes: 0,
  });
});

test("deadlineParts marks past deadlines overdue with magnitude", () => {
  assert.deepEqual(deadlineParts(-(2 * 86400 + 3600)), {
    overdue: true,
    days: 2,
    hours: 1,
    minutes: 0,
  });
  assert.equal(deadlineParts(0).overdue, false);
});

test("remainingSecondsUntil handles missing/invalid deadlines", () => {
  const now = Date.parse("2026-12-15T00:00:00Z");
  assert.equal(remainingSecondsUntil(null, now), null);
  assert.equal(remainingSecondsUntil("bukan-tanggal", now), null);
  assert.equal(remainingSecondsUntil("2026-12-16T00:00:00Z", now), 86400);
  assert.equal(remainingSecondsUntil("2026-12-14T00:00:00Z", now), -86400);
});

test("only the other party can decide a pending extension", () => {
  const pending = { status: "pending", requestedBy: "user-a" };
  assert.equal(canDecideExtension(pending, "user-b"), true);
  // The requester never decides their own request.
  assert.equal(canDecideExtension(pending, "user-a"), false);
  // Unknown viewer: no buttons (backend 403 is the backstop).
  assert.equal(canDecideExtension(pending, ""), false);
  // Decided requests show no buttons.
  assert.equal(
    canDecideExtension({ status: "approved", requestedBy: "user-a" }, "user-b"),
    false,
  );
  assert.equal(
    canDecideExtension({ status: "rejected", requestedBy: "user-a" }, "user-b"),
    false,
  );
});

test("hasPendingExtension spots an undecided request", () => {
  assert.equal(hasPendingExtension([]), false);
  assert.equal(
    hasPendingExtension([{ status: "approved", requestedBy: "a" }]),
    false,
  );
  assert.equal(
    hasPendingExtension([
      { status: "approved", requestedBy: "a" },
      { status: "pending", requestedBy: "b" },
    ]),
    true,
  );
});

test("historyLabelKey maps known kinds and payment_* ledger kinds", () => {
  assert.equal(historyLabelKey("created"), "ctHistCreated");
  assert.equal(historyLabelKey("milestone_accepted"), "ctHistMilestoneAccepted");
  assert.equal(
    historyLabelKey("deadline_extension_approved"),
    "ctHistExtensionApproved",
  );
  assert.equal(historyLabelKey("payment_escrow_release"), "ctHistPayment");
  assert.equal(historyLabelKey("sesuatu_baru"), null);
});

test("historyChapterNumber reads the chapter out of backend detail", () => {
  assert.equal(historyChapterNumber("Bab 12 terkirim (1200 kata)"), 12);
  assert.equal(historyChapterNumber("Kontrak dibuat"), null);
});
