// Dataset lokal Idiom, Peribahasa, dan Majas AKSPEN RUSA.
//
// Bentuknya sengaja sama dengan istilah glossary server
// (term/category/definition/example, kind "ungkapan") supaya
// admin bisa menambah atau mengoreksi entri dari panel admin
// tanpa mengubah kode: entri admin menimpa entri lokal yang
// istilahnya sama (lihat mergeUngkapan di lib/bahasaSastra.ts).
// Dataset lokal ini tetap jadi cadangan bila server kosong
// atau belum terhubung. Definisi dan contoh ditulis sendiri.

import type { UngkapanEntry } from "./bahasaSastra.ts";

type Row = [term: string, definition: string, example: string];

const IDIOM: Row[] = [
  ["Adu mulut", "Bertengkar dengan kata-kata; berdebat sengit.", "Dua tetangga itu adu mulut soal batas tanah sampai larut malam."],
  ["Angkat kaki", "Pergi meninggalkan suatu tempat, biasanya karena tidak betah atau diusir.", "Setelah dimarahi pemilik kos, ia angkat kaki malam itu juga."],
  ["Banting tulang", "Bekerja sangat keras untuk mencari nafkah.", "Ayah banting tulang siang malam demi biaya sekolah anaknya."],
  ["Besar hati", "Merasa bangga, lega, atau berani; juga berarti tidak mudah tersinggung.", "Ia besar hati menerima kritik itu dan berjanji memperbaikinya."],
  ["Besar kepala", "Sombong; merasa dirinya paling hebat.", "Baru sekali menang lomba, ia sudah besar kepala dan meremehkan teman-temannya."],
  ["Buah bibir", "Bahan pembicaraan orang banyak.", "Kemenangan tim kampung itu jadi buah bibir selama seminggu."],
  ["Buah tangan", "Oleh-oleh yang dibawa pulang dari bepergian.", "Ia membawa keripik singkong sebagai buah tangan untuk keluarganya."],
  ["Cuci tangan", "Melepas tanggung jawab; tidak mau ikut campur lagi.", "Setelah proyek gagal, manajer itu cuci tangan dan menyalahkan timnya."],
  ["Gulung tikar", "Bangkrut; menutup usaha karena rugi.", "Warung kopi itu gulung tikar setelah sepi pengunjung berbulan-bulan."],
  ["Kambing hitam", "Orang yang dipersalahkan padahal bukan pelaku sebenarnya.", "Dalam rapat itu, staf baru dijadikan kambing hitam atas kesalahan lama."],
  ["Kepala dingin", "Tenang dan tidak terbawa emosi saat menghadapi masalah.", "Hadapi persoalan ini dengan kepala dingin, jangan langsung marah."],
  ["Keras kepala", "Tidak mau menurut; sulit dinasihati.", "Anak itu keras kepala, sudah dilarang tetap saja memanjat pohon."],
  ["Lapang dada", "Sabar dan ikhlas menerima keadaan atau kekalahan.", "Dengan lapang dada ia menerima hasil lomba dan mengucapkan selamat kepada pemenang."],
  ["Makan hati", "Menahan kesedihan atau kekecewaan yang dalam.", "Sudah bertahun-tahun ia makan hati menghadapi perlakuan kasar atasannya."],
  ["Naik daun", "Sedang terkenal atau sedang berhasil.", "Penulis muda itu sedang naik daun setelah novelnya laris."],
  ["Naik pitam", "Menjadi sangat marah.", "Mendengar ejekan itu, ia naik pitam dan membanting pintu."],
  ["Naik tangan", "Memukul atau menganiaya seseorang.", "Seorang guru tidak boleh naik tangan kepada muridnya."],
  ["Patah hati", "Kecewa dan sedih karena cinta atau harapan yang kandas.", "Ia patah hati setelah lamarannya ditolak."],
  ["Panjang tangan", "Suka mencuri atau mengambil milik orang lain.", "Warga resah karena ada orang panjang tangan di kampung itu."],
  ["Rendah hati", "Tidak sombong; bersikap sederhana walau berkemampuan.", "Meski sudah terkenal, penyair itu tetap rendah hati."],
  ["Ringan tangan", "Suka menolong orang lain; cepat membantu.", "Tetangga kami ringan tangan, selalu datang saat ada yang kesulitan."],
  ["Tanda mata", "Kenang-kenangan; pemberian untuk diingat.", "Foto bersama itu ia simpan sebagai tanda mata dari sahabatnya."],
  ["Tinggi hati", "Sombong; memandang rendah orang lain.", "Jangan tinggi hati hanya karena nilaimu paling bagus."],
  ["Turun tangan", "Ikut campur langsung menangani suatu urusan.", "Karena masalahnya tak kunjung selesai, kepala desa akhirnya turun tangan."],
];

const PERIBAHASA: Row[] = [
  ["Ada gula ada semut", "Di tempat yang banyak rezeki atau kesenangan, orang akan berdatangan.", "Sejak jalan itu diperlebar, warung bermunculan: ada gula ada semut."],
  ["Air beriak tanda tak dalam", "Orang yang banyak bicara biasanya ilmunya sedikit.", "Ia terus membual soal keahliannya, padahal air beriak tanda tak dalam."],
  ["Bagai air di daun talas", "Tidak tetap pendirian; mudah berubah mengikuti keadaan.", "Pendiriannya bagai air di daun talas, hari ini setuju besok menolak."],
  ["Bagai pinang dibelah dua", "Dua orang yang sangat mirip, biasanya kakak beradik.", "Wajah kedua bersaudara itu bagai pinang dibelah dua."],
  ["Berakit-rakit ke hulu, berenang-renang ke tepian", "Bersakit-sakit dahulu, bersenang-senang kemudian; bersusah payah dulu baru menikmati hasil.", "Ia menabung bertahun-tahun demi rumah itu: berakit-rakit ke hulu, berenang-renang ke tepian."],
  ["Besar pasak daripada tiang", "Pengeluaran lebih besar daripada penghasilan.", "Gayanya mewah padahal gajinya pas-pasan, besar pasak daripada tiang."],
  ["Di mana bumi dipijak, di situ langit dijunjung", "Di mana pun berada, hormati adat dan aturan setempat.", "Merantau ke negeri orang, ingat: di mana bumi dipijak, di situ langit dijunjung."],
  ["Gajah di pelupuk mata tak tampak, kuman di seberang lautan tampak", "Kesalahan sendiri yang besar tidak disadari, kesalahan orang lain yang kecil terlihat jelas.", "Ia rajin mengkritik orang, tetapi gajah di pelupuk mata tak tampak."],
  ["Habis manis sepah dibuang", "Setelah tidak berguna lagi, seseorang ditinggalkan begitu saja.", "Setelah tenaganya habis, ia disingkirkan: habis manis sepah dibuang."],
  ["Kacang lupa akan kulitnya", "Orang yang lupa asal usul atau jasa orang yang membantunya.", "Sudah sukses ia tak pernah pulang kampung, kacang lupa akan kulitnya."],
  ["Katak dalam tempurung", "Orang yang berpandangan sempit karena kurang pengalaman dan pengetahuan.", "Jangan jadi katak dalam tempurung; bacalah dan bergaullah lebih luas."],
  ["Lain ladang lain belalang", "Setiap tempat mempunyai adat dan kebiasaan yang berbeda.", "Di kota ini aturannya lain, namanya juga lain ladang lain belalang."],
  ["Malu bertanya sesat di jalan", "Kalau enggan bertanya, kita bisa salah arah atau salah paham.", "Tanyakan saja alamatnya, malu bertanya sesat di jalan."],
  ["Nasi sudah menjadi bubur", "Sesuatu yang sudah terlanjur terjadi dan tidak bisa diubah lagi.", "Keputusan itu sudah diambil, nasi sudah menjadi bubur."],
  ["Padi makin berisi makin merunduk", "Orang yang makin berilmu makin rendah hati.", "Profesor itu sangat sederhana: padi makin berisi makin merunduk."],
  ["Rajin pangkal pandai", "Kepandaian diperoleh dari kerajinan belajar dan berlatih.", "Nilainya naik karena ia tekun belajar; rajin pangkal pandai."],
  ["Sambil menyelam minum air", "Sekali melakukan pekerjaan, dua hasil sekaligus diperoleh.", "Sambil mengantar anak sekolah ia mampir belanja: sambil menyelam minum air."],
  ["Sekali merengkuh dayung, dua tiga pulau terlampaui", "Sekali bekerja, beberapa maksud tercapai sekaligus.", "Perjalanan dinas itu sekaligus jadi ajang promosi: sekali merengkuh dayung, dua tiga pulau terlampaui."],
  ["Setali tiga uang", "Sama saja; tidak ada bedanya.", "Dua calon itu setali tiga uang, sama-sama belum punya program jelas."],
  ["Seperti api dalam sekam", "Permusuhan atau dendam yang tersembunyi dan sewaktu-waktu bisa meledak.", "Ketegangan di antara mereka seperti api dalam sekam."],
  ["Tak ada gading yang tak retak", "Tidak ada manusia atau karya yang sempurna.", "Novel ini bagus, tetapi tak ada gading yang tak retak."],
  ["Tong kosong nyaring bunyinya", "Orang yang kurang ilmu biasanya banyak bicara.", "Ia paling keras berpendapat padahal belum membaca datanya: tong kosong nyaring bunyinya."],
  ["Udang di balik batu", "Ada maksud tersembunyi di balik suatu perbuatan.", "Tawaran baiknya itu pasti ada udang di balik batu."],
  ["Berat sama dipikul, ringan sama dijinjing", "Pekerjaan dan beban ditanggung bersama-sama.", "Warga bergotong royong membersihkan balai: berat sama dipikul, ringan sama dijinjing."],
];

const MAJAS: Row[] = [
  ["Metafora", "Perbandingan langsung tanpa kata pembanding: sesuatu disebut sebagai benda lain yang mirip sifatnya.", "Waktu adalah pencuri yang mengambil masa muda kita diam-diam."],
  ["Personifikasi", "Benda mati atau hal abstrak digambarkan seolah hidup dan berperilaku seperti manusia.", "Angin malam berbisik di sela daun, meninabobokan kampung."],
  ["Hiperbola", "Ungkapan yang melebih-lebihkan kenyataan untuk memberi kesan kuat.", "Sudah seribu tahun aku menunggu kabar darimu."],
  ["Simile", "Perbandingan eksplisit memakai kata seperti, bagai, laksana, atau umpama.", "Semangatnya membara seperti api yang tak kunjung padam."],
  ["Ironi", "Sindiran halus dengan mengatakan kebalikan dari maksud sebenarnya.", "Rajin sekali kamu, matahari sudah tinggi baru bangun."],
  ["Sarkasme", "Sindiran kasar dan menyakitkan yang diucapkan secara langsung.", "Dasar pemalas, pekerjaan semudah itu saja tidak becus!"],
  ["Sinisme", "Sindiran meragukan ketulusan seseorang, lebih tajam dari ironi tetapi tidak sekasar sarkasme.", "Tumben kamu datang pagi, biasanya matahari terbit pun masih tidur."],
  ["Litotes", "Merendahkan diri atau keadaan untuk tujuan kesopanan, kebalikan hiperbola.", "Silakan mampir ke gubuk kami yang sederhana ini."],
  ["Eufemisme", "Penghalusan ungkapan yang terasa kasar atau tidak enak didengar.", "Ia telah berpulang ke rahmatullah semalam."],
  ["Pleonasme", "Memakai kata-kata berlebihan yang maknanya sudah terkandung dalam kata lain.", "Ia naik ke atas panggung dengan langkah gemetar."],
  ["Repetisi", "Pengulangan kata atau frasa untuk menegaskan maksud.", "Aku menunggu, menunggu, dan terus menunggu di beranda itu."],
  ["Anafora", "Pengulangan kata di awal baris atau kalimat berurutan.", "Kita berjuang untuk tanah ini. Kita berjuang untuk anak cucu kita."],
  ["Aliterasi", "Pengulangan bunyi konsonan awal pada kata-kata berurutan.", "Dara damba datang dari desa yang jauh."],
  ["Asonansi", "Pengulangan bunyi vokal yang sama dalam baris atau kalimat.", "Senja menenun kenangan di tepi telaga yang tenang."],
  ["Paradoks", "Pernyataan yang tampaknya bertentangan, tetapi mengandung kebenaran.", "Di tengah keramaian kota, ia merasa paling sepi."],
  ["Antitesis", "Mempertentangkan dua hal yang berlawanan dalam satu ungkapan.", "Kaya atau miskin, semua manusia sama di hadapan waktu."],
  ["Klimaks", "Penyebutan gagasan yang makin lama makin meningkat kepentingannya.", "Ia kehilangan harta, kehormatan, bahkan nyawanya."],
  ["Antiklimaks", "Penyebutan gagasan yang makin lama makin menurun kepentingannya.", "Ketua, sekretaris, bendahara, sampai pesuruh pun hadir semua."],
  ["Retoris", "Pertanyaan yang tidak membutuhkan jawaban, dipakai untuk menegaskan.", "Siapa yang tidak ingin hidup bahagia?"],
  ["Metonimia", "Menyebut sesuatu dengan nama lain yang berhubungan erat dengannya.", "Seluruh kelas tertawa membaca Pramoedya sore itu."],
  ["Sinekdoke", "Menyebut sebagian untuk keseluruhan, atau keseluruhan untuk sebagian.", "Setiap kepala keluarga menerima bantuan beras."],
  ["Alegori", "Cerita atau gambaran utuh yang melambangkan gagasan lain secara menyeluruh.", "Perjalanan perahu kecil melawan ombak itu alegori hidup manusia."],
  ["Simbolik", "Memakai benda atau lambang untuk mewakili gagasan abstrak.", "Mawar merah di mejanya adalah tanda cinta yang tak terucap."],
  ["Asosiasi", "Perbandingan dengan benda lain yang punya kemiripan sifat, mirip simile tetapi lebih bebas.", "Hatimu bagai samudra, luas menampung segala duka."],
];

function toEntries(category: string, rows: Row[]): UngkapanEntry[] {
  return rows.map(([term, definition, example]) => ({
    term, category, definition, example, source: "lokal" as const,
  }));
}

/** 72 entri lokal: 24 idiom + 24 peribahasa + 24 majas. */
export const UNGKAPAN_LOKAL: UngkapanEntry[] = [
  ...toEntries("Idiom", IDIOM),
  ...toEntries("Peribahasa", PERIBAHASA),
  ...toEntries("Majas", MAJAS),
];

export const UNGKAPAN_CATEGORIES = ["Idiom", "Peribahasa", "Majas"] as const;
