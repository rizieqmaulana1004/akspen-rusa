// Kebijakan Privasi (/privasi) dan Syarat & Ketentuan
// (/syarat-ketentuan) AKSPEN RUSA — halaman publik tersendiri
// untuk keperluan Google OAuth branding, yang menuntut URL
// privasi dan syarat yang bisa dibuka tanpa login.
//
// Isi ditulis jujur mengikuti fitur yang benar-benar ada:
// akun email/nama/username, masuk dengan Google, materi dan
// Tools Belajar, novel member gratis beserta komentar dan
// rating, Tanya AI lewat provider pihak ketiga, cookie sesi,
// dan moderasi admin. Tidak ada koin, pembayaran, atau fitur
// berbayar di AKSPEN RUSA, jadi tidak ada data pembayaran
// yang dikumpulkan. Jangan menambahkan klaim fitur yang
// belum ada ke berkas ini.

export interface PolicySection {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
}

export interface PolicyDocument {
  /** Judul halaman, juga dipakai untuk <title>. */
  title: string;
  description: string;
  intro: string;
  sections: PolicySection[];
}

export const POLICY_UPDATED = "29 Desember 2026";

export const PRIVACY_POLICY: PolicyDocument = {
  title: "Kebijakan Privasi",
  description:
    "Kebijakan Privasi AKSPEN RUSA: data akun dan login Google, konten novel dan komentar member, materi dan Tools Belajar, Tanya AI pihak ketiga, cookie sesi, moderasi, dan cara meminta penghapusan akun.",
  intro:
    "AKSPEN RUSA adalah komunitas belajar bahasa dan kepenulisan sastra. Di web ini Anda dapat membaca materi, memakai Tools Belajar, menulis di Studio Sastra, menerbitkan novel secara gratis untuk sesama member, serta berkomentar dan memberi rating. Kebijakan ini menjelaskan data apa yang kami kumpulkan, untuk apa data itu dipakai, dan bagaimana Anda dapat mengendalikannya.",
  sections: [
    {
      heading: "Data akun",
      paragraphs: [
        "Saat Anda mendaftar, kami menyimpan nama, nama pengguna (username), dan alamat email Anda. Apabila Anda mendaftar dengan email dan kata sandi, kata sandi disimpan dalam bentuk hash dan tidak pernah ditampilkan kepada siapa pun, termasuk admin.",
        "Alamat email dipakai untuk masuk ke akun, verifikasi, pemulihan kata sandi, dan pemberitahuan yang berkaitan dengan akun Anda. Alamat email tidak ditampilkan kepada publik dan tidak dibagikan kepada member lain.",
        "AKSPEN RUSA tidak menggunakan koin dan tidak memproses pembayaran apa pun di dalam web ini. Karena itu, kami tidak mengumpulkan data pembayaran, nomor kartu, atau data keuangan Anda.",
      ],
    },
    {
      heading: "Masuk dengan Google",
      paragraphs: [
        "Apabila Anda memilih masuk atau mendaftar dengan Google, Google membagikan nama dan alamat email terverifikasi Anda kepada kami, semata-mata untuk membuat atau membuka akun AKSPEN RUSA Anda. Untuk akun baru, nama pengguna dibuatkan otomatis dari alamat email Anda dan dapat Anda ubah kemudian melalui Pengaturan akun.",
        "Kami tidak meminta dan tidak menerima akses ke Gmail, Google Drive, kontak, kalender, atau data Google Anda yang lain. Data dari Google tidak dijual dan tidak dipakai untuk iklan. Anda dapat mencabut akses AKSPEN RUSA kapan saja melalui pengaturan keamanan akun Google Anda.",
      ],
    },
    {
      heading: "Konten yang Anda buat",
      paragraphs: [
        "Konten yang Anda buat kami simpan agar layanan dapat berjalan, meliputi:",
      ],
      bullets: [
        "Novel dan bab yang Anda tulis di Studio Sastra, baik yang masih pribadi maupun yang Anda terbitkan untuk dibaca member lain, termasuk judul, deskripsi, sampul, dan gambar di dalam bab.",
        "Komentar, balasan, rating, tanda suka, dan penanda (bookmark) pada novel dan materi.",
        "Profil penulis Anda. Nama, nama pengguna, dan karya yang Anda terbitkan dapat dilihat member lain; karya yang berstatus pribadi hanya dapat dilihat oleh Anda sendiri.",
        "Jawaban tes pemahaman dan ujian praktik, kemajuan belajar, badge, serta riwayat pemakaian Tools Belajar.",
      ],
    },
    {
      heading: "Materi dan Tools Belajar",
      paragraphs: [
        "Sebagian materi dan Tools Belajar dapat dibuka tanpa akun. Apabila Anda masuk, kami mencatat kemajuan belajar, hasil tes dan praktik, serta alat yang Anda tandai sebagai favorit, agar dapat ditampilkan kembali pada kunjungan berikutnya.",
        "Draf tulisan tamu pada sebagian alat disimpan di peramban Anda dan dapat terbawa saat Anda masuk, supaya pekerjaan Anda tidak hilang.",
      ],
    },
    {
      heading: "Tanya AI dan analisis berbasis AI",
      paragraphs: [
        "Fitur Tanya AI dan analisis tulisan berbasis AI dijalankan melalui provider AI pihak ketiga yang dipilih oleh admin, dan provider tersebut dapat berganti sewaktu-waktu. Teks yang Anda kirimkan ke fitur tersebut diteruskan kepada provider untuk diproses menjadi jawaban, dan pemrosesannya mengikuti kebijakan privasi provider yang bersangkutan.",
        "Karena itu, jangan memasukkan data pribadi yang sensitif, kata sandi, atau karya orang lain yang belum diterbitkan ke dalam kolom AI. Riwayat pertanyaan Anda dapat kami simpan untuk menampilkan kembali percakapan, menerapkan kuota pemakaian, dan mencegah penyalahgunaan.",
      ],
    },
    {
      heading: "Cookie dan data teknis",
      paragraphs: [
        "Kami memakai cookie sesi agar Anda tetap masuk setelah login, termasuk saat berpindah antara domain utama dan subdomain studio. Cookie lain menyimpan pilihan tema terang atau gelap Anda. Kami tidak memakai cookie untuk iklan tertarget.",
        "Untuk keamanan dan pencegahan penyalahgunaan, kami mencatat data teknis seperti alamat IP, jenis perangkat dan peramban, penanda perangkat acak, serta catatan aktivitas akun. Data ini membantu mendeteksi akun ganda, spam, dan upaya pengambilan data secara massal.",
      ],
    },
    {
      heading: "Moderasi dan pembagian data",
      paragraphs: [
        "Admin dapat melihat konten member, laporan, dan catatan aktivitas sejauh diperlukan untuk moderasi, penilaian praktik, penanganan laporan plagiarisme, dan keamanan komunitas. Konten yang melanggar dapat disembunyikan atau diturunkan, dan akun yang melanggar dapat ditangguhkan atau dihapus.",
        "Data hanya dibagikan kepada penyedia layanan yang menjalankan web ini, seperti penyedia server, penyimpanan gambar, layanan pengiriman email, dan provider AI, sejauh diperlukan untuk menjalankan layanan. Data juga dapat dibuka kepada aparat apabila diwajibkan oleh peraturan perundang-undangan. Kami tidak menjual data pribadi Anda dan tidak memakai isi karya Anda untuk iklan.",
      ],
    },
    {
      heading: "Masa simpan dan penghapusan akun",
      paragraphs: [
        "Data akun dan konten Anda disimpan selama akun Anda aktif. Anda dapat menghapus karya dan komentar Anda sendiri melalui fitur yang tersedia, serta mengekspor tulisan Anda dari Studio Sastra kapan saja.",
        "Untuk menghapus akun beserta data pribadi yang terkait, hubungi admin melalui jalur resmi pada halaman Panduan bagian Hubungi Kami. Setelah permintaan terverifikasi, akun dan data pribadi Anda akan dihapus atau dianonimkan, kecuali catatan teknis dan keamanan tertentu atau data yang wajib disimpan menurut hukum, yang hanya dipertahankan secara terbatas.",
      ],
    },
    {
      heading: "Hak Anda",
      paragraphs: [
        "Sesuai Undang-Undang Pelindungan Data Pribadi, Anda berhak mengakses, memperbaiki, dan meminta penghapusan data pribadi Anda. Sebagian data dapat Anda ubah sendiri melalui Pengaturan akun; permintaan lainnya dapat diajukan kepada admin melalui halaman Panduan bagian Hubungi Kami.",
        "Anggota yang belum dewasa mengikuti aturan grup komunitas dan, apabila diwajibkan oleh hukum, memerlukan persetujuan orang tua atau wali.",
      ],
    },
    {
      heading: "Perubahan kebijakan",
      paragraphs: [
        "Kebijakan ini dapat diperbarui mengikuti perubahan fitur AKSPEN RUSA. Versi yang berlaku selalu yang tampil di halaman ini, beserta tanggal pembaruan terakhirnya. Pertanyaan mengenai privasi dapat disampaikan kepada admin melalui halaman Panduan bagian Hubungi Kami.",
      ],
    },
  ],
};

export const TERMS_OF_SERVICE: PolicyDocument = {
  title: "Syarat & Ketentuan",
  description:
    "Syarat & Ketentuan AKSPEN RUSA: akun dan login Google, novel dan komentar member, hak atas karya, materi dan Tools Belajar, Tanya AI, moderasi, dan layanan gratis tanpa koin atau pembayaran.",
  intro:
    "Selamat datang di AKSPEN RUSA, komunitas belajar bahasa dan kepenulisan sastra. Dengan membuat akun atau memakai layanan ini, Anda menyetujui syarat berikut. Layanan ini gratis: tidak ada koin, tidak ada bab berbayar, dan tidak ada pembayaran di dalam web ini.",
  sections: [
    {
      heading: "Layanan AKSPEN RUSA",
      paragraphs: [
        "AKSPEN RUSA menyediakan materi belajar bahasa dan sastra, tes pemahaman, ujian praktik, badge pencapaian, Tools Belajar, Studio Sastra untuk menulis, penerbitan novel gratis untuk sesama member, serta komentar dan rating. Sebagian materi dan alat dapat dibuka tanpa akun; membaca bab novel dan berkomentar memerlukan akun.",
        "Fitur dapat ditambah, diubah, atau dihentikan oleh pengelola. Kami berupaya menjaga layanan tetap tersedia, tetapi tidak menjamin layanan bebas gangguan. Simpanlah salinan karya Anda sendiri, misalnya dengan mengekspornya dari Studio Sastra.",
      ],
    },
    {
      heading: "Akun Anda",
      paragraphs: [
        "Satu orang hanya boleh memiliki satu akun. Berikan nama, nama pengguna, dan alamat email yang benar. Akun bersifat pribadi: jangan dipinjamkan, diperjualbelikan, atau dipakai untuk membuatkan akun bagi orang lain.",
        "Anda dapat masuk dengan email dan kata sandi, atau dengan akun Google apabila pilihan itu tersedia. Jaga kerahasiaan kata sandi dan akun Google Anda; aktivitas yang terjadi melalui akun Anda menjadi tanggung jawab Anda. Segera laporkan kepada admin apabila Anda mencurigai akses yang tidak sah.",
      ],
    },
    {
      heading: "Karya dan konten Anda",
      paragraphs: [
        "Novel, bab, komentar, dan konten lain yang Anda buat tetap milik Anda. Dengan menerbitkannya di AKSPEN RUSA, Anda memberi kami izin non-eksklusif untuk menyimpan, menampilkan, dan memoderasi konten tersebut di dalam layanan selama konten itu Anda terbitkan. Karya berstatus pribadi tidak ditampilkan kepada member lain.",
        "Anda bertanggung jawab atas isi yang Anda terbitkan. Pastikan karya itu buatan Anda sendiri atau Anda berhak mengunggahnya. Dilarang menerbitkan plagiarisme, karya orang lain tanpa izin, konten ilegal, pelecehan, ujaran kebencian, spam, penyebaran data pribadi orang lain, serta konten seksual yang melibatkan anak atau dibuat tanpa persetujuan. Beri peringatan konten untuk tema sensitif pada karya Anda.",
      ],
    },
    {
      heading: "Membaca dan berkomentar",
      paragraphs: [
        "Novel member diterbitkan gratis untuk dibaca sesama member. Dilarang menyalin, mengambil secara massal, atau menyebarluaskan karya member dan materi komunitas ke luar AKSPEN RUSA tanpa izin pemiliknya atau admin.",
        "Komentar dan rating adalah pendapat penulisnya. Sampaikan kritik terhadap karya dengan cara yang wajar; serangan terhadap pribadi, pelecehan, dan spam dapat dihapus oleh admin.",
      ],
    },
    {
      heading: "Materi, Tools Belajar, dan Tanya AI",
      paragraphs: [
        "Materi belajar, soal, dan isi Tools Belajar disediakan untuk belajar di dalam komunitas. Hak atas materi tetap berada pada penulisnya atau pemegang hak yang sah; sumber data dan lisensinya dicantumkan pada halaman Kredit dan Lisensi.",
        "Hasil Tools Belajar, Tanya AI, dan analisis berbasis AI adalah alat bantu yang dapat keliru atau belum lengkap, dan tidak menggantikan materi resmi maupun penilaian admin. Tanya AI dijalankan melalui provider AI pihak ketiga; jangan memasukkan data pribadi yang sensitif ke dalamnya. Pemakaian AI dapat dibatasi kuota oleh pengelola agar adil bagi seluruh member.",
      ],
    },
    {
      heading: "Tes, praktik, dan badge",
      paragraphs: [
        "Tes pemahaman dan ujian praktik adalah sarana latihan komunitas, bukan ujian resmi. Jawaban praktik dinilai admin berdasarkan rubrik; penilaian itu final untuk keperluan badge, dan praktik yang belum lulus dapat diulang. Badge adalah tanda pencapaian belajar, tidak bernilai uang, dan tidak dapat diperjualbelikan atau dipindahtangankan.",
        "Dilarang memanipulasi hasil tes, praktik, rating, atau badge, termasuk dengan akun ganda atau menyalin jawaban member lain.",
      ],
    },
    {
      heading: "Larangan penyalahgunaan",
      paragraphs: [
        "Dilarang mengganggu keamanan dan ketersediaan layanan, mencoba mengakses akun atau data orang lain, melewati batasan akses dan kuota, melakukan pengambilan data secara massal (scraping), serta memakai layanan untuk penipuan atau perbuatan melawan hukum.",
      ],
    },
    {
      heading: "Moderasi dan penindakan",
      paragraphs: [
        "Untuk menjaga komunitas, admin dapat menyembunyikan atau menurunkan konten, membatalkan hasil praktik atau badge, menangguhkan, hingga menghapus akun yang melanggar syarat ini, Pedoman Komunitas, atau hukum yang berlaku. Tindakan disesuaikan dengan berat dan riwayat pelanggaran.",
        "Laporan konten bermasalah, termasuk plagiarisme dan pelanggaran hak cipta, dapat disampaikan kepada admin beserta tautan kontennya. Keberatan atas tindakan moderasi juga dapat disampaikan kepada admin melalui halaman Panduan bagian Hubungi Kami.",
      ],
    },
    {
      heading: "Penghentian dan penghapusan akun",
      paragraphs: [
        "Anda dapat berhenti memakai layanan kapan saja. Untuk menghapus akun beserta data pribadi yang terkait, hubungi admin melalui halaman Panduan bagian Hubungi Kami, sebagaimana dijelaskan pada Kebijakan Privasi.",
      ],
    },
    {
      heading: "Perubahan syarat dan hukum yang berlaku",
      paragraphs: [
        "Syarat ini dapat diperbarui mengikuti perubahan fitur AKSPEN RUSA. Versi yang berlaku selalu yang tampil di halaman ini, beserta tanggal pembaruan terakhirnya. Dengan terus memakai layanan setelah perubahan berlaku, Anda dianggap menyetujui versi terbaru.",
        "Syarat ini tunduk pada hukum Republik Indonesia. Perselisihan diupayakan diselesaikan terlebih dahulu melalui musyawarah dengan admin komunitas.",
      ],
    },
  ],
};
