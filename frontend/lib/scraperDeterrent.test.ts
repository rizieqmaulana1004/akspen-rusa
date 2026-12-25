// Scraper deterrent: DevTools heuristic fires only on a large
// outer/inner delta, Studio/admin are exempt, and the notice is a
// bilingual HTML comment without profanity.
// Run: node --test lib/scraperDeterrent.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  CONSOLE_WARNING_BODY,
  SCRAPER_NOTICE_HTML,
  isDevToolsLikelyOpen,
  shouldRunDeterrent,
} from "./scraperDeterrent.ts";

test("ordinary window (browser chrome only) is not flagged", () => {
  assert.equal(
    isDevToolsLikelyOpen({
      outerWidth: 1920,
      innerWidth: 1920,
      outerHeight: 1080,
      innerHeight: 953,
    }),
    false,
  );
  // Phone: outer == inner.
  assert.equal(
    isDevToolsLikelyOpen({
      outerWidth: 390,
      innerWidth: 390,
      outerHeight: 844,
      innerHeight: 844,
    }),
    false,
  );
});

test("docked DevTools (large delta) is flagged", () => {
  assert.equal(
    isDevToolsLikelyOpen({
      outerWidth: 1920,
      innerWidth: 1400,
      outerHeight: 1080,
      innerHeight: 953,
    }),
    true,
  );
  assert.equal(
    isDevToolsLikelyOpen({
      outerWidth: 1920,
      innerWidth: 1920,
      outerHeight: 1080,
      innerHeight: 700,
    }),
    true,
  );
});

test("Studio and admin are exempt, reading surfaces are not", () => {
  assert.equal(shouldRunDeterrent("/studio"), false);
  assert.equal(shouldRunDeterrent("/studio/writer"), false);
  assert.equal(shouldRunDeterrent("/admin"), false);
  assert.equal(shouldRunDeterrent("/admin/moderation"), false);
  assert.equal(shouldRunDeterrent("/"), true);
  assert.equal(shouldRunDeterrent("/novel/x/chapter/1"), true);
  assert.equal(shouldRunDeterrent("/jelajahi"), true);
});

test("notice is a bilingual HTML comment, firm but professional", () => {
  assert.ok(SCRAPER_NOTICE_HTML.startsWith("<!--"));
  assert.ok(SCRAPER_NOTICE_HTML.trimEnd().endsWith("-->"));
  assert.match(SCRAPER_NOTICE_HTML, /Pemberitahuan untuk scraper/);
  assert.match(SCRAPER_NOTICE_HTML, /Notice to scrapers/);
  assert.match(CONSOLE_WARNING_BODY, /pelanggaran hak cipta/);
  assert.match(CONSOLE_WARNING_BODY, /copyright violation/);
});
