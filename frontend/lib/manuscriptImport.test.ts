// Unit tests for lib/manuscriptImport.ts — run: node --test lib/manuscriptImport.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isSupportedManuscriptFile,
  parseChapterHeading,
  parseManuscript,
  romanToNumber,
} from "./manuscriptImport.ts";

test("splits Bab headings with titles", () => {
  const chapters = parseManuscript(
    "Bab 1: Awal\nIsi bab satu.\n\nBab 2 - Lanjutan\nIsi bab dua lebih panjang di sini.\n",
  );
  assert.equal(chapters.length, 2);
  assert.deepEqual(
    chapters.map((c) => [c.label, c.number, c.title]),
    [
      ["Bab", 1, "Awal"],
      ["Bab", 2, "Lanjutan"],
    ],
  );
  assert.equal(chapters[0].body, "Isi bab satu.");
  assert.equal(chapters[0].wordCount, 3);
});

test("Chapter / roman numerals / uppercase", () => {
  const chapters = parseManuscript(
    "CHAPTER IV\nFour.\n\nChapter 5. The Fall\nFive.\n\nBAB XII — Pamungkas\nTwelve.\n",
  );
  assert.deepEqual(
    chapters.map((c) => [c.label, c.number, c.title]),
    [
      ["Chapter", 4, ""],
      ["Chapter", 5, "The Fall"],
      ["Bab", 12, "Pamungkas"],
    ],
  );
});

test("Prolog is 0, Epilog sorts after the body", () => {
  const chapters = parseManuscript(
    "Prolog\nPembuka.\n\nBab 1\nSatu.\n\nBab 2\nDua.\n\nEpilog: Akhir\nPenutup.\n",
  );
  assert.deepEqual(
    chapters.map((c) => [c.label, c.number, c.title]),
    [
      ["Prolog", 0, ""],
      ["Bab", 1, ""],
      ["Bab", 2, ""],
      ["Epilog", 3, "Akhir"],
    ],
  );
});

test("markdown headings; H1 book title above H2 chapters is skipped", () => {
  const chapters = parseManuscript(
    "# Judul Novelku\n\n## Bab 1: Mulai\nIsi satu.\n\n## Pertemuan\nIsi dua.\n",
  );
  assert.deepEqual(
    chapters.map((c) => [c.label, c.number, c.title]),
    [
      ["Bab", 1, "Mulai"],
      ["Bab", 2, "Pertemuan"],
    ],
  );
});

test("markdown-only chapters number sequentially", () => {
  const chapters = parseManuscript("# Satu\nA.\n\n# Dua\nB.\n");
  assert.deepEqual(
    chapters.map((c) => [c.number, c.title]),
    [
      [1, "Satu"],
      [2, "Dua"],
    ],
  );
});

test("plain numbered headings need a separator", () => {
  const chapters = parseManuscript(
    "1. Kedatangan\n2026 adalah tahun yang aneh bagi semua orang di kota itu.\n\n2 - Keberangkatan\nPergi.\n",
  );
  assert.equal(chapters.length, 2);
  assert.equal(chapters[0].title, "Kedatangan");
  assert.match(chapters[0].body, /^2026 adalah/);
  assert.equal(chapters[1].number, 2);
});

test("prose mentioning bab mid-sentence does not split", () => {
  const chapters = parseManuscript(
    "Bab 1\nDia membaca bab 2 dari buku itu semalaman.\nBab berikutnya ia lewati begitu saja karena lelah.\n",
  );
  assert.equal(chapters.length, 1);
});

test("short preamble (title page) dropped, long preamble becomes Prolog", () => {
  const short = parseManuscript("Judul Novel\noleh Penulis\n\nBab 1\nIsi.\n");
  assert.deepEqual(short.map((c) => c.label), ["Bab"]);

  const longPreamble = Array.from({ length: 30 }, (_, i) => `kata${i}`).join(" ");
  const long = parseManuscript(`${longPreamble}\n\nBab 1\nIsi.\n`);
  assert.deepEqual(
    long.map((c) => [c.label, c.number]),
    [
      ["Prolog", 0],
      ["Bab", 1],
    ],
  );
  assert.equal(long[0].wordCount, 30);
});

test("fallback: no headings -> single chapter; empty -> []", () => {
  const chapters = parseManuscript("Hanya satu naskah utuh.\n\nDua paragraf.", {
    fallbackTitle: "Naskahku",
  });
  assert.equal(chapters.length, 1);
  assert.deepEqual(
    [chapters[0].label, chapters[0].number, chapters[0].title, chapters[0].wordCount],
    ["Bab", 1, "Naskahku", 6],
  );
  assert.deepEqual(parseManuscript(""), []);
  assert.deepEqual(parseManuscript("  \n\n "), []);
});

test("CRLF + BOM normalized, blank runs collapsed", () => {
  const chapters = parseManuscript("﻿Bab 1: A\r\nBaris satu.\r\n\r\n\r\n\r\nBaris dua.\r\n");
  assert.equal(chapters[0].title, "A");
  assert.equal(chapters[0].body, "Baris satu.\n\nBaris dua.");
});

test("explicit jump moves the sequential counter", () => {
  const chapters = parseManuscript("# Pembuka\nA.\n\nBab 10\nB.\n\n# Lanjutan\nC.\n");
  assert.deepEqual(chapters.map((c) => c.number), [1, 10, 11]);
});

test("romanToNumber strictness", () => {
  assert.equal(romanToNumber("IV"), 4);
  assert.equal(romanToNumber("xii"), 12);
  assert.equal(romanToNumber("MCMXCIV"), 1994);
  assert.equal(romanToNumber("IIII"), null);
  assert.equal(romanToNumber("VX"), null);
  assert.equal(romanToNumber(""), null);
});

test("parseChapterHeading rejects long prose lines", () => {
  assert.equal(parseChapterHeading("Bab 1 " + "x".repeat(200)), null);
  assert.equal(parseChapterHeading(""), null);
  assert.equal(parseChapterHeading("Halo dunia"), null);
});

test("isSupportedManuscriptFile", () => {
  assert.equal(isSupportedManuscriptFile("novel.txt"), true);
  assert.equal(isSupportedManuscriptFile("novel.MD"), true);
  assert.equal(isSupportedManuscriptFile("novel.docx"), false);
  assert.equal(isSupportedManuscriptFile("novel", "text/plain"), true);
});
