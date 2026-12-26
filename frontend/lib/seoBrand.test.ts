// SEO brand AKSPEN RUSA (2026-12-27): hasil Google sempat
// favicon generik + ringkasan AI nyasar. Yang dijaga: title/
// description menyebut kepanjangan resmi, ikon PNG kelipatan
// 48 + favicon.ico eksplisit, OG/Twitter bergambar, JSON-LD
// Organization/WebSite dengan sameAs Instagram resmi
// @akspen.rusa (titik, bukan underscore).
// Run: node --test lib/seoBrand.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { dictionaries } from "./dictionaries.ts";

const layout = readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8");

test("home title and description carry the full brand name", () => {
  assert.match(
    dictionaries.id.homeTabTitle,
    /AKSPEN RUSA \| Komunitas Aksara Pena Seluruh Indonesia/,
  );
  assert.match(
    dictionaries.id.homeTabDescription,
    /Komunitas Aksara Pena Seluruh Indonesia/,
  );
  assert.ok(dictionaries.id.homeTabDescription.length <= 160);
});

test("explicit favicon sizes for Google Search", () => {
  for (const needle of [
    '"/favicon.ico"',
    '"/pwa-icon/48"',
    '"/pwa-icon/96"',
    '"/pwa-icon/192"',
    '"/pwa-icon/512"',
    '"/apple-icon"',
  ]) {
    assert.ok(layout.includes(needle), `layout icons missing ${needle}`);
  }
});

test("open graph and twitter carry the share image", () => {
  assert.match(layout, /openGraph:/);
  assert.match(layout, /twitter:/);
  assert.ok(layout.includes('"/opengraph-image"'));
  assert.match(layout, /siteName: "AKSPEN RUSA"/);
});

test("json-ld organization and website with official instagram", () => {
  assert.match(layout, /"@type": "Organization"/);
  assert.match(layout, /"@type": "WebSite"/);
  assert.ok(layout.includes("https://www.instagram.com/akspen.rusa/"));
  assert.doesNotMatch(layout, /instagram\.com\/akspen_rusa/);
});
