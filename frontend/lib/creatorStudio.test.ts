import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  acceptanceRate,
  analyzeByWork,
  offerSeries30,
  offerTotals,
  type CreatorOffer,
  type CreatorWork,
} from "./creatorStudio.ts";

const offer = (over: Partial<CreatorOffer>): CreatorOffer => ({
  id: "o1",
  jobId: "j1",
  status: "pending",
  createdAt: "2026-12-20T02:00:00Z",
  updatedAt: "2026-12-20T02:00:00Z",
  novel: { id: "n1", slug: "novel", title: "Novel" },
  ...over,
});
const work = (over: Partial<CreatorWork>): CreatorWork => ({
  novelId: "n1",
  title: "Novel",
  status: "active",
  earningsCoins: 100,
  createdAt: "2026-12-20T02:00:00Z",
  ...over,
});

test("offer totals + acceptance rate", () => {
  const totals = offerTotals(
    [
      offer({ status: "accepted" }),
      offer({ id: "o2", status: "rejected" }),
      offer({ id: "o3", status: "pending" }),
    ],
    [work({}), work({ novelId: "n2", status: "completed" })],
  );
  assert.deepEqual(totals, {
    offers: 3,
    pending: 1,
    accepted: 1,
    rejected: 1,
    withdrawn: 0,
    contractsActive: 1,
    contractsCompleted: 1,
  });
  assert.equal(acceptanceRate(totals), 50);
  assert.equal(acceptanceRate({ accepted: 0, rejected: 0 }), null);
});

test("offer series buckets by Jakarta day", () => {
  const rows = offerSeries30(
    [offer({ status: "accepted", updatedAt: "2026-12-20T18:00:00Z" })],
    ["2026-12-20", "2026-12-21"],
  );
  assert.deepEqual(rows, [
    { date: "2026-12-20", sent: 1, accepted: 0, rejected: 0 },
    { date: "2026-12-21", sent: 0, accepted: 1, rejected: 0 },
  ]);
});

test("analysis groups earnings and offers per work", () => {
  const rows = analyzeByWork(
    [offer({ status: "accepted" })],
    [work({ earningsCoins: 70 }), work({ earningsCoins: 30, status: "completed" })],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].earningsCoins, 100);
  assert.equal(rows[0].offers, 1);
  assert.equal(rows[0].contractsCompleted, 1);
});

test("illustrator + voice use creator frame, no shell/header rame", () => {
  for (const file of [
    "components/StudioIllustratorClient.tsx",
    "components/StudioVoiceClient.tsx",
  ]) {
    const src = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.match(src, /CreatorStudioFrame/);
    // Klasifikasi fitur per peran (2026-12-24): chip Pekerjaan +
    // tombol Studio Kerja dobel dibuang, isi bertumpuk.
    assert.doesNotMatch(src, /CreatorWorkActions|CreatorWorkNav/);
    assert.match(src, /CreatorStats/);
    assert.match(src, /CreatorHomeDataSections/);
    assert.doesNotMatch(src, /Kontrak aktif", "Active contracts"\), value: formatCount\(active/);
    assert.doesNotMatch(src, /<StudioShell/);
    assert.doesNotMatch(src, /Buat Novel|Buat Fanfic|Import|Export/);
  }
  const frame = readFileSync(
    new URL("../components/CreatorStudioFrame.tsx", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(frame, /L\("Terima Job Baru"/); // sudah jadi + pill, jangan dobel
  // Floating pill/sidebar: Antrean|Ruang Kerja|+|Statistik|Penawaran,
  // badge Penawaran nempel ikon (StudioFloatingNav bersama).
  assert.match(frame, /"Antrean" : "Queue"/);
  assert.match(frame, /"Ruang Kerja" : "Workspace"/);
  assert.match(frame, /STUDIO_NAV_ICONS\.queue/);
  assert.match(frame, /badge: offersBadge/);
  assert.doesNotMatch(frame, /"Pekerjaan" : "Jobs"/);
  assert.match(frame, /Statistik Pendapatan/);
  assert.match(frame, /Statistik Tawaran & Penerimaan Job/);
  assert.doesNotMatch(frame, /Statistik Pembaca/);
});

test("beranda kreator = susunan penulis, tanpa kartu dobel", () => {
  const frame = readFileSync(
    new URL("../components/CreatorStudioFrame.tsx", import.meta.url),
    "utf8",
  );
  const order = [
    "Analisis Pendapatan",
    "Statistik Pendapatan",
    "Analisis Tawaran & Job",
    "Statistik Tawaran & Penerimaan Job",
  ].map((label) => frame.indexOf(`title={L("${label}"`));
  assert.ok(order.every((i) => i >= 0));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  assert.match(frame, /lg:grid-cols-2/);
  for (const file of [
    "components/StudioIllustratorClient.tsx",
    "components/StudioVoiceClient.tsx",
  ]) {
    const src = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    // Kartu Antrean = Kontrak aktif (nilai sama) sudah dihapus.
    assert.doesNotMatch(src, /label: L\("Antrean (cover|proyek)"/);
    assert.match(src, /selectSection\("earnings"\)/);
    assert.match(src, /StudioContinueCard/);
    assert.match(src, /Lanjutkan Pekerjaan Terakhir/);
    assert.match(src, /Total Kontrak/);
    assert.match(src, /Rating Pekerjaan/);
    assert.ok(!src.includes("StudioSubTabs"), "tanpa sub-tab Statistik/Analisis");
  }
});

test("AKSPEN: worker studios + marketplace/contracts routes are closed", () => {
  // The inherited components stay in the tree unused (snapshot
  // push cannot delete remote files); their routes answer the
  // branded 404 and no AKSPEN surface renders them.
  for (const file of [
    "app/studio/editor/page.tsx",
    "app/studio/translator/page.tsx",
    "app/studio/illustrator/page.tsx",
    "app/studio/voice/page.tsx",
    "app/marketplace/page.tsx",
    "app/marketplace/new/page.tsx",
    "app/marketplace/jobs/[id]/page.tsx",
    "app/contracts/page.tsx",
    "app/contracts/[id]/page.tsx",
  ]) {
    const src = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.match(src, /notFound\(\)/, file);
    assert.doesNotMatch(
      src,
      /EditorStudioClient|StudioIllustratorClient|StudioVoiceClient|MarketplaceClient|NewJobClient|JobDetailClient|ContractsClient|ContractDetailClient/,
      file,
    );
  }
  for (const file of [
    "components/StudioHubClient.tsx",
    "components/AppShell.tsx",
    "components/PublicProfileClient.tsx",
    "components/PengaturanClient.tsx",
    "components/HeroCarousel.tsx",
    "components/WriterStudio.tsx",
  ]) {
    const src = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(
      src,
      /"\/studio\/(editor|translator|illustrator|voice)|"\/marketplace|"\/contracts|creatorHrefForHost\("\/jobs"\)/,
      file,
    );
  }
});
