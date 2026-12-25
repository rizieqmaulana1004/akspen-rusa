// Hero slide usability: incomplete admin/seed slides must never
// render as an empty black hero frame.
// Run: node --test lib/heroSlides.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { formatCompactCount } from "./compactCount.ts";
import {
  isUsableHeroPromoSlide,
  PROMO_SLIDES,
  usableHeroPromoSlides,
  type PromoSlide,
} from "./heroSlides.ts";

const base: PromoSlide = {
  kind: "promo",
  id: "x",
  kicker: { id: "Pilihan Editor", en: "Editor's Pick" },
  title: { id: "Judul", en: "Title" },
  body: { id: "", en: "" },
  ctaLabel: { id: "Baca", en: "Read" },
  ctaHref: "/novel/x",
  glyph: "✦",
};

test("built-in fallback promos are all usable", () => {
  assert.equal(usableHeroPromoSlides(PROMO_SLIDES).length, PROMO_SLIDES.length);
});

test("novel slide without joined novel is skipped", () => {
  assert.equal(isUsableHeroPromoSlide({ ...base, slideKind: "novel", novel: null }), false);
  assert.equal(
    isUsableHeroPromoSlide({
      ...base,
      slideKind: "novel",
      novel: { slug: "seed-x", title: "Seed X", author: "A", genre: "drama", synopsis: "", coverUrl: null },
    }),
    true,
  );
});

test("banner slide needs a real image, not a generated SVG placeholder", () => {
  assert.equal(isUsableHeroPromoSlide({ ...base, slideKind: "banner", imageUrl: null }), false);
  assert.equal(
    isUsableHeroPromoSlide({
      ...base,
      slideKind: "banner",
      imageUrl: "data:image/svg+xml,%3Csvg%3E%3C/svg%3E",
    }),
    false,
  );
  assert.equal(
    isUsableHeroPromoSlide({ ...base, slideKind: "banner", imageUrl: "/uploads/hero/x.jpg" }),
    true,
  );
});

test("promo without title or destination is skipped", () => {
  assert.equal(
    isUsableHeroPromoSlide({ ...base, title: { id: " ", en: "" } }),
    false,
  );
  assert.equal(isUsableHeroPromoSlide({ ...base, ctaHref: " " }), false);
});

test("compact coin count stays short on phones", () => {
  assert.equal(formatCompactCount(999, "id"), "999");
  // Compact counts round down to a whole unit, no decimal comma.
  assert.match(formatCompactCount(1136, "id"), /^1\s?rb$/);
  assert.match(formatCompactCount(134999, "id"), /^134\s?rb$/);
  assert.match(formatCompactCount(1234567, "id"), /^1\s?jt$/);
  assert.match(formatCompactCount(999999, "id"), /^999\s?rb$/);
  // Satu bahasa: argumen bahasa lama diabaikan, tetap format Indonesia.
  assert.match(formatCompactCount(1136, "en"), /^1\s?rb$/);
  assert.match(formatCompactCount(134999, "en"), /^134\s?rb$/);
  assert.equal(formatCompactCount(Number.NaN, "id"), "0");
});
