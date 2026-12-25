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
  // Fanfic/cover/audio decisions live on tab Penawaran; the
  // legacy ?tab=works&part=fanfic link lands there too.
  assert.deepEqual(resolveWriterLocation("works", "fanfic", null, null), {
    tab: "offers",
    part: "fanfic",
  });
  assert.deepEqual(resolveWriterLocation("offers", "cover", null, null), {
    tab: "offers",
    part: "cover",
  });
  assert.deepEqual(resolveWriterLocation(null, "audio", null, null), {
    tab: "offers",
    part: "audio",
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

test("writer studio structure: headline kiri PC, tabs, sections, modal", () => {
  const writer = read("components/WriterStudio.tsx");
  for (const key of [
    "wr2TabHome",
    "wr2TabWorks",
    "wr2TabStats",
    "wr2ReaderStats",
    "wr2ReaderAnalysis",
    "wr2ManageWorks",
    "wr2IncomeStats",
    "wr2IncomeAnalysis",
    "wr2PaidChapters",
    "wr2TotalUnlocks",
    "wr2TotalReaders",
    "wr2Continue",
    "wr2Create",
  ]) {
    assert.ok(writer.includes(key), key);
  }
  // Floating pill bawah (Rizieq, 2026-12-23): navtab atas
  // diganti pill melayang ikon-only, tab kebuka ada label,
  // + gede di tengah, Penawaran paling kanan.
  assert.ok(writer.includes("StudioFloatingNav"), "floating pill Studio");
  assert.ok(!writer.includes("UnderlineTabs"), "navtab atas hilang");
  assert.ok(!writer.includes('centerHref="/studio/novels/new"'), "+ tidak langsung Buat Novel");
  assert.ok(writer.includes("onCenter={() => setCreateOpen(true)}"), "+ buka modal pilihan");
  assert.ok(writer.includes("CreateChoiceModal"), "modal Novel Baru/Fanfic Baru");
  assert.ok(writer.includes('"Novel Baru"') && writer.includes('"Fanfic Baru"'), "pilihan modal");
  assert.ok(writer.includes("frosted"), "modal blur tema iPhone");
  assert.ok(writer.includes("aboveFloatingNav"), "modal HP di atas floating pill, bukan sheet bawah");
  const modalShell = read("components/ModalShell.tsx");
  assert.ok(
    modalShell.includes("bottom-[calc(5.25rem+env(safe-area-inset-bottom))]"),
    "backdrop blur berhenti di atas pill, pill tetap tajam",
  );
  const nav = read("components/StudioFloatingNav.tsx");
  assert.ok(nav.includes("sticky top-24 hidden shrink-0 lg:block"), "PC sidebar melayang");
  assert.ok(nav.includes("lg:hidden"), "pill cuma HP");
  assert.ok(nav.includes("rounded-[28px] border border-ink/10 bg-white/80"), "sidebar blur material navbar");
  assert.ok(nav.includes("backdrop-blur-xl"), "sidebar blur");
  assert.ok(nav.includes("dark:bg-ice/15"), "item aktif ice blue dark juga");
  assert.ok(!nav.includes("justify-center gap-2 rounded-full bg-ice-calm px-3.5"), "tombol + PC tidak mendominasi");
  assert.ok(writer.includes("lg:grid-cols-[auto_minmax(0,1fr)]"), "grid sidebar accordion+konten");
  // Accordion PC (Rizieq, 2026-12-23): klik di luar sidebar ->
  // ikon only, klik ikon -> kebuka; tombol + paling atas
  // sidebar, HP tetap + tengah + badge nempel ikon.
  assert.ok(nav.includes('document.addEventListener("pointerdown"'), "klik luar ciutkan sidebar");
  assert.ok(nav.includes("setSidebarOpen(false)"), "ciut ikon only");
  assert.ok(nav.includes("setSidebarOpen(true)"), "klik ikon buka lagi");
  assert.ok(nav.includes('sidebarOpen ? "w-[240px]" : "w-[68px]"'), "lebar accordion");
  assert.ok(
    nav.indexOf("sidebarCenterClass") < nav.indexOf("{left.map(sidebarItem)}"),
    "tombol + paling atas sidebar PC",
  );
  assert.ok(nav.includes("absolute -right-2 -top-2"), "badge nempel pojok ikon");
  // + tempat khusus sendiri (Rizieq, 2026-12-23): pemisah
  // halus + jarak ekstra sebelum item pertama sidebar PC.
  assert.ok(
    nav.includes("mx-3 mb-2 mt-2.5 border-t border-ink/10"),
    "pemisah halus di bawah tombol + sidebar PC",
  );
  assert.ok(
    nav.indexOf("mx-3 mb-2 mt-2.5 border-t") <
      nav.indexOf("{left.map(sidebarItem)}"),
    "pemisah + sebelum Home/item lain",
  );
  assert.ok(writer.includes("Penawaran"), "tab Penawaran");
  assert.ok(writer.includes("rounded-2xl border border-ink/10"), "karya card berbingkai");
  assert.ok(writer.includes("studioGenreLabel(t, novel.genre)"), "card genre bab status");
  const ui = read("components/MarketplaceUi.tsx");
  assert.ok(ui.includes("fullWidth = false"), "fullWidth opt-in, default lama");
  assert.ok(
    ui.includes("flex-1 basis-0 justify-center"),
    "tab sama lebar rata tengah",
  );
  // Desktop dilebarkan mengisi halaman, HP tidak berubah
  // (Rizieq, 2026-12-19): basis 880px tetap untuk <lg,
  // lg+ rata halaman shell (max-w-none) tanpa padding ganda.
  assert.ok(
    writer.includes(
      "max-w-[880px] min-w-0 px-4 pb-28 pt-6 sm:px-6 sm:pt-8 lg:grid lg:max-w-none",
    ),
    "desktop rata halaman shell, HP tetap 880px",
  );
  assert.ok(writer.includes("lg:justify-start lg:text-left"), "headline PC rata kiri, HP tetap tengah");
  assert.ok(writer.includes("ICONS.pen"), "blue pen icon");
  assert.ok(writer.includes("snap-x"), "reader carousel slides");
  assert.ok(writer.includes("fetchReaderSeries"), "real reader series");
  assert.ok(
    writer.includes("fetchNovelEarningsSeries"),
    "real per-work income series",
  );
  assert.ok(writer.includes("fetchNovelAnalysis"), "per-work analysis");
  assert.ok(writer.includes("CryptoCarousel"), "statistik = crypto carousel");
  assert.ok(writer.includes("AnalysisList"), "analisis = per-work list");
  assert.ok(writer.includes("RangeSelect"), "statistik range dropdown");
  // Beranda order (Maulana, 2026-12-17): Kelola Karya, Analisis
  // Pembaca, Statistik Pembaca, Analisis Pendapatan, Statistik
  // Pendapatan. Nothing else on Beranda.
  const order = [
    'id="writer-part-manage"',
    'id="writer-part-reader-analysis"',
    'id="writer-part-readers"',
    'id="writer-part-analysis"',
    'id="writer-part-income"',
  ].map((id) => writer.indexOf(id));
  assert.ok(
    order.every((pos, i) => pos >= 0 && (i === 0 || pos > order[i - 1])),
    "beranda section order",
  );
  // Desktop Beranda: 1 baris 2 section (Rizieq, 2026-12-19) —
  // grid hanya lg+, HP satu kolom dengan margin semula.
  const home = writer.slice(
    writer.indexOf('{tab === "home"'),
    writer.indexOf('{tab === "works"'),
  );
  assert.ok(
    home.includes("lg:mt-8 lg:grid lg:grid-cols-2 lg:gap-x-6 lg:gap-y-10"),
    "beranda desktop grid 2 kolom",
  );
  assert.ok(
    home.includes('aria-label={t.wr2ManageWorks} className="mt-8 min-w-0 scroll-mt-24 lg:mt-0"'),
    "kelola karya HP mt-8, desktop grid",
  );
  assert.equal(
    (home.match(/mt-10 min-w-0 scroll-mt-24 lg:mt-0/g) ?? []).length,
    4,
    "empat section HP mt-10, desktop grid",
  );
  assert.ok(
    home.includes("lg:mt-0 lg:col-span-2"),
    "statistik pendapatan baris berikutnya penuh",
  );
  // Desktop Statistik: 1 baris 2 section seperti Beranda
  // (Statistik Pembaca | Analisis Pembaca, Statistik Pendapatan |
  // Analisis Pendapatan); HP satu kolom, divider semula.
  const stats = writer.slice(writer.indexOf('{tab === "stats"'));
  assert.ok(
    stats.includes("lg:mt-6 lg:grid lg:grid-cols-2 lg:gap-x-6 lg:gap-y-10"),
    "statistik desktop grid 2 kolom",
  );
  assert.equal(
    (stats.match(/lg:mt-0 lg:border-t-0 lg:pt-0/g) ?? []).length,
    3,
    "tiga section statistik divider HP saja",
  );
  const statsOrder = [
    'id="writer-part-readers"',
    'id="writer-part-reader-analysis"',
    'id="writer-part-income"',
    'id="writer-part-analysis"',
  ].map((id) => stats.indexOf(id));
  assert.ok(
    statsOrder.every((pos, i) => pos >= 0 && (i === 0 || pos > statsOrder[i - 1])),
    "statistik section order",
  );
  assert.ok(writer.includes("ModalShell"), "manage modal");
  assert.ok(writer.includes("uploadNovelCover"), "cover upload");
  assert.ok(writer.includes("removeNovelCover"), "cover remove");
  assert.ok(writer.includes("deleteChapter"), "chapter delete");
  assert.ok(writer.includes("isPublic"), "publish/unpublish");
  // Karya tab (Rizieq 2026-12-18): action buttons first, then
  // Jadwal Rilis reminder below them, Kelola Karya, Analisis
  // Karya, Performa novel. Fanfic pindah ke Penawaran
  // (2026-12-23). Ruang Kerja / Lowongan &
  // Kontrak / Antrean lama are gone.
  const works = writer.slice(
    writer.indexOf('{tab === "works"'),
    writer.indexOf('{tab === "stats"'),
  );
  const worksOrder = [
    "WorksActions",
    'id="writer-part-schedule"',
    'id="writer-part-manage"',
    'id="writer-part-work-analysis"',
    'id="writer-part-performance"',
  ].map((id) => works.indexOf(id));
  assert.ok(
    worksOrder.every((pos, i) => pos >= 0 && (i === 0 || pos > worksOrder[i - 1])),
    "karya section order",
  );
  for (const gone of ["blocks.workspace", "blocks.jobs", "blocks.queue"]) {
    assert.ok(!writer.includes(gone), gone);
  }
  for (const key of [
    "wr2Schedule",
    "wr2NoScheduled",
    "wr2Import",
    "wr2Export",
    "wr2Schedule",
    "wr2WorkAnalysis",
    "wr2ColRating",
    "wr2ColLikes",
    "wr2ColComments",
    "wr2ColIncome",
  ]) {
    assert.ok(writer.includes(key), key);
  }
  assert.ok(writer.includes("grid-cols-2"), "import/export sebaris");
  assert.ok(!writer.includes("lg:grid-cols-4"), "buat novel/fanfic tidak dobel di Karya");
  assert.ok(!writer.includes("t.wr2CreateNovel"), "Buat Novel cuma di modal +");
  assert.ok(!writer.includes("t.wr2CreateFanfic"), "Buat Fanfic cuma di modal +");
  assert.ok(!writer.includes("+ {t.wr2Create}"), "Beranda tanpa tombol buat dobel");
  assert.ok(writer.includes("fetchScheduledChapters"), "jadwal rilis real rows");
  assert.ok(!writer.includes("fetchAuthorComments"), "fanshub left writer studio");
  const chat = read("components/ChatClient.tsx");
  assert.ok(!chat.includes("FanshubPanel"), "fanshub tab removed from Pesan");
  assert.ok(!chat.includes("chat.tabFanshub"), "no fanshub tab label in Pesan");
  assert.ok(writer.includes("CreateFanficButton"), "fanfic existing flow");
  assert.ok(writer.includes("downloadNovelExport"), "export existing formats");
  const hub = read("components/StudioHubClient.tsx");
  assert.ok(hub.includes("<WriterStudio"), "writer mode renders new studio");
  assert.ok(!hub.includes("writerStudioSubtitle"), "no writer subtitle");
  assert.ok(!hub.includes("Kembali ke Studio"), "no back-to-studio header");
});

test("dictionaries: wr2 keys exist in ID and EN", () => {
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
    "wr2PaidChapters",
    "wr2TotalUnlocks",
    "wr2TotalReaders",
    "wr2TotalIncome",
    "wr2CreateNovel",
    "wr2CreateFanfic",
    "wr2Import",
    "wr2Export",
    "wr2Schedule",
    "wr2WorkAnalysis",
  ]) {
    assert.equal(dict.split(`${key}:`).length - 1, 2, key);
  }
  assert.ok(dict.includes('wr2TabHome: "Beranda"'));
  assert.ok(dict.includes('wr2TabHome: "Home"'));
  assert.ok(dict.includes('wr2Range1: "1 hari"'));
  assert.ok(dict.includes('wr2Range30: "1 bulan"'));
  assert.ok(dict.includes('wr2Range1: "1 day"'));
  assert.ok(dict.includes('wr2Range30: "1 month"'));
});

test("beranda bawah tidak kopong: grafik kosong garis dasar rata", () => {
  const writer = read("components/WriterStudio.tsx");
  assert.ok(
    writer.includes("border-ice-calm/50"),
    "empty chart flat baseline fills chart area",
  );
  assert.ok(
    writer.includes('aks-card aks-meta mt-3 px-4 py-5 text-center'),
    "no-works state is a tidy card, not loose text",
  );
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
