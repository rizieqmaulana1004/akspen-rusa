// Daftar slug + nama Tools Belajar (ringan, tanpa komponen)
// buat pemilih isi Section Beranda di panel admin dan render
// section Tools di Beranda. Slug harus sama dengan TOOLS di
// components/ToolsRegistry.tsx (halaman /tools/[slug]).

export interface ToolOption {
  slug: string;
  name: string;
}

export const TOOL_OPTIONS: ToolOption[] = [
  { slug: "tanya-ai", name: "Tanya AI" },
  { slug: "kbbi", name: "Cek KBBI & Kata Baku" },
  { slug: "tesaurus", name: "Tesaurus" },
  { slug: "kamus-bahasa", name: "Kamus Bahasa Dunia" },
  { slug: "translate", name: "Translate" },
  { slug: "kosakata-sastra", name: "Kosakata Sastra" },
  { slug: "kamus-istilah", name: "Kamus Istilah Kepenulisan" },
  { slug: "cek-ejaan", name: "Cek Ejaan PUEBI/EYD" },
  { slug: "hitung-kata", name: "Hitung Kata & Kata Berulang" },
  { slug: "analisis-bab", name: "Analisis Bab" },
  { slug: "analisis-dialog", name: "Analisis Dialog & Narasi" },
  { slug: "analisis-narasi", name: "Analisis Narasi" },
  { slug: "nama-tokoh", name: "Generator Nama Tokoh" },
  { slug: "prompt-latihan", name: "Prompt Latihan" },
];
