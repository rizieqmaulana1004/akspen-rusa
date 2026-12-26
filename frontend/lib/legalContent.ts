// Dokumen hukum AKSPEN RUSA — Bahasa Indonesia saja.
//
// AKSPEN RUSA adalah komunitas belajar menulis dan bahasa:
// materi, tes pemahaman, ujian praktik, jalur badge, Tools
// Belajar, dan Studio Sastra pribadi. Bukan platform
// penerbitan: tidak ada karya publik, koin, pembayaran,
// kontrak, atau acara berbayar di dalam web ini.
//
// Naskah ditulis dengan bahasa baku yang jernih — web belajar
// sastra wajib menjaga tulisannya sendiri. Satu gagasan per
// paragraf, kalimat pendek, istilah konsisten: "Anda" untuk
// pengguna, "admin" untuk pengelola komunitas.

export type LegalDocId = "terms" | "privacy" | "dmca" | "community";

export const LEGAL_DOCS: LegalDocId[] = [
  "terms",
  "privacy",
  "dmca",
  "community",
];

export function isLegalDocId(value: string): value is LegalDocId {
  return (LEGAL_DOCS as string[]).includes(value);
}

export interface LegalSection {
  heading: string;
  paragraphs: string[];
}

export interface LegalDocument {
  title: string;
  intro: string;
  sections: LegalSection[];
}

export const LEGAL_UPDATED = "26 Desember 2026";

const termsId: LegalDocument = {
  title: "Syarat Layanan",
  intro:
    "Selamat datang di AKSPEN RUSA, ruang belajar menulis dan bahasa bagi komunitas kami. Di sini Anda dapat membaca materi, mengerjakan tes dan praktik, mengikuti jalur badge, memakai Tools Belajar, serta menulis secara pribadi di Studio Sastra. Dengan membuat akun, Anda menyetujui syarat berikut.",
  sections: [
    {
      heading: "1. Akun dan kode akses",
      paragraphs: [
        "Pendaftaran dibuka bagi anggota komunitas dan memerlukan Kode Akses dari admin grup WhatsApp AKSPEN RUSA. Kode itu bersifat pribadi: jangan dibagikan, diperjualbelikan, atau dipakai untuk membuatkan akun bagi orang lain.",
        "Satu orang hanya boleh memiliki satu akun, dan akun tidak boleh dipinjamkan. Berikan data yang benar, jaga kerahasiaan kata sandi Anda, dan segera laporkan kepada admin apabila Anda mencurigai akses yang tidak sah.",
        "Admin berhak menangguhkan atau menghapus akun yang melanggar syarat ini, Pedoman Komunitas, atau hukum yang berlaku — termasuk plagiarisme, penyebaran kode akses, dan penipuan. Keberatan atas tindakan tersebut dapat disampaikan kepada admin komunitas.",
      ],
    },
    {
      heading: "2. Materi belajar",
      paragraphs: [
        "Materi, soal tes, rubrik praktik, dan isi Tools Belajar disediakan semata-mata untuk belajar di dalam komunitas. Hak atas materi tetap berada pada penulisnya atau pemegang hak yang sah.",
        "Materi dilindungi dari penyalinan. Dilarang menyalin, mengambil data secara massal (scraping), mengunduh dalam jumlah besar, atau menyebarluaskan isi materi ke luar komunitas tanpa izin admin.",
        "Komentar pada materi adalah pendapat penulisnya. Admin dapat menyembunyikan atau menghapus komentar yang melanggar Pedoman Komunitas.",
      ],
    },
    {
      heading: "3. Tes, praktik, dan badge",
      paragraphs: [
        "Tes Pemahaman dan Ujian Praktik adalah sarana latihan, bukan ujian resmi. Jawaban praktik dinilai admin berdasarkan rubrik yang disusun pembuat materi. Penilaian itu bersifat final untuk keperluan badge, dan praktik yang belum lulus dapat diulang.",
        "Badge adalah tanda pencapaian belajar yang ditampilkan pada profil Anda. Badge tidak bernilai uang serta tidak dapat ditukar, diperjualbelikan, atau dipindahtangankan.",
        "Dilarang memanipulasi hasil tes dan praktik, termasuk menggunakan akun lain atau menyalin jawaban anggota lain.",
      ],
    },
    {
      heading: "4. Tools Belajar dan Tanya AI",
      paragraphs: [
        "Tools Belajar — KBBI, Tesaurus, Kamus Bahasa Dunia, pemeriksa ejaan, analisis tulisan, generator nama tokoh, dan lainnya — adalah alat bantu belajar. Hasilnya dapat keliru atau belum lengkap, sehingga periksalah kembali pada sumber resmi sebelum menggunakannya untuk keperluan penting.",
        "Tanya AI dan analisis berbasis AI dijalankan melalui layanan AI pihak ketiga. Jawabannya dapat keliru dan tidak menggantikan materi resmi maupun penilaian admin.",
        "Jangan memasukkan data pribadi yang sensitif, kata sandi, atau karya orang lain yang belum diterbitkan ke dalam kolom AI. Pemakaian AI dapat dibatasi kuota harian oleh pengelola agar adil bagi seluruh anggota.",
      ],
    },
    {
      heading: "5. Studio Sastra dan karya Anda",
      paragraphs: [
        "Studio Sastra adalah ruang menulis pribadi. Tulisan Anda di dalamnya hanya dapat dilihat oleh Anda sendiri: tidak diterbitkan, tidak ditampilkan kepada anggota lain, dan tidak dijual di dalam platform. Anda dapat mengekspornya kapan saja ke PDF, DOC, TXT, MD, atau EPUB.",
        "Hak cipta atas tulisan yang Anda buat tetap milik Anda sepenuhnya. AKSPEN RUSA hanya menyimpannya agar dapat Anda buka kembali, dan tidak mengklaim hak apa pun atas karya tersebut.",
        "Anda menjamin bahwa tulisan yang Anda simpan dan kirimkan sebagai jawaban praktik adalah karya Anda sendiri, atau Anda berhak menggunakannya. Plagiarisme dilarang.",
      ],
    },
    {
      heading: "6. Tanpa pembayaran",
      paragraphs: [
        "AKSPEN RUSA tidak menggunakan koin, saldo, mata uang virtual, atau pembayaran apa pun di dalam web. Tidak ada pembelian, penjualan, bagi hasil, maupun pencairan penghasilan.",
        "Apabila ada pihak yang meminta pembayaran dengan mengatasnamakan AKSPEN RUSA di dalam web ini, permintaan itu bukan berasal dari kami. Laporkan kepada admin.",
      ],
    },
    {
      heading: "7. Larangan",
      paragraphs: [
        "Dilarang mengambil isi web secara massal, membobol atau mengganggu layanan, menyamar sebagai orang lain, menyebarkan kode akses, serta melakukan perbuatan yang melanggar Pedoman Komunitas.",
      ],
    },
    {
      heading: "8. Ketersediaan layanan dan tanggung jawab",
      paragraphs: [
        "Layanan disediakan \u201csebagaimana adanya\u201d untuk keperluan belajar komunitas. Kami berupaya menjaga layanan tetap berjalan dan data tetap aman, tetapi tidak dapat menjamin layanan bebas gangguan. Simpanlah salinan tulisan penting Anda melalui fitur ekspor.",
        "Sejauh diizinkan oleh hukum, tanggung jawab AKSPEN RUSA terbatas pada kerugian langsung yang terbukti timbul akibat kesengajaan atau kelalaian berat kami.",
      ],
    },
    {
      heading: "9. Perubahan syarat dan hukum yang berlaku",
      paragraphs: [
        "Perubahan penting atas syarat ini diumumkan melalui platform dan/atau grup komunitas sebelum mulai berlaku. Apabila Anda terus menggunakan layanan setelah tanggal berlaku, Anda dianggap menyetujui perubahan tersebut.",
        "Syarat ini tunduk pada hukum Republik Indonesia.",
      ],
    },
  ],
};

const privacyId: LegalDocument = {
  title: "Kebijakan Privasi",
  intro:
    "Kebijakan ini menjelaskan data apa saja yang kami kumpulkan, untuk apa data itu digunakan, dan hak Anda atas data tersebut. Kami hanya mengumpulkan data seperlunya untuk menjalankan web belajar komunitas ini. Kami tidak menjual data pribadi, dan kami tidak membaca tulisan pribadi Anda di Studio Sastra kecuali atas permintaan Anda sendiri atau demi penegakan aturan yang sah.",
  sections: [
    {
      heading: "1. Data yang kami kumpulkan",
      paragraphs: [
        "Data akun meliputi nama, nama pengguna, alamat email, kata sandi yang tersimpan dalam bentuk hash, peran (anggota atau admin), dan kode akses yang digunakan saat mendaftar. Kami tidak mengumpulkan data pembayaran, karena web ini tidak memproses pembayaran.",
        "Data belajar meliputi materi yang Anda baca, hasil tes pemahaman, jawaban dan nilai ujian praktik, kemajuan jalur badge, komentar, serta riwayat pemakaian Tools Belajar, termasuk pertanyaan pada Tanya AI.",
        "Data tulisan adalah naskah pribadi yang Anda simpan di Studio Sastra. Data teknis meliputi alamat IP, jenis perangkat dan peramban, serta catatan keamanan untuk mencegah penyalahgunaan.",
      ],
    },
    {
      heading: "2. Tujuan penggunaan data",
      paragraphs: [
        "Data digunakan untuk menjalankan layanan — akun, materi, tes, praktik, badge, Tools Belajar, dan Studio Sastra — serta untuk menilai praktik, memoderasi komentar dan laporan, mencegah penyalahgunaan seperti akun ganda dan pengambilan data massal, mengirim pemberitahuan yang berkaitan dengan akun Anda, dan memenuhi kewajiban hukum.",
        "Kami tidak menjual data pribadi dan tidak menggunakan isi tulisan Anda untuk keperluan iklan.",
        "Pertanyaan yang Anda kirimkan ke Tanya AI, serta teks yang Anda analisis dengan alat berbasis AI, diteruskan kepada penyedia AI pihak ketiga untuk diproses menjadi jawaban. Karena itu, jangan memasukkan data pribadi yang sensitif ke dalam kolom tersebut.",
      ],
    },
    {
      heading: "3. Cookie dan penyimpanan lokal",
      paragraphs: [
        "Kami menggunakan cookie dan penyimpanan lokal untuk sesi masuk, pilihan tema terang atau gelap, dan keamanan akun. Penanda perangkat yang bersifat acak membantu mendeteksi akun ganda; server hanya menyimpan hash-nya.",
      ],
    },
    {
      heading: "4. Pembagian data",
      paragraphs: [
        "Data hanya dibagikan kepada penyedia infrastruktur — server, layanan email, dan layanan AI — sejauh diperlukan untuk menjalankan layanan, serta kepada aparat hukum apabila diwajibkan oleh peraturan perundang-undangan.",
        "Profil publik hanya menampilkan nama, badge, jumlah kelulusan praktik, dan rating penilaian Anda. Alamat email tidak pernah ditampilkan kepada publik, dan isi Studio Sastra tidak pernah ditampilkan kepada siapa pun.",
      ],
    },
    {
      heading: "5. Keamanan dan masa simpan",
      paragraphs: [
        "Kata sandi disimpan dalam bentuk hash, dan akses admin dibatasi menurut peran. Data akun dan tulisan disimpan selama akun Anda aktif.",
        "Setelah akun dihapus, data pribadi akan dianonimkan atau dihapus, kecuali data yang wajib disimpan menurut hukum.",
      ],
    },
    {
      heading: "6. Hak Anda",
      paragraphs: [
        "Anda berhak mengakses, memperbaiki, mengekspor, dan menghapus data pribadi Anda sesuai Undang-Undang Pelindungan Data Pribadi. Tulisan di Studio Sastra dapat Anda ekspor sendiri kapan saja; permintaan lainnya dapat diajukan melalui admin komunitas atau pengaturan akun.",
      ],
    },
    {
      heading: "7. Anggota di bawah umur dan perubahan kebijakan",
      paragraphs: [
        "Anggota yang belum dewasa mengikuti aturan grup komunitas dan, apabila diwajibkan oleh hukum, persetujuan orang tua atau wali.",
        "Perubahan penting atas kebijakan ini diumumkan sebelum mulai berlaku. Versi terbaru selalu tersedia pada halaman ini.",
      ],
    },
  ],
};

const dmcaId: LegalDocument = {
  title: "DMCA & Hak Cipta",
  intro:
    "AKSPEN RUSA menghormati hak cipta. Materi belajar, jawaban praktik, dan tulisan setiap anggota adalah karya pemiliknya masing-masing. Halaman ini menjelaskan cara melaporkan pelanggaran hak cipta, serta cara mengajukan sanggahan apabila konten Anda diturunkan. Penanganan laporan mengacu pada hukum hak cipta Indonesia dan, apabila relevan, DMCA Amerika Serikat.",
  sections: [
    {
      heading: "1. Melaporkan pelanggaran",
      paragraphs: [
        "Kirimkan laporan kepada admin komunitas dengan menyertakan identitas dan kontak Anda, karya asli yang dilanggar beserta bukti kepemilikan atau lisensinya, serta lokasi persis konten yang melanggar di AKSPEN RUSA — misalnya materi, komentar, atau jawaban praktik.",
        "Sertakan pula pernyataan dengan iktikad baik bahwa penggunaan tersebut tidak diizinkan dan keterangan Anda adalah benar.",
        "Laporan yang lengkap akan kami tinjau. Apabila terbukti berdasar, konten yang melanggar akan diturunkan atau aksesnya dinonaktifkan, dan pengunggahnya akan diberi tahu. Laporan plagiarisme antarangota ditinjau dengan membandingkan waktu dan isi karya.",
      ],
    },
    {
      heading: "2. Sanggahan",
      paragraphs: [
        "Apabila konten Anda diturunkan dan Anda meyakini penurunan itu keliru, atau Anda berhak mengunggahnya, kirimkan sanggahan berisi identitas dan kontak Anda, lokasi konten yang diturunkan, serta pernyataan dengan iktikad baik bahwa penurunan tersebut merupakan kekeliruan.",
        "Konten dapat dipulihkan berdasarkan hasil peninjauan admin.",
      ],
    },
    {
      heading: "3. Pelanggar berulang",
      paragraphs: [
        "Akun yang berulang kali melanggar hak cipta atau melakukan plagiarisme akan ditangguhkan atau dihapus. Menyebarluaskan materi komunitas ke luar tanpa izin juga merupakan pelanggaran.",
      ],
    },
    {
      heading: "4. Karya anggota",
      paragraphs: [
        "Tulisan di Studio Sastra bersifat pribadi, dan haknya tetap milik penulisnya. Jawaban praktik harus merupakan karya sendiri; menyalin karya orang lain — termasuk dari materi atau dari anggota lain — dilarang dan dapat membatalkan kelulusan serta badge yang berkaitan.",
      ],
    },
  ],
};

const communityId: LegalDocument = {
  title: "Pedoman Komunitas",
  intro:
    "Pedoman ini berlaku bagi seluruh anggota AKSPEN RUSA di web ini: pada komentar materi, jawaban praktik, profil, dan pemakaian Tools Belajar. Tujuannya sederhana — menjaga ruang belajar ini tetap aman, jujur, dan menyenangkan bagi semua orang.",
  sections: [
    {
      heading: "1. Menghormati sesama",
      paragraphs: [
        "Dilarang melakukan pelecehan, perundungan, ujaran kebencian, penyebaran data pribadi orang lain (doxxing), ancaman, dan diskriminasi terhadap individu maupun kelompok.",
        "Kritik terhadap karya dan materi boleh disampaikan dengan tajam, tetapi serangan terhadap pribadi tidak diperkenankan. Komentar spam dan promosi yang berulang akan dihapus.",
      ],
    },
    {
      heading: "2. Konten yang dilarang",
      paragraphs: [
        "Dilarang keras mengunggah materi pelecehan seksual anak dalam bentuk apa pun — pelanggaran ini akan dilaporkan kepada aparat — serta konten seksual eksplisit yang melibatkan anak atau dibuat tanpa persetujuan, ajakan kekerasan, penipuan, dan konten ilegal lainnya.",
      ],
    },
    {
      heading: "3. Kejujuran dalam belajar",
      paragraphs: [
        "Jangan melakukan plagiarisme: jawaban praktik dan tulisan Anda harus merupakan karya sendiri. Jangan menyebarkan kode akses, jangan membuat akun ganda untuk memanipulasi tes atau badge, dan jangan menyebarluaskan materi komunitas ke luar tanpa izin admin.",
      ],
    },
    {
      heading: "4. Laporan dan penegakan aturan",
      paragraphs: [
        "Laporkan konten atau perilaku yang bermasalah kepada admin komunitas, disertai penjelasan dan tautan konten yang dimaksud.",
        "Admin dapat menyembunyikan komentar, membatalkan kelulusan praktik atau badge, menangguhkan, hingga menghapus akun — sebanding dengan pelanggaran dan riwayatnya. Keberatan atas tindakan tersebut dapat disampaikan kepada admin komunitas.",
      ],
    },
    {
      heading: "5. Saling membantu belajar",
      paragraphs: [
        "AKSPEN RUSA adalah tempat belajar bersama. Bantulah anggota lain memahami materi, jangan mengejek pertanyaan atau tulisan pemula, dan gunakan peringatan konten (content warning) untuk tema sensitif pada tulisan yang Anda bagikan melalui komentar.",
      ],
    },
  ],
};

export const LEGAL_CONTENT: Record<
  "id",
  Record<LegalDocId, LegalDocument>
> = {
  id: { terms: termsId, privacy: privacyId, dmca: dmcaId, community: communityId },
};
