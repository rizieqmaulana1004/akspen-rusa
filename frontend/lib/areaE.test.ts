// Wilayah E (audit 2026-12-27): honeypot hilang dari DOM,
// route warisan 410, www->apex, header keamanan + tanpa
// x-powered-by, sitemap Google lengkap, robots, canonical.
// Run: node --test lib/areaE.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (file: string) =>
  readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

test("tidak ada link full-catalog-export di shell/footer", () => {
  assert.doesNotMatch(src("components/AppShell.tsx"), /full-catalog-export/);
});

test("middleware: warisan 410, www 308 ke apex", () => {
  const mw = src("middleware.ts");
  assert.match(mw, /goneRewrite/);
  assert.match(mw, /jelajahi\|library\|acara\|komunitas\|marketplace\|coins\|chat\|contracts\|lists\|adaptasi/);
  // /novel katalog Novel Member (2026-12-28), bukan 410.
  assert.doesNotMatch(mw, /library\|novel\|acara/);
  assert.match(mw, /hostname\.startsWith\("www\."\)/);
  assert.doesNotMatch(mw, /deadNovelRoute/);
});

test("next.config: poweredBy mati, header keamanan, cache statis, tanpa redirect warisan", () => {
  const cfg = src("next.config.mjs");
  assert.match(cfg, /poweredByHeader: false/);
  assert.match(cfg, /X-Content-Type-Options/);
  assert.match(cfg, /frame-ancestors 'none'/);
  assert.match(cfg, /max-age=31536000, immutable/);
  assert.doesNotMatch(cfg, /keMateri/);
});

test("sitemap Google: materi limit 5000 + tools + publik, tanpa baca/legal-doc redirect", () => {
  const sm = src("app/sitemap.ts");
  assert.match(sm, /akspen-materials\?limit=5000/);
  assert.match(sm, /TOOL_OPTIONS\.map/);
  assert.match(sm, /"\/materi"/);
  assert.doesNotMatch(sm, /LEGAL_DOCS/);
  assert.doesNotMatch(sm, /materi\/\$\{[^}]+\}\/baca/);
});

test("robots: sitemap apex, warisan+api dilarang", () => {
  const rb = src("app/robots.ts");
  assert.match(rb, /sitemap: `\$\{SITE_URL\}\/sitemap\.xml`/);
  assert.match(rb, /"\/api\/"/);
  assert.match(rb, /"\/novel"/);
});

test("canonical + JSON-LD + title detail materi", () => {
  assert.match(src("app/layout.tsx"), /application\/ld\+json/);
  assert.match(src("app/layout.tsx"), /"@type": "WebSite"/);
  assert.match(src("app/materi/page.tsx"), /canonical: "\/materi"/);
  assert.match(src("app/tools/page.tsx"), /canonical: "\/tools"/);
  assert.match(src("lib/materiMeta.ts"), /materi\.title/);
  assert.match(src("app/materi/[slug]/page.tsx"), /"@type": "Article"/);
});
