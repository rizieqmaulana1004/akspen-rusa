// Peringatan anti-copas AKSPEN RUSA: deteksi DevTools hanya
// menyala pada selisih ukuran jendela yang besar, Studio Penulis
// dan admin dikecualikan, dan peringatannya berbahasa Indonesia.
// Run: node --test lib/scraperDeterrent.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  CONSOLE_WARNING_BODY,
  CONSOLE_WARNING_TITLE,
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
  assert.equal(shouldRunDeterrent("/materi"), true);
  assert.equal(shouldRunDeterrent("/jelajahi"), true);
});

test("peringatan AKSPEN RUSA bahasa Indonesia saja, tegas tapi sopan", () => {
  assert.ok(SCRAPER_NOTICE_HTML.startsWith("<!--"));
  assert.ok(SCRAPER_NOTICE_HTML.trimEnd().endsWith("-->"));
  assert.match(SCRAPER_NOTICE_HTML, /PERINGATAN AKSPEN RUSA/);
  assert.match(SCRAPER_NOTICE_HTML, /Dilarang menyalin/);
  assert.match(SCRAPER_NOTICE_HTML, /materi, bab novel/);
  assert.match(SCRAPER_NOTICE_HTML, /aktivitasnya dicatat/);
  assert.equal(CONSOLE_WARNING_TITLE, "PERINGATAN AKSPEN RUSA");
  assert.match(
    CONSOLE_WARNING_BODY,
    /Dilarang menyalin materi atau novel AKSPEN RUSA tanpa izin/,
  );
  assert.match(CONSOLE_WARNING_BODY, /pelanggaran hak cipta/);
  assert.match(CONSOLE_WARNING_BODY, /aktivitasnya dicatat/);
  // Branding dan bahasa lama tidak boleh tersisa.
  assert.doesNotMatch(SCRAPER_NOTICE_HTML, /Novelovia|Notice to scrapers/);
  assert.doesNotMatch(
    `${CONSOLE_WARNING_TITLE}\n${CONSOLE_WARNING_BODY}`,
    /Novelovia|WARNING|copyright violation|Automated access/,
  );
});
