"use client";

// Panduan Belajar (/panduan), terpisah dari Panduan Editor
// Studio Sastra (/panduan/studio): materi, tes pemahaman,
// ujian praktik, jalur badge, Tools Belajar, dan pengantar
// singkat Studio Sastra. Tanpa novel publik, acara, atau koin.
//
// Naskah ditulis baku dan jernih: satu gagasan per butir,
// istilah konsisten dengan antarmuka.

import Link from "@/components/LocaleLink";
import { GuideLayout, type GuideContent } from "@/components/GuideLayout";

const CONTENT: GuideContent = {
  title: "Panduan Belajar",
  subtitle:
    "Selamat datang di AKSPEN RUSA. Panduan Belajar ini mengantar Anda memakai materi, praktik, badge, dan Tools Belajar, selangkah demi selangkah. Cara memakai editor Studio Sastra dibahas tersendiri pada Panduan Editor.",
  sections: [
    {
      id: "mulai",
      title: "Mulai belajar",
      intro:
        "Perjalanan belajar dimulai dari materi. Bacalah dengan tenang, lalu uji pemahaman Anda.",
      bullets: [
        "**Masuk dengan kode akses.** Pendaftaran memerlukan Kode Akses dari admin grup WhatsApp AKSPEN RUSA. Apabila Anda sudah memiliki akun, masuklah dan bukalah halaman Materi.",
        "**Saring dan urutkan materi.** Gunakan tombol Filter untuk menyaring berdasarkan tipe materi, lalu urutkan sesuai kebutuhan Anda. Ketuk kartu materi untuk membaca artikelnya secara utuh.",
        "**Temukan materi terbaru.** Materi terbaru tampil di Beranda. Anda juga dapat mencarinya melalui ikon pencarian di bar atas, berdasarkan judul, tema, dan kata kunci.",
        "**Berbincang di kolom komentar.** Di bawah artikel terdapat Klasifikasi dan komentar. Anggota yang telah masuk dapat berkomentar, membalas, dan menghapus komentarnya sendiri.",
      ],
    },
    {
      id: "tes-praktik",
      title: "Tes Pemahaman & Ujian Praktik",
      intro:
        "Membaca saja belum cukup; pemahaman perlu diuji, dan keterampilan perlu dilatih.",
      bullets: [
        "**Kerjakan Tes Pemahaman.** Di akhir artikel, ketuk tombol Tes Pemahaman. Soal tampil satu per satu dalam jendela popup yang terkunci selama pengerjaan. Setelah selesai, nilai, kecepatan membaca, dan skor pemahaman Anda akan ditampilkan. Apabila belum lulus, tes dapat diulang.",
        "**Lanjutkan ke Ujian Praktik.** Sebagian materi kunci dilengkapi Ujian Praktik yang terbuka setelah tes pemahamannya lulus. Seluruh praktik terkumpul di halaman Praktik, lengkap dengan statusnya: belum mulai, menunggu dinilai, lulus, atau belum lulus.",
        "**Terima penilaian admin.** Jawaban praktik dinilai berdasarkan rubrik yang disusun pembuat materi. Hasil dan catatan penilaian tampil di halaman Praktik; apabila belum lulus, Anda dapat mengulang.",
      ],
    },
    {
      id: "jalur-badge",
      title: "Jalur Badge & Misi",
      intro:
        "Belajar yang terarah lebih mudah dijaga ritmenya. Jalur badge menyusun materi menjadi tangga yang dapat Anda naiki satu per satu.",
      bullets: [
        "**Ikuti jalur per bidang.** Setiap jalur merangkai materi menurut bidangnya — novel, cerpen, puisi, bahasa, sastra, dan kepenulisan — secara bertingkat: baca materinya, lulus tesnya, lalu selesaikan praktiknya.",
        "**Pantau kemajuan di halaman Misi.** Pintu menuju Misi berada di menu profil. Badge yang Anda peroleh tampil pada profil; untuk setiap bidang, hanya badge tingkat tertinggi yang ditampilkan di samping nama Anda.",
        "**Badge adalah tanda pencapaian.** Badge semata-mata untuk dipajang sebagai bukti belajar; tidak ada keuntungan berupa koin atau uang.",
      ],
    },
    {
      id: "tools",
      title: "Tools Belajar",
      intro:
        "Seperangkat alat bantu untuk menemani Anda menulis — dari kamus hingga pendamping berpikir.",
      bullets: [
        "**Tanya AI.** Pendamping belajar untuk mengurai kebuntuan: alur yang macet, dialog yang kaku, sudut pandang yang bocor, atau tokoh yang terasa datar. Jawabannya ringkas dan dapat keliru, sehingga periksalah kembali pada materi resminya. Batas pemakaian harian diatur pengelola dan dipakai bersama analisis AI; bila batasnya dimatikan, pemakaian tidak dibatasi kuota harian.",
        "**Kamus-kamus.** Cek KBBI & Kata Baku, Tesaurus, Kamus Bahasa Dunia, Translate, Kosakata Sastra, dan Kamus Istilah Kepenulisan. Setiap daftar dapat dicari, disaring, dan diurutkan; ketuk sebuah kata untuk melihat keterangannya dalam popup.",
        "**Alat analisis dan latihan.** Cek Ejaan PUEBI/EYD, Hitung Kata & Kata Berulang, Analisis Bab, Analisis Dialog & Narasi, Analisis Narasi, Generator Nama Tokoh menurut negara dan era, serta Prompt Latihan untuk pemanasan sebelum praktik. Hasil analisis tampil sebagai kartu popup yang ringkas: skor, kekuatan, masalah, dan saran.",
      ],
    },
    {
      id: "studio-sastra",
      title: "Studio Sastra",
      intro:
        "Setelah belajar, menulislah. Studio Sastra adalah ruang pribadi untuk menuangkan hasil belajar Anda.",
      bullets: [
        "**Satu halaman, dua keperluan.** Masuklah melalui tombol Nulis. Di dalamnya terdapat Lanjutkan Menulis dan Kelola Karya, tanpa perlu berpindah halaman.",
        "**Tulisan Anda bersifat pribadi.** Karya Anda tidak diterbitkan dan tidak dapat dilihat anggota lain. Anda dapat mengekspornya kapan saja ke PDF, DOC, TXT, MD, atau EPUB.",
        "**Panduan editor tersendiri.** Perintah simbol, dialog, Tokoh & Kata, Kerangka, dan alat bantu menulis lainnya tidak dibahas di sini; seluruhnya berada pada Panduan Editor yang terpisah.",
      ],
    },
    {
      id: "profil",
      title: "Profil",
      intro: "Profil Anda adalah cermin perjalanan belajar Anda di komunitas ini.",
      bullets: [
        "**Pencapaian, bukan popularitas.** Profil menampilkan badge, jumlah kelulusan ujian praktik, dan rating penilaian keseluruhan Anda. Tidak ada pengikut, mengikuti, ataupun postingan.",
        "**Pintu ke menu lain.** Menu profil juga memuat jalan menuju Misi dan Pengaturan, serta panel Admin bagi yang berhak mengaksesnya.",
      ],
    },
    {
      id: "hubungi-kami",
      title: "Hubungi Kami",
      intro:
        "Jalur resmi untuk menghubungi tim AKSPEN RUSA adalah admin grup WhatsApp komunitas.",
      bullets: [
        "**Laporkan konten bermasalah.** Plagiarisme, pelecehan, dan spam dapat dilaporkan kepada admin beserta tautan kontennya.",
        "**Jaga keamanan akun.** Apabila Anda mencurigai akses yang tidak sah, segera ganti kata sandi melalui Pengaturan dan laporkan kepada admin.",
        "**Baca aturan lengkapnya.** Syarat Layanan, Kebijakan Privasi, DMCA & Hak Cipta, dan Pedoman Komunitas tersedia di halaman Legal.",
      ],
    },
    {
      id: "tentang",
      title: "Tentang AKSPEN RUSA",
      intro: "Komunitas belajar menulis dan bahasa.",
      bullets: [
        "**Belajar, berlatih, menulis.** Anggota belajar dari materi yang disusun admin, mengerjakan tes dan praktik, mengikuti jalur badge, berlatih dengan Tools Belajar, lalu menulis secara pribadi di Studio Sastra.",
        "**Terlindungi dan tanpa transaksi.** Materi dan praktik dikelola di dalam platform agar proses belajar terlindungi dari plagiarisme dan pengambilan data massal. Web ini tidak menerbitkan novel untuk publik dan tidak menggunakan koin ataupun pembayaran.",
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
          {`Siap berlatih? Bukalah `}
          <Link href="/tools" className="aks-link not-italic">
            Tools Belajar
          </Link>
          {`, mulailah dari `}
          <Link href="/materi" className="aks-link not-italic">
            Materi
          </Link>
          {`, atau bukalah `}
          <Link href="/panduan/studio" className="aks-link not-italic">
            Panduan Editor
          </Link>
          {` apabila Anda hendak menulis.`}
        </p>
      }
    />
  );
}
