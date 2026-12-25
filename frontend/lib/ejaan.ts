// Cek ejaan PUEBI/EYD rule-based ringan, murni client-side
// (semangat eyd-v/cek-ejaan-puebi: kaidah EYD V jadi aturan
// yang bisa diperiksa mesin). Ini linter bantu belajar, bukan
// penentu mutlak: tiap temuan membawa kaidahnya supaya member
// bisa menilai sendiri. Teks tidak dikirim ke mana pun.

import { bentukBaku } from "./kataBaku.ts";
import { tokenizeWords } from "./toolsBelajar.ts";

export interface EjaanFinding {
  /** Jenis kaidah, mis. "Kata baku", "Kata depan di/ke". */
  rule: string;
  /** Potongan teks yang bermasalah. */
  excerpt: string;
  /** Saran perbaikan. */
  suggestion: string;
  /** Penjelasan kaidah singkat. */
  note: string;
}

const INFORMAL: Record<string, string> = {
  yg: "yang",
  dgn: "dengan",
  utk: "untuk",
  krn: "karena",
  sdh: "sudah",
  blm: "belum",
  tdk: "tidak",
  gak: "tidak",
  nggak: "tidak",
  enggak: "tidak",
  aja: "saja",
  banget: "sangat",
  gimana: "bagaimana",
  kenapa: "mengapa",
  kayak: "seperti",
  kalo: "kalau",
  emang: "memang",
  udah: "sudah",
  dapet: "dapat",
  liat: "lihat",
  bikin: "membuat",
  ngomong: "berbicara",
};

// Kata kerja yang lazim salah pisah sesudah "di-": "di tulis".
const DI_VERBS = new Set([
  "tulis", "baca", "buat", "ambil", "lihat", "dengar", "makan",
  "minum", "pakai", "gunakan", "beri", "kirim", "simpan", "buka",
  "tutup", "pukul", "tendang", "lempar", "tangkap", "cari",
  "temukan", "pilih", "ajar", "latih", "nilai", "periksa",
  "selesaikan", "kerjakan", "lakukan", "ucapkan", "katakan",
  "ceritakan", "gambarkan", "jelaskan", "sebutkan", "tunjukkan",
]);

// Kata tempat yang lazim salah gabung sesudah "di/ke":
// "dirumah", "kesekolah".
const PLACE_NOUNS = [
  "rumah", "sekolah", "pasar", "kantor", "jalan", "kota", "desa",
  "sungai", "gunung", "laut", "pantai", "taman", "masjid",
  "gereja", "kampus", "kelas", "dapur", "kamar", "atas", "bawah",
  "dalam", "luar", "sini", "sana", "situ", "mana",
];

function push(
  findings: EjaanFinding[],
  seen: Set<string>,
  finding: EjaanFinding,
): void {
  const key = `${finding.rule}|${finding.excerpt.toLowerCase()}`;
  if (seen.has(key) || findings.length >= 40) return;
  seen.add(key);
  findings.push(finding);
}

export function checkEjaan(text: string): EjaanFinding[] {
  const findings: EjaanFinding[] = [];
  const seen = new Set<string>();
  if (!text.trim()) return findings;

  const words = tokenizeWords(text);
  const lower = words.map((w) => w.toLowerCase());

  // 1. Kata tidak baku + ragam informal per kata.
  for (const word of lower) {
    const baku = bentukBaku(word);
    if (baku) {
      push(findings, seen, {
        rule: "Kata baku",
        excerpt: word,
        suggestion: baku,
        note: `“${word}” bukan bentuk baku; KBBI memakai “${baku}”.`,
      });
      continue;
    }
    const formal = INFORMAL[word];
    if (formal) {
      push(findings, seen, {
        rule: "Ragam baku",
        excerpt: word,
        suggestion: formal,
        note: `“${word}” ragam percakapan; dalam tulisan baku pakai “${formal}” (dialog tokoh boleh saja).`,
      });
    }
  }

  // 2. di- awalan salah pisah + di/ke kata depan salah gabung.
  for (let i = 0; i + 1 < lower.length; i++) {
    if (lower[i] === "di" && DI_VERBS.has(lower[i + 1])) {
      push(findings, seen, {
        rule: "Awalan di-",
        excerpt: `di ${lower[i + 1]}`,
        suggestion: `di${lower[i + 1]}`,
        note: "di- sebagai awalan kata kerja pasif ditulis serangkai dengan kata dasarnya.",
      });
    }
    if (lower[i + 1] === "nya" && lower[i].length >= 3) {
      push(findings, seen, {
        rule: "Klitik -nya",
        excerpt: `${lower[i]} nya`,
        suggestion: `${lower[i]}nya`,
        note: "-nya sebagai klitik ditulis serangkai dengan kata sebelumnya.",
      });
    }
    if (
      (lower[i + 1] === "pun" || lower[i + 1] === "lah" || lower[i + 1] === "kah") &&
      !["apa", "siapa", "mana", "bagaimana", "mengapa", "kapan"].includes(lower[i])
    ) {
      push(findings, seen, {
        rule: "Partikel -pun/-lah/-kah",
        excerpt: `${lower[i]} ${lower[i + 1]}`,
        suggestion: `${lower[i]}${lower[i + 1]}`,
        note: "Partikel -pun, -lah, -kah ditulis serangkai dengan kata sebelumnya (kecuali kata tanya seperti apa pun).",
      });
    }
  }
  for (const word of lower) {
    for (const prep of ["di", "ke"] as const) {
      if (
        word.startsWith(prep) &&
        PLACE_NOUNS.includes(word.slice(prep.length))
      ) {
        push(findings, seen, {
          rule: "Kata depan di/ke",
          excerpt: word,
          suggestion: `${prep} ${word.slice(prep.length)}`,
          note: "di/ke sebagai kata depan penunjuk tempat ditulis terpisah dari kata yang mengikutinya.",
        });
      }
    }
  }

  // 3. Kapital awal kalimat.
  const sentences = text.split(/(?<=[.!?])\s+|\n+/);
  for (const sentence of sentences) {
    const first = sentence.trim().match(/^[a-z]/);
    if (first) {
      const word = tokenizeWords(sentence)[0] ?? "";
      push(findings, seen, {
        rule: "Huruf kapital",
        excerpt: word,
        suggestion: word.charAt(0).toUpperCase() + word.slice(1),
        note: "Awal kalimat diawali huruf kapital.",
      });
    }
  }

  // 4. Tanda baca + spasi.
  if (/\s+[,.!?;:]/.test(text)) {
    push(findings, seen, {
      rule: "Tanda baca",
      excerpt: "spasi sebelum tanda baca",
      suggestion: "rapatkan ke kata sebelumnya",
      note: "Tanda baca (titik, koma, tanda tanya, dll.) ditulis rapat sesudah kata, tanpa spasi sebelumnya.",
    });
  }
  if (/[,.!?;:](?=[A-Za-zÀ-ÿ])/.test(text)) {
    push(findings, seen, {
      rule: "Tanda baca",
      excerpt: "tanda baca menempel kata berikutnya",
      suggestion: "beri satu spasi sesudah tanda baca",
      note: "Sesudah tanda baca diberi satu spasi sebelum kata berikutnya.",
    });
  }
  if (/([.!?])\1+/.test(text)) {
    push(findings, seen, {
      rule: "Tanda baca",
      excerpt: "tanda baca berulang (!! / ?? / ..)",
      suggestion: "satu tanda saja, atau … untuk elipsis",
      note: "EYD memakai satu tanda seru/tanya; keraguan atau jeda memakai tanda elipsis (…).",
    });
  }
  if (/ {2,}/.test(text.replace(/\n/g, " "))) {
    push(findings, seen, {
      rule: "Spasi",
      excerpt: "spasi ganda",
      suggestion: "satu spasi",
      note: "Antarkata cukup satu spasi.",
    });
  }

  // 5. Kata dobel menempel.
  for (let i = 1; i < lower.length; i++) {
    if (lower[i] === lower[i - 1] && lower[i].length >= 2) {
      push(findings, seen, {
        rule: "Kata dobel",
        excerpt: `${lower[i]} ${lower[i]}`,
        suggestion: lower[i],
        note: "Kata yang sama menempel berurutan biasanya salah ketik (kecuali memang disengaja untuk efek).",
      });
    }
  }

  return findings;
}
