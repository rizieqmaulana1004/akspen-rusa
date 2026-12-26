// Tools Kepenulisan tahap 1: hitungan lokal + pemetaan
// AI/admin + permukaan komponen (tanpa file integrasi parent).
// Run: node --test lib/kepenulisan.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  KEPENULISAN_TOOLS,
  blurbCheck,
  characterConsistency,
  composeToolText,
  highlightShared,
  highlightWords,
  kepenulisanTool,
  outlineCheck,
  plotHoleSignals,
  povCheck,
  revisionNoteBody,
  showDontTell,
  stripChapterMarkup,
  textSimilarity,
  toolRequestTitle,
} from "./kepenulisanCore.ts";

const root = join(import.meta.dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

test("kemiripan: shingle/Jaccard + frasa sama + sorotan", () => {
  const a = "Rani menatap hujan di jendela kamar sambil memegang surat lama itu erat.";
  const b = "Bimo menatap hujan di jendela kamar sambil memegang surat lama itu erat sekali.";
  const r = textSimilarity(a, b);
  assert.ok(r.sharedShingles > 0);
  assert.ok(r.jaccardPct > 30 && r.jaccardPct < 100);
  assert.ok(r.containmentPct > r.jaccardPct);
  assert.ok(r.phrases[0].phrase.includes("menatap hujan di jendela kamar"));
  const seg = highlightShared(a, r.phrases);
  assert.ok(seg.some((s) => s.hit && s.text.includes("menatap hujan")));
  const beda = textSimilarity(a, "Kucing oren tidur di atas genteng rumah tetangga sebelah.");
  assert.equal(beda.sharedShingles, 0);
  assert.equal(beda.jaccardPct, 0);
  const sama = textSimilarity(a, a);
  assert.equal(sama.jaccardPct, 100);
  assert.equal(sama.containmentPct, 100);
});

test("konsistensi: sebutan, umur tabrakan, timeline", () => {
  const text =
    "Pagi itu Rani yang berusia 17 tahun berangkat ke sekolah bersama Bimo. " +
    "Kata Rani, ia tidak takut. Malamnya, Rani berusia 19 tahun menurut " +
    "catatan lama, dan Bimo menatapnya heran. Besok mereka pulang.";
  const r = characterConsistency(text, ["Rani", "Bimo", "Sinta"]);
  const rani = r.characters.find((c) => c.name === "Rani");
  assert.ok(rani && rani.mentions >= 3);
  assert.deepEqual(rani.ages, [17, 19]);
  assert.ok(rani.dialogueTags >= 1);
  assert.ok(r.findings.some((f) => f.includes("Umur Rani")));
  assert.ok(r.findings.some((f) => f.includes('"Sinta" tidak ditemukan')));
  assert.ok(r.timeline.some((t) => t.marker.includes("pagi")));
  assert.ok(r.timeline.some((t) => t.marker.includes("besok")));
});

test("plot hole: sinyal kebetulan/mendadak/pertanyaan", () => {
  const text =
    "Kebetulan kunci itu ada di saku. Kebetulan penjaganya tidur. " +
    "Tiba-tiba pintu terbuka, mendadak lampu mati, tiba-tiba semua pergi. " +
    "Siapa yang datang? Kenapa sekarang? Apa maksudnya semua ini?";
  const r = plotHoleSignals(text);
  assert.equal(r.coincidence, 2);
  assert.ok(r.sudden >= 3);
  assert.equal(r.openQuestions, 3);
  assert.ok(r.findings.length >= 3);
});

test("show don't tell: telling, kata lemah, pasif, ritme, keterbacaan", () => {
  const text =
    "Rani merasa marah dan sangat kecewa. Surat itu diambil oleh Bimo " +
    "lalu dibaca perlahan. Ia benar-benar agak gugup. Pintu dibuka. " +
    "Hujan turun. Rani menatap jendela kamar yang basah oleh air hujan " +
    "sambil memikirkan semua kejadian aneh yang terjadi sejak pagi tadi " +
    "di sekolah bersama teman-temannya yang lain tanpa henti sama sekali.";
  const r = showDontTell(text);
  assert.ok(r.tellingTotal >= 3);
  assert.ok(r.weakTotal >= 3);
  assert.ok(r.passiveTotal >= 3);
  assert.ok(r.avgSentenceWords > 0);
  assert.ok(r.readabilityLabel.length > 0);
  assert.ok(r.rhythmLabel.length > 0);
  const seg = highlightWords(text, ["sangat", "diambil"]);
  assert.ok(seg.some((s) => s.hit && s.text === "sangat"));
});

test("pov: dominan orang pertama + lompat kepala", () => {
  const text =
    "Aku menatap hujan. Aku tahu aku harus pergi, tapi aku ragu. " +
    "Dalam hati Rani, ia merasa takut. Aku tetap diam saja di sini.";
  const r = povCheck(text);
  assert.ok(r.dominant.includes("pertama"));
  assert.ok(r.firstPerson >= 4);
  assert.ok(r.findings.some((f) => f.includes("isi kepala")));
});

test("blurb + outline: cek lokal berskor", () => {
  const b = blurbCheck({
    judul: "Surat Terakhir Rani",
    logline: "Rani harus memilih antara rahasia keluarga dan cinta pertamanya sebelum surat itu dibaca semua orang.",
    blurb: "Rani menemukan surat lama di kamar neneknya. Surat itu menyebut nama yang tidak pernah ia dengar. " +
      "Bersama Bimo, ia menelusuri jejak keluarga yang sengaja disembunyikan bertahun-tahun. " +
      "Tetapi semakin dekat ia pada kebenaran, semakin besar harga yang harus dibayar. " +
      "Satu pilihan bisa menghancurkan keluarganya, pilihan lain menghancurkan dirinya sendiri selamanya. " +
      "Waktu mereka hanya tujuh hari sebelum surat itu jatuh ke tangan orang yang salah.",
    hook: "Surat itu tidak seharusnya ada.",
  });
  assert.ok(b.score >= 80, `skor blurb ${b.score}`);
  assert.ok(b.blurbWords >= 50);
  const kosong = blurbCheck({ judul: "", logline: "", blurb: "", hook: "" });
  assert.ok(kosong.score < 50);

  const o = outlineCheck({
    premis: "Rani mencari surat rahasia keluarga sebelum dibaca semua orang di kampung.",
    tokoh: "Rani", keinginan: "Menemukan surat", luka: "Takut ditinggal",
    akhir: "Berani jujur",
    outline: "Pembuka: Rani di kamar nenek\nPemicu: surat ditemukan\nKlimaks: surat dibaca di depan keluarga\nResolusi: keluarga berdamai",
  });
  assert.equal(o.beatCount, 4);
  assert.ok(o.checks.some((c) => c.label.includes("Titik tengah") && !c.ok));
  assert.ok(o.score > 50);
});

test("pemetaan tool: slug, kind AI, antrean admin, judul, catatan", () => {
  assert.equal(KEPENULISAN_TOOLS.length, 7);
  const slugs = KEPENULISAN_TOOLS.map((t) => t.slug);
  assert.deepEqual(slugs, [
    "cek-kemiripan", "konsistensi-tokoh", "plot-hole", "show-dont-tell",
    "cek-pov", "judul-blurb", "outline-beat",
  ]);
  assert.equal(kepenulisanTool("kemiripan").adminKind, null);
  assert.equal(kepenulisanTool("showtell").adminKind, "narasi");
  assert.equal(kepenulisanTool("plothole").adminKind, "bab");
  const title = toolRequestTitle(
    kepenulisanTool("plothole"), "Surat Rani", "Bab 3",
  );
  assert.ok(title.startsWith("Cek Plot Hole — Bab 3"));
  const composed = composeToolText(
    kepenulisanTool("pov"), [{ label: "Teks", text: "Aku pergi." }],
    "POV dominan orang pertama.",
  );
  assert.ok(composed.includes("[Hitungan lokal Cek POV]"));
  const note = revisionNoteBody({
    toolName: "Cek POV", chapterTitle: "Bab 3",
    localSummary: "Dominan aku.", aiReply: "Skor: 80/100",
    dateLabel: "27 Desember 2026",
  });
  assert.ok(note.includes("## Cek POV"));
  assert.ok(note.includes("Diagnosis AI:"));
  assert.equal(
    stripChapterMarkup("**Rani** pergi.\n\n[[bible:x|Bimo]] datang."),
    "Rani pergi.\n\nBimo datang.",
  );
});

test("permukaan: komponen ekspor 7 section + picker + simpan catatan", () => {
  const comp = read("components/KepenulisanTools.tsx");
  for (const name of [
    "KemiripanTeksSection", "KonsistensiTokohSection", "PlotHoleSection",
    "ShowDontTellSection", "CekPovSection", "JudulBlurbSection",
    "OutlineBeatSection", "StudioKepenulisanButton",
  ]) {
    assert.ok(comp.includes(`export function ${name}`), name);
  }
  assert.ok(comp.includes("fetchMyNovels"));
  assert.ok(comp.includes("fetchStudioChapter"));
  assert.ok(comp.includes("saveRevisionNote"));
  assert.ok(comp.includes("AiResultPopup"));
  assert.ok(comp.includes("AnalysisModePicker"));
  const lib = read("lib/kepenulisan.ts");
  assert.ok(lib.includes('kind: "notes"'));
  assert.ok(!lib.includes("patchChapter"));
  // Batas arsitektur: naskah hanya ke backend utama existing,
  // tidak ada panggilan panel/dataset/eksternal dari area ini.
  for (const src of [comp, lib, read("lib/kepenulisanCore.ts")]) {
    assert.ok(!/(?<![A-Za-z])fetch\(|https?:\/\//.test(src),
      "tanpa fetch/URL eksternal");
  }
  assert.ok(comp.includes("naskah member tidak dikirim ke"));
  assert.ok(read("lib/kepenulisanCore.ts")
    .includes("Naskah member TIDAK pernah dikirim ke panel"));
  const ai = read("lib/akspenAi.ts");
  for (const kind of [
    "kemiripan", "konsistensi", "plothole", "showtell", "pov",
    "blurb", "outline",
  ]) {
    assert.ok(ai.includes(`"${kind}"`), kind);
  }
});
