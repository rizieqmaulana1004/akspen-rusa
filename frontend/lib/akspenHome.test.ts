// Beranda AKSPEN pivot belajar (2026-12-25): novel dihapus
// total dari UI publik; dari config admin hanya pengumuman +
// pengumuman yang tampil. Event dihapus total
// (Rizieq, 2026-12-26). Run: node --test lib/akspenHome.test.ts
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
  hero_animation: "sakura",
  hero_button1_label: "", hero_button1_link: "", hero_button1_visible: true,
  hero_button2_label: "", hero_button2_link: "", hero_button2_visible: true,
  hero_button3_label: "", hero_button3_link: "", hero_button3_visible: true,
  hero_image_url: "/uploads/banners/0123456789abcdef0123456789abcdef.webp",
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

test("config lama: welcome + materi + novel dibuang, sisanya utuh", () => {
  const config = normalizeAkspenHomeConfig(legacyConfig);
  assert.equal(config.hero_title, "Selamat datang di AKSPEN RUSA");
  assert.ok(config.hero_text.length > 0);
  assert.equal(config.hero_novel_slug, "");
  assert.equal(config.hero_material_slug, "");
  assert.deepEqual(config.featured_material_slugs, []);
  assert.deepEqual(
    config.sections.map((s) => s.id),
    ["pengumuman"],
  );
  assert.deepEqual(config.featured_novel_slugs, []);
  // Yang masih hidup tidak berubah: pengumuman dan
  // tampil/urutan section. Event lama dikosongkan.
  assert.equal(config.announcement, "Pendaftaran member dibuka.");
  assert.equal(config.announcement_visible, true);
  assert.equal(config.event_title, "");
  assert.equal(config.event_visible, false);
  assert.equal(
    config.sections.find((s) => s.id === "pengumuman")?.visible,
    true,
    "section hidup tampil/urutan admin dipertahankan",
  );
});

test("section hidup yang hilang dilengkapi, duplikat dibuang", () => {
  const sections = liveAkspenHomeSections([
    { id: "pengumuman", title: "Pengumuman Saya", visible: true, sort: 5 },
    { id: "pengumuman", title: "Duplikat", visible: true, sort: 6 },
    { id: "event", title: "Event Lama", visible: true, sort: 6 },
    { id: "materi", title: "Materi Terbaru", visible: true, sort: 7 },
  ]);
  assert.deepEqual(
    sections.map((s) => s.id),
    ["pengumuman"],
  );
  assert.equal(sections[0].title, "Pengumuman Saya");
  assert.deepEqual(
    liveAkspenHomeSections(undefined).map((s) => s.id),
    ["pengumuman"],
  );
});

test("extras Beranda tidak merender welcome/materi/novel", () => {
  const extras = read("../components/AkspenHomeExtras.tsx");
  for (const dead of [
    "Selamat datang",
    "Materi Terbaru",
    "hero_title",
    "hero_text",
    "hero_novel_slug",
    "hero_material_slug",
    "featured_material_slugs",
    "featured_novel_slugs",
    "fetchAkspenMaterials",
    'href="/novel/',
  ]) {
    assert.ok(!extras.includes(dead), `Beranda masih memuat ${dead}`);
  }
  // Sisanya tetap: pengumuman. Event sudah dihapus total.
  assert.ok(extras.includes("config.announcement"));
  assert.ok(!extras.includes('href="/acara"'), "Event masih ada");
  assert.ok(!extras.includes("Lihat Event"));
});

test("admin Beranda tidak menawarkan field mati", () => {
  // Konfigurasi Beranda digabung ke AdminBeranda (2026-12-26,
  // jangan dobel); AdminAkspenHome sudah tidak ada.
  const admin = read("../components/AdminNovelsSections.tsx");
  const home = admin.slice(admin.indexOf("export function AdminBeranda"));
  for (const dead of [
    "Judul hero",
    "Teks sambutan",
    "Slug materi hero",
    "Slug novel hero",
    "Materi pilihan",
    "hero_novel_slug",
    "hero_material_slug",
    "featured_material_slugs",
    "featured_novel_slugs",
    "Novel pilihan member",
  ]) {
    assert.ok(!home.includes(dead), `admin masih menawarkan ${dead}`);
  }
  // Yang tetap bisa diatur.
  for (const live of [
    "Teks pengumuman",
    "Simpan Pengumuman",
    "Section Beranda",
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

test("section Novel Member: admin menawarkan, Beranda merender card novel", () => {
  const admin = read("../components/AdminNovelsSections.tsx");
  assert.ok(admin.includes('novel: "Novel Member"'), "opsi Novel hilang dari Tambah Section");
  assert.ok(admin.includes("Sumber novel"), "sumber novel hilang dari form section");
  const beranda = read("../components/BerandaBelajar.tsx");
  assert.ok(beranda.includes('case "novel":'), "Beranda tidak merender kind novel");
  assert.ok(beranda.includes("AkspenNovelCard"), "card novel hilang dari Beranda");
  const api = read("./api.ts");
  assert.ok(api.includes('"materi", "novel", "badge"'), "kind novel dibuang normalisasi API");
});
