import assert from "node:assert/strict";
import test from "node:test";
import {
  packageUnitLabel,
  talentPackagesToApi,
  toCoverSketch,
  toEditorChapterReview,
  toTalentPackages,
} from "./roleWorkflows.ts";

test("toTalentPackages drops blank names and normalizes units", () => {
  assert.deepEqual(
    toTalentPackages([
      { name: "Edit bab", description: "x", price_coins: 50, unit: "per_chapter" },
      { name: "  ", price_coins: 10, unit: "flat" },
      { name: "Aneh", price_coins: null, unit: "per_hour" },
    ]),
    [
      { name: "Edit bab", description: "x", priceCoins: 50, unit: "per_chapter" },
      { name: "Aneh", description: "", priceCoins: 0, unit: "flat" },
    ],
  );
  assert.deepEqual(toTalentPackages(null), []);
});

test("talentPackagesToApi trims, drops empty/zero, caps at five", () => {
  const many = Array.from({ length: 7 }, (_, i) => ({
    name: ` Paket ${i} `,
    description: " d ",
    priceCoins: 10.6,
    unit: "flat" as const,
  }));
  const api = talentPackagesToApi([
    { name: "", description: "", priceCoins: 5, unit: "flat" },
    { name: "Nol", description: "", priceCoins: 0, unit: "flat" },
    ...many,
  ]);
  assert.equal(api.length, 5);
  assert.deepEqual(api[0], {
    name: "Paket 0",
    description: "d",
    price_coins: 11,
    unit: "flat",
  });
});

test("packageUnitLabel is bilingual", () => {
  assert.equal(packageUnitLabel("per_chapter", "id"), "per bab");
  assert.equal(packageUnitLabel("per_chapter", "en"), "per chapter");
  assert.equal(packageUnitLabel("per_1000_words", "id"), "per 1.000 kata");
});

test("toEditorChapterReview falls back to submitted", () => {
  const review = toEditorChapterReview({
    id: "r1",
    chapter_number: 3,
    status: "weird",
    submitted_at: "2026-12-16T00:00:00Z",
  });
  assert.equal(review.status, "submitted");
  assert.equal(review.revisionCount, 0);
  assert.equal(review.reviewedAt, null);
});

test("toCoverSketch handles null and revision state", () => {
  assert.equal(toCoverSketch(null), null);
  const sketch = toCoverSketch({
    status: "revision",
    revision_reason: "pose",
    revision_count: 1,
    released_coins: 0,
    submitted_at: "2026-12-16T00:00:00Z",
    preview_url: "/preview?stage=sketch",
  });
  assert.equal(sketch?.status, "revision");
  assert.equal(sketch?.coverUrl, null);
  assert.equal(sketch?.previewUrl, "/preview?stage=sketch");
});
