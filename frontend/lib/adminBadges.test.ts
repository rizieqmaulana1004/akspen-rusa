// Run: node --test lib/adminBadges.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { computeAdminBadges } from "./adminBadges.ts";

test("32 open flags badge 32, not 64 (no holds double-count)", () => {
  const badges = computeAdminBadges({
    dashboard: { reportsOpen: 0, disputesOpen: 0, abuseFlagsOpen: 32 },
    disputeHolds: 0,
    payoutsPending: 0,
    plagiarismOpen: 0,
  });
  assert.equal(badges["anti-abuse"], 32);
  assert.equal(badges.holds, undefined);
  const moderationGroup = Object.values(badges).reduce((a, b) => a + b, 0);
  assert.equal(moderationGroup, 32);
});

test("dispute holds and flags count separately, failures stay absent", () => {
  const badges = computeAdminBadges({
    dashboard: { reportsOpen: 2, disputesOpen: 3, abuseFlagsOpen: 32 },
    disputeHolds: 5,
    payoutsPending: null,
    plagiarismOpen: 4,
  });
  assert.deepEqual(badges, {
    reports: 2,
    disputes: 3,
    "anti-abuse": 32,
    holds: 5,
    plagiarism: 4,
  });
  assert.deepEqual(
    computeAdminBadges({
      dashboard: null,
      disputeHolds: null,
      payoutsPending: null,
      plagiarismOpen: null,
    }),
    {},
  );
});

test("unread support chat badges the chat section only", () => {
  const badges = computeAdminBadges({
    dashboard: null,
    disputeHolds: null,
    payoutsPending: null,
    plagiarismOpen: null,
    chatUnread: 7,
  });
  assert.deepEqual(badges, { chat: 7 });
  assert.deepEqual(
    computeAdminBadges({
      dashboard: null,
      disputeHolds: null,
      payoutsPending: null,
      plagiarismOpen: null,
      chatUnread: 0,
    }),
    {},
  );
});

test("open post reports badge the post-reports section only", () => {
  const badges = computeAdminBadges({
    dashboard: null,
    disputeHolds: null,
    payoutsPending: null,
    plagiarismOpen: null,
    postReportsOpen: 3,
  });
  assert.deepEqual(badges, { "post-reports": 3 });
});
