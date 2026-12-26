// Tampilan tools: format angka seragam + saring data kotor di
// permukaan member (audit tools 2026-12-27 wilayah D). Data
// sumber tidak diubah; yang kotor disembunyikan/dirapikan
// saat ditampilkan saja.

/** Jumlah: angka utuh persis, tanpa pemisah ribuan/titik/koma,
 *  selalu dibulatkan ke bawah. 1078 -> "1078", 54.9 -> "54". */
export function formatToolCount(n: number): string {
  return String(Math.floor(Number.isFinite(n) ? n : 0));
}

/** Desimal gaya Indonesia: koma, bukan titik. 8.5 -> "8,5". */
export function formatToolDecimal(n: number, digits = 1): string {
  const safe = Number.isFinite(n) ? n : 0;
  return safe.toFixed(digits).replace(".", ",");
}

/** Persen bulat ke bawah, tanpa desimal: 59.9 -> "59%". */
export function formatToolPercent(n: number): string {
  const safe = Number.isFinite(n) ? n : 0;
  return `${Math.floor(safe)}%`;
}

// --- Saring istilah/kata kotor ------------------------------------

/** Entri layak tampil di daftar kamus/kosakata/idiom: bukan
 *  sisa imbuhan ("-el-", "-tah"), bukan satu huruf/simbol,
 *  bukan angka mentah. */
export function isCleanTerm(term: string): boolean {
  const t = term.trim();
  if (t.length < 2) return false;
  if (/^-/.test(t) || /-$/.test(t)) return false;
  if (!/[a-zA-ZÀ-ÿ]/.test(t)) return false;
  if (/^\d+$/.test(t)) return false;
  return true;
}

const NAME_TOKENS = new Set([
  "abdul", "abu", "ahmad", "ali", "amin", "andi", "ani", "budi",
  "dewi", "dian", "eko", "fatimah", "hadi", "hasan", "hendra",
  "ibrahim", "ilham", "indah", "ismail", "joko", "khalid",
  "muhammad", "mohammad", "nur", "putri", "rahman", "rahim",
  "ratna", "rina", "rizki", "sari", "siti", "slamet", "sri",
  "sulaiman", "supri", "suryadi", "sutrisno", "umar", "usman",
  "wahyu", "wati", "yusuf", "zainal", "bakar", "bakri",
]);

/** Kolokasi yang isinya nama orang ("abdul rahman") bukan
 *  pasangan kata; sembunyikan dari daftar kolokasi. */
export function isPersonNamePhrase(term: string): boolean {
  const tokens = term.trim().toLowerCase().split(/\s+/);
  if (tokens.length < 2) return false;
  return tokens.every((t) => NAME_TOKENS.has(t));
}

export function isCleanCollocation(term: string): boolean {
  return isCleanTerm(term) && !isPersonNamePhrase(term);
}

// --- Alfabet: nama Unicode Inggris mentah --------------------------

const UNICODE_WORD_ID: Record<string, string> = {
  capital: "kapital", small: "kecil", letter: "huruf",
  digit: "angka", symbol: "simbol", sign: "tanda",
  mark: "tanda", punctuation: "tanda baca", vowel: "vokal",
  consonant: "konsonan", musical: "musik", combining: "gabungan",
  balinese: "Bali", javanese: "Jawa", sundanese: "Sunda",
  buginese: "Bugis", makasar: "Makassar", batak: "Batak",
  rejang: "Rejang", latin: "Latin", greek: "Yunani",
  cyrillic: "Kiril", arabic: "Arab", hebrew: "Ibrani",
  devanagari: "Dewanagari", thai: "Thai", hangul: "Hangul",
  hiragana: "Hiragana", katakana: "Katakana", han: "Han",
  with: "dengan", and: "dan", of: "dari", for: "untuk",
  acute: "aksen akut", grave: "aksen gravis",
  circumflex: "aksen sirkumfleks", tilde: "tanda tilde",
  diaeresis: "tanda umlaut", cedilla: "tanda sedila",
  macron: "tanda makron", breve: "tanda breve",
  ogonek: "tanda ogonek", caron: "tanda karon",
  ring: "tanda cincin", hook: "tanda kait",
  above: "di atas", below: "di bawah", dot: "titik",
  full: "penuh", half: "setengah", long: "panjang",
  short: "pendek", double: "ganda", single: "tunggal",
};

/** Nama entri aksara yang masih Inggris mentah panjang
 *  ("balinese musical symbol combining...") disembunyikan;
 *  huruf biasa diindonesiakan kata per kata. */
export function isRawUnicodeJunk(term: string): boolean {
  const t = term.trim().toLowerCase();
  if (/combining|musical symbol|symbol for|control|private use/.test(t)) {
    return true;
  }
  return t.split(/\s+/).length > 6;
}

export function indonesianizeUnicodeName(term: string): string {
  const t = term.trim();
  if (!/[a-z]/.test(t) || t.length <= 2) return t;
  const words = t.split(/\s+/);
  const mapWord = (w: string) => {
    const lower = w.toLowerCase().replace(/[^a-z-]/g, "");
    return UNICODE_WORD_ID[lower] ?? w;
  };
  // Pola Unicode "<Aksara> Capital/Small Letter X ..." dibalik
  // jadi urutan Indonesia "Huruf Kapital/Kecil <Aksara> X ...".
  const letterAt = words.findIndex(
    (w) => w.toLowerCase() === "letter",
  );
  if (letterAt >= 1) {
    const before = words.slice(0, letterAt);
    const sizeAt = before.findIndex((w) =>
      ["capital", "small"].includes(w.toLowerCase()),
    );
    const script = before
      .filter((_, i) => i !== sizeAt)
      .map(mapWord)
      .join(" ");
    const size = sizeAt >= 0 ? ` ${mapWord(before[sizeAt])}` : "";
    const rest = words.slice(letterAt + 1).map(mapWord).join(" ");
    const out = `Huruf${size}${script ? ` ${script}` : ""}${rest ? ` ${rest}` : ""}`;
    return out.charAt(0).toUpperCase() + out.slice(1);
  }
  const out = words.map(mapWord).join(" ");
  return out.charAt(0).toUpperCase() + out.slice(1);
}

// --- Kamus istilah: dump kamus umum bukan istilah kepenulisan -----

const WRITING_CATEGORIES = [
  "kepenulisan", "penulisan", "sastra", "cerita", "tokoh",
  "dialog", "narasi", "plot", "struktur", "gaya", "pov",
  "sudut pandang", "worldbuilding", "genre", "puisi", "prosa",
  "editorial", "penerbitan", "umum",
];

/** Kategori panel yang bukan wilayah kepenulisan (dump kamus
 *  umum) tidak ditampilkan di Kamus Istilah Kepenulisan.
 *  "Umum" dari istilah admin tetap tampil. */
export function isWritingCategory(category: string): boolean {
  const c = category.trim().toLowerCase();
  if (!c) return true;
  return WRITING_CATEGORIES.some((w) => c.includes(w));
}
