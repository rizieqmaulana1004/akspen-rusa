// Draf dokumen hukum, Bahasa Indonesia saja (Rizieq,
// 2026-12-25). DRAFT ONLY: every page renders the dictionary
// draft notice, and these texts need review by qualified legal
// counsel (Indonesian law first) before launch. UI chrome
// (titles in nav/footer, draft banner) comes from
// lib/dictionaries.ts; the long-form prose lives here.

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

export const LEGAL_UPDATED = "14 Desember 2026";

const termsId: LegalDocument = {
  title: "Syarat Layanan",
  intro:
    "Syarat ini mengatur penggunaan AKSPEN RUSA, platform novel berseri tempat pembaca membaca dan membuka bab, penulis menerbitkan karya, dan member belajar dan berkarya bersama. Dengan membuat akun, kamu menyetujui syarat ini.",
  sections: [
    {
      heading: "1. Akun",
      paragraphs: [
        "Kamu harus berusia minimal 13 tahun (atau usia minimum di negaramu) dan memberikan data yang benar. Satu orang satu akun; akun tidak boleh diperjualbelikan atau dipinjamkan. Kamu bertanggung jawab atas keamanan kata sandimu dan semua aktivitas dari akunmu. Laporkan akses tidak sah segera lewat halaman laporan atau email dukungan.",
        "Kami dapat menangguhkan (suspensi) atau menutup akun yang melanggar syarat ini, Pedoman Komunitas, atau hukum — termasuk plagiarisme dan penipuan. Suspensi dapat diajukan banding lewat email dukungan.",
      ],
    },
    {
      heading: "2. Kontenmu dan lisensi",
      paragraphs: [
        "Hak cipta atas novel, terjemahan, ilustrasi, dan rekaman suara yang kamu unggah tetap milikmu (atau pemberi lisensimu). Kamu memberi AKSPEN RUSA lisensi non-eksklusif, bebas royalti, dan berlaku di seluruh dunia untuk menyimpan, menampilkan, dan mendistribusikan konten itu di dalam layanan, termasuk cuplikan promosi yang wajar.",
        "Kamu menjamin berhak mengunggah konten tersebut. Dilarang mengunggah karya orang lain tanpa izin, termasuk salinan novel terbitan, terjemahan bajakan, dan karya hasil plagiarisme. Pelanggaran berulang berujung penutupan akun (lihat halaman DMCA & Hak Cipta).",
      ],
    },
    {
      heading: "3. Bab dan akses member",
      paragraphs: [
        "AKSPEN RUSA tidak memakai mata uang virtual, saldo, atau pembayaran untuk membuka bab. Semua bab terbit dapat dibaca member yang masuk ke akunnya.",
      ],
    },
    {
      heading: "4. Kerja sama komunitas",
      paragraphs: [
        "Kolaborasi antar-member di dalam platform bersifat pembelajaran dan komunitas; platform tidak menahan dana, tidak memproses pembayaran antar-member, dan tidak mencairkan penghasilan.",
      ],
    },
    {
      heading: "5. Lisensi fanfic",
      paragraphs: [
        "Penulis dapat membuka lisensi fanfic atas novelnya sesuai aturan yang tercantum saat fanfic dibuat. Lisensi ini tidak menimbulkan pembayaran atau bagi hasil di dalam platform.",
      ],
    },
    {
      heading: "6. Larangan",
      paragraphs: [
        "Dilarang: mengikis (scraping) katalog atau isi bab secara massal, mengganggu layanan, menyamar sebagai orang lain, serta konten yang melanggar Pedoman Komunitas. Konten dewasa hanya bila ditandai dengan benar dan sesuai hukum yang berlaku.",
      ],
    },
    {
      heading: "7. Ketersediaan dan tanggung jawab",
      paragraphs: [
        "Layanan disediakan \u201csebagaimana adanya\u201d. Kami berusaha menjaga layanan tetap berjalan dan data aman, tetapi tidak menjamin tanpa gangguan. Sejauh diizinkan hukum, tanggung jawab AKSPEN RUSA terbatas pada jumlah yang kamu bayarkan dalam 12 bulan terakhir.",
      ],
    },
    {
      heading: "8. Perubahan dan hukum yang berlaku",
      paragraphs: [
        "Perubahan material pada syarat ini diumumkan di platform dan/atau email sebelum berlaku. Terus menggunakan layanan setelah tanggal berlaku berarti menyetujui perubahan. Syarat ini tunduk pada hukum Republik Indonesia, tanpa mengurangi perlindungan konsumen wajib di negaramu.",
      ],
    },
  ],
};

const privacyId: LegalDocument = {
  title: "Kebijakan Privasi",
  intro:
    "Kebijakan ini menjelaskan data apa yang AKSPEN RUSA kumpulkan, untuk apa, dan hakmu atas data itu. Data dikumpulkan seperlunya untuk menjalankan platform dan escrow. AKSPEN RUSA tidak menjual data pribadi dan tidak membaca isi draf yang belum terbit, kecuali untuk dukungan atau penegakan aturan yang sah.",
  sections: [
    {
      heading: "1. Data yang kami kumpulkan",
      paragraphs: [
        "Data akun: nama tampilan, email, kata sandi ter-hash, bahasa pilihan, dan peran/kapabilitas. Data konten: novel, bab, komentar, profil pekerja, contoh suara, dan pesan kontrak. Kami tidak menyimpan data pembayaran.",
        "Data penggunaan: bab yang dibaca dan dibuka, progres baca, tanda suka, pencarian, dan statistik baca agregat untuk penulis. Data teknis: alamat IP, jenis perangkat/peramban, dan log keamanan untuk mencegah penyalahgunaan.",
      ],
    },
    {
      heading: "2. Untuk apa data dipakai",
      paragraphs: [
        "Menjalankan layanan (akun, katalog, halaman baca, Studio), mencegah penipuan, moderasi laporan, notifikasi yang kamu pilih, statistik untuk penulis dan kreator, serta memenuhi kewajiban hukum. Kami tidak menjual data pribadi dan tidak memakai isi bab untuk iklan.",
      ],
    },
    {
      heading: "3. Cookie dan penyimpanan lokal",
      paragraphs: [
        "Kami memakai cookie/penyimpanan lokal untuk sesi masuk, pilihan bahasa antarmuka, tema, progres baca, dan keamanan akun (penanda perangkat acak untuk mendeteksi akun ganda; server hanya menyimpan hash-nya). Cookie analitik pihak ketiga, bila nanti dipakai, akan diumumkan dan meminta persetujuan sesuai hukum yang berlaku.",
      ],
    },
    {
      heading: "4. Berbagi data",
      paragraphs: [
        "Data dibagikan hanya kepada: penyedia infrastruktur dan pembayaran sejauh perlu menjalankan layanan; pihak kontrakmu (mis. nama tampilan dan hasil kerja); dan aparat hukum bila diwajibkan. Profil publik menampilkan nama tampilan, kapabilitas, rating, dan contoh karya yang kamu publikasikan — emailmu tidak pernah tampil publik.",
      ],
    },
    {
      heading: "5. Keamanan dan retensi",
      paragraphs: [
        "Kata sandi disimpan ter-hash, akses staf dibatasi peran dan tercatat di log audit, Data akun disimpan selama akun aktif; catatan audit disimpan lebih lama sesuai kewajiban hukum dan akuntansi. Setelah akun dihapus, data pribadi dianonimkan kecuali yang wajib disimpan.",
      ],
    },
    {
      heading: "6. Hakmu",
      paragraphs: [
        "Kamu berhak mengakses, memperbaiki, mengekspor, dan menghapus data pribadimu, serta menarik persetujuan pemrosesan yang berbasis persetujuan, sesuai UU Pelindungan Data Pribadi Indonesia dan hukum lain yang berlaku bagimu. Ajukan lewat pengaturan akun atau email dukungan; kami menjawab dalam jangka waktu yang diwajibkan hukum.",
      ],
    },
    {
      heading: "7. Anak dan perubahan kebijakan",
      paragraphs: [
        "AKSPEN RUSA tidak ditujukan untuk anak di bawah usia minimum pada Syarat Layanan. Perubahan material kebijakan ini diumumkan sebelum berlaku, dan versi terbaru selalu tersedia di halaman ini.",
      ],
    },
  ],
};

const dmcaId: LegalDocument = {
  title: "DMCA & Hak Cipta",
  intro:
    "AKSPEN RUSA menghormati hak cipta penulis dan penerjemah. Halaman ini menjelaskan cara melaporkan pelanggaran hak cipta dan cara mengajukan sanggahan bila kontenmu diturunkan. Proses ini mengacu pada DMCA (AS) dan hukum hak cipta Indonesia.",
  sections: [
    {
      heading: "1. Melaporkan pelanggaran",
      paragraphs: [
        "Kirim pemberitahuan ke email hak cipta yang tercantum di platform (atau tombol Laporkan pada novel/bab terkait) berisi: identitas dan kontakmu; karya asli yang dilanggar dan bukti kepemilikan/lisensi; tautan persis konten yang melanggar di AKSPEN RUSA; pernyataan itikad baik bahwa penggunaan itu tidak diizinkan; dan pernyataan bahwa keteranganmu benar, di bawah ancaman sumpah palsu, beserta tanda tangan elektronik.",
        "Pemberitahuan yang lengkap kami tindaklanjuti dengan meninjau dan, bila berdasar, menurunkan atau menonaktifkan akses konten tersebut serta memberi tahu pengunggahnya. Laporan plagiarisme antar-pengguna AKSPEN RUSA ditinjau dengan membandingkan waktu terbit dan isi karya.",
      ],
    },
    {
      heading: "2. Sanggahan (counter-notice)",
      paragraphs: [
        "Bila kontenmu diturunkan dan kamu yakin itu kekeliruan atau kamu berhak mengunggahnya, kirim sanggahan berisi identitas dan kontakmu, tautan konten yang diturunkan, pernyataan itikad baik di bawah ancaman sumpah palsu, dan persetujuan yurisdiksi pengadilan yang berwenang. Konten dapat dipulihkan sesuai tenggat proses yang berlaku kecuali pelapor mengajukan gugatan.",
      ],
    },
    {
      heading: "3. Pelanggar berulang",
      paragraphs: [
        "Akun yang berulang kali melanggar hak cipta akan ditutup. Karya yang terbukti melanggar dapat diturunkan sesuai Syarat Layanan.",
      ],
    },
    {
      heading: "4. Fanfic dan terjemahan",
      paragraphs: [
        "Fanfic hanya boleh diterbitkan dalam lisensi yang dibuka penulis asli di AKSPEN RUSA atau izin lain yang sah. Terjemahan adalah karya turunan: menerjemahkan novel orang lain tanpa izin penulis/pemegang hak dilarang, termasuk lewat kontrak Pekerjaan.",
      ],
    },
  ],
};

const communityId: LegalDocument = {
  title: "Pedoman Komunitas",
  intro:
    "Pedoman ini berlaku untuk pembaca dan kreator AKSPEN RUSA di semua negara dan bahasa.",
  sections: [
    {
      heading: "1. Perlakukan orang lain dengan hormat",
      paragraphs: [
        "Dilarang pelecehan, perundungan, ujaran kebencian, doxxing, ancaman, dan diskriminasi terhadap individu atau kelompok. Kritik karya boleh tajam; serangan ke pribadi tidak. Komentar spam, promosi berulang, dan manipulasi rating/like akan dihapus.",
      ],
    },
    {
      heading: "2. Konten yang dilarang",
      paragraphs: [
        "Dilarang keras: materi pelecehan seksual anak dalam bentuk apa pun (dilaporkan ke aparat), konten seksual eksplisit yang melibatkan anak atau tanpa persetujuan, ajakan kekerasan, penipuan, dan konten ilegal lainnya. Konten dewasa yang sah wajib ditandai rating usia dengan benar dan tidak boleh tampil ke akun di bawah umur.",
      ],
    },
    {
      heading: "3. Kejujuran karya dan transaksi",
      paragraphs: [
        "Jangan plagiat, jangan unggah karya orang lain, dan jangan mengklaim terjemahan/cover/suara orang lain sebagai karyamu. Di Pekerjaan: tepati tenggat, dan jangan membuat akun ganda untuk memanipulasi rating.",
      ],
    },
    {
      heading: "4. Melaporkan dan penegakan",
      paragraphs: [
        "Gunakan tombol Laporkan pada komentar, novel, atau bab yang bermasalah dan jelaskan alasannya. Moderator dapat menyembunyikan komentar, menurunkan novel, mensuspensi, atau menutup akun — sebanding dengan pelanggaran dan riwayatnya. Keputusan moderasi dapat diajukan banding lewat email dukungan.",
      ],
    },
    {
      heading: "5. Bahasa dan budaya",
      paragraphs: [
        "AKSPEN RUSA multibahasa: hormati pembaca bahasa lain, jangan mengejek terjemahan atau aksen, dan gunakan tag/peringatan konten (content warning) untuk tema sensitif agar pembaca bisa memilih.",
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
