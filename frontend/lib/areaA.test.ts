// Area A: baca materi, popup pengumuman, kartu materi,
// tool Analisis, link tersembunyi Full export.
// Run: node --test lib/areaA.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (file: string) =>
  readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

test("baca materi: gambar rusak hilang, caption placeholder generik dibuang", () => {
  const reader = src("components/MateriReaderClient.tsx");
  assert.match(reader, /onError=\{\(\) => setFailed\(true\)\}/);
  assert.match(reader, /GENERIC_IMAGE_ALT/);
  assert.match(reader, /max-h-\[70dvh\]/);
  // Isi artikel di atas watermark: kata tidak ditimpa gambar.
  assert.match(reader, /<MateriWatermark \/>\s*<div className="relative z-10">/);
  const watermark = src("components/MateriWatermark.tsx");
  assert.match(watermark, /fixed inset-0 z-0/);
  assert.doesNotMatch(watermark, /z-30/);
});

test("sisip gambar Studio tidak membelah kata di tengah", () => {
  // Logika geser ke akhir paragraf di insertMateriImage (lib),
  // Studio Materi memakainya dan gambar langsung terpilih.
  const lib = src("lib/akspenMateri.ts");
  assert.match(lib, /paragraphEnd/);
  assert.match(lib, /tidak terbelah|terbelah/);
  const studio = src("components/StudioMateriClient.tsx");
  assert.match(studio, /insertMateriImage\(joined, url, at\)/);
});

test("X popup pengumuman gelap dan kelihatan di dua tema", () => {
  const popup = src("components/PengumumanPopup.tsx");
  assert.match(popup, /bg-ink\/75 text-white/);
  assert.match(popup, /h-11 w-11/);
  assert.doesNotMatch(popup, /dark:bg-white\/\[0\.08\] dark:text-white\/65/);
});

test("kartu materi: metadata tidak truncate, cover kosong berfallback", () => {
  const card = src("components/MateriCard.tsx");
  assert.doesNotMatch(card, /truncate/);
  assert.match(card, /block break-words text-\[12px\]/);
  assert.match(card, /flex flex-col items-start gap-1/);
  const cover = src("components/MateriCover.tsx");
  assert.match(cover, /naturalWidth <= 2/);
  assert.match(cover, /materi\.theme\.trim\(\) \|\| "Materi"/);
  assert.match(cover, /line-clamp-7/);
});

test("analisis tamu: draf per tool di sessionStorage, login balik ke tool", () => {
  const tools = src("components/AiAnalysisTools.tsx");
  assert.match(tools, /akspen-analisis-draf:/);
  assert.match(tools, /sessionStorage\.getItem\(draftKey\)/);
  // Draf JSON: teks + mode + judul/karya + catatan ikut tersimpan.
  assert.match(tools, /sessionStorage\.setItem\(draftKey, JSON\.stringify\(draft\)\)/);
  assert.match(tools, /AnalysisModePicker/);
  assert.match(tools, /\/login\?next=\$\{encodeURIComponent\(`\/tools\/\$\{TOOL_SLUG\[kind\]\}`\)\}/);
  assert.match(tools, /tersimpan di tab ini dan tetap ada setelah masuk/);
  assert.match(tools, /minimal 10 kata/);
  // Copy lama yang salah arah ("di atas") sudah dibuang.
  assert.doesNotMatch(tools, /Hitungan di atas/);
});

test("link Full export dihapus dari DOM semua halaman (audit 2026-12-27)", () => {
  const shell = src("components/AppShell.tsx");
  assert.doesNotMatch(shell, /full-catalog-export/);
  assert.doesNotMatch(shell, /Full export/);
});

test("audit: popup pengumuman menolak link tidak aman, gambar rusak fallback teks", () => {
  const popup = src("components/PengumumanPopup.tsx");
  assert.match(popup, /linkMentah\.startsWith\("\/"\) &&/);
  assert.match(popup, /!linkMentah\.startsWith\("\/\/"\)/);
  // /\\host dibaca browser sebagai //host: ikut ditolak.
  assert.match(popup, /!linkMentah\.startsWith\("\/\\\\"\)/);
  // Gambar rusak fallback dua tahap: varian WebP gagal ->
  // berkas asli, asli ikut gagal -> popup teks.
  assert.match(popup, /if \(gambarVarian\) setVarianGagal\(kini\.id\);/);
  assert.match(popup, /else setGambarGagal\(kini\.id\);/);
});

test("audit: analisis reply kosong fallback lokal, potongan teks diungkap", () => {
  const tools = src("components/AiAnalysisTools.tsx");
  assert.match(tools, /if \(!r\.reply\.trim\(\)\) throw new Error\("empty_reply"\)/);
  assert.match(tools, /12\.000 karakter pertama/);
  assert.match(tools, /maxLength=\{30000\}/);
  assert.match(tools, /akspen-prompt-tema/);
  assert.match(tools, /next=\$\{encodeURIComponent\("\/tools\/prompt-latihan"\)\}/);
});

test("audit: reader ukuran huruf diingat, indent sesudah subjudul rata kiri", () => {
  const reader = src("components/MateriReaderClient.tsx");
  assert.match(reader, /akspen-materi-font/);
  assert.match(reader, /indentNext = false/);
  assert.match(reader, /renderInline\(block\.text/);
});
