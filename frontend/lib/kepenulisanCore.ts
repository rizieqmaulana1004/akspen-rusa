// Tools Kepenulisan tahap 1 AKSPEN RUSA: hitungan pasti lokal
// (murni, tanpa API) buat Cek Kemiripan Teks, Konsistensi
// Tokoh & Timeline, Plot Hole, Show Don't Tell, Cek POV,
// Judul/Logline/Blurb/Hook, Outline/Beat Sheet/Arc Tokoh.
// Diagnosis kualitatif memakai AI provider admin existing
// (kind baru di lib/akspenAi.ts + backend akspen_ai_analyze.go)
// dan/atau antrean Analisis Admin existing (kind dipetakan ke
// bab/narasi, nama tool asli ikut di judul + catatan kiriman).
// Heuristik lokal adalah sinyal, bukan vonis: UI menyebutnya
// apa adanya. File murni supaya bisa diuji node --test.
// Batas arsitektur: AI/auth/analisis admin/data member/naskah
// Studio tetap di VPS utama; panel hanya dataset non-sensitif.
// Naskah member TIDAK pernah dikirim ke panel: hitungan di
// file ini lokal di browser, diagnosis hanya lewat backend
// utama existing (akspen-ai/analyze + antrean analisis).

import type { AnalysisKind } from "./akspenAnalysisCore.ts";

export type KepenulisanToolId =
  | "kemiripan"
  | "konsistensi"
  | "plothole"
  | "showtell"
  | "pov"
  | "blurb"
  | "outline";

/** Kind AI backend (POST /api/v1/akspen-ai/analyze). */
export type KepenulisanAiKind =
  | "kemiripan"
  | "konsistensi"
  | "plothole"
  | "showtell"
  | "pov"
  | "blurb"
  | "outline";

export interface KepenulisanToolDef {
  id: KepenulisanToolId;
  slug: string;
  name: string;
  desc: string;
  aiKind: KepenulisanAiKind;
  /** Pemetaan antrean Analisis Admin; null = admin tidak relevan. */
  adminKind: AnalysisKind | null;
  /** Hasil AI generatif (daftar opsi/beat), bukan card skor. */
  generative: boolean;
}

export const KEPENULISAN_TOOLS: KepenulisanToolDef[] = [
  {
    id: "kemiripan", slug: "cek-kemiripan", name: "Cek Kemiripan Teks",
    desc: "Bandingkan dua teks: persen mirip dan frasa yang sama persis.",
    aiKind: "kemiripan", adminKind: null, generative: false,
  },
  {
    id: "konsistensi", slug: "konsistensi-tokoh",
    name: "Konsistensi Tokoh & Timeline",
    desc: "Sebutan tokoh, umur, dan penanda waktu yang bisa bertabrakan.",
    aiKind: "konsistensi", adminKind: "bab", generative: false,
  },
  {
    id: "plothole", slug: "plot-hole", name: "Cek Plot Hole",
    desc: "Sinyal lubang plot: kebetulan, tokoh muncul telat, pertanyaan menggantung.",
    aiKind: "plothole", adminKind: "bab", generative: false,
  },
  {
    id: "showtell", slug: "show-dont-tell", name: "Show Don't Tell",
    desc: "Kata lemah, kalimat pasif, ritme, dan keterbacaan teksmu.",
    aiKind: "showtell", adminKind: "narasi", generative: false,
  },
  {
    id: "pov", slug: "cek-pov", name: "Cek POV",
    desc: "Sudut pandang dominan dan tanda lompat kepala (head-hopping).",
    aiKind: "pov", adminKind: "narasi", generative: false,
  },
  {
    id: "blurb", slug: "judul-blurb", name: "Judul, Logline & Blurb",
    desc: "Cek judul, logline, blurb, dan hook; AI bantu buat opsi lain.",
    aiKind: "blurb", adminKind: "bab", generative: true,
  },
  {
    id: "outline", slug: "outline-beat", name: "Outline & Beat Sheet",
    desc: "Susun beat sheet dan arc tokoh dari premismu.",
    aiKind: "outline", adminKind: "bab", generative: true,
  },
];

export function kepenulisanTool(id: KepenulisanToolId): KepenulisanToolDef {
  return KEPENULISAN_TOOLS.find((t) => t.id === id) ?? KEPENULISAN_TOOLS[0];
}

/* ---------------- token dasar ---------------- */

const WORD_RE = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;

export interface WordToken {
  word: string;
  lower: string;
  start: number;
  end: number;
}

export function wordTokens(text: string): WordToken[] {
  const out: WordToken[] = [];
  for (const m of text.matchAll(WORD_RE)) {
    out.push({
      word: m[0], lower: m[0].toLowerCase(),
      start: m.index, end: m.index + m[0].length,
    });
  }
  return out;
}

export function countWords(text: string): number {
  return wordTokens(text).length;
}

export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?…])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => countWords(s) > 0);
}

function pct(part: number, whole: number): number {
  return whole > 0 ? Math.floor((part / whole) * 100) : 0;
}

/* ---------------- kemiripan teks (shingle + Jaccard) ---------------- */

export interface SharedPhrase {
  phrase: string;
  words: number;
  countA: number;
  countB: number;
}

export interface SimilarityResult {
  wordsA: number;
  wordsB: number;
  shingleSize: number;
  shinglesA: number;
  shinglesB: number;
  sharedShingles: number;
  /** Jaccard himpunan shingle, 0-100 (1 desimal). */
  jaccardPct: number;
  /** Porsi shingle teks pendek yang ada di teks lain, 0-100. */
  containmentPct: number;
  /** Frasa sama terpanjang dulu (gabungan shingle tumpang tindih). */
  phrases: SharedPhrase[];
  verdict: string;
}

function shingleSet(tokens: WordToken[], size: number): Set<string> {
  const set = new Set<string>();
  for (let i = 0; i + size <= tokens.length; i++) {
    set.add(tokens.slice(i, i + size).map((t) => t.lower).join(" "));
  }
  return set;
}

/** Rentang indeks token yang tertutup frasa sama (buat sorotan). */
function coveredRanges(
  tokens: WordToken[], shared: Set<string>, size: number,
): boolean[] {
  const covered = new Array<boolean>(tokens.length).fill(false);
  for (let i = 0; i + size <= tokens.length; i++) {
    const key = tokens.slice(i, i + size).map((t) => t.lower).join(" ");
    if (shared.has(key)) {
      for (let j = i; j < i + size; j++) covered[j] = true;
    }
  }
  return covered;
}

function phrasesFromCovered(
  tokens: WordToken[], covered: boolean[], minWords: number,
): { phrase: string; words: number }[] {
  const out: { phrase: string; words: number }[] = [];
  let start = -1;
  for (let i = 0; i <= tokens.length; i++) {
    if (i < tokens.length && covered[i]) {
      if (start < 0) start = i;
    } else if (start >= 0) {
      const words = i - start;
      if (words >= minWords) {
        out.push({
          phrase: tokens.slice(start, i).map((t) => t.lower).join(" "),
          words,
        });
      }
      start = -1;
    }
  }
  return out;
}

export function textSimilarity(
  textA: string, textB: string, shingleSize = 5,
): SimilarityResult {
  const tokensA = wordTokens(textA);
  const tokensB = wordTokens(textB);
  const size = Math.max(2, Math.min(shingleSize, 8));
  const setA = shingleSet(tokensA, size);
  const setB = shingleSet(tokensB, size);
  const shared = new Set([...setA].filter((s) => setB.has(s)));
  const union = setA.size + setB.size - shared.size;
  const jaccardPct = pct(shared.size, union);
  const containmentPct = pct(
    shared.size, Math.min(setA.size, setB.size),
  );

  // Frasa sama: gabung shingle berurutan jadi frasa terpanjang,
  // hitung kemunculannya di kedua teks.
  const countIn = (tokens: WordToken[], covered: boolean[]) => {
    const map = new Map<string, number>();
    for (const p of phrasesFromCovered(tokens, covered, size)) {
      map.set(p.phrase, (map.get(p.phrase) ?? 0) + 1);
    }
    return map;
  };
  const mapA = countIn(tokensA, coveredRanges(tokensA, shared, size));
  const mapB = countIn(tokensB, coveredRanges(tokensB, shared, size));
  const phrases: SharedPhrase[] = [...new Set([...mapA.keys(), ...mapB.keys()])]
    .map((phrase) => ({
      phrase,
      words: phrase.split(" ").length,
      countA: mapA.get(phrase) ?? 0,
      countB: mapB.get(phrase) ?? 0,
    }))
    .filter((p) => p.countA > 0 && p.countB > 0)
    .sort((a, b) => b.words - a.words || a.phrase.localeCompare(b.phrase))
    .slice(0, 30);

  const verdict =
    tokensA.length < size || tokensB.length < size
      ? `Teks terlalu pendek buat dibandingkan (butuh minimal ${size} kata per teks).`
      : containmentPct >= 70
        ? "Sangat mirip: sebagian besar frasa teks pendek ada persis di teks lain."
        : containmentPct >= 35
          ? "Mirip cukup besar: banyak frasa sama persis, periksa bagian tersorot."
          : containmentPct >= 10
            ? "Ada kemiripan frasa, tapi sebagian besar teks berbeda."
            : shared.size > 0
              ? "Hampir tidak mirip: hanya sedikit frasa yang kebetulan sama."
              : "Tidak ada frasa sama persis sepanjang itu di kedua teks.";

  return {
    wordsA: tokensA.length, wordsB: tokensB.length, shingleSize: size,
    shinglesA: setA.size, shinglesB: setB.size,
    sharedShingles: shared.size, jaccardPct, containmentPct,
    phrases, verdict,
  };
}

export interface HighlightSegment {
  text: string;
  hit: boolean;
}

/** Pecah teks jadi segmen tersorot/tidak untuk frasa sama. */
export function highlightShared(
  text: string, phrases: SharedPhrase[],
): HighlightSegment[] {
  const tokens = wordTokens(text);
  if (!tokens.length || !phrases.length) return [{ text, hit: false }];
  const covered = new Array<boolean>(tokens.length).fill(false);
  const lowers = tokens.map((t) => t.lower);
  for (const p of phrases) {
    const needle = p.phrase.split(" ");
    for (let i = 0; i + needle.length <= lowers.length; i++) {
      if (needle.every((w, j) => lowers[i + j] === w)) {
        for (let j = i; j < i + needle.length; j++) covered[j] = true;
      }
    }
  }
  const segments: HighlightSegment[] = [];
  let cursor = 0;
  let i = 0;
  while (i < tokens.length) {
    if (!covered[i]) { i++; continue; }
    const start = tokens[i].start;
    let end = tokens[i].end;
    while (i + 1 < tokens.length && covered[i + 1]) {
      i++;
      end = tokens[i].end;
    }
    if (start > cursor) {
      segments.push({ text: text.slice(cursor, start), hit: false });
    }
    segments.push({ text: text.slice(start, end), hit: true });
    cursor = end;
    i++;
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), hit: false });
  }
  return segments.length ? segments : [{ text, hit: false }];
}

/* ---------------- konsistensi tokoh & timeline ---------------- */

export interface CharacterStat {
  name: string;
  mentions: number;
  /** Posisi sebutan pertama/terakhir, persen dari teks. */
  firstPct: number;
  lastPct: number;
  /** Umur yang disebut dekat nama (bisa >1 = calon tabrakan). */
  ages: number[];
  dialogueTags: number;
}

export interface TimelineMarker {
  marker: string;
  /** Posisi kemunculan, persen dari teks. */
  atPct: number;
}

export interface ConsistencyResult {
  words: number;
  characters: CharacterStat[];
  timeline: TimelineMarker[];
  findings: string[];
}

const TIMELINE_RE =
  /\b(tengah malam|kemarin|besok|lusa|seminggu kemudian|sebulan kemudian|setahun kemudian|beberapa (?:hari|minggu|bulan|tahun) kemudian|keesokan harinya|(?:pagi|siang|sore|malam|subuh|fajar|senja) itu|hari itu|pukul \d{1,2}(?:[.:]\d{2})?|jam \d{1,2}|tahun \d{4}|\d{1,3} tahun(?: yang lalu| kemudian))\b/gi;

const NAME_STOPWORDS = new Set([
  "pagi", "siang", "sore", "malam", "subuh", "fajar", "senja",
  "kemarin", "besok", "lusa", "hari", "tahun", "ketika", "setelah",
  "sebelum", "namun", "tetapi", "lalu", "kemudian", "dia", "ia",
  "aku", "saya", "kamu", "mereka", "kami", "kita", "ini", "itu",
  "dan", "atau", "karena", "sehingga", "sementara", "akhirnya",
  "tiba", "entah", "mungkin", "ternyata", "rupanya", "sejak",
  "sampai", "hingga", "tanpa", "dengan", "untuk", "dari", "pada",
  "dalam", "luar", "atas", "bawah", "antara", "selama", "setiap",
  "semua", "beberapa", "banyak", "sedikit", "sangat", "lebih",
  "paling", "sudah", "belum", "akan", "sedang", "pernah", "selalu",
]);

/** Nama kandidat: kata berkapital yang berulang, termasuk di
 *  awal kalimat ("Rani membuka pintu. ... Rani tersenyum."),
 *  asal bukan kata pembuka umum. */
export function detectNames(text: string, limit = 8): string[] {
  const counts = new Map<string, number>();
  for (const sentence of splitSentences(text)) {
    for (const t of wordTokens(sentence)) {
      if (!/^\p{Lu}/u.test(t.word) || t.word.length < 3) continue;
      if (/^\p{Lu}+$/u.test(t.word)) continue;
      if (NAME_STOPWORDS.has(t.word.toLowerCase())) continue;
      counts.set(t.word, (counts.get(t.word) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .filter(([, c]) => c >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([name]) => name);
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function characterConsistency(
  text: string, namesInput: string[] = [],
): ConsistencyResult {
  const tokens = wordTokens(text);
  const names = (namesInput.length
    ? namesInput.map((n) => n.trim()).filter(Boolean)
    : detectNames(text)).slice(0, 12);
  const findings: string[] = [];
  const ageMentionsByName = new Map<
    string, { age: number; index: number }[]
  >();

  const characters: CharacterStat[] = names.map((name) => {
    const re = new RegExp(`\\b${escapeRe(name)}\\b`, "gi");
    const positions: number[] = [];
    for (const m of text.matchAll(re)) {
      positions.push(text.length ? (m.index / text.length) * 100 : 0);
    }
    // Umur: "Nama ... 17 tahun", "17 tahun ... Nama", atau
    // "umur/usia Nama 17" dalam jendela 60 karakter. Urutan
    // sebutan disimpan buat cek lompat waktu di bawah.
    const ages = new Set<number>();
    const ageMentions: { age: number; index: number }[] = [];
    const ageRe = new RegExp(
      `(?:${escapeRe(name)}[^.!?]{0,60}?(\\d{1,3})\\s*tahun` +
      `|(\\d{1,3})\\s*tahun[^.!?]{0,60}?${escapeRe(name)}` +
      `|${escapeRe(name)}[^.!?]{0,40}?(?:umur|usia|berumur|berusia)(?:nya)?\\s+(\\d{1,3})\\b` +
      `|(?:umur|usia)\\s+${escapeRe(name)}\\s+(\\d{1,3})\\b)`,
      "gi",
    );
    for (const m of text.matchAll(ageRe)) {
      const age = Number(m[1] ?? m[2] ?? m[3] ?? m[4]);
      if (age >= 1 && age <= 120) {
        ages.add(age);
        ageMentions.push({ age, index: m.index });
      }
    }
    ageMentionsByName.set(name, ageMentions);
    const tagRe = new RegExp(
      `\\b(?:kata|ujar|tanya|jawab|seru|bisik|teriak)\\s+${escapeRe(name)}\\b`,
      "gi",
    );
    const dialogueTags = [...text.matchAll(tagRe)].length;
    return {
      name,
      mentions: positions.length,
      firstPct: positions.length ? Math.round(positions[0]) : 0,
      lastPct: positions.length
        ? Math.round(positions[positions.length - 1]) : 0,
      ages: [...ages].sort((a, b) => a - b),
      dialogueTags,
    };
  }).sort((a, b) => b.mentions - a.mentions);

  for (const c of characters) {
    if (c.mentions === 0) {
      findings.push(`"${c.name}" tidak ditemukan di teks. Cek ejaan namanya.`);
    }
    if (c.ages.length > 1) {
      findings.push(
        `Umur ${c.name} disebut beda-beda: ${c.ages.join(", ")} tahun. ` +
        "Pastikan bukan lompat waktu yang memang disengaja.",
      );
    }
    // Lompat waktu eksplisit di antara dua sebutan umur:
    // 17 -> "+3 tahun" -> 25 itu tidak masuk akal (harusnya 20).
    const mentions = ageMentionsByName.get(c.name) ?? [];
    const WORD_NUM: Record<string, number> = {
      satu: 1, dua: 2, tiga: 3, empat: 4, lima: 5,
      enam: 6, tujuh: 7, delapan: 8, sembilan: 9, sepuluh: 10,
    };
    for (let i = 1; i < mentions.length; i++) {
      const between = text.slice(mentions[i - 1].index, mentions[i].index);
      const skip = between.match(
        /\b(\d{1,2}|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh)\s+tahun\s+(?:kemudian|berlalu|setelahnya|sesudahnya)\b/i,
      );
      if (!skip) continue;
      const years = WORD_NUM[skip[1].toLowerCase()] ?? Number(skip[1]);
      const expected = mentions[i - 1].age + years;
      if (mentions[i].age !== expected) {
        findings.push(
          `Umur ${c.name} tidak klop: ${mentions[i - 1].age} tahun, ` +
          `lompat ${years} tahun, lalu disebut ${mentions[i].age} tahun ` +
          `(harusnya sekitar ${expected}).`,
        );
      }
    }
    if (c.mentions >= 3 && c.lastPct - c.firstPct < 25 && c.firstPct > 10) {
      findings.push(
        `${c.name} hanya muncul di sekitar ${c.firstPct}%-${c.lastPct}% teks, ` +
        "lalu hilang. Sengaja, atau terlupakan?",
      );
    }
    if (c.firstPct >= 80 && c.mentions >= 2) {
      findings.push(
        `${c.name} baru pertama disebut di ${c.firstPct}% teks. ` +
        "Tokoh penting yang muncul telat bisa terasa mendadak.",
      );
    }
  }

  const timeline: TimelineMarker[] = [...text.matchAll(TIMELINE_RE)]
    .slice(0, 40)
    .map((m) => ({
      marker: m[0].toLowerCase(),
      atPct: text.length ? Math.round((m.index / text.length) * 100) : 0,
    }));
  if (!timeline.length && tokens.length >= 100) {
    findings.push(
      "Tidak ada penanda waktu yang terbaca (pagi/malam/kemarin/dll). " +
      "Pembaca bisa kehilangan jejak urutan kejadian.",
    );
  }
  if (!characters.length) {
    findings.push(
      "Nama tokoh tidak terdeteksi otomatis. Isi nama tokohnya manual biar bisa dicek.",
    );
  }
  return { words: tokens.length, characters, timeline, findings };
}

/* ---------------- plot hole (sinyal lokal) ---------------- */

export interface PlotHoleResult {
  words: number;
  coincidence: number;
  sudden: number;
  openQuestions: number;
  lateNames: string[];
  timelineJumps: number;
  findings: string[];
}

export function plotHoleSignals(text: string): PlotHoleResult {
  const words = countWords(text);
  const count = (re: RegExp) => [...text.matchAll(re)].length;
  const coincidence = count(/\bkebetulan\b/gi);
  const sudden = count(/\b(tiba-tiba|mendadak|entah (?:dari mana|bagaimana)|tanpa (?:sebab|alasan) yang jelas)\b/gi);
  // Pertanyaan di narasi (di luar dialog) yang menggantung.
  const narration = text.replace(/[“"][^”"]*[”"]/g, " ");
  const openQuestions = [...narration.matchAll(/\?/g)].length;
  const lateNames = characterConsistency(text).characters
    .filter((c) => c.firstPct >= 80 && c.mentions >= 2)
    .map((c) => c.name);
  const timelineJumps = count(
    /\b(seminggu|sebulan|setahun|beberapa (?:hari|minggu|bulan|tahun)) kemudian\b/gi,
  );

  const findings: string[] = [];
  if (coincidence >= 2) {
    findings.push(
      `Kata "kebetulan" muncul ${coincidence}x. Kebetulan yang menyelesaikan masalah terasa seperti jalan pintas.`,
    );
  } else if (coincidence === 1) {
    findings.push(`Ada 1 "kebetulan". Pastikan bukan ia yang menyelesaikan konflik utama.`);
  }
  if (sudden >= 3) {
    findings.push(
      `Penanda mendadak (tiba-tiba/mendadak/dll) muncul ${sudden}x. Cek apakah sebabnya sudah ditanam sebelumnya.`,
    );
  }
  if (openQuestions >= 3) {
    findings.push(
      `${openQuestions} pertanyaan menggantung di narasi. Pastikan yang penting terjawab, bukan terlupakan.`,
    );
  }
  for (const name of lateNames) {
    findings.push(
      `${name} baru muncul di bagian akhir. Tokoh/penolong yang datang telat rawan terasa deus ex machina.`,
    );
  }
  if (timelineJumps >= 2) {
    findings.push(
      `${timelineJumps}x lompat waktu besar. Cek umur, musim, dan keadaan tokoh sesudah tiap lompatan.`,
    );
  }
  if (!findings.length) {
    findings.push(
      "Sinyal lokal bersih. Lubang sebab-akibat yang halus tetap perlu dibaca utuh: pakai diagnosis AI/admin.",
    );
  }
  return {
    words, coincidence, sudden, openQuestions, lateNames,
    timelineJumps, findings,
  };
}

/* ---------------- show don't tell + ritme + keterbacaan ---------------- */

const TELLING_EMOTIONS = [
  "marah", "sedih", "takut", "bahagia", "senang", "gugup", "malu",
  "kecewa", "cemas", "khawatir", "kesal", "bingung", "terkejut",
  "kaget", "lega", "bangga", "iri", "cemburu", "panik", "frustrasi",
];
const WEAK_WORDS = [
  "sangat", "benar-benar", "agak", "mungkin", "sepertinya",
  "terasa", "mulai", "mencoba", "cukup", "lumayan", "begitu",
  "hampir", "nyaris", "semacam", "seolah-olah",
];

export interface WordHit {
  word: string;
  count: number;
}

export interface ShowTellResult {
  words: number;
  sentences: number;
  telling: WordHit[];
  tellingTotal: number;
  weak: WordHit[];
  weakTotal: number;
  passive: WordHit[];
  passiveTotal: number;
  passivePct: number;
  avgSentenceWords: number;
  sentenceStdev: number;
  shortSentences: number;
  longSentences: number;
  rhythmLabel: string;
  avgSyllables: number;
  longWordPct: number;
  readabilityLabel: string;
  findings: string[];
}

function syllables(word: string): number {
  const groups = word.toLowerCase().match(/[aiueo]+/g);
  return Math.max(1, groups?.length ?? 1);
}

function hitsFor(text: string, words: string[]): WordHit[] {
  const lowers = wordTokens(text).map((t) => t.lower);
  return words
    .map((word) => ({
      word,
      count: lowers.filter((w) => w === word).length,
    }))
    .filter((h) => h.count > 0)
    .sort((a, b) => b.count - a.count);
}

export function showDontTell(text: string): ShowTellResult {
  const tokens = wordTokens(text);
  const sentences = splitSentences(text);
  const lengths = sentences.map(countWords).filter((n) => n > 0);
  const avg = lengths.length
    ? lengths.reduce((a, b) => a + b, 0) / lengths.length : 0;
  const stdev = lengths.length
    ? Math.sqrt(
        lengths.reduce((a, n) => a + (n - avg) ** 2, 0) / lengths.length,
      )
    : 0;

  // Telling: "merasa X" + label emosi telanjang.
  const tellingMap = new Map<string, number>();
  for (const m of text.matchAll(
    new RegExp(`\\bmerasa\\s+(${TELLING_EMOTIONS.join("|")})\\b`, "gi"),
  )) {
    const key = m[0].toLowerCase();
    tellingMap.set(key, (tellingMap.get(key) ?? 0) + 1);
  }
  for (const hit of hitsFor(text, TELLING_EMOTIONS)) {
    tellingMap.set(hit.word, (tellingMap.get(hit.word) ?? 0) + hit.count);
  }
  const telling = [...tellingMap.entries()]
    .map(([word, count]) => ({ word, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 12);
  const tellingTotal = telling.reduce((a, h) => a + h.count, 0);

  const weak = hitsFor(text, WEAK_WORDS).slice(0, 12);
  const weakTotal = weak.reduce((a, h) => a + h.count, 0);

  // Pasif: kata berawalan di- (diambil, dilakukan, dibuka...).
  // Pengecualian kata umum berawalan di yang bukan pasif.
  const notPassive = new Set([
    "dia", "diri", "dinding", "diam", "dingin", "dini", "diskusi",
    "disiplin", "dimana", "di mana",
  ]);
  const passiveMap = new Map<string, number>();
  for (const t of tokens) {
    if (/^di[a-z]{3,}(kan|i)?$/.test(t.lower) && !notPassive.has(t.lower)) {
      passiveMap.set(t.lower, (passiveMap.get(t.lower) ?? 0) + 1);
    }
  }
  const passive = [...passiveMap.entries()]
    .map(([word, count]) => ({ word, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 12);
  const passiveTotal = passive.reduce((a, h) => a + h.count, 0);
  const passivePct = pct(passiveTotal, tokens.length);

  const avgSyllables = tokens.length
    ? Math.round(
        (tokens.reduce((a, t) => a + syllables(t.lower), 0) /
          tokens.length) * 100,
      ) / 100
    : 0;
  const longWordPct = pct(
    tokens.filter((t) => syllables(t.lower) >= 4).length, tokens.length,
  );
  const readabilityLabel =
    avg === 0 ? "Belum ada teks."
    : avg <= 14 && avgSyllables <= 2.2 ? "Ringan, enak dibaca cepat."
    : avg <= 20 && avgSyllables <= 2.6 ? "Sedang, wajar buat fiksi."
    : "Berat: kalimat/kata panjang mendominasi, pembaca cepat lelah.";
  const rhythmLabel =
    lengths.length < 3 ? "Kalimat terlalu sedikit buat menilai ritme."
    : stdev < 3 ? "Ritme monoton: panjang kalimat hampir sama terus."
    : stdev > 12 ? "Ritme sangat bervariasi: cek kalimat yang kepanjangan."
    : "Ritme bervariasi wajar.";

  const findings: string[] = [];
  if (tellingTotal >= 3) {
    findings.push(
      `${tellingTotal} label emosi telanjang (${telling.slice(0, 4).map((h) => h.word).join(", ")}). ` +
      "Tunjukkan lewat aksi/indera, jangan cuma disebut.",
    );
  }
  if (weakTotal >= 5) {
    findings.push(
      `${weakTotal} kata lemah (${weak.slice(0, 4).map((h) => `${h.word} ${h.count}x`).join(", ")}). ` +
      "Banyak yang bisa dibuang tanpa mengubah makna.",
    );
  }
  if (passivePct >= 4) {
    findings.push(
      `Kalimat pasif ${passivePct}% kata. Adegan aksi lebih hidup dengan subjek aktif.`,
    );
  }
  if (lengths.filter((n) => n > 30).length > 0) {
    findings.push(
      `${lengths.filter((n) => n > 30).length} kalimat lebih dari 30 kata. Pecah biar napasnya enak.`,
    );
  }
  if (!findings.length && tokens.length) {
    findings.push("Secara hitungan lokal tidak ada masalah mencolok.");
  }

  return {
    words: tokens.length, sentences: lengths.length,
    telling, tellingTotal, weak, weakTotal,
    passive, passiveTotal, passivePct,
    avgSentenceWords: Math.round(avg * 10) / 10,
    sentenceStdev: Math.round(stdev * 10) / 10,
    shortSentences: lengths.filter((n) => n <= 6).length,
    longSentences: lengths.filter((n) => n > 30).length,
    rhythmLabel, avgSyllables, longWordPct, readabilityLabel, findings,
  };
}

/** Sorot kata telling/lemah/pasif di teks (segmen buat UI). */
export function highlightWords(
  text: string, words: string[],
): HighlightSegment[] {
  const wanted = new Set(words.map((w) => w.toLowerCase()));
  const tokens = wordTokens(text);
  const segments: HighlightSegment[] = [];
  let cursor = 0;
  for (const t of tokens) {
    if (!wanted.has(t.lower)) continue;
    if (t.start > cursor) {
      segments.push({ text: text.slice(cursor, t.start), hit: false });
    }
    segments.push({ text: text.slice(t.start, t.end), hit: true });
    cursor = t.end;
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), hit: false });
  }
  return segments.length ? segments : [{ text, hit: false }];
}

/* ---------------- cek POV ---------------- */

export interface PovResult {
  words: number;
  firstPerson: number;
  secondPerson: number;
  thirdPerson: number;
  dominant: string;
  dominantPct: number;
  mindReading: WordHit[];
  tensePast: number;
  tenseFuture: number;
  findings: string[];
}

export function povCheck(text: string): PovResult {
  // POV dinilai dari narasi saja: "aku" di dalam dialog tokoh
  // bukan sudut pandang narator.
  const narration = text
    .replace(/[“"][^”"]*[”"]/g, " ")
    .replace(/«[^»]*»/g, " ");
  const lowers = wordTokens(narration).map((t) => t.lower);
  const countOf = (words: string[]) =>
    lowers.filter((w) => words.includes(w)).length;
  const firstPerson = countOf(["aku", "saya", "gue", "gw", "kami", "kita"]);
  const secondPerson = countOf(["kamu", "kau", "anda", "kalian"]);
  const thirdPerson = countOf(["dia", "ia", "mereka", "beliau"]);
  const total = firstPerson + secondPerson + thirdPerson;
  const ranked = [
    { label: "Orang pertama (aku/saya)", n: firstPerson },
    { label: "Orang kedua (kamu/kau)", n: secondPerson },
    { label: "Orang ketiga (dia/ia)", n: thirdPerson },
  ].sort((a, b) => b.n - a.n);
  const dominant = total ? ranked[0].label : "Belum terbaca";
  const dominantPct = pct(ranked[0].n, total);

  // Tanda lompat kepala: pikiran/perasaan tokoh lain disebut
  // langsung ("dalam hati Rani", "Rani merasa...") di teks
  // orang pertama/terbatas.
  const mindMap = new Map<string, number>();
  for (const m of narration.matchAll(
    /\b(dalam hati|di dalam hatinya|pikirnya|batinnya|ia merasa|dia merasa|ia tahu bahwa|dia tahu bahwa)\b/gi,
  )) {
    const key = m[0].toLowerCase();
    mindMap.set(key, (mindMap.get(key) ?? 0) + 1);
  }
  const mindReading = [...mindMap.entries()]
    .map(([word, count]) => ({ word, count }))
    .sort((a, b) => b.count - a.count);

  const tensePast = countOf(["sudah", "telah", "pernah", "dulu"]);
  const tenseFuture = countOf(["akan", "nanti", "kelak", "besok"]);

  const findings: string[] = [];
  if (total >= 10 && dominantPct < 60) {
    findings.push(
      `Kata ganti campur: ${ranked.map((r) => `${r.label} ${r.n}x`).join(", ")}. ` +
      "POV bisa terasa lompat-lompat kalau bukan disengaja.",
    );
  }
  if (firstPerson > 0 && mindReading.length) {
    findings.push(
      `Ada penanda pikiran tokoh lain (${mindReading.map((h) => h.word).join(", ")}) ` +
      "di teks orang pertama. Narator tidak bisa tahu isi kepala orang lain.",
    );
  }
  if (tensePast >= 5 && tenseFuture >= 5) {
    findings.push(
      `Penanda lampau ${tensePast}x dan masa depan ${tenseFuture}x sama-sama banyak. ` +
      "Cek konsistensi kala (tense) narasinya.",
    );
  }
  if (!findings.length && lowers.length) {
    findings.push(
      total
        ? `POV narasi terbaca konsisten: ${dominant} (${dominantPct}% kata ganti narasi, dialog tidak dihitung).`
        : "Kata ganti sedikit, POV belum bisa dibaca dari hitungan. Pakai diagnosis AI/admin.",
    );
  }
  return {
    words: lowers.length, firstPerson, secondPerson, thirdPerson,
    dominant, dominantPct, mindReading, tensePast, tenseFuture, findings,
  };
}

/* ---------------- judul / logline / blurb / hook ---------------- */

export interface BlurbInput {
  judul: string;
  logline: string;
  blurb: string;
  hook: string;
}

export interface BlurbCheck {
  label: string;
  ok: boolean;
  note: string;
}

export interface BlurbResult {
  judulWords: number;
  loglineWords: number;
  blurbWords: number;
  hookWords: number;
  checks: BlurbCheck[];
  score: number;
}

export function blurbCheck(input: BlurbInput): BlurbResult {
  const judulWords = countWords(input.judul);
  const loglineWords = countWords(input.logline);
  const blurbWords = countWords(input.blurb);
  const hookWords = countWords(input.hook);
  const hookText = input.hook.trim();
  const blurbText = input.blurb.trim();
  const hasConflict = /\b(harus|tetapi|tapi|namun|rahasia|memilih|pilihan|terjebak|melawan|kehilangan|mencari|berburu|dikejar|terancam)\b/i
    .test(`${input.logline} ${input.blurb}`);
  const spoiler = /\b(akhirnya (?:ia|dia|mereka) (?:menang|mati|menikah|berhasil)|ternyata (?:ia|dia) adalah)\b/i
    .test(blurbText);

  const checks: BlurbCheck[] = [
    {
      label: "Judul ringkas",
      ok: judulWords >= 1 && judulWords <= 6,
      note: judulWords === 0
        ? "Judul belum diisi."
        : judulWords <= 6
          ? `${judulWords} kata, gampang diingat.`
          : `${judulWords} kata, agak panjang buat diingat/dicari.`,
    },
    {
      label: "Logline 1 kalimat",
      ok: loglineWords >= 10 && loglineWords <= 35,
      note: loglineWords === 0
        ? "Logline belum diisi."
        : loglineWords < 10
          ? `${loglineWords} kata, terlalu tipis: siapa tokohnya, mau apa, apa halangannya?`
          : loglineWords <= 35
            ? `${loglineWords} kata, pas buat satu napas.`
            : `${loglineWords} kata, kepanjangan buat logline.`,
    },
    {
      label: "Blurb 50-150 kata",
      ok: blurbWords >= 50 && blurbWords <= 150,
      note: blurbWords === 0
        ? "Blurb belum diisi."
        : blurbWords < 50
          ? `${blurbWords} kata, masih terlalu sedikit buat menjual cerita.`
          : blurbWords <= 150
            ? `${blurbWords} kata, ukuran blurb yang sehat.`
            : `${blurbWords} kata, pembaca keburu lelah sebelum klik baca.`,
    },
    {
      label: "Ada konflik/pertaruhan",
      ok: hasConflict,
      note: hasConflict
        ? "Ada penanda konflik atau pilihan sulit."
        : "Belum terasa konfliknya. Apa yang dipertaruhkan tokoh?",
    },
    {
      label: "Hook menggigit",
      ok: hookWords >= 3 && hookWords <= 25,
      note: hookWords === 0
        ? "Hook (kalimat pembuka) belum diisi."
        : hookWords > 25
          ? `${hookWords} kata, hook kepanjangan buat kalimat pertama.`
          : /[?!]/.test(hookText)
            ? "Pendek dan ada tanda tanya/seru, menarik rasa penasaran."
            : "Pendek. Pastikan kalimat pertamanya bikin penasaran.",
    },
    {
      label: "Tanpa spoiler akhir",
      ok: !spoiler,
      note: spoiler
        ? "Blurb membocorkan akhir cerita. Simpan buat pembaca."
        : "Akhir cerita tidak dibocorkan.",
    },
  ];
  return {
    judulWords, loglineWords, blurbWords, hookWords, checks,
    score: Math.round(
      (checks.filter((c) => c.ok).length / checks.length) * 100,
    ),
  };
}

/* ---------------- outline / beat sheet / arc ---------------- */

export interface OutlineInput {
  premis: string;
  tokoh: string;
  keinginan: string;
  luka: string;
  akhir: string;
  outline: string;
}

export interface OutlineResult {
  beats: string[];
  beatCount: number;
  checks: BlurbCheck[];
  score: number;
}

const BEAT_KEYS: { label: string; re: RegExp }[] = [
  { label: "Pembuka/hook", re: /\b(pembuka|hook|prolog|awal|dunia (?:awal|biasa))\b/i },
  { label: "Pemicu (inciting incident)", re: /\b(pemicu|inciting|kejadian|peristiwa|panggilan|masalah muncul)\b/i },
  { label: "Titik tengah", re: /\b(titik tengah|midpoint|pertengahan|taruhan naik)\b/i },
  { label: "Krisis/klimaks", re: /\b(klimaks|krisis|puncak|pertarungan akhir|titik terendah)\b/i },
  { label: "Resolusi/akhir", re: /\b(resolusi|akhir|penutup|epilog|selesai|damai)\b/i },
];

export function outlineCheck(input: OutlineInput): OutlineResult {
  const beats = input.outline
    .split("\n")
    .map((line) => line.replace(/^\s*(?:[-•–]|\d+[.)])\s+/, "").trim())
    .filter(Boolean);
  const checks: BlurbCheck[] = [
    {
      label: "Premis jelas",
      ok: countWords(input.premis) >= 8,
      note: countWords(input.premis) >= 8
        ? "Premis cukup buat jadi kompas cerita."
        : "Premis masih tipis: siapa, mau apa, apa halangannya?",
    },
    {
      label: "Keinginan tokoh",
      ok: input.keinginan.trim().length >= 3,
      note: input.keinginan.trim()
        ? "Tokoh punya tujuan yang bisa dikejar."
        : "Tokoh belum punya keinginan yang jelas.",
    },
    {
      label: "Luka/kebutuhan tokoh",
      ok: input.luka.trim().length >= 3,
      note: input.luka.trim()
        ? "Ada luka/kebutuhan: bahan arc tokoh."
        : "Arc butuh luka atau kebutuhan batin, bukan cuma tujuan luar.",
    },
    {
      label: "Akhir terbayang",
      ok: input.akhir.trim().length >= 3,
      note: input.akhir.trim()
        ? "Akhir sudah terbayang, beat bisa diarahkan ke sana."
        : "Akhir belum terbayang: cerita rawan muter-muter.",
    },
    ...BEAT_KEYS.map((beat) => {
      const found = beats.some((line) => beat.re.test(line)) ||
        beat.re.test(input.outline);
      return {
        label: `Beat: ${beat.label}`,
        ok: found,
        note: found
          ? "Sudah ada di outline."
          : beats.length
            ? "Belum terbaca di outline."
            : "Outline masih kosong, beat ini belum ada.",
      };
    }),
  ];
  return {
    beats, beatCount: beats.length, checks,
    score: Math.round(
      (checks.filter((c) => c.ok).length / checks.length) * 100,
    ),
  };
}

/** Body bab Studio Sastra (markup ringan) -> teks polos buat tool. */
export function stripChapterMarkup(body: string): string {
  return body
    .split("\n")
    .map((line) =>
      line
        .replace(/\[\[bible:[^|\]]+\|((?:[^\]]|\](?!\]))+)\]\]/g, "$1")
        .replace(/\*\*([^*]+)\*\*/g, "$1")
        .replace(/\*([^*]+)\*/g, "$1")
        .replace(/^#{1,6}\s+/, "")
        .trim(),
    )
    .filter(Boolean)
    .join("\n\n");
}

/* ---------------- susun teks kiriman + catatan revisi ---------------- */

/** Teks berlabel buat AI/admin (konteks tool ikut, maks antrean). */
export function composeToolText(
  tool: KepenulisanToolDef,
  parts: { label: string; text: string }[],
  localSummary: string,
): string {
  const body = parts
    .filter((p) => p.text.trim())
    .map((p) => `${p.label}:\n${p.text.trim()}`)
    .join("\n\n");
  const summary = localSummary.trim()
    ? `\n\n[Hitungan lokal ${tool.name}]\n${localSummary.trim()}`
    : "";
  return `${body}${summary}`.slice(0, 30000);
}

/** Judul kiriman antrean: nama tool asli tetap terbaca admin. */
export function toolRequestTitle(
  tool: KepenulisanToolDef, workTitle: string, chapterTitle: string,
): string {
  const context = [chapterTitle.trim(), workTitle.trim()]
    .filter(Boolean).join(" · ");
  return (context ? `${tool.name} — ${context}` : tool.name).slice(0, 200);
}

/** Isi catatan revisi yang disimpan ke dokumen notes karya. */
export function revisionNoteBody(input: {
  toolName: string;
  chapterTitle: string;
  localSummary: string;
  aiReply: string;
  dateLabel: string;
}): string {
  const lines = [
    `## ${input.toolName} — ${input.dateLabel}`,
  ];
  if (input.chapterTitle.trim()) {
    lines.push(`Bab/bagian: ${input.chapterTitle.trim()}`);
  }
  if (input.localSummary.trim()) {
    lines.push("", "Hitungan lokal:", input.localSummary.trim());
  }
  if (input.aiReply.trim()) {
    lines.push("", "Diagnosis AI:", input.aiReply.trim());
  }
  lines.push("", "---", "");
  return lines.join("\n");
}
