// Materi satu artikel utuh: body -> blok berurutan, tanpa
// pemisahan bagian/bab (Rizieq, 2026-12-25).
// Run: node --test lib/akspenMateri.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  clampMateriImageSize,
  countWords,
  insertMateriImage,
  joinMateriEditorSegments,
  materiBodyWordCount,
  materiImageLine,
  materiWordCount,
  parseMateriArticle,
  parseMateriImageLine,
  removeMateriEditorSegment,
  setMateriEditorSegmentSize,
  splitMateriEditorSegments,
} from "./akspenMateri.ts";

const src = (file: string) =>
  readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const IMG = "/uploads/banners/0123456789abcdef0123456789abcdef.webp";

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


test("ukuran gambar materi: title persen sama bab, tanpa title 100%", () => {
  // Gambar lama tanpa title tetap full width (bukan 85% bab).
  assert.deepEqual(parseMateriImageLine(`![Diagram](${IMG})`), {
    type: "image",
    alt: "Diagram",
    url: IMG,
    sizePercent: 100,
  });
  assert.equal(
    parseMateriImageLine(`![Diagram](${IMG} "65%")`)?.type === "image"
      ? (parseMateriImageLine(`![Diagram](${IMG} "65%")`) as { sizePercent: number }).sizePercent
      : null,
    65,
  );
  // Di luar 10-100 di-clamp ke batas terdekat, sama bab.
  const sizeOf = (line: string) => {
    const block = parseMateriImageLine(line);
    return block?.type === "image" ? block.sizePercent : null;
  };
  assert.equal(sizeOf(`![Diagram](${IMG} "5%")`), 10);
  assert.equal(sizeOf(`![Diagram](${IMG} "999%")`), 100);
  assert.equal(clampMateriImageSize(Number.NaN), 100);
  // Title bentuk lain / URL tidak aman bukan gambar.
  assert.equal(parseMateriImageLine(`![Diagram](${IMG} "judul")`), null);
  assert.equal(parseMateriImageLine(`![Jahat](javascript:alert(1) "65%")`), null);
  assert.equal(parseMateriImageLine(`![Diagram](${IMG} "1000%")`), null);
  // Artikel utuh + gambar nempel paragraf ikut membawa ukuran.
  const blocks = parseMateriArticle(
    `Pembuka.\n\n![Diagram](${IMG} "40%")\n\nKalimat. ![Kecil](${IMG} "25%") Lanjut.`,
  );
  assert.deepEqual(
    blocks.filter((b) => b.type === "image").map((b) => (b.type === "image" ? b.sizePercent : null)),
    [40, 25],
  );
  // Serialisasi: 100 tanpa title (format lama), selain itu title.
  assert.equal(materiImageLine("Diagram", IMG, 100), `![Diagram](${IMG})`);
  assert.equal(materiImageLine("Diagram", IMG, 65), `![Diagram](${IMG} "65%")`);
  assert.equal(materiImageLine("Gambar materi", IMG), `![Gambar materi](${IMG})`);
  // Word count tidak menghitung markdown/URL gambar berukuran.
  assert.equal(materiBodyWordCount(`Satu dua.\n\n![Diagram](${IMG} "65%")`), 2);
});

test("segmen editor: tanpa gambar round-trip identik", () => {
  const bodies = [
    "",
    "Satu paragraf saja.",
    "## Subjudul\n\nParagraf **tebal** dan *miring*.\n\n\n\nParagraf sesudah baris kosong berlebih.",
    "- Poin satu\n- Poin dua\n\n1. Langkah satu\n2. Langkah dua\n\n> Kutipan penting",
    "Baris satu\nbaris dua masih paragraf sama.\n\n***\n\nPenutup.",
    "CRLF\r\ntetap utuh\r\n\r\ntanpa gambar.",
    "![Jahat](javascript:alert(1)) tetap teks literal.",
    "- Poin ![Diagram](/uploads/a.png) di daftar tetap teks seperti reader.",
  ];
  for (const body of bodies) {
    const segments = splitMateriEditorSegments(body);
    assert.deepEqual(segments, [{ type: "text", text: body }]);
    assert.equal(joinMateriEditorSegments(segments), body);
  }
});

test("segmen editor: bergambar stabil, urutan + markdown teks utuh", () => {
  const body =
    `## Pembuka\n\nParagraf pertama.\n\n\n\n![Diagram](${IMG} "65%")\n\n` +
    `- Poin satu\n- Poin dua\n\n> Kutipan\n\n![Gambar materi](${IMG})\n\nPenutup **tebal**.`;
  const segments = splitMateriEditorSegments(body);
  assert.deepEqual(
    segments.map((seg) => seg.type),
    ["text", "image", "text", "image", "text"],
  );
  // Gabung balik identik, dan split-gabung kedua tetap sama.
  assert.equal(joinMateriEditorSegments(segments), body);
  assert.deepEqual(
    splitMateriEditorSegments(joinMateriEditorSegments(segments)),
    segments,
  );
  // Heading/list/quote di segmen teks tidak rusak.
  const text = segments
    .filter((seg) => seg.type === "text")
    .map((seg) => (seg.type === "text" ? seg.text : ""))
    .join("|");
  assert.match(text, /## Pembuka/);
  assert.match(text, /- Poin satu\n- Poin dua/);
  assert.match(text, /> Kutipan/);
  // Gambar di awal/akhir + berurutan: slot teks kosong tersedia.
  const edge = splitMateriEditorSegments(
    `![A](${IMG})\n\n![B](${IMG} "40%")`,
  );
  assert.deepEqual(
    edge.map((seg) => seg.type),
    ["text", "image", "text", "image", "text"],
  );
  assert.equal(
    joinMateriEditorSegments(edge),
    `![A](${IMG})\n\n![B](${IMG} "40%")`,
  );
  // Gambar nempel paragraf ikut jadi segmen, kata sekitar utuh.
  const inline = splitMateriEditorSegments(
    `Kalimat pembuka. ![Diagram](${IMG} "50%") Kalimat lanjut.`,
  );
  assert.deepEqual(
    inline.map((seg) => seg.type),
    ["text", "image", "text"],
  );
  assert.equal(
    joinMateriEditorSegments(inline),
    `Kalimat pembuka. ![Diagram](${IMG} "50%") Kalimat lanjut.`,
  );
});

test("segmen editor: resize + hapus mengubah body markdown tersimpan", () => {
  const body = `Awal.\n\n![Diagram](${IMG})\n\nAkhir.`;
  const segments = splitMateriEditorSegments(body);
  const resized = setMateriEditorSegmentSize(segments, 1, 40);
  assert.equal(
    joinMateriEditorSegments(resized),
    `Awal.\n\n![Diagram](${IMG} "40%")\n\nAkhir.`,
  );
  // Balik ke 100 = format lama tanpa title.
  assert.equal(
    joinMateriEditorSegments(setMateriEditorSegmentSize(resized, 1, 100)),
    body,
  );
  // Hapus: pemisah paragraf wajar, tidak ada baris kosong berlebih.
  assert.equal(
    joinMateriEditorSegments(removeMateriEditorSegment(segments, 1)),
    "Awal.\n\nAkhir.",
  );
  // Hapus gambar pembelah kata: kata menyatu lagi.
  const splitWord = splitMateriEditorSegments(`pen![Diagram](${IMG})getahuan`);
  assert.equal(
    joinMateriEditorSegments(removeMateriEditorSegment(splitWord, 1)),
    "pengetahuan",
  );
  // Hapus gambar di awal/akhir tidak menyisakan baris kosong.
  assert.equal(
    joinMateriEditorSegments(
      removeMateriEditorSegment(
        splitMateriEditorSegments(`![A](${IMG})\n\nIsi.`),
        1,
      ),
    ),
    "Isi.",
  );
  assert.equal(
    joinMateriEditorSegments(
      removeMateriEditorSegment(
        splitMateriEditorSegments(`Isi.\n\n![A](${IMG})`),
        1,
      ),
    ),
    "Isi.",
  );
});

test("sisip gambar materi: inline terpilih, tidak membelah kata", () => {
  const body = "Paragraf pertama utuh.\n\nParagraf kedua.";
  // Kursor di tengah kata "pertama": geser ke akhir paragraf.
  const midWord = insertMateriImage(body, IMG, body.indexOf("pertama") + 3);
  assert.equal(
    midWord.body,
    `Paragraf pertama utuh.\n\n![Gambar materi](${IMG})\n\n\n\nParagraf kedua.`,
  );
  const segments = splitMateriEditorSegments(midWord.body);
  assert.equal(segments[midWord.segmentIndex]?.type, "image");
  // Sisip di akhir body kosong / akhir artikel.
  const empty = insertMateriImage("", IMG, 0);
  assert.equal(splitMateriEditorSegments(empty.body)[empty.segmentIndex]?.type, "image");
  const end = insertMateriImage("Isi.", IMG, 4);
  assert.equal(end.body, `Isi.\n\n![Gambar materi](${IMG})\n\n`);
});

test("wiring: editor Materi inline + panel bersama + reader persen", () => {
  const studio = src("components/StudioMateriClient.tsx");
  // Tersegmentasi: figure inline, bukan textarea markdown tunggal.
  assert.ok(studio.includes("splitMateriEditorSegments(draft.body)"));
  assert.ok(studio.includes("<MateriEditorImage"));
  assert.ok(studio.includes("data-materi-image-index"));
  assert.ok(studio.includes("MateriSegmentTextarea"));
  assert.ok(!studio.includes("ref={bodyRef}"));
  // Klik gambar -> panel bersama; resize/hapus mengubah body.
  assert.ok(studio.includes("<ChapterImageSizePanel"));
  assert.ok(studio.includes("setMateriEditorSegmentSize"));
  assert.ok(studio.includes("removeMateriEditorSegment"));
  assert.ok(studio.includes("insertMateriImage(joined, url, at)"));
  assert.ok(studio.includes("setSelectedImageIndex("));
  // Toolbar format bekerja ke segmen teks fokus.
  assert.ok(studio.includes("focusedSegmentRef"));
  assert.ok(studio.includes("toolbarTarget"));
  // Preview persen tengah.
  assert.ok(studio.includes("width: `${block.sizePercent}%`"));
  // Panel yang sama dipakai editor bab novel, termasuk mode fokus.
  const panel = src("components/ChapterImageSizePanel.tsx");
  assert.ok(panel.includes('type="range"'));
  assert.ok(panel.includes("CHAPTER_IMAGE_SIZE_PRESETS"));
  assert.ok(panel.includes("Hapus Gambar"));
  const writer = src("components/WriteEditorClient.tsx");
  assert.ok(writer.includes("<ChapterImageSizePanel"));
  assert.ok(writer.includes("selectedImageSize !== null && !isStructureDoc"));
  // Reader: width persen tengah, default lama 100 dari parser.
  const reader = src("components/MateriReaderClient.tsx");
  assert.ok(reader.includes("sizePercent={block.sizePercent}"));
  assert.ok(reader.includes("width: `${sizePercent}%`"));
});
