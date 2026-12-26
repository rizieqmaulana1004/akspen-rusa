// Logika lokal Tools Bahasa Indonesia + Sastra (tahap 1):
// analisis imbuhan, struktur kalimat SPOK, puisi (suku kata,
// rima, pantun, haiku), dan dataset idiom/peribahasa/majas.
//
// Semua heuristik lokal tanpa AI/server: hasil kata dasar dan
// SPOK adalah dugaan terbaik dari kaidah umum, bukan vonis.
// UI wajib menampilkan catatan itu apa adanya.

/* ============================================================
 * 1. Tata Bahasa & Imbuhan
 * ============================================================ */

export type ImbuhanPartType =
  | "awalan"
  | "akhiran"
  | "sisipan"
  | "konfiks"
  | "kata dasar"
  | "kata ulang"
  | "klitik";

export interface ImbuhanPart {
  /** Bentuk yang tampil di kata, mis. "meng-", "-kan", "baca". */
  form: string;
  type: ImbuhanPartType;
  /** Nama kaidahnya, mis. "Awalan meN-". */
  label: string;
  /** Makna/fungsi imbuhan ini dalam bahasa Indonesia. */
  meaning: string;
}

export interface ImbuhanResult {
  word: string;
  /** Kata dasar dugaan, urut paling mungkin. */
  rootCandidates: string[];
  parts: ImbuhanPart[];
  /** Pola ringkas, mis. "meN- + kata dasar + -kan". */
  pattern: string;
  explanation: string[];
  confidence: "tinggi" | "sedang" | "rendah";
  notes: string[];
}

/** Kata dasar umum buat memvalidasi dugaan hasil pelepasan imbuhan. */
const ROOT_WORDS = new Set([
  "ajar", "ambil", "anak", "angin", "arang", "baca", "baik", "bangun", "bantu",
  "bawa", "bayar", "beli", "benar", "besar", "bicara", "buat", "buku", "bulan",
  "bunga", "cari", "cat", "cepat", "cerita", "cinta", "cuci", "dagang", "dalam",
  "dapat", "datang", "dekat", "dengar", "depan", "dua", "duduk", "ganti", "gambar",
  "gembira", "guna", "guruh", "hati", "hidup", "hujan", "hutan", "ikan", "indah",
  "ingat", "ingin", "jadi", "jalan", "jatuh", "jangan", "jauh", "jawab", "jual", "karang",
  "karya", "kata", "kecil", "kerja", "kirim", "kuat", "kumpul", "kuning", "lari",
  "lihat", "lukis", "main", "makan", "mampu", "masak", "masuk", "mata", "milik",
  "minum", "muda", "mudah", "mulai", "naik", "nama", "nasi", "nyanyi", "orang",
  "pagi", "pakai", "panas", "pandang", "panjang", "papan", "pasar", "pelan",
  "pergi", "pilih", "pukul", "pulang", "putih", "rajin", "rasa", "renang",
  "rumah", "sakit", "salah", "sapu", "sayang", "sehat", "sekolah", "senang",
  "seni", "suara", "suka", "suling", "tahan", "tahu", "taman", "tangan", "tani",
  "tari", "tawa", "teman", "temu", "tidur", "tinggi", "tua", "tulis", "tunjuk",
  "turun", "uang", "ucap", "usaha", "warna", "getar", "tunjuk", "milik",
  // Kata yang mirip berimbuhan padahal kata dasar / bentuk baku utuh.
  "memang", "mereka", "berita", "kepala", "ketika", "tetapi", "sendiri",
  "kembali", "terima", "dengan", "bukan", "akan", "kemarin", "menara",
  "berapa", "begini", "begitu", "belum", "pernah", "sekarang", "sedang",
  "seperti", "selalu", "sering", "semua", "setiap", "terus", "memang",
  "beras", "teras", "peran", "seram", "dinding", "kering", "penting",
  "kuning", "paling", "sayang", "datang", "pulang", "senang", "tenang",
]);

/** Sisipan hanya dikenali pada kata yang memang lazim, biar tidak salah potong. */
const INFIX_WORDS: Record<string, { root: string; infix: string }> = {
  gemuruh: { root: "guruh", infix: "-em-" },
  gemetar: { root: "getar", infix: "-em-" },
  telunjuk: { root: "tunjuk", infix: "-el-" },
  seruling: { root: "suling", infix: "-er-" },
  kemilau: { root: "kilau", infix: "-em-" },
  temali: { root: "tali", infix: "-em-" },
};

const AFFIX_MEANING: Record<string, string> = {
  "meN-": "Membentuk kata kerja aktif: subjek melakukan tindakan pada kata dasarnya.",
  "peN-": "Membentuk kata benda pelaku atau alat: orang/hal yang melakukan kata dasarnya.",
  "ber-": "Menyatakan melakukan kegiatan, memiliki, atau berada dalam keadaan kata dasarnya.",
  "ter-": "Menyatakan paling (superlatif), tidak sengaja, sudah dikenai tindakan, atau dapat di-.",
  "di-": "Membentuk kata kerja pasif: subjek dikenai tindakan kata dasarnya.",
  "per-": "Membuat jadi seperti kata dasarnya, atau menyatakan proses/tempat dalam konfiks per-…-an.",
  "ke-": "Menyatakan urutan (kedua, ketiga) atau bagian konfiks ke-…-an yang menyatakan keadaan/hal.",
  "se-": "Menyatakan satu, sama, atau seluruh; dalam se-…-nya menyatakan batas tertinggi yang bisa dilakukan.",
  "-kan": "Menyatakan tindakan dilakukan untuk orang lain, menyebabkan jadi, atau memindahkan sesuatu.",
  "-i": "Menyatakan tindakan mengenai tempat/orang tertentu, dilakukan berulang, atau memberi/membubuhi.",
  "-an": "Membentuk kata benda: hasil tindakan, tempat, alat, atau hal yang berhubungan dengan kata dasarnya.",
  "-nya": "Klitik penunjuk milik/hal yang sudah diketahui; dalam se-…-nya bagian dari konfiks.",
  "-ku": "Klitik milik orang pertama: milikku.",
  "-mu": "Klitik milik orang kedua: milikmu.",
  "-lah": "Partikel penegas atau pelembut perintah.",
  "-kah": "Partikel penanya.",
  "-el-": "Sisipan pembentuk kata benda/kata sifat dari kata dasarnya (terbatas, tidak produktif).",
  "-em-": "Sisipan pembentuk kata sifat/kata benda dari kata dasarnya (terbatas, tidak produktif).",
  "-er-": "Sisipan pembentuk kata benda dari kata dasarnya (terbatas, tidak produktif).",
};

/** Referensi ringkas imbuhan umum buat ditampilkan di UI. */
export const AFFIX_REFERENCE: { form: string; example: string; meaning: string }[] = [
  { form: "meN-", example: "membaca, menulis, menyapu", meaning: AFFIX_MEANING["meN-"] },
  { form: "ber-", example: "berlari, bermain, bekerja", meaning: AFFIX_MEANING["ber-"] },
  { form: "ter-", example: "terbesar, terjatuh, tertawa", meaning: AFFIX_MEANING["ter-"] },
  { form: "di-", example: "dibaca, ditulis", meaning: AFFIX_MEANING["di-"] },
  { form: "peN-", example: "penulis, pembaca, petani", meaning: AFFIX_MEANING["peN-"] },
  { form: "per-…-an", example: "pertemuan, perjalanan", meaning: "Menyatakan proses, hasil, atau tempat dari kata dasarnya." },
  { form: "ke-…-an", example: "keindahan, kebaikan", meaning: "Menyatakan keadaan atau hal yang bersifat seperti kata dasarnya." },
  { form: "peN-…-an", example: "pembangunan, penulisan", meaning: "Menyatakan proses atau hal melakukan kata dasarnya." },
  { form: "-kan", example: "bacakan, tuliskan", meaning: AFFIX_MEANING["-kan"] },
  { form: "-i", example: "datangi, tulisi", meaning: AFFIX_MEANING["-i"] },
  { form: "-an", example: "tulisan, makanan", meaning: AFFIX_MEANING["-an"] },
  { form: "se-…-nya", example: "sebaiknya, secepatnya", meaning: AFFIX_MEANING["se-"] },
];

interface PrefixHit {
  /** Bentuk tampil, mis. "meng-". */
  form: string;
  /** Nama kaidah, mis. "meN-". */
  kaidah: string;
  /** Sisa kata setelah awalan dilepas (sudah dipulihkan bunyi luluh). */
  rest: string;
  /** Penjelasan peluluhan, bila ada. */
  luluh?: string;
  score: number;
}

function prefixHits(word: string): PrefixHit[] {
  const hits: PrefixHit[] = [];
  const add = (form: string, kaidah: string, rests: string[], luluh?: string) => {
    rests.forEach((rest, idx) => {
      if (rest.length < 3) return;
      hits.push({
        form, kaidah, rest, luluh,
        score:
          (ROOT_WORDS.has(rest) ? 10 : 0) +
          // Sisa yang masih berawalan per-/ber- kemungkinan awalan
          // kedua (memperbaiki -> perbaik -> baik), bukan hasil luluh.
          (/^(per|ber)/.test(rest) ? 8 : 0) +
          Math.min(rest.length, 6) -
          idx * 2,
      });
    });
  };
  // menge-/penge- untuk kata dasar satu suku kata: mengecat -> cat.
  if (word.startsWith("menge")) add("menge-", "meN-", [word.slice(5)]);
  if (word.startsWith("penge")) add("penge-", "peN-", [word.slice(5)]);
  // meng-/peng-: k luluh di depan vokal; g/h/vokal tetap.
  if (word.startsWith("meng")) add("meng-", "meN-", ["k" + word.slice(4), word.slice(4)], "Bunyi /k/ pada kata dasar luluh setelah meng- (mengarang dari karang), atau kata dasarnya memang berawal vokal/g/h (mengambil dari ambil).");
  if (word.startsWith("peng")) add("peng-", "peN-", ["k" + word.slice(4), word.slice(4)], "Bunyi /k/ pada kata dasar luluh setelah peng-, atau kata dasarnya berawal vokal/g/h.");
  // meny-/peny-: s luluh.
  if (word.startsWith("meny")) add("meny-", "meN-", ["s" + word.slice(4), word.slice(4)], "Bunyi /s/ pada kata dasar luluh setelah meny- (menyapu dari sapu).");
  if (word.startsWith("peny")) add("peny-", "peN-", ["s" + word.slice(4), word.slice(4)], "Bunyi /s/ pada kata dasar luluh setelah peny-.");
  // mem-/pem-: p luluh; b/f/v tetap.
  if (word.startsWith("mem") && !word.startsWith("menge")) add("mem-", "meN-", ["p" + word.slice(3), word.slice(3)], "Bunyi /p/ pada kata dasar luluh setelah mem- (memukul dari pukul); bila kata dasar berawal b/f/v bunyinya tetap (membaca dari baca).");
  if (word.startsWith("pem") && !word.startsWith("penge")) add("pem-", "peN-", ["p" + word.slice(3), word.slice(3)], "Bunyi /p/ pada kata dasar luluh setelah pem-; bila kata dasar berawal b/f/v bunyinya tetap (pembaca dari baca).");
  // men-/pen-: t luluh; d/c/j/z tetap.
  if (word.startsWith("men") && !word.startsWith("meng") && !word.startsWith("meny")) add("men-", "meN-", ["t" + word.slice(3), word.slice(3)], "Bunyi /t/ pada kata dasar luluh setelah men- (menulis dari tulis); bila kata dasar berawal d/c/j bunyinya tetap (mendapat dari dapat).");
  if (word.startsWith("pen") && !word.startsWith("peng") && !word.startsWith("peny")) add("pen-", "peN-", ["t" + word.slice(3), word.slice(3)], "Bunyi /t/ pada kata dasar luluh setelah pen-; bila kata dasar berawal d/c/j bunyinya tetap.");
  // me-/pe- polos di depan l/m/n/r/w/y dan kata dasar tertentu.
  if (/^me[lm nrwy]/.test(word.replace(" ", "")) || word.startsWith("me")) {
    if (!/^(meng|meny|mem|men)/.test(word)) add("me-", "meN-", [word.slice(2)]);
  }
  if (word.startsWith("pe") && !/^(peng|peny|pem|pen|per)/.test(word)) {
    add("pe-", "peN-", [word.slice(2)]);
    if (word.startsWith("pel")) add("pel-", "peN-", [word.slice(3)], "Bentuk khusus pe- menjadi pel- pada pelajar dari ajar.");
  }
  // ber-/be-/bel-.
  if (word.startsWith("ber")) add("ber-", "ber-", [word.slice(3), "r" + word.slice(3)], "Bila kata dasar berawal /r/, bunyi r-nya menyatu (berenang dari renang).");
  if (word.startsWith("bel")) add("bel-", "ber-", [word.slice(3)], "Bentuk khusus ber- menjadi bel- pada belajar dari ajar.");
  if (/^be[^aeiou]/.test(word) && !word.startsWith("ber")) add("be-", "ber-", [word.slice(2)], "ber- menjadi be- di depan kata dasar tertentu (bekerja dari kerja).");
  // ter-.
  if (word.startsWith("ter")) add("ter-", "ter-", [word.slice(3), "r" + word.slice(3)], "Bila kata dasar berawal /r/, bunyi r-nya menyatu (terasa dari rasa).");
  // per-.
  if (word.startsWith("per")) add("per-", "per-", [word.slice(3), "r" + word.slice(3)]);
  // di-, ke-, se-.
  if (word.startsWith("di")) add("di-", "di-", [word.slice(2)]);
  if (word.startsWith("ke")) add("ke-", "ke-", [word.slice(2)]);
  if (word.startsWith("se")) add("se-", "se-", [word.slice(2)]);
  return hits.sort((a, b) => b.score - a.score);
}

interface Parse {
  prefixes: PrefixHit[];
  suffix: string | null;
  clitic: string | null;
  root: string;
  score: number;
}

const SUFFIXES = ["kan", "i", "an"] as const;
const CLITICS = ["nya", "ku", "mu", "lah", "kah"] as const;

function stripSuffixOptions(word: string): { suffix: string | null; rest: string }[] {
  // Semua akhiran yang mungkin dicoba: kebaikan bisa ke- + baik + -an,
  // bukan ke- + bai + -kan; skor parse yang menentukan.
  if (ROOT_WORDS.has(word)) return [{ suffix: null, rest: word }];
  const options: { suffix: string | null; rest: string }[] = [];
  for (const s of SUFFIXES) {
    if (word.endsWith(s) && word.length - s.length >= 3) {
      options.push({ suffix: `-${s}`, rest: word.slice(0, -s.length) });
    }
  }
  options.push({ suffix: null, rest: word });
  return options;
}

function stripPrefixes(word: string): { prefixes: PrefixHit[]; root: string } {
  const prefixes: PrefixHit[] = [];
  let rest = word;
  for (let depth = 0; depth < 2; depth++) {
    if (ROOT_WORDS.has(rest) && depth > 0) break;
    const hit = prefixHits(rest)[0];
    if (!hit) break;
    // Jangan potong kata dasar dikenal yang kebetulan mirip berimbuhan,
    // kecuali hasil potongannya juga kata dasar dikenal (dibaca -> baca).
    if (ROOT_WORDS.has(rest) && !ROOT_WORDS.has(hit.rest)) break;
    prefixes.push(hit);
    rest = hit.rest;
  }
  return { prefixes, root: rest };
}

function scoreParse(p: Omit<Parse, "score">): number {
  let score = 0;
  if (ROOT_WORDS.has(p.root)) score += 30;
  score += p.prefixes.length * 6;
  if (p.suffix) score += 6;
  if (p.clitic) score += 2;
  if (p.root.length >= 3) score += 3;
  if (p.root.length < 3) score -= 20;
  // Akar yang masih tampak berimbuhan kurang meyakinkan.
  if (/^(meng|meny|mem|men|ber|ter|per|di|ke|se)/.test(p.root) && !ROOT_WORDS.has(p.root)) score -= 4;
  return score;
}

export function analyzeImbuhan(input: string): ImbuhanResult {
  const word = input.trim().toLowerCase().replace(/[^a-zà-ÿ-]/g, "");
  const notes: string[] = [];
  if (!word) {
    return {
      word, rootCandidates: [], parts: [], pattern: "",
      explanation: [], confidence: "rendah",
      notes: ["Tulis satu kata dulu, misalnya: membacakan."],
    };
  }

  // Kata ulang.
  if (word.includes("-")) {
    const [first, second] = word.split("-", 2);
    const base = analyzeImbuhan(first);
    const utuh = first === second;
    return {
      word,
      rootCandidates: base.rootCandidates,
      parts: [
        ...base.parts.filter((p) => p.type !== "kata dasar"),
        { form: first, type: "kata dasar", label: "Bentuk dasar pengulangan", meaning: "Bagian yang diulang." },
        { form: `-${second}`, type: "kata ulang", label: utuh ? "Kata ulang utuh" : "Kata ulang sebagian/berubah bunyi", meaning: "Pengulangan menyatakan banyak, bermacam-macam, menyerupai, atau intensitas, tergantung konteks." },
      ],
      pattern: base.pattern ? `${base.pattern} + pengulangan` : "kata dasar + pengulangan",
      explanation: [
        utuh
          ? `“${word}” adalah kata ulang utuh: seluruh bentuk dasar diulang.`
          : `“${word}” adalah kata ulang sebagian atau berubah bunyi: hanya sebagian bentuk dasar yang diulang.`,
        ...base.explanation,
      ],
      confidence: base.confidence,
      notes: base.notes,
    };
  }

  // Sisipan kata lazim.
  const infix = INFIX_WORDS[word];
  if (infix) {
    return {
      word,
      rootCandidates: [infix.root],
      parts: [
        { form: word, type: "sisipan", label: `Sisipan ${infix.infix}`, meaning: AFFIX_MEANING[infix.infix] },
        { form: infix.root, type: "kata dasar", label: "Kata dasar", meaning: "Bentuk asal sebelum disisipi." },
      ],
      pattern: `kata dasar + sisipan ${infix.infix}`,
      explanation: [`“${word}” terbentuk dari kata dasar “${infix.root}” dengan sisipan ${infix.infix} di tengahnya.`],
      confidence: "tinggi",
      notes: ["Sisipan -el-/-em-/-er- tidak produktif: hanya dikenali pada kata lazim tertentu."],
    };
  }

  // Klitik/partikel di ujung.
  let clitic: string | null = null;
  let core = word;
  for (const c of CLITICS) {
    if (core.endsWith(c) && core.length - c.length >= 3 && !ROOT_WORDS.has(core)) {
      clitic = `-${c}`;
      core = core.slice(0, -c.length);
      break;
    }
  }

  // Dua urutan pelepasan dicoba, skor tertinggi menang:
  // akhiran dulu (makanan, pembangunan) vs awalan dulu (berjalan).
  const parses: Parse[] = [];
  for (const s of stripSuffixOptions(core)) {
    const p = stripPrefixes(s.rest);
    const cand = { prefixes: p.prefixes, suffix: s.suffix, clitic, root: p.root };
    parses.push({ ...cand, score: scoreParse(cand) });
  }
  {
    const p = stripPrefixes(core);
    for (const s of stripSuffixOptions(p.root)) {
      const cand = { prefixes: p.prefixes, suffix: s.suffix, clitic, root: s.rest };
      parses.push({ ...cand, score: scoreParse(cand) });
    }
  }
  parses.sort((a, b) => b.score - a.score);
  const best = parses[0];
  const hasAffix = best.prefixes.length > 0 || best.suffix !== null || clitic !== null;

  // Kandidat kata dasar lain dari allomorf awalan terluar.
  const rootCandidates = [best.root];
  if (best.prefixes.length > 0) {
    const outer = core;
    for (const hit of prefixHits(outer)) {
      if (hit.kaidah !== best.prefixes[0].kaidah) continue;
      let rest = hit.rest;
      if (best.suffix && rest.endsWith(best.suffix.slice(1))) {
        rest = rest.slice(0, -best.suffix.length + 1);
      }
      // Alternatif hanya ditampilkan bila kata dasar dikenal,
      // supaya tidak muncul dugaan sampah seperti "pbaca".
      if (ROOT_WORDS.has(rest) && !rootCandidates.includes(rest)) rootCandidates.push(rest);
      if (rootCandidates.length >= 3) break;
    }
  }

  const prefixKaidah = best.prefixes.map((p) => p.kaidah);
  const isKonfiks =
    (prefixKaidah.includes("ke-") && best.suffix === "-an") ||
    (prefixKaidah.includes("peN-") && best.suffix === "-an") ||
    (prefixKaidah.includes("per-") && best.suffix === "-an") ||
    (prefixKaidah.includes("ber-") && best.suffix === "-an") ||
    (prefixKaidah.includes("se-") && clitic === "-nya");

  const parts: ImbuhanPart[] = [];
  for (const p of best.prefixes) {
    parts.push({
      form: p.form,
      type: isKonfiks ? "konfiks" : "awalan",
      label: isKonfiks ? `Konfiks ${p.kaidah}…${clitic === "-nya" && p.kaidah === "se-" ? "-nya" : "-an"}` : `Awalan ${p.kaidah}`,
      meaning: AFFIX_MEANING[p.kaidah] ?? "",
    });
  }
  parts.push({
    form: best.root, type: "kata dasar", label: "Kata dasar (dugaan)",
    meaning: "Bentuk asal yang diduga sebelum diberi imbuhan.",
  });
  if (best.suffix) {
    parts.push({
      form: best.suffix,
      type: isKonfiks ? "konfiks" : "akhiran",
      label: isKonfiks ? "Bagian konfiks" : `Akhiran ${best.suffix}`,
      meaning: AFFIX_MEANING[best.suffix] ?? "",
    });
  }
  if (clitic) {
    parts.push({
      form: clitic, type: isKonfiks && clitic === "-nya" ? "konfiks" : "klitik",
      label: `Klitik/partikel ${clitic}`, meaning: AFFIX_MEANING[clitic] ?? "",
    });
  }

  const patternParts = [
    ...best.prefixes.map((p) => p.kaidah),
    "kata dasar",
    ...(best.suffix ? [best.suffix] : []),
    ...(clitic ? [clitic] : []),
  ];
  const pattern = hasAffix ? patternParts.join(" + ") : "kata dasar";

  const explanation: string[] = [];
  if (!hasAffix) {
    explanation.push(
      ROOT_WORDS.has(word)
        ? `“${word}” tampak sebagai kata dasar: tidak ditemukan imbuhan yang lazim dilepas.`
        : `Tidak ditemukan imbuhan yang lazim pada “${word}”; kata ini diduga kata dasar atau kata serapan utuh.`,
    );
  } else {
    explanation.push(
      `“${word}” diduga terbentuk dari kata dasar “${best.root}” dengan pola ${pattern}.`,
    );
    for (const p of best.prefixes) {
      explanation.push(`${p.form} (${p.kaidah}): ${AFFIX_MEANING[p.kaidah] ?? ""}`);
      if (p.luluh) explanation.push(p.luluh);
    }
    if (best.suffix) explanation.push(`${best.suffix}: ${AFFIX_MEANING[best.suffix] ?? ""}`);
    if (clitic) explanation.push(`${clitic}: ${AFFIX_MEANING[clitic] ?? ""}`);
    if (isKonfiks) {
      explanation.push("Awalan dan akhiran di sini bekerja sebagai satu kesatuan (konfiks), bukan dua imbuhan terpisah.");
    }
  }
  if (rootCandidates.length > 1) {
    notes.push(`Kata dasar lain yang mungkin: ${rootCandidates.slice(1).join(", ")}. Konteks kalimat menentukan mana yang benar.`);
  }
  notes.push("Hasil ini dugaan dari kaidah imbuhan umum; kata serapan dan kata dasar langka bisa terbaca keliru. Cek KBBI untuk kepastian.");

  const confidence: ImbuhanResult["confidence"] =
    hasAffix && ROOT_WORDS.has(best.root) ? "tinggi"
    : hasAffix ? "sedang"
    : ROOT_WORDS.has(word) ? "tinggi" : "rendah";

  return { word, rootCandidates, parts, pattern, explanation, confidence, notes };
}

/* ============================================================
 * 2. Struktur Kalimat SPOK (heuristik)
 * ============================================================ */

export type SpokRole = "S" | "P" | "O" | "K" | "Pel" | "?";

export interface SpokSegment {
  role: SpokRole;
  text: string;
  reason: string;
}

export interface SpokResult {
  sentence: string;
  segments: SpokSegment[];
  /** Pola ringkas, mis. "S-P-O-K". */
  pattern: string;
  suggestions: string[];
  confidence: "tinggi" | "sedang" | "rendah";
}

const PRONOUNS = new Set([
  "saya", "aku", "kamu", "kau", "anda", "dia", "ia", "beliau", "kami",
  "kita", "mereka", "ini", "itu",
]);
const COPULAS = new Set(["adalah", "ialah", "merupakan", "menjadi", "yaitu", "yakni"]);
const AUX = new Set([
  "sudah", "telah", "akan", "sedang", "masih", "belum", "tidak", "bukan",
  "jangan", "harus", "bisa", "dapat", "mau", "ingin", "pernah", "selalu",
  "sering", "kadang", "juga", "hanya", "sangat", "lebih", "paling", "amat",
  "terlalu", "cukup", "begitu", "begini", "memang", "tentu", "pasti",
]);
const VERBS = new Set([
  "pergi", "datang", "pulang", "tidur", "bangun", "duduk", "berdiri",
  "makan", "minum", "lari", "jalan", "main", "kerja", "belajar", "baca",
  "tulis", "masak", "cuci", "beli", "jual", "ambil", "kirim", "terima",
  "lihat", "dengar", "bicara", "jawab", "tanya", "bantu", "buat", "pakai",
  "cari", "pilih", "suka", "cinta", "tahu", "ingat", "lupa", "mau",
  "ingin", "tinggal", "hidup", "mati", "jatuh", "naik", "turun", "masuk",
  "keluar", "tiba", "sampai", "mulai", "selesai", "berhenti", "lanjut",
  "senyum", "tawa", "tangis", "marah", "takut", "harap", "percaya",
  "ajar", "lukis", "nyanyi", "tari", "renang", "pukul", "sapu", "karang",
]);
const ADJECTIVES = new Set([
  "rajin", "pandai", "baik", "buruk", "besar", "kecil", "tinggi", "rendah",
  "cepat", "lambat", "indah", "cantik", "tampan", "kuat", "lemah", "sehat",
  "sakit", "senang", "sedih", "marah", "lelah", "lapar", "haus", "panas",
  "dingin", "bersih", "kotor", "mudah", "sulit", "mahal", "murah", "baru",
  "lama", "muda", "tua", "kaya", "miskin", "ramai", "sepi", "terang",
  "gelap", "jauh", "dekat", "panjang", "pendek", "luas", "sempit",
]);
const PREPOSITIONS: Record<string, string> = {
  di: "tempat", ke: "tempat/tujuan", dari: "asal/tempat", pada: "waktu/tempat",
  untuk: "tujuan/peruntukan", bagi: "peruntukan", dengan: "cara/alat/penyerta",
  bersama: "penyerta", tanpa: "cara", karena: "sebab", sebab: "sebab",
  oleh: "pelaku", hingga: "batas waktu/tempat", sampai: "batas waktu/tempat",
  sejak: "awal waktu", selama: "jangka waktu", tentang: "hal/topik",
  seperti: "perbandingan", bagai: "perbandingan", agar: "tujuan",
  supaya: "tujuan", ketika: "waktu", saat: "waktu", sebelum: "waktu",
  sesudah: "waktu", setelah: "waktu", terhadap: "sasaran", kepada: "tujuan orang",
};
const TIME_WORDS = new Set([
  "kemarin", "besok", "tadi", "sekarang", "nanti", "pagi", "siang", "sore",
  "malam", "hari", "minggu", "bulan", "tahun", "dulu", "kelak", "lusa",
]);
const CONJUNCTIONS = new Set([
  "dan", "lalu", "kemudian", "tetapi", "tapi", "namun", "atau", "serta",
  "sedangkan", "melainkan", "padahal",
]);
const NOT_VERB = new Set([
  "berita", "beras", "terima", "kepala", "ketika", "memang", "mereka",
  "menara", "berapa", "terus", "pernah", "sekolah", "sendiri", "kembali",
]);

function cleanWord(w: string): string {
  return w.toLowerCase().replace(/[^a-zà-ÿ-]/g, "");
}

function isVerbLike(w: string): { verb: boolean; transitive: boolean; passive: boolean } {
  if (NOT_VERB.has(w)) return { verb: false, transitive: false, passive: false };
  if (VERBS.has(w)) return { verb: true, transitive: false, passive: false };
  if (/^(meng|meny|mem|men|me)/.test(w) && w.length >= 5) {
    return { verb: true, transitive: /(kan|i)$/.test(w) || /^(meng|meny|mem|men)/.test(w), passive: false };
  }
  if (/^di/.test(w) && w.length >= 5) return { verb: true, transitive: false, passive: true };
  if (/^(ber|ter)/.test(w) && w.length >= 6) return { verb: true, transitive: false, passive: false };
  return { verb: false, transitive: false, passive: false };
}

export function analyzeSpok(input: string): SpokResult {
  const sentence = input.trim();
  const suggestions: string[] = [];
  const rawTokens = sentence.split(/\s+/).filter(Boolean);
  const tokens = rawTokens.map((t) => ({ raw: t.replace(/[.,!?;:]+$/, ""), clean: cleanWord(t), comma: /,$/.test(t) }));
  if (tokens.length === 0) {
    return { sentence, segments: [], pattern: "", suggestions: ["Tulis satu kalimat dulu, misalnya: Rani membaca buku di perpustakaan."], confidence: "rendah" };
  }
  if (!/^[A-ZÀ-Þ]/.test(sentence)) suggestions.push("Kalimat sebaiknya diawali huruf kapital.");
  if (!/[.!?]$/.test(sentence)) suggestions.push("Kalimat sebaiknya diakhiri tanda titik (atau tanda tanya/seru).");
  if (tokens.some((t) => CONJUNCTIONS.has(t.clean))) {
    suggestions.push("Ada kata penghubung (dan/lalu/tetapi…): kalimat ini mungkin majemuk. Analisis di bawah membaca pola utamanya saja; periksa tiap klausa terpisah untuk hasil lebih tepat.");
  }

  const segments: SpokSegment[] = [];
  let i = 0;

  // Keterangan di depan: kata waktu atau frasa preposisi sampai koma.
  if (TIME_WORDS.has(tokens[0].clean) || tokens[0].clean in PREPOSITIONS) {
    let end = 0;
    if (tokens.some((t) => t.comma)) {
      end = tokens.findIndex((t) => t.comma);
    } else if (TIME_WORDS.has(tokens[0].clean)) {
      end = tokens[1] && (tokens[1].clean === "ini" || TIME_WORDS.has(tokens[1].clean)) ? 1 : 0;
    } else {
      end = Math.min(2, tokens.length - 1);
    }
    segments.push({
      role: "K",
      text: tokens.slice(0, end + 1).map((t) => t.raw).join(" "),
      reason: "Keterangan di awal kalimat (waktu/tempat) sebelum subjek.",
    });
    i = end + 1;
  }

  // Predikat: kata kerja/kopula pertama; kata sifat jadi predikat
  // bila tidak ada kata kerja sesudah subjek pendek.
  let predIdx = -1;
  let predKind: "verba" | "kopula" | "sifat" = "verba";
  let transitive = false;
  let passive = false;
  for (let j = i; j < tokens.length; j++) {
    const w = tokens[j].clean;
    if (COPULAS.has(w)) { predIdx = j; predKind = "kopula"; break; }
    const v = isVerbLike(w);
    if (v.verb) { predIdx = j; transitive = v.transitive; passive = v.passive; break; }
  }
  if (predIdx === -1) {
    for (let j = i; j < tokens.length; j++) {
      if (ADJECTIVES.has(tokens[j].clean)) { predIdx = j; predKind = "sifat"; break; }
    }
  }

  if (predIdx === -1) {
    segments.push({ role: "?", text: tokens.slice(i).map((t) => t.raw).join(" "), reason: "Tidak ditemukan kata kerja, kopula (adalah/ialah), atau kata sifat predikat yang dikenal." });
    suggestions.push("Kalimat belum terasa lengkap: tambahkan predikat (kata kerja atau kata sifat) yang menjelaskan subjek.");
    return { sentence, segments, pattern: segments.map((s) => s.role).join("-"), suggestions, confidence: "rendah" };
  }

  // Kata bantu/aspek tepat sebelum predikat ikut predikat.
  let predStart = predIdx;
  while (predStart > i && AUX.has(tokens[predStart - 1].clean)) predStart--;

  if (predStart > i) {
    segments.push({
      role: "S",
      text: tokens.slice(i, predStart).map((t) => t.raw).join(" "),
      reason: PRONOUNS.has(tokens[i].clean)
        ? "Kata ganti orang di depan predikat: subjek."
        : "Frasa benda/nama sebelum predikat: subjek yang dibicarakan.",
    });
  } else {
    suggestions.push("Subjek tidak ditemukan sebelum predikat. Kalimat perintah memang boleh tanpa subjek; kalimat berita sebaiknya menyebut siapa/apa yang melakukan.");
  }

  segments.push({
    role: "P",
    text: tokens.slice(predStart, predIdx + 1).map((t) => t.raw).join(" "),
    reason:
      predKind === "kopula" ? "Kopula penghubung subjek dengan pelengkapnya."
      : predKind === "sifat" ? "Kata sifat sebagai predikat: menjelaskan keadaan subjek."
      : passive ? "Kata kerja pasif berawalan di-: subjek dikenai tindakan."
      : transitive ? "Kata kerja aktif (berimbuhan meN-): subjek melakukan tindakan, biasanya butuh objek."
      : "Kata kerja sebagai predikat: tindakan/keadaan subjek.",
  });

  // Sesudah predikat: objek/pelengkap lalu keterangan.
  let j = predIdx + 1;
  const wantsObject = predKind === "kopula" || transitive;
  if (j < tokens.length && !(tokens[j].clean in PREPOSITIONS) && !TIME_WORDS.has(tokens[j].clean) && !CONJUNCTIONS.has(tokens[j].clean)) {
    let end = j;
    while (
      end + 1 < tokens.length &&
      !(tokens[end + 1].clean in PREPOSITIONS) &&
      !TIME_WORDS.has(tokens[end + 1].clean) &&
      !CONJUNCTIONS.has(tokens[end + 1].clean)
    ) end++;
    segments.push({
      role: wantsObject ? (predKind === "kopula" ? "Pel" : "O") : "Pel",
      text: tokens.slice(j, end + 1).map((t) => t.raw).join(" "),
      reason: predKind === "kopula"
        ? "Pelengkap sesudah kopula: menjelaskan subjek."
        : wantsObject
          ? "Frasa benda sesudah kata kerja aktif: objek yang dikenai tindakan."
          : "Frasa sesudah predikat intransitif: dibaca sebagai pelengkap (periksa lagi, bisa juga bagian keterangan).",
    });
    j = end + 1;
  } else if (transitive && !passive) {
    suggestions.push("Kata kerja aktif ini biasanya butuh objek. Tambahkan apa/siapa yang dikenai tindakan, atau ganti kata kerjanya bila memang intransitif.");
  }

  while (j < tokens.length) {
    const w = tokens[j].clean;
    if (CONJUNCTIONS.has(w)) {
      segments.push({ role: "?", text: tokens.slice(j).map((t) => t.raw).join(" "), reason: "Klausa sesudah kata penghubung: analisis terpisah sebagai kalimat/klausa sendiri." });
      break;
    }
    if (w in PREPOSITIONS) {
      let end = j;
      while (
        end + 1 < tokens.length &&
        !(tokens[end + 1].clean in PREPOSITIONS) &&
        !TIME_WORDS.has(tokens[end + 1].clean) &&
        !CONJUNCTIONS.has(tokens[end + 1].clean)
      ) end++;
      segments.push({
        role: "K",
        text: tokens.slice(j, end + 1).map((t) => t.raw).join(" "),
        reason: `Frasa “${w} …” menerangkan ${PREPOSITIONS[w]}.`,
      });
      j = end + 1;
    } else if (TIME_WORDS.has(w)) {
      let end = j;
      if (tokens[end + 1] && tokens[end + 1].clean === "ini") end++;
      segments.push({
        role: "K",
        text: tokens.slice(j, end + 1).map((t) => t.raw).join(" "),
        reason: "Kata waktu: keterangan waktu.",
      });
      j = end + 1;
    } else {
      let end = j;
      while (end + 1 < tokens.length && !(tokens[end + 1].clean in PREPOSITIONS) && !CONJUNCTIONS.has(tokens[end + 1].clean)) end++;
      segments.push({
        role: "?",
        text: tokens.slice(j, end + 1).map((t) => t.raw).join(" "),
        reason: "Belum jelas fungsinya dari pola umum; periksa apakah ini keterangan, pelengkap, atau klausa baru.",
      });
      j = end + 1;
    }
  }

  const roles = segments.map((s) => s.role);
  if (!roles.includes("K")) {
    suggestions.push("Belum ada keterangan (tempat/waktu/cara). Boleh saja, tapi keterangan membuat kalimat lebih hidup dan jelas.");
  }
  if (passive) {
    suggestions.push("Kalimat pasif: pelaku bisa disebut dengan “oleh …” bila penting, atau ubah ke aktif (meN-) supaya lebih tegas.");
  }
  const confidence: SpokResult["confidence"] =
    roles.includes("S") && roles.includes("P") && !roles.includes("?")
      ? "tinggi"
      : roles.includes("P") ? "sedang" : "rendah";
  return { sentence, segments, pattern: roles.join("-"), suggestions, confidence };
}

/* ============================================================
 * 3. Puisi: suku kata, rima, pantun, haiku
 * ============================================================ */

const DIPHTHONGS = new Set(["ai", "au", "oi", "ei"]);
/** Kata yang gugus vokalnya bukan diftong walau tampak begitu. */
const SYLLABLE_EXCEPTIONS: Record<string, number> = {
  naik: 2, air: 2, lain: 2, main: 1, baik: 1, laut: 1, daun: 1,
  mau: 1, kau: 1, hai: 1, bau: 1, kue: 2, dia: 2, tua: 2, dua: 2,
};

function vowelNuclei(word: string): { start: number; end: number }[] {
  const nuclei: { start: number; end: number }[] = [];
  let i = 0;
  while (i < word.length) {
    if (!"aiueo".includes(word[i])) { i++; continue; }
    const pair = word.slice(i, i + 2);
    if (pair.length === 2 && DIPHTHONGS.has(pair)) {
      nuclei.push({ start: i, end: i + 2 });
      i += 2;
    } else {
      nuclei.push({ start: i, end: i + 1 });
      i += 1;
    }
  }
  return nuclei;
}

export function countSyllablesWord(input: string): number {
  const word = cleanWord(input).replace(/-/g, " ");
  if (!word.trim()) return 0;
  return word.split(/\s+/).reduce((sum, part) => {
    if (!part) return sum;
    if (part in SYLLABLE_EXCEPTIONS) return sum + SYLLABLE_EXCEPTIONS[part];
    const n = vowelNuclei(part).length;
    return sum + (n === 0 ? 0 : n);
  }, 0);
}

/** Pemenggalan suku kata perkiraan buat tampilan. */
export function syllabifyWord(input: string): string[] {
  const word = cleanWord(input);
  if (!word) return [];
  if (word.includes("-")) return word.split("-").flatMap(syllabifyWord);
  const nuclei = vowelNuclei(word);
  if (nuclei.length <= 1) return [word];
  const digraphs = ["ng", "ny", "kh", "sy"];
  const syllables: string[] = [];
  let start = 0;
  for (let k = 0; k < nuclei.length - 1; k++) {
    const consStart = nuclei[k].end;
    const consEnd = nuclei[k + 1].start;
    const cons = word.slice(consStart, consEnd);
    let splitAt: number;
    if (cons.length === 0) splitAt = consStart;
    else if (cons.length === 1) splitAt = consStart;
    else if (cons.length === 2 && digraphs.includes(cons)) splitAt = consStart;
    else if (cons.length === 2) splitAt = consStart + 1;
    else {
      // Tiga konsonan atau lebih: sisakan gugus awal suku berikutnya
      // (termasuk digraf ng/ny/kh/sy) sebagai onset.
      const tail = cons.slice(-2);
      splitAt = digraphs.includes(tail) ? consEnd - 2 : consEnd - 1;
    }
    syllables.push(word.slice(start, splitAt));
    start = splitAt;
  }
  syllables.push(word.slice(start));
  return syllables.filter(Boolean);
}

/** Kunci rima akhir: vokal terakhir + konsonan sesudahnya. */
export function rhymeKeyOfLine(line: string): { endWord: string; key: string } {
  const words = line.trim().split(/\s+/).filter(Boolean);
  const endWord = words.length ? cleanWord(words[words.length - 1]) : "";
  if (!endWord) return { endWord, key: "" };
  const nuclei = vowelNuclei(endWord);
  if (nuclei.length === 0) return { endWord, key: endWord };
  const last = nuclei[nuclei.length - 1];
  return { endWord, key: endWord.slice(last.start) };
}

export interface PuisiLine {
  text: string;
  syllables: number;
  endWord: string;
  rhymeKey: string;
  /** Huruf pola rima: a, b, c, … */
  rhymeLetter: string;
}

export interface PuisiResult {
  lines: PuisiLine[];
  /** Pola rima, mis. "a-b-a-b". */
  pattern: string;
  totalSyllables: number;
}

export function analyzePuisi(text: string): PuisiResult {
  const rawLines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const letterByKey = new Map<string, string>();
  const lines: PuisiLine[] = rawLines.map((line) => {
    const { endWord, key } = rhymeKeyOfLine(line);
    if (!letterByKey.has(key)) {
      letterByKey.set(key, String.fromCharCode(97 + letterByKey.size));
    }
    const syllables = line.split(/\s+/).reduce((s, w) => s + countSyllablesWord(w), 0);
    return { text: line, syllables, endWord, rhymeKey: key, rhymeLetter: letterByKey.get(key) ?? "?" };
  });
  return {
    lines,
    pattern: lines.map((l) => l.rhymeLetter).join("-"),
    totalSyllables: lines.reduce((s, l) => s + l.syllables, 0),
  };
}

export interface BentukCheck {
  ok: boolean;
  label: string;
  detail: string;
}

export interface PantunResult extends PuisiResult {
  checks: BentukCheck[];
  suggestions: string[];
  /** Baris 1-2 sampiran, 3-4 isi (bila 4 baris). */
  sampiran: string[];
  isi: string[];
}

export function analyzePantun(text: string): PantunResult {
  const base = analyzePuisi(text);
  const checks: BentukCheck[] = [];
  const suggestions: string[] = [];
  const n = base.lines.length;

  checks.push({
    ok: n === 4,
    label: "Empat baris",
    detail: n === 4 ? "Pantun satu bait terdiri dari 4 baris." : `Baru ${n} baris; pantun satu bait terdiri dari 4 baris.`,
  });
  if (n !== 4) suggestions.push(n < 4 ? "Tambahkan baris sampai genap 4." : "Pisahkan jadi bait-bait 4 baris.");

  const syllOk = base.lines.every((l) => l.syllables >= 8 && l.syllables <= 12);
  checks.push({
    ok: syllOk && n > 0,
    label: "8–12 suku kata per baris",
    detail: base.lines.map((l, idx) => `Baris ${idx + 1}: ${l.syllables}`).join(" · ") || "Belum ada baris.",
  });
  base.lines.forEach((l, idx) => {
    if (l.syllables < 8) suggestions.push(`Baris ${idx + 1} baru ${l.syllables} suku kata; tambah ${8 - l.syllables}–${12 - l.syllables} suku kata lagi.`);
    if (l.syllables > 12) suggestions.push(`Baris ${idx + 1} ${l.syllables} suku kata; pangkas ${l.syllables - 12}–${l.syllables - 8} suku kata.`);
  });

  const abab = base.pattern === "a-b-a-b";
  const aaaa = base.pattern === "a-a-a-a";
  checks.push({
    ok: abab,
    label: "Rima akhir a-b-a-b",
    detail: n === 4
      ? `Pola terbaca ${base.pattern} (akhiran: ${base.lines.map((l) => `-${l.rhymeKey}`).join(", ")}).`
      : "Pola rima dinilai setelah 4 baris.",
  });
  if (n === 4 && !abab) {
    suggestions.push(aaaa
      ? "Semua baris berakhir bunyi sama (a-a-a-a); pantun lazimnya a-b-a-b: samakan akhir baris 1 dengan 3, dan 2 dengan 4, tapi bedakan pasangan itu."
      : "Samakan bunyi akhir baris 1 dengan baris 3, dan baris 2 dengan baris 4 (pola a-b-a-b).");
  }

  checks.push({
    ok: n === 4,
    label: "Sampiran dan isi",
    detail: "Baris 1–2 sampiran (pengantar bunyi/gambaran), baris 3–4 isi (maksud pantun).",
  });
  if (n === 4) suggestions.push("Pastikan baris 1–2 hanya sampiran dan maksudmu utuh di baris 3–4; sampiran yang nyambung makna dengan isi membuat pantun terasa lebih matang.");

  return {
    ...base, checks, suggestions,
    sampiran: base.lines.slice(0, 2).map((l) => l.text),
    isi: base.lines.slice(2, 4).map((l) => l.text),
  };
}

export interface HaikuResult extends PuisiResult {
  checks: BentukCheck[];
  suggestions: string[];
}

export function analyzeHaiku(text: string): HaikuResult {
  const base = analyzePuisi(text);
  const target = [5, 7, 5];
  const checks: BentukCheck[] = [];
  const suggestions: string[] = [];
  checks.push({
    ok: base.lines.length === 3,
    label: "Tiga baris",
    detail: base.lines.length === 3 ? "Haiku terdiri dari 3 baris." : `Baru ${base.lines.length} baris; haiku terdiri dari 3 baris.`,
  });
  target.forEach((t, idx) => {
    const line = base.lines[idx];
    if (!line) return;
    checks.push({
      ok: line.syllables === t,
      label: `Baris ${idx + 1}: ${t} suku kata`,
      detail: `Terbaca ${line.syllables} suku kata.`,
    });
    if (line.syllables < t) suggestions.push(`Baris ${idx + 1} kurang ${t - line.syllables} suku kata.`);
    if (line.syllables > t) suggestions.push(`Baris ${idx + 1} kelebihan ${line.syllables - t} suku kata.`);
  });
  suggestions.push("Haiku Indonesia adalah adaptasi pola 5-7-5; selain hitungan, haiku kuat biasanya menangkap satu momen alam/perasaan yang konkret.");
  return { ...base, checks, suggestions };
}

/* ============================================================
 * 4. Idiom / Peribahasa / Majas (dataset + gabung admin)
 * ============================================================ */

export type UngkapanCategory = "Idiom" | "Peribahasa" | "Majas";

export interface UngkapanEntry {
  /** Id server bila dari admin; kosong untuk dataset lokal. */
  id?: string;
  term: string;
  category: string;
  definition: string;
  example: string;
  source: "lokal" | "admin";
}

/** Bentuk minimal istilah glossary server (kind "ungkapan"). */
export interface UngkapanServerTerm {
  id: string;
  term: string;
  category: string;
  definition: string;
  example: string;
  kind?: string;
}

export function ungkapanFromServerTerm(t: UngkapanServerTerm): UngkapanEntry | null {
  // Backend lama mengabaikan kind tak dikenal dan mengembalikan
  // istilah kepenulisan; hanya terima yang benar kind ungkapan.
  if (t.kind !== "ungkapan") return null;
  const term = t.term.trim();
  const definition = t.definition.trim();
  if (!term || !definition) return null;
  return {
    id: t.id,
    term,
    category: t.category.trim() || "Idiom",
    definition,
    example: t.example.trim(),
    source: "admin",
  };
}

/**
 * Gabung dataset lokal dengan entri admin: entri admin menimpa
 * entri lokal beristilah sama (admin bisa mengoreksi), entri
 * admin baru ditambahkan. Urutan akhir A–Z per istilah.
 */
export function mergeUngkapan(
  lokal: readonly UngkapanEntry[],
  server: readonly UngkapanServerTerm[],
): UngkapanEntry[] {
  const byTerm = new Map<string, UngkapanEntry>();
  for (const e of lokal) byTerm.set(e.term.toLowerCase(), e);
  for (const t of server) {
    const entry = ungkapanFromServerTerm(t);
    if (entry) byTerm.set(entry.term.toLowerCase(), entry);
  }
  return [...byTerm.values()].sort((a, b) => a.term.localeCompare(b.term, "id"));
}

export function filterUngkapan(
  entries: readonly UngkapanEntry[],
  query: string,
  category: string,
): UngkapanEntry[] {
  const q = query.trim().toLowerCase();
  return entries.filter((e) => {
    if (category && e.category !== category) return false;
    if (!q) return true;
    return [e.term, e.category, e.definition, e.example]
      .join(" ")
      .toLowerCase()
      .includes(q);
  });
}
