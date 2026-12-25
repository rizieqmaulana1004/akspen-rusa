// Beranda AKSPEN tanpa welcome + tanpa materi (Rizieq,
// 2026-12-25: "materi di halaman materi aja, gausah pake
// welcome nya juga"). Run: node --test lib/akspenHome.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  liveAkspenHomeSections,
  normalizeAkspenHomeConfig,
} from "./akspenHome.ts";
import type { AkspenHomeConfig } from "./akspen.ts";

const read = (rel: string) =>
  readFileSync(new URL(rel, import.meta.url), "utf8");

// Config lama persis seperti yang masih bisa tersimpan di
// backend: sambutan terisi, materi hero/pilihan terisi, dan
// section "materi" tampil di antara section yang hidup.
const legacyConfig: AkspenHomeConfig = {
  hero_title: "Selamat datang di AKSPEN RUSA",
  hero_text: "Rumah komunitas kepenulisan dan bahasa.",
  hero_novel_slug: "novel-hero",
  hero_material_slug: "pov-ruangan",
  announcement: "Pendaftaran member dibuka.",
  announcement_visible: true,
  event_title: "Tantangan Dialog 7 Hari",
  event_text: "Tulis dialog tiap hari.",
  event_visible: true,
  featured_material_slugs: ["pov-ruangan", "dialog-natural"],
  featured_novel_slugs: ["novel-member-satu"],
  sections: [
    { id: "pengumuman", title: "Pengumuman", visible: true, sort: 10 },
    { id: "materi", title: "Materi Terbaru", visible: true, sort: 20 },
    { id: "event", title: "Event Berjalan", visible: true, sort: 30 },
    { id: "novel", title: "Novel Pilihan Member", visible: false, sort: 40 },
  ],
};

test("config lama: welcome + materi dibuang, sisanya utuh", () => {
  const config = normalizeAkspenHomeConfig(legacyConfig);
  assert.equal(config.hero_title, "");
  assert.equal(config.hero_text, "");
  assert.equal(config.hero_novel_slug, "");
  assert.equal(config.hero_material_slug, "");
  assert.deepEqual(config.featured_material_slugs, []);
  assert.deepEqual(
    config.sections.map((s) => s.id),
    ["pengumuman", "event", "novel"],
  );
  // Yang masih hidup tidak berubah: pengumuman, event yang
  // ditonjolkan, novel pilihan, tampil/urutan section.
  assert.equal(config.announcement, "Pendaftaran member dibuka.");
  assert.equal(config.announcement_visible, true);
  assert.equal(config.event_title, "Tantangan Dialog 7 Hari");
  assert.equal(config.event_visible, true);
  assert.deepEqual(config.featured_novel_slugs, ["novel-member-satu"]);
  assert.equal(
    config.sections.find((s) => s.id === "novel")?.visible,
    false,
    "section yang disembunyikan admin tetap sembunyi",
  );
});

test("section hidup yang hilang dilengkapi, duplikat dibuang", () => {
  const sections = liveAkspenHomeSections([
    { id: "event", title: "Event Saya", visible: true, sort: 5 },
    { id: "event", title: "Duplikat", visible: true, sort: 6 },
    { id: "materi", title: "Materi Terbaru", visible: true, sort: 7 },
  ]);
  assert.deepEqual(
    sections.map((s) => s.id),
    ["event", "pengumuman", "novel"],
  );
  assert.equal(sections[0].title, "Event Saya");
  assert.deepEqual(
    liveAkspenHomeSections(undefined).map((s) => s.id),
    ["pengumuman", "event", "novel"],
  );
});

test("Beranda publik tidak merender welcome/materi", () => {
  const extras = read("../components/AkspenHomeExtras.tsx");
  for (const dead of [
    "Selamat datang",
    "Materi Terbaru",
    "hero_title",
    "hero_text",
    "hero_novel_slug",
    "hero_material_slug",
    "featured_material_slugs",
    "fetchAkspenMaterials",
    'href="/materi"',
  ]) {
    assert.ok(!extras.includes(dead), `Beranda masih memuat ${dead}`);
  }
  // Sisanya tetap: pengumuman, Event, novel pilihan member.
  assert.ok(extras.includes("config.announcement"));
  assert.ok(extras.includes('href="/acara"'), "Event tetap ada");
  assert.ok(extras.includes("Lihat Event"));
  assert.ok(extras.includes("config.featured_novel_slugs"));
});

test("admin Beranda tidak menawarkan field mati", () => {
  const admin = read("../components/AdminAkspen.tsx");
  const home = admin.slice(admin.indexOf("export function AdminAkspenHome"));
  for (const dead of [
    "Judul hero",
    "Teks sambutan",
    "Slug materi hero",
    "Slug novel hero",
    "Materi pilihan",
    "hero_title",
    "hero_text",
    "hero_novel_slug",
    "hero_material_slug",
    "featured_material_slugs",
  ]) {
    assert.ok(!home.includes(dead), `admin masih menawarkan ${dead}`);
  }
  // Yang tetap bisa diatur.
  for (const live of [
    "Novel pilihan member",
    "Pengumuman",
    "Tampilkan pengumuman",
    "Judul event berjalan",
    "Tonjolkan event ini",
    "Section Beranda (tampil + urutan)",
  ]) {
    assert.ok(home.includes(live), `admin kehilangan ${live}`);
  }
});

test("lib akspen: default tanpa welcome/materi, config dinormalisasi", () => {
  const lib = read("./akspen.ts");
  assert.ok(!lib.includes("Selamat datang di AKSPEN RUSA"));
  assert.ok(!lib.includes("Materi Terbaru"));
  assert.ok(!lib.includes('"pov-ruangan"'));
  // Baca publik, baca admin, dan simpan admin semuanya lewat
  // normalize, jadi config lama tidak bisa bocor ke UI.
  assert.equal(
    lib.match(/normalizeAkspenHomeConfig\(/g)?.length,
    4,
    "fetchAkspenHome + adminGet + adminPut (kirim + terima)",
  );
});
