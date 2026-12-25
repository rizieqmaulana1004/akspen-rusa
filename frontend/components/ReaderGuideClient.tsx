"use client";

// Panduan belajar (/panduan), pivot belajar 2026-12-25:
// materi, jalur badge, Tools Belajar (Tanya AI, KBBI, ejaan),
// event, dan laporan. Tanpa novel/perpustakaan/studio writer.

import Link from "@/components/LocaleLink";
import { GuideLayout, type GuideContent } from "@/components/GuideLayout";

const CONTENT: GuideContent = {
  title: "Panduan Belajar",
  subtitle:
    "Cara memakai materi, jalur badge, dan Tools Belajar di AKSPEN RUSA.",
  sections: [
    {
      id: "mulai",
      title: "Mulai belajar",
      bullets: [
        "Buka halaman Materi, saring berdasarkan tipe, tema, atau level, lalu ketuk kartu materi untuk membaca artikelnya utuh.",
        "Materi terbaru juga tampil di Beranda. Sebagian materi punya tes di akhir artikel buat ngecek pemahamanmu.",
        "Pakai ikon pencarian di bar atas (atau Ctrl+K) buat mencari materi berdasarkan judul, tema, dan kata kunci.",
      ],
    },
    {
      id: "jalur-badge",
      title: "Jalur badge & praktik",
      bullets: [
        "Jalur badge ngerangkai materi jadi urutan belajar: baca materinya, lulus tesnya, lalu kerjakan praktik akhir.",
        "Badge yang didapat tampil di portofolio belajar pada profilmu. Progres tiap jalur bisa dilihat di halaman Misi.",
        "Praktik dinilai admin per rubrik; hasil dan catatannya muncul di jalur yang sama.",
      ],
    },
    {
      id: "tools",
      title: "Tools Belajar",
      bullets: [
        "Tanya AI: pendamping belajar buat nanya materi kepenulisan dan bahasa. Jawabannya bisa keliru, cek lagi ke materi resminya.",
        "Cek KBBI, kata baku, dan sinonim: makna dan kelas kata dari KBBI, plus status baku dan padanan katanya.",
        "Cek ejaan PUEBI/EYD, hitung kata/kalimat, cek kata berulang, dan prompt latihan acak buat pemanasan sebelum praktik.",
      ],
    },
    {
      id: "event",
      title: "Event & komunitas",
      bullets: [
        "Event belajar dan tantangan menulis diumumkan di halaman Event; ikuti ketentuannya di tiap event.",
        "Ikuti member lain dari halaman profilnya, dan lihat badge serta pencapaian belajar mereka di portofolio belajarnya.",
      ],
    },
    {
      id: "hubungi-kami",
      title: "Hubungi Kami",
      intro:
        "Jalur resmi menghubungi tim AKSPEN RUSA adalah laporan di dalam platform — laporanmu masuk antrean peninjauan tim dan terhubung langsung ke konten yang bermasalah.",
      bullets: [
        "Konten bermasalah (plagiarisme, pelecehan, spam): pakai tombol Laporkan pada konten atau komentar yang bersangkutan.",
        "Akun dan keamanan: bila kamu mencurigai akses tidak sah, segera ganti kata sandi dari Pengaturan Akun dan laporkan lewat jalur di atas.",
        "Aturan lengkap ada di halaman Dokumen Hukum: Syarat Layanan, Kebijakan Privasi, DMCA, dan Pedoman Komunitas.",
      ],
    },
    {
      id: "tentang",
      title: "Tentang AKSPEN RUSA",
      intro: "Komunitas belajar menulis dan bahasa.",
      bullets: [
        "Member belajar dari materi admin, mengikuti jalur badge, berlatih dengan Tools Belajar, dan ikut event komunitas.",
        "Materi dan praktik dikelola di dalam platform agar proses belajar terlindungi dari plagiarisme dan scraping.",
      ],
    },
  ],
};

export function ReaderGuideClient() {
  return (
    <GuideLayout
      audience="reader"
      content={CONTENT}
      footer={
        <p className="mt-16 border-y border-ink/15 py-5 font-reader text-lg italic leading-relaxed text-ink/85 dark:border-white/15 dark:text-white/85">
          {`Siap latihan? Buka `}
          <Link href="/tools" className="aks-link not-italic">
            Tools Belajar
          </Link>
          {` atau langsung mulai dari `}
          <Link href="/materi" className="aks-link not-italic">
            Materi
          </Link>
          {`.`}
        </p>
      }
    />
  );
}
