// Wilayah C AKSPEN (2026-12-27): halaman publik Beranda/
// Materi/detail/baca/Praktik/Misi/Auth/Legal/Panduan/Kredit/
// Studio gate. Unit untuk logika murni + source-assertion
// untuk permukaan UI.
// Run: node --test lib/akspenWilayahC.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  materiBodyWordCount,
  materiClassificationGroups,
  materiDurationLabel,
  materiWordCount,
  parseMateriArticle,
} from "./akspenMateri.ts";

const root = new URL("..", import.meta.url).pathname;
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

test("chip klasifikasi tergrup, non-duplikat, satu jalur Filter", () => {
  const groups = materiClassificationGroups({
    typeLabel: "Kepenulisan",
    theme: "Dialog",
    level: "Dasar",
    keywords: ["dialog", "Dialog", "subteks", "dasar", "kepenulisan"],
  });
  assert.deepEqual(
    groups.map((g) => g.label),
    ["Tipe", "Tema", "Level", "Kata Kunci"],
  );
  const hrefs = groups.flatMap((g) => g.chips.map((c) => c.href));
  assert.deepEqual(hrefs, [
    "/materi?tipe=Kepenulisan",
    "/materi?tema=Dialog",
    "/materi?level=Dasar",
    "/materi?q=subteks",
  ]);
});

test("kata terbelah gambar sisipan digabung, gambar tetap tampil", () => {
  const blocks = parseMateriArticle(
    "Batas pen\n\n![Gambar materi](/uploads/x.png)\n\ngetahuan itu bumbu.",
  );
  const texts = blocks.filter((b) => b.type === "text");
  assert.equal(texts.length, 1);
  assert.match(texts[0].type === "text" ? texts[0].text : "", /Batas pengetahuan/);
  assert.ok(blocks.some((b) => b.type === "image"));
});

test("durasi kartu/detail/baca satu jalur hitung kata isi", () => {
  const body = "## Judul\n\n- satu dua\n- tiga\n\n![x](/uploads/a.png)\n\nempat **lima** enam.";
  assert.equal(materiBodyWordCount(body), materiWordCount(parseMateriArticle(body)));
  assert.equal(materiDurationLabel(materiBodyWordCount(body), "±8 menit"), "±1 menit");
});

test("cover: placeholder per judul, badge level tidak menimpa cover", () => {
  const cover = read("components/MateriCover.tsx");
  assert.ok(cover.includes("Placeholder tipografi per judul"));
  assert.ok(cover.includes('fetchPriority={priority ? "high" : "auto"}'));
  const card = read("components/MateriCard.tsx");
  assert.ok(!card.includes("absolute right-2 top-2"), "badge overlay hilang");
  assert.ok(card.includes("useMateriWordCount"), "durasi kartu dari isi");
});

test("filter materi hanya opsi yang ada + grid desktop penuh", () => {
  const materi = read("components/AkspenMateri.tsx");
  assert.ok(materi.includes("present.has(n)"));
  assert.ok(materi.includes("auto-fit,minmax(185px,1fr)"));
});

test("tamu Praktik/Misi/Tes: CTA Masuk+Daftar + pratinjau", () => {
  for (const file of [
    "components/PraktikClient.tsx",
    "components/MisiClient.tsx",
    "components/MateriUjian.tsx",
  ]) {
    const src = read(file);
    assert.ok(src.includes("TamuCta"), file);
  }
  const cta = read("components/TamuCta.tsx");
  assert.ok(cta.includes("/login?next=") && cta.includes("/register?next="));
  assert.ok(cta.includes("pratinjau"));
});

test("reader: kata tidak kepotong hyphen, ruang bar bawah, watermark terang", () => {
  const reader = read("components/MateriReaderClient.tsx");
  assert.ok(reader.includes("[&_p]:[hyphens:none]"));
  assert.ok(reader.includes("pb-[calc(10rem+env(safe-area-inset-bottom))]"));
  const wm = read("components/MateriWatermark.tsx");
  assert.ok(wm.includes("opacity-[0.10] dark:opacity-[0.08]"));
});

test("popup pengumuman tidak blokir LCP + label terbaca terang/gelap", () => {
  const popup = read("components/PengumumanPopup.tsx");
  // Perilaku baru (audit LCP 2026-12-27): popup adalah elemen
  // terbesar Beranda, jadi fetch + preload gambar dimulai
  // sejak HTML diparse (script app/page.tsx), BUKAN menunggu
  // idle/hidrasi — requestIdleCallback justru bikin LCP telat.
  assert.ok(!popup.includes("requestIdleCallback"), "tidak menunggu idle");
  assert.ok(popup.includes("__akspenPengumuman"), "pakai promise fetch awal");
  const page = read("app/page.tsx");
  assert.ok(page.includes("pengumumanEarlyScript"), "fetch awal di Beranda");
  assert.ok(page.includes('l.rel=\"preload\"'), "gambar pertama di-preload");
  assert.ok(popup.includes("fetchPriority=\"auto\""));
  assert.ok(popup.includes("berikutnya"), "gambar antre berikutnya dimuat duluan");
  assert.ok(popup.includes("text-ink [text-shadow:"));
  assert.ok(popup.includes("dark:text-white"));
});

test("hero satu CTA utama", () => {
  const home = read("components/BerandaBelajar.tsx");
  const hero = home.slice(home.indexOf("function HeroBelajar"), home.indexOf("function MateriTerbaru"));
  assert.equal((hero.match(/aks-btn-primary/g) ?? []).length, 1);
  assert.ok(!hero.includes("aks-btn-secondary"));
});

test("auth: brand tidak dobel, tanpa field kode akses, email kosong", () => {
  const auth = read("components/AuthForm.tsx");
  assert.ok(!auth.includes("<Logo"), "logo kartu auth hilang");
  assert.ok(!auth.includes("accessCode"), "field kode akses hilang");
  assert.ok(!auth.includes("access-code"), "field kode akses hilang");
  assert.ok(auth.includes('"Email wajib diisi."'));
  assert.ok(auth.includes('errors.email = "emailRequired"'));
});

test("legal anchor bagian + kredit daftar isi tanpa istilah dapur", () => {
  const legal = read("components/LegalPage.tsx");
  assert.ok(legal.includes("legal-(terms|privacy|dmca|community)"));
  const kredit = read("components/KreditLisensi.tsx");
  assert.ok(kredit.includes("Daftar isi Kredit dan Lisensi"));
  assert.ok(!kredit.includes("Referensi internal"));
  assert.ok(!kredit.includes("izin menyusul"));
  assert.ok(kredit.includes("slugKategori"));
});

test("studio gate copy tanpa sisa peran lama", () => {
  const hub = read("components/StudioHubClient.tsx");
  assert.ok(!hub.includes("t.studioRoleWriterDesc"));
  assert.ok(!hub.includes("t.hubCreatorPathBody"));
  assert.ok(hub.includes("Buat karya pertamamu untuk mulai menulis."));
});

test("performa: cover dimensi anti-CLS, watermark keluar bundle", () => {
  const cover = read("components/MateriCover.tsx");
  assert.ok(cover.includes("width={768}") && cover.includes("height={1088}"));
  assert.ok(cover.includes('loading={priority ? "eager" : "lazy"}'));
  const wm = read("components/WatermarkLogo.tsx");
  assert.ok(!wm.includes("watermarkLogo"), "base64 tidak ikut bundle klien");
  assert.ok(wm.includes('url("/watermark-logo")'));
  const route = read("app/watermark-logo/route.ts");
  assert.ok(route.includes("immutable"));
  const tiles = read("components/MateriWatermark.tsx");
  assert.ok(tiles.includes("length: 9"));
});
