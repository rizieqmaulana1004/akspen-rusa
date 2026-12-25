"use client";

// Reader guide (/panduan): how reading, coins, check-in streaks,
// library, gifts and reporting work. The writer manual lives at
// /panduan/studio (DocsClient). Bilingual via the UI language.

import Link from "@/components/LocaleLink";
import { useI18n } from "@/lib/i18n";
import { GuideLayout, type GuideContent } from "@/components/GuideLayout";

const CONTENT: Record<"id" | "en", GuideContent> = {
  id: {
    title: "Panduan Pembaca",
    subtitle:
      "Cara membaca bab dan memakai Perpustakaan di AKSPEN RUSA.",
    sections: [
      {
        id: "mulai",
        title: "Mulai membaca",
        bullets: [
          "Buka katalog dari beranda atau halaman Jelajahi, lalu ketuk sampul novel untuk melihat sinopsis, daftar bab, dan penilaian pembaca.",
          "Membaca bab memerlukan akun member. Masuk atau daftar dulu, lalu kamu dikembalikan ke bab yang tadi dibuka.",
          "Di halaman baca, atur ukuran huruf, tema, dan kenyamanan membaca dari tombol pengaturan baca. Posisimu tersimpan, jadi bab berikutnya melanjutkan dari tempat terakhir.",
        ],
      },
      {
        id: "perpustakaan",
        title: "Perpustakaan & mengikuti penulis",
        bullets: [
          "Tambahkan novel ke Perpustakaan untuk melanjutkan bacaan dan melihat bab terbaru dari novel yang kamu ikuti.",
          "Ikuti penulis dari halaman profilnya agar karya barunya mudah kamu temukan.",
          "Sukai bab atau novel yang kamu nikmati — penilaian novel dihitung dari tanda suka pembaca, bukan angka buatan.",
        ],
      },
      {
        id: "komentar",
        title: "Komentar & laporan",
        bullets: [
          "Komentar dan balasan tampil di akhir bab. Balasan atas komentarmu memunculkan notifikasi untukmu.",
          "Menemukan plagiarisme, pelecehan, atau spam? Pakai tombol Laporkan pada novel atau komentar yang bersangkutan — laporan masuk antrean peninjauan tim Novelovia.",
        ],
      },
      {
        id: "dewasa",
        title: "Cerita dewasa (18+)",
        bullets: [
          "Secara bawaan, cerita berlabel 18+ tidak tampil di katalog, pencarian, dan halaman detail.",
          "Aktifkan hanya bila kamu sudah cukup umur, dari Pengaturan Akun → Konten → Tampilkan cerita dewasa (18+).",
        ],
      },
      {
        id: "hubungi-kami",
        title: "Hubungi Kami",
        intro:
          "Jalur resmi menghubungi tim Novelovia adalah laporan di dalam platform — laporanmu masuk antrean peninjauan tim dan terhubung langsung ke konten yang bermasalah.",
        bullets: [
          "Konten bermasalah (plagiarisme, pelecehan, spam): pakai tombol Laporkan di halaman novel atau pada komentar yang bersangkutan.",
          "Akun dan keamanan: bila kamu mencurigai akses tidak sah, segera ganti kata sandi dari Pengaturan Akun dan laporkan lewat jalur di atas.",
          "Aturan lengkap ada di halaman Dokumen Hukum: Syarat Layanan, Kebijakan Privasi, DMCA, dan Pedoman Komunitas.",
        ],
      },
      {
        id: "tentang",
        title: "Tentang Novelovia",
        intro:
          "Tulis ceritamu dan temukan duniamu.",
        bullets: [
          "Member membaca semua bab terbit; penulis menerbitkan karya berseri dan belajar bersama komunitas.",
          "Karya dikelola di dalam platform agar hak kreator terlindungi dari plagiarisme dan scraping.",
        ],
      },
    ],
  },
  en: {
    title: "Reader Guide",
    subtitle:
      "How reading chapters and using your library work on AKSPEN RUSA.",
    sections: [
      {
        id: "mulai",
        title: "Start reading",
        bullets: [
          "Browse the catalog from the home page or Explore, then tap a novel cover for its detail: synopsis, chapter list, and reader rating.",
          "Reading chapters requires a member account. Sign in or register first, and you are returned to the chapter you opened.",
          "On the reading page, adjust font size, theme, and reading comfort from the reading-settings button. Your position is saved, so the next chapter continues where you left off.",
        ],
      },
      {
        id: "perpustakaan",
        title: "Library & following authors",
        bullets: [
          "Add novels to your Library to continue reading and see the newest chapters of the novels you follow.",
          "Follow an author from their profile page so their new work is easy to find.",
          "Like chapters or novels you enjoy — a novel's rating comes from real reader likes, never invented numbers.",
        ],
      },
      {
        id: "komentar",
        title: "Comments & reports",
        bullets: [
          "Comments and replies show at the end of a chapter. A reply to your comment notifies you.",
          "Found plagiarism, harassment, or spam? Use the Report button on the novel or the comment — reports enter the Novelovia team's review queue.",
        ],
      },
      {
        id: "dewasa",
        title: "Adult stories (18+)",
        bullets: [
          "Stories rated 18+ are hidden by default from the catalog, search, and detail pages.",
          "Turn them on only if you are of age, from Account Settings → Content → Show adult stories (18+).",
        ],
      },
      {
        id: "hubungi-kami",
        title: "Contact Us",
        intro:
          "The official way to reach the Novelovia team is a report inside the platform — your report enters the team's review queue, linked directly to the content at issue.",
        bullets: [
          "Problem content (plagiarism, harassment, spam): use the Report button on the novel page or on the comment itself.",
          "Account and security: if you suspect unauthorized access, change your password right away in Account Settings and report it through the channels above.",
          "The full rules live on the Legal Documents page: Terms of Service, Privacy Policy, DMCA, and Community Guidelines.",
        ],
      },
      {
        id: "tentang",
        title: "About Novelovia",
        intro:
          "Write your story and find your world.",
        bullets: [
          "Members read every published chapter; writers publish serial work and learn with the community.",
          "Works are managed within the platform so creators' rights are protected from plagiarism and scraping.",
        ],
      },
    ],
  },
};

export function ReaderGuideClient() {
  const { lang } = useI18n();
  const id = lang !== "en";
  return (
    <GuideLayout
      audience="reader"
      content={CONTENT[id ? "id" : "en"]}
      footer={
        <p className="mt-16 border-y border-ink/15 py-5 font-reader text-lg italic leading-relaxed text-ink/85 dark:border-white/15 dark:text-white/85">
          {id ? (
            <>
              {`Menulis juga? Buka `}
              <Link href="/panduan/studio" className="aks-link not-italic">
                Panduan Studio
              </Link>
              {` dan ketik koma di paragraf baru.`}
            </>
          ) : (
            <>
              {`Writing too? Open the `}
              <Link href="/panduan/studio" className="aks-link not-italic">
                Studio Guide
              </Link>
              {` and type a comma at a new paragraph.`}
            </>
          )}
        </p>
      }
    />
  );
}
