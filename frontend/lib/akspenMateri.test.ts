// Materi satu artikel utuh: body -> blok berurutan, tanpa
// pemisahan bagian/bab (Rizieq, 2026-12-25).
// Run: node --test lib/akspenMateri.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  countWords,
  materiWordCount,
  parseMateriArticle,
} from "./akspenMateri.ts";

test("body kosong tidak menghasilkan blok", () => {
  assert.deepEqual(parseMateriArticle(""), []);
  assert.deepEqual(parseMateriArticle(null), []);
  assert.deepEqual(parseMateriArticle("  \n\n "), []);
});

test("paragraf jadi satu artikel berurutan, bukan bagian", () => {
  const blocks = parseMateriArticle(
    "Mulai dari tubuh tokoh. Ruangan dikenal lewat posisi tokoh.\n\n" +
      "Batas pengetahuan itu bumbu. Tokoh tidak tahu isi laci terkunci.\n\n" +
      "Latihan: tulis satu ruangan dalam 150 kata.",
  );
  assert.deepEqual(
    blocks.map((b) => b.type),
    ["text", "text", "text"],
  );
  assert.equal(materiWordCount(blocks), 26);
});

test("heading lama jadi subjudul di dalam artikel", () => {
  const blocks = parseMateriArticle(
    "## Pengantar\n\nPembuka singkat materi ini.\n\n" +
      "## Sudut Pandang\n\nIsi sudut pandang.\n\nMasih sudut pandang.",
  );
  assert.deepEqual(
    blocks.map((b) => (b.type === "heading" ? b.text : b.type)),
    ["Pengantar", "text", "Sudut Pandang", "text", "text"],
  );
});

test("baris **tebal** pendek sendirian jadi subjudul", () => {
  const blocks = parseMateriArticle(
    "**Dialog Tag**\n\nTag itu penanda, bukan hiasan.",
  );
  assert.deepEqual(blocks[0], { type: "heading", text: "Dialog Tag" });
  assert.equal(blocks[1].type, "text");
});

test("gambar sisipan tampil di isi artikel pada posisinya", () => {
  const blocks = parseMateriArticle(
    "Paragraf pertama materi.\n\n" +
      "![Diagram dialog](/uploads/banners/abc.png)\n\n" +
      "Paragraf kedua materi.",
  );
  assert.deepEqual(
    blocks.map((b) => b.type),
    ["text", "image", "text"],
  );
  // Gambar tidak ikut hitungan kata.
  assert.equal(materiWordCount(blocks), 6);
});

test("URL gambar tidak aman tidak dirender sebagai gambar", () => {
  const blocks = parseMateriArticle("Isi materi.\n\n![Jahat](javascript:alert(1))");
  assert.ok(blocks.every((b) => b.type === "text"));
});

test("countWords", () => {
  assert.equal(countWords("satu dua  tiga"), 3);
  assert.equal(countWords(""), 0);
});

test("gambar nempel di baris paragraf tidak menelan kata sekitarnya", () => {
  const blocks = parseMateriArticle(
    "Batas pengetahuan itu bumbu. ![Diagram](/uploads/a.png) Tokoh tidak tahu isi laci.",
  );
  assert.deepEqual(
    blocks.map((b) => b.type),
    ["text", "image", "text"],
  );
  assert.equal(
    blocks[0].type === "text" ? blocks[0].text : "",
    "Batas pengetahuan itu bumbu.",
  );
  assert.equal(
    blocks[2].type === "text" ? blocks[2].text : "",
    "Tokoh tidak tahu isi laci.",
  );
});

test("gambar di awal baris dengan teks sesudahnya tetap utuh", () => {
  const blocks = parseMateriArticle(
    "![Gambar materi](/uploads/b.png) lalu kalimat lanjutannya di sini.",
  );
  assert.deepEqual(
    blocks.map((b) => b.type),
    ["image", "text"],
  );
});

test("gambar inline URL tidak aman tetap teks literal", () => {
  const blocks = parseMateriArticle(
    "Kata sebelum ![Jahat](javascript:alert(1)) kata sesudah.",
  );
  assert.ok(blocks.every((b) => b.type === "text"));
});
