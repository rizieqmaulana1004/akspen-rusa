// Unit tests for lib/adaptations.ts — run: node --test lib/adaptations.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  bundlePriceCoins,
  canRecommend,
  clampAuthorSharePercent,
  creatorSharePercent,
  maxAuthorSharePercent,
  novelAdaptationSection,
  toAdaptation,
  toCatalogItem,
  toLicenseSet,
  type Adaptation,
} from "./adaptations.ts";

test("share ceilings: translation 50, others 20, platform 30", () => {
  assert.equal(maxAuthorSharePercent("translation"), 50);
  assert.equal(maxAuthorSharePercent("audiobook"), 20);
  assert.equal(maxAuthorSharePercent("comic"), 20);
  assert.equal(maxAuthorSharePercent("fanfic"), 20);
  assert.equal(clampAuthorSharePercent("comic", 35), 20);
  assert.equal(clampAuthorSharePercent("translation", 35), 35);
  assert.equal(clampAuthorSharePercent("comic", -5), 0);
  assert.equal(creatorSharePercent(20), 50);
  assert.equal(creatorSharePercent(50), 20);
});

test("bundle price rounds down and never rises", () => {
  assert.equal(bundlePriceCoins(10, 10, 25), 15);
  assert.equal(bundlePriceCoins(7, 7, 10), 12);
  assert.equal(bundlePriceCoins(10, 10, 0), 20);
  assert.equal(bundlePriceCoins(10, 10, -50), 20);
});

test("license set fills missing kinds closed, clamps percent", () => {
  const set = toLicenseSet({
    licenses: [
      { kind: "comic", enabled: true, author_share_percent: 99, terms: "x" },
      { kind: "translation", enabled: true, author_share_percent: 40 },
    ],
  });
  assert.equal(set.length, 4);
  const comic = set.find((l) => l.kind === "comic");
  assert.equal(comic?.enabled, true);
  assert.equal(comic?.authorSharePercent, 20);
  const audio = set.find((l) => l.kind === "audiobook");
  assert.equal(audio?.enabled, false);
  assert.equal(set.find((l) => l.kind === "translation")?.authorSharePercent, 40);
});

test("catalog hrefs: adaptation page for comic/audio, novel page for novel", () => {
  const comic = toCatalogItem({
    id: "a1",
    kind: "comic",
    title: "Komik X",
    creator: { display_name: "Ilus" },
    novel: { slug: "novel-x", title: "Novel X" },
  });
  assert.equal(comic.href, "/adaptasi/a1");
  assert.equal(comic.sourceTitle, "Novel X");
  const novel = toCatalogItem({ id: "n1", kind: "novel", title: "Novel X", slug: "novel-x" });
  assert.equal(novel.href, "/novel/n1");
  const fanfic = toCatalogItem({ id: "f1", kind: "fanfic", title: "Fanfic X", slug: "fanfic-x" });
  assert.equal(fanfic.href, "/novel/f1");
});

function adaptation(partial: Partial<Adaptation>): Adaptation {
  return {
    id: "x",
    kind: "comic",
    title: "X",
    synopsis: "",
    coverUrl: null,
    creator: { id: "", displayName: "", username: null },
    novel: { id: "", slug: "", title: "", authorName: "" },
    status: "active",
    chapterCount: null,
    priceCoins: null,
    authorSharePercent: null,
    recommended: false,
    bundleEnabled: false,
    bundleDiscountPercent: null,
    readsCount: null,
    likesCount: null,
    createdAt: null,
    ...partial,
  };
}

test("detail section: recommended comic singled out, fanfic never shown", () => {
  const items = [
    adaptation({ id: "f1", kind: "fanfic", recommended: true }),
    adaptation({ id: "c1", kind: "comic" }),
    adaptation({ id: "c2", kind: "comic", recommended: true }),
    adaptation({ id: "a1", kind: "audiobook" }),
  ];
  const { recommendedComic, others } = novelAdaptationSection(items);
  assert.equal(recommendedComic?.id, "c2");
  assert.deepEqual(others.map((a) => a.id).sort(), ["a1", "c1"]);
  assert.equal(canRecommend("fanfic"), false);
  assert.equal(canRecommend("comic"), true);
});

test("adaptation normalization tolerates wrappers and aliases", () => {
  const a = toAdaptation({
    adaptation: {
      id: "a9",
      type: "audio",
      title: "Audio X",
      creator_name: "Suara",
      novel_slug: "novel-x",
      is_recommended: true,
      bundle_discount_percent: 15,
    },
  });
  assert.equal(a.kind, "audiobook");
  assert.equal(a.creator.displayName, "Suara");
  assert.equal(a.novel.slug, "novel-x");
  assert.equal(a.recommended, true);
  assert.equal(a.bundleDiscountPercent, 15);
});
