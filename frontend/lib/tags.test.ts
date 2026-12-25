// Dynamic genre options: admin-managed taxonomy facet "genre" from
// GET /tags wins (DB labels), canonical list is the offline fallback.
// Run: node --test lib/tags.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  FALLBACK_GENRE_TAGS,
  genreOptionsFromFacets,
  tagLabel,
  withCurrentGenre,
} from "./tags.ts";

test("genre facet from the API is used as-is", () => {
  const options = genreOptionsFromFacets([
    {
      facet: "genre",
      labelId: "Genre",
      labelEn: "Genre",
      tags: [
        { slug: "wuxia", facet: "genre", labelId: "Wuxia", labelEn: "Wuxia" },
        { slug: "romance", facet: "genre", labelId: "Romansa", labelEn: "Romance" },
      ],
    },
    { facet: "trope", tags: [] },
  ]);
  assert.deepEqual(
    options.map((option) => option.slug),
    ["wuxia", "romance"],
  );
});

test("missing or empty genre facet falls back to the canonical list", () => {
  assert.equal(genreOptionsFromFacets([]), FALLBACK_GENRE_TAGS);
  assert.equal(
    genreOptionsFromFacets([{ facet: "genre", tags: [] }]),
    FALLBACK_GENRE_TAGS,
  );
  assert.equal(
    genreOptionsFromFacets([{ facet: "trope", tags: [] }]),
    FALLBACK_GENRE_TAGS,
  );
});

test("withCurrentGenre keeps a removed genre selectable", () => {
  const options = withCurrentGenre(FALLBACK_GENRE_TAGS, "wuxia");
  assert.equal(options[0].slug, "wuxia");
  assert.equal(options.length, FALLBACK_GENRE_TAGS.length + 1);
  assert.equal(withCurrentGenre(FALLBACK_GENRE_TAGS, "romance"), FALLBACK_GENRE_TAGS);
  assert.equal(withCurrentGenre(FALLBACK_GENRE_TAGS, ""), FALLBACK_GENRE_TAGS);
});

test("legacy English label_id values read Indonesian in ID UI", () => {
  const badass = { slug: "badass", facet: "mc_type", labelId: "Badass", labelEn: "Badass" };
  assert.equal(tagLabel(badass, "id"), "Sangar");
  assert.equal(tagLabel(badass, "en"), "Badass");
  const renamed = { ...badass, labelId: "Pemberani" };
  assert.equal(tagLabel(renamed, "id"), "Pemberani");
});
