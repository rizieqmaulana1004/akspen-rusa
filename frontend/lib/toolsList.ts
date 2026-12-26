// Daftar slug + nama + ikon Tools Belajar (ringan, tanpa
// komponen) buat pemilih isi Section Beranda di panel admin,
// render section Tools di Beranda, kartu /tools, dan judul
// tab /tools/[slug]. Satu sumber urutan: HP dan desktop sama.
// Slug harus sama dengan render di components/ToolsRegistry.tsx.

export interface ToolOption {
  slug: string;
  name: string;
  desc: string;
  /** Path SVG 24x24 stroke; tiap tool ikonnya beda. */
  icon: string;
}

export const TOOL_OPTIONS: ToolOption[] = [
  { slug: "tanya-ai", name: "Tanya AI", desc: "Tanya materi kepenulisan dan bahasa.", icon: "M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 1 1-7.6-12.7 8.38 8.38 0 0 1 3.8.9L21 3v8.5z" },
  { slug: "kbbi", name: "Cek KBBI & Kata Baku", desc: "Makna, kelas kata, dan bentuk baku.", icon: "M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" },
  { slug: "tesaurus", name: "Tesaurus", desc: "Sinonim dan antonim satu kata.", icon: "M8 3v18M8 7l-4 4 4 4M16 21V3M16 17l4-4-4-4" },
  { slug: "kamus-bahasa", name: "Kamus Bahasa Dunia", desc: "Arti, kelas kata, contoh, padanan.", icon: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" },
  { slug: "translate", name: "Penerjemah", desc: "Terjemahkan teks antar bahasa dunia.", icon: "M5 8h14M12 5v3c0 4-2.5 7.5-6 9M8 13c1.5 2.5 4 4.5 7 5.5M14 21l4-9 4 9M15.5 17.5h5" },
  { slug: "kosakata-sastra", name: "Kosakata Sastra", desc: "Kata sastra, makna, contoh kalimat.", icon: "M20.2 3.8a6 6 0 0 0-8.4 0L5 10.6V19h8.4l6.8-6.8a6 6 0 0 0 0-8.4zM16 8L8 16M5 19l3-3" },
  { slug: "kamus-istilah", name: "Kamus Istilah Kepenulisan", desc: "POV, dialog tag, klimaks, dan lainnya.", icon: "M5 4h11l3 3v13H5zM9 9h6M9 13h4" },
  { slug: "cek-ejaan", name: "Cek Ejaan PUEBI/EYD", desc: "Kata baku, di-/ke-, kapital, tanda baca.", icon: "M20 6L9 17l-5-5" },
  { slug: "hitung-kata", name: "Hitung Kata & Cek Kata Berulang", desc: "Statistik draf dan kata yang berulang.", icon: "M9 4L7 20M17 4l-2 16M4 9h17M3 15h17" },
  { slug: "analisis-bab", name: "Analisis Bab", desc: "Struktur, ritme, dan hook satu bab dinilai AI atau admin.", icon: "M4 20V10M10 20V4M16 20v-7M22 20H2" },
  { slug: "analisis-dialog", name: "Analisis Dialog", desc: "Porsi dialog dihitung lokal, kealamian dialog dinilai AI atau admin.", icon: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2zM8 8h8M8 12h5" },
  { slug: "analisis-narasi", name: "Analisis Narasi", desc: "POV, deskripsi, dan ritme narasi dinilai AI atau admin.", icon: "M3 6c3-2 6 2 9 0s6 2 9 0M3 12c3-2 6 2 9 0s6 2 9 0M3 18c3-2 6 2 9 0s6 2 9 0" },
  { slug: "riwayat-analisis", name: "Riwayat Analisis", desc: "Status dan hasil analisis AI/admin milikmu.", icon: "M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2" },
  { slug: "nama-tokoh", name: "Generator Nama Tokoh", desc: "Nama acak buat tokohmu.", icon: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" },
  { slug: "prompt-latihan", name: "Prompt Latihan", desc: "Prompt lokal atau dibuat AI.", icon: "M13 2L3 14h7l-1 8 10-12h-7z" },
];

export function toolOption(slug: string): ToolOption | undefined {
  return TOOL_OPTIONS.find((t) => t.slug === slug);
}
