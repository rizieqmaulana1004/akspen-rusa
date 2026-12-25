// Gerbang Studio AKSPEN (2026-12-25): greeting, the Studio
// Penulis door, and Buku yang terbit only — no earnings/Tarik
// (tanpa monetisasi), no other creator role boxes, no Peran
// lain, no Pekerjaan. Desktop sidebar, phone cards.
// Run: node --test lib/studioHubCards.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = new URL("..", import.meta.url).pathname;
const hub = readFileSync(join(root, "components/StudioHubClient.tsx"), "utf8");
const section = hub.slice(
  hub.indexOf("aria-label={t.studioRolesTitle}"),
  hub.indexOf("{gateSections.length > 0"),
);

test("gateway box: Studio Penulis only, no other creator roles", () => {
  assert.ok(section.includes("aspect-[16/10]"), "box is 16:10, not too tall");
  // Rizieq 2026-12-20: isi kotak peran rata tengah.
  assert.equal(
    (section.match(/flex-col items-center justify-center/g) ?? []).length,
    1,
    "the one gateway box centers its content",
  );
  assert.ok(!section.includes("text-left"), "no left-aligned gateway box");
  assert.ok(section.includes("grid-cols-2"), "phones get two columns");
  assert.ok(section.includes("sm:grid-cols-3"), "wider gets three columns");
  assert.ok(hub.includes("activeRoles.map"), "only the active Penulis door");
  // AKSPEN: no Peran lain, no Pekerjaan, no worker studio doors.
  for (const gone of [
    "hubOtherRoles",
    "inactiveRoles",
    'creatorHrefForHost("/jobs")',
    '"/studio/editor"',
    '"/studio/translator"',
    '"/studio/illustrator"',
    '"/studio/voice"',
    '"/contracts"',
    "t.navMarketplace",
  ]) {
    assert.ok(!hub.includes(gone), `gate must not carry ${gone}`);
  }
  assert.ok(!section.includes("sortedHubRoles"), "no all-roles door grid");
  for (const banned of ["role.description", "t.marketplaceCtaBody"]) {
    assert.ok(!section.includes(banned), `box must not render ${banned}`);
  }
});

test("writer stats/performance live in writer studio, not hub", () => {
  const summary = hub.slice(
    hub.indexOf("const summaryContent"),
    hub.indexOf("const importModal"),
  );
  for (const banned of ["{todayBlock}", "{novelPerfBlock}", "{contractsBlock}"]) {
    assert.ok(!summary.includes(banned), `hub must not render ${banned}`);
  }
  // Maulana (2026-12-17): tab Karya hanya tombol, Kelola Karya,
  // Jadwal Rilis, Analisis Karya (Fanshub ke Chat 2026-12-18) — Antrean/Lowongan/Ruang Kerja lama
  // dihapus dari Studio Penulis.
  for (const gone of ["const queueContent", "const jobsContent", "const workspaceContent"]) {
    assert.ok(!hub.includes(gone), `${gone} removed`);
  }
  // Profil & Portofolio removed 2026-12-18; Performa novel is
  // passed to WriterStudio tab Karya as blocks.performance.
  assert.ok(!hub.includes("const profileContent"), "profile section removed");
  assert.ok(hub.includes("performance: novelPerfBlock"), "performance in tab Karya");
});

test("continue-writing lives in writer studio, not on the gate", () => {
  const writer = hub.slice(
    hub.indexOf("if (isWriterStudio)"),
    hub.indexOf("// Hub: cards + earnings chart only"),
  );
  // Redesign 2026-12-17: actions live in WriterStudio Beranda.
  const writerStudio = readFileSync(join(root, "components/WriterStudio.tsx"), "utf8");
  assert.ok(writerStudio.includes("t.wr2Create"), "create novel in writer studio");
  assert.ok(
    writerStudio.includes("t.wr2Continue"),
    "continue writing in writer studio",
  );
  // Gate isi sama semua role (Rizieq, 2026-12-24): no
  // writer-only continue card on the gate.
  assert.ok(!hub.includes("hubContinueLabel"), "no continue card on gate");
  const hubReturn = hub.slice(hub.indexOf("// Hub: creator gateway"));
  assert.ok(!hubReturn.includes("t.studioWriteNew"), "no legacy write-new");
  assert.ok(!hubReturn.includes("t.hubContinueWriting"), "no legacy continue");
});

test("hub is the creator gateway: greeting, Penulis door, published books, no earnings", () => {
  const summary = hub.slice(
    hub.indexOf("const penName"),
    hub.indexOf("const importModal"),
  );
  assert.ok(summary.includes("aria-label={t.studioRolesTitle}"));
  // A: greeting pakai nama pena.
  assert.ok(summary.includes("hubGreeting"), "greeting");
  assert.ok(summary.includes("{ name: penName }"), "greeting uses pen name");
  // AKSPEN tanpa monetisasi: tidak ada kartu penghasilan, Tarik,
  // saldo bisa ditarik/total, atau grafik penghasilan di gerbang.
  for (const gone of [
    "{earningsBlock}",
    "hubEarningsThisMonth",
    "hubWithdraw",
    "hubTotalBalance",
    't["payout.available"]',
    "/coins?section=payout",
    "earningsChart",
    "earningsRangeToggle",
  ]) {
    assert.ok(!summary.includes(gone), `gate must not render ${gone}`);
    assert.ok(!hub.includes(gone), `hub must not carry ${gone}`);
  }
  // C: desktop sidebar, hidden on phone.
  assert.ok(summary.includes("lg:grid-cols-[auto_minmax(0,1fr)]"), "desktop sidebar accordion grid");
  assert.ok(summary.includes("sticky top-24 mt-10 hidden shrink-0 lg:block"), "sidebar desktop only");
  assert.ok(summary.includes("hubSidebarOpen"), "gerbang accordion ikon only");
  assert.ok(summary.includes("{stat}"), "role stat line");
  // AKSPEN gate: Buku yang terbit for Penulis; no Kontrak
  // aktif worker block, no other creator role blocks.
  for (const block of [
    "gateSections",
    "hubPublishedBooks",
    "publishedBooks",
    "xl:grid-cols-2",
  ]) {
    assert.ok(summary.includes(block), `gate ${block}`);
  }
  for (const gone of ["hasWorkerRole", "hubDashContractsTitle", "openContracts"]) {
    assert.ok(!summary.includes(gone), `gate must not render ${gone}`);
  }
  for (const gone of [
    "hubIncomingApplications",
    "hubFanficOffers",
    "hubScheduledSoon",
    "attentionBlocks",
  ]) {
    assert.ok(!summary.includes(gone), `gate must not render ${gone}`);
  }
  for (const banned of ["{todayBlock}", "{novelPerfBlock}", "PayoutLinkCard"]) {
    assert.ok(!summary.includes(banned), `hub must not render ${banned}`);
  }
  const hubReturn = hub.slice(hub.indexOf("// Hub: creator gateway"));
  assert.ok(!hubReturn.includes("{importModal}"), "hub has no import modal");
});

test("no earnings chart on the gate; writer stats stay reader metrics", () => {
  // Grafik penghasilan (range 7/14/30/90/365/semua + filter
  // kategori koin) dicabut bersama monetisasi. Yang tersisa di
  // gerbang: statistik karya/pembaca pada kartu Penulis dan
  // daftar Buku yang terbit.
  for (const gone of [
    "t.hubEarningsRange7",
    "t.hubEarningsRange14",
    "t.hubEarningsRange30",
    "t.hubEarningsRange90",
    "t.hubEarningsRange365",
    "t.hubEarningsRangeAll",
    "EarningsCategoryFilter",
    "EARNINGS_CATEGORIES",
    "earningsSegments",
    "visiblePoints",
  ]) {
    assert.ok(!hub.includes(gone), `hub must not carry ${gone}`);
  }
  assert.ok(hub.includes("hubWorksCount"), "works count on Penulis door");
  assert.ok(hub.includes("hubChaptersPublished"), "published chapters on door/books");
  assert.ok(hub.includes("hubDashReaders"), "reader metric on published books");
});
