import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  clampPage,
  countWords,
  pageCount,
  pageSlice,
  paginationWindow,
  legacyFanshubChatUrl,
  resolveContinueChapter,
  resolveWriterLocation,
  writerLocationUrl,
} from "./writerStudio.ts";

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("writer tabs: legacy section/view links map to Beranda/Karya/Statistik", () => {
  // Fanshub left Pesan (2026-12-20): legacy links land on
  // the plain inbox; resolveWriterLocation only keeps a sensible fallback.
  assert.equal(legacyFanshubChatUrl(null, "queue", null), "/chat");
  assert.equal(
    legacyFanshubChatUrl(null, null, "comments"),
    "/chat",
  );
  assert.equal(
    legacyFanshubChatUrl("fanshub", null, null),
    "/chat",
  );
  assert.equal(legacyFanshubChatUrl("manage", "workspace", null), null);
  assert.deepEqual(resolveWriterLocation(null, null, "queue", null), {
    tab: "works",
    part: "schedule",
  });
  assert.deepEqual(resolveWriterLocation(null, null, "workspace", null), {
    tab: "works",
    part: "manage",
  });
  assert.deepEqual(resolveWriterLocation(null, null, "jobs", null), {
    tab: "works",
    part: "manage",
  });
  assert.deepEqual(resolveWriterLocation(null, null, "profile", null), {
    tab: "works",
    part: "performance",
  });
  assert.deepEqual(resolveWriterLocation("stats", "profile", null, null), {
    tab: "works",
    part: "performance",
  });
  assert.deepEqual(resolveWriterLocation(null, null, "earnings", null), {
    tab: "stats",
    part: "income",
  });
  assert.deepEqual(resolveWriterLocation(null, null, null, "comments"), {
    tab: "works",
    part: "schedule",
  });
  assert.deepEqual(resolveWriterLocation("stats", "readers", null, null), {
    tab: "stats",
    part: "readers",
  });
  assert.deepEqual(
    resolveWriterLocation("stats", "reader-analysis", null, null),
    { tab: "stats", part: "reader-analysis" },
  );
  assert.deepEqual(resolveWriterLocation("stats", "analysis", null, null), {
    tab: "stats",
    part: "analysis",
  });
  assert.deepEqual(resolveWriterLocation("bogus", "bogus", null, null), {
    tab: "home",
    part: null,
  });
  assert.equal(
    writerLocationUrl({ tab: "works", part: "manage" }),
    "/studio/writer?tab=works&part=manage",
  );
  // AKSPEN has no fanfic/cover/audio offers tab: legacy links
  // land on a real tab with the dead part dropped.
  assert.deepEqual(resolveWriterLocation("works", "fanfic", null, null), {
    tab: "works",
    part: null,
  });
  assert.deepEqual(resolveWriterLocation("offers", "cover", null, null), {
    tab: "home",
    part: null,
  });
  assert.deepEqual(resolveWriterLocation(null, "audio", null, null), {
    tab: "home",
    part: null,
  });
});

test("continue chapter: draft 12 is not \u201cBab baru\u201d", () => {
  // Gate regression: novel with published 1..11 + draft 12.
  assert.equal(
    resolveContinueChapter({
      lastChapter: null,
      chapterNumbers: [1, 2, 11, 12],
      latestChapterNumber: 11,
      totalChapters: 12,
    }),
    "12",
  );
  // Marker chapter still exists: resume exactly there.
  assert.equal(
    resolveContinueChapter({
      lastChapter: "7",
      chapterNumbers: [1, 7, 12],
      latestChapterNumber: 11,
      totalChapters: 12,
    }),
    "7",
  );
  // Stale marker (deleted / "new") falls back to highest chapter.
  assert.equal(
    resolveContinueChapter({
      lastChapter: "99",
      chapterNumbers: [1, 12],
      latestChapterNumber: 11,
      totalChapters: 12,
    }),
    "12",
  );
  assert.equal(
    resolveContinueChapter({
      lastChapter: "new",
      chapterNumbers: [1, 12],
      latestChapterNumber: 11,
      totalChapters: 12,
    }),
    "12",
  );
  // Chapter list fetch failed: marker/latest published, never
  // a false "new" while chapters exist.
  assert.equal(
    resolveContinueChapter({
      lastChapter: "12",
      chapterNumbers: [],
      latestChapterNumber: 11,
      totalChapters: 12,
    }),
    "12",
  );
  assert.equal(
    resolveContinueChapter({
      lastChapter: null,
      chapterNumbers: [],
      latestChapterNumber: 11,
      totalChapters: 12,
    }),
    "11",
  );
  assert.equal(
    resolveContinueChapter({
      lastChapter: null,
      chapterNumbers: [],
      latestChapterNumber: null,
      totalChapters: 3,
    }),
    null,
  );
  // Only a chapter-less novel starts a new chapter.
  assert.equal(
    resolveContinueChapter({
      lastChapter: null,
      chapterNumbers: [],
      latestChapterNumber: null,
      totalChapters: 0,
    }),
    "new",
  );
});

test("kelola karya pagination: 10 per page, << < 1 2 3 4 > >> window", () => {
  const rows = Array.from({ length: 25 }, (_, i) => i + 1);
  assert.equal(pageCount(25), 3);
  assert.equal(pageCount(0), 1);
  assert.deepEqual(pageSlice(rows, 1), rows.slice(0, 10));
  assert.deepEqual(pageSlice(rows, 3), rows.slice(20, 25));
  assert.equal(clampPage(99, 25), 3);
  assert.equal(clampPage(0, 25), 1);
  assert.deepEqual(paginationWindow(1, 3), [1, 2, 3]);
  assert.deepEqual(paginationWindow(1, 10), [1, 2, 3, 4]);
  assert.deepEqual(paginationWindow(5, 10), [3, 4, 5, 6]);
  assert.deepEqual(paginationWindow(10, 10), [7, 8, 9, 10]);
});

test("word limits: title 15, synopsis 200", () => {
  assert.equal(countWords(""), 0);
  assert.equal(countWords("  satu   dua tiga "), 3);
});

test("studio sastra satu halaman: lanjutkan + kelola karya, tanpa tab/penawaran", () => {
  const writer = read("components/WriterStudio.tsx");
  // Satu halaman (AKSPEN): judul, kartu lanjutkan menulis,
  // Karya Baru, Kelola Karya. Tanpa tab Beranda/Statistik/
  // Penawaran, tanpa floating nav studio, tanpa fanfic.
  for (const key of ["wr2Continue", "wr2TabWorks", "wr2ManageWorks", "StudioContinueCard"]) {
    assert.ok(writer.includes(key), key);
  }
  assert.ok(writer.includes('"Karya Baru"'), "tombol karya baru");
  assert.ok(writer.includes('href="/studio/novels/new"'), "karya baru langsung form");
  for (const dead of ["StudioFloatingNav", "Penawaran", "Fanfic Baru", "wr2TabStats", "wr2ReaderStats", "CreateChoiceModal"]) {
    assert.ok(!writer.includes(dead), `masih ada ${dead}`);
  }
  assert.ok(writer.includes("ManageNovelModal"), "kelola karya modal");
  assert.ok(writer.includes("max-w-[880px]"), "kolom satu halaman");
});

test("dictionaries: wr2 keys exist in ID (satu bahasa)", () => {
  const dict = read("lib/dictionaries.ts");
  for (const key of [
    "wr2TabHome",
    "wr2ManageWorks",
    "wr2ReaderStats",
    "wr2ReaderAnalysis",
    "wr2Range1",
    "wr2Range3",
    "wr2Range7",
    "wr2Range30",
    "wr2TotalReaders",
    "wr2TotalIncome",
    "wr2CreateNovel",
    "wr2CreateFanfic",
    "wr2Import",
    "wr2Export",
    "wr2Schedule",
    "wr2WorkAnalysis",
  ]) {
    assert.equal(dict.split(`${key}:`).length - 1, 1, key);
  }
  assert.ok(dict.includes('wr2TabHome: "Beranda"'));
  assert.ok(dict.includes('wr2Range1: "1 hari"'));
  assert.ok(dict.includes('wr2Range30: "1 bulan"'));
});

test("keadaan kosong karya: kartu rapi, bukan teks lepas/grafik", () => {
  const writer = read("components/WriterStudio.tsx");
  assert.ok(
    writer.includes('aks-card aks-meta mt-3 px-4 py-5 text-center'),
    "no-works state is a tidy card, not loose text",
  );
  assert.ok(writer.includes("t.wr2NoWorks"), "copy kosong");
  // Grafik penghasilan/pembaca sudah tidak ada di Studio Sastra.
  assert.ok(!writer.includes("border-ice-calm/50"), "grafik kosong hilang");
});

test("manajemen novel langsung judul, deskripsi ringkas", () => {
  const manager = read("components/StudioNovelManagerClient.tsx");
  const dict = read("lib/dictionaries.ts");
  assert.ok(!manager.includes("studioManageNovelsTitle"), "no page label");
  assert.ok(!manager.includes("studioBackToStudio"), "back button gone");
  assert.ok(!manager.includes("angka akan muncul"), "status line short");
  assert.ok(!manager.includes("studioDetailSummary"), "pointless detail note gone");
  assert.ok(
    manager.includes('className="mt-8 border-b aks-divider"'),
    "accordion group full width",
  );
  assert.ok(dict.includes('studioNoChapters: "Belum ada bab."'));
  assert.ok(dict.includes('studioNoCoverYetHint: "Pasang lowongan untuk ilustrator."'));
});
