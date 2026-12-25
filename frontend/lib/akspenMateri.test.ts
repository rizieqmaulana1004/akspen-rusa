// Materi model novel: body artikel -> bagian-bagian baca.
// Run: node --test lib/akspenMateri.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  countWords,
  formatBagianTitle,
  materiTotalWords,
  splitMateriSections,
} from "./akspenMateri.ts";

test("body kosong tidak menghasilkan bagian", () => {
  assert.deepEqual(splitMateriSections(""), []);
  assert.deepEqual(splitMateriSections(null), []);
  assert.deepEqual(splitMateriSections("  \n\n "), []);
});

test("tanpa heading, paragraf sedikit: satu paragraf satu bagian", () => {
  const sections = splitMateriSections(
    "Mulai dari tubuh tokoh. Ruangan dikenal lewat posisi tokoh.\n\n" +
      "Batas pengetahuan itu bumbu. Tokoh tidak tahu isi laci terkunci.\n\n" +
      "Latihan: tulis satu ruangan dalam 150 kata.",
  );
  assert.equal(sections.length, 3);
  assert.equal(sections[0].number, 1);
  assert.equal(sections[0].title, "Mulai dari tubuh tokoh");
  assert.equal(sections[1].title, "Batas pengetahuan itu bumbu");
  assert.equal(sections[2].title, "Latihan: tulis satu ruangan dalam 150 kata");
  assert.equal(formatBagianTitle(sections[0]), "Bagian 1 - Mulai dari tubuh tokoh");
});

test("heading markdown jadi judul bagian, isi awal jadi Pengantar", () => {
  const sections = splitMateriSections(
    "Pembuka singkat materi ini.\n\n" +
      "## Sudut Pandang\n\nIsi sudut pandang.\n\nMasih sudut pandang.\n\n" +
      "# Latihan\nIsi latihan tanpa baris kosong sesudah heading.",
  );
  assert.deepEqual(
    sections.map((s) => s.title),
    ["Pengantar", "Sudut Pandang", "Latihan"],
  );
  assert.equal(sections[1].paragraphs.length, 2);
  assert.equal(sections[2].paragraphs[0], "Isi latihan tanpa baris kosong sesudah heading.");
});

test("baris **tebal** pendek sendirian jadi judul bagian", () => {
  const sections = splitMateriSections(
    "**Dialog Tag**\n\nTag itu penanda, bukan hiasan.\n\n" +
      "**Dialog Aksi**\n\nAksi bisa menggantikan tag.",
  );
  assert.deepEqual(
    sections.map((s) => s.title),
    ["Dialog Tag", "Dialog Aksi"],
  );
});

test("tanpa heading, paragraf banyak dikelompokkan sekitar 400 kata", () => {
  const paragraph = Array.from({ length: 100 }, () => "kata").join(" ");
  const body = Array.from({ length: 12 }, () => paragraph).join("\n\n");
  const sections = splitMateriSections(body);
  assert.equal(sections.length, 3);
  assert.equal(materiTotalWords(sections), 1200);
  assert.ok(sections.every((s) => s.wordCount === 400));
});

test("bagian berheading sangat panjang dipecah dengan penanda lanjutan", () => {
  const paragraph = Array.from({ length: 300 }, () => "kata").join(" ");
  const body =
    "## Materi Panjang\n\n" +
    Array.from({ length: 5 }, () => paragraph).join("\n\n");
  const sections = splitMateriSections(body);
  assert.deepEqual(
    sections.map((s) => s.title),
    ["Materi Panjang", "Materi Panjang (2)", "Materi Panjang (3)"],
  );
});

test("gambar sisipan jadi blok gambar di bagian paragraf sebelumnya", () => {
  const sections = splitMateriSections(
    "Paragraf pertama materi.\n\n" +
      "![Diagram dialog](/uploads/banners/abc.png)\n\n" +
      "Paragraf kedua materi.\n\n" +
      "![Contoh luar](https://example.com/contoh.jpg)",
  );
  assert.equal(sections.length, 2);
  assert.deepEqual(sections[0].blocks, [
    { type: "text", text: "Paragraf pertama materi." },
    { type: "image", url: "/uploads/banners/abc.png", alt: "Diagram dialog" },
  ]);
  assert.equal(sections[1].blocks[1].type, "image");
  // Gambar tidak ikut hitungan kata.
  assert.equal(sections[0].wordCount, 3);
});

test("gambar di dalam bagian berheading tetap di bagiannya", () => {
  const sections = splitMateriSections(
    "## Dialog Tag\n\nTag itu penanda.\n![Contoh tag](/uploads/banners/tag.png)\nMasih satu bagian.",
  );
  assert.equal(sections.length, 1);
  assert.deepEqual(
    sections[0].blocks.map((b) => b.type),
    ["text", "image", "text"],
  );
});

test("URL gambar tidak aman tidak dirender sebagai gambar", () => {
  const sections = splitMateriSections(
    "Isi materi.\n\n![Jahat](javascript:alert(1))",
  );
  assert.ok(sections.every((s) => s.blocks.every((b) => b.type === "text")));
});

test("countWords dan judul turunan panjang dipotong rapi", () => {
  assert.equal(countWords("satu dua  tiga"), 3);
  assert.equal(countWords(""), 0);
  const long =
    "Kalimat pembuka yang sangat panjang sekali sampai melewati batas judul bagian yang wajar untuk daftar isi materi ini";
  const sections = splitMateriSections(long);
  assert.ok(sections[0].title.length <= 65);
  assert.ok(sections[0].title.endsWith("…"));
});
