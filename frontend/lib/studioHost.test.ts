// Studio subdomain routing (Rizieq, 2026-12-19):
// studio.domain.com/writer|editor|translator|illustrator|voice,
// /jobs for Pekerjaan, gateway at /. Entering Studio/Pekerjaan
// is wajib lewat subdomain: root entry links point straight at
// studio.<domain> and root creator paths redirect there.
// Run: node --test lib/studioHost.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  creatorHref,
  internalPathForStudioHost,
  isStudioHostname,
  rootCreatorRedirectPath,
  rootHostname,
  shortPathForInternal,
  studioHostAction,
  studioHostname,
} from "./studioHost.ts";

test("studio hostname detection", () => {
  assert.equal(isStudioHostname("studio.dunianaskah.my.id"), true);
  assert.equal(isStudioHostname("studio.novelovia.com"), true);
  assert.equal(isStudioHostname("studio.localhost"), true);
  assert.equal(isStudioHostname("dunianaskah.my.id"), false);
  assert.equal(isStudioHostname("localhost"), false);
  assert.equal(isStudioHostname("studios.example.com"), false);
  assert.equal(rootHostname("studio.dunianaskah.my.id"), "dunianaskah.my.id");
  assert.equal(rootHostname("studio.localhost"), "localhost");
});

test("short paths rewrite onto existing routes", () => {
  assert.equal(internalPathForStudioHost("/"), "/studio");
  for (const role of ["writer", "editor", "translator", "illustrator", "voice"]) {
    assert.equal(internalPathForStudioHost(`/${role}`), `/studio/${role}`);
  }
  assert.equal(
    internalPathForStudioHost("/write/abc/3"),
    "/studio/write/abc/3",
  );
  assert.equal(internalPathForStudioHost("/novels/new"), "/studio/novels/new");
  assert.equal(internalPathForStudioHost("/jobs"), "/marketplace");
  assert.equal(internalPathForStudioHost("/jobs/new"), "/marketplace/new");
  assert.equal(internalPathForStudioHost("/jobs/xyz"), "/marketplace/jobs/xyz");
  assert.equal(internalPathForStudioHost("/komunitas"), null);
  assert.equal(internalPathForStudioHost("/login"), null);
});

test("long creator URLs canonicalize to short on studio host", () => {
  assert.deepEqual(studioHostAction("/studio"), {
    kind: "redirect-short",
    to: "/",
  });
  assert.deepEqual(studioHostAction("/studio/writer"), {
    kind: "redirect-short",
    to: "/writer",
  });
  assert.deepEqual(studioHostAction("/marketplace"), {
    kind: "redirect-short",
    to: "/jobs",
  });
  assert.deepEqual(studioHostAction("/marketplace/jobs/xyz"), {
    kind: "redirect-short",
    to: "/jobs/xyz",
  });
  assert.deepEqual(studioHostAction("/writer"), {
    kind: "rewrite",
    to: "/studio/writer",
  });
  assert.deepEqual(studioHostAction("/"), {
    kind: "rewrite",
    to: "/studio",
  });
});

test("reader surfaces go to root, work surfaces stay", () => {
  for (const p of ["/jelajahi", "/komunitas", "/acara", "/library", "/novel/abc", "/users/u1", "/lists/l1"]) {
    assert.deepEqual(studioHostAction(p), { kind: "redirect-root", to: p });
  }
  for (const p of ["/login", "/register", "/chat", "/coins", "/contracts", "/contracts/c1", "/pengaturan", "/panduan"]) {
    assert.deepEqual(studioHostAction(p), { kind: "next" });
  }
});

test("creatorHref: short on studio, absolute studio URL from root (locale-prefixed)", () => {
  assert.equal(creatorHref("/studio", "studio.novelovia.com"), "/id");
  assert.equal(
    creatorHref("/studio/writer?tab=works", "studio.novelovia.com"),
    "/id/writer?tab=works",
  );
  assert.equal(creatorHref("/marketplace", "studio.localhost"), "/id/jobs");
  // SSR / no origin yet: prefixed long path, middleware redirects.
  assert.equal(creatorHref("/studio/writer", "novelovia.com"), "/id/studio/writer");
  // Root with origin: straight to the studio subdomain, short URL.
  assert.equal(
    creatorHref("/studio/writer", "novelovia.com", "https://novelovia.com"),
    "https://studio.novelovia.com/id/writer",
  );
  assert.equal(
    creatorHref("/studio", "dunianaskah.my.id", "https://dunianaskah.my.id"),
    "https://studio.dunianaskah.my.id/id",
  );
  assert.equal(
    creatorHref("/marketplace", "novelovia.com", "https://novelovia.com"),
    "https://studio.novelovia.com/id/jobs",
  );
  assert.equal(
    creatorHref("/marketplace/jobs/xyz", "novelovia.com", "https://novelovia.com"),
    "https://studio.novelovia.com/id/jobs/xyz",
  );
  assert.equal(
    creatorHref("/studio/writer?tab=works", "www.novelovia.com", "https://www.novelovia.com"),
    "https://studio.novelovia.com/id/writer?tab=works",
  );
  // Local: same scheme+port on studio.localhost.
  assert.equal(
    creatorHref("/studio/writer", "localhost", "http://localhost:3000"),
    "http://studio.localhost:3000/id/writer",
  );
  assert.equal(
    creatorHref("/marketplace/new", "localhost", "http://localhost:3000"),
    "http://studio.localhost:3000/id/jobs/new",
  );
  // Non-creator paths gain the locale prefix everywhere.
  assert.equal(creatorHref("/contracts", "studio.novelovia.com"), "/id/contracts");
  assert.equal(
    creatorHref("/novel/abc", "novelovia.com", "https://novelovia.com"),
    "/id/novel/abc",
  );
  assert.equal(shortPathForInternal("/studio/write/a/1"), "/write/a/1");
});

test("studioHostname + root creator redirect mapping", () => {
  assert.equal(studioHostname("dunianaskah.my.id"), "studio.dunianaskah.my.id");
  assert.equal(studioHostname("www.novelovia.com"), "studio.novelovia.com");
  assert.equal(studioHostname("localhost"), "studio.localhost");
  assert.equal(studioHostname("studio.novelovia.com"), "studio.novelovia.com");
  assert.equal(studioHostname("127.0.0.1"), null);
  assert.equal(studioHostname("intranet"), null);

  assert.equal(rootCreatorRedirectPath("/studio"), "/");
  assert.equal(rootCreatorRedirectPath("/studio/writer"), "/writer");
  assert.equal(rootCreatorRedirectPath("/studio/editor"), "/editor");
  assert.equal(rootCreatorRedirectPath("/studio/translator"), "/translator");
  assert.equal(rootCreatorRedirectPath("/studio/illustrator"), "/illustrator");
  assert.equal(rootCreatorRedirectPath("/studio/voice"), "/voice");
  assert.equal(rootCreatorRedirectPath("/studio/write/abc/3"), "/write/abc/3");
  assert.equal(rootCreatorRedirectPath("/studio/novels/new"), "/novels/new");
  assert.equal(rootCreatorRedirectPath("/marketplace"), "/jobs");
  assert.equal(rootCreatorRedirectPath("/marketplace/new"), "/jobs/new");
  assert.equal(rootCreatorRedirectPath("/marketplace/jobs/xyz"), "/jobs/xyz");
  // Short spellings on root: host swap only.
  assert.equal(rootCreatorRedirectPath("/writer"), "/writer");
  assert.equal(rootCreatorRedirectPath("/jobs/xyz"), "/jobs/xyz");
  // Reader/other surfaces stay on root.
  assert.equal(rootCreatorRedirectPath("/"), null);
  assert.equal(rootCreatorRedirectPath("/novel/abc"), null);
  assert.equal(rootCreatorRedirectPath("/contracts"), null);
  assert.equal(rootCreatorRedirectPath("/login"), null);
});

test("single-origin preview: creator hrefs stay on this host", () => {
  const host = "3100-agrkbklii44lcymvwt7nf4nycq.instabox.tech";
  const origin = `https://${host}`;
  // Long spelling stays; no studio.<host> hop.
  assert.equal(creatorHref("/studio", host, origin, true), "/id/studio");
  assert.equal(
    creatorHref("/studio/writer?tab=works", host, origin, true),
    "/id/studio/writer?tab=works",
  );
  assert.equal(creatorHref("/marketplace", host, origin, true), "/id/marketplace");
  // Short spelling maps onto the long app route, same origin.
  assert.equal(creatorHref("/writer", host, origin, true), "/id/studio/writer");
  assert.equal(creatorHref("/jobs", host, origin, true), "/id/marketplace");
  assert.equal(
    creatorHref("/jobs/xyz", host, origin, true),
    "/id/marketplace/jobs/xyz",
  );
  // No studio subdomain exists for the preview host...
  assert.equal(studioHostname(host, true), null);
  // ...while production (flag off) keeps the subdomain rule.
  assert.equal(studioHostname(host, false), `studio.${host}`);
  assert.equal(
    creatorHref("/studio", host, origin, false),
    `https://studio.${host}/id`,
  );
});
