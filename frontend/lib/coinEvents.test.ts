// Unit tests for lib/coinEvents.ts — run: node --test lib/coinEvents.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  buildCoinEventsQuery,
  coinEventDisplayStatus,
  hasActiveCoinEventFilters,
  parseCoinEventsPage,
} from "./coinEvents.ts";

test("query defaults: all/recommended, page 12 from offset 0", () => {
  const params = new URLSearchParams(buildCoinEventsQuery());
  assert.equal(params.get("status"), "all");
  assert.equal(params.get("sort"), "recommended");
  assert.equal(params.get("limit"), "12");
  assert.equal(params.get("offset"), "0");
  assert.equal(params.has("q"), false);
  assert.equal(params.has("category"), false);
  assert.equal(params.has("genre"), false);
});

test("query carries search/category/genre/status/sort/paging, trimmed", () => {
  const params = new URLSearchParams(
    buildCoinEventsQuery({
      q: "  lomba fantasi ",
      category: "lomba",
      genre: "fantasi",
      status: "upcoming",
      sort: "reward",
      limit: 12,
      offset: 24,
    }),
  );
  assert.equal(params.get("q"), "lomba fantasi");
  assert.equal(params.get("category"), "lomba");
  assert.equal(params.get("genre"), "fantasi");
  assert.equal(params.get("status"), "upcoming");
  assert.equal(params.get("sort"), "reward");
  assert.equal(params.get("offset"), "24");
});

test("query sanitizes unknown status/sort and bad paging", () => {
  const params = new URLSearchParams(
    buildCoinEventsQuery({
      // Deliberately invalid values from an untyped caller.
      status: "bogus" as never,
      sort: "bogus" as never,
      limit: 0,
      offset: -5,
    }),
  );
  assert.equal(params.get("status"), "all");
  assert.equal(params.get("sort"), "recommended");
  assert.equal(params.get("limit"), "1");
  assert.equal(params.get("offset"), "0");
});

test("page parser maps rows, total, paging, and facets", () => {
  const page = parseCoinEventsPage(
    {
      events: [{ id: "a" }, { id: "b" }],
      total: 30,
      limit: 12,
      offset: 12,
      facets: {
        categories: [
          { value: "lomba", count: 9 },
          { value: "koin", count: 21 },
          { value: "lomba", count: 9 },
          { value: "", count: 3 },
        ],
        genres: [{ value: "fantasi", count: 4 }],
      },
    },
    { limit: 12, offset: 12 },
    (row) => String(row.id),
  );
  assert.deepEqual(page.events, ["a", "b"]);
  assert.equal(page.total, 30);
  assert.equal(page.limit, 12);
  assert.equal(page.offset, 12);
  assert.deepEqual(page.facets.categories, [
    { value: "lomba", count: 9 },
    { value: "koin", count: 21 },
  ]);
  assert.deepEqual(page.facets.genres, [{ value: "fantasi", count: 4 }]);
});

test("page parser tolerates an older envelope without paging/facets", () => {
  const page = parseCoinEventsPage(
    { events: [{ id: "a" }] },
    { limit: 12, offset: 0 },
    (row) => String(row.id),
  );
  assert.deepEqual(page.events, ["a"]);
  assert.equal(page.total, 1);
  assert.equal(page.limit, 12);
  assert.equal(page.offset, 0);
  assert.deepEqual(page.facets, { categories: [], genres: [] });
});

test("display status: claimed > upcoming > done > claimable > ongoing", () => {
  const now = Date.parse("2026-12-16T10:00:00Z");
  const base = { claimed: false, claimable: false, startsAt: "", endsAt: "" };
  assert.equal(coinEventDisplayStatus(base, now), "ongoing");
  assert.equal(
    coinEventDisplayStatus({ ...base, claimable: true }, now),
    "claimable",
  );
  assert.equal(
    coinEventDisplayStatus(
      { ...base, claimable: true, startsAt: "2026-12-20T00:00:00Z" },
      now,
    ),
    "upcoming",
  );
  assert.equal(
    coinEventDisplayStatus(
      { ...base, claimable: true, endsAt: "2026-12-15T00:00:00Z" },
      now,
    ),
    "done",
  );
  assert.equal(
    coinEventDisplayStatus(
      { ...base, claimed: true, endsAt: "2026-12-15T00:00:00Z" },
      now,
    ),
    "claimed",
  );
});

test("active-filter detection drives the reset/empty states", () => {
  assert.equal(hasActiveCoinEventFilters({}), false);
  assert.equal(
    hasActiveCoinEventFilters({ status: "all", sort: "recommended" }),
    false,
  );
  assert.equal(hasActiveCoinEventFilters({ q: "lomba" }), true);
  assert.equal(hasActiveCoinEventFilters({ category: "lomba" }), true);
  assert.equal(hasActiveCoinEventFilters({ genre: "fantasi" }), true);
  assert.equal(hasActiveCoinEventFilters({ status: "claimable" }), true);
  assert.equal(hasActiveCoinEventFilters({ sort: "ending" }), true);
});
