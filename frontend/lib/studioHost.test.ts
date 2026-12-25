// AKSPEN RUSA: no studio subdomain (Rizieq, 2026-12-25).
// Studio lives on the same domain under /studio/*, the logo
// goes to Beranda on the same domain, no href hops to
// studio.<domain>. Run: node --test lib/studioHost.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  creatorHref,
  internalPathForStudioHost,
  isStudioHostname,
  STUDIO_SINGLE_ORIGIN,
  studioHostname,
} from "./studioHost.ts";

test("no studio subdomain exists in AKSPEN", () => {
  assert.equal(STUDIO_SINGLE_ORIGIN, true);
  for (const host of ["studio.dunianaskah.my.id","studio.novelovia.com","studio.localhost","dunianaskah.my.id","localhost"]) {
    assert.equal(isStudioHostname(host), false, host);
    assert.equal(studioHostname(host), null, host);
  }
});

test("creator hrefs stay on the same domain, long /studio spelling", () => {
  for (const [host, origin] of [
    ["novelovia.com", "https://novelovia.com"],
    ["dunianaskah.my.id", "https://dunianaskah.my.id"],
    ["localhost", "http://localhost:3000"],
    ["studio.novelovia.com", "https://studio.novelovia.com"],
  ] as const) {
    assert.equal(creatorHref("/studio", host, origin), "/studio", host);
    assert.equal(creatorHref("/studio/writer?tab=works", host, origin), "/studio/writer?tab=works", host);
    assert.equal(creatorHref("/writer", host, origin), "/studio/writer", host);
    assert.equal(creatorHref("/", host, origin), "/", host);
    assert.equal(creatorHref("/materi", host, origin), "/materi", host);
    assert.equal(creatorHref("/jelajahi", host, origin), "/jelajahi", host);
    assert.equal(creatorHref("/acara", host, origin), "/acara", host);
    assert.equal(creatorHref("/admin", host, origin), "/admin", host);
  }
});

test("removed creator spellings map nowhere", () => {
  for (const gone of ["/editor", "/translator", "/illustrator", "/voice", "/jobs"]) {
    assert.equal(internalPathForStudioHost(gone), null, gone);
    assert.equal(creatorHref(gone, "novelovia.com", "https://novelovia.com"), gone, gone);
  }
});
