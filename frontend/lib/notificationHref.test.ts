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
    "/materi",
  );
  assert.equal(
    notificationHref({
      kind: "comment_new",
      href: "/studio?view=comments",
      payload: { novel_id: "abc-123", chapter_number: 3 },
    }),
    "/materi",
  );
  assert.equal(
    notificationHref({ kind: "suggestion_new", href: "", payload: {} }),
    "/",
  );
});

test("stale fanshub seed href rewrites away from Pesan", () => {
  assert.equal(
    notificationHref({
      kind: "comment_reply",
      href: "/chat?tab=fanshub",
      payload: { novel_id: "abc-123", chapter_number: 12 },
    }),
    "/materi",
  );
  assert.equal(
    notificationHref({ kind: "comment_reply", href: "/chat?tab=fanshub", payload: {} }),
    "/materi",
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
      "/",
      href,
    );
  }
});

test("href mati warisan Novelovia dan href eksternal tidak diikuti", () => {
  for (const href of [
    "/novel/abc/chapter/1",
    "/komunitas",
    "/chat",
    "/coins",
    "/id/novel/abc",
    "https://contoh.invalid/phishing",
    "//contoh.invalid/phishing",
    "javascript:alert(1)",
  ]) {
    assert.equal(
      notificationHref({ kind: "chapter_new", href, payload: {} }),
      "/",
      href,
    );
  }
  assert.equal(
    notificationHref({
      kind: "comment_reply",
      href: "/novel/abc/chapter/1",
      payload: { materi_slug: "dasar-cerpen" },
    }),
    "/materi/dasar-cerpen",
  );
  assert.equal(
    notificationHref({ kind: "comment_new", href: "/materi/dasar-cerpen", payload: {} }),
    "/materi/dasar-cerpen",
  );
});

test("kind AKSPEN: komentar materi, praktik terkirim, praktik dinilai", () => {
  assert.equal(
    notificationHref({ kind: "material_comment", href: "/materi/dasar-cerpen", payload: { material_slug: "dasar-cerpen" } }),
    "/materi/dasar-cerpen",
  );
  assert.equal(
    notificationHref({ kind: "material_comment_reply", href: "", payload: { material_slug: "dasar cerpen" } }),
    "/materi/dasar%20cerpen",
  );
  assert.equal(
    notificationHref({ kind: "practice_submitted", href: "/admin", payload: { material_slug: "dasar-cerpen" } }),
    "/admin#antrean-praktik",
  );
  assert.equal(
    notificationHref({ kind: "practice_reviewed", href: "/materi/dasar-cerpen", payload: { material_slug: "dasar-cerpen" } }),
    "/materi/dasar-cerpen",
  );
  assert.equal(
    notificationHref({ kind: "practice_reviewed", href: "", payload: {} }),
    "/praktik",
  );
});

test("bab baru penulis diikuti mendarat di bab AKSPEN dari payload", () => {
  assert.equal(
    notificationHref({
      kind: "akspen_chapter_new",
      href: "/novel/hujan/chapter/5",
      payload: { actor_name: "Sari", novel_title: "Hujan", chapter_number: 5, chapter_title: "Pulang" },
    }),
    "/novel/hujan/chapter/5",
  );
  assert.equal(
    notificationHref({
      kind: "author_new_chapter",
      href: "",
      payload: { novel_slug: "hujan" },
    }),
    "/novel/hujan",
  );
  // Href di luar pola bab novel persis tidak di-whitelist.
  for (const href of [
    "/novel/hujan",
    "/novel/hujan/chapter/5?x=1",
    "/novel/hujan/chapter/abc",
    "https://contoh.invalid/novel/hujan/chapter/5",
  ]) {
    assert.equal(
      notificationHref({ kind: "akspen_chapter_new", href, payload: {} }),
      "/",
      href,
    );
  }
});
