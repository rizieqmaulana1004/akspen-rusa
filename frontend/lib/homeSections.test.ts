// Unit tests for lib/homeSections.ts — run: node --test lib/homeSections.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  allocateHomeSections,
  parseFacetSource,
  rankEditorPicks,
} from "./homeSections.ts";

const books = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `b${i + 1}` }));
const ids = (list: { id: string }[]) => list.map((b) => b.id);

test("large catalog: every row shows different titles", () => {
  const catalog = books(60);
  const sections = allocateHomeSections({
    top10: catalog,
    hero: catalog.slice(0, 3),
    popular: catalog,
    editorPicks: [...catalog].reverse(),
    completed: catalog,
    topRated: [...catalog].reverse(),
    recentlyUpdated: catalog,
  });
  const rows = [
    sections.popular,
    sections.editorPicks,
    sections.completed,
    sections.topRated,
    sections.recentlyUpdated,
  ];
  for (const row of rows) assert.equal(row.length, 10);
  const shown = rows.flatMap(ids);
  assert.equal(new Set(shown).size, shown.length, "no repeats across rows");
  // Rows also avoid hero + top-10 titles.
  for (const id of shown) {
    assert.ok(!ids(sections.top10).includes(id), `${id} repeats top10`);
  }
});

test("top 10 keeps honest ranks even when hero overlaps", () => {
  const catalog = books(30);
  const sections = allocateHomeSections({
    top10: catalog,
    hero: catalog.slice(0, 3),
    popular: catalog,
    editorPicks: catalog,
    completed: catalog,
    topRated: catalog,
    recentlyUpdated: catalog,
  });
  assert.deepEqual(ids(sections.top10), ids(catalog.slice(0, 10)));
  assert.equal(sections.popular[0].id, "b11");
});

test("small catalog: thin rows drop instead of repeating", () => {
  const catalog = books(7);
  const sections = allocateHomeSections({
    top10: catalog,
    hero: catalog.slice(0, 3),
    popular: catalog,
    editorPicks: catalog,
    completed: catalog,
    topRated: catalog,
    recentlyUpdated: catalog,
  });
  assert.equal(sections.top10.length, 7);
  assert.deepEqual(sections.editorPicks, []);
  assert.deepEqual(sections.completed, []);
  assert.deepEqual(sections.topRated, []);
  // Anchor rows survive via backfill so nav targets still exist.
  assert.equal(sections.popular.length, 4);
  assert.equal(sections.recentlyUpdated.length, 4);
});

test("dropped row releases claims for later sections", () => {
  const catalog = books(24);
  const sections = allocateHomeSections({
    top10: catalog.slice(0, 10),
    hero: [],
    popular: catalog.slice(10, 20),
    // Only 2 unseen here → dropped; its titles stay available.
    editorPicks: [...catalog.slice(0, 10), ...catalog.slice(20, 22)],
    completed: catalog.slice(20),
    topRated: catalog,
    recentlyUpdated: catalog,
  });
  assert.deepEqual(sections.editorPicks, []);
  assert.deepEqual(ids(sections.completed), ["b21", "b22", "b23", "b24"]);
});

test("editor picks blend quality over raw reads and dedupe input", () => {
  const mk = (id, likeRating, readsCount, totalChapters = 20) => ({
    id,
    likeRating,
    ratingPercent: null,
    readsCount,
    totalChapters,
  });
  const ranked = rankEditorPicks([
    mk("viral-mediocre", 2.0, 100000),
    mk("loved", 4.9, 3000),
    mk("loved", 4.9, 3000),
    mk("unrated-new", null, 10),
  ]);
  assert.deepEqual(ids(ranked), ["loved", "viral-mediocre", "unrated-new"]);
});

test("row size limits claims to what the row displays", () => {
  const catalog = books(30);
  const sections = allocateHomeSections(
    {
      top10: catalog,
      hero: [],
      popular: catalog,
      editorPicks: catalog,
      completed: catalog,
      topRated: catalog,
      recentlyUpdated: catalog,
    },
    { editorPicks: 6 },
  );
  assert.equal(sections.editorPicks.length, 6);
  // Titles the editor row did not claim stay available downstream.
  assert.equal(sections.completed[0].id, "b27");
});

test("parseFacetSource parses facet:value taxonomy sources", () => {
  assert.deepEqual(parseFacetSource("mood:dark"), {
    facet: "mood",
    value: "dark",
  });
  assert.deepEqual(parseFacetSource("mc_type:overpowered"), {
    facet: "mc_type",
    value: "overpowered",
  });
  assert.equal(parseFacetSource("dark"), null);
  assert.equal(parseFacetSource("mood:"), null);
  assert.equal(parseFacetSource("mood:dark:extra"), null);
  assert.equal(parseFacetSource("Mood:dark"), null);
});
