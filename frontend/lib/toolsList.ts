// Daftar slug + nama + ikon Tools Belajar (ringan, tanpa
// komponen) buat pemilih isi Section Beranda di panel admin,
// render section Tools di Beranda, kartu /tools, dan judul
// tab /tools/[slug]. Satu sumber urutan: HP dan desktop sama.
// Slug harus sama dengan render di components/ToolsRegistry.tsx.

export type ToolCategory = "Kepenulisan" | "Bahasa Indonesia" | "Bahasa Asing" | "Sastra" | "Belajar";

export const TOOL_CATEGORIES: ToolCategory[] = ["Kepenulisan", "Bahasa Indonesia", "Bahasa Asing", "Sastra", "Belajar"];

export interface ToolOption {
  slug: string;
  category: ToolCategory;
  name: string;
  desc: string;
  /** Path SVG 24x24 stroke; tiap tool ikonnya beda. */
  icon: string;
}

export const TOOL_OPTIONS: ToolOption[] = [
  { slug: "tanya-ai", category: "Belajar", name: "Tanya AI", desc: "Tanya materi kepenulisan dan bahasa.", icon: "M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 1 1-7.6-12.7 8.38 8.38 0 0 1 3.8.9L21 3v8.5z" },
  { slug: "kbbi", category: "Bahasa Indonesia", name: "Cek KBBI & Kata Baku", desc: "Makna, kelas kata, dan bentuk baku.", icon: "M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" },
  { slug: "tesaurus", category: "Bahasa Indonesia", name: "Tesaurus", desc: "Sinonim dan antonim satu kata.", icon: "M8 3v18M8 7l-4 4 4 4M16 21V3M16 17l4-4-4-4" },
  { slug: "kamus-bahasa", category: "Bahasa Asing", name: "Kamus Bahasa Dunia", desc: "Arti, kelas kata, contoh, padanan.", icon: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" },
  { slug: "translate", category: "Bahasa Asing", name: "Penerjemah", desc: "Terjemahkan teks antar bahasa dunia.", icon: "M5 8h14M12 5v3c0 4-2.5 7.5-6 9M8 13c1.5 2.5 4 4.5 7 5.5M14 21l4-9 4 9M15.5 17.5h5" },
  { slug: "kosakata-sastra", category: "Sastra", name: "Kosakata Sastra", desc: "Kata sastra, makna, contoh kalimat.", icon: "M20.2 3.8a6 6 0 0 0-8.4 0L5 10.6V19h8.4l6.8-6.8a6 6 0 0 0 0-8.4zM16 8L8 16M5 19l3-3" },
  { slug: "kamus-istilah", category: "Kepenulisan", name: "Kamus Istilah Kepenulisan", desc: "POV, dialog tag, klimaks, dan lainnya.", icon: "M5 4h11l3 3v13H5zM9 9h6M9 13h4" },
  { slug: "cek-ejaan", category: "Bahasa Indonesia", name: "Cek Ejaan PUEBI/EYD", desc: "Kata baku, di-/ke-, kapital, tanda baca.", icon: "M20 6L9 17l-5-5" },
  { slug: "hitung-kata", category: "Kepenulisan", name: "Hitung Kata & Cek Kata Berulang", desc: "Statistik draf dan kata yang berulang.", icon: "M9 4L7 20M17 4l-2 16M4 9h17M3 15h17" },
  { slug: "analisis-bab", category: "Kepenulisan", name: "Analisis Bab", desc: "Struktur, ritme, dan hook satu bab dinilai AI atau admin.", icon: "M4 20V10M10 20V4M16 20v-7M22 20H2" },
  { slug: "analisis-dialog", category: "Kepenulisan", name: "Analisis Dialog", desc: "Porsi dialog dihitung lokal, kealamian dialog dinilai AI atau admin.", icon: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2zM8 8h8M8 12h5" },
  { slug: "analisis-narasi", category: "Kepenulisan", name: "Analisis Narasi", desc: "POV, deskripsi, dan ritme narasi dinilai AI atau admin.", icon: "M3 6c3-2 6 2 9 0s6 2 9 0M3 12c3-2 6 2 9 0s6 2 9 0M3 18c3-2 6 2 9 0s6 2 9 0" },
  { slug: "riwayat-analisis", category: "Kepenulisan", name: "Riwayat Analisis", desc: "Status dan hasil analisis AI/admin milikmu.", icon: "M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2" },
  { slug: "nama-tokoh", category: "Kepenulisan", name: "Generator Nama Tokoh", desc: "Nama acak buat tokohmu.", icon: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" },
  { slug: "prompt-latihan", category: "Kepenulisan", name: "Prompt Latihan", desc: "Prompt lokal atau dibuat AI.", icon: "M13 2L3 14h7l-1 8 10-12h-7z" },
  { slug: "cek-kemiripan", category: "Kepenulisan", name: "Cek Kemiripan Teks", desc: "Bandingkan dua teks dan frasa yang sama.", icon: "M8 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3M16 3h3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-3M9 8l6 8M15 8l-6 8" },
  { slug: "konsistensi-tokoh", category: "Kepenulisan", name: "Konsistensi Tokoh & Timeline", desc: "Nama, umur, dialog tag, urutan waktu.", icon: "M4 19V5M4 15c3-2 5 2 8 0s5 2 8 0M4 9c3-2 5 2 8 0s5 2 8 0" },
  { slug: "plot-hole", category: "Kepenulisan", name: "Cek Plot Hole", desc: "Sinyal sebab-akibat yang menggantung.", icon: "M12 3a9 9 0 1 0 9 9M12 7v5l3 3M17 3l4 4-4 4" },
  { slug: "show-dont-tell", category: "Kepenulisan", name: "Show Don't Tell", desc: "Kata lemah, pasif, ritme, keterbacaan.", icon: "M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" },
  { slug: "cek-pov", category: "Kepenulisan", name: "Cek POV", desc: "Sudut pandang dan lompat kepala.", icon: "M12 3l9 6-9 6-9-6zM3 15l9 6 9-6" },
  { slug: "judul-blurb", category: "Kepenulisan", name: "Judul, Logline & Blurb", desc: "Judul, logline, blurb, hook pembuka.", icon: "M4 4h16v16H4zM8 8h8M8 12h5M8 16h7" },
  { slug: "outline-beat", category: "Kepenulisan", name: "Outline & Beat Sheet", desc: "Beat cerita dan arc tokoh.", icon: "M5 4v16M5 6h11l-2 3 2 3H5M5 16h8" },
  { slug: "tata-bahasa", category: "Bahasa Indonesia", name: "Tata Bahasa & Imbuhan", desc: "Bedah imbuhan dan kata dasar dugaan.", icon: "M4 7V5h16v2M9 20h6M12 5v15" },
  { slug: "struktur-kalimat", category: "Bahasa Indonesia", name: "Struktur Kalimat SPOK", desc: "Tandai S-P-O-K plus saran perbaikan.", icon: "M4 6h16M4 12h10M4 18h13" },
  { slug: "idiom-peribahasa-majas", category: "Sastra", name: "Idiom, Peribahasa & Majas", desc: "Makna dan contoh ungkapan kiasan.", icon: "M12 3l2.5 5.5L20 10l-4 4 1 6-5-3-5 3 1-6-4-4 5.5-1.5z" },
  { slug: "puisi", category: "Sastra", name: "Puisi, Pantun & Haiku", desc: "Suku kata, rima, pantun a-b-a-b, haiku 5-7-5.", icon: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" },
  { slug: "fonetik-ipa", category: "Bahasa Asing", name: "Fonetik IPA", desc: "Simbol dan transkripsi bunyi IPA.", icon: "M4 10v4h4l5 5V5L8 10zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11" },
  { slug: "konjugasi", category: "Bahasa Asing", name: "Konjugasi Kata Kerja", desc: "Bentuk kata kerja bahasa populer.", icon: "M6 3v18M6 8h9a3 3 0 0 1 0 6H6M15 14l5 7" },
  { slug: "tes-cefr", category: "Belajar", name: "Tes Level CEFR", desc: "Ukur level A1 sampai C1.", icon: "M4 20V14M10 20V10M16 20V6M22 20H2" },
  { slug: "koreksi-kalimat", category: "Bahasa Asing", name: "Koreksi Kalimat", desc: "Perbaikan plus penjelasan Indonesia.", icon: "M5 12l4 4L19 6M5 20h14" },
  { slug: "flashcard-srs", category: "Belajar", name: "Flashcard SRS & Kosakata", desc: "Ulasan terjadwal dan catatan kosakata.", icon: "M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 10h16M8 15h5" },
  { slug: "etimologi-keluarga-kata", category: "Bahasa Indonesia", name: "Etimologi & Keluarga Kata", desc: "Asal serapan dan keluarga kata Indonesia.", icon: "M12 3v18M5 8c4 0 7 3 7 7M19 8c-4 0-7 3-7 7" },
  { slug: "contoh-kalimat", category: "Bahasa Indonesia", name: "Contoh Kalimat", desc: "Contoh kalimat per kata dan pola.", icon: "M4 6h16M4 12h16M4 18h10" },
  { slug: "kolokasi-frekuensi", category: "Bahasa Indonesia", name: "Kolokasi & Frekuensi", desc: "Pasangan kata lazim dan frekuensi relatif lokal.", icon: "M7 7h10M7 12h10M7 17h6M4 7h.01M4 12h.01M4 17h.01" },
  { slug: "konkordansi-klasik", category: "Sastra", name: "Konkordansi Klasik", desc: "Cari kata dalam cuplikan sastra klasik.", icon: "M11 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM20 20l-4-4" },
  { slug: "perpustakaan-klasik", category: "Sastra", name: "Perpustakaan Klasik", desc: "Karya domain publik dan cuplikan bacanya.", icon: "M4 4h4v16H4zM10 4h4v16h-4zM16 5l4-1 3 15-4 1z" },
  { slug: "gaya-penulis-klasik", category: "Sastra", name: "Gaya Penulis Klasik", desc: "Statistik gaya penulis klasik vs teksmu.", icon: "M4 20c4-10 8-14 16-16-2 8-6 12-16 16zM4 20c3-6 7-10 12-12" },
  { slug: "bank-kutipan", category: "Sastra", name: "Bank Kutipan", desc: "Kutipan domain publik siap salin.", icon: "M7 7h4v4c0 4-2 6-4 7M15 7h4v4c0 4-2 6-4 7" },
  { slug: "pacing-cliffhanger", category: "Kepenulisan", name: "Pacing & Cliffhanger", desc: "Tempo bab dan kekuatan akhir menggantung.", icon: "M4 18l5-8 4 5 7-11M4 21h16" },
  { slug: "suara-tokoh-dialog", category: "Kepenulisan", name: "Suara Tokoh & Dialog Tag", desc: "Profil suara tokoh dan bank dialog tag.", icon: "M8 10h8M8 14h5M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" },
  { slug: "sinopsis-pitch-query", category: "Kepenulisan", name: "Sinopsis, Pitch & Query", desc: "Sinopsis, pitch, dan query letter siap sunting.", icon: "M6 3h9l4 4v14H6zM15 3v5h5M9 13h7M9 17h5" },
  { slug: "riset-sitasi-pustaka", category: "Belajar", name: "Riset, Sitasi & Pustaka", desc: "Sitasi APA, MLA, Chicago dan daftar pustaka.", icon: "M5 4h14v16H5zM9 8h6M9 12h6M9 16h4" },
  { slug: "kosakata-bacaan-flashcard", category: "Belajar", name: "Kosakata dari Bacaan", desc: "Ambil kata sulit dari teks ke flashcard.", icon: "M4 5h16v14H4zM8 9h8M8 13h5M16 16l4 4" },
  { slug: "kuis-pemahaman-teks", category: "Belajar", name: "Kuis Pemahaman Teks", desc: "Soal pemahaman dari teks bacaan.", icon: "M9 9a3 3 0 1 1 4.6 2.3c-.9.4-1.6 1-1.6 2.2M12 17h.01M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z" },
  { slug: "false-friends-phrasal-irregular", category: "Bahasa Asing", name: "False Friends & Phrasal Verbs", desc: "Jebakan kata, phrasal, irregular verbs.", icon: "M8 5h11M8 12h11M8 19h11M4 5h.01M4 12h.01M4 19h.01" },
  { slug: "alfabet-aksara-transliterasi", category: "Bahasa Asing", name: "Alfabet, Aksara & Transliterasi", desc: "Huruf dunia dan alih aksara teks.", icon: "M5 20L12 4l7 16M8 14h8" },
  { slug: "linimasa-sastra", category: "Sastra", name: "Linimasa Sastra", desc: "Peristiwa sastra Indonesia dan dunia.", icon: "M4 12h16M7 12V6M12 12v6M17 12V6" },
  { slug: "close-reading-klasik", category: "Sastra", name: "Close Reading Klasik", desc: "Anotasi diksi, citraan, majas, tema.", icon: "M4 5h16v14H4zM8 9h8M8 13h8M8 17h5" },
];

export function toolOption(slug: string): ToolOption | undefined {
  return TOOL_OPTIONS.find((t) => t.slug === slug);
}
