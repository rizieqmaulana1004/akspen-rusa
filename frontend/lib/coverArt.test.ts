// Unit tests for lib/coverArt.ts — run: node --test lib/coverArt.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { heroCoverUrl, isLegacyGradientCover, isTypographicCover, usableCoverUrl } from "./coverArt.ts";

const legacySvg =
  `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800">` +
  `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
  `<stop offset="0" stop-color="#7c3aed"/><stop offset="1" stop-color="#db2777"/>` +
  `</linearGradient></defs><rect width="600" height="800" fill="url(#g)"/>` +
  `<text x="300" y="460" font-size="340" text-anchor="middle" fill="#fff">S</text></svg>`;

const flatSvg =
  `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800">` +
  `<rect width="600" height="800" fill="#26262B"/>` +
  `<text x="96" y="112" font-size="25" fill="#A5F3FC">FANTASI</text></svg>`;

test("legacy gradient SVG data URI (url-escaped) is rejected", () => {
  const url = "data:image/svg+xml," + encodeURIComponent(legacySvg);
  assert.equal(isLegacyGradientCover(url), true);
  assert.equal(usableCoverUrl(url), null);
});

test("legacy gradient SVG data URI (base64) is rejected", () => {
  const url =
    "data:image/svg+xml;base64," + Buffer.from(legacySvg).toString("base64");
  assert.equal(isLegacyGradientCover(url), true);
  assert.equal(usableCoverUrl(url), null);
});

test("radial gradient + charset meta is rejected", () => {
  const svg = legacySvg.replace(/linearGradient/g, "radialGradient");
  const url =
    "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  assert.equal(isLegacyGradientCover(url), true);
});

test("flat typographic seed SVG is also a placeholder (component renders it)", () => {
  const url = "data:image/svg+xml," + encodeURIComponent(flatSvg);
  assert.equal(isLegacyGradientCover(url), true);
  assert.equal(usableCoverUrl(url), null);
});

test("pink/purple bubble variant without gradient tag is rejected", () => {
  // Older seed variant Melfisa still saw in the catalog: solid
  // saturated ground + translucent circles, no gradient element.
  const bubbleSvg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800">` +
    `<rect width="600" height="800" fill="#db2777"/>` +
    `<circle cx="120" cy="180" r="90" fill="#f472b6" opacity="0.55"/>` +
    `<circle cx="470" cy="620" r="130" fill="#7c3aed" opacity="0.5"/>` +
    `<text x="300" y="460" font-size="340" text-anchor="middle" fill="#fff">S</text></svg>`;
  for (const url of [
    "data:image/svg+xml," + encodeURIComponent(bubbleSvg),
    "data:image/svg+xml;base64," + Buffer.from(bubbleSvg).toString("base64"),
    "  DATA:IMAGE/SVG+XML;charset=utf-8," + encodeURIComponent(bubbleSvg),
    "data:image/svg," + encodeURIComponent(bubbleSvg),
  ]) {
    assert.equal(isLegacyGradientCover(url), true, url.slice(0, 40));
    assert.equal(usableCoverUrl(url), null);
  }
});

test("CSS-gradient style variant is rejected", () => {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg"><style>.g{fill:linear-gradient(#db2777,#7c3aed)}</style>` +
    `<rect class="g" width="600" height="800"/></svg>`;
  const url = "data:image/svg+xml," + encodeURIComponent(svg);
  assert.equal(isLegacyGradientCover(url), true);
  assert.equal(usableCoverUrl(url), null);
});

test("real art URLs pass through untouched", () => {
  for (const url of [
    "https://cdn.example.com/covers/a.jpg",
    "/uploads/covers/0123456789abcdef0123456789abcdef.jpg",
    "data:image/jpeg;base64,/9j/4AAQSkZJRg==",
  ]) {
    assert.equal(isLegacyGradientCover(url), false, url);
    assert.equal(usableCoverUrl(url), url);
  }
});

test("empty values stay empty", () => {
  assert.equal(isLegacyGradientCover(null), false);
  assert.equal(isLegacyGradientCover(undefined), false);
  assert.equal(isLegacyGradientCover(""), false);
  assert.equal(usableCoverUrl(null), null);
  assert.equal(usableCoverUrl(undefined), null);
  assert.equal(usableCoverUrl(""), null);
});

test("legacy /covers/*.svg path is a placeholder, uploads are art", () => {
  for (const url of ["/covers/senja.svg", "https://x.example/covers/a.SVG?v=2"]) {
    assert.equal(isLegacyGradientCover(url), true, url);
    assert.equal(usableCoverUrl(url), null);
  }
  for (const url of [
    "/uploads/covers/0123456789abcdef0123456789abcdef.png",
    "https://cdn.example.com/art/cover.svg",
  ]) {
    assert.equal(isLegacyGradientCover(url), false, url);
    assert.equal(usableCoverUrl(url), url);
  }
});

test("seedall marked typographic cover renders as real cover art", () => {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><!--seedall-cover-->` +
    `<rect width="600" height="800" fill="#26262B"/>` +
    `<text x="96" y="430" font-size="54" fill="#F4F4F5">Arsip Orang</text></svg>`;
  const url = "data:image/svg+xml," + encodeURIComponent(svg);
  assert.equal(isLegacyGradientCover(url), false);
  assert.equal(usableCoverUrl(url), url);
});

test("typographic seed cover is card art but never hero backdrop art", () => {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg"><!--seedall-cover-->` +
    `<text>BARA LINTAR</text><text>Penjaga Menara Abu</text></svg>`;
  const url = "data:image/svg+xml," + encodeURIComponent(svg);
  assert.equal(isTypographicCover(url), true);
  assert.equal(usableCoverUrl(url), url);
  assert.equal(heroCoverUrl(url), null);
  const art = "/uploads/covers/abc.jpg";
  assert.equal(isTypographicCover(art), false);
  assert.equal(heroCoverUrl(art), art);
  assert.equal(heroCoverUrl(null), null);
});
