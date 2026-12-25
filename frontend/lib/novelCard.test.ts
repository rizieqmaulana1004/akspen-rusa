// Framed novel card (Rizieq 2026-12-20): hairline border + soft
// shadow, status pill bottom-right, rank pill bottom-left only
// in ranked sections (Populer/Peringkat/genre/tema/kontes).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = new URL("..", import.meta.url).pathname;
const read = (p: string) => readFileSync(join(root, p), "utf8");

test("card is framed: hairline border, soft shadow, rounded, meta inside", () => {
  const card = read("components/NovelCard.tsx");
  assert.ok(card.includes("rounded-2xl border border-ink/10"));
  assert.ok(card.includes("shadow-card"));
  assert.ok(card.includes("dark:border-white/10"));
  assert.ok(card.includes("aspect-[2/3]"), "tight cover ratio");
  assert.ok(card.includes("px-3 pb-3 pt-2.5"), "meta inside frame");
  assert.ok(card.includes("line-clamp-2 min-h-"), "title max 2 lines");
});

test("status pill bottom-right: Tamat dark, Berlanjut ice, ID/EN", () => {
  const card = read("components/NovelCard.tsx");
  assert.ok(card.includes("bottom-2 right-2"));
  assert.ok(card.includes('novel.status === "ongoing"'));
  assert.ok(card.includes("bg-black/60"));
  const dict = read("lib/dictionaries.ts");
  assert.ok(dict.includes('completed: "Tamat"'));
  assert.ok(dict.includes('ongoing: "Berlanjut"'));
  assert.ok(dict.includes('completed: "Completed"'));
  assert.ok(dict.includes('ongoing: "Ongoing"'));
});

test("rank pill bottom-left medal colours, ranked sections only", () => {
  const card = read("components/NovelCard.tsx");
  assert.ok(card.includes("bottom-2 left-2"));
  assert.ok(card.includes("{rank !== undefined && ("));
  for (const hex of ["#f5b301", "#d7dde3", "#c47b4a"]) {
    assert.ok(card.includes(hex), `medal colour ${hex}`);
  }
  const home = read("components/HomeClient.tsx");
  for (const src of ["popular", "rating", "genre", "tag", "facet"]) {
    assert.ok(
      home.includes(`section.sourceType === "${src}"`),
      `home ranked source ${src}`,
    );
  }
  const browse = read("components/BrowseClient.tsx");
  assert.ok(browse.includes('filters.source === "ranking"'));
  assert.ok(browse.includes('filters.sort === "popular"'));
  assert.ok(browse.includes("!filters.q"), "search results unranked");
});
