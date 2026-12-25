// 18+ detection: backend is_adult flag wins, age_rating "age-18"
// tag is the fallback for payloads/objects without the flag.
// Run: node --experimental-strip-types --test lib/adultContent.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { isAdultNovel } from "./tags.ts";

const age18 = [{ slug: "age-18", facet: "age_rating", labelId: "18+", labelEn: "18+" }];
const age16 = [{ slug: "age-16", facet: "age_rating", labelId: "16+", labelEn: "16+" }];

test("isAdult flag true marks the story adult", () => {
  assert.equal(isAdultNovel({ isAdult: true, tags: age16 }), true);
});

test("explicit isAdult false wins over the age-18 tag", () => {
  assert.equal(isAdultNovel({ isAdult: false, tags: age18 }), false);
});

test("missing flag falls back to the age_rating age-18 tag", () => {
  assert.equal(isAdultNovel({ tags: age18 }), true);
  assert.equal(isAdultNovel({ tags: age16 }), false);
  assert.equal(isAdultNovel({ tags: [] }), false);
});

test("age-18 slug in another facet does not count", () => {
  assert.equal(
    isAdultNovel({
      tags: [{ slug: "age-18", facet: "trope", labelId: "18+", labelEn: "18+" }],
    }),
    false,
  );
});
