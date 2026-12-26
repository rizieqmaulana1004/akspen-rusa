// Test Area H: tools tambahan bahasa + kepenulisan/sastra.
// Jalankan: node --test lib/areaH.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  AREA_H_SLUGS,
  CLIFF_PATTERNS,
  DIALOG_TAGS,
  ENGLISH_SET,
  SCRIPT_ENTRIES,
  SCRIPTS,
  TIMELINE,
  analyzePacing,
  analyzeVoices,
  annotationExport,
  closeReadingStats,
  extractVocabulary,
  filterCliffPatterns,
  filterDialogTags,
  filterEnglishSet,
  filterScriptEntries,
  filterTimeline,
  formatCitation,
  generatePitch,
  generateQuiz,
  parseAnnotations,
  parseAuthors,
  parseDialogue,
  quizScore,
  sentenceCase,
  sortBibliography,
  titleCase,
  transliterate,
  type CitationInput,
} from "./areaH.ts";

const root = join(import.meta.dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

test("slug area H: sepuluh, unik, persis tugas", () => {
  assert.deepEqual([...AREA_H_SLUGS], [
    "pacing-cliffhanger",
    "suara-tokoh-dialog",
    "sinopsis-pitch-query",
    "riset-sitasi-pustaka",
    "kosakata-bacaan-flashcard",
    "kuis-pemahaman-teks",
    "false-friends-phrasal-irregular",
    "alfabet-aksara-transliterasi",
    "linimasa-sastra",
    "close-reading-klasik",
  ]);
});

test("pacing: segmen, dialog, cliffhanger akhir menggantung > akhir datar", () => {
  const tegang = analyzePacing(
    `Rani menatap hujan dari jendela kamar. Surat itu masih tergeletak di meja, belum berani ia buka sejak tiga hari lalu.\n\n` +
    `"Kau harus membacanya," kata Bimo dari pintu. "Apa pun isinya."\n\n` +
    `Rani menggeleng. Tangannya gemetar. Di luar, petir menyambar dan semua lampu padam.\n\n` +
    `Lalu dari kegelapan terdengar langkah pelan mendekati pintu. Gagang pintu mulai berputar, dan suara yang sudah sepuluh tahun tidak ia dengar berbisik, "Pulanglah."`,
  );
  assert.ok(tegang.words > 40);
  assert.equal(tegang.segments.length, 4);
  assert.ok(tegang.dialoguePct > 0);
  assert.ok(tegang.cliffScore >= 40, String(tegang.cliffScore));
  assert.ok(tegang.cliffSignals.length >= 3);

  const datar = analyzePacing(
    `Pagi itu Rani bangun dan membuat teh. Ia duduk di beranda sambil membaca koran lama.\n\n` +
    `Sesudah sarapan ia menyapu halaman dan menyiram bunga. Hari berjalan tenang seperti biasanya.\n\n` +
    `Malamnya ia tidur lebih awal. Besok ia akan melakukan hal yang sama lagi.`,
  );
  assert.ok(datar.cliffScore < tegang.cliffScore);
  assert.ok(datar.notes.length > 0);

  assert.equal(CLIFF_PATTERNS.length, 12);
  assert.ok(filterCliffPatterns("pintu", "").length >= 1);
  assert.ok(filterCliffPatterns("", "Bahaya").every((p) => p.type === "Bahaya"));
});

test("suara tokoh: parse format, ragam, kata khas, dialog tag dataset", () => {
  const lines = parseDialogue(
    `Rani: "Aku nggak mau pergi, dong."\n"Kau yakin?" tanya Bimo.\nBimo berkata, "Saya mohon Anda mempertimbangkannya."`,
  );
  assert.equal(lines.length, 3);
  assert.equal(lines[0].speaker, "Rani");
  assert.equal(lines[1].speaker, "Bimo");
  assert.equal(lines[1].tag, "tanya");

  const result = analyzeVoices(
    `Rani: "Aku nggak mau pergi, dong. Nggak mau. Titik."\n` +
    `Bimo: "Saya mohon Anda mempertimbangkan kembali keputusan ini dengan tenang."\n` +
    `Rani: "Ya udah, terserah. Aku nggak mau dengar lagi."\n` +
    `"Baik, saya yang akan menanggung akibatnya," tegas Bimo.\n` +
    `"Jangan bilang siapa-siapa ya," bisik Rani.`,
  );
  assert.equal(result.totalLines, 5);
  const rani = result.profiles.find((p) => p.speaker === "Rani");
  const bimo = result.profiles.find((p) => p.speaker === "Bimo");
  assert.ok(rani && bimo);
  assert.match(rani.register, /santai/);
  assert.match(bimo.register, /formal/);
  assert.ok(rani.catchphrases.some((c) => c.includes("nggak mau")));
  assert.ok(rani.tags.includes("bisik"));

  assert.equal(DIALOG_TAGS.length, 40);
  assert.ok(filterDialogTags("bisik", "").length >= 1);
  assert.ok(filterDialogTags("", "Marah").every((t) => t.emotion === "Marah"));
  for (const tag of DIALOG_TAGS) assert.ok(tag.when && tag.example, tag.tag);
});

test("sinopsis/pitch/query: generator lokal lengkap + checklist", () => {
  const result = generatePitch({
    title: "Surat Terakhir di Dermaga",
    genre: "drama keluarga",
    protagonist: "Rani, guru muda yang takut laut",
    desire: "menemukan ayahnya yang hilang di laut",
    obstacle: "keluarganya menyembunyikan kebenaran bertahun-tahun",
    stakes: "ia kehilangan satu-satunya keluarga yang tersisa",
    setting: "kota pelabuhan kecil",
    twist: "surat-surat itu ditulis ibunya sendiri",
    wordCount: "sekitar 65.000",
    authorName: "Penulis Contoh",
    target: "Redaksi Penerbit Contoh",
    comparable: "novel keluarga berlatar pesisir",
  });
  assert.match(result.logline, /Rani/);
  assert.match(result.logline, /kehilangan/);
  assert.ok(result.synopsisShort.split(/\s+/).length >= 40);
  assert.match(result.synopsisLong, /Babak 1/);
  assert.match(result.synopsisLong, /Babak 3/);
  assert.match(result.pitch30, /65\.000/);
  assert.match(result.queryId, /Kepada Yth\. Redaksi Penerbit Contoh/);
  assert.match(result.queryEn, /Dear Redaksi Penerbit Contoh/);
  assert.ok(result.checklist.every((c) => c.ok));

  const kosong = generatePitch({
    title: "", genre: "", protagonist: "", desire: "", obstacle: "",
    stakes: "", setting: "", twist: "", wordCount: "", authorName: "",
    target: "", comparable: "",
  });
  assert.ok(kosong.checklist.some((c) => !c.ok));
  assert.ok(kosong.logline.length > 10);
});

const jurnal: CitationInput = {
  type: "jurnal",
  authors: "Pratama, Rani Ayu\nWijaya, Bimo",
  year: "2024",
  title: "Membaca Puisi di Kelas Bahasa",
  source: "Jurnal Sastra dan Bahasa",
  publisher: "", city: "", editor: "",
  volume: "12", issue: "2", pages: "101-118",
  edition: "", identifier: "10.1234/jsb.2024.12", accessed: "",
};

test("sitasi jurnal: APA/MLA/Chicago AD+NB + dalam teks", () => {
  const r = formatCitation(jurnal);
  assert.equal(
    r.apa,
    "Pratama, R. A., & Wijaya, B. (2024). Membaca puisi di kelas bahasa. Jurnal Sastra dan Bahasa, 12(2), 101-118. doi: 10.1234/jsb.2024.12.",
  );
  assert.match(r.mla, /Pratama, Rani Ayu, and Bimo Wijaya\. "Membaca Puisi di Kelas Bahasa\." Jurnal Sastra dan Bahasa, vol\. 12, no\. 2, 2024, pp\. 101-118\./);
  assert.match(r.chicagoAd, /2024\. "Membaca Puisi di Kelas Bahasa\." Jurnal Sastra dan Bahasa 12 \(2\): 101-118\./);
  assert.match(r.chicagoNb, /"Membaca Puisi di Kelas Bahasa\." Jurnal Sastra dan Bahasa 12 no\. 2 \(2024\): 101-118\./);
  assert.equal(r.inText.apa, "(Pratama & Wijaya, 2024)");
  assert.equal(r.inText.mla, "(Pratama and Wijaya 101)");
  assert.equal(r.notes.length, 0);
});

test("sitasi buku/bab/situs/skripsi + parse penulis + urut pustaka", () => {
  const buku = formatCitation({
    ...jurnal, type: "buku", authors: "Siregar, Merari",
    year: "1920", title: "Azab dan Sengsara", source: "",
    publisher: "Balai Pustaka", city: "Jakarta",
    volume: "", issue: "", pages: "", identifier: "",
  });
  assert.match(buku.apa, /Siregar, M\. \(1920\)\. Azab dan sengsara\. Balai Pustaka\./);
  assert.match(buku.chicagoAd, /Jakarta: Balai Pustaka\./);
  assert.match(buku.chicagoNb, /Jakarta: Balai Pustaka, 1920\./);

  const bab = formatCitation({
    ...jurnal, type: "bab-buku", authors: "Utami, Ayu",
    title: "Bahasa dan Tubuh", source: "Kumpulan Esai Sastra",
    editor: "Rani Pratama", publisher: "Penerbit Contoh",
    city: "Yogyakarta", pages: "45-60", identifier: "",
  });
  assert.match(bab.apa, /Dalam Rani Pratama \(Ed\.\), Kumpulan esai sastra \(hlm\. 45-60\)/);
  assert.match(bab.mla, /edited by Rani Pratama/);

  const situs = formatCitation({
    ...jurnal, type: "situs", authors: "Pratama, Rani",
    title: "Panduan Membaca Puisi", source: "Situs Belajar Bahasa",
    identifier: "contoh.situs/panduan", accessed: "27 Desember 2026",
    volume: "", issue: "", pages: "",
  });
  assert.match(situs.mla, /Diakses 27 Desember 2026/);
  assert.ok(!situs.apa.includes("http"));

  const skripsi = formatCitation({
    ...jurnal, type: "skripsi", authors: "Wijaya, Bimo",
    title: "Diksi dalam Puisi Chairil Anwar", source: "Universitas Contoh",
    identifier: "", volume: "", issue: "", pages: "",
  });
  assert.match(skripsi.apa, /\[Skripsi, Universitas Contoh\]/);

  assert.deepEqual(parseAuthors("Rani Ayu Pratama"), [
    { last: "Pratama", first: "Rani Ayu" },
  ]);
  assert.equal(sentenceCase("Membaca Puisi: Sebuah Kajian"), "Membaca puisi: Sebuah kajian");
  assert.equal(titleCase("membaca puisi di kelas"), "Membaca Puisi di Kelas");
  assert.deepEqual(sortBibliography(["Wijaya, B.", "Pratama, R."]), [
    "Pratama, R.",
    "Wijaya, B.",
  ]);
});

test("kosakata bacaan: ekstrak, skor, konteks, tanpa stopword", () => {
  const rows = extractVocabulary(
    "Senja turun perlahan di tepi danau yang tenang. Rani menatap senja sambil memegang surat lama dari ibunya. Angin perlahan menggerakkan daun-daun kering di halaman rumah itu.",
    "id",
  );
  assert.ok(rows.length >= 5);
  assert.ok(rows.every((r) => r.word.length >= 4));
  assert.ok(!rows.some((r) => ["yang", "dari", "sambil"].includes(r.word)));
  const senja = rows.find((r) => r.word === "senja");
  assert.equal(senja?.count, 2);
  assert.match(senja?.context ?? "", /Senja/);
  assert.ok(rows[0].score >= rows[rows.length - 1].score);

  const en = extractVocabulary(
    "The old library stood beside the quiet river. Every morning the librarian opened the heavy wooden door and welcomed young readers.",
    "en",
  );
  assert.ok(en.some((r) => r.word === "library"));
  assert.ok(!en.some((r) => r.word === "the"));
});

test("kuis pemahaman: soal valid, kunci benar, skor", () => {
  const text =
    "Rani tinggal di desa kecil dekat sungai yang jernih. " +
    "Setiap pagi Rani berjalan ke sekolah bersama Bimo. " +
    "Hujan turun deras sehingga jalan menjadi licin dan berbahaya. " +
    "Bimo membawa payung biru besar untuk mereka berdua. " +
    "Pada tahun 2020 perpustakaan desa itu dibuka untuk umum. " +
    "Rani membaca buku cerita yang menarik setiap sore di perpustakaan. " +
    "Guru mereka memuji Rani karena rajin membaca setiap hari.";
  const quiz = generateQuiz(text, 8);
  assert.ok(quiz.length >= 5, String(quiz.length));
  for (const q of quiz) {
    assert.ok(q.options.length >= 2, q.id);
    assert.ok(q.answerIndex >= 0 && q.answerIndex < q.options.length, q.id);
    assert.equal(new Set(q.options).size, q.options.length, q.id);
    assert.ok(q.explanation.length > 5, q.id);
  }
  // Deterministik: teks sama, soal sama.
  assert.deepEqual(generateQuiz(text, 8), quiz);
  const perfect = quizScore(quiz, quiz.map((q) => q.answerIndex));
  assert.equal(perfect.pct, 100);
  const blank = quizScore(quiz, quiz.map(() => null));
  assert.equal(blank.correct, 0);
  assert.deepEqual(generateQuiz("Terlalu pendek.", 8), []);
});

test("dataset Inggris: false friends/phrasal/irregular lengkap dan bisa difilter", () => {
  const kinds = new Set(ENGLISH_SET.map((e) => e.kind));
  assert.deepEqual([...kinds].sort(), [
    "False Friends",
    "Irregular Verbs",
    "Phrasal Verbs",
  ]);
  for (const kind of kinds) {
    assert.ok(ENGLISH_SET.filter((e) => e.kind === kind).length >= 30, kind);
  }
  const ids = new Set(ENGLISH_SET.map((e) => e.id));
  assert.equal(ids.size, ENGLISH_SET.length);
  for (const entry of ENGLISH_SET) {
    assert.ok(entry.head && entry.meaning && entry.trap, entry.id);
    assert.ok(entry.example && entry.exampleId, entry.id);
    assert.ok(["A2", "B1", "B2"].includes(entry.level), entry.id);
  }
  const actually = filterEnglishSet("actually", "", "", "az");
  assert.equal(actually[0]?.head, "actually");
  assert.match(actually[0]?.meaning ?? "", /sebenarnya/);
  const irregular = filterEnglishSet("", "Irregular Verbs", "", "az");
  assert.ok(irregular.every((e) => e.forms.includes("–")));
  const write = irregular.find((e) => e.head === "write");
  assert.equal(write?.forms, "write – wrote – written");
  assert.ok(filterEnglishSet("", "", "A2", "level").every((e) => e.level === "A2"));
});

test("aksara: sepuluh subset, hitungan huruf dasar, transliterasi dua arah", () => {
  assert.equal(SCRIPTS.length, 10);
  const count = (script: string) =>
    SCRIPT_ENTRIES.filter((e) => e.script === script).length;
  assert.equal(count("Kiril"), 33);
  assert.equal(count("Yunani"), 24);
  assert.equal(count("Arab"), 30);
  assert.equal(count("Ibrani"), 22);
  assert.equal(count("Hiragana"), 46);
  assert.equal(count("Katakana"), 46);
  assert.equal(count("Aksara Jawa"), 20);
  assert.ok(count("Latin Berdiakritik") >= 30);
  assert.ok(count("Devanagari") >= 40);
  assert.ok(filterScriptEntries("alpha", "Yunani").length >= 1);
  assert.ok(filterScriptEntries("", "Kiril").every((e) => e.script === "Kiril"));

  assert.equal(transliterate("книга", "ke-latin"), "kniga");
  assert.equal(transliterate("κόσμος", "ke-latin"), "kosmos");
  assert.equal(transliterate("こんにちは", "ke-latin"), "konnichiha");
  assert.equal(transliterate("한국어", "ke-latin"), "hangukeo");
  assert.equal(transliterate("café", "ke-latin"), "cafe");
  assert.equal(transliterate("privet", "latin-ke-kiril"), "привет");
  assert.equal(transliterate("arigatou", "latin-ke-hiragana"), "ありがとう");
  assert.equal(transliterate("koohii", "latin-ke-katakana"), "コオヒイ");
});

test("linimasa sastra: Indonesia+dunia, kronologis, filter", () => {
  assert.ok(TIMELINE.length >= 36);
  assert.ok(TIMELINE.some((t) => t.region === "Indonesia"));
  assert.ok(TIMELINE.some((t) => t.region === "Dunia"));
  const chrono = filterTimeline("", "", "", "kronologis");
  for (let i = 1; i < chrono.length; i++) {
    assert.ok(chrono[i].year >= chrono[i - 1].year);
  }
  assert.ok(filterTimeline("Chairil", "Indonesia", "", "kronologis").length >= 2);
  assert.ok(filterTimeline("", "Dunia", "Karya", "az").every(
    (t) => t.region === "Dunia" && t.type === "Karya",
  ));
  for (const entry of TIMELINE) {
    assert.ok(entry.title && entry.figure && entry.note.length > 20, entry.title);
    assert.ok(entry.yearLabel, entry.title);
  }
});

test("close reading: statistik, ekspor anotasi, parse aman", () => {
  const stats = closeReadingStats(
    "Aku ini binatang jalang, dari kumpulannya terbuang. Biar peluru menembus kulitku, aku tetap meradang menerjang. Luka dan bisa kubawa berlari, berlari hingga hilang pedih peri.",
  );
  assert.equal(stats.sentences, 3);
  assert.ok(stats.repeatedWords.some((w) => w.word === "berlari"));
  assert.ok(stats.avgSentenceWords > 5);

  const exported = annotationExport("Aku", "Chairil Anwar", [
    {
      id: "1", workId: "aku-chairil", sentenceIndex: 0,
      quote: "Aku ini binatang jalang", kind: "Majas",
      note: "Metafora diri sebagai binatang liar.",
      createdAt: "2026-12-27T00:00:00.000Z",
    },
  ]);
  assert.match(exported, /Catatan Close Reading: Aku — Chairil Anwar/);
  assert.match(exported, /\[Majas\]/);

  assert.deepEqual(parseAnnotations(null), []);
  assert.deepEqual(parseAnnotations("bukan json"), []);
  assert.equal(parseAnnotations(JSON.stringify([{ id: "x" }])).length, 0);
});

test("permukaan komponen: 10 export + map slug, pola existing, tanpa link keluar", () => {
  const component = read("components/AreaHTools.tsx");
  const lib = read("lib/areaH.ts");
  for (const name of [
    "PacingCliffhangerSection",
    "SuaraTokohDialogSection",
    "SinopsisPitchQuerySection",
    "RisetSitasiPustakaSection",
    "KosakataBacaanFlashcardSection",
    "KuisPemahamanTeksSection",
    "FalseFriendsPhrasalIrregularSection",
    "AlfabetAksaraTransliterasiSection",
    "LinimasaSastraSection",
    "CloseReadingKlasikSection",
    "AREA_H_TOOL_COMPONENTS",
  ]) {
    assert.ok(component.includes(`export function ${name}`) || component.includes(`export const ${name}`), name);
  }
  for (const slug of AREA_H_SLUGS) {
    assert.ok(component.includes(`"${slug}"`), slug);
  }
  // Pola existing dipakai ulang, bukan panel/registry.
  for (const marker of [
    "SaveToFlashcardButton",
    "DictionaryPopup",
    "ToolFilterBar",
    "AnalysisModePicker",
    "AiResultPopup",
    "runAkspenAiTool",
    "createAnalysisRequest",
    "sendAkspenAiChat",
  ]) {
    assert.ok(component.includes(marker), marker);
  }
  // Tanpa link/embed keluar dan tanpa fitur suara di UI member.
  for (const source of [component, lib]) {
    assert.ok(!/https?:\/\//.test(source));
    assert.ok(!/<iframe|<audio|<embed/.test(source));
    assert.ok(!/speechSynthesis|SpeechRecognition/.test(source));
  }
  assert.ok(!component.includes("href="));
  // Tidak menyentuh file integrasi area lain.
  assert.ok(!component.includes('from "@/lib/toolsList"'));
  assert.ok(!component.includes('from "@/components/ToolsRegistry"'));
  assert.ok(!component.includes('from "@/components/AdminToolsAi"'));
});
