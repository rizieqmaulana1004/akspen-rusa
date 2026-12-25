// Tools Belajar ringan, murni client-side: hitung
// kata/kalimat/paragraf, cek kata berulang, dan prompt
// latihan acak. Tanpa panggilan server, teks member tidak
// pernah meninggalkan browser.

export interface TextStats {
  words: number;
  sentences: number;
  paragraphs: number;
  characters: number;
  charactersNoSpaces: number;
  /** Rata-rata kata per kalimat; 0 bila belum ada kalimat. */
  avgWordsPerSentence: number;
  /** Estimasi menit baca (200 kata/menit), dibulatkan ke atas. */
  readingMinutes: number;
}

const WORD_RE = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;

export function tokenizeWords(text: string): string[] {
  return text.match(WORD_RE) ?? [];
}

export function textStats(text: string): TextStats {
  const words = tokenizeWords(text).length;
  // Kalimat = potongan yang diakhiri . ! ? … (atau baris
  // terakhir tanpa tanda akhir tetap dihitung satu).
  const sentenceParts = text
    .split(/[.!?…]+/)
    .filter((part) => tokenizeWords(part).length > 0).length;
  const paragraphs = text
    .split(/\n\s*\n/)
    .filter((part) => part.trim().length > 0).length;
  return {
    words,
    sentences: sentenceParts,
    paragraphs,
    characters: text.length,
    charactersNoSpaces: text.replace(/\s/g, "").length,
    avgWordsPerSentence:
      sentenceParts > 0 ? Math.round((words / sentenceParts) * 10) / 10 : 0,
    readingMinutes: words > 0 ? Math.max(1, Math.ceil(words / 200)) : 0,
  };
}

// Kata fungsi yang wajar berulang; bukan sasaran cek.
const STOPWORDS = new Set([
  "yang", "dan", "di", "ke", "dari", "itu", "ini", "dengan", "untuk",
  "pada", "tidak", "ada", "akan", "juga", "sudah", "atau", "karena",
  "saat", "tapi", "tetapi", "lalu", "kemudian", "dia", "ia", "aku",
  "kamu", "mereka", "kami", "kita", "adalah", "dalam", "oleh", "sebagai",
  "bisa", "lebih", "sangat", "hanya", "saja", "pun", "lah", "kah",
  "nya", "ku", "mu", "sebuah", "para", "setiap", "ketika", "setelah",
  "sebelum", "tentang", "seperti", "hingga", "sampai", "bagi", "tanpa",
]);

export interface RepeatedWord {
  word: string;
  count: number;
}

/**
 * Kata bermakna yang muncul >= minCount kali, terbanyak dulu.
 * Kata fungsi (yang, dan, di, ...) dikecualikan supaya hasil
 * fokus ke kata yang layak diganti variasinya.
 */
export function repeatedWords(
  text: string,
  minCount = 3,
  limit = 20,
): RepeatedWord[] {
  const counts = new Map<string, number>();
  for (const token of tokenizeWords(text)) {
    const word = token.toLowerCase();
    if (word.length < 3 || STOPWORDS.has(word)) continue;
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, count]) => count >= minCount)
    .map(([word, count]) => ({ word, count }))
    .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word, "id"))
    .slice(0, limit);
}

/** Pasangan kata sama yang menempel berurutan ("yang yang"). */
export function adjacentRepeats(text: string): RepeatedWord[] {
  const tokens = tokenizeWords(text).map((t) => t.toLowerCase());
  const counts = new Map<string, number>();
  for (let i = 1; i < tokens.length; i++) {
    if (tokens[i] === tokens[i - 1]) {
      counts.set(tokens[i], (counts.get(tokens[i]) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([word, count]) => ({ word, count }))
    .sort((a, b) => b.count - a.count);
}

export interface PracticePrompt {
  tema: string;
  prompt: string;
  target: string;
}

export const PRACTICE_PROMPTS: PracticePrompt[] = [
  { tema: "POV Ruangan", prompt: "Tulis satu ruangan yang sama dari POV dua tokoh berbeda. Tiap tokoh hanya boleh memperhatikan tiga detail yang berbeda.", target: "±150 kata per POV" },
  { tema: "Dialog Natural", prompt: "Dua tokoh bertengkar soal hal sepele, tapi yang sebenarnya mereka ributkan adalah hal lain yang tidak pernah disebut langsung.", target: "20 baris dialog" },
  { tema: "Dialog Tag", prompt: "Tulis adegan percakapan tanpa dialog tag sama sekali (tanpa \"katanya\", \"ujarnya\"). Pembaca tetap harus tahu siapa bicara dari aksi dan suara tokoh.", target: "±200 kata" },
  { tema: "Deskripsi", prompt: "Deskripsikan pasar pagi hanya lewat bunyi dan bau. Dilarang menyebut warna.", target: "±120 kata" },
  { tema: "Paragraf dan Narasi", prompt: "Satu paragraf panjang tanpa titik yang tetap enak dibaca, lalu pecah jadi paragraf pendek. Bandingkan napasnya.", target: "1 paragraf + versi pecah" },
  { tema: "KBBI", prompt: "Ambil lima kata baku yang sering salah pakai (mis. \"mengubah\" vs \"merubah\") dan pakai masing-masing dalam satu kalimat adegan.", target: "5 kalimat" },
  { tema: "POV Ruangan", prompt: "Tokohmu masuk ruangan yang sudah lama ia tinggalkan. Tulis apa yang berubah lewat benda, bukan lewat penjelasan.", target: "±180 kata" },
  { tema: "Dialog Aksi", prompt: "Tokoh menjelaskan rencana penting sambil melakukan pekerjaan tangan (memasak, memperbaiki motor, melipat baju). Aksi harus mengganggu dan mewarnai dialog.", target: "±250 kata" },
  { tema: "Deskripsi", prompt: "Perkenalkan tokoh lewat barang-barang di tasnya. Tanpa menyebut nama, umur, dan pekerjaannya secara langsung.", target: "±130 kata" },
  { tema: "Plot", prompt: "Tulis tiga versi akhir untuk adegan yang sama: bahagia, pahit, dan menggantung. Masing-masing maksimal tiga kalimat.", target: "3 versi × 3 kalimat" },
  { tema: "Dialog Natural", prompt: "Tulis percakapan telepon satu sisi: hanya suara tokohmu yang terdengar, pembaca menebak lawan bicaranya.", target: "15 baris" },
  { tema: "Narasi", prompt: "Ceritakan kejadian memalukan dari sudut pandang tokoh yang sok tenang. Nada datar, isi kacau.", target: "±200 kata" },
];

/** Prompt acak; hindari mengulang prompt yang sedang tampil. */
export function randomPracticePrompt(
  current?: PracticePrompt | null,
  rng: () => number = Math.random,
): PracticePrompt {
  const pool = current
    ? PRACTICE_PROMPTS.filter((p) => p !== current)
    : PRACTICE_PROMPTS;
  return pool[Math.floor(rng() * pool.length)] ?? PRACTICE_PROMPTS[0];
}
