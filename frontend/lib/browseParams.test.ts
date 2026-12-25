// Unit tests for lib/browseParams.ts — run: node --test lib/browseParams.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  browseFiltersToHref,
  hasBrowseParams,
  parseBrowseFilters,
} from "./browseParams.ts";

test("legacy home browse params redirect to /jelajahi intact", () => {
  assert.equal(hasBrowseParams({}), false);
  assert.equal(hasBrowseParams({ genre: "fantasy" }), true);
  assert.equal(hasBrowseParams({ browse: "1" }), true);
  assert.equal(
    browseFiltersToHref(parseBrowseFilters({ genre: "fantasy" })),
    "/jelajahi?genre=fantasy",
  );
  assert.equal(
    browseFiltersToHref(parseBrowseFilters({ sort: "updated" })),
    "/jelajahi?sort=updated",
  );
  assert.equal(
    browseFiltersToHref(parseBrowseFilters({ q: "  naga  " })),
    "/jelajahi?q=naga",
  );
});

test("invalid params are dropped, defaults stay canonical", () => {
  assert.equal(browseFiltersToHref(parseBrowseFilters({})), "/jelajahi");
  assert.equal(
    browseFiltersToHref(
      parseBrowseFilters({ genre: "Bad Slug!", sort: "nope", tags: "a-b,NO!" }),
    ),
    "/jelajahi?tags=a-b",
  );
  const f = parseBrowseFilters({ status: "completed", country: "kr" });
  assert.equal(f.status, "completed");
  assert.equal(f.country, "KR");
});

test("advanced browse filters round-trip and validate", () => {
  assert.equal(
    browseFiltersToHref(
      parseBrowseFilters({
        min_chapters: "50",
        updated_within_days: "30",
        sort: "chapters",
      }),
    ),
    "/jelajahi?min_chapters=50&updated_within_days=30&sort=chapters",
  );
  assert.equal(
    browseFiltersToHref(
      parseBrowseFilters({ min_chapters: "-5", updated_within_days: "9999" }),
    ),
    "/jelajahi",
  );
  assert.equal(hasBrowseParams({ min_chapters: "10" }), true);
});

test("homepage-section sources: editor/ranking/facet/slugs honored", () => {
  assert.equal(parseBrowseFilters({ source: "editor" }).source, "editor");
  assert.equal(
    browseFiltersToHref(parseBrowseFilters({ source: "editor" })),
    "/jelajahi?source=editor",
  );
  const ranking = parseBrowseFilters({ source: "ranking", sort: "rating" });
  assert.equal(ranking.source, "ranking");
  assert.equal(ranking.sort, "popular");
  assert.equal(parseBrowseFilters({ source: "nope" }).source, undefined);
  // Taxonomy facet + value: genre facet -> genre filter, other
  // facets (underscore names included) -> tag filter.
  assert.equal(
    parseBrowseFilters({ facet: "genre", value: "fantasy" }).genre,
    "fantasy",
  );
  assert.deepEqual(
    parseBrowseFilters({ facet: "mc_type", value: "overpowered" }).tags,
    ["overpowered"],
  );
  assert.deepEqual(
    parseBrowseFilters({ facet: "mood", value: "Bad Value!" }).tags,
    [],
  );
  assert.deepEqual(
    parseBrowseFilters({ slugs: "senja,Bad Slug!,naga" }).slugs,
    ["senja", "naga"],
  );
  assert.equal(
    browseFiltersToHref(parseBrowseFilters({ slugs: "senja,naga" })),
    "/jelajahi?slugs=senja%2Cnaga",
  );
  assert.equal(hasBrowseParams({ source: "editor" }), true);
  assert.equal(hasBrowseParams({ facet: "mood", value: "dark" }), true);
});
