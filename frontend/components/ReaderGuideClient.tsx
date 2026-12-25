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
      "Cara membaca, membuka bab terkunci dengan koin, absen harian, dan memakai Perpustakaan di Novelovia.",
    sections: [
      {
        id: "mulai",
        title: "Mulai membaca",
        bullets: [
          "Buka katalog dari beranda atau halaman Jelajahi, lalu ketuk sampul novel untuk melihat sinopsis, daftar bab, dan penilaian pembaca.",
          "Membaca bab memerlukan akun — termasuk bab gratis. Masuk atau daftar dulu, lalu kamu dikembalikan ke bab yang tadi dibuka.",
          "Di halaman baca, atur ukuran huruf, tema, dan kenyamanan membaca dari tombol pengaturan baca. Posisimu tersimpan, jadi bab berikutnya melanjutkan dari tempat terakhir.",
        ],
      },
      {
        id: "koin",
        title: "Koin & bab terkunci",
        bullets: [
          "Sebagian bab gratis, sebagian terkunci dengan harga koin yang ditetapkan penulis. Harga selalu tampil sebelum kamu membuka bab, dan koin tidak terpotong tanpa persetujuanmu.",
          "Isi koin dari halaman Koin. Koin masuk ke saldo setelah pembayaran terkonfirmasi; riwayat masuk dan keluar koin bisa kamu periksa di halaman yang sama.",
          "Bab yang sudah dibuka tetap terbuka untuk akunmu. Kalau koinmu kurang, absen harian dan membaca bab sampai selesai memberi koin gratis.",
        ],
      },
      {
        id: "absen",
        title: "Absen Harian & Hari Beruntun",
        bullets: [
          "Absen Harian memberi koin gratis sekali sehari dari halaman Koin.",
          "Absen pada hari-hari berturut-turut dihitung sebagai hari beruntun; hari tertentu memberi bonus tambahan. Melewatkan satu hari mengulang hitungan dari awal.",
          "Menyelesaikan bab juga memberi koin, dengan batas harian agar tetap adil untuk semua pembaca.",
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
        id: "hadiah",
        title: "Beri Hadiah ke penulis",
        bullets: [
          "Tombol Beri Hadiah mengirim koin langsung ke penulis novel yang sedang kamu baca, dengan pesan opsional.",
          "Penulis menerima notifikasi hadiahmu. Hadiah tidak bisa dikirim ke diri sendiri, dan saldo koinmu harus mencukupi.",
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
          "Pembaca membaca dan membuka bab terkunci dengan koin; penulis menerbitkan karya berseri dan menerima bagian hasil dari setiap bab berbayar.",
          "Penulis bekerja sama dengan penerjemah, editor, ilustrator, dan pengisi suara lewat Pekerjaan. Pembayaran koin ditahan (escrow) sampai pekerjaan diterima.",
          "Karya, lisensi fanfic, dan adaptasi dikelola di dalam Novelovia agar hak kreator terlindungi dari plagiarisme dan scraping.",
        ],
      },
    ],
  },
  en: {
    title: "Reader Guide",
    subtitle:
      "How reading, unlocking chapters with coins, daily check-in, and your library work on Novelovia.",
    sections: [
      {
        id: "mulai",
        title: "Start reading",
        bullets: [
          "Browse the catalog from the home page or Explore, then tap a novel cover for its detail: synopsis, chapter list, and reader rating.",
          "Reading chapters requires an account — free chapters included. Sign in or register first, and you are returned to the chapter you opened.",
          "On the reading page, adjust font size, theme, and reading comfort from the reading-settings button. Your position is saved, so the next chapter continues where you left off.",
        ],
      },
      {
        id: "koin",
        title: "Coins & locked chapters",
        bullets: [
          "Some chapters are free, some are locked at a coin price set by the author. The price always shows before you unlock — no silent charges.",
          "Buy coins from the Coins page. Coins are added to your balance after payment is confirmed; your coin history is on the same page.",
          "An unlocked chapter stays unlocked for your account. Short on coins? Daily check-in and finishing chapters earn free coins.",
        ],
      },
      {
        id: "absen",
        title: "Daily Check-In & Streak",
        bullets: [
          "Daily Check-In grants free coins once a day from the Coins page.",
          "Checking in on consecutive days builds your Check-In Streak; certain days grant a bonus. Missing a day restarts the streak.",
          "Finishing chapters also earns coins, with a daily cap so it stays fair for every reader.",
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
        id: "hadiah",
        title: "Send a gift to the author",
        bullets: [
          "The Send Gift button sends coins straight to the author of the novel you are reading, with an optional message.",
          "The author is notified of your gift. You cannot gift yourself, and your coin balance must cover it.",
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
          "Readers read and unlock locked chapters with coins; writers publish serial work and earn a share of every paid chapter.",
          "Writers work with translators, editors, illustrators, and voice actors through the Jobs page. Coin payment is held in escrow until the work is accepted.",
          "Works, fanfic licenses, and adaptations are managed within Novelovia so creators' rights are protected from plagiarism and scraping.",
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
