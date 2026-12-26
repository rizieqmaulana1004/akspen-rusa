// Test Area G: etimologi, contoh kalimat, kolokasi/frekuensi,
// konkordansi + perpustakaan klasik, gaya penulis, bank kutipan.
// Jalankan: node --test lib/areaG.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  AREA_G_SLUGS,
  AUTHOR_STYLES,
  CONTOH_KALIMAT,
  ETIMOLOGI,
  KLASIK,
  KOLOKASI,
  KUTIPAN,
  analyzeStyle,
  concordance,
  filterAuthorStyles,
  filterContoh,
  filterEtimologi,
  filterKlasik,
  filterKolokasi,
  filterKutipan,
  kolokasiFrequency,
  kutipanAttribution,
  localCorpusSentences,
  wordFrequency,
} from "./areaG.ts";

const root = new URL("..", import.meta.url).pathname;
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

// Life+70 pada 2026: penulis wafat <= 1954 aman; anonim lama
// (null) atau kuno (tahun negatif) juga domain publik.
function assertPublicDomain(deathYear: number | null, label: string) {
  assert.ok(
    deathYear === null || deathYear <= 1954,
    `${label}: wafat ${deathYear} belum life+70`,
  );
}

test("slug Area G lengkap dan unik", () => {
  assert.deepEqual([...AREA_G_SLUGS], [
    "etimologi-keluarga-kata",
    "contoh-kalimat",
    "kolokasi-frekuensi",
    "konkordansi-klasik",
    "perpustakaan-klasik",
    "gaya-penulis-klasik",
    "bank-kutipan",
  ]);
});

test("dataset subset cukup besar dan field wajib terisi", () => {
  assert.ok(ETIMOLOGI.length >= 40, `etimologi ${ETIMOLOGI.length}`);
  assert.ok(CONTOH_KALIMAT.length >= 30, `contoh ${CONTOH_KALIMAT.length}`);
  assert.ok(KOLOKASI.length >= 30, `kolokasi ${KOLOKASI.length}`);
  assert.ok(KLASIK.length >= 20, `klasik ${KLASIK.length}`);
  assert.ok(KUTIPAN.length >= 50, `kutipan ${KUTIPAN.length}`);
  assert.ok(AUTHOR_STYLES.length >= 10, `gaya ${AUTHOR_STYLES.length}`);

  const words = new Set(ETIMOLOGI.map((e) => e.word));
  assert.equal(words.size, ETIMOLOGI.length, "kata etimologi unik");
  for (const e of ETIMOLOGI) {
    assert.ok(e.origin && e.rootForm && e.meaning && e.journey, e.word);
    assert.ok(e.family.length >= 2, e.word);
  }
  for (const c of CONTOH_KALIMAT) {
    assert.ok(c.head && c.note, c.head);
    assert.ok(c.sentences.length >= 2, c.head);
  }
  for (const k of KOLOKASI) {
    assert.ok(k.meaning && k.avoid, k.phrase);
    assert.ok(k.examples.length >= 2, k.phrase);
    // Tiap contoh wajib memuat frasanya agar frekuensi jujur.
    for (const ex of k.examples) {
      assert.ok(
        ex.toLowerCase().includes(k.phrase.toLowerCase()) ||
          ex.toLowerCase().includes(k.phrase.split("-")[0].toLowerCase()),
        `${k.phrase} tidak ada di contoh: ${ex}`,
      );
    }
  }
});

test("klasik + kutipan hanya domain publik life+70, atribusi teks", () => {
  const ids = new Set(KLASIK.map((w) => w.id));
  assert.equal(ids.size, KLASIK.length, "id karya unik");
  for (const w of KLASIK) {
    assertPublicDomain(w.deathYear, w.title);
    assert.ok(w.title && w.author && w.synopsis && w.excerpt, w.id);
    assert.ok(w.lines.length >= 1, w.id);
    assert.match(w.attribution, /Domain publik/, w.id);
    assert.ok(!/https?:\/\//.test(w.attribution), w.id);
    // Cuplikan pendek saja, bukan bab utuh karya panjang.
    assert.ok(w.excerpt.length <= 420, `${w.id}: cuplikan ${w.excerpt.length}`);
  }
  for (const q of KUTIPAN) {
    assertPublicDomain(q.deathYear, `${q.author}: ${q.text.slice(0, 30)}`);
    assert.ok(q.text && q.author && q.theme && q.source, q.text);
    assert.ok(!/https?:\/\//.test(kutipanAttribution(q)), q.text);
    if (q.translated) {
      assert.match(kutipanAttribution(q), /Terjemahan bebas AKSPEN/);
    }
  }
  // Karya yang belum PD tidak boleh menyusup.
  const allText = JSON.stringify([KLASIK, KUTIPAN]);
  for (const banned of ["Sitti Nurbaya", "Marah Rusli", "Abdul Muis", "Kennedy"]) {
    assert.ok(!allText.includes(banned), banned);
  }
});

test("filter/search/sort semua dataset jalan", () => {
  assert.equal(filterEtimologi("bahasa", "", "az")[0]?.word, "bahasa");
  assert.ok(filterEtimologi("", "Arab", "az").every((e) => e.origin === "Arab"));
  assert.ok(filterEtimologi("", "", "keluarga")[0].family.length >= 5);
  assert.ok(filterContoh("meskipun", "", "az").length >= 1);
  assert.ok(
    filterContoh("", "Imbuhan", "kategori").every((c) => c.category === "Imbuhan"),
  );
  assert.ok(filterKolokasi("keputusan", "", "az").length >= 1);
  assert.ok(filterKlasik("hamlet", "", "az").length >= 1);
  assert.ok(filterKlasik("", "Puisi", "tahun").every((w) => w.genre === "Puisi"));
  assert.ok(filterKutipan("cahaya", "", "penulis").length >= 1);
  assert.ok(filterKutipan("", "Harapan", "tema").every((q) => q.theme === "Harapan"));
  assert.ok(filterAuthorStyles("chairil", "az").length >= 1);
  const bySentence = filterAuthorStyles("", "kalimat");
  assert.ok(
    bySentence[0].stats.avgSentenceWords >=
      bySentence[bySentence.length - 1].stats.avgSentenceWords,
  );
});

test("frekuensi kolokasi + kata dihitung dari subset korpus lokal", () => {
  assert.ok(localCorpusSentences().length >= 200);
  const freq = kolokasiFrequency();
  assert.equal(freq.length, KOLOKASI.length);
  for (const row of freq) {
    assert.ok(row.count >= 1, `${row.phrase}: count ${row.count}`);
    assert.ok(row.relative >= 1 && row.relative <= 100, row.phrase);
  }
  assert.equal(Math.max(...freq.map((r) => r.relative)), 100);
  const sorted = filterKolokasi("", "", "frekuensi");
  assert.ok(sorted[0].count >= sorted[sorted.length - 1].count);

  const words = wordFrequency(24);
  assert.equal(words.length, 24);
  assert.ok(words[0].count >= words[23].count);
  assert.equal(words[0].relative, 100);
  assert.ok(!words.some((w) => w.word === "yang"), "stopword disisihkan");
});

test("konkordansi KWIC menemukan kata dengan konteks", () => {
  const hits = concordance("hati", "", "karya");
  assert.ok(hits.length >= 2, `hits ${hits.length}`);
  for (const h of hits) {
    assert.equal(h.match.toLowerCase(), "hati");
    assert.ok(h.title && h.author && h.line.includes(h.match));
  }
  assert.deepEqual(concordance("", "", "karya"), []);
  assert.deepEqual(concordance("xyzzytidakada", "", "karya"), []);
  const byAuthor = concordance("hidup", "Chairil Anwar", "penulis");
  assert.ok(byAuthor.every((h) => h.author === "Chairil Anwar"));
});

test("analisis gaya: hitungan kalimat/kata/dialog benar", () => {
  const stats = analyzeStyle(
    '"Aku pulang sekarang," kata Rani. Ia menatap laut yang sunyi. Apakah kapal itu akan kembali? Tidak ada yang tahu!',
  );
  assert.equal(stats.sentences, 4);
  assert.ok(stats.words >= 18);
  assert.ok(stats.avgSentenceWords > 0);
  assert.ok(stats.dialoguePct > 0, "dialog terdeteksi");
  assert.equal(stats.questions, 1);
  assert.equal(stats.exclamations, 1);
  assert.ok(stats.uniqueRatio > 0 && stats.uniqueRatio <= 1);
  assert.ok(stats.topWords.length >= 1);

  const empty = analyzeStyle("");
  assert.equal(empty.words, 0);
  assert.equal(empty.avgSentenceWords, 0);

  for (const a of AUTHOR_STYLES) {
    assert.ok(a.stats.words >= 20, a.author);
    assert.ok(a.sample.length > 0, a.author);
  }
});

test("tanpa budaya, audio/TTS, link/embed keluar di UI member", () => {
  const lib = read("lib/areaG.ts");
  const ui = read("components/AreaGTools.tsx");
  for (const [name, src] of [["lib", lib], ["ui", ui]] as const) {
    assert.ok(!/https?:\/\//.test(src), `${name}: tidak boleh ada URL`);
    assert.ok(!/<iframe|<audio|<video|speechSynthesis|Audio\(/.test(src), name);
    assert.ok(!/href=/.test(src), `${name}: tidak boleh ada link keluar`);
  }
  // Export komponen per slug untuk wiring parent.
  for (const name of [
    "EtimologiKeluargaKataSection",
    "ContohKalimatSection",
    "KolokasiFrekuensiSection",
    "KonkordansiKlasikSection",
    "PerpustakaanKlasikSection",
    "GayaPenulisKlasikSection",
    "BankKutipanSection",
    "AREA_G_TOOL_COMPONENTS",
  ]) {
    assert.ok(ui.includes(`export function ${name}`) || ui.includes(`export const ${name}`), name);
  }
  for (const slug of AREA_G_SLUGS) {
    assert.ok(ui.includes(`"${slug}"`), slug);
  }
  // Popup frosted 70% blur lewat DictionaryPopup + filter seragam.
  assert.ok(ui.includes("DictionaryPopup"));
  assert.ok(ui.includes("CategoryFilter"));
});
