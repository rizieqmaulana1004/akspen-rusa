import { test } from "node:test";
import assert from "node:assert/strict";
import { notificationHref } from "./notificationHref.ts";

test("legacy suggestion notification rewrites to the chapter", () => {
  assert.equal(
    notificationHref({
      kind: "suggestion_new",
      href: "/studio?view=comments",
      payload: { novel_slug: "hujan-di-pelabuhan", chapter_number: 2 },
    }),
    "/studio/write/hujan-di-pelabuhan/2",
  );
});

test("other notifications keep their href; empty falls back", () => {
  // Stale comments-inbox href (Fanshub era) rewrites too.
  assert.equal(
    notificationHref({ kind: "comment_new", href: "/studio?view=comments", payload: {} }),
    "/komunitas",
  );
  assert.equal(
    notificationHref({
      kind: "comment_new",
      href: "/studio?view=comments",
      payload: { novel_id: "abc-123", chapter_number: 3 },
    }),
    "/novel/abc-123/chapter/3",
  );
  assert.equal(
    notificationHref({ kind: "suggestion_new", href: "", payload: {} }),
    "/studio",
  );
});

test("stale fanshub seed href rewrites away from Pesan", () => {
  assert.equal(
    notificationHref({
      kind: "comment_reply",
      href: "/chat?tab=fanshub",
      payload: { novel_id: "abc-123", chapter_number: 12 },
    }),
    "/novel/abc-123/chapter/12",
  );
  assert.equal(
    notificationHref({ kind: "comment_reply", href: "/chat?tab=fanshub", payload: {} }),
    "/komunitas",
  );
});

test("removed creator surfaces never deep-link from notifications", () => {
  for (const href of [
    "/marketplace",
    "/marketplace/jobs/abc",
    "/contracts/abc",
    "/jobs",
    "/studio/editor",
    "/studio/translator",
    "/studio/illustrator",
    "/studio/voice",
    "/editor",
  ]) {
    assert.equal(
      notificationHref({ kind: "bid_new", href, payload: {} }),
      "/studio",
      href,
    );
  }
});
