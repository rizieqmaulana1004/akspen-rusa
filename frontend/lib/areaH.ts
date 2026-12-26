// Area H: tools tambahan bahasa + kepenulisan/sastra.
// Slug: pacing-cliffhanger, suara-tokoh-dialog,
// sinopsis-pitch-query, riset-sitasi-pustaka,
// kosakata-bacaan-flashcard, kuis-pemahaman-teks,
// false-friends-phrasal-irregular,
// alfabet-aksara-transliterasi, linimasa-sastra,
// close-reading-klasik.
//
// ATURAN: fokus bahasa + kepenulisan/sastra saja. Tanpa
// link/embed keluar di UI member: atribusi cukup TEKS dan
// file ini tidak memuat alamat web sama sekali. Dataset
// subset native ditulis AKSPEN RUSA (contoh kalimat, arti,
// catatan ringkas). Analisis teks member berjalan lokal;
// AI/admin memakai pola existing di komponen (kind lama),
// bukan kind baru. Heuristik ditampilkan jujur sebagai
// dugaan/sinyal, bukan vonis.

export const AREA_H_SLUGS = [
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
] as const;

export type AreaHSlug = (typeof AREA_H_SLUGS)[number];

export const AREA_H_ATTRIBUTION =
  "Ditulis untuk belajar bahasa dan sastra. Cuplikan klasik dari karya domain publik.";

export function normalizeH(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .replace(/\s+/g, " ");
}

function matchesH(query: string, haystack: string): boolean {
  const q = normalizeH(query);
  if (!q) return true;
  const hay = normalizeH(haystack);
  return q.split(" ").every((part) => hay.includes(part));
}

const byTextH = (a: string, b: string) => a.localeCompare(b, "id");

export function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?…])\s+(?=[A-ZÀ-Þ"“'(])/)
    .map((s) => s.trim())
    .filter((s) => s.length > 1);
}

export function splitParagraphs(text: string): string[] {
  return text
    .split(/\n\s*\n|\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

export function wordsOf(text: string): string[] {
  return text.match(/[\p{L}][\p{L}'’-]*/gu) ?? [];
}

export function countWordsH(text: string): number {
  return wordsOf(text).length;
}

const STOP_ID = new Set([
  "yang", "dan", "di", "ke", "dari", "itu", "ini", "ia", "aku", "tidak",
  "ada", "dengan", "untuk", "pada", "adalah", "akan", "juga", "atau",
  "karena", "tetapi", "sudah", "belum", "dalam", "oleh", "sebagai",
  "seperti", "ketika", "setelah", "sebelum", "lebih", "sangat", "hanya",
  "para", "nya", "kami", "kita", "mereka", "dia", "engkau", "kau",
  "pun", "lah", "kah", "telah", "dapat", "bisa", "harus", "agar",
  "supaya", "jika", "kalau", "maka", "lalu", "kemudian", "saat",
  "antara", "tentang", "tanpa", "hingga", "sampai", "seorang",
  "sebuah", "satu", "dua", "tiga", "orang", "lagi", "punya", "jadi",
  "saja", "masih", "pernah", "selalu", "sering", "mungkin", "harus",
  "ingin", "mau", "hendak", "sedang", "tengah", "atas", "bawah",
  "depan", "belakang", "sini", "situ", "sana", "mana", "apa", "siapa",
  "mengapa", "bagaimana", "kapan", "berapa", "semua", "setiap",
  "beberapa", "banyak", "sedikit", "lain", "sama", "sendiri", "sambil", "serta",
]);

const STOP_EN = new Set([
  "the", "and", "of", "to", "a", "in", "is", "it", "i", "that",
  "was", "for", "on", "are", "with", "his", "they", "be", "at",
  "one", "have", "this", "from", "or", "had", "by", "but", "what",
  "some", "we", "can", "out", "other", "were", "all", "there",
  "when", "up", "use", "your", "how", "said", "an", "each", "she",
  "he", "her", "him", "them", "then", "than", "into", "so", "as",
  "you", "my", "me", "if", "no", "not", "do", "did", "will",
  "would", "could", "should", "am", "are", "been", "being",
]);

export function isStopword(word: string, lang: string): boolean {
  const w = normalizeH(word);
  if (lang === "en") return STOP_EN.has(w);
  if (lang === "id") return STOP_ID.has(w);
  return STOP_ID.has(w) || STOP_EN.has(w);
}

/* ============================================================
 * 1. Pacing & Cliffhanger (lokal)
 * ============================================================ */

const TENSION_WORDS = [
  "tiba-tiba", "mendadak", "namun", "tetapi", "rahasia", "bahaya",
  "mati", "darah", "teriak", "jerit", "lari", "kejar", "sembunyi",
  "gelap", "takut", "gemetar", "jantung", "napas", "pintu", "langkah",
  "suara", "bayangan", "hilang", "mustahil", "ternyata", "sebenarnya",
  "belum", "jangan", "berhenti", "awas", "tolong", "senjata", "pisau",
  "api", "ledak", "jatuh", "pecah", "retak", "berbisik", "menatap",
  "diam", "sunyi", "aneh", "asing", "menghilang", "terkunci",
];

const CLIFF_SIGNALS: { label: string; test: (t: string) => boolean; weight: number }[] = [
  { label: "Berakhir dengan pertanyaan terbuka", weight: 22, test: (t) => /\?\s*["”']?\s*$/.test(t.trim()) },
  { label: "Seruan/tanda seru di akhir", weight: 10, test: (t) => /!\s*["”']?\s*$/.test(t.trim()) },
  { label: "Kalimat menggantung (elipsis)", weight: 16, test: (t) => /(\.\.\.|…)\s*["”']?\s*$/.test(t.trim()) },
  { label: "Kata penanda kejutan di paragraf akhir", weight: 14, test: (t) => /(tiba-tiba|mendadak|ternyata|sebenarnya)/i.test(t) },
  { label: "Ancaman/bahaya belum selesai", weight: 16, test: (t) => /(bahaya|\bmati\b|darah|senjata|pisau|ledak|mengejar|dikejar|tolong|awas)/i.test(t) },
  { label: "Rahasia/pengungkapan disinggung", weight: 14, test: (t) => /(rahasia|menyembunyikan|belum tahu|tidak ada yang tahu|pengungkapan|terbongkar)/i.test(t) },
  { label: "Kedatangan tokoh/suara asing", weight: 12, test: (t) => /(pintu (?:terbuka|berderit|berbunyi)|langkah (?:mendekat|pelan)|suara (?:asing|yang tidak|tak dikenal)|bayangan (?:muncul|bergerak)|seseorang berdiri|muncul di ambang|berdiri di ambang)/i.test(t) },
  { label: "Keputusan/pilihan belum diambil", weight: 12, test: (t) => /(harus memilih|memilih antara|keputusan|pilihan (?:sulit|berat|terakhir))/i.test(t) },
  { label: "Negasi menggantung (belum/tidak sempat)", weight: 8, test: (t) => /(belum|tidak sempat|gagal|terlambat)/i.test(t) },
  { label: "Kegelapan/ketegangan fisik di akhir", weight: 10, test: (t) => /(gelap|padam|gemetar|jantung|napas)/i.test(t) },
  { label: "Bisikan/dialog terakhir yang mengancam", weight: 10, test: (t) => /(berbisik|bisik|mengancam|peringatan)/i.test(t) },
  { label: "Masa lalu lama disinggung di akhir", weight: 8, test: (t) => /(bertahun-tahun|sepuluh tahun|sejak lama|masa lalu|dulu sekali)/i.test(t) },
];

export interface PacingSegment {
  index: number;
  words: number;
  dialoguePct: number;
  avgSentenceWords: number;
  tensionHits: number;
  /** 0-100 gabungan tempo segmen (gambaran kasar). */
  tempo: number;
}

export interface PacingResult {
  words: number;
  paragraphs: number;
  sentences: number;
  avgSentenceWords: number;
  avgParagraphWords: number;
  dialoguePct: number;
  sceneBreaks: number;
  longParagraphs: number;
  shortParagraphs: number;
  segments: PacingSegment[];
  cliffScore: number;
  cliffLabel: string;
  cliffSignals: string[];
  cliffMissing: string[];
  endingExcerpt: string;
  notes: string[];
  summary: string;
}

function dialogueWords(text: string): number {
  const quoted = text.match(/["“]([^"”]{2,})["”]/g) ?? [];
  return quoted.reduce((sum, q) => sum + countWordsH(q), 0);
}

export function analyzePacing(text: string): PacingResult {
  const clean = text.trim();
  const paragraphs = splitParagraphs(clean).filter(
    (p) => !/^(\*\*\*|---|—{2,}|•{3})$/.test(p),
  );
  const sceneBreaks = splitParagraphs(clean).filter((p) =>
    /^(\*\*\*|---|—{2,}|•{3})$/.test(p),
  ).length;
  const sentences = splitSentences(clean);
  const words = countWordsH(clean);
  const avgSentenceWords = sentences.length
    ? Math.round((words / sentences.length) * 10) / 10
    : 0;
  const avgParagraphWords = paragraphs.length
    ? Math.round(words / paragraphs.length)
    : 0;
  const dialoguePct = words
    ? Math.min(100, Math.round((dialogueWords(clean) / words) * 100))
    : 0;
  const paraWords = paragraphs.map(countWordsH);
  const longParagraphs = paraWords.filter((n) => n > 140).length;
  const shortParagraphs = paraWords.filter((n) => n > 0 && n <= 12).length;

  // Lima segmen berurutan menurut paragraf.
  const segments: PacingSegment[] = [];
  const segCount = Math.min(5, Math.max(1, paragraphs.length));
  for (let i = 0; i < segCount; i++) {
    const from = Math.floor((i * paragraphs.length) / segCount);
    const to = Math.floor(((i + 1) * paragraphs.length) / segCount);
    const chunk = paragraphs.slice(from, Math.max(to, from + 1)).join("\n");
    const w = countWordsH(chunk);
    const s = splitSentences(chunk).length;
    const lower = ` ${normalizeH(chunk)} `;
    const tensionHits = TENSION_WORDS.reduce(
      (sum, word) => sum + (lower.split(word).length - 1),
      0,
    );
    const avgS = s ? w / s : 0;
    const dPct = w ? Math.min(100, Math.round((dialogueWords(chunk) / w) * 100)) : 0;
    const tempo = Math.max(
      4,
      Math.min(
        100,
        Math.round(
          30 +
            Math.min(30, tensionHits * 6) +
            Math.min(20, dPct / 2) +
            (avgS > 0 && avgS < 12 ? 16 : avgS > 24 ? -14 : 0),
        ),
      ),
    );
    segments.push({
      index: i + 1,
      words: w,
      dialoguePct: dPct,
      avgSentenceWords: Math.round(avgS * 10) / 10,
      tensionHits,
      tempo,
    });
  }

  // Sinyal cliffhanger hanya dari paragraf terakhir: kata
  // biasa di paragraf sebelumnya bukan gantungan akhir.
  const ending = paragraphs.slice(-1).join("\n");
  const cliffSignals: string[] = [];
  const cliffMissing: string[] = [];
  let cliffScore = 0;
  for (const signal of CLIFF_SIGNALS) {
    if (ending && signal.test(ending)) {
      cliffSignals.push(signal.label);
      cliffScore += signal.weight;
    } else {
      cliffMissing.push(signal.label);
    }
  }
  cliffScore = Math.min(100, cliffScore);
  const cliffLabel =
    cliffScore >= 65
      ? "Cliffhanger kuat"
      : cliffScore >= 40
        ? "Ada gantungan, bisa dipertajam"
        : cliffScore >= 18
          ? "Akhir cenderung datar"
          : "Akhir tertutup/datar";

  const notes: string[] = [];
  if (words < 120) {
    notes.push("Teks masih pendek (di bawah 120 kata): angka pacing bersifat gambaran sangat kasar.");
  }
  if (avgSentenceWords > 24) {
    notes.push(`Rata-rata kalimat ${avgSentenceWords} kata tergolong panjang; pecah kalimat aksi agar tempo naik.`);
  } else if (avgSentenceWords > 0 && avgSentenceWords < 9) {
    notes.push(`Rata-rata kalimat ${avgSentenceWords} kata sangat pendek; bagus untuk tegang, tetapi variasikan agar tidak monoton.`);
  }
  if (dialoguePct === 0 && words >= 200) {
    notes.push("Tidak ada dialog terdeteksi (tanda kutip). Bab panjang tanpa dialog terasa berat kecuali memang gaya naratif penuh.");
  } else if (dialoguePct > 65) {
    notes.push(`Dialog ${dialoguePct}% dari teks: pastikan pembaca tetap tahu tempat, waktu, dan gerak tokoh.`);
  }
  if (longParagraphs > 0) {
    notes.push(`${longParagraphs} paragraf di atas 140 kata; pertimbangkan memecahnya di titik perubahan emosi/aksi.`);
  }
  if (segments.length >= 3) {
    const tempos = segments.map((s) => s.tempo);
    const spread = Math.max(...tempos) - Math.min(...tempos);
    if (spread < 12 && words >= 300) {
      notes.push("Tempo lima segmen hampir rata. Beri satu segmen lambat (napas) dan satu segmen cepat (puncak) agar ritme terasa.");
    }
    const last = segments[segments.length - 1];
    const first = segments[0];
    if (last.tempo < first.tempo - 18) {
      notes.push("Segmen akhir jauh lebih lambat daripada pembuka; akhir bab biasanya butuh dorongan, bukan penurunan, kecuali penutup yang memang tenang.");
    }
  }
  if (cliffScore < 40) {
    notes.push("Buat cliffhanger: akhiri pada pertanyaan, kedatangan, pengungkapan separuh, bahaya, atau pilihan yang belum diambil. Lihat pola cliffhanger di bawah hasil.");
  }
  if (sceneBreaks === 0 && words > 1500) {
    notes.push("Teks panjang tanpa jeda adegan (***). Jeda membantu pembaca bernapas saat tempat/waktu berganti.");
  }

  return {
    words,
    paragraphs: paragraphs.length,
    sentences: sentences.length,
    avgSentenceWords,
    avgParagraphWords,
    dialoguePct,
    sceneBreaks,
    longParagraphs,
    shortParagraphs,
    segments,
    cliffScore,
    cliffLabel,
    cliffSignals,
    cliffMissing: cliffMissing.slice(0, 4),
    endingExcerpt: ending.slice(-320),
    notes,
    summary: `${words} kata, ${paragraphs.length} paragraf, dialog ${dialoguePct}%, cliffhanger ${cliffScore}/100 (${cliffLabel.toLowerCase()}).`,
  };
}

export interface CliffPattern {
  id: string;
  type: "Pertanyaan" | "Kedatangan" | "Pengungkapan" | "Bahaya" | "Pilihan" | "Pembalikan";
  name: string;
  formula: string;
  example: string;
  caution: string;
}

export const CLIFF_PATTERNS: CliffPattern[] = [
  { id: "tanya-terakhir", type: "Pertanyaan", name: "Pertanyaan terakhir", formula: "Akhiri dengan pertanyaan yang jawabannya mengubah segalanya.", example: "Ia membuka surat itu, lalu berbisik, “Jadi selama ini kau yang menulisnya?”", caution: "Jangan menanyakan hal sepele; pertanyaan harus menyentuh taruhan utama." },
  { id: "pintu-terbuka", type: "Kedatangan", name: "Pintu terbuka", formula: "Tokoh/suara yang tak diduga muncul di kalimat terakhir.", example: "Pintu berderit. Di ambangnya berdiri orang yang sudah tiga tahun dinyatakan mati.", caution: "Kedatangan harus disiapkan benihnya lebih awal agar tidak terasa curang." },
  { id: "isi-kotak", type: "Pengungkapan", name: "Isi kotak separuh", formula: "Tunjukkan benda/bukti, tahan maknanya sampai bab berikut.", example: "Di dasar kotak hanya ada satu foto. Wajah di foto itu wajahnya sendiri, sepuluh tahun lebih tua.", caution: "Pembaca harus paham kenapa benda itu penting sebelum bab ditutup." },
  { id: "hitung-mundur", type: "Bahaya", name: "Hitung mundur", formula: "Bahaya mendekat dan waktu hampir habis.", example: "Di luar, langkah-langkah itu berhenti tepat di depan pintu. Gagang pintu mulai berputar.", caution: "Bahaya harus nyata dan dekat, bukan ancaman kosong berulang." },
  { id: "dua-pilihan", type: "Pilihan", name: "Dua pilihan buruk", formula: "Tokoh harus memilih, dua-duanya menyakitkan, keputusan ditahan.", example: "Ia menatap adiknya, lalu menatap kunci di tangannya. Hanya satu yang bisa ia selamatkan.", caution: "Dua pilihan harus sama-sama masuk akal bagi tokoh, bukan pilihan palsu." },
  { id: "identitas", type: "Pembalikan", name: "Identitas terbongkar", formula: "Seseorang ternyata bukan siapa yang dikira.", example: "“Namaku bukan Rani,” katanya sambil melepas topengnya. “Kau sudah tahu itu sejak awal, kan?”", caution: "Pembalikan butuh petunjuk adil yang bisa dibaca ulang pembaca." },
  { id: "janji", type: "Pilihan", name: "Janji yang mengikat", formula: "Tokoh mengucapkan janji/sumpah yang konsekuensinya belum terlihat.", example: "“Baik,” katanya. “Besok pagi, aku yang akan membukanya. Apa pun isinya.”", caution: "Janji harus spesifik dan bertenggat agar pembaca menunggu." },
  { id: "pesan", type: "Pengungkapan", name: "Pesan tanpa pengirim", formula: "Pesan/catatan misterius tiba di akhir.", example: "Di bawah pintu terselip kertas tanpa nama: Jangan percaya orang yang menolongmu hari ini.", caution: "Isi pesan harus mengubah cara tokoh memandang adegan sebelumnya." },
  { id: "suara", type: "Kedatangan", name: "Suara yang dikenal", formula: "Suara dari masa lalu terdengar sebelum wujudnya terlihat.", example: "Lalu dari kegelapan terdengar suara yang sudah sepuluh tahun tidak ia dengar. “Pulanglah.”", caution: "Efektif bila suara itu punya sejarah emosional dengan tokoh." },
  { id: "gagal", type: "Pembalikan", name: "Kemenangan yang runtuh", formula: "Tokoh hampir berhasil, lalu satu detail membalikkan keadaan.", example: "Kunci itu akhirnya berputar. Tetapi ruangan di balik pintu sudah kosong, dan jendelanya terbuka lebar.", caution: "Kegagalan harus lahir dari sebab yang sudah ditanam, bukan kebetulan." },
  { id: "tenggat", type: "Bahaya", name: "Tenggat diumumkan", formula: "Batas waktu baru diumumkan di akhir bab.", example: "“Kau punya waktu sampai fajar,” kata penjaga itu. “Sesudah itu, tidak ada yang bisa menolongnya.”", caution: "Tenggat berikutnya harus benar-benar ditepati ceritanya." },
  { id: "pengakuan", type: "Pertanyaan", name: "Pengakuan terpotong", formula: "Pengakuan penting terpotong sebelum selesai.", example: "“Sebenarnya, malam itu aku yang—” Kalimatnya berhenti. Semua lampu padam.", caution: "Jangan dipakai berulang-ulang; pembaca cepat merasa dipermainkan." },
];

export const CLIFF_TYPES = [...new Set(CLIFF_PATTERNS.map((p) => p.type))];

export function filterCliffPatterns(query: string, type: string): CliffPattern[] {
  return CLIFF_PATTERNS.filter(
    (p) =>
      (!type || p.type === type) &&
      matchesH(query, `${p.type} ${p.name} ${p.formula} ${p.example}`),
  ).sort((a, b) => byTextH(a.type, b.type) || byTextH(a.name, b.name));
}

/* ============================================================
 * 2. Suara Tokoh & Dialog Tag (lokal)
 * ============================================================ */

export interface DialogueLine {
  speaker: string;
  text: string;
  tag: string;
}

const TAG_VERBS = [
  "kata", "tanya", "jawab", "sapa", "seru", "teriak", "bisik",
  "gumam", "desah", "bentak", "panggil", "sahut", "ujar", "celetuk",
  "keluh", "hardik", "tegur", "protes", "sindir", "bujuk", "tukas",
  "timpal", "sambung", "lanjut", "imbuh", "potong", "sela", "jerit",
  "pekik", "raung", "ratap", "rengek", "rintih", "mohon", "perintah",
  "larang", "ancam", "bantah", "sangkal", "tuduh", "ejek", "ledek",
  "puji", "canda", "gerutu", "dengus", "desis", "isak", "papar",
  "ungkap", "akui", "janji", "ingatkan", "desak", "tegas", "setuju",
  "berkata", "bertanya", "menjawab", "berbisik", "berteriak",
  "bergumam", "menegur", "memanggil", "menyapa", "berseru",
];

/** Baca dialog format: Nama: "..." / "..." kata Nama. / Nama berkata, "..." */
export function parseDialogue(text: string): DialogueLine[] {
  const lines: DialogueLine[] = [];
  for (const raw of text.split(/\n+/)) {
    const line = raw.trim();
    if (!line) continue;
    const named = line.match(/^([\p{L}][\p{L} .'-]{0,28}?)\s*:\s*["“]?(.+?)["”]?$/u);
    if (named && countWordsH(named[1]) <= 3 && !/[.!?]$/.test(named[1])) {
      lines.push({ speaker: named[1].trim(), text: named[2].trim(), tag: "" });
      continue;
    }
    const quoted = [...line.matchAll(/["“]([^"”]{1,400})["”]/g)];
    if (!quoted.length) continue;
    const outside = line.replace(/["“][^"”]*["”]/g, " ").trim();
    let speaker = "";
    let tag = "";
    const tagMatch = outside.match(
      new RegExp(`\\b(${TAG_VERBS.join("|")})\\s+([\\p{L}][\\p{L}'-]{1,24})`, "iu"),
    );
    const nameFirst = outside.match(
      new RegExp(`^([\\p{L}][\\p{L}'-]{1,24})\\s+(${TAG_VERBS.join("|")})\\b`, "iu"),
    );
    if (tagMatch) {
      tag = tagMatch[1].toLowerCase();
      speaker = tagMatch[2];
    } else if (nameFirst) {
      speaker = nameFirst[1];
      tag = nameFirst[2].toLowerCase();
    }
    for (const q of quoted) {
      lines.push({
        speaker: speaker || "Tanpa nama",
        text: q[1].trim(),
        tag,
      });
    }
  }
  return lines;
}

export interface VoiceProfile {
  speaker: string;
  lines: number;
  words: number;
  avgWordsPerLine: number;
  questionPct: number;
  exclaimPct: number;
  register: string;
  signatureWords: string[];
  catchphrases: string[];
  tags: string[];
  notes: string[];
}

export interface VoiceResult {
  totalLines: number;
  profiles: VoiceProfile[];
  similarPairs: { a: string; b: string; overlapPct: number }[];
  notes: string[];
  summary: string;
}

const FORMAL_MARKERS = ["saya", "anda", "mohon", "silakan", "terima kasih", "permisi", "hendaknya", "apakah"];
const CASUAL_MARKERS = ["aku", "kamu", "kau", "gw", "gue", "lu", "lo", "nggak", "gak", "banget", "dong", "sih", "deh", "nih", "tuh", "kok", "yaudah", "udah", "aja"];

export function analyzeVoices(text: string): VoiceResult {
  const lines = parseDialogue(text);
  const bySpeaker = new Map<string, DialogueLine[]>();
  for (const line of lines) {
    const arr = bySpeaker.get(line.speaker) ?? [];
    arr.push(line);
    bySpeaker.set(line.speaker, arr);
  }
  const speakers = [...bySpeaker.keys()].filter((s) => s !== "Tanpa nama");
  const wordSets = new Map<string, Set<string>>();
  for (const speaker of speakers) {
    const set = new Set<string>();
    for (const line of bySpeaker.get(speaker) ?? []) {
      for (const w of wordsOf(line.text)) {
        const n = normalizeH(w);
        if (n.length >= 3 && !STOP_ID.has(n)) set.add(n);
      }
    }
    wordSets.set(speaker, set);
  }

  const profiles: VoiceProfile[] = [...bySpeaker.entries()]
    .sort((a, b) => b[1].length - a[1].length)
    .map(([speaker, own]) => {
      const words = own.reduce((s, l) => s + countWordsH(l.text), 0);
      const questions = own.filter((l) => l.text.includes("?")).length;
      const exclaims = own.filter((l) => l.text.includes("!")).length;
      const joined = ` ${normalizeH(own.map((l) => l.text).join(" "))} `;
      const formal = FORMAL_MARKERS.reduce((s, m) => s + (joined.split(` ${m} `).length - 1), 0);
      const casual = CASUAL_MARKERS.reduce((s, m) => s + (joined.split(` ${m} `).length - 1), 0);
      const register =
        formal === 0 && casual === 0
          ? "Netral (belum ada penanda ragam)"
          : formal > casual * 1.5
            ? "Cenderung formal/sopan"
            : casual > formal * 1.5
              ? "Cenderung santai/akrab"
              : "Campuran formal-santai";
      // Kata khas: sering dipakai tokoh ini, jarang tokoh lain.
      const freq = new Map<string, number>();
      for (const line of own) {
        for (const w of wordsOf(line.text)) {
          const n = normalizeH(w);
          if (n.length >= 4 && !STOP_ID.has(n)) freq.set(n, (freq.get(n) ?? 0) + 1);
        }
      }
      const others = new Set<string>();
      for (const [other, set] of wordSets) {
        if (other !== speaker) for (const w of set) others.add(w);
      }
      const signatureWords = [...freq.entries()]
        .filter(([w, c]) => c >= 2 && !others.has(w))
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([w]) => w);
      // Frasa berulang 2-3 kata.
      const grams = new Map<string, number>();
      for (const line of own) {
        const ws = wordsOf(line.text).map(normalizeH);
        for (let i = 0; i + 1 < ws.length; i++) {
          const gram = `${ws[i]} ${ws[i + 1]}`;
          if (!STOP_ID.has(ws[i]) || !STOP_ID.has(ws[i + 1])) {
            grams.set(gram, (grams.get(gram) ?? 0) + 1);
          }
        }
      }
      const catchphrases = [...grams.entries()]
        .filter(([, c]) => c >= 2)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([g]) => g);
      const tags = [...new Set(own.map((l) => l.tag).filter(Boolean))];
      const notes: string[] = [];
      const avg = own.length ? Math.round((words / own.length) * 10) / 10 : 0;
      if (own.length >= 4 && avg > 22) {
        notes.push("Baris dialog panjang-panjang; tokoh ini terdengar seperti berpidato. Pecah dengan jeda gerak atau interupsi.");
      }
      if (own.length >= 4 && avg < 4) {
        notes.push("Baris sangat pendek terus-menerus; cocok untuk tokoh pendiam, asal tokoh lain tidak sama pendeknya.");
      }
      if (own.length >= 5 && signatureWords.length === 0 && catchphrases.length === 0) {
        notes.push("Belum ada kata/frasa khas. Beri satu-dua pilihan kata, panggilan, atau kebiasaan kalimat yang hanya milik tokoh ini.");
      }
      if (tags.length === 1 && own.length >= 5) {
        notes.push(`Dialog tag selalu "${tags[0]}". Variasikan dengan aksi (beat) agar tidak monoton.`);
      }
      return {
        speaker,
        lines: own.length,
        words,
        avgWordsPerLine: avg,
        questionPct: own.length ? Math.round((questions / own.length) * 100) : 0,
        exclaimPct: own.length ? Math.round((exclaims / own.length) * 100) : 0,
        register,
        signatureWords,
        catchphrases,
        tags,
        notes,
      };
    });

  const similarPairs: VoiceResult["similarPairs"] = [];
  for (let i = 0; i < speakers.length; i++) {
    for (let j = i + 1; j < speakers.length; j++) {
      const a = wordSets.get(speakers[i]) ?? new Set();
      const b = wordSets.get(speakers[j]) ?? new Set();
      if (a.size < 8 || b.size < 8) continue;
      const shared = [...a].filter((w) => b.has(w)).length;
      const overlapPct = Math.round((shared / Math.min(a.size, b.size)) * 100);
      if (overlapPct >= 55) {
        similarPairs.push({ a: speakers[i], b: speakers[j], overlapPct });
      }
    }
  }

  const notes: string[] = [];
  if (!lines.length) {
    notes.push('Belum ada dialog terbaca. Pakai format Nama: "..." atau "..." kata Nama, satu baris per ucapan.');
  }
  const unnamed = bySpeaker.get("Tanpa nama")?.length ?? 0;
  if (unnamed > 0) {
    notes.push(`${unnamed} ucapan tanpa nama pembicara terbaca; beri dialog tag atau format Nama: agar profil suaranya terpisah.`);
  }
  if (profiles.length >= 2) {
    const avgs = profiles.map((p) => p.avgWordsPerLine);
    if (Math.max(...avgs) - Math.min(...avgs) < 3) {
      notes.push("Panjang baris semua tokoh mirip. Bedakan ritme: satu tokoh ringkas, satu bertele-tele, satu suka bertanya.");
    }
  }
  for (const pair of similarPairs) {
    notes.push(`Kosakata ${pair.a} dan ${pair.b} tumpang tindih ${pair.overlapPct}%: suara mereka berisiko terdengar sama. Bedakan ragam, panggilan, dan topik favorit.`);
  }

  return {
    totalLines: lines.length,
    profiles,
    similarPairs,
    notes,
    summary: `${lines.length} ucapan dari ${profiles.length} pembicara terbaca.`,
  };
}

export interface DialogTagEntry {
  tag: string;
  emotion: "Netral" | "Lembut" | "Tegas" | "Marah" | "Sedih" | "Ragu" | "Gembira";
  when: string;
  example: string;
}

const DT = (
  tag: string, emotion: DialogTagEntry["emotion"], when: string, example: string,
): DialogTagEntry => ({ tag, emotion, when, example });

export const DIALOG_TAGS: DialogTagEntry[] = [
  DT("kata", "Netral", "Pilihan paling aman; tidak menarik perhatian dari isi ucapan.", "“Kita berangkat sekarang,” kata Rani."),
  DT("ujar", "Netral", "Ragam tulis, sedikit lebih formal daripada kata.", "“Hujan belum reda,” ujar Pak Haji."),
  DT("tanya", "Netral", "Untuk pertanyaan langsung.", "“Kau sudah makan?” tanya Ibu."),
  DT("jawab", "Netral", "Untuk jawaban langsung.", "“Sudah, tadi pagi,” jawab Bimo."),
  DT("sahut", "Netral", "Menjawab dari kejauhan atau menyela cepat.", "“Di sini!” sahutnya dari dapur."),
  DT("timpal", "Netral", "Menambah ucapan orang lain.", "“Dan jangan lupa payung,” timpal Sinta."),
  DT("sambung", "Netral", "Melanjutkan ucapan sendiri setelah jeda.", "“Lalu,” sambungnya, “ia pergi begitu saja.”"),
  DT("imbuh", "Netral", "Menambah keterangan pada ucapan sendiri.", "“Aku serius,” imbuhnya pelan."),
  DT("bisik", "Lembut", "Suara sangat pelan, rahasia atau takut terdengar.", "“Jangan bilang siapa-siapa,” bisiknya."),
  DT("gumam", "Lembut", "Bicara pelan tidak jelas, sering pada diri sendiri.", "“Aneh sekali,” gumamnya sambil menatap pintu."),
  DT("desah", "Lembut", "Ucapan disertai helaan napas; lelah atau lega.", "“Akhirnya selesai juga,” desahnya."),
  DT("sapa", "Lembut", "Menyapa dengan ramah.", "“Selamat pagi, Bu,” sapanya sambil tersenyum."),
  DT("bujuk", "Lembut", "Membujuk agar orang mau melakukan sesuatu.", "“Ayolah, sekali ini saja,” bujuknya."),
  DT("mohon", "Lembut", "Meminta dengan sangat, posisi lebih rendah.", "“Tolong, jangan pergi dulu,” mohonnya."),
  DT("tegas", "Tegas", "Menegaskan pendirian tanpa berteriak.", "“Keputusanku sudah bulat,” tegasnya."),
  DT("tegur", "Tegas", "Memperingatkan kesalahan orang lain.", "“Jangan ulangi lagi,” tegur Guru."),
  DT("larang", "Tegas", "Melarang secara langsung.", "“Kau tidak boleh masuk,” larangnya."),
  DT("perintah", "Tegas", "Memerintah; hati-hati, terasa kaku bila berlebihan.", "“Tutup pintunya,” perintah Kapten."),
  DT("desak", "Tegas", "Mendesak jawaban atau tindakan segera.", "“Jawab sekarang,” desaknya."),
  DT("bantah", "Tegas", "Menyangkal ucapan lawan bicara.", "“Itu tidak benar,” bantahnya cepat."),
  DT("bentak", "Marah", "Suara keras karena marah.", "“Diam!” bentaknya."),
  DT("teriak", "Marah", "Suara sangat keras, bisa marah atau memanggil jauh.", "“Berhenti!” teriaknya dari seberang jalan."),
  DT("hardik", "Marah", "Memarahi dengan keras dan kasar.", "“Pergi dari sini!” hardiknya."),
  DT("ancam", "Marah", "Mengancam konsekuensi buruk.", "“Kau akan menyesal,” ancamnya."),
  DT("sindir", "Marah", "Menyindir halus, makna berlawanan dengan kata.", "“Rajin sekali kau hari ini,” sindirnya."),
  DT("ejek", "Marah", "Mengejek untuk merendahkan.", "“Segitu saja beraninya?” ejeknya."),
  DT("keluh", "Sedih", "Mengeluh tentang keadaan yang berat.", "“Capek sekali rasanya,” keluhnya."),
  DT("ratap", "Sedih", "Meratapi kesedihan, ragam sastra.", "“Mengapa harus dia,” ratapnya."),
  DT("isak", "Sedih", "Bicara sambil menangis tertahan.", "“Aku tidak sanggup,” isaknya."),
  DT("rengek", "Sedih", "Meminta sambil mengeluh, sering anak-anak.", "“Sebentar lagi saja,” rengek adiknya."),
  DT("celetuk", "Gembira", "Ucapan spontan yang ringan/lucu.", "“Nah, itu baru benar!” celetuk Bimo."),
  DT("canda", "Gembira", "Bercanda, tidak serius.", "“Kau kalah lagi,” candanya sambil tertawa."),
  DT("seru", "Gembira", "Seruan kaget atau gembira.", "“Lihat, pelangi!” serunya."),
  DT("puji", "Gembira", "Memuji lawan bicara.", "“Tulisanmu bagus sekali,” pujinya."),
  DT("ragu", "Ragu", "Ucapan tidak yakin (tag dugaan; lebih baik tunjukkan lewat jeda).", "“Mungkin... besok saja,” katanya ragu."),
  DT("potong", "Tegas", "Memotong ucapan orang lain di tengah.", "“Cukup,” potongnya. “Kita dengar dulu alasannya.”"),
  DT("sela", "Netral", "Menyela dengan sopan di tengah pembicaraan.", "“Maaf,” selanya, “boleh aku menambahkan?”"),
  DT("akui", "Sedih", "Mengakui kesalahan atau kebenaran pahit.", "“Aku yang salah,” akuinya akhirnya."),
  DT("janji", "Lembut", "Mengucapkan janji.", "“Aku akan kembali,” janjinya."),
  DT("ingatkan", "Tegas", "Mengingatkan hal yang mungkin terlupa.", "“Besok tenggatnya,” ingatkannya."),
];

export const DIALOG_TAG_EMOTIONS = [...new Set(DIALOG_TAGS.map((t) => t.emotion))];

export function filterDialogTags(query: string, emotion: string): DialogTagEntry[] {
  return DIALOG_TAGS.filter(
    (t) =>
      (!emotion || t.emotion === emotion) &&
      matchesH(query, `${t.tag} ${t.emotion} ${t.when} ${t.example}`),
  ).sort((a, b) => byTextH(a.tag, b.tag));
}

/* ============================================================
 * 3. Sinopsis, Pitch & Query Letter (generator lokal)
 * ============================================================ */

export interface PitchInput {
  title: string;
  genre: string;
  protagonist: string;
  desire: string;
  obstacle: string;
  stakes: string;
  setting: string;
  twist: string;
  wordCount: string;
  authorName: string;
  target: string;
  comparable: string;
}

export interface PitchResult {
  logline: string;
  synopsisShort: string;
  synopsisLong: string;
  pitch30: string;
  queryId: string;
  queryEn: string;
  checklist: { label: string; ok: boolean }[];
  summary: string;
}

const fill = (value: string, fallback: string) => value.trim() || fallback;
const capFirst = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const noPeriod = (s: string) => s.trim().replace(/\.+$/, "");

export function generatePitch(input: PitchInput): PitchResult {
  const title = fill(input.title, "Judul Naskah");
  const genre = fill(input.genre, "fiksi");
  const hero = fill(input.protagonist, "tokoh utama");
  const desire = noPeriod(fill(input.desire, "mencapai tujuannya"));
  const obstacle = noPeriod(fill(input.obstacle, "rintangan yang makin berat"));
  const stakes = noPeriod(fill(input.stakes, "ia kehilangan segalanya"));
  const setting = noPeriod(fill(input.setting, "sebuah kota kecil"));
  const twist = noPeriod(input.twist);
  const words = fill(input.wordCount, "sekitar 60.000");
  const author = fill(input.authorName, "Nama Penulis");
  const target = fill(input.target, "Redaksi");
  const comparable = noPeriod(input.comparable);

  const logline = `Di ${setting}, ${hero} harus ${desire}, tetapi ${obstacle} — dan bila gagal, ${stakes}.`;
  const synopsisShort = [
    `${capFirst(hero)} hidup di ${setting} dengan satu keinginan yang tidak pernah padam: ${desire}.`,
    `Keinginan itu membawanya berhadapan dengan ${obstacle}, yang memaksanya memilih antara jalan aman dan jalan yang benar.`,
    twist
      ? `Di tengah perjuangan itu, satu kebenaran mengubah segalanya: ${twist}.`
      : `Setiap langkah mendekatkannya pada tujuan sekaligus menjauhkannya dari orang-orang yang ia sayangi.`,
    `Pada akhirnya, ${hero} harus memutuskan harga yang sanggup ia bayar, sebab bila ia gagal, ${stakes}.`,
  ].join(" ");
  const synopsisLong = [
    `Babak 1 — ${capFirst(hero)} diperkenalkan di ${setting}. Keinginannya jelas: ${desire}. Sebuah peristiwa pemicu memaksanya keluar dari kehidupan lamanya dan menerima tantangan yang tidak bisa ia tolak.`,
    `Babak 2 — Usaha demi usaha membawanya berhadapan dengan ${obstacle}. Ia sempat hampir berhasil, lalu jatuh lebih dalam: sekutu meragukannya, rencana awalnya runtuh, dan taruhan naik — bila gagal, ${stakes}. ${twist ? `Di titik terendah, terungkap bahwa ${twist}, yang memaksanya menyusun ulang seluruh rencananya.` : "Di titik terendah, ia menyadari cara lama tidak akan pernah cukup dan harus berubah."}`,
    `Babak 3 — Dengan pemahaman baru tentang dirinya, ${hero} menghadapi rintangan terbesarnya secara langsung. Pilihan terakhirnya menentukan apakah ia mendapatkan yang ia inginkan, yang ia butuhkan, atau kehilangan keduanya. Cerita ditutup dengan akibat pilihan itu bagi dirinya dan orang-orang di sekitarnya.`,
  ].join("\n\n");
  const pitch30 = `Halo, saya ${author}. Novel ${genre} saya, "${title}", bercerita tentang ${hero} di ${setting} yang harus ${desire}. Masalahnya, ${obstacle}. Kalau ia gagal, ${stakes}. ${comparable ? `Nadanya sejalan dengan ${comparable}, dengan suara saya sendiri. ` : ""}Naskahnya selesai, ${words} kata, dan siap dibaca.`;
  const queryId = [
    `Kepada Yth. ${target},`,
    ``,
    `Perkenalkan, saya ${author}. Saya mengajukan naskah novel ${genre} berjudul "${title}" (${words} kata, selesai) untuk dipertimbangkan.`,
    ``,
    logline,
    ``,
    synopsisShort,
    comparable
      ? `\nPembaca yang menikmati ${comparable} kemungkinan akan menyukai naskah ini, dengan pendekatan dan suara yang berbeda.`
      : ``,
    `Naskah ini belum pernah diterbitkan dan tidak sedang diajukan ke tempat lain pada saat surat ini dikirim (sesuaikan bila berbeda). Saya bersedia mengirimkan sinopsis lengkap dan bab contoh, atau naskah utuh, sesuai kebutuhan redaksi.`,
    ``,
    `Terima kasih atas waktu dan pertimbangannya.`,
    ``,
    `Hormat saya,`,
    author,
  ].filter((line, i, arr) => line !== "" || arr[i - 1] !== "").join("\n");
  const queryEn = [
    `Dear ${target},`,
    ``,
    `I am seeking representation/publication for "${title}", a completed ${genre} novel of ${words} words.`,
    ``,
    `[Replace this paragraph with your logline in English: who the protagonist is, what they want, what stands in their way, and what they stand to lose.]`,
    ``,
    comparable
      ? `It will appeal to readers of ${comparable}, while offering a distinct voice of its own.`
      : `[Optional: name one or two comparable titles and say how yours differs.]`,
    ``,
    `Thank you for your time and consideration. I would be glad to send sample chapters or the full manuscript.`,
    ``,
    `Sincerely,`,
    author,
  ].filter((line, i, arr) => line !== "" || arr[i - 1] !== "").join("\n");

  const checklist = [
    { label: "Judul naskah", ok: Boolean(input.title.trim()) },
    { label: "Genre jelas", ok: Boolean(input.genre.trim()) },
    { label: "Tokoh utama spesifik (nama + ciri)", ok: countWordsH(input.protagonist) >= 2 },
    { label: "Keinginan tokoh konkret", ok: countWordsH(input.desire) >= 3 },
    { label: "Rintangan utama", ok: countWordsH(input.obstacle) >= 3 },
    { label: "Taruhan bila gagal", ok: countWordsH(input.stakes) >= 3 },
    { label: "Latar tempat/waktu", ok: Boolean(input.setting.trim()) },
    { label: "Jumlah kata naskah", ok: Boolean(input.wordCount.trim()) },
    { label: "Nama penulis", ok: Boolean(input.authorName.trim()) },
    { label: "Tujuan pengajuan (penerbit/agen/platform)", ok: Boolean(input.target.trim()) },
  ];
  const done = checklist.filter((c) => c.ok).length;
  return {
    logline,
    synopsisShort,
    synopsisLong,
    pitch30,
    queryId,
    queryEn,
    checklist,
    summary: `Kelengkapan bahan pitch ${done}/${checklist.length}. Sinopsis pendek ${countWordsH(synopsisShort)} kata.`,
  };
}

/* ============================================================
 * 4. Riset, Sitasi & Daftar Pustaka (APA/MLA/Chicago lokal)
 * ============================================================ */

export type CitationType = "buku" | "jurnal" | "bab-buku" | "situs" | "skripsi";
export type CitationStyle = "APA" | "MLA" | "Chicago AD" | "Chicago NB";

export interface CitationInput {
  type: CitationType;
  /** Satu penulis per baris: "Belakang, Nama Depan". */
  authors: string;
  year: string;
  title: string;
  /** Jurnal / nama situs / universitas / buku induk. */
  source: string;
  publisher: string;
  city: string;
  editor: string;
  volume: string;
  issue: string;
  pages: string;
  edition: string;
  /** DOI atau alamat halaman sebagai teks saja. */
  identifier: string;
  accessed: string;
}

export interface CitationResult {
  apa: string;
  mla: string;
  chicagoAd: string;
  chicagoNb: string;
  inText: { apa: string; mla: string; chicagoAd: string };
  notes: string[];
}

interface AuthorName { last: string; first: string }

export function parseAuthors(raw: string): AuthorName[] {
  return raw
    .split(/\n|;/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((line) => {
      if (line.includes(",")) {
        const [last, ...rest] = line.split(",");
        return { last: last.trim(), first: rest.join(",").trim() };
      }
      const parts = line.split(/\s+/);
      if (parts.length === 1) return { last: parts[0], first: "" };
      return { last: parts[parts.length - 1], first: parts.slice(0, -1).join(" ") };
    });
}

function initials(first: string): string {
  return first
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((p) => `${p[0].toUpperCase()}.`)
    .join(" ");
}

function apaAuthors(authors: AuthorName[]): string {
  const parts = authors.map((a) =>
    a.first ? `${a.last}, ${initials(a.first)}` : a.last,
  );
  if (parts.length <= 1) return parts[0] ?? "";
  return `${parts.slice(0, -1).join(", ")}, & ${parts[parts.length - 1]}`;
}

function mlaAuthors(authors: AuthorName[]): string {
  if (!authors.length) return "";
  const [first, ...rest] = authors;
  const head = first.first ? `${first.last}, ${first.first}` : first.last;
  if (!rest.length) return head;
  if (rest.length === 1) {
    const other = rest[0].first ? `${rest[0].first} ${rest[0].last}` : rest[0].last;
    return `${head}, and ${other}`;
  }
  return `${head}, et al.`;
}

function chicagoAuthors(authors: AuthorName[]): string {
  if (!authors.length) return "";
  const parts = authors.map((a, i) => {
    if (i === 0) return a.first ? `${a.last}, ${a.first}` : a.last;
    return a.first ? `${a.first} ${a.last}` : a.last;
  });
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return `${parts[0]}, and ${parts[1]}`;
  return `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`;
}

/** APA: judul artikel/buku sentence case (kasar, kata pertama + nama diri). */
export function sentenceCase(title: string): string {
  const words = title.trim().split(/\s+/);
  return words
    .map((word, i) => {
      if (i === 0) return capFirst(word.toLowerCase());
      if (/^[A-Z][a-z]+$/.test(word) && i > 0 && words[i - 1].endsWith(":")) {
        return capFirst(word.toLowerCase());
      }
      // Nama diri yang sudah kapital di tengah dipertahankan bila
      // bukan kata umum; heuristik sederhana: pertahankan apa adanya
      // hanya bila mengandung huruf kapital kedua (mis. McDonald).
      if (/[A-Z]/.test(word.slice(1))) return word;
      return word.toLowerCase();
    })
    .join(" ")
    .replace(/:\s*([a-z])/g, (_, c: string) => `: ${c.toUpperCase()}`);
}

export function titleCase(title: string): string {
  const small = new Set(["dan", "di", "ke", "dari", "yang", "untuk", "pada", "the", "a", "an", "of", "in", "on", "and", "or", "to"]);
  return title
    .trim()
    .split(/\s+/)
    .map((word, i) =>
      i > 0 && small.has(word.toLowerCase()) ? word.toLowerCase() : capFirst(word.toLowerCase()),
    )
    .join(" ");
}

const dot = (s: string) => (s.trim() ? `${noPeriod(s.trim())}.` : "");

export function formatCitation(input: CitationInput): CitationResult {
  const authors = parseAuthors(input.authors);
  const year = input.year.trim() || "t.t.";
  const title = input.title.trim();
  const source = input.source.trim();
  const publisher = input.publisher.trim();
  const city = input.city.trim();
  const editor = input.editor.trim();
  const volume = input.volume.trim();
  const issue = input.issue.trim();
  const pages = input.pages.trim();
  const edition = input.edition.trim();
  const identifier = input.identifier.trim();
  const accessed = input.accessed.trim();
  const notes: string[] = [];

  if (!authors.length) notes.push("Penulis kosong: sitasi dimulai dari judul (periksa aturan gaya untuk karya tanpa penulis).");
  if (!/^\d{4}$/.test(input.year.trim())) notes.push("Tahun belum 4 digit; untuk karya tanpa tahun APA memakai (n.d.), sesuaikan manual.");
  if (input.type === "jurnal" && !volume) notes.push("Artikel jurnal lazimnya mencantumkan volume; isi bila ada.");
  if (input.type === "jurnal" && !pages) notes.push("Rentang halaman artikel belum diisi.");
  if (input.type === "situs" && !accessed) notes.push("Sumber situs: cantumkan tanggal akses, terutama untuk Chicago/MLA.");
  if (title && title === title.toUpperCase()) notes.push("Judul semua huruf kapital: periksa ejaan nama diri sesudah diubah otomatis.");

  const apaA = apaAuthors(authors);
  const mlaA = mlaAuthors(authors);
  const chiA = chicagoAuthors(authors);
  const apaTitle = sentenceCase(title);
  const tcTitle = titleCase(title);
  const tcSource = titleCase(source);

  let apa = "";
  let mla = "";
  let chicagoAd = "";
  let chicagoNb = "";

  if (input.type === "buku") {
    apa = [dot(apaA), `(${year}).`, dot(edition ? `${apaTitle} (${edition})` : apaTitle), dot(publisher)].filter(Boolean).join(" ");
    mla = [dot(mlaA), dot(tcTitle), [publisher, year].filter(Boolean).join(", ") + "."].filter(Boolean).join(" ");
    chicagoAd = [dot(chiA), dot(year), dot(tcTitle), dot([city, publisher].filter(Boolean).join(": "))].filter(Boolean).join(" ");
    chicagoNb = [dot(chiA), dot(tcTitle), dot([city, publisher, year].filter(Boolean).join(": ").replace(/: ([^:]*)$/, ", $1"))].filter(Boolean).join(" ");
  } else if (input.type === "jurnal") {
    const volIssue = volume ? (issue ? `${volume}(${issue})` : volume) : "";
    apa = [
      dot(apaA), `(${year}).`, dot(apaTitle),
      dot([tcSource, volIssue, pages].filter(Boolean).join(", ")),
      // DOI ditampilkan sebagai teks saja (tanpa tautan keluar).
      identifier ? dot(identifier.startsWith("10.") ? `doi: ${identifier}` : identifier) : "",
    ].filter(Boolean).join(" ");
    mla = [
      dot(mlaA), title ? `"${tcTitle}."` : "",
      dot([tcSource, volume ? `vol. ${volume}` : "", issue ? `no. ${issue}` : "", year, pages ? `pp. ${pages}` : ""].filter(Boolean).join(", ")),
    ].filter(Boolean).join(" ");
    chicagoAd = [
      dot(chiA), dot(year), title ? `"${tcTitle}."` : "",
      dot([tcSource, volume, issue ? `(${issue})` : "", pages ? `: ${pages}` : ""].filter(Boolean).join(" ").replace(" :", ":")),
    ].filter(Boolean).join(" ");
    chicagoNb = [
      dot(chiA), title ? `"${tcTitle}."` : "",
      dot([tcSource, volume, issue ? `no. ${issue} (${year})` : `(${year})`, pages].filter(Boolean).join(" ").replace(/ (\d+-\d+)$/, ": $1")),
    ].filter(Boolean).join(" ");
  } else if (input.type === "bab-buku") {
    apa = [
      dot(apaA), `(${year}).`, dot(apaTitle),
      dot([editor ? `Dalam ${editor} (Ed.), ${sentenceCase(source)}` : sentenceCase(source), pages ? `(hlm. ${pages})` : ""].filter(Boolean).join(" ")),
      dot(publisher),
    ].filter(Boolean).join(" ");
    mla = [
      dot(mlaA), title ? `"${tcTitle}."` : "",
      dot([tcSource, editor ? `edited by ${editor}` : "", publisher, year, pages ? `pp. ${pages}` : ""].filter(Boolean).join(", ")),
    ].filter(Boolean).join(" ");
    chicagoAd = [
      dot(chiA), dot(year), title ? `"${tcTitle}."` : "",
      dot([`Dalam ${tcSource}`, editor ? `diedit oleh ${editor}` : "", pages].filter(Boolean).join(", ")),
      dot([city, publisher].filter(Boolean).join(": ")),
    ].filter(Boolean).join(" ");
    chicagoNb = [
      dot(chiA), title ? `"${tcTitle}."` : "",
      dot([`Dalam ${tcSource}`, editor ? `diedit oleh ${editor}` : "", pages].filter(Boolean).join(", ")),
      dot([city, publisher, year].filter(Boolean).join(": ").replace(/: ([^:]*)$/, ", $1")),
    ].filter(Boolean).join(" ");
  } else if (input.type === "skripsi") {
    apa = [
      dot(apaA), `(${year}).`, dot(apaTitle),
      dot([source ? `[Skripsi, ${source}]` : "[Skripsi]"].join(" ")),
    ].filter(Boolean).join(" ");
    mla = [
      dot(mlaA), dot(tcTitle), dot([source, year, "Skripsi"].filter(Boolean).join(", ")),
    ].filter(Boolean).join(" ");
    chicagoAd = [
      dot(chiA), dot(year), title ? `"${tcTitle}."` : "", dot(["Skripsi", source].filter(Boolean).join(", ")),
    ].filter(Boolean).join(" ");
    chicagoNb = [
      dot(chiA), title ? `"${tcTitle}."` : "", dot(["Skripsi", source, year].filter(Boolean).join(", ")),
    ].filter(Boolean).join(" ");
  } else {
    // situs
    apa = [
      dot(apaA), `(${year}).`, dot(apaTitle), dot(tcSource),
      identifier ? dot(identifier) : "",
    ].filter(Boolean).join(" ");
    mla = [
      dot(mlaA), title ? `"${tcTitle}."` : "",
      dot([tcSource, year, identifier, accessed ? `Diakses ${accessed}` : ""].filter(Boolean).join(", ")),
    ].filter(Boolean).join(" ");
    chicagoAd = [
      dot(chiA), dot(year), title ? `"${tcTitle}."` : "",
      dot([tcSource, identifier, accessed ? `Diakses ${accessed}` : ""].filter(Boolean).join(". ")),
    ].filter(Boolean).join(" ");
    chicagoNb = [
      dot(chiA), title ? `"${tcTitle}."` : "",
      dot([tcSource, year, identifier, accessed ? `Diakses ${accessed}` : ""].filter(Boolean).join(". ")),
    ].filter(Boolean).join(" ");
  }

  const firstLast = authors[0]?.last ?? titleCase(title).split(" ").slice(0, 3).join(" ");
  const inText = {
    apa:
      authors.length >= 3
        ? `(${firstLast} et al., ${year})`
        : authors.length === 2
          ? `(${authors[0].last} & ${authors[1].last}, ${year})`
          : `(${firstLast}, ${year})`,
    mla: (() => {
      const page = pages.split("-")[0].trim();
      const who = authors.length >= 3
        ? `${firstLast} et al.`
        : authors.length === 2
          ? `${authors[0].last} and ${authors[1].last}`
          : firstLast;
      return page ? `(${who} ${page})` : `(${who})`;
    })(),
    chicagoAd:
      authors.length >= 4
        ? `(${firstLast} et al. ${year})`
        : `(${authors.map((a) => a.last).join(" dan ") || firstLast} ${year})`,
  };

  return { apa, mla, chicagoAd, chicagoNb, inText, notes };
}

export function sortBibliography(entries: string[]): string[] {
  return [...entries].filter(Boolean).sort(byTextH);
}

/* ============================================================
 * 5. Ekstrak Kosakata dari Teks Bacaan -> Flashcard
 * ============================================================ */

export interface VocabCandidate {
  word: string;
  count: number;
  /** 0-100: makin tinggi makin layak dipelajari (jarang + panjang). */
  score: number;
  context: string;
  capitalized: boolean;
}

export function extractVocabulary(
  text: string,
  lang: string,
  limit = 80,
): VocabCandidate[] {
  const sentences = splitSentences(text);
  const freq = new Map<string, { count: number; capitalized: boolean; display: string }>();
  for (const raw of wordsOf(text)) {
    const word = normalizeH(raw).replace(/^[-']+|[-']+$/g, "");
    if (word.length < 4) continue;
    if (!/^[a-zà-ÿ'-]+$/.test(word)) continue;
    if (isStopword(word, lang)) continue;
    const entry = freq.get(word) ?? { count: 0, capitalized: false, display: word };
    entry.count += 1;
    if (/^[A-ZÀ-Þ]/.test(raw)) entry.capitalized = true;
    freq.set(word, entry);
  }
  const rows: VocabCandidate[] = [...freq.entries()].map(([word, entry]) => {
    const context =
      sentences.find((s) => normalizeH(s).includes(word))?.slice(0, 220) ?? "";
    const rarity = entry.count === 1 ? 42 : entry.count === 2 ? 30 : entry.count <= 4 ? 18 : 6;
    const lengthBonus = Math.min(34, Math.max(0, (word.length - 4) * 6));
    const affixBonus = /^(me|ber|ter|pe|ke|se|di)/.test(word) && lang === "id" ? 8 : 0;
    const properPenalty = entry.capitalized && entry.count === 1 ? -18 : 0;
    return {
      word,
      count: entry.count,
      score: Math.max(1, Math.min(100, rarity + lengthBonus + affixBonus + properPenalty)),
      context,
      capitalized: entry.capitalized,
    };
  });
  return rows
    .sort((a, b) => b.score - a.score || byTextH(a.word, b.word))
    .slice(0, limit);
}

export function filterVocabulary(
  rows: VocabCandidate[],
  query: string,
  sort: "skor" | "az" | "sering" | "jarang",
): VocabCandidate[] {
  const filtered = rows.filter((r) => matchesH(query, `${r.word} ${r.context}`));
  if (sort === "az") return filtered.sort((a, b) => byTextH(a.word, b.word));
  if (sort === "sering") return filtered.sort((a, b) => b.count - a.count || byTextH(a.word, b.word));
  if (sort === "jarang") return filtered.sort((a, b) => a.count - b.count || b.score - a.score);
  return filtered.sort((a, b) => b.score - a.score || byTextH(a.word, b.word));
}

/* ============================================================
 * 6. Kuis Pemahaman Teks (lokal, deterministik)
 * ============================================================ */

export interface QuizQuestion {
  id: string;
  type: "Rumpang" | "Detail" | "Benar-Salah" | "Urutan" | "Sebab-Akibat" | "Tokoh";
  prompt: string;
  options: string[];
  answerIndex: number;
  explanation: string;
}

function seededRandom(seedText: string): () => number {
  let seed = 2166136261;
  for (let i = 0; i < seedText.length; i++) {
    seed ^= seedText.charCodeAt(i);
    seed = Math.imul(seed, 16777619);
  }
  return () => {
    seed = Math.imul(seed ^ (seed >>> 15), 2246822507);
    seed = Math.imul(seed ^ (seed >>> 13), 3266489909);
    return ((seed ^= seed >>> 16) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: T[], rand: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function makeOptions(
  correct: string,
  distractors: string[],
  rand: () => number,
): { options: string[]; answerIndex: number } {
  const unique = [...new Set(distractors.filter((d) => d && d !== correct))].slice(0, 3);
  const options = shuffled([correct, ...unique], rand);
  return { options, answerIndex: options.indexOf(correct) };
}

export function generateQuiz(text: string, count = 8): QuizQuestion[] {
  const clean = text.trim();
  const sentences = splitSentences(clean).filter((s) => countWordsH(s) >= 5);
  const rand = seededRandom(clean.slice(0, 400));
  const questions: QuizQuestion[] = [];
  if (!sentences.length) return questions;
  const vocab = extractVocabulary(clean, "id", 60).map((v) => v.word);
  const names = [
    ...new Set(
      (clean.match(/(?<=[.!?]\s+|^|\s)([A-ZÀ-Þ][a-zà-ÿ]{2,})(?=\s)/g) ?? [])
        .map((n) => n.trim())
        .filter((n) => !STOP_ID.has(normalizeH(n))),
    ),
  ];
  const numbers = [...new Set(clean.match(/\b\d[\d.,]*\b/g) ?? [])];
  const order = shuffled(sentences.map((_, i) => i), rand);

  // Rumpang kata kunci.
  for (const idx of order) {
    if (questions.filter((q) => q.type === "Rumpang").length >= 3) break;
    const sentence = sentences[idx];
    const candidates = wordsOf(sentence)
      .map(normalizeH)
      .filter((w) => w.length >= 5 && !STOP_ID.has(w) && vocab.includes(w));
    if (!candidates.length) continue;
    const target = candidates[Math.floor(rand() * candidates.length)];
    const promptSentence = sentence.replace(
      new RegExp(`\\b${target}\\b`, "i"),
      "_____",
    );
    if (promptSentence === sentence) continue;
    const distractors = shuffled(vocab.filter((w) => w !== target), rand).slice(0, 3);
    if (distractors.length < 3) continue;
    const { options, answerIndex } = makeOptions(target, distractors, rand);
    questions.push({
      id: `rumpang-${idx}`,
      type: "Rumpang",
      prompt: `Kata yang tepat untuk melengkapi kalimat dari teks: "${promptSentence}"`,
      options,
      answerIndex,
      explanation: `Kalimat aslinya: "${sentence}"`,
    });
  }

  // Detail angka/nama.
  for (const idx of order) {
    if (questions.some((q) => q.type === "Detail")) break;
    const sentence = sentences[idx];
    const number = sentence.match(/\b\d[\d.,]*\b/)?.[0];
    if (number && numbers.length >= 2) {
      const fake = [String(Number(number.replace(/[.,]/g, "")) + 3), String(Math.max(1, Number(number.replace(/[.,]/g, "")) - 2)), ...numbers.filter((n) => n !== number)];
      const { options, answerIndex } = makeOptions(number, fake, rand);
      questions.push({
        id: `detail-${idx}`,
        type: "Detail",
        prompt: `Menurut teks, angka yang tepat: "${sentence.replace(number, "_____")}"`,
        options,
        answerIndex,
        explanation: `Teks menyebut: "${sentence}"`,
      });
      break;
    }
  }

  // Benar-Salah: pernyataan persis vs diubah negasinya/angkanya.
  for (const idx of order) {
    if (questions.filter((q) => q.type === "Benar-Salah").length >= 2) break;
    const sentence = sentences[idx];
    if (countWordsH(sentence) > 26) continue;
    const makeFalse = questions.filter((q) => q.type === "Benar-Salah").length === 1;
    let statement = sentence;
    if (makeFalse) {
      if (/\btidak\b/i.test(sentence)) statement = sentence.replace(/\btidak\s+/i, "");
      else if (/\bbelum\b/i.test(sentence)) statement = sentence.replace(/\bbelum\b/i, "sudah");
      else if (/\b\d+\b/.test(sentence)) {
        statement = sentence.replace(/\b(\d+)\b/, (m) => String(Number(m) + 7));
      } else {
        statement = sentence.replace(/\b(adalah|merupakan)\b/i, "bukanlah");
        if (statement === sentence) continue;
      }
    }
    questions.push({
      id: `bs-${idx}-${makeFalse ? "s" : "b"}`,
      type: "Benar-Salah",
      prompt: `Pernyataan berikut sesuai teks? "${statement}"`,
      options: ["Benar, sesuai teks", "Salah, tidak sesuai teks"],
      answerIndex: makeFalse ? 1 : 0,
      explanation: makeFalse
        ? `Teks aslinya berbunyi: "${sentence}"`
        : "Pernyataan itu persis seperti tertulis di teks.",
    });
  }

  // Sebab-akibat.
  for (const idx of order) {
    if (questions.some((q) => q.type === "Sebab-Akibat")) break;
    const sentence = sentences[idx];
    const karena = sentence.match(/^(.+?)\s+karena\s+(.+)$/i);
    const sehingga = sentence.match(/^(.+?)\s+sehingga\s+(.+)$/i);
    if (karena) {
      const correct = noPeriod(karena[2]);
      const distractors = shuffled(
        sentences.filter((s) => s !== sentence).map((s) => noPeriod(s).slice(0, 90)),
        rand,
      ).slice(0, 3);
      if (distractors.length < 2) continue;
      const { options, answerIndex } = makeOptions(correct, distractors, rand);
      questions.push({
        id: `sebab-${idx}`,
        type: "Sebab-Akibat",
        prompt: `Menurut teks, mengapa ${noPeriod(karena[1]).replace(/^[A-Z]/, (c) => c.toLowerCase())}?`,
        options,
        answerIndex,
        explanation: `Kalimat aslinya: "${sentence}"`,
      });
    } else if (sehingga) {
      const correct = noPeriod(sehingga[2]);
      const distractors = shuffled(
        sentences.filter((s) => s !== sentence).map((s) => noPeriod(s).slice(0, 90)),
        rand,
      ).slice(0, 3);
      if (distractors.length < 2) continue;
      const { options, answerIndex } = makeOptions(correct, distractors, rand);
      questions.push({
        id: `akibat-${idx}`,
        type: "Sebab-Akibat",
        prompt: `Menurut teks, apa akibatnya: "${noPeriod(sehingga[1])} sehingga _____"?`,
        options,
        answerIndex,
        explanation: `Kalimat aslinya: "${sentence}"`,
      });
    }
  }

  // Tokoh pelaku.
  if (names.length >= 3) {
    for (const idx of order) {
      if (questions.some((q) => q.type === "Tokoh")) break;
      const sentence = sentences[idx];
      const subject = names.find((n) => sentence.startsWith(`${n} `));
      if (!subject) continue;
      const rest = sentence.slice(subject.length).trim();
      const { options, answerIndex } = makeOptions(
        subject,
        shuffled(names.filter((n) => n !== subject), rand).slice(0, 3),
        rand,
      );
      questions.push({
        id: `tokoh-${idx}`,
        type: "Tokoh",
        prompt: `Siapa yang ${rest.replace(/\.+$/, "")}?`,
        options,
        answerIndex,
        explanation: `Kalimat aslinya: "${sentence}"`,
      });
    }
  }

  // Urutan tiga kalimat berurutan.
  if (sentences.length >= 4) {
    const start = Math.floor(rand() * (sentences.length - 2));
    const trio = sentences.slice(start, start + 3).map((s) => s.slice(0, 80));
    const label = (perm: number[]) =>
      perm.map((n) => `${"ABC"[n]}`).join(" → ");
    const correctPerm = [0, 1, 2];
    const wrongPerms = [[1, 0, 2], [0, 2, 1], [2, 1, 0]];
    const { options, answerIndex } = makeOptions(
      label(correctPerm),
      wrongPerms.map(label),
      rand,
    );
    questions.push({
      id: `urutan-${start}`,
      type: "Urutan",
      prompt:
        `Urutkan tiga potongan teks ini sesuai urutan aslinya.\n` +
        trio.map((s, i) => `${"ABC"[i]}. ${s}`).join("\n"),
      options,
      answerIndex,
      explanation: "Urutan aslinya A → B → C seperti tertulis berurutan di teks.",
    });
  }

  // Tambah rumpang bila soal masih kurang.
  let guard = 0;
  while (questions.length < Math.min(count, 4) && guard < order.length) {
    const idx = order[guard++];
    if (questions.some((q) => q.id === `rumpang-${idx}`)) continue;
    const sentence = sentences[idx];
    const candidates = wordsOf(sentence)
      .map(normalizeH)
      .filter((w) => w.length >= 4 && !STOP_ID.has(w));
    if (!candidates.length) continue;
    const target = candidates[0];
    const promptSentence = sentence.replace(new RegExp(`\\b${target}\\b`, "i"), "_____");
    if (promptSentence === sentence) continue;
    const distractors = shuffled(vocab.filter((w) => w !== target), rand).slice(0, 3);
    if (distractors.length < 3) continue;
    const { options, answerIndex } = makeOptions(target, distractors, rand);
    questions.push({
      id: `rumpang-${idx}`,
      type: "Rumpang",
      prompt: `Kata yang tepat untuk melengkapi kalimat dari teks: "${promptSentence}"`,
      options,
      answerIndex,
      explanation: `Kalimat aslinya: "${sentence}"`,
    });
  }

  return shuffled(questions, rand).slice(0, count);
}

export function quizScore(questions: QuizQuestion[], answers: (number | null)[]): {
  correct: number;
  total: number;
  pct: number;
} {
  const correct = questions.filter((q, i) => answers[i] === q.answerIndex).length;
  return {
    correct,
    total: questions.length,
    pct: questions.length ? Math.round((correct / questions.length) * 100) : 0,
  };
}

/* ============================================================
 * 7. False Friends, Phrasal Verbs & Irregular Verbs
 * Dataset subset native: arti Indonesia + contoh ditulis
 * AKSPEN. False friends = kata Inggris yang mirip kata
 * Indonesia tetapi artinya berbeda.
 * ============================================================ */

export type EnglishSetKind = "False Friends" | "Phrasal Verbs" | "Irregular Verbs";

export interface EnglishEntry {
  id: string;
  kind: EnglishSetKind;
  /** Kata/frasa Inggris (untuk irregular: bentuk dasar). */
  head: string;
  /** Bentuk lain: past/participle, atau kata Indonesia yang mirip. */
  forms: string;
  meaning: string;
  trap: string;
  example: string;
  exampleId: string;
  level: "A2" | "B1" | "B2";
}

const FF = (
  head: string, lookalike: string, meaning: string, trap: string,
  example: string, exampleId: string, level: EnglishEntry["level"] = "B1",
): EnglishEntry => ({
  id: `ff-${head.replace(/\s+/g, "-")}`,
  kind: "False Friends",
  head,
  forms: `mirip: ${lookalike}`,
  meaning,
  trap,
  example,
  exampleId,
  level,
});

const PV = (
  head: string, meaning: string, example: string, exampleId: string,
  level: EnglishEntry["level"] = "B1", trap = "Arti frasa tidak bisa ditebak dari kata per kata.",
): EnglishEntry => ({
  id: `pv-${head.replace(/\s+/g, "-")}`,
  kind: "Phrasal Verbs",
  head,
  forms: "kata kerja + partikel",
  meaning,
  trap,
  example,
  exampleId,
  level,
});

const IV = (
  base: string, past: string, participle: string, meaning: string,
  example: string, exampleId: string, level: EnglishEntry["level"] = "A2",
): EnglishEntry => ({
  id: `iv-${base}`,
  kind: "Irregular Verbs",
  head: base,
  forms: `${base} – ${past} – ${participle}`,
  meaning,
  trap: "Bentuk lampau tidak memakai akhiran -ed.",
  example,
  exampleId,
  level,
});

export const ENGLISH_SET: EnglishEntry[] = [
  // False friends
  FF("actually", "aktual", "sebenarnya, sebetulnya", "Actually bukan aktual (terkini/nyata saat ini).", "Actually, I have read that novel twice.", "Sebenarnya, aku sudah membaca novel itu dua kali."),
  FF("eventually", "eventual / akhirnya acara", "pada akhirnya, lambat laun", "Eventually bukan mungkin/tergantung keadaan.", "Eventually, she finished her first book.", "Pada akhirnya, ia menyelesaikan buku pertamanya."),
  FF("library", "libreri / toko buku", "perpustakaan", "Library bukan toko buku; toko buku adalah bookstore.", "We borrowed three books from the library.", "Kami meminjam tiga buku dari perpustakaan.", "A2"),
  FF("sensible", "sensibel / peka", "masuk akal, bijaksana", "Sensible bukan peka; peka adalah sensitive.", "That is a sensible plan for a beginner writer.", "Itu rencana yang masuk akal untuk penulis pemula.", "B2"),
  FF("sensitive", "sensitif", "peka, mudah tersinggung/terpengaruh", "Sensitive memang peka; jangan tertukar dengan sensible.", "He is sensitive to criticism.", "Ia peka terhadap kritik."),
  FF("pretend", "pretensi / berlagak sok", "berpura-pura", "Pretend bukan menuntut/mengaku berhak.", "The children pretend to be pirates.", "Anak-anak itu berpura-pura menjadi bajak laut.", "A2"),
  FF("assist", "asisten", "membantu", "Assist adalah kata kerja membantu, bukan orangnya.", "Can you assist me with this paragraph?", "Bisakah kau membantuku dengan paragraf ini?"),
  FF("attend", "atensi / perhatian", "menghadiri, mengikuti", "Attend bukan memperhatikan saja; artinya hadir.", "She attends a writing class every week.", "Ia mengikuti kelas menulis setiap minggu."),
  FF("demand", "demam", "menuntut, permintaan (ekonomi)", "Demand tidak ada hubungannya dengan demam (fever).", "Readers demand a sequel.", "Pembaca menuntut sekuel.", "B2"),
  FF("fabric", "pabrik", "kain, bahan tekstil", "Fabric bukan pabrik; pabrik adalah factory.", "This fabric is soft and light.", "Kain ini lembut dan ringan."),
  FF("factory", "faktori", "pabrik", "Pasangan fabric: factory-lah yang berarti pabrik.", "The paper factory is near the river.", "Pabrik kertas itu dekat sungai.", "A2"),
  FF("gymnasium", "gimnasium / sekolah", "gedung olahraga, tempat senam", "Di Inggris-Amerika gymnasium (gym) adalah tempat olahraga, bukan sekolah menengah.", "The school gymnasium is full today.", "Gedung olahraga sekolah penuh hari ini.", "B2"),
  FF("lecture", "lektur / bacaan", "kuliah, ceramah", "Lecture bukan bacaan; bacaan adalah reading.", "The lecture about poetry starts at nine.", "Kuliah tentang puisi mulai pukul sembilan."),
  FF("novel", "novel", "novel; juga: baru dan tidak biasa (kata sifat)", "Sebagai kata sifat novel berarti baru/unik, bukan hanya buku.", "She found a novel way to open the story.", "Ia menemukan cara baru untuk membuka cerita."),
  FF("parents", "parent / kerabat", "orang tua (ayah-ibu)", "Parents bukan kerabat umum; kerabat adalah relatives.", "Her parents support her writing.", "Orang tuanya mendukung kegiatan menulisnya.", "A2"),
  FF("relatives", "relatif", "kerabat, sanak saudara", "Relatives bukan relatif (relative sebagai kata sifat).", "Many relatives came to the wedding.", "Banyak kerabat datang ke pernikahan itu."),
  FF("realize", "realisasi / mewujudkan", "menyadari; juga mewujudkan", "Arti paling sering: menyadari, bukan mewujudkan rencana.", "I realized the ending was too sudden.", "Aku menyadari akhir ceritanya terlalu mendadak."),
  FF("resume", "resume / ringkasan", "melanjutkan kembali; CV (kata benda, résumé)", "Sebagai kata kerja resume berarti melanjutkan.", "We resume the lesson after the break.", "Kita melanjutkan pelajaran setelah istirahat.", "B2"),
  FF("succeed", "sukses (kata sifat)", "berhasil; menggantikan", "Succeed kata kerja; sukses kata sifat adalah successful.", "She succeeded in publishing her poem.", "Ia berhasil menerbitkan puisinya."),
  FF("support", "suporter", "mendukung; dukungan", "Support bukan penonton; penonton pendukung adalah supporter/fan.", "Friends support each other here.", "Teman-teman saling mendukung di sini.", "A2"),
  FF("sympathetic", "simpatik / menarik", "penuh simpati, ikut merasakan", "Sympathetic bukan menarik/menyenangkan; itu likeable.", "She was sympathetic when I lost my draft.", "Ia ikut prihatin ketika drafku hilang.", "B2"),
  FF("transparent", "transparan", "tembus pandang; terbuka/jelas", "Selain tembus pandang, transparent juga berarti terbuka soal proses.", "The editor was transparent about the fees.", "Editor itu terbuka soal biayanya.", "B2"),
  FF("billion", "biliun", "miliar (1.000.000.000)", "Billion dalam Inggris modern adalah miliar, bukan triliun.", "A billion stars fill the sky.", "Semiliar bintang memenuhi langit."),
  FF("chef", "chef / kepala", "juru masak profesional", "Chef khusus dapur; kepala umum adalah chief/head.", "The chef tasted the soup.", "Juru masak itu mencicipi supnya.", "A2"),
  FF("chief", "chef", "kepala, pemimpin; utama", "Chief bukan juru masak.", "The chief editor read the manuscript.", "Pemimpin redaksi membaca naskah itu."),
  FF("coin", "koin", "mata uang logam; menciptakan istilah", "Sebagai kata kerja coin berarti menciptakan kata/istilah baru.", "He coined a new word for the feeling.", "Ia menciptakan kata baru untuk perasaan itu.", "B2"),
  FF("delay", "delay / tunda", "penundaan; menunda", "Delay bisa kata benda dan kerja; jangan hanya dipakai sebagai istilah teknis.", "The delay made readers wait a week.", "Penundaan itu membuat pembaca menunggu seminggu."),
  FF("direction", "direksi", "arah; petunjuk", "Direction bukan direksi perusahaan.", "Follow the direction of the river.", "Ikuti arah sungai itu.", "A2"),
  FF("educated", "edukasi", "berpendidikan", "Educated kata sifat untuk orang, bukan nama kegiatan.", "She is a well-educated reader.", "Ia pembaca yang berpendidikan baik."),
  FF("exhibition", "eksibisi", "pameran", "Exhibition adalah pameran, bukan pertunjukan pamer kekuatan.", "The book exhibition opens tomorrow.", "Pameran buku dibuka besok."),
  FF("familiar", "familier / akrab", "akrab, dikenal baik; terbiasa", "Familiar with berarti terbiasa/kenal baik, bukan sekadar terasa akrab.", "I am familiar with her writing style.", "Aku kenal baik gaya menulisnya."),
  FF("ignore", "ignoransi / bodoh", "mengabaikan, tidak memedulikan", "Ignore bukan tidak tahu; tidak tahu adalah not know.", "Do not ignore the editor's notes.", "Jangan abaikan catatan editor."),
  FF("injury", "injuri", "cedera, luka", "Injury adalah cedera fisik, bukan penghinaan.", "He recovered from the injury quickly.", "Ia pulih dari cedera itu dengan cepat."),
  FF("intend", "intensi", "bermaksud, berniat", "Intend kata kerja; niat kata benda adalah intention.", "I intend to finish chapter five tonight.", "Aku bermaksud menyelesaikan bab lima malam ini."),
  FF("large", "largi", "besar", "Large bukan lebar; lebar adalah wide.", "A large library stands by the square.", "Perpustakaan besar berdiri di tepi alun-alun.", "A2"),
  FF("location", "lokasi", "tempat, lokasi", "Location dan lokasi memang sama; jebakannya di pengucapan dan pasangan kata.", "The location of the story is a small port.", "Latar tempat cerita itu sebuah pelabuhan kecil.", "A2"),
  FF("magazine", "magasin / gudang", "majalah; juga gudang senjata (arti lama)", "Arti sehari-hari magazine adalah majalah.", "She writes for a literary magazine.", "Ia menulis untuk majalah sastra.", "A2"),
  FF("occupation", "okupasi / pendudukan", "pekerjaan; juga pendudukan wilayah", "Di formulir occupation berarti pekerjaan.", "What is your occupation?", "Apa pekerjaanmu?"),
  FF("passage", "pasase", "bagian teks; jalan lewat", "Passage dalam bacaan berarti cuplikan/bagian teks.", "Read the passage aloud in your head.", "Baca bagian teks itu dalam hati."),
  FF("preservative", "preservatif", "bahan pengawet makanan", "Preservative adalah pengawet, bukan alat kontrasepsi.", "This bread has no preservatives.", "Roti ini tanpa bahan pengawet.", "B2"),
  FF("record", "rekor", "catatan; merekam; rekor (konteks olahraga)", "Record paling sering catatan/rekaman, bukan selalu rekor.", "Keep a record of your reading.", "Simpan catatan bacaanmu."),
  FF("scholar", "sekolah", "cendekiawan, ahli; penerima beasiswa", "Scholar adalah orangnya, bukan sekolahnya.", "The scholar studied old manuscripts.", "Cendekiawan itu mempelajari naskah kuno.", "B2"),
  FF("syllabus", "silabus", "rencana materi pelajaran", "Syllabus memang silabus; bentuk jamaknya syllabi/syllabuses.", "The syllabus lists twelve meetings.", "Silabus itu memuat dua belas pertemuan."),
  FF("tremendous", "tremendous", "luar biasa besar/hebat", "Tremendous bukan menakutkan; itu terrible/frightening.", "The book was a tremendous success.", "Buku itu sukses luar biasa.", "B2"),
  FF("vacation", "vakansi", "liburan", "Vacation adalah liburan, bukan kekosongan jabatan.", "We read novels during the vacation.", "Kami membaca novel selama liburan.", "A2"),

  // Phrasal verbs
  PV("look up", "mencari arti/informasi (di kamus dsb.)", "Look up the word in the dictionary.", "Cari arti kata itu di kamus.", "A2"),
  PV("look after", "merawat, menjaga", "She looks after her little brother.", "Ia merawat adiknya.", "A2"),
  PV("look forward to", "menantikan dengan senang", "I look forward to reading your chapter.", "Aku menantikan membaca babmu.", "B1", "Sesudah to dipakai kata benda/-ing, bukan kata kerja dasar."),
  PV("give up", "menyerah, berhenti berusaha", "Do not give up on your story.", "Jangan menyerah pada ceritamu.", "A2"),
  PV("put off", "menunda", "He put off writing until Sunday.", "Ia menunda menulis sampai Minggu."),
  PV("carry on", "melanjutkan", "Carry on with the next paragraph.", "Lanjutkan ke paragraf berikutnya."),
  PV("come up with", "menemukan ide/gagasan", "She came up with a surprising ending.", "Ia menemukan akhir yang mengejutkan."),
  PV("run out of", "kehabisan", "We ran out of paper.", "Kami kehabisan kertas.", "A2"),
  PV("take off", "lepas landas; melepas (pakaian)", "The plane took off at dawn.", "Pesawat itu lepas landas saat fajar.", "A2"),
  PV("turn down", "menolak tawaran; mengecilkan suara", "The publisher turned down the manuscript.", "Penerbit menolak naskah itu."),
  PV("bring up", "menyebut/mengangkat topik; membesarkan anak", "She brought up the ending in the meeting.", "Ia mengangkat soal akhir cerita di pertemuan."),
  PV("find out", "mengetahui, menemukan fakta", "Find out who wrote the letter.", "Cari tahu siapa yang menulis surat itu.", "A2"),
  PV("get over", "pulih dari (sakit/kecewa)", "He got over the rejection and wrote again.", "Ia pulih dari penolakan itu dan menulis lagi."),
  PV("go on", "terus berlangsung; melanjutkan bicara", "The rain went on all night.", "Hujan terus berlangsung semalam suntuk.", "A2"),
  PV("hold on", "tunggu sebentar; berpegangan", "Hold on, let me check the page.", "Tunggu sebentar, biar kuperiksa halamannya.", "A2"),
  PV("keep up", "mengimbangi, mempertahankan kecepatan", "Keep up the good work.", "Pertahankan kerja bagusmu."),
  PV("make up", "mengarang; berbaikan; berdandan", "He made up a story about the moon.", "Ia mengarang cerita tentang bulan."),
  PV("pick up", "mengambil; menjemput; mempelajari sambil jalan", "She picked up Spanish from novels.", "Ia mempelajari bahasa Spanyol dari novel."),
  PV("point out", "menunjukkan, mengemukakan", "The editor pointed out a weak scene.", "Editor menunjukkan satu adegan yang lemah."),
  PV("set up", "mendirikan, menyiapkan", "They set up a reading club.", "Mereka mendirikan klub baca."),
  PV("show up", "muncul, datang", "The hero shows up at the last page.", "Tokoh utama muncul di halaman terakhir."),
  PV("take up", "mulai menekuni; memakan waktu/ruang", "She took up poetry last year.", "Ia mulai menekuni puisi tahun lalu."),
  PV("think over", "mempertimbangkan baik-baik", "Think over the title before you decide.", "Pertimbangkan judulnya baik-baik sebelum memutuskan."),
  PV("throw away", "membuang", "Do not throw away your first draft.", "Jangan buang draf pertamamu.", "A2"),
  PV("turn up", "muncul tiba-tiba; membesarkan suara", "A lost letter turned up in the drawer.", "Surat yang hilang muncul di laci."),
  PV("work out", "berhasil; memecahkan; berolahraga", "The plot worked out in the end.", "Alurnya berhasil pada akhirnya."),
  PV("break down", "rusak (mesin); menangis tak terkendali; menguraikan", "The old car broke down near the village.", "Mobil tua itu rusak dekat desa."),
  PV("call off", "membatalkan", "They called off the reading session.", "Mereka membatalkan sesi baca itu."),
  PV("deal with", "menangani, berurusan dengan", "The novel deals with loss and hope.", "Novel itu membahas kehilangan dan harapan.", "B2"),
  PV("fill in", "mengisi formulir/bagian kosong", "Fill in your name here.", "Isi namamu di sini.", "A2"),
  PV("get along with", "rukun dengan", "She gets along with every editor.", "Ia rukun dengan setiap editor."),
  PV("hand in", "menyerahkan tugas/naskah", "Hand in your essay on Friday.", "Serahkan esaimu hari Jumat."),
  PV("leave out", "menghilangkan, tidak menyertakan", "Leave out the boring details.", "Hilangkan detail yang membosankan."),
  PV("pass away", "meninggal dunia (halus)", "The old poet passed away in spring.", "Penyair tua itu meninggal pada musim semi.", "B2"),
  PV("run into", "bertemu tak sengaja; menabrak", "I ran into my teacher at the library.", "Aku bertemu guruku tanpa sengaja di perpustakaan."),
  PV("stand out", "menonjol, terlihat berbeda", "Her voice stands out among new writers.", "Suaranya menonjol di antara penulis baru.", "B2"),

  // Irregular verbs
  IV("be", "was/were", "been", "adalah, berada", "She was a quiet reader.", "Ia dulu pembaca yang pendiam."),
  IV("begin", "began", "begun", "memulai", "The story began in a small port.", "Cerita itu dimulai di pelabuhan kecil."),
  IV("break", "broke", "broken", "memecahkan, patah", "He broke the silence at last.", "Akhirnya ia memecah keheningan."),
  IV("bring", "brought", "brought", "membawa", "She brought three books.", "Ia membawa tiga buku."),
  IV("build", "built", "built", "membangun", "They built a library by the river.", "Mereka membangun perpustakaan di tepi sungai."),
  IV("buy", "bought", "bought", "membeli", "I bought the novel yesterday.", "Aku membeli novel itu kemarin."),
  IV("catch", "caught", "caught", "menangkap", "The cat caught a mouse.", "Kucing itu menangkap tikus."),
  IV("choose", "chose", "chosen", "memilih", "She chose the blue cover.", "Ia memilih sampul biru."),
  IV("come", "came", "come", "datang", "He came home late.", "Ia pulang terlambat."),
  IV("do", "did", "done", "melakukan", "We did our homework.", "Kami mengerjakan pekerjaan rumah."),
  IV("draw", "drew", "drawn", "menggambar; menarik", "The child drew a house.", "Anak itu menggambar rumah."),
  IV("drink", "drank", "drunk", "minum", "She drank warm tea.", "Ia minum teh hangat."),
  IV("drive", "drove", "driven", "mengemudi", "He drove to the village.", "Ia mengemudi ke desa."),
  IV("eat", "ate", "eaten", "makan", "We ate rice and fish.", "Kami makan nasi dan ikan."),
  IV("fall", "fell", "fallen", "jatuh", "The book fell from the shelf.", "Buku itu jatuh dari rak."),
  IV("feel", "felt", "felt", "merasa", "I felt nervous before reading aloud.", "Aku merasa gugup sebelum membaca keras."),
  IV("find", "found", "found", "menemukan", "She found a letter in the book.", "Ia menemukan surat di dalam buku."),
  IV("fly", "flew", "flown", "terbang", "The bird flew over the sea.", "Burung itu terbang di atas laut."),
  IV("forget", "forgot", "forgotten", "lupa", "He forgot the title.", "Ia lupa judulnya."),
  IV("get", "got", "got/gotten", "mendapat, menjadi", "She got a reply from the editor.", "Ia mendapat balasan dari editor."),
  IV("give", "gave", "given", "memberi", "The teacher gave us a poem.", "Guru memberi kami sebuah puisi."),
  IV("go", "went", "gone", "pergi", "They went to the market.", "Mereka pergi ke pasar."),
  IV("grow", "grew", "grown", "tumbuh, menanam", "The tree grew tall.", "Pohon itu tumbuh tinggi."),
  IV("have", "had", "had", "mempunyai", "We had a long talk.", "Kami berbincang panjang."),
  IV("hear", "heard", "heard", "mendengar", "I heard a soft voice.", "Aku mendengar suara lembut."),
  IV("keep", "kept", "kept", "menyimpan, menjaga", "Keep your drafts safe.", "Simpan drafmu dengan aman."),
  IV("know", "knew", "known", "tahu, kenal", "She knew the ending already.", "Ia sudah tahu akhirnya."),
  IV("leave", "left", "left", "meninggalkan, berangkat", "The train left at six.", "Kereta berangkat pukul enam."),
  IV("lose", "lost", "lost", "kehilangan, kalah", "He lost his notebook.", "Ia kehilangan buku catatannya."),
  IV("make", "made", "made", "membuat", "She made a reading list.", "Ia membuat daftar bacaan."),
  IV("meet", "met", "met", "bertemu", "We met at the library.", "Kami bertemu di perpustakaan."),
  IV("pay", "paid", "paid", "membayar", "He paid for the book.", "Ia membayar buku itu."),
  IV("read", "read", "read", "membaca (lampau dibaca red)", "She read the chapter twice.", "Ia membaca bab itu dua kali."),
  IV("run", "ran", "run", "berlari", "The children ran home.", "Anak-anak berlari pulang."),
  IV("say", "said", "said", "berkata", "He said nothing.", "Ia tidak berkata apa-apa."),
  IV("see", "saw", "seen", "melihat", "I saw a rainbow.", "Aku melihat pelangi."),
  IV("sell", "sold", "sold", "menjual", "They sold old books.", "Mereka menjual buku-buku lama."),
  IV("send", "sent", "sent", "mengirim", "Send the manuscript today.", "Kirim naskahnya hari ini."),
  IV("sing", "sang", "sung", "bernyanyi", "She sang a folk song.", "Ia menyanyikan lagu rakyat."),
  IV("sit", "sat", "sat", "duduk", "We sat by the window.", "Kami duduk di dekat jendela."),
  IV("sleep", "slept", "slept", "tidur", "The baby slept well.", "Bayi itu tidur nyenyak."),
  IV("speak", "spoke", "spoken", "berbicara", "He spoke slowly and clearly.", "Ia berbicara pelan dan jelas."),
  IV("spend", "spent", "spent", "menghabiskan waktu/uang", "She spent the day reading.", "Ia menghabiskan hari dengan membaca."),
  IV("stand", "stood", "stood", "berdiri", "He stood at the door.", "Ia berdiri di pintu."),
  IV("take", "took", "taken", "mengambil", "Take one book with you.", "Bawa satu buku bersamamu."),
  IV("teach", "taught", "taught", "mengajar", "She taught us grammar.", "Ia mengajari kami tata bahasa."),
  IV("tell", "told", "told", "menceritakan, memberi tahu", "Tell me a story.", "Ceritakan sebuah kisah padaku."),
  IV("think", "thought", "thought", "berpikir, mengira", "I thought it was a dream.", "Kukira itu mimpi."),
  IV("understand", "understood", "understood", "memahami", "Now I understand the poem.", "Sekarang aku memahami puisi itu."),
  IV("wear", "wore", "worn", "memakai (pakaian)", "She wore a blue scarf.", "Ia memakai syal biru."),
  IV("win", "won", "won", "menang", "Our team won the quiz.", "Tim kami memenangkan kuis."),
  IV("write", "wrote", "written", "menulis", "He wrote a short story.", "Ia menulis cerita pendek."),
];

export const ENGLISH_KINDS: EnglishSetKind[] = [
  "False Friends",
  "Phrasal Verbs",
  "Irregular Verbs",
];
export const ENGLISH_LEVELS = [...new Set(ENGLISH_SET.map((e) => e.level))].sort();

export function filterEnglishSet(
  query: string,
  kind: string,
  level: string,
  sort: "az" | "level",
): EnglishEntry[] {
  const rows = ENGLISH_SET.filter(
    (e) =>
      (!kind || e.kind === kind) &&
      (!level || e.level === level) &&
      matchesH(query, `${e.head} ${e.forms} ${e.meaning} ${e.trap} ${e.example} ${e.exampleId}`),
  );
  if (sort === "level") {
    return rows.sort((a, b) => byTextH(a.level, b.level) || byTextH(a.head, b.head));
  }
  return rows.sort((a, b) => byTextH(a.head, b.head));
}

/* ============================================================
 * 8. Alfabet, Aksara & Transliterasi (subset teks)
 * Subset huruf dasar tiap aksara; bukan daftar lengkap.
 * Transliterasi adalah pendekatan bunyi untuk belajar,
 * bukan ejaan baku bahasa tersebut.
 * ============================================================ */

export interface ScriptEntry {
  script: string;
  char: string;
  name: string;
  /** Transliterasi Latin pendekatan. */
  sound: string;
  example: string;
}

export interface ScriptInfo {
  name: string;
  language: string;
  direction: "kiri-ke-kanan" | "kanan-ke-kiri";
  note: string;
}

export const SCRIPTS: ScriptInfo[] = [
  { name: "Latin Berdiakritik", language: "Berbagai bahasa Eropa", direction: "kiri-ke-kanan", note: "Tanda di atas/bawah huruf mengubah bunyi; berguna untuk nama tokoh dan kata serapan." },
  { name: "Kiril", language: "Rusia", direction: "kiri-ke-kanan", note: "33 huruf Rusia. Huruf ъ dan ь tidak berbunyi sendiri, mengubah bunyi huruf sebelumnya." },
  { name: "Yunani", language: "Yunani", direction: "kiri-ke-kanan", note: "24 huruf. Sigma di akhir kata ditulis ς, di tengah σ." },
  { name: "Arab", language: "Arab", direction: "kanan-ke-kiri", note: "28 huruf dasar; bentuk berubah menurut posisi (awal/tengah/akhir). Vokal pendek biasanya tidak ditulis." },
  { name: "Ibrani", language: "Ibrani", direction: "kanan-ke-kiri", note: "22 huruf; lima huruf punya bentuk akhir khusus. Vokal umumnya tidak ditulis." },
  { name: "Hiragana", language: "Jepang", direction: "kiri-ke-kanan", note: "46 suku kata dasar untuk kata asli Jepang dan akhiran tata bahasa." },
  { name: "Katakana", language: "Jepang", direction: "kiri-ke-kanan", note: "46 suku kata dasar, terutama untuk kata serapan asing dan penekanan." },
  { name: "Hangul Jamo", language: "Korea", direction: "kiri-ke-kanan", note: "Huruf dasar (jamo) dirangkai menjadi blok suku kata, mis. 한 = ㅎ+ㅏ+ㄴ." },
  { name: "Devanagari", language: "Hindi/Sanskerta", direction: "kiri-ke-kanan", note: "Konsonan dasar sudah mengandung bunyi a; tanda vokal mengubahnya." },
  { name: "Aksara Jawa", language: "Jawa", direction: "kiri-ke-kanan", note: "20 aksara nglegena (ha-na-ca-ra-ka). Tiap aksara dasar berbunyi suku kata berakhiran a." },
];

function scriptRows(
  script: string,
  rows: [string, string, string, string?][],
): ScriptEntry[] {
  return rows.map(([char, name, sound, example]) => ({
    script,
    char,
    name,
    sound,
    example: example ?? "",
  }));
}

const LATIN_DIACRITIC: [string, string, string, string][] = [
  ["à", "a grave", "a", "déjà vu (Prancis: sudah pernah terlihat)"],
  ["á", "a akut", "a panjang/tekanan", "papá (Spanyol: ayah)"],
  ["â", "a sirkumfleks", "a", "hôtel (Prancis: hotel)"],
  ["ä", "a umlaut", "e terbuka", "Mädchen (Jerman: gadis)"],
  ["æ", "ae ligatur", "e", "encyclopædia (ejaan lama)"],
  ["ç", "c cedilla", "s", "français (Prancis: bahasa Prancis)"],
  ["è", "e grave", "e terbuka", "père (Prancis: ayah)"],
  ["é", "e akut", "e tertutup", "café (kafe)"],
  ["ê", "e sirkumfleks", "e terbuka", "forêt (Prancis: hutan)"],
  ["ë", "e umlaut/diaeresis", "e terpisah", "Noël (Prancis: Natal)"],
  ["ì", "i grave", "i", "sì (Italia: ya)"],
  ["í", "i akut", "i tekanan", "sí (Spanyol: ya)"],
  ["î", "i sirkumfleks", "i", "île (Prancis: pulau)"],
  ["ï", "i diaeresis", "i terpisah", "naïve (naif)"],
  ["ñ", "n tilde", "ny", "mañana (Spanyol: besok)"],
  ["ò", "o grave", "o terbuka", "però (Italia: tetapi)"],
  ["ó", "o akut", "o tekanan", "canción (Spanyol: lagu)"],
  ["ô", "o sirkumfleks", "o tertutup", "côte (Prancis: pantai)"],
  ["ö", "o umlaut", "eu (bibir bulat)", "schön (Jerman: indah)"],
  ["ø", "o garis miring", "eu", "søster (Denmark: saudari)"],
  ["œ", "oe ligatur", "eu", "cœur (Prancis: hati)"],
  ["ù", "u grave", "u", "où (Prancis: di mana)"],
  ["ú", "u akut", "u tekanan", "tú (Spanyol: kamu)"],
  ["û", "u sirkumfleks", "u", "sûr (Prancis: yakin)"],
  ["ü", "u umlaut", "i bibir bulat", "über (Jerman: di atas/tentang)"],
  ["ý", "y akut", "i/y tekanan", "bývalý (Ceko: mantan)"],
  ["ÿ", "y diaeresis", "i", "L'Haÿ (nama tempat Prancis)"],
  ["ß", "eszett", "ss", "Straße (Jerman: jalan)"],
  ["ð", "eth", "th bersuara", "maður (Islandia: laki-laki)"],
  ["þ", "thorn", "th tak bersuara", "þing (Islandia: majelis)"],
  ["ł", "l garis", "w", "łódź (Polandia: perahu)"],
  ["đ", "d garis", "d/j (Vietnam đ = d)", "đẹp (Vietnam: indah)"],
  ["ş", "s cedilla", "sh", "şehir (Turki: kota)"],
  ["ğ", "g breve", "memanjangkan vokal", "dağ (Turki: gunung)"],
  ["ı", "i tanpa titik", "i belakang", "ışık (Turki: cahaya)"],
  ["ă", "a breve", "a pendek", "fată (Rumania: gadis)"],
  ["ș", "s koma bawah", "sh", "școală (Rumania: sekolah)"],
  ["ț", "t koma bawah", "ts", "țară (Rumania: negeri)"],
];

const CYRILLIC: [string, string, string][] = [
  ["А", "a", "a"], ["Б", "be", "b"], ["В", "ve", "v"], ["Г", "ge", "g"],
  ["Д", "de", "d"], ["Е", "ye", "ye/e"], ["Ё", "yo", "yo"], ["Ж", "zhe", "zh"],
  ["З", "ze", "z"], ["И", "i", "i"], ["Й", "i pendek", "y"], ["К", "ka", "k"],
  ["Л", "el", "l"], ["М", "em", "m"], ["Н", "en", "n"], ["О", "o", "o"],
  ["П", "pe", "p"], ["Р", "er", "r"], ["С", "es", "s"], ["Т", "te", "t"],
  ["У", "u", "u"], ["Ф", "ef", "f"], ["Х", "kha", "kh"], ["Ц", "tse", "ts"],
  ["Ч", "che", "ch"], ["Ш", "sha", "sh"], ["Щ", "shcha", "shch"],
  ["Ъ", "tanda keras", "(tanpa bunyi)"], ["Ы", "yery", "y"], ["Ь", "tanda lunak", "(melunakkan)"],
  ["Э", "e", "e"], ["Ю", "yu", "yu"], ["Я", "ya", "ya"],
];

const GREEK: [string, string, string][] = [
  ["Α", "alpha", "a"], ["Β", "beta", "v"], ["Γ", "gamma", "g"], ["Δ", "delta", "d"],
  ["Ε", "epsilon", "e"], ["Ζ", "zeta", "z"], ["Η", "eta", "i"], ["Θ", "theta", "th"],
  ["Ι", "iota", "i"], ["Κ", "kappa", "k"], ["Λ", "lambda", "l"], ["Μ", "mu", "m"],
  ["Ν", "nu", "n"], ["Ξ", "xi", "ks"], ["Ο", "omicron", "o"], ["Π", "pi", "p"],
  ["Ρ", "rho", "r"], ["Σ", "sigma", "s"], ["Τ", "tau", "t"], ["Υ", "upsilon", "y/i"],
  ["Φ", "phi", "f"], ["Χ", "chi", "kh"], ["Ψ", "psi", "ps"], ["Ω", "omega", "o"],
];

const ARABIC: [string, string, string][] = [
  ["ا", "alif", "a/ā"], ["ب", "ba", "b"], ["ت", "ta", "t"], ["ث", "tsa", "th"],
  ["ج", "jim", "j"], ["ح", "ha", "ḥ"], ["خ", "kha", "kh"], ["د", "dal", "d"],
  ["ذ", "dzal", "dh"], ["ر", "ra", "r"], ["ز", "zay", "z"], ["س", "sin", "s"],
  ["ش", "syin", "sh"], ["ص", "shad", "ṣ"], ["ض", "dhad", "ḍ"], ["ط", "tha", "ṭ"],
  ["ظ", "zha", "ẓ"], ["ع", "ain", "ʿ"], ["غ", "ghain", "gh"], ["ف", "fa", "f"],
  ["ق", "qaf", "q"], ["ك", "kaf", "k"], ["ل", "lam", "l"], ["م", "mim", "m"],
  ["ن", "nun", "n"], ["ه", "ha", "h"], ["و", "waw", "w/ū"], ["ي", "ya", "y/ī"],
  ["ة", "ta marbuta", "h/t"], ["ى", "alif maksura", "a"],
];

const HEBREW: [string, string, string][] = [
  ["א", "alef", "(diam/ʾ)"], ["ב", "bet", "b/v"], ["ג", "gimel", "g"], ["ד", "dalet", "d"],
  ["ה", "he", "h"], ["ו", "vav", "v"], ["ז", "zayin", "z"], ["ח", "het", "kh"],
  ["ט", "tet", "t"], ["י", "yod", "y"], ["כ", "kaf", "k/kh"], ["ל", "lamed", "l"],
  ["מ", "mem", "m"], ["נ", "nun", "n"], ["ס", "samekh", "s"], ["ע", "ayin", "(diam/ʿ)"],
  ["פ", "pe", "p/f"], ["צ", "tsadi", "ts"], ["ק", "qof", "k"], ["ר", "resh", "r"],
  ["ש", "shin", "sh/s"], ["ת", "tav", "t"],
];

const KANA_SOUNDS = [
  "a", "i", "u", "e", "o",
  "ka", "ki", "ku", "ke", "ko",
  "sa", "shi", "su", "se", "so",
  "ta", "chi", "tsu", "te", "to",
  "na", "ni", "nu", "ne", "no",
  "ha", "hi", "fu", "he", "ho",
  "ma", "mi", "mu", "me", "mo",
  "ya", "yu", "yo",
  "ra", "ri", "ru", "re", "ro",
  "wa", "wo", "n",
];
const HIRAGANA = [..."あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをん"];
const KATAKANA = [..."アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲン"];

const HANGUL_JAMO: [string, string, string][] = [
  ["ㄱ", "giyeok", "g/k"], ["ㄴ", "nieun", "n"], ["ㄷ", "digeut", "d/t"],
  ["ㄹ", "rieul", "r/l"], ["ㅁ", "mieum", "m"], ["ㅂ", "bieup", "b/p"],
  ["ㅅ", "siot", "s"], ["ㅇ", "ieung", "ng (diam di awal)"], ["ㅈ", "jieut", "j"],
  ["ㅊ", "chieut", "ch"], ["ㅋ", "kieuk", "k"], ["ㅌ", "tieut", "t"],
  ["ㅍ", "pieup", "p"], ["ㅎ", "hieut", "h"],
  ["ㅏ", "a", "a"], ["ㅑ", "ya", "ya"], ["ㅓ", "eo", "eo"], ["ㅕ", "yeo", "yeo"],
  ["ㅗ", "o", "o"], ["ㅛ", "yo", "yo"], ["ㅜ", "u", "u"], ["ㅠ", "yu", "yu"],
  ["ㅡ", "eu", "eu"], ["ㅣ", "i", "i"],
];

const DEVANAGARI: [string, string, string][] = [
  ["अ", "a", "a"], ["आ", "aa", "ā"], ["इ", "i", "i"], ["ई", "ii", "ī"],
  ["उ", "u", "u"], ["ऊ", "uu", "ū"], ["ऋ", "ri", "ṛ"], ["ए", "e", "e"],
  ["ऐ", "ai", "ai"], ["ओ", "o", "o"], ["औ", "au", "au"],
  ["क", "ka", "ka"], ["ख", "kha", "kha"], ["ग", "ga", "ga"], ["घ", "gha", "gha"],
  ["ङ", "nga", "ṅa"], ["च", "ca", "ca"], ["छ", "cha", "cha"], ["ज", "ja", "ja"],
  ["झ", "jha", "jha"], ["ञ", "nya", "ña"], ["ट", "tta", "ṭa"], ["ठ", "ttha", "ṭha"],
  ["ड", "dda", "ḍa"], ["ढ", "ddha", "ḍha"], ["ण", "nna", "ṇa"], ["त", "ta", "ta"],
  ["थ", "tha", "tha"], ["द", "da", "da"], ["ध", "dha", "dha"], ["न", "na", "na"],
  ["प", "pa", "pa"], ["फ", "pha", "pha"], ["ब", "ba", "ba"], ["भ", "bha", "bha"],
  ["म", "ma", "ma"], ["य", "ya", "ya"], ["र", "ra", "ra"], ["ल", "la", "la"],
  ["व", "va", "va"], ["श", "sha", "śa"], ["ष", "ssa", "ṣa"], ["स", "sa", "sa"],
  ["ह", "ha", "ha"],
];

const JAVANESE: [string, string, string][] = [
  ["ꦲ", "ha", "ha"], ["ꦤ", "na", "na"], ["ꦕ", "ca", "ca"], ["ꦫ", "ra", "ra"],
  ["ꦏ", "ka", "ka"], ["ꦢ", "da", "da"], ["ꦠ", "ta", "ta"], ["ꦱ", "sa", "sa"],
  ["ꦮ", "wa", "wa"], ["ꦭ", "la", "la"], ["ꦥ", "pa", "pa"], ["ꦝ", "dha", "dha"],
  ["ꦗ", "ja", "ja"], ["ꦪ", "ya", "ya"], ["ꦚ", "nya", "nya"], ["ꦩ", "ma", "ma"],
  ["ꦒ", "ga", "ga"], ["ꦧ", "ba", "ba"], ["ꦛ", "tha", "tha"], ["ꦔ", "nga", "nga"],
];

export const SCRIPT_ENTRIES: ScriptEntry[] = [
  ...scriptRows("Latin Berdiakritik", LATIN_DIACRITIC),
  ...scriptRows("Kiril", CYRILLIC.map(([c, n, s]) => [c, n, s, `${c.toLowerCase()} kecil`] as [string, string, string, string])),
  ...scriptRows("Yunani", GREEK.map(([c, n, s]) => [c, n, s, `${c.toLowerCase()} kecil`] as [string, string, string, string])),
  ...scriptRows("Arab", ARABIC),
  ...scriptRows("Ibrani", HEBREW),
  ...scriptRows("Hiragana", HIRAGANA.map((c, i) => [c, KANA_SOUNDS[i], KANA_SOUNDS[i]] as [string, string, string])),
  ...scriptRows("Katakana", KATAKANA.map((c, i) => [c, KANA_SOUNDS[i], KANA_SOUNDS[i]] as [string, string, string])),
  ...scriptRows("Hangul Jamo", HANGUL_JAMO),
  ...scriptRows("Devanagari", DEVANAGARI),
  ...scriptRows("Aksara Jawa", JAVANESE),
];

export function filterScriptEntries(
  query: string,
  script: string,
): ScriptEntry[] {
  return SCRIPT_ENTRIES.filter(
    (e) =>
      (!script || e.script === script) &&
      matchesH(query, `${e.script} ${e.char} ${e.name} ${e.sound} ${e.example}`),
  );
}

const TO_LATIN = new Map<string, string>();
for (const entry of SCRIPT_ENTRIES) {
  if (entry.script === "Latin Berdiakritik") continue;
  const sound = entry.sound.replace(/\(.*?\)/g, "").split("/")[0].trim();
  TO_LATIN.set(entry.char, sound);
  TO_LATIN.set(entry.char.toLowerCase(), sound);
}
TO_LATIN.set("ς", "s");
TO_LATIN.set("ё", "yo");
TO_LATIN.set("й", "y");

const HANGUL_INITIAL = ["g", "kk", "n", "d", "tt", "r", "m", "b", "pp", "s", "ss", "", "j", "jj", "ch", "k", "t", "p", "h"];
const HANGUL_MEDIAL = ["a", "ae", "ya", "yae", "eo", "e", "yeo", "ye", "o", "wa", "wae", "oe", "yo", "u", "wo", "we", "wi", "yu", "eu", "ui", "i"];
const HANGUL_FINAL = ["", "k", "k", "k", "n", "n", "n", "t", "l", "k", "m", "l", "l", "l", "p", "l", "m", "p", "p", "t", "t", "ng", "t", "t", "k", "t", "p", "t"];

export function transliterateHangulSyllable(char: string): string | null {
  const code = char.codePointAt(0) ?? 0;
  if (code < 0xac00 || code > 0xd7a3) return null;
  const offset = code - 0xac00;
  const initial = Math.floor(offset / 588);
  const medial = Math.floor((offset % 588) / 28);
  const final = offset % 28;
  return `${HANGUL_INITIAL[initial]}${HANGUL_MEDIAL[medial]}${HANGUL_FINAL[final]}`;
}

export type TransliterationMode =
  | "ke-latin"
  | "latin-ke-kiril"
  | "latin-ke-yunani"
  | "latin-ke-hiragana"
  | "latin-ke-katakana";

const LATIN_TO_CYRILLIC: Record<string, string> = {
  shch: "щ", zh: "ж", kh: "х", ts: "ц", ch: "ч", sh: "ш", yu: "ю", ya: "я", yo: "ё",
  a: "а", b: "б", v: "в", g: "г", d: "д", e: "е", z: "з", i: "и", y: "й",
  k: "к", l: "л", m: "м", n: "н", o: "о", p: "п", r: "р", s: "с", t: "т",
  u: "у", f: "ф",
};
const LATIN_TO_GREEK: Record<string, string> = {
  th: "θ", kh: "χ", ps: "ψ", ks: "ξ",
  a: "α", v: "β", g: "γ", d: "δ", e: "ε", z: "ζ", i: "ι", k: "κ",
  l: "λ", m: "μ", n: "ν", o: "ο", p: "π", r: "ρ", s: "σ", t: "τ",
  y: "υ", f: "φ",
};

function latinToMapped(text: string, map: Record<string, string>): string {
  const keys = Object.keys(map).sort((a, b) => b.length - a.length);
  let out = "";
  let i = 0;
  const lower = text.toLowerCase();
  while (i < text.length) {
    const key = keys.find((k) => lower.startsWith(k, i));
    if (key) {
      const mapped = map[key];
      out += text[i] === text[i].toUpperCase() && /[A-Z]/.test(text[i])
        ? mapped.toUpperCase()
        : mapped;
      i += key.length;
    } else {
      out += text[i];
      i += 1;
    }
  }
  return out;
}

const KANA_EXTRA_SOUNDS = [
  "ga", "gi", "gu", "ge", "go", "za", "ji", "zu", "ze", "zo",
  "da", "di", "du", "de", "do", "ba", "bi", "bu", "be", "bo",
  "pa", "pi", "pu", "pe", "po",
  "kya", "kyu", "kyo", "sha", "shu", "sho", "cha", "chu", "cho",
  "nya", "nyu", "nyo", "hya", "hyu", "hyo", "mya", "myu", "myo",
  "rya", "ryu", "ryo", "gya", "gyu", "gyo", "ja", "ju", "jo",
  "bya", "byu", "byo", "pya", "pyu", "pyo",
];
const HIRAGANA_EXTRA = [..."がぎぐげござじずぜぞだぢづでどばびぶべぼぱぴぷぺぽ"];
const KATAKANA_EXTRA = [..."ガギグゲゴザジズゼゾダヂヅデドバビブベボパピプペポ"];
const HIRAGANA_COMBO = [
  "きゃ", "きゅ", "きょ", "しゃ", "しゅ", "しょ", "ちゃ", "ちゅ", "ちょ",
  "にゃ", "にゅ", "にょ", "ひゃ", "ひゅ", "ひょ", "みゃ", "みゅ", "みょ",
  "りゃ", "りゅ", "りょ", "ぎゃ", "ぎゅ", "ぎょ", "じゃ", "じゅ", "じょ",
  "びゃ", "びゅ", "びょ", "ぴゃ", "ぴゅ", "ぴょ",
];
const KATAKANA_COMBO = [
  "キャ", "キュ", "キョ", "シャ", "シュ", "ショ", "チャ", "チュ", "チョ",
  "ニャ", "ニュ", "ニョ", "ヒャ", "ヒュ", "ヒョ", "ミャ", "ミュ", "ミョ",
  "リャ", "リュ", "リョ", "ギャ", "ギュ", "ギョ", "ジャ", "ジュ", "ジョ",
  "ビャ", "ビュ", "ビョ", "ピャ", "ピュ", "ピョ",
];

function latinToKana(text: string, katakana: boolean): string {
  const table = katakana ? KATAKANA : HIRAGANA;
  const extra = katakana ? KATAKANA_EXTRA : HIRAGANA_EXTRA;
  const combo = katakana ? KATAKANA_COMBO : HIRAGANA_COMBO;
  const bySound = new Map(KANA_SOUNDS.map((s, i) => [s, table[i]]));
  KANA_EXTRA_SOUNDS.slice(0, 25).forEach((sound, i) => bySound.set(sound, extra[i]));
  KANA_EXTRA_SOUNDS.slice(25).forEach((sound, i) => bySound.set(sound, combo[i]));
  const lower = text.toLowerCase();
  let out = "";
  let i = 0;
  while (i < lower.length) {
    const rest = lower.slice(i);
    const syllable = ["shi", "chi", "tsu", ...KANA_EXTRA_SOUNDS, ...KANA_SOUNDS]
      .sort((a, b) => b.length - a.length)
      .find((s) => rest.startsWith(s));
    if (syllable) {
      out += bySound.get(syllable) ?? syllable;
      i += syllable.length;
    } else {
      out += text[i];
      i += 1;
    }
  }
  return out;
}

export function transliterate(text: string, mode: TransliterationMode): string {
  if (mode === "latin-ke-kiril") return latinToMapped(text, LATIN_TO_CYRILLIC);
  if (mode === "latin-ke-yunani") return latinToMapped(text, LATIN_TO_GREEK);
  if (mode === "latin-ke-hiragana") return latinToKana(text, false);
  if (mode === "latin-ke-katakana") return latinToKana(text, true);
  let out = "";
  for (const char of text) {
    const hangul = transliterateHangulSyllable(char);
    if (hangul !== null) {
      out += hangul;
      continue;
    }
    const baseChar = char.normalize("NFD").replace(/[̀-ͯ]/g, "");
    if (TO_LATIN.has(baseChar)) {
      const sound = TO_LATIN.get(baseChar) ?? "";
      out += /[A-ZÀ-Þ]/.test(char) && sound
        ? sound[0].toUpperCase() + sound.slice(1)
        : sound;
      continue;
    }
    // Huruf Latin berdiakritik dilucuti tandanya.
    out += char.normalize("NFD").replace(/[̀-ͯ]/g, "");
  }
  return out;
}

/* ============================================================
 * 9. Linimasa Sastra Indonesia & Dunia
 * Fakta ringkas sastra saja: karya, penulis, gerakan
 * sastra, dan lembaga penerbitan/bahasa.
 * ============================================================ */

export interface TimelineEntry {
  /** Tahun; negatif = sebelum Masehi. */
  year: number;
  yearLabel: string;
  region: "Indonesia" | "Dunia";
  era: string;
  type: "Karya" | "Penulis" | "Gerakan" | "Lembaga & Bahasa";
  title: string;
  figure: string;
  note: string;
}

const TL = (
  year: number, region: TimelineEntry["region"], era: string,
  type: TimelineEntry["type"], title: string, figure: string, note: string,
  yearLabel?: string,
): TimelineEntry => ({
  year, region, era, type, title, figure, note,
  yearLabel: yearLabel ?? (year < 0 ? `${-year} SM` : String(year)),
});

export const TIMELINE: TimelineEntry[] = [
  TL(-2100, "Dunia", "Kuno", "Karya", "Epos Gilgamesh", "Tradisi Mesopotamia", "Salah satu karya sastra tertulis tertua yang dikenal; kisah raja Gilgamesh dan pencarian hidup abadi.", "±2100 SM"),
  TL(-800, "Dunia", "Kuno", "Karya", "Iliad dan Odyssey", "Homer (tradisi Yunani)", "Dua epos Yunani kuno tentang Perang Troya dan perjalanan pulang Odysseus.", "±abad ke-8 SM"),
  TL(-500, "Dunia", "Kuno", "Karya", "Ramayana dan Mahabharata", "Tradisi India", "Dua epos besar India yang pengaruh kisahnya menyebar luas di Asia, termasuk Nusantara.", "±abad ke-5 SM–ke-4 M"),
  TL(1008, "Dunia", "Klasik", "Karya", "Genji Monogatari", "Murasaki Shikibu", "Novel Jepang karya Murasaki Shikibu, sering disebut novel pertama di dunia."),
  TL(1273, "Dunia", "Klasik", "Penulis", "Rumi wafat, Masnavi ditinggalkan", "Jalaluddin Rumi", "Masnavi, epos puisi sufi enam jilid berbahasa Persia, menjadi karya sastra yang dibaca lintas abad."),
  TL(1605, "Dunia", "Klasik", "Karya", "Don Quixote", "Miguel de Cervantes", "Novel Spanyol tentang bangsawan yang mengembara sebagai ksatria; tonggak novel modern Eropa."),
  TL(1590, "Indonesia", "Melayu Klasik", "Penulis", "Syair Perahu", "Hamzah Fansuri", "Syair sufi Melayu awal; Hamzah Fansuri dipandang pelopor bentuk syair dalam sastra Melayu.", "±1590"),
  TL(1612, "Indonesia", "Melayu Klasik", "Karya", "Sejarah Melayu (Sulalatus Salatin)", "Tun Sri Lanang", "Silsilah raja-raja Melayu disusun ulang; sumber utama historiografi dan sastra Melayu klasik."),
  TL(1847, "Indonesia", "Melayu Klasik", "Karya", "Gurindam Dua Belas", "Raja Ali Haji", "Dua belas pasal gurindam nasihat; puncak sastra Melayu abad ke-19."),
  TL(1849, "Indonesia", "Melayu Klasik", "Karya", "Hikayat Abdullah", "Abdullah bin Abdul Kadir Munsyi", "Autobiografi dan catatan zaman; menandai peralihan prosa Melayu ke arah modern."),
  TL(1813, "Dunia", "Klasik", "Karya", "Pride and Prejudice", "Jane Austen", "Novel satire tentang cinta, kelas, dan prasangka di Inggris."),
  TL(1851, "Dunia", "Klasik", "Karya", "Moby-Dick", "Herman Melville", "Novel Amerika tentang perburuan paus putih dan obsesi Kapten Ahab."),
  TL(1866, "Dunia", "Klasik", "Karya", "Crime and Punishment", "Fyodor Dostoevsky", "Novel Rusia tentang kejahatan, rasa bersalah, dan penebusan Raskolnikov."),
  TL(1908, "Indonesia", "Awal Modern", "Lembaga & Bahasa", "Balai Pustaka berdiri", "Balai Pustaka", "Lembaga penerbitan pemerintah kolonial yang menerbitkan bacaan berbahasa Melayu/Indonesia dan membentuk kanon awal."),
  TL(1911, "Indonesia", "Awal Modern", "Karya", "Habis Gelap Terbitlah Terang", "R.A. Kartini", "Kumpulan surat Kartini terbit; judulnya menjadi semboyan pendidikan dan kemajuan."),
  TL(1913, "Dunia", "Modern", "Penulis", "Rabindranath Tagore meraih Nobel Sastra", "Rabindranath Tagore", "Penulis Bengali pertama dari Asia yang menerima Nobel Sastra, lewat Gitanjali."),
  TL(1920, "Indonesia", "Awal Modern", "Karya", "Azab dan Sengsara", "Merari Siregar", "Sering disebut roman modern Indonesia pertama yang terbit sebagai buku."),
  TL(1922, "Indonesia", "Awal Modern", "Karya", "Sitti Nurbaya", "Marah Rusli", "Roman tentang kawin paksa dan benturan adat dengan zaman baru."),
  TL(1922, "Dunia", "Modern", "Karya", "Ulysses", "James Joyce", "Novel Irlandia dengan teknik aliran kesadaran yang mengubah cara novel ditulis."),
  TL(1925, "Dunia", "Modern", "Karya", "The Great Gatsby", "F. Scott Fitzgerald", "Novel Amerika era jazz tentang kemewahan dan mimpi Amerika."),
  TL(1928, "Indonesia", "Awal Modern", "Lembaga & Bahasa", "Sumpah Pemuda: bahasa Indonesia", "Kongres Pemuda II", "Bahasa Indonesia diakui sebagai bahasa persatuan; fondasi sastra berbahasa Indonesia."),
  TL(1933, "Indonesia", "Pujangga Baru", "Gerakan", "Majalah Pujangga Baru terbit", "Sutan Takdir Alisjahbana dkk.", "Majalah sastra yang menggerakkan angkatan Pujangga Baru dan pembaruan bahasa sastra."),
  TL(1936, "Indonesia", "Pujangga Baru", "Karya", "Layar Terkembang", "Sutan Takdir Alisjahbana", "Roman Pujangga Baru tentang perempuan modern dan cita-cita kemajuan."),
  TL(1937, "Indonesia", "Pujangga Baru", "Karya", "Nyanyi Sunyi", "Amir Hamzah", "Kumpulan puisi religius-liris; Amir Hamzah dijuluki Raja Penyair Pujangga Baru."),
  TL(1943, "Indonesia", "Angkatan '45", "Karya", "Puisi Aku", "Chairil Anwar", "Puisi ikonik tekad hidup bebas; Chairil menjadi wajah Angkatan '45."),
  TL(1945, "Indonesia", "Angkatan '45", "Gerakan", "Angkatan '45", "Chairil Anwar, Idrus, Asrul Sani dkk.", "Generasi penulis masa revolusi dengan bahasa lugas dan semangat kemerdekaan."),
  TL(1949, "Indonesia", "Angkatan '45", "Penulis", "Chairil Anwar wafat", "Chairil Anwar", "Wafat pada usia 26 tahun; karya-karyanya tetap menjadi rujukan puisi Indonesia modern."),
  TL(1950, "Indonesia", "Modern", "Gerakan", "Surat Kepercayaan Gelanggang", "Asrul Sani dkk.", "Manifesto seniman Gelanggang: pewaris sah kesusastraan dan kesenian dunia."),
  TL(1967, "Dunia", "Modern", "Karya", "Seratus Tahun Kesunyian", "Gabriel García Márquez", "Novel Kolombia yang mempopulerkan realisme magis ke seluruh dunia."),
  TL(1968, "Indonesia", "Modern", "Gerakan", "Angkatan '66 dalam sastra", "H.B. Jassin (istilah)", "Istilah H.B. Jassin untuk generasi penulis sesudah 1966, antara lain Taufiq Ismail dan Goenawan Mohamad."),
  TL(1980, "Indonesia", "Modern", "Karya", "Pengakuan Pariyem", "Linus Suryadi AG", "Prosa lirik berbahasa Indonesia dengan rasa bahasa Jawa yang kuat."),
  TL(1982, "Indonesia", "Modern", "Karya", "Ronggeng Dukuh Paruk", "Ahmad Tohari", "Trilogi tentang penari ronggeng dan kehidupan desa; karya penting sastra Indonesia modern."),
  TL(1998, "Indonesia", "Kontemporer", "Karya", "Saman", "Ayu Utami", "Novel yang menandai gelombang sastra Indonesia pasca-1998 dengan tema tubuh dan kebebasan."),
  TL(2000, "Indonesia", "Kontemporer", "Karya", "Supernova: Ksatria, Putri, dan Bintang Jatuh", "Dewi Lestari", "Novel yang memadukan fiksi dengan sains dan filsafat; laris dan banyak dibicarakan."),
  TL(2005, "Indonesia", "Kontemporer", "Karya", "Laskar Pelangi", "Andrea Hirata", "Novel tentang anak-anak Belitung dan sekolahnya; salah satu novel Indonesia terlaris."),
  TL(2011, "Indonesia", "Kontemporer", "Karya", "Pulang", "Leila S. Chudori", "Novel tentang eksil politik 1965 dan keluarga yang terpisah lintas negara."),
  TL(2015, "Indonesia", "Kontemporer", "Karya", "Cantik Itu Luka kembali dibicarakan dunia", "Eka Kurniawan", "Terjemahan Inggris Beauty Is a Wound membawa nama Eka Kurniawan ke pembaca dunia.", "2015"),
  TL(2016, "Dunia", "Kontemporer", "Penulis", "Bob Dylan meraih Nobel Sastra", "Bob Dylan", "Nobel Sastra untuk penciptaan ekspresi puitis baru dalam tradisi lagu Amerika."),
  TL(2020, "Indonesia", "Kontemporer", "Karya", "Na Willa dan sastra anak menguat", "Reda Gaudiamo", "Karya sastra anak Indonesia yang dirayakan karena suara anak yang jujur dan hangat.", "2020-an"),
];

export const TIMELINE_REGIONS = [...new Set(TIMELINE.map((t) => t.region))];
export const TIMELINE_ERAS = [...new Set(TIMELINE.map((t) => t.era))];
export const TIMELINE_TYPES = [...new Set(TIMELINE.map((t) => t.type))];

export function filterTimeline(
  query: string,
  region: string,
  type: string,
  sort: "kronologis" | "terbaru" | "az",
): TimelineEntry[] {
  const rows = TIMELINE.filter(
    (t) =>
      (!region || t.region === region) &&
      (!type || t.type === type) &&
      matchesH(query, `${t.yearLabel} ${t.region} ${t.era} ${t.type} ${t.title} ${t.figure} ${t.note}`),
  );
  if (sort === "terbaru") return rows.sort((a, b) => b.year - a.year || byTextH(a.title, b.title));
  if (sort === "az") return rows.sort((a, b) => byTextH(a.title, b.title));
  return rows.sort((a, b) => a.year - b.year || byTextH(a.title, b.title));
}

/* ============================================================
 * 10. Close Reading Teks Klasik (anotasi lokal)
 * ============================================================ */

export type AnnotationKind =
  | "Diksi"
  | "Citraan"
  | "Majas"
  | "Struktur"
  | "Tema"
  | "Pertanyaan";

export const ANNOTATION_KINDS: AnnotationKind[] = [
  "Diksi", "Citraan", "Majas", "Struktur", "Tema", "Pertanyaan",
];

export interface CloseAnnotation {
  id: string;
  workId: string;
  sentenceIndex: number;
  quote: string;
  kind: AnnotationKind;
  note: string;
  createdAt: string;
}

export const CLOSE_READING_PROMPTS: { kind: AnnotationKind; prompt: string }[] = [
  { kind: "Diksi", prompt: "Kata apa yang paling tidak biasa di kalimat ini? Apa bedanya bila diganti kata sehari-hari?" },
  { kind: "Citraan", prompt: "Indra apa yang diajak bekerja (lihat, dengar, cium, raba, rasa)? Detail mana yang paling hidup?" },
  { kind: "Majas", prompt: "Ada perbandingan, personifikasi, atau pengulangan? Apa efeknya pada makna?" },
  { kind: "Struktur", prompt: "Bagaimana kalimat ini disusun: panjang-pendek, urutan informasi, jeda? Kenapa disusun begitu?" },
  { kind: "Tema", prompt: "Gagasan besar apa yang disinggung kalimat ini? Hubungkan dengan keseluruhan karya." },
  { kind: "Pertanyaan", prompt: "Apa yang belum jelas atau mengganjal? Tulis pertanyaanmu untuk dicari jawabannya." },
];

export interface CloseReadingStats {
  sentences: number;
  words: number;
  avgSentenceWords: number;
  repeatedWords: { word: string; count: number }[];
  questionCount: number;
  exclaimCount: number;
}

export function closeReadingStats(text: string): CloseReadingStats {
  const sentences = splitSentences(text);
  const words = countWordsH(text);
  const freq = new Map<string, number>();
  for (const raw of wordsOf(text)) {
    const word = normalizeH(raw);
    if (word.length < 4 || STOP_ID.has(word) || STOP_EN.has(word)) continue;
    freq.set(word, (freq.get(word) ?? 0) + 1);
  }
  return {
    sentences: sentences.length,
    words,
    avgSentenceWords: sentences.length
      ? Math.round((words / sentences.length) * 10) / 10
      : 0,
    repeatedWords: [...freq.entries()]
      .filter(([, c]) => c >= 2)
      .sort((a, b) => b[1] - a[1] || byTextH(a[0], b[0]))
      .slice(0, 10)
      .map(([word, count]) => ({ word, count })),
    questionCount: (text.match(/\?/g) ?? []).length,
    exclaimCount: (text.match(/!/g) ?? []).length,
  };
}

export function annotationExport(
  workTitle: string,
  author: string,
  annotations: CloseAnnotation[],
): string {
  const lines = [
    `Catatan Close Reading: ${workTitle} — ${author}`,
    "",
    ...annotations
      .slice()
      .sort((a, b) => a.sentenceIndex - b.sentenceIndex)
      .flatMap((a) => [
        `[${a.kind}] "${a.quote}"`,
        a.note,
        "",
      ]),
  ];
  return lines.join("\n").trim();
}

export function parseAnnotations(raw: string | null): CloseAnnotation[] {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data.filter(
      (item): item is CloseAnnotation =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as CloseAnnotation).id === "string" &&
        typeof (item as CloseAnnotation).workId === "string" &&
        typeof (item as CloseAnnotation).note === "string" &&
        typeof (item as CloseAnnotation).quote === "string",
    );
  } catch {
    return [];
  }
}
