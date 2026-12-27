"use client";

// Panduan Editor Studio Sastra (/panduan/studio), terpisah
// dari Panduan Belajar (/panduan). Isinya khusus editor:
// halaman dan sidebar, Kerangka, perintah simbol, dialog
// koma, Tokoh & Kata, format, kotak teks, alat tulis,
// kenyamanan, mesin tik, serta impor dan ekspor.
//
// Bahasa Indonesia saja, baku dan jernih: satu gagasan per
// butir, istilah persis seperti antarmuka editor sekarang.

import Link from "@/components/LocaleLink";
import { useStudioHost } from "@/components/useStudioHost";
import { GuideLayout, type GuideContent } from "@/components/GuideLayout";

const CONTENT: GuideContent = {
  title: "Panduan Editor Studio Sastra",
  subtitle:
    "Perintah simbol, dialog, Tokoh & Kata, Kerangka, dan kotak teks di editor Studio Sastra. Semua dapat diketuk di ponsel. Tulisan Anda pribadi, tidak diterbitkan.",
  sections: [
    {
      id: "mulai",
      title: "Mulai menulis",
      intro:
        "Studio Sastra dirancang agar Anda dapat langsung menulis, tanpa disibukkan oleh pengaturan.",
      bullets: [
        "**Masuk melalui tombol Nulis.** Satu halaman memuat Lanjutkan Menulis, Karya Baru, Impor dan Ekspor Naskah, serta Kelola Karya. Apabila belum memiliki karya, buatlah karya pertama Anda dari sana.",
        "**Kelola karya Anda.** Melalui Kelola Karya, Anda dapat mengganti judul dan deskripsi, menambah atau mengganti cover pribadi, serta mengekspor naskah. Cover dan deskripsi itu hanya untuk Anda sendiri.",
        "**Beri judul bab.** Kolom judul bab berbentuk polos: [label] [nomor] - [judul]. Labelnya bebas, misalnya Bab, Ch, Chapter, Episode, Part, atau Prolog, dan nomornya terisi secara otomatis. Label Prolog dan Epilog tampil tanpa nomor.",
        "**Tanda ✓ Pribadi.** Tanda pada bar atas editor menegaskan bahwa bab Anda bersifat pribadi. Tidak ada tombol terbit, jadwal terbit, harga, atau batas kata minimum.",
        "**Menulis tanpa cemas.** Tulisan tersimpan secara otomatis; statusnya, misalnya Menyimpan atau Tersimpan beserta jamnya, terlihat pada bar atas editor. Apabila penyimpanan gagal, ketuk tombol Coba Lagi yang muncul di samping status tersebut.",
      ],
    },
    {
      id: "sidebar",
      title: "Daftar bab dan sidebar editor",
      intro:
        "Seluruh halaman karya Anda berkumpul di sidebar, yang dibuka melalui tombol Daftar Bab.",
      bullets: [
        "**Berpindah halaman.** Sidebar memuat daftar bab serta dokumen privat yang berkelompok menurut jenisnya: Kerangka, Struktur Konflik, dan Catatan. Apabila Anda memiliki lebih dari satu karya, karya dapat diganti melalui pilihan di bagian atas sidebar.",
        "**Membuat halaman baru.** Ketuk tombol + Tambah, lalu pilih jenis halamannya: Bab, Kerangka, Struktur Konflik, Catatan, atau Tokoh. Kata dan istilah bukan jenis halaman; keduanya dikelola tersendiri pada panel Tokoh & Kata.",
        "**Mengurutkan bab.** Ketuk Urutkan pada kepala Daftar Bab, lalu seret bab atau gunakan tombol naik dan turun. Menu ⋯ pada setiap bab memuat pilihan untuk menghapus bab tersebut.",
        "**Alat Tulis di kaki sidebar.** Tokoh & Kata, Sematkan di Samping, Pratinjau, Cari & Ganti, Riwayat Versi, Generator Nama Tokoh, Wawasan Penulis, serta Ekspor & Impor Naskah.",
        "**Menu ⋯ pada bar atas.** Menu ini memuat Pratinjau, Kenyamanan Menulis, Tokoh & Kata, Sematkan di Samping, Mode Fokus, dan Perintah Simbol yang membuka panduan editor ini.",
      ],
    },
    {
      id: "kerangka",
      title: "Kerangka dan dokumen privat",
      intro:
        "Kerangka membantu Anda melihat cerita secara utuh sebelum menuliskannya bab demi bab.",
      bullets: [
        "**Susun dengan panduan.** Memilih Kerangka akan membuka Panduan Mengisi Kerangka terlebih dahulu: premis dan tema, tokoh utama, struktur konflik, hingga akhir cerita. Setiap langkah dapat dilewati, atau Anda dapat langsung membuat kerangka kosong.",
        "**Terisi secara otomatis.** Kerangka terisi dari jawaban Anda, sinopsis dan genre karya, entri Tokoh, serta grafik Struktur Konflik. Bagian yang terisi otomatis ditandai ✦. Tombol Sinkronkan Ulang hanya mengisi bagian yang masih kosong; suntingan manual Anda tidak akan ditimpa.",
        "**Isi kerangka.** Logline, premis, tema, akhir cerita, tokoh utama, serta struktur per volume dan per bab.",
        "**Struktur Konflik.** Konflik, petunjuk, peristiwa, dan tokoh tampil sebagai simpul yang saling terhubung. Catatan adalah teks bebas.",
        "**Selalu privat.** Kerangka, Struktur Konflik, dan Catatan adalah dokumen pribadi penulis. Dokumen tersebut tidak pernah diterbitkan dan tersimpan secara otomatis. Dokumen yang sedang dibuka dapat dihapus melalui menu ⋯ pada bar atas.",
      ],
    },
    {
      id: "simbol",
      title: "Perintah simbol",
      intro:
        "Ketik simbolnya, dan menu akan muncul. Saring pilihan sambil mengetik, lalu pilih dengan tombol panah dan Enter, atau ketuk langsung. Apabila simbol terketik tanpa sengaja, tekan Esc atau spasi untuk membatalkannya; simbol itu akan tetap menjadi teks biasa.",
      rows: [
        { keys: ",", text: "Dialog. Koma pada awal paragraf, tanpa huruf di depannya, membuka pilihan tag dialog. Anda juga dapat mengetuk tombol Dialog pada bar bawah ponsel atau rel ikon desktop." },
        { keys: "/", text: "Menu seluruh perintah: format, kotak teks, simpan sekarang, pratinjau, bab baru, Tokoh & Kata, Generator Nama Tokoh, Cari & Ganti, Riwayat Versi, Wawasan Penulis, sinonim, templat cepat, mode fokus, dan lainnya. Ketik kata kuncinya untuk menyaring, misalnya /chat, /nama, atau /riwayat." },
        { keys: "@", text: "Memanggil tokoh atau kata yang sering Anda pakai. Namanya tertulis secara otomatis dan terhubung dengan entrinya." },
        { keys: "`", text: "Memformat kata terakhir atau teks terpilih: tebal, miring, garis bawah, dan coret." },
        { keys: "~", text: "Dialog dan ekspresi pada desktop: templat dialog, tag dialog, tanda pisah panjang —, elipsis …, pemisah adegan, dan ornamen ❦." },
        { keys: ',"', text: "Setelah dialog ditutup, saran tag akan muncul: tanya, bisik, teriak, dan seterusnya." },
      ],
    },
    {
      id: "dialog",
      title: "Dialog sekali ketik koma",
      intro:
        "Dialog adalah unsur yang paling sering ditulis, sehingga pemicunya adalah koma, tanda yang berada pada halaman pertama papan ketik ponsel, tanpa perlu mencari simbol ~.",
      bullets: [
        "**Mulai dengan koma.** Pada awal paragraf, ketik koma lalu pilih tag dialognya. Ketik untuk menyaring pilihan.",
        "**Format tersusun sendiri.** Hasilnya langsung berbentuk \",\" teriak, dengan kursor berada di dalam tanda kutip. Anda tinggal mengetikkan dialognya, lalu nama tokohnya, atau panggil tokoh itu dengan @.",
        "**Tutup, lalu pilih tag.** Apabila dialog sudah telanjur ditulis, tutuplah dengan ,\" dan saran tag akan muncul. Koma setelah tanda kutip penutup pun dapat digunakan, misalnya \"Pergi sana\", lalu pilih tag; koma Anda akan digeser masuk ke dalam tanda kutip, tidak menjadi ganda.",
        "**Koma biasa tetap aman.** Koma setelah huruf adalah tanda baca biasa dan tidak pernah memicu menu: \"Dia pergi, lalu…\" tidak akan terganggu.",
        "**Batalkan dengan mudah.** Tekan Esc atau spasi, dan koma itu kembali menjadi tanda baca biasa.",
      ],
    },
    {
      id: "tokoh-kata",
      title: "Tokoh & Kata (@)",
      intro:
        "Dua hal saja yang perlu Anda simpan untuk setiap karya: tokoh, serta kata dan istilah yang sering Anda pakai.",
      bullets: [
        "**Tokoh dan istilah.** Simpan tokoh serta kata/istilah yang sering Anda pakai, lengkap dengan ringkasannya.",
        "**Panggil dengan @.** Ketik @ di editor, pilih entrinya, lalu tekan Enter. Namanya akan tertulis dan terhubung; ketuk atau arahkan kursor ke nama tersebut untuk melihat ringkasannya dan menyunting entrinya.",
        "**Buat entri baru di tempat.** @NamaBaru menawarkan pembuatan Tokoh baru atau Kata baru langsung dari editor, tanpa memutus alur menulis.",
        "**Saran nama saat mengetik.** Apabila Anda mulai mengetikkan nama tokoh yang sudah tersimpan, saran akan muncul dan dapat diterima dengan Tab. Fitur ini dapat dimatikan pada Pengaturan kenyamanan menulis.",
        "**Generator Nama Tokoh.** Apabila belum menemukan nama yang tepat, bukalah Generator Nama Tokoh dari Alat Tulis atau ketik /nama. Pilih negara, era lampau, modern, atau masa depan, jenis kelamin, dan genre; ketuk nama hasilnya untuk menyisipkannya ke naskah.",
      ],
    },
    {
      id: "format",
      title: "Format cepat sambil mengetik",
      intro:
        "Format dasar dapat ditulis langsung sambil mengetik, tanpa mengangkat tangan dari papan ketik.",
      rows: [
        { keys: "#", text: "Judul Bagian, satu-satunya gaya judul di dalam bab: rata tengah, huruf kapital kecil yang berjarak. Seluruh tingkat # menjadi gaya yang sama." },
        { keys: "Rata", text: "Perataan paragraf. Satu tombol pada rel editor dan bar bawah ponsel; ketuk untuk berganti rata kiri, tengah, kanan, lalu rata kanan-kiri, pada paragraf terpilih atau isi kotak teks. Secara bawaan, prosa mengikuti gaya novel: rata kanan-kiri dengan baris pertama menjorok, kecuali paragraf pertama dan paragraf setelah judul bagian, pemisah, atau kutipan." },
        { keys: ">", text: "Kutipan." },
        { keys: "***", text: "Pemisah adegan." },
        { keys: "**tebal**", text: "Tebal." },
        { keys: "*miring*", text: "Miring." },
        { keys: "__garis bawah__", text: "Garis bawah." },
        { keys: "~~coret~~", text: "Coret." },
        { keys: "( [ { \" '", text: "Kurung dan tanda kutip tertutup secara otomatis. Bloklah teks, lalu ketik kurung untuk membungkusnya." },
        { keys: "-- / ...", text: "Dua tanda hubung menjadi tanda pisah panjang — dan tiga titik menjadi elipsis …, apabila bantuan menulis otomatisnya diaktifkan pada Pengaturan." },
      ],
    },
    {
      id: "kotak-teks",
      title: "Kotak teks: pesan, dokumen, sistem, status, catatan",
      intro:
        "Untuk isi yang bukan narasi dan bukan dialog, gunakanlah templat kotak teks agar tampil sebagai kartu tersendiri.",
      rows: [
        { keys: "/chat", text: "Kotak Pesan, gelembung pesan beserta nama pengirimnya, bergantian kiri dan kanan. Enter menambah pesan, tombol ⇄ memindahkan sisi, dan × menghapus pesan." },
        { keys: "/dokumen", text: "Kotak Dokumen, surat, kontrak, atau dokumen resmi: judul dan isi per baris dalam kartu yang formal. Enter menambah baris." },
        { keys: "/sistem", text: "Kotak Notifikasi Sistem, bergaya LitRPG: judul dan baris pemberitahuan dalam kotak khusus." },
        { keys: "/status", text: "Kotak Status, kartu statistik tokoh bergaya LitRPG, misalnya HP, MP, dan STR, lengkap dengan bilah nilainya." },
        { keys: "/catatan", text: "Kotak Catatan, catatan atau diari tokoh dalam kartu bergaris putus-putus." },
      ],
      bullets: [
        "**Dua jalan masuk.** Selain menu /, kotak teks dapat disisipkan melalui tombol Kotak pada rel editor desktop atau bar bawah ponsel.",
        "**Disunting di tempatnya.** Isi kotak diedit langsung pada tempatnya; format tebal dan miring serta panggilan @tokoh tetap dapat digunakan di dalamnya.",
        "**Atur tampilannya.** Ketuk kotak yang sudah jadi, lalu bar bawah berubah menjadi pengatur kotak: warna kotak dan teks, model, posisi kiri, tengah, atau kanan, perataan, tambah dan hapus baris, hapus kotak, serta Selesai.",
        "**Pratinjau yang setia.** Pratinjau menampilkan kartu yang sama persis, baik pada mode terang maupun gelap.",
      ],
    },
    {
      id: "alat-tulis",
      title: "Alat bantu menulis",
      intro:
        "Alat-alat berikut tinggal di kelompok Alat Tulis pada sidebar, dan sebagian juga dapat dipanggil melalui menu /.",
      bullets: [
        "**Sematkan di Samping.** Kerangka, Catatan, atau Tokoh & Kata tetap terlihat sambil menulis.",
        "**Pratinjau.** Lihatlah bab Anda sebagaimana naskah yang rapi, tanpa rel ikon dan bar perintah. Pratinjau hanya untuk bab, bukan dokumen privat.",
        "**Cari & Ganti.** Gantilah sebuah kata di seluruh karya sekaligus, setelah melihat pratinjau jumlah kecocokannya di setiap bab.",
        "**Riwayat Versi.** Setiap penyimpanan meninggalkan versi. Anda dapat melihat versi lama dan memulihkannya; isi bab saat ini tetap tersimpan sebagai versi baru, sehingga tidak ada yang hilang.",
        "**Wawasan Penulis.** Ringkasan kebiasaan menulis Anda, termasuk jumlah kata dan kemajuan menuju target, untuk menjaga ritme menulis tetap hidup.",
        "**Sinonim kata terpilih.** Bloklah sebuah kata, lalu ketik /sinonim untuk melihat pilihan sinonimnya dan mengganti kata itu di tempat.",
        "**Templat cepat.** Menu / juga memuat templat lompat waktu, penanda kilas balik, monolog batin, efek suara, dan pemisah adegan, yang tersisip lengkap dengan posisi kursornya.",
        "**Petunjuk menulis.** Apabila diaktifkan pada Pengaturan, editor menandai kata yang berulang, kata pengisi, dan kalimat yang terlalu panjang, agar Anda dapat memperbaikinya selagi hangat.",
      ],
    },
    {
      id: "kenyamanan",
      title: "Kenyamanan dan mode fokus",
      intro:
        "Editor yang nyaman membuat kalimat mengalir lebih lama. Seluruh pengaturan ini tersimpan untuk akun Anda di perangkat yang dipakai.",
      bullets: [
        "**Pengaturan kenyamanan.** Ukuran huruf, jarak baris, lebar kolom, dan peredupan paragraf lain diatur lewat tombol Pengaturan.",
        "**Bantuan menulis otomatis.** Huruf besar awal kalimat, tanda kutip pintar, dan sejenisnya dapat diaktifkan atau dimatikan pada panel yang sama.",
        "**Mode fokus.** Mode fokus menyembunyikan sidebar, rel ikon, dan bar perintah, menyisakan naskah dan hitungan kata. Keluarlah melalui tombol Keluar Fokus atau tombol Esc.",
        "**Bar yang menyingkir.** Saat Anda menggulir ke bawah untuk menulis, bar atas dan bar bawah ponsel menyingkir dengan halus; gulirlah ke atas, dan keduanya kembali. Ketuk area kosong editor untuk memunculkannya kembali.",
      ],
    },
    {
      id: "aman",
      title: "Tulisan Anda tetap aman",
      intro:
        "Naskah yang baik lahir dari rasa aman. Editor menjaga tulisan Anda dari beberapa arah sekaligus.",
      bullets: [
        "**Tersimpan otomatis.** Setiap perubahan disimpan ke akun Anda, dan statusnya selalu terlihat pada bar atas. Menu /simpan atau Ctrl/⌘ + S menyimpan saat itu juga.",
        "**Draf lokal.** Apabila koneksi terputus di tengah jalan, tulisan Anda tersimpan sebagai draf lokal di perangkat. Saat editor dibuka kembali, Anda dapat memulihkannya atau membuangnya.",
        "**Konflik versi.** Bila bab berubah di perangkat lain, Anda memilih versi mana yang dipakai; tulisan Anda tidak hilang sebelum memilih.",
        "**Urungkan dan ulangi.** Tombol Urung dan Ulang pada bar bawah ponsel, serta rel ikon desktop, mengembalikan atau mengulang perubahan terakhir Anda.",
      ],
    },
    {
      id: "ponsel-desktop",
      title: "Ponsel dan desktop",
      intro: "Seluruh perintah nyaman diketuk di ponsel; di desktop ada pintasan papan ketik.",
      bullets: [
        "**Bar bawah ponsel.** Dialog, @ Tokoh, Kotak, Urung, format, Rata, dan Ulang semuanya dapat diketuk. Koma dan @ berada di halaman pertama papan ketik.",
        "**Pintasan desktop.** Ctrl/⌘ + B/I/U untuk format, Ctrl/⌘ + S simpan sekarang, Ctrl/⌘ + Shift + F mode fokus, Esc menutup menu atau keluar dari fokus.",
        "**Mode mesin tik.** Baris yang sedang ditulis selalu berada di tengah layar; menggulir manual menghentikannya sementara.",
      ],
    },
    {
      id: "impor-ekspor",
      title: "Pribadi, impor, dan ekspor naskah",
      intro: "Karya Anda adalah milik Anda, dan tetap berada di tangan Anda.",
      bullets: [
        "**Tidak diterbitkan.** Studio Sastra tidak menerbitkan karya: tulisan Anda hanya dapat dilihat oleh Anda sendiri, tidak tampil kepada anggota lain, dan tidak dijual di dalam platform.",
        "**Impor naskah lama.** Melalui Impor Naskah, unggahlah berkas .txt atau .md. Bab terdeteksi secara otomatis dari judul seperti \"Bab 1\" atau \"# Judul\"; periksalah pratinjaunya, buang bab yang tidak diperlukan, lalu impor sebagai draf pribadi.",
        "**Ekspor kapan saja.** Eksporlah seluruh naskah Anda melalui Kelola Karya atau Ekspor Naskah ke PDF, DOCX, TXT, MD, atau EPUB. Simpanlah salinan penting Anda sendiri.",
        "**Tanpa batas dan jadwal.** Tidak ada batas kata minimum dan tidak ada jadwal terbit. Menulislah sebebasnya; tulisan Anda tersimpan secara otomatis di akun Anda.",
      ],
    },
  ],
};

export function DocsClient() {
  const { href: creatorHref } = useStudioHost();
  return (
    <GuideLayout
      audience="studio"
      content={CONTENT}
      footer={
        <p className="mt-16 border-y border-ink/15 py-5 font-reader text-lg italic leading-relaxed text-ink/85 dark:border-white/15 dark:text-white/85">
          {`Siap menulis? Bukalah `}
          <Link href={creatorHref("/studio/writer")} className="aks-link not-italic">
            Studio Sastra
          </Link>
          {`, lalu ketik koma pada paragraf baru. Untuk materi, praktik, dan badge, bacalah `}
          <Link href="/panduan" className="aks-link not-italic">
            Panduan Belajar
          </Link>
          {`.`}
        </p>
      }
    />
  );
}
