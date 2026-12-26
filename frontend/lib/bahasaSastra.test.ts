// Tools Bahasa Indonesia + Sastra tahap 1: imbuhan, SPOK,
// puisi/pantun/haiku, dataset idiom/peribahasa/majas.
// Run: node --test lib/bahasaSastra.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  analyzeHaiku,
  analyzeImbuhan,
  analyzePantun,
  analyzePuisi,
  analyzeSpok,
  countSyllablesWord,
  filterUngkapan,
  mergeUngkapan,
  rhymeKeyOfLine,
  syllabifyWord,
} from "./bahasaSastra.ts";
import { UNGKAPAN_CATEGORIES, UNGKAPAN_LOKAL } from "./ungkapanData.ts";

test("imbuhan meN- memulihkan bunyi luluh", () => {
  assert.equal(analyzeImbuhan("menulis").rootCandidates[0], "tulis");
  assert.equal(analyzeImbuhan("menyapu").rootCandidates[0], "sapu");
  assert.equal(analyzeImbuhan("memukul").rootCandidates[0], "pukul");
  assert.equal(analyzeImbuhan("membaca").rootCandidates[0], "baca");
  assert.equal(analyzeImbuhan("mengambil").rootCandidates[0], "ambil");
  assert.equal(analyzeImbuhan("mengecat").rootCandidates[0], "cat");
  // Ambigu karang/arang: dua-duanya ditawarkan.
  assert.deepEqual(analyzeImbuhan("mengarang").rootCandidates, ["karang", "arang"]);
});

test("imbuhan ber-/ter-/di-/peN- dan bentuk khusus", () => {
  assert.equal(analyzeImbuhan("berlari").rootCandidates[0], "lari");
  assert.equal(analyzeImbuhan("bekerja").rootCandidates[0], "kerja");
  assert.equal(analyzeImbuhan("belajar").rootCandidates[0], "ajar");
  assert.equal(analyzeImbuhan("berenang").rootCandidates[0], "renang");
  assert.equal(analyzeImbuhan("terbesar").rootCandidates[0], "besar");
  assert.equal(analyzeImbuhan("terjatuh").rootCandidates[0], "jatuh");
  assert.equal(analyzeImbuhan("dibaca").rootCandidates[0], "baca");
  assert.equal(analyzeImbuhan("penulis").rootCandidates[0], "tulis");
  assert.equal(analyzeImbuhan("petani").rootCandidates[0], "tani");
  assert.equal(analyzeImbuhan("pelajar").rootCandidates[0], "ajar");
});

test("konfiks ke-…-an, peN-…-an, per-…-an, se-…-nya", () => {
  const indah = analyzeImbuhan("keindahan");
  assert.equal(indah.rootCandidates[0], "indah");
  assert.ok(indah.parts.some((p) => p.type === "konfiks"));
  assert.equal(analyzeImbuhan("kebaikan").rootCandidates[0], "baik");
  assert.equal(analyzeImbuhan("pembangunan").rootCandidates[0], "bangun");
  assert.equal(analyzeImbuhan("pertemuan").rootCandidates[0], "temu");
  assert.equal(analyzeImbuhan("sebaiknya").rootCandidates[0], "baik");
  assert.equal(analyzeImbuhan("berjatuhan").rootCandidates[0], "jatuh");
});

test("akhiran, awalan ganda, klitik, sisipan, kata ulang", () => {
  assert.equal(analyzeImbuhan("membacakan").pattern, "meN- + kata dasar + -kan");
  assert.equal(analyzeImbuhan("makanan").rootCandidates[0], "makan");
  assert.equal(analyzeImbuhan("berjalan").rootCandidates[0], "jalan");
  assert.equal(analyzeImbuhan("memperbaiki").rootCandidates[0], "baik");
  assert.equal(analyzeImbuhan("dipertahankan").rootCandidates[0], "tahan");
  assert.equal(analyzeImbuhan("bukunya").rootCandidates[0], "buku");
  assert.equal(analyzeImbuhan("gemuruh").rootCandidates[0], "guruh");
  assert.equal(analyzeImbuhan("buku-buku").rootCandidates[0], "buku");
  assert.equal(analyzeImbuhan("bermain-main").rootCandidates[0], "main");
});

test("kata dasar utuh tidak dipotong paksa", () => {
  for (const word of ["memang", "kepala", "berita", "makan", "sekolah"]) {
    const r = analyzeImbuhan(word);
    assert.equal(r.rootCandidates[0], word, word);
    assert.equal(r.pattern, "kata dasar", word);
  }
  assert.equal(analyzeImbuhan("").rootCandidates.length, 0);
});

test("SPOK kalimat aktif lengkap", () => {
  const r = analyzeSpok("Rani membaca buku di perpustakaan kemarin.");
  assert.deepEqual(r.segments.map((s) => s.role), ["S", "P", "O", "K", "K"]);
  assert.equal(r.segments[0].text, "Rani");
  assert.equal(r.segments[2].text, "buku");
  assert.equal(r.confidence, "tinggi");
});

test("SPOK keterangan depan, pasif, predikat sifat, kopula", () => {
  const depan = analyzeSpok("Kemarin, kami pergi ke pasar.");
  assert.deepEqual(depan.segments.map((s) => s.role), ["K", "S", "P", "K"]);

  const pasif = analyzeSpok("Buku itu dibaca oleh Rani.");
  assert.deepEqual(pasif.segments.map((s) => s.role), ["S", "P", "K"]);
  assert.ok(pasif.suggestions.some((s) => s.includes("pasif")));

  const sifat = analyzeSpok("Dia sangat rajin.");
  assert.deepEqual(sifat.segments.map((s) => s.role), ["S", "P"]);
  assert.equal(sifat.segments[1].text, "sangat rajin");

  const kopula = analyzeSpok("Ayah adalah seorang guru.");
  assert.deepEqual(kopula.segments.map((s) => s.role), ["S", "P", "Pel"]);
});

test("SPOK memberi saran jujur saat pola tidak lengkap", () => {
  const r = analyzeSpok("membaca buku");
  assert.ok(r.suggestions.some((s) => s.includes("Subjek")));
  assert.ok(r.suggestions.some((s) => s.includes("kapital")));
  const kosong = analyzeSpok("");
  assert.equal(kosong.segments.length, 0);
  const majemuk = analyzeSpok("Rani membaca buku dan menulis puisi.");
  assert.ok(majemuk.suggestions.some((s) => s.includes("majemuk")));
});

test("suku kata Indonesia: diftong dan gugus vokal", () => {
  assert.equal(countSyllablesWord("pandai"), 2);
  assert.equal(countSyllablesWord("saudara"), 3);
  assert.equal(countSyllablesWord("baik"), 1);
  assert.equal(countSyllablesWord("laut"), 1);
  assert.equal(countSyllablesWord("naik"), 2);
  assert.equal(countSyllablesWord("air"), 2);
  assert.equal(countSyllablesWord("dia"), 2);
  assert.equal(countSyllablesWord("radio"), 3);
  assert.equal(countSyllablesWord("perpustakaan"), 5);
  assert.equal(countSyllablesWord("membacakan"), 4);
  assert.deepEqual(syllabifyWord("membacakan"), ["mem", "ba", "ca", "kan"]);
  assert.deepEqual(syllabifyWord("perpustakaan"), ["per", "pus", "ta", "ka", "an"]);
});

test("rima akhir dan pola puisi bebas", () => {
  assert.equal(rhymeKeyOfLine("pergi ke hati").key, "i");
  assert.equal(rhymeKeyOfLine("pulang menjelang senja").key, "a");
  assert.equal(rhymeKeyOfLine("hati pun sayang").key, "ang");
  const r = analyzePuisi("Senja turun di telaga\nAngin membawa hujan\nHatiku tetap bertahan");
  assert.equal(r.pattern, "a-b-b");
  assert.equal(r.lines[0].syllables, 8);
});

test("pantun a-b-a-b lolos semua cek bentuk", () => {
  const r = analyzePantun(
    "Pergi ke pasar membeli jamu\nJamu diminum hati pun senang\nKalau belajar janganlah jemu\nIlmu dicari masa depan terang",
  );
  assert.equal(r.pattern, "a-b-a-b");
  assert.ok(r.checks.every((c) => c.ok), JSON.stringify(r.checks));
  assert.equal(r.sampiran.length, 2);
  assert.equal(r.isi.length, 2);
  assert.ok(r.lines.every((l) => l.syllables >= 8 && l.syllables <= 12));
});

test("pantun salah bentuk diberi saran perbaikan", () => {
  const r = analyzePantun("Pergi ke pasar\nMembeli jamu saja");
  assert.ok(r.checks.some((c) => !c.ok));
  assert.ok(r.suggestions.some((s) => s.includes("4")));
  const aaaa = analyzePantun(
    "Pergi ke pasar membeli jamu\nJamu diminum terasa jemu\nKalau belajar janganlah jemu\nIlmu dicari janganlah jemu",
  );
  assert.equal(aaaa.pattern, "a-a-a-a");
  assert.ok(aaaa.suggestions.some((s) => s.includes("a-b-a-b")));
});

test("haiku 5-7-5 dan koreksi hitungan", () => {
  const ok = analyzeHaiku("Daun jatuh diam\nAngin sore berbisik\nHati pun tenang");
  assert.deepEqual(ok.lines.map((l) => l.syllables), [5, 7, 5]);
  assert.ok(ok.checks.every((c) => c.ok), JSON.stringify(ok.checks));

  const kurang = analyzeHaiku("Daun jatuh\nAngin sore berbisik lembut sekali\nHati tenang");
  assert.ok(kurang.checks.some((c) => !c.ok));
  assert.ok(kurang.suggestions.some((s) => s.includes("kurang")));
  assert.ok(kurang.suggestions.some((s) => s.includes("kelebihan")));
});

test("dataset ungkapan minimal 60 entri, tiga kategori terisi", () => {
  assert.ok(UNGKAPAN_LOKAL.length >= 60, String(UNGKAPAN_LOKAL.length));
  for (const category of UNGKAPAN_CATEGORIES) {
    const rows = UNGKAPAN_LOKAL.filter((e) => e.category === category);
    assert.ok(rows.length >= 20, `${category}: ${rows.length}`);
  }
  const terms = UNGKAPAN_LOKAL.map((e) => e.term.toLowerCase());
  assert.equal(new Set(terms).size, terms.length, "istilah tidak boleh dobel");
  for (const entry of UNGKAPAN_LOKAL) {
    assert.ok(entry.term.trim() && entry.definition.trim() && entry.example.trim(), entry.term);
    assert.ok(entry.term.length <= 80, entry.term);
  }
});

test("filter ungkapan: cari + kategori", () => {
  assert.ok(filterUngkapan(UNGKAPAN_LOKAL, "besar kepala", "").length >= 1);
  const majas = filterUngkapan(UNGKAPAN_LOKAL, "", "Majas");
  assert.ok(majas.length >= 20 && majas.every((e) => e.category === "Majas"));
  assert.equal(filterUngkapan(UNGKAPAN_LOKAL, "zzzqqq", "").length, 0);
});

test("gabung dataset admin: menimpa lokal, abaikan kind lain", () => {
  const merged = mergeUngkapan(UNGKAPAN_LOKAL, [
    {
      id: "1", term: "Besar kepala", category: "Idiom",
      definition: "Definisi koreksi admin.", example: "Contoh admin.",
      kind: "ungkapan",
    },
    {
      id: "2", term: "Ungkapan Baru Admin", category: "Peribahasa",
      definition: "Entri baru dari admin.", example: "Contohnya.",
      kind: "ungkapan",
    },
    {
      // Backend lama mengembalikan istilah kepenulisan untuk kind
      // tak dikenal; ini tidak boleh nyampur ke dataset ungkapan.
      id: "3", term: "Dialog Tag", category: "Dialog",
      definition: "Istilah kepenulisan.", example: "",
      kind: "istilah",
    },
  ]);
  const koreksi = merged.find((e) => e.term === "Besar kepala");
  assert.equal(koreksi?.definition, "Definisi koreksi admin.");
  assert.equal(koreksi?.source, "admin");
  assert.ok(merged.some((e) => e.term === "Ungkapan Baru Admin"));
  assert.ok(!merged.some((e) => e.term === "Dialog Tag"));
  assert.equal(merged.length, UNGKAPAN_LOKAL.length + 1);
});
