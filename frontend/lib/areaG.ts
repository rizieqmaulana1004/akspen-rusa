// Area G: dataset + logika lokal tools bahasa & sastra klasik.
// Slug: etimologi-keluarga-kata, contoh-kalimat,
// kolokasi-frekuensi, konkordansi-klasik, perpustakaan-klasik,
// gaya-penulis-klasik, bank-kutipan.
//
// ATURAN: fokus bahasa + kepenulisan/sastra. Tanpa budaya,
// tanpa audio/TTS, tanpa link/embed keluar di UI member:
// atribusi cukup TEKS, file ini tidak memuat URL sama sekali.
// Dataset subset native: contoh kalimat, sinopsis, dan
// terjemahan bebas ditulis AKSPEN; cuplikan/kutipan hanya dari
// karya domain publik (penulis wafat <= 1954, life+70 sudah
// lewat pada 2026, atau karya anonim/tradisional lama).
// Ejaan cuplikan lama disesuaikan seperlunya; edisi lain bisa
// berbeda redaksi. Frekuensi = hitungan subset korpus lokal
// di file ini saja, bukan korpus nasional.

export const AREA_G_SLUGS = [
  "etimologi-keluarga-kata",
  "contoh-kalimat",
  "kolokasi-frekuensi",
  "konkordansi-klasik",
  "perpustakaan-klasik",
  "gaya-penulis-klasik",
  "bank-kutipan",
] as const;

export const AREA_G_ATTRIBUTION =
  "Cuplikan dan kutipan dari karya domain publik.";

export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .replace(/\s+/g, " ");
}

function matches(query: string, haystack: string): boolean {
  const q = normalizeText(query);
  if (!q) return true;
  const hay = normalizeText(haystack);
  return q.split(" ").every((part) => hay.includes(part));
}

const byText = (a: string, b: string) => a.localeCompare(b, "id");

/* ============================================================
 * 1. Etimologi & Keluarga Kata
 * ============================================================ */

export interface EtimologiEntry {
  word: string;
  /** Bahasa asal serapan / rumpun kata asli. */
  origin: string;
  /** Bentuk asal di bahasa sumber. */
  rootForm: string;
  meaning: string;
  /** Perjalanan makna singkat. */
  journey: string;
  /** Keluarga kata turunan/serumpun dalam bahasa Indonesia. */
  family: string[];
}

const E = (
  word: string, origin: string, rootForm: string,
  meaning: string, journey: string, family: string[],
): EtimologiEntry => ({ word, origin, rootForm, meaning, journey, family });

export const ETIMOLOGI: EtimologiEntry[] = [
  E("bahasa", "Sanskerta", "bhāṣā", "sistem lambang bunyi untuk berkomunikasi", "Masuk lewat Melayu kuno dari Sanskerta bhāṣā (ucapan, bahasa), lalu menjadi kata baku untuk seluruh sistem komunikasi.", ["berbahasa", "kebahasaan", "bahasawan", "dwibahasa", "alih bahasa"]),
  E("aksara", "Sanskerta", "akṣara", "sistem tanda tulis; huruf", "Dari akṣara (yang tak musnah; suku kata). Maknanya meluas dari bunyi suku kata menjadi sistem tulisan.", ["beraksara", "keaksaraan", "aksara Latin", "aksara Jawa"]),
  E("sastra", "Sanskerta", "śāstra", "karya tulis bernilai seni; ilmu", "Śāstra semula berarti ajaran/kitab ilmu, lalu menyempit ke karya tulis indah dalam bahasa Indonesia.", ["sastrawan", "kesusastraan", "sastra lisan", "balai sastra"]),
  E("cerita", "Sanskerta", "carita", "tuturan tentang kejadian; kisah", "Dari carita (perbuatan, riwayat). Di Melayu menjadi cerita dan bercerita.", ["bercerita", "menceritakan", "pencerita", "cerita pendek", "penceritaan"]),
  E("kata", "Sanskerta", "kathā", "satuan bahasa terkecil yang bermakna; tutur", "Kathā berarti tuturan/kisah. Dalam Indonesia maknanya menyempit menjadi satuan bahasa, tetapi sisa makna tutur hidup di berkata.", ["berkata", "perkataan", "kata dasar", "kata kerja", "peribahasa kata"]),
  E("karya", "Sanskerta", "kārya", "hasil pekerjaan; ciptaan", "Kārya berarti yang harus dikerjakan/pekerjaan. Kini terutama hasil ciptaan seni dan tulis.", ["berkarya", "karyawan", "kekaryaan", "karya tulis", "mahakarya"]),
  E("jiwa", "Sanskerta", "jīva", "roh; inti hidup manusia", "Jīva berarti yang hidup/nyawa. Berkembang menjadi jiwa sebagai batin dan semangat.", ["berjiwa", "kejiwaan", "jiwa raga", "sejiwa"]),
  E("raga", "Sanskerta", "rāga / aṅga (jalur diperdebatkan)", "tubuh, badan", "Jalur pastinya diperdebatkan; lazim dikaitkan dengan rāga. Pasangan tetapnya jiwa raga.", ["raga sukma", "olahraga", "peraga", "memeragakan"]),
  E("warna", "Sanskerta", "varṇa", "corak rupa; golongan", "Varṇa berarti warna sekaligus golongan. Makna golongan surut, warna rupa yang bertahan.", ["berwarna", "pewarna", "warna-warni", "mewarnai"]),
  E("negara", "Sanskerta", "nagara", "organisasi kekuasaan suatu bangsa; kota (makna lama)", "Nagara semula kota/kota raja, lalu meluas menjadi negeri dan negara modern.", ["bernegara", "kenegaraan", "negara bagian", "warga negara"]),
  E("desa", "Sanskerta", "deśa", "kampung; wilayah permukiman", "Deśa berarti tempat/wilayah. Di Indonesia menyempit ke satuan permukiman di bawah kecamatan.", ["pedesaan", "perdesaan", "kepala desa", "desa wisata"]),
  E("guru", "Sanskerta", "guru", "pengajar; orang yang digugu dan ditiru", "Guru berarti berat/terhormat, lalu pembimbing rohani dan pengajar.", ["berguru", "keguruan", "guru besar", "perguruan"]),
  E("siswa", "Sanskerta", "śiṣya", "murid, pelajar", "Śiṣya adalah murid yang belajar pada guru; bentuknya disederhanakan menjadi siswa.", ["kesiswaan", "siswa-siswi", "mahasiswa"]),
  E("pustaka", "Sanskerta", "pustaka", "kitab, buku", "Pustaka berarti kitab/naskah. Hidup di perpustakaan dan kepustakaan.", ["perpustakaan", "kepustakaan", "pustakawan", "daftar pustaka"]),
  E("duka", "Sanskerta", "duḥkha", "kesedihan, nestapa", "Duḥkha adalah penderitaan dalam filsafat India; di Indonesia menjadi duka dan dukacita.", ["berduka", "dukacita", "duka nestapa", "kedukaan"]),
  E("suka", "Sanskerta", "sukha", "senang, gembira; gemar", "Pasangan duḥkha: sukha berarti bahagia. Menjadi suka dan sukacita.", ["menyukai", "kesukaan", "sukacita", "suka rela", "sukarelawan"]),
  E("ilmu", "Arab", "ʿilm", "pengetahuan yang sistematis", "Dari ʿilm (pengetahuan). Serumpun dengan alim dan ulama dari akar yang sama.", ["berilmu", "keilmuan", "ilmuwan", "alim", "ulama"]),
  E("kitab", "Arab", "kitāb", "buku; kitab suci", "Kitāb berarti buku/tulisan. Di Indonesia terutama kitab suci dan kitab kuning.", ["kitab suci", "perkitaban", "kitab undang-undang"]),
  E("kalimat", "Arab", "kalimah", "satuan bahasa yang mengungkapkan pikiran utuh", "Kalimah berarti kata/ucapan. Dalam tata bahasa Indonesia menjadi satuan di atas frasa.", ["kalimat utama", "anak kalimat", "kalimat efektif", "berkalimat"]),
  E("huruf", "Arab", "ḥarf", "tanda bunyi dalam tulisan", "Ḥarf berarti huruf/tepi. Menjadi satuan aksara dalam bahasa Indonesia.", ["berhuruf", "huruf kapital", "huruf miring", "perhurufan"]),
  E("kamus", "Arab", "qāmūs", "buku rujukan kata dan makna", "Qāmūs semula berarti samudra, lalu judul kamus besar Al-Qamus al-Muhith; namanya menjadi nama jenis buku.", ["berkamus", "kamus besar", "perkamusan", "leksikografi"]),
  E("makna", "Arab", "maʿnā", "arti, maksud", "Maʿnā berarti arti yang dimaksud. Pasangan tetap kata dan makna.", ["bermakna", "pemaknaan", "makna kias", "bermakna ganda"]),
  E("waktu", "Arab", "waqt", "saat, masa", "Waqt berarti waktu yang ditentukan. Menggeser sebagian pemakaian masa dan ketika.", ["sewaktu", "tepat waktu", "jangka waktu", "waktu luang"]),
  E("dunia", "Arab", "dunyā", "alam kehidupan sekarang; bumi", "Dunyā berarti kehidupan yang dekat/rendah dibanding akhirat; meluas menjadi dunia seluruhnya.", ["mendunia", "keduniaan", "dunia maya", "sedunia"]),
  E("sabar", "Arab", "ṣabr", "tahan menghadapi cobaan", "Ṣabr berarti menahan diri. Menjadi kata sifat dan nasihat yang sangat lazim.", ["bersabar", "kesabaran", "penyabar", "sabarlah"]),
  E("adil", "Arab", "ʿādil", "tidak berat sebelah", "Dari akar ʿadl (keadilan). Serumpun keadilan dan pengadilan.", ["keadilan", "pengadilan", "mengadili", "peradilan"]),
  E("kertas", "Arab", "qirṭās", "lembaran tipis untuk menulis", "Qirṭās berarti kertas/lembaran. Menggantikan daun lontar sebagai media tulis umum.", ["kertas kerja", "berkertas", "kertas buram"]),
  E("kabar", "Arab", "khabar", "berita, warta", "Khabar berarti berita. Hidup di apa kabar dan mengabarkan.", ["berkabar", "mengabarkan", "kabar berita", "surat kabar"]),
  E("alamat", "Arab", "ʿalāmah", "tanda; petunjuk tempat tinggal", "ʿAlāmah berarti tanda. Maknanya bergeser menjadi petunjuk tempat seseorang dapat ditemukan.", ["beralamat", "alamat rumah", "mengalamatkan"]),
  E("jendela", "Portugis", "janela", "lubang berdaun penutup pada dinding untuk cahaya/udara", "Serapan Portugis masa perdagangan Malaka; bentuk janela disesuaikan menjadi jendela.", ["berjendela", "jendela kaca", "daun jendela"]),
  E("meja", "Portugis", "mesa", "perabot berkaki dengan bidang datar di atasnya", "Mesa berarti meja. Serapan Portugis yang kini terasa asli.", ["meja makan", "meja kerja", "di atas meja"]),
  E("sepatu", "Portugis", "sapato", "alas kaki penutup seluruh kaki", "Sapato menjadi sepatu lewat Melayu.", ["bersepatu", "sepatu roda", "tali sepatu"]),
  E("keju", "Portugis", "queijo", "makanan dari susu yang dikentalkan", "Queijo diserap menjadi keju.", ["keju parut", "berkeju"]),
  E("mentega", "Portugis", "manteiga", "lemak susu untuk memasak dan olesan", "Manteiga menjadi mentega.", ["mentega cair", "bermentega"]),
  E("gereja", "Portugis", "igreja", "rumah ibadah umat Kristen", "Igreja diserap menjadi gereja.", ["bergereja", "gereja katedral"]),
  E("sekolah", "Belanda", "school", "lembaga pendidikan; tempat belajar", "School diserap menjadi sekolah pada masa kolonial; serumpun scholier menjadi sekolahan (ragam cakapan).", ["bersekolah", "persekolahan", "anak sekolah", "sekolah dasar"]),
  E("kantor", "Belanda", "kantoor", "ruang/gedung tempat bekerja urusan administrasi", "Kantoor dari Prancis comptoir; di Indonesia menjadi kantor.", ["berkantor", "perkantoran", "kantor pos"]),
  E("handuk", "Belanda", "handdoek", "kain penyeka badan", "Handdoek (kain tangan) menjadi handuk.", ["berhanduk", "handuk mandi"]),
  E("gratis", "Belanda", "gratis", "cuma-cuma, tanpa bayar", "Gratis dari Latin gratia lewat Belanda; kini sangat lazim di ragam umum.", ["gratisan", "tiket gratis"]),
  E("novel", "Inggris/Belanda", "novel / novelle", "karangan prosa panjang berisi rangkaian peristiwa", "Dari Italia novella (kabar kecil/cerita pendek) lewat Eropa menjadi novel modern.", ["novelis", "novel grafis", "menovelkan"]),
  E("puisi", "Belanda", "poëzie", "karya sastra berlarik dengan irama dan kepadatan bahasa", "Poëzie dari Yunani poiēsis (pembuatan). Menggantikan sebagian wilayah syair dan sajak.", ["berpuisi", "kepuisian", "puisi bebas"]),
  E("drama", "Inggris/Belanda", "drama", "karya sastra untuk dipentaskan; peristiwa menegangkan", "Dari Yunani drâma (perbuatan) lewat bahasa Eropa.", ["berdrama", "dramatis", "drama radio", "mendramatisasi"]),
  E("data", "Inggris/Latin", "data", "keterangan faktual yang dapat diolah", "Data adalah bentuk jamak Latin datum (yang diberikan); kini kata umum teknologi dan riset.", ["mendata", "pendataan", "basis data", "data raya"]),
  E("komputer", "Inggris", "computer", "mesin pengolah data elektronik", "Computer semula orang yang menghitung, lalu mesin hitung elektronik.", ["berkomputer", "mengomputerisasi", "ilmu komputer"]),
  E("kamera", "Inggris/Belanda", "camera", "alat untuk mengambil gambar/foto", "Camera dari Latin camera obscura (ruang gelap).", ["berkamera", "kamera ponsel", "juru kamera"]),
  E("telepon", "Inggris/Belanda", "telephone", "alat komunikasi suara jarak jauh", "Dari Yunani tēle (jauh) + phōnē (suara).", ["menelepon", "bertelepon", "telepon genggam"]),
  E("baca", "Melayu asli", "baca (Melayu-Polinesia)", "melihat dan memahami isi tulisan", "Kata warisan Melayu; keluarga turunannya sangat produktif dengan imbuhan Indonesia.", ["membaca", "dibaca", "bacaan", "pembaca", "terbaca", "membacakan"]),
  E("tulis", "Melayu asli", "tulis (Melayu-Polinesia)", "membuat huruf/angka dengan alat tulis", "Kata warisan Melayu; menjadi poros kosakata kepenulisan.", ["menulis", "ditulis", "tulisan", "penulis", "tertulis", "penulisan"]),
  E("hati", "Melayu asli", "hati (Melayu-Polinesia)", "organ di rongga dada; pusat perasaan", "Makna organ meluas menjadi pusat rasa: sepenuh hati, patah hati.", ["berhati-hati", "sepenuh hati", "patah hati", "hati nurani", "memerhatikan"]),
];

export const ETIMOLOGI_ORIGINS = [...new Set(ETIMOLOGI.map((e) => e.origin))];

export type EtimologiSort = "az" | "keluarga" | "asal";

export function filterEtimologi(
  query: string, origin: string, sort: EtimologiSort,
): EtimologiEntry[] {
  const rows = ETIMOLOGI.filter((e) =>
    (!origin || e.origin === origin) &&
    matches(query, `${e.word} ${e.origin} ${e.rootForm} ${e.meaning} ${e.family.join(" ")}`));
  if (sort === "keluarga") {
    return rows.sort((a, b) => b.family.length - a.family.length || byText(a.word, b.word));
  }
  if (sort === "asal") {
    return rows.sort((a, b) => byText(a.origin, b.origin) || byText(a.word, b.word));
  }
  return rows.sort((a, b) => byText(a.word, b.word));
}

/* ============================================================
 * 2. Contoh Kalimat per Kata / Pola
 * ============================================================ */

export interface ContohEntry {
  /** Kata atau pola yang dicontohkan. */
  head: string;
  category: "Kata" | "Pola Kalimat" | "Kata Penghubung" | "Imbuhan";
  note: string;
  sentences: string[];
}

const C = (
  head: string, category: ContohEntry["category"],
  note: string, sentences: string[],
): ContohEntry => ({ head, category, note, sentences });

export const CONTOH_KALIMAT: ContohEntry[] = [
  C("meskipun", "Kata Penghubung", "Konsesi: mengakui hal berlawanan sebelum pernyataan utama.", ["Meskipun hujan turun deras, ia tetap berangkat ke sekolah.", "Meskipun lelah, penulis itu menyelesaikan bab terakhirnya malam itu juga."]),
  C("sehingga", "Kata Penghubung", "Akibat: hasil dari sebab pada klausa sebelumnya.", ["Ia berlatih menulis setiap hari sehingga kalimatnya makin rapi.", "Jalan itu licin sehingga kami berjalan pelan-pelan."]),
  C("karena", "Kata Penghubung", "Sebab: alasan terjadinya peristiwa.", ["Ia menangis karena kehilangan surat terakhir dari ibunya.", "Kami pulang lebih awal karena langit mulai gelap."]),
  C("tetapi", "Kata Penghubung", "Pertentangan dua hal yang setara.", ["Rumahnya kecil, tetapi halamannya luas dan teduh.", "Ia ingin pergi, tetapi hujan menahannya di beranda."]),
  C("sedangkan", "Kata Penghubung", "Perbandingan dua keadaan yang berbeda.", ["Kakak gemar membaca novel, sedangkan adik lebih suka menggambar.", "Di kota lampu menyala semalam suntuk, sedangkan di desa bintang masih terlihat jelas."]),
  C("agar / supaya", "Kata Penghubung", "Tujuan: maksud dari tindakan.", ["Ia mencatat setiap ide agar tidak lupa saat menulis.", "Bicaralah pelan-pelan supaya adikmu tidak terbangun."]),
  C("ketika", "Kata Penghubung", "Waktu: peristiwa yang bersamaan.", ["Ketika fajar menyingsing, nelayan itu mendorong perahunya ke laut.", "Ketika pintu dibuka, semua mata menoleh kepadanya."]),
  C("sebelum", "Kata Penghubung", "Urutan waktu: lebih dahulu.", ["Sebelum tidur, ia membaca dua halaman buku cerita.", "Selesaikan drafmu sebelum tenggat berakhir."]),
  C("setelah", "Kata Penghubung", "Urutan waktu: sesudah peristiwa lain.", ["Setelah hujan reda, bau tanah naik ke udara.", "Setelah membaca ulang naskahnya, ia menghapus tiga paragraf."]),
  C("bahkan", "Kata Penghubung", "Penegasan: hal yang lebih dari dugaan.", ["Ia membaca semua buku di rak, bahkan yang paling tebal.", "Suasana begitu sunyi, bahkan detak jam terdengar jelas."]),
  C("justru", "Kata Penghubung", "Kebalikan dari dugaan.", ["Ia tidak marah; justru ia tersenyum mendengar kritik itu.", "Kegagalan itu justru membuatnya lebih berani mencoba."]),
  C("ternyata", "Kata", "Hasil penemuan yang tidak diduga.", ["Ternyata surat itu terselip di antara halaman buku tua.", "Ia yang pendiam ternyata pandai bercerita."]),
  C("seandainya", "Pola Kalimat", "Pengandaian yang tidak (belum) terjadi.", ["Seandainya aku punya waktu lebih, novel ini akan selesai bulan ini.", "Seandainya hujan tidak turun, kami sudah sampai di puncak."]),
  C("semakin ... semakin ...", "Pola Kalimat", "Perubahan yang berbanding lurus.", ["Semakin sering ia menulis, semakin lancar kalimatnya.", "Semakin jauh perahu berlayar, semakin kecil pulau itu terlihat."]),
  C("baik ... maupun ...", "Pola Kalimat", "Dua pilihan yang sama-sama termasuk.", ["Baik pembaca lama maupun pembaca baru menyukai bab pembuka itu.", "Ia rajin baik di sekolah maupun di rumah."]),
  C("tidak hanya ... tetapi juga ...", "Pola Kalimat", "Penambahan yang menguatkan.", ["Ia tidak hanya menulis puisi, tetapi juga mengajar anak-anak desa.", "Buku itu tidak hanya indah bahasanya, tetapi juga dalam maknanya."]),
  C("entah ... entah ...", "Pola Kalimat", "Ketidakpastian antara dua kemungkinan.", ["Entah karena lelah entah karena sedih, ia diam sepanjang jalan.", "Entah besok entah lusa, kabar itu pasti datang."]),
  C("jangankan ... , ... pun ...", "Pola Kalimat", "Tingkatan: yang kecil saja tidak, apalagi yang besar.", ["Jangankan berlari, berjalan pun ia sudah tidak sanggup.", "Jangankan satu bab, satu halaman pun belum ia tulis hari ini."]),
  C("meN- ... -kan", "Imbuhan", "Melakukan tindakan untuk orang lain / menyebabkan.", ["Ia membacakan dongeng untuk adiknya sebelum tidur.", "Guru itu menjelaskan pelajaran dengan sabar."]),
  C("di- ... -kan", "Imbuhan", "Pasif: subjek dikenai tindakan.", ["Surat itu dituliskan dengan tinta biru di kertas buram.", "Cerita itu dibacakan di depan kelas."]),
  C("ber- ... -an", "Imbuhan", "Saling atau banyak pelaku melakukan hal yang sama.", ["Anak-anak berlarian di halaman sekolah.", "Mereka berbalasan surat selama bertahun-tahun."]),
  C("ke- ... -an", "Imbuhan", "Keadaan atau hal yang berkaitan dengan kata dasar.", ["Kehangatan keluarga itu terasa dalam setiap suratnya.", "Ia dilanda kesedihan setelah membaca kabar itu."]),
  C("peN- ... -an", "Imbuhan", "Proses atau cara melakukan tindakan.", ["Penulisan novel itu memakan waktu tiga tahun.", "Pembacaan puisi itu mengharukan penonton."]),
  C("ter- (paling / tidak sengaja)", "Imbuhan", "Superlatif atau kejadian tak disengaja, tergantung konteks.", ["Buku itu adalah karya terbaiknya.", "Ia tertidur di kursi sambil memegang buku."]),
  C("se- ... -nya", "Imbuhan", "Sebatas kemampuan / sesungguhnya.", ["Ia menulis sebaik-baiknya dengan waktu yang ada.", "Sebenarnya ia sudah tahu jawabannya sejak awal."]),
  C("rindu", "Kata", "Rasa ingin bertemu yang jauh; lazim dengan pada/kepada.", ["Rindu pada kampung halaman membuat matanya berkaca-kaca.", "Ia menahan rindu bertahun-tahun di negeri orang."]),
  C("senja", "Kata", "Waktu menjelang matahari terbenam; kuat untuk suasana.", ["Senja turun perlahan di tepi danau yang tenang.", "Di bawah langit senja, mereka berjanji untuk bertemu lagi."]),
  C("hening", "Kata", "Sunyi tanpa suara; lebih puitis daripada sepi.", ["Hening malam pecah oleh suara jangkrik di kejauhan.", "Ruang baca itu hening, hanya terdengar bunyi halaman dibalik."]),
  C("menatap", "Kata", "Melihat dengan sungguh-sungguh dan lama.", ["Ia menatap laut seolah menunggu seseorang pulang.", "Anak itu menatap bintang pertama yang muncul di timur."]),
  C("perlahan", "Kata", "Pelan-pelan, tidak tergesa.", ["Perahu itu bergerak perlahan meninggalkan dermaga.", "Ia membuka surat itu perlahan, takut merobek isinya."]),
  C("tiba-tiba", "Kata", "Mendadak, tanpa diduga; hemat pakai agar tetap mengejutkan.", ["Tiba-tiba lampu padam dan ruangan menjadi gelap gulita.", "Tiba-tiba ia teringat janji lama yang belum ditepati."]),
  C("akhirnya", "Kata", "Penutup rangkaian peristiwa; sesudah menunggu lama.", ["Akhirnya, setelah tiga tahun, novel itu terbit juga.", "Akhirnya hujan berhenti dan anak-anak keluar bermain."]),
  C("seolah-olah", "Kata", "Seakan-akan; untuk perbandingan yang tidak nyata.", ["Ia tersenyum seolah-olah tidak terjadi apa-apa.", "Angin berbisik seolah-olah menyampaikan pesan dari jauh."]),
  C("barangkali", "Kata", "Mungkin; dugaan yang belum pasti, ragam tulis.", ["Barangkali ia sudah pulang sebelum kita tiba.", "Barangkali inilah bab terbaik yang pernah ia tulis."]),
  C("hendaknya", "Kata", "Sebaiknya; anjuran ragam baku/formal.", ["Hendaknya penulis membaca ulang naskahnya sebelum diterbitkan.", "Hendaknya kita menjaga bahasa yang baik dan benar."]),
  C("merupakan", "Kata", "Kopula formal: adalah; hindari berlebihan.", ["Membaca merupakan jendela untuk melihat dunia.", "Surat itu merupakan bukti terakhir yang tersisa."]),
];

export const CONTOH_CATEGORIES = [...new Set(CONTOH_KALIMAT.map((c) => c.category))];

export function filterContoh(
  query: string, category: string, sort: "az" | "kategori",
): ContohEntry[] {
  const rows = CONTOH_KALIMAT.filter((c) =>
    (!category || c.category === category) &&
    matches(query, `${c.head} ${c.category} ${c.note} ${c.sentences.join(" ")}`));
  if (sort === "kategori") {
    return rows.sort((a, b) => byText(a.category, b.category) || byText(a.head, b.head));
  }
  return rows.sort((a, b) => byText(a.head, b.head));
}

/* ============================================================
 * 3. Kolokasi & Frekuensi (subset korpus lokal)
 * ============================================================ */

export interface KolokasiEntry {
  phrase: string;
  type: "Kata Kerja + Objek" | "Sifat + Nomina" | "Nomina + Sifat" | "Frasa Tetap";
  meaning: string;
  /** Padanan yang kurang lazim, untuk dihindari. */
  avoid: string;
  examples: string[];
}

const K = (
  phrase: string, type: KolokasiEntry["type"],
  meaning: string, avoid: string, examples: string[],
): KolokasiEntry => ({ phrase, type, meaning, avoid, examples });

export const KOLOKASI: KolokasiEntry[] = [
  K("mengambil keputusan", "Kata Kerja + Objek", "menetapkan pilihan setelah mempertimbangkan", "membuat keputusan (pengaruh Inggris, kurang baku)", ["Ia mengambil keputusan untuk pulang ke kampung halaman.", "Mengambil keputusan besar butuh keberanian dan waktu."]),
  K("membuat janji", "Kata Kerja + Objek", "berjanji kepada seseorang", "mengambil janji", ["Ia membuat janji untuk menulis setiap pagi.", "Jangan membuat janji yang tidak sanggup kautepati."]),
  K("menepati janji", "Kata Kerja + Objek", "memenuhi janji yang dibuat", "menjalankan janji", ["Ia selalu menepati janji, sekecil apa pun itu.", "Menepati janji adalah tanda orang yang dapat dipercaya."]),
  K("mengajukan pertanyaan", "Kata Kerja + Objek", "bertanya secara resmi/tertulis", "membuat pertanyaan", ["Pembaca mengajukan pertanyaan tentang akhir cerita itu.", "Ia mengajukan pertanyaan yang membuat ruangan terdiam."]),
  K("memberi perhatian", "Kata Kerja + Objek", "memedulikan, memperhatikan", "membuat perhatian", ["Guru itu memberi perhatian besar pada murid yang pendiam.", "Memberi perhatian tidak selalu berarti memberi barang."]),
  K("menarik perhatian", "Kata Kerja + Objek", "membuat orang memperhatikan", "mengambil perhatian", ["Sampul buku itu menarik perhatian pengunjung toko.", "Kalimat pembuka yang kuat menarik perhatian pembaca."]),
  K("mengalami kesulitan", "Kata Kerja + Objek", "menghadapi keadaan sulit", "mendapat kesulitan (kurang lazim)", ["Penulis pemula sering mengalami kesulitan membuka cerita.", "Keluarga itu mengalami kesulitan setelah panen gagal."]),
  K("mencapai tujuan", "Kata Kerja + Objek", "sampai pada sasaran yang dituju", "mendapatkan tujuan", ["Ia berlatih bertahun-tahun untuk mencapai tujuan itu.", "Mencapai tujuan tanpa jalan pintas memang melelahkan."]),
  K("menjalin hubungan", "Kata Kerja + Objek", "membangun hubungan antarorang", "membuat hubungan (kurang baku untuk relasi)", ["Surat-menyurat menjalin hubungan dua sahabat yang berjauhan.", "Ia pandai menjalin hubungan dengan pembacanya."]),
  K("memegang peranan", "Kata Kerja + Objek", "berperan penting dalam sesuatu", "memainkan peranan (boleh, tetapi memegang lebih baku)", ["Tokoh ibu memegang peranan penting dalam novel itu.", "Bahasa memegang peranan besar dalam menjaga ingatan bangsa."]),
  K("menimbulkan masalah", "Kata Kerja + Objek", "menyebabkan masalah muncul", "membuat masalah (ragam cakapan)", ["Kesalahpahaman kecil dapat menimbulkan masalah besar.", "Judul yang menipu menimbulkan masalah bagi pembaca."]),
  K("mengadakan pertemuan", "Kata Kerja + Objek", "menyelenggarakan pertemuan", "membuat pertemuan", ["Komunitas itu mengadakan pertemuan setiap akhir bulan.", "Mereka mengadakan pertemuan di balai desa."]),
  K("melakukan penelitian", "Kata Kerja + Objek", "meneliti secara sistematis", "membuat penelitian", ["Ia melakukan penelitian tentang bahasa daerah selama dua tahun.", "Melakukan penelitian butuh kesabaran dan catatan rapi."]),
  K("menyampaikan pendapat", "Kata Kerja + Objek", "mengemukakan pandangan", "memberi pendapat (boleh, menyampaikan lebih formal)", ["Setiap peserta diberi waktu menyampaikan pendapat.", "Ia menyampaikan pendapat dengan tenang dan jelas."]),
  K("hujan deras", "Nomina + Sifat", "hujan yang lebat", "hujan keras (pengaruh bahasa daerah)", ["Hujan deras mengguyur desa sejak sore.", "Di tengah hujan deras, ia tetap menunggu di dermaga."]),
  K("angin kencang", "Nomina + Sifat", "angin yang bertiup kuat", "angin keras", ["Angin kencang merobohkan pohon di tepi jalan.", "Perahu kecil itu bergoyang diterpa angin kencang."]),
  K("suara merdu", "Nomina + Sifat", "suara yang enak didengar", "suara indah (boleh, merdu khusus suara)", ["Suara merdu penyanyi itu memenuhi ruangan.", "Ia membaca puisi dengan suara merdu."]),
  K("tidur nyenyak", "Frasa Tetap", "tidur pulas tanpa gangguan", "tidur enak (ragam cakapan)", ["Bayi itu tidur nyenyak dalam pelukan ibunya.", "Setelah bekerja seharian, ia tidur nyenyak."]),
  K("kerja keras", "Frasa Tetap", "bekerja dengan sungguh-sungguh", "kerja kuat", ["Kerja keras bertahun-tahun akhirnya membuahkan hasil.", "Tidak ada jalan pintas selain kerja keras dan doa."]),
  K("jalan pintas", "Nomina + Sifat", "cara tercepat, sering menghindari proses", "jalan pendek (arti harfiah berbeda)", ["Ia menolak jalan pintas dan memilih berproses.", "Jalan pintas menuju sukses sering berujung buntu."]),
  K("hati-hati", "Frasa Tetap", "waspada, cermat", "hati hati tanpa tanda hubung pada kata ulang", ["Berhati-hatilah saat menyeberang jalan yang ramai.", "Ia menulis dengan hati-hati agar tidak ada yang tersinggung."]),
  K("penuh perhatian", "Sifat + Nomina", "dengan perhatian yang besar", "penuh dengan perhatian (berlebihan)", ["Ia mendengarkan cerita itu dengan penuh perhatian.", "Guru memeriksa karangan muridnya dengan penuh perhatian."]),
  K("penuh semangat", "Sifat + Nomina", "bersemangat besar", "penuh dengan semangat", ["Anak-anak berangkat sekolah dengan penuh semangat.", "Ia membuka bab baru dengan penuh semangat."]),
  K("berat hati", "Frasa Tetap", "enggan, tidak rela", "susah hati (arti berbeda: sedih)", ["Ia berat hati meninggalkan rumah masa kecilnya.", "Dengan berat hati, ia menolak tawaran itu."]),
  K("lapang dada", "Frasa Tetap", "sabar dan ikhlas menerima", "lebar dada (arti harfiah)", ["Ia menerima kritik dengan lapang dada.", "Lapang dada membuat kekalahan lebih mudah diterima."]),
  K("besar hati", "Frasa Tetap", "bangga; juga berani/lega tergantung konteks", "hati besar", ["Ia besar hati melihat anaknya berhasil.", "Jangan berkecil hati, tetaplah besar hati menghadapi ujian."]),
  K("kecil hati", "Frasa Tetap", "kurang berani, minder", "hati kecil", ["Ia kecil hati karena karyanya belum diterbitkan.", "Jangan kecil hati hanya karena satu penolakan."]),
  K("keras kepala", "Frasa Tetap", "sulit dinasihati, teguh pada pendirian", "kepala keras (arti harfiah)", ["Tokoh itu keras kepala dan tidak mau mendengar nasihat.", "Keras kepala kadang menyelamatkan, kadang mencelakakan."]),
  K("ringan tangan", "Frasa Tetap", "suka menolong; juga mudah memukul (konteks menentukan)", "tangan ringan", ["Tetangga kami ringan tangan membantu siapa pun.", "Ia dikenal ringan tangan, rajin menolong tanpa diminta."]),
  K("panjang tangan", "Frasa Tetap", "suka mencuri", "tangan panjang", ["Ia dipecat karena ketahuan panjang tangan.", "Panjang tangan merusak kepercayaan sekampung."]),
  K("buah bibir", "Frasa Tetap", "bahan pembicaraan orang banyak", "buah mulut", ["Kemenangannya menjadi buah bibir di seluruh sekolah.", "Novel barunya menjadi buah bibir para pembaca."]),
  K("naik daun", "Frasa Tetap", "sedang terkenal/digemari", "naik pohon (arti harfiah)", ["Penulis muda itu sedang naik daun.", "Lagu lama itu kembali naik daun di kalangan anak muda."]),
];

export const KOLOKASI_TYPES = [...new Set(KOLOKASI.map((k) => k.type))];

export interface KolokasiFreq extends KolokasiEntry {
  /** Kemunculan frasa di subset korpus lokal file ini. */
  count: number;
  /** Relatif terhadap frasa tersering di subset, 0-100. */
  relative: number;
}

/** Subset korpus lokal: semua kalimat contoh + cuplikan + kutipan. */
export function localCorpusSentences(): string[] {
  return [
    ...CONTOH_KALIMAT.flatMap((c) => c.sentences),
    ...KOLOKASI.flatMap((k) => k.examples),
    ...KLASIK.flatMap((w) => [w.excerpt, ...w.lines]),
    ...KUTIPAN.map((q) => q.text),
  ];
}

export function kolokasiFrequency(): KolokasiFreq[] {
  const corpus = normalizeText(localCorpusSentences().join(" \n "));
  const rows = KOLOKASI.map((k) => {
    const needle = normalizeText(k.phrase);
    const count = corpus.split(needle).length - 1;
    return { ...k, count, relative: 0 };
  });
  const max = Math.max(1, ...rows.map((r) => r.count));
  for (const r of rows) r.relative = Math.round((r.count / max) * 100);
  return rows;
}

export function filterKolokasi(
  query: string, type: string, sort: "frekuensi" | "az",
): KolokasiFreq[] {
  const rows = kolokasiFrequency().filter((k) =>
    (!type || k.type === type) &&
    matches(query, `${k.phrase} ${k.type} ${k.meaning} ${k.examples.join(" ")}`));
  if (sort === "az") return rows.sort((a, b) => byText(a.phrase, b.phrase));
  return rows.sort((a, b) => b.count - a.count || byText(a.phrase, b.phrase));
}

const STOPWORDS = new Set([
  "yang", "dan", "di", "ke", "dari", "itu", "ini", "ia", "aku", "tidak",
  "ada", "dengan", "untuk", "pada", "adalah", "akan", "juga", "atau",
  "karena", "tetapi", "sudah", "belum", "dalam", "oleh", "sebagai",
  "seperti", "ketika", "setelah", "sebelum", "lebih", "sangat", "hanya",
  "para", "nya", "ku", "mu", "kami", "kita", "mereka", "dia", "engkau",
  "kau", "pun", "lah", "kah", "telah", "dapat", "bisa", "harus", "agar",
  "supaya", "jika", "kalau", "maka", "lalu", "kemudian", "saat", "atas",
  "antara", "tentang", "tanpa", "hingga", "sampai", "seorang", "sebuah",
  "orang", "satu", "dua", "the", "and", "of", "to", "a", "in", "is",
  "it", "i", "that", "was", "for", "on", "are", "with", "his", "they",
  "be", "at", "one", "have", "this", "from", "or", "had", "by", "word",
  "but", "what", "some", "we", "can", "out", "other", "were", "all",
  "there", "when", "up", "use", "your", "how", "said", "an", "each",
  "she", "he", "her", "him", "them", "then", "than", "into", "so",
]);

export function tokenizeWords(text: string): string[] {
  return normalizeText(text).match(/[a-zà-ÿ']+/g) ?? [];
}

export interface WordFreq { word: string; count: number; relative: number }

export function wordFrequency(limit = 24): WordFreq[] {
  const counts = new Map<string, number>();
  for (const sentence of localCorpusSentences()) {
    for (const word of tokenizeWords(sentence)) {
      if (word.length < 3 || STOPWORDS.has(word)) continue;
      counts.set(word, (counts.get(word) ?? 0) + 1);
    }
  }
  const rows = [...counts.entries()]
    .map(([word, count]) => ({ word, count, relative: 0 }))
    .sort((a, b) => b.count - a.count || byText(a.word, b.word))
    .slice(0, limit);
  const max = Math.max(1, rows[0]?.count ?? 1);
  for (const r of rows) r.relative = Math.round((r.count / max) * 100);
  return rows;
}

/* ============================================================
 * 4+5. Perpustakaan Sastra Klasik + Konkordansi
 * Cuplikan pendek karya domain publik saja. deathYear dipakai
 * cek life+70: semua <= 1954 atau anonim/tradisional lama.
 * ============================================================ */

export interface KlasikWork {
  id: string;
  title: string;
  author: string;
  /** Tahun wafat penulis; null = anonim/tradisional lama. */
  deathYear: number | null;
  year: string;
  language: string;
  genre: "Puisi" | "Prosa" | "Hikayat & Syair" | "Drama" | "Surat & Esai";
  synopsis: string;
  /** Cuplikan pendek untuk dibaca di popup. */
  excerpt: string;
  /** Baris tambahan pendek untuk konkordansi. */
  lines: string[];
  attribution: string;
}

const W = (w: KlasikWork): KlasikWork => w;
const PD = "Domain publik (penulis wafat lebih dari 70 tahun lalu). Cuplikan pendek, ejaan disesuaikan.";
const PD_ANON = "Domain publik (karya anonim/tradisional lama). Cuplikan pendek, ejaan disesuaikan.";

export const KLASIK: KlasikWork[] = [
  W({ id: "gurindam-dua-belas", title: "Gurindam Dua Belas", author: "Raja Ali Haji", deathYear: 1873, year: "1847", language: "Melayu", genre: "Hikayat & Syair", synopsis: "Dua belas pasal gurindam nasihat tentang agama, budi, dan pemerintahan; puncak sastra Melayu abad ke-19.", excerpt: "Barang siapa tiada memegang agama, sekali-kali tiada boleh dibilangkan nama. Barang siapa mengenal yang empat, maka ia itulah orang yang ma'rifat.", lines: ["Barang siapa mengenal Allah, suruh dan tegahnya tiada ia menyalah.", "Apabila banyak berkata-kata, di situlah jalan masuk dusta.", "Jika hendak mengenal orang berbangsa, lihat kepada budi dan bahasa."], attribution: `Raja Ali Haji, Gurindam Dua Belas (1847). ${PD}` }),
  W({ id: "hikayat-abdullah", title: "Hikayat Abdullah", author: "Abdullah bin Abdul Kadir Munsyi", deathYear: 1854, year: "1849", language: "Melayu", genre: "Hikayat & Syair", synopsis: "Autobiografi dan catatan zaman peralihan Melayu ke era cetak dan kolonial; prosa Melayu modern awal.", excerpt: "Maka adalah aku ini seorang yang lemah dan dhaif, tiada berilmu dan tiada berharta, hanya Allah jua yang mengetahui akan hal ihwalku.", lines: ["Bahasa Melayu itu bahasa yang halus dan lembut bunyinya.", "Orang yang rajin belajar niscaya bertambah akalnya."], attribution: `Abdullah bin Abdul Kadir Munsyi, Hikayat Abdullah (1849). ${PD}` }),
  W({ id: "syair-perahu", title: "Syair Perahu", author: "Hamzah Fansuri", deathYear: 1590, year: "abad ke-16", language: "Melayu", genre: "Hikayat & Syair", synopsis: "Syair sufi: hidup diumpamakan perahu berlayar menuju Tuhan; pelopor syair Melayu.", excerpt: "Inilah gerangan suatu madah, mengarangkan syair terlalu indah, membetuli jalan tempat berpindah, di sanalah iktikad diperbetuli sudah.", lines: ["Wahai muda kenali dirimu, ialah perahu tamsil tubuhmu.", "Perahu itu jangan kau karamkan, ke laut dalam jangan kau bawa."], attribution: `Hamzah Fansuri, Syair Perahu (abad ke-16). ${PD}` }),
  W({ id: "hikayat-hang-tuah", title: "Hikayat Hang Tuah", author: "Anonim", deathYear: null, year: "abad ke-17–18", language: "Melayu", genre: "Hikayat & Syair", synopsis: "Epos kepahlawanan Hang Tuah, laksamana Melaka, dan kesetiaannya kepada raja.", excerpt: "Maka Hang Tuah pun menyembah seraya berkata: Daulat tuanku, patik junjung titah perintah tuanku, tiada patik lalui barang sehelai rambut jua pun.", lines: ["Takkan Melayu hilang di bumi.", "Maka Laksamana pun berlayarlah mengarungi laut yang luas."], attribution: `Hikayat Hang Tuah (anonim, abad ke-17–18). ${PD_ANON}` }),
  W({ id: "sejarah-melayu", title: "Sejarah Melayu (Sulalatus Salatin)", author: "Tun Sri Lanang", deathYear: 1656, year: "1612", language: "Melayu", genre: "Hikayat & Syair", synopsis: "Silsilah dan sejarah raja-raja Melayu dari Palembang sampai Melaka; sumber utama historiografi Melayu.", excerpt: "Bahawa hamba dengar ada hikayat Melayu dibawa oleh orang dari Goa; barang kita perbaiki kiranya dengan istiadatnya, supaya diketahui oleh segala anak cucu kita yang kemudian daripada kita.", lines: ["Maka raja pun bertitah kepada segala menteri dan hulubalang.", "Adalah negeri Melaka itu terlalu ramai dan makmur."], attribution: `Tun Sri Lanang, Sejarah Melayu (1612). ${PD}` }),
  W({ id: "pantun-melayu-klasik", title: "Pantun Melayu Klasik", author: "Anonim (tradisi lisan)", deathYear: null, year: "tradisional", language: "Melayu", genre: "Puisi", synopsis: "Pantun empat larik a-b-a-b: sampiran dan isi, warisan lisan Melayu yang hidup sampai sekarang.", excerpt: "Berakit-rakit ke hulu, berenang-renang ke tepian. Bersakit-sakit dahulu, bersenang-senang kemudian.", lines: ["Kalau ada jarum yang patah, jangan disimpan di dalam peti. Kalau ada kata yang salah, jangan disimpan di dalam hati.", "Pisang emas dibawa berlayar, masak sebiji di atas peti. Hutang emas dapat dibayar, hutang budi dibawa mati."], attribution: `Pantun Melayu tradisional (anonim). ${PD_ANON}` }),
  W({ id: "aku-chairil", title: "Aku", author: "Chairil Anwar", deathYear: 1949, year: "1943", language: "Indonesia", genre: "Puisi", synopsis: "Puisi ikonik Angkatan '45 tentang tekad hidup bebas sampai akhir.", excerpt: "Kalau sampai waktuku, ku mau tak seorang kan merayu, tidak juga kau. Tak perlu sedu sedan itu. Aku ini binatang jalang, dari kumpulannya terbuang.", lines: ["Biar peluru menembus kulitku, aku tetap meradang menerjang.", "Luka dan bisa kubawa berlari, berlari hingga hilang pedih peri.", "Dan aku akan lebih tidak peduli, aku mau hidup seribu tahun lagi."], attribution: `Chairil Anwar, Aku (1943). ${PD}` }),
  W({ id: "nyanyi-sunyi", title: "Nyanyi Sunyi", author: "Amir Hamzah", deathYear: 1946, year: "1937", language: "Indonesia", genre: "Puisi", synopsis: "Kumpulan puisi religius-liris Pujangga Baru tentang rindu kepada Tuhan.", excerpt: "Kaulah kandil kemerlap, pelita jendela di malam gelap, melambai pulang perlahan, sabar, setia selalu.", lines: ["Dalam sunyi aku bernyanyi, lagu rindu yang tak bertepi.", "Tuhan, di mana Engkau bersembunyi, dalam hati yang sepi ini."], attribution: `Amir Hamzah, Nyanyi Sunyi (1937). ${PD}` }),
  W({ id: "habis-gelap", title: "Habis Gelap Terbitlah Terang (surat-surat)", author: "R.A. Kartini", deathYear: 1904, year: "1911 (terbit)", language: "Belanda (terjemahan bebas cuplikan)", genre: "Surat & Esai", synopsis: "Surat-surat Kartini tentang pendidikan perempuan dan kemajuan bangsanya; judulnya menjadi semboyan.", excerpt: "Habis gelap terbitlah terang. Tahukah engkau semboyanku? Aku mau! Dua patah kata yang ringkas itu sudah beberapa kali mendukung dan membawa aku melintasi gunung keberatan dan kesusahan.", lines: ["Kami di sini memohon diusahakan pengajaran dan pendidikan anak-anak perempuan.", "Bukan laki-laki yang hendak kami lawan, melainkan pendapat kolot dan adat usang."], attribution: `R.A. Kartini, surat-surat (terbit 1911), cuplikan terjemahan bebas AKSPEN. ${PD}` }),
  W({ id: "pride-and-prejudice", title: "Pride and Prejudice", author: "Jane Austen", deathYear: 1817, year: "1813", language: "Inggris", genre: "Prosa", synopsis: "Novel satire tentang cinta, kelas, dan prasangka di Inggris awal abad ke-19; pembukanya paling terkenal dalam sastra Inggris.", excerpt: "It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.", lines: ["I declare after all there is no enjoyment like reading.", "Vanity is a weakness indeed. But pride, where there is a real superiority of mind, pride will be always under good regulation."], attribution: `Jane Austen, Pride and Prejudice (1813). ${PD}` }),
  W({ id: "tale-of-two-cities", title: "A Tale of Two Cities", author: "Charles Dickens", deathYear: 1870, year: "1859", language: "Inggris", genre: "Prosa", synopsis: "London dan Paris menjelang Revolusi Prancis; pengorbanan dan kebangkitan.", excerpt: "It was the best of times, it was the worst of times, it was the age of wisdom, it was the age of foolishness.", lines: ["It is a far, far better thing that I do, than I have ever done.", "A wonderful fact to reflect upon, that every human creature is constituted to be that profound secret and mystery to every other."], attribution: `Charles Dickens, A Tale of Two Cities (1859). ${PD}` }),
  W({ id: "moby-dick", title: "Moby-Dick", author: "Herman Melville", deathYear: 1891, year: "1851", language: "Inggris", genre: "Prosa", synopsis: "Perburuan paus putih raksasa oleh Kapten Ahab; obsesi dan takdir di laut.", excerpt: "Call me Ishmael. Some years ago, never mind how long precisely, having little or no money in my purse, and nothing particular to interest me on shore, I thought I would sail about a little and see the watery part of the world.", lines: ["It is not down on any map; true places never are.", "I cherish the greatest respect towards everybody's religious obligations, never mind how comical."], attribution: `Herman Melville, Moby-Dick (1851). ${PD}` }),
  W({ id: "alice-wonderland", title: "Alice's Adventures in Wonderland", author: "Lewis Carroll", deathYear: 1898, year: "1865", language: "Inggris", genre: "Prosa", synopsis: "Alice jatuh ke lubang kelinci menuju dunia absurd yang bermain-main dengan logika dan bahasa.", excerpt: "Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do.", lines: ["Curiouser and curiouser, cried Alice.", "We're all mad here. I'm mad. You're mad."], attribution: `Lewis Carroll, Alice's Adventures in Wonderland (1865). ${PD}` }),
  W({ id: "sherlock-holmes", title: "A Scandal in Bohemia (Sherlock Holmes)", author: "Arthur Conan Doyle", deathYear: 1930, year: "1891", language: "Inggris", genre: "Prosa", synopsis: "Holmes menghadapi Irene Adler, satu-satunya perempuan yang mengalahkannya dalam kecerdikan.", excerpt: "To Sherlock Holmes she is always the woman. I have seldom heard him mention her under any other name.", lines: ["You see, but you do not observe. The distinction is clear.", "Data, data, data! I can't make bricks without clay."], attribution: `Arthur Conan Doyle, A Scandal in Bohemia (1891). ${PD}` }),
  W({ id: "great-gatsby", title: "The Great Gatsby", author: "F. Scott Fitzgerald", deathYear: 1940, year: "1925", language: "Inggris", genre: "Prosa", synopsis: "Kemewahan, cinta lama, dan mimpi Amerika pada era jazz.", excerpt: "In my younger and more vulnerable years my father gave me some advice that I've been turning over in my mind ever since.", lines: ["So we beat on, boats against the current, borne back ceaselessly into the past.", "I hope she'll be a fool, that's the best thing a girl can be in this world, a beautiful little fool."], attribution: `F. Scott Fitzgerald, The Great Gatsby (1925). ${PD}` }),
  W({ id: "hamlet", title: "Hamlet", author: "William Shakespeare", deathYear: 1616, year: "1603", language: "Inggris", genre: "Drama", synopsis: "Pangeran Denmark bergulat antara balas dendam, keraguan, dan kegilaan.", excerpt: "To be, or not to be, that is the question: whether 'tis nobler in the mind to suffer the slings and arrows of outrageous fortune, or to take arms against a sea of troubles.", lines: ["This above all: to thine own self be true.", "Brevity is the soul of wit.", "Something is rotten in the state of Denmark."], attribution: `William Shakespeare, Hamlet (1603). ${PD}` }),
  W({ id: "the-prophet", title: "The Prophet", author: "Kahlil Gibran", deathYear: 1931, year: "1923", language: "Inggris", genre: "Puisi", synopsis: "Sang Nabi menjawab pertanyaan warga kota tentang cinta, kerja, anak, dan hidup.", excerpt: "Your children are not your children. They are the sons and daughters of Life's longing for itself. They come through you but not from you.", lines: ["Work is love made visible.", "You talk when you cease to be at peace with your thoughts."], attribution: `Kahlil Gibran, The Prophet (1923). ${PD}` }),
  W({ id: "gitanjali", title: "Gitanjali", author: "Rabindranath Tagore", deathYear: 1941, year: "1910", language: "Bengali/Inggris", genre: "Puisi", synopsis: "Nyanyian persembahan: puisi doa tentang Tuhan, alam, dan manusia; Nobel Sastra 1913.", excerpt: "Thou hast made me endless, such is thy pleasure. This frail vessel thou emptiest again and again, and fillest it ever with fresh life.", lines: ["Where the mind is without fear and the head is held high.", "Let my life lightly dance on the edges of time like dew on the tip of a leaf."], attribution: `Rabindranath Tagore, Gitanjali (1910). ${PD}` }),
  W({ id: "masnavi-rumi", title: "Masnavi (cuplikan terjemahan bebas)", author: "Jalaluddin Rumi", deathYear: 1273, year: "abad ke-13", language: "Persia (terjemahan bebas)", genre: "Puisi", synopsis: "Epos sufi enam jilid tentang perjalanan jiwa menuju Tuhan, penuh kisah dan perumpamaan.", excerpt: "Dengarkan seruling bambu itu, bagaimana ia mengisahkan perpisahan: sejak aku dicabut dari rumpun buluh, ratapku membuat lelaki dan perempuan menangis.", lines: ["Luka adalah tempat cahaya masuk ke dalam dirimu.", "Kemarin aku pandai, maka kuingin mengubah dunia. Hari ini aku bijak, maka kuubah diriku sendiri."], attribution: `Jalaluddin Rumi, Masnavi (abad ke-13), terjemahan bebas AKSPEN. ${PD}` }),
  W({ id: "don-quixote", title: "Don Quixote", author: "Miguel de Cervantes", deathYear: 1616, year: "1605", language: "Spanyol (terjemahan bebas cuplikan)", genre: "Prosa", synopsis: "Bangsawan tua yang kebanyakan membaca kisah ksatria lalu mengembara melawan kincir angin.", excerpt: "Di sebuah desa di La Mancha, yang namanya tak ingin kuingat, hiduplah seorang bangsawan tua dengan tombak, perisai, kuda kurus, dan anjing pemburu.", lines: ["Kebebasan, Sancho, adalah salah satu karunia paling berharga dari langit.", "Bukti puding ada pada rasanya."], attribution: `Miguel de Cervantes, Don Quixote (1605), terjemahan bebas AKSPEN. ${PD}` }),
  W({ id: "les-miserables", title: "Les Misérables (cuplikan terjemahan bebas)", author: "Victor Hugo", deathYear: 1885, year: "1862", language: "Prancis (terjemahan bebas)", genre: "Prosa", synopsis: "Jean Valjean, mantan narapidana, menebus hidupnya di tengah kemiskinan dan revolusi Paris.", excerpt: "Selama masih ada kebodohan dan kemiskinan di bumi, buku-buku semacam ini tidak akan sia-sia.", lines: ["Mencintai orang lain adalah melihat wajah Tuhan.", "Tidak ada yang lebih kuat daripada gagasan yang waktunya telah tiba."], attribution: `Victor Hugo, Les Misérables (1862), terjemahan bebas AKSPEN. ${PD}` }),
  W({ id: "crime-and-punishment", title: "Crime and Punishment (cuplikan terjemahan bebas)", author: "Fyodor Dostoevsky", deathYear: 1881, year: "1866", language: "Rusia (terjemahan bebas)", genre: "Prosa", synopsis: "Raskolnikov membunuh demi teori, lalu dihantui rasa bersalah dan penebusan.", excerpt: "Mengambil langkah baru, mengucapkan kata baru, itulah yang paling ditakuti orang.", lines: ["Rasa sakit dan penderitaan selalu tak terelakkan bagi kesadaran yang luas dan hati yang dalam.", "Manusia adalah misteri; ia harus dipecahkan."], attribution: `Fyodor Dostoevsky, Crime and Punishment (1866), terjemahan bebas AKSPEN. ${PD}` }),
  W({ id: "meditations", title: "Meditations (cuplikan terjemahan bebas)", author: "Marcus Aurelius", deathYear: 180, year: "abad ke-2", language: "Yunani (terjemahan bebas)", genre: "Surat & Esai", synopsis: "Catatan harian kaisar filsuf Stoik tentang kendali diri dan kefanaan.", excerpt: "Engkau punya kuasa atas pikiranmu, bukan atas peristiwa di luar. Sadari ini, dan engkau akan menemukan kekuatan.", lines: ["Hidup kita adalah apa yang dipikirkan pikiran kita.", "Penghalang bagi tindakan memajukan tindakan. Yang merintangi jalan menjadi jalan."], attribution: `Marcus Aurelius, Meditations (abad ke-2), terjemahan bebas AKSPEN. ${PD}` }),
  W({ id: "art-of-war", title: "The Art of War (cuplikan terjemahan bebas)", author: "Sun Tzu", deathYear: null, year: "abad ke-5 SM", language: "Tionghoa kuno (terjemahan bebas)", genre: "Surat & Esai", synopsis: "Risalah strategi perang tertua yang masih dibaca; intinya menang tanpa bertempur.", excerpt: "Kenali musuh dan kenali dirimu; dalam seratus pertempuran engkau tak akan pernah terancam bahaya.", lines: ["Seluruh seni perang bertumpu pada tipu muslihat.", "Kemenangan tertinggi adalah menaklukkan musuh tanpa bertempur."], attribution: `Sun Tzu, The Art of War (abad ke-5 SM), terjemahan bebas AKSPEN. ${PD_ANON}` }),
];

export const KLASIK_GENRES = [...new Set(KLASIK.map((w) => w.genre))];
export const KLASIK_LANGUAGES = [...new Set(KLASIK.map((w) => w.language))];
export const KLASIK_AUTHORS = [...new Set(KLASIK.map((w) => w.author))].sort(byText);

export function filterKlasik(
  query: string, genre: string, sort: "az" | "penulis" | "tahun",
): KlasikWork[] {
  const rows = KLASIK.filter((w) =>
    (!genre || w.genre === genre) &&
    matches(query, `${w.title} ${w.author} ${w.language} ${w.genre} ${w.synopsis} ${w.excerpt}`));
  if (sort === "penulis") {
    return rows.sort((a, b) => byText(a.author, b.author) || byText(a.title, b.title));
  }
  if (sort === "tahun") {
    const yearNum = (w: KlasikWork) => {
      const m = w.year.match(/\d{3,4}/);
      return m ? Number(m[0]) : 9999;
    };
    return rows.sort((a, b) => yearNum(a) - yearNum(b) || byText(a.title, b.title));
  }
  return rows.sort((a, b) => byText(a.title, b.title));
}

/* Konkordansi KWIC atas cuplikan klasik di atas. */

export interface ConcordanceHit {
  workId: string;
  title: string;
  author: string;
  left: string;
  match: string;
  right: string;
  line: string;
}

export function concordance(
  query: string, author: string, sort: "karya" | "penulis",
): ConcordanceHit[] {
  const q = normalizeText(query);
  if (!q) return [];
  const hits: ConcordanceHit[] = [];
  for (const work of KLASIK) {
    if (author && work.author !== author) continue;
    for (const line of [work.excerpt, ...work.lines]) {
      const hay = normalizeText(line);
      let from = 0;
      for (;;) {
        const at = hay.indexOf(q, from);
        if (at < 0) break;
        // Batas kata: "hati" tidak boleh kena "perhatian".
        const before = at > 0 ? hay[at - 1] : " ";
        const after = hay[at + q.length] ?? " ";
        if (/[a-z0-9]/.test(before) || /[a-z0-9]/.test(after)) {
          from = at + 1;
          continue;
        }
        // Potong konteks dari teks asli sebisa mungkin sejajar
        // indeks ternormalisasi (panjang sama untuk teks Latin).
        const left = line.slice(Math.max(0, at - 48), at).trimStart();
        const match = line.slice(at, at + q.length);
        const right = line.slice(at + q.length, at + q.length + 48).trimEnd();
        hits.push({ workId: work.id, title: work.title, author: work.author, left, match, right, line });
        from = at + q.length;
        if (hits.length >= 200) break;
      }
    }
  }
  if (sort === "penulis") {
    return hits.sort((a, b) => byText(a.author, b.author) || byText(a.title, b.title));
  }
  return hits.sort((a, b) => byText(a.title, b.title) || byText(a.author, b.author));
}

/* ============================================================
 * 6. Analisis Gaya Penulis Klasik (hitungan lokal)
 * Sampel = cuplikan pendek perpustakaan di atas; statistik
 * sampel pendek bersifat gambaran kasar, bukan vonis gaya.
 * Teks member dihitung lokal, tidak dikirim ke mana pun.
 * ============================================================ */

export interface StyleStats {
  words: number;
  sentences: number;
  avgSentenceWords: number;
  avgWordChars: number;
  /** Persen karakter di dalam tanda petik dialog. */
  dialoguePct: number;
  /** Rasio kata unik terhadap total kata, 0-1. */
  uniqueRatio: number;
  /** Tanda baca (.,;:!?—) per 100 kata. */
  punctuationPer100: number;
  questions: number;
  exclamations: number;
  topWords: { word: string; count: number }[];
}

export function analyzeStyle(text: string): StyleStats {
  const words = tokenizeWords(text);
  const sentenceParts = text
    .split(/[.!?…]+/)
    .map((s) => s.trim())
    .filter((s) => tokenizeWords(s).length > 0);
  const sentences = Math.max(0, sentenceParts.length);
  const dialogueChars = [...text.matchAll(/["“]([^"”]*)["”]/g)]
    .reduce((sum, m) => sum + m[1].length, 0);
  const punctuation = (text.match(/[.,;:!?—–-]/g) ?? []).length;
  const counts = new Map<string, number>();
  for (const word of words) {
    if (word.length < 3 || STOPWORDS.has(word)) continue;
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  const round1 = (n: number) => Math.round(n * 10) / 10;
  return {
    words: words.length,
    sentences,
    avgSentenceWords: sentences ? round1(words.length / sentences) : 0,
    avgWordChars: words.length
      ? round1(words.reduce((s, w) => s + w.length, 0) / words.length)
      : 0,
    dialoguePct: text.length ? round1((dialogueChars / text.length) * 100) : 0,
    uniqueRatio: words.length
      ? Math.round((new Set(words).size / words.length) * 100) / 100
      : 0,
    punctuationPer100: words.length ? round1((punctuation / words.length) * 100) : 0,
    questions: (text.match(/\?/g) ?? []).length,
    exclamations: (text.match(/!/g) ?? []).length,
    topWords: [...counts.entries()]
      .map(([word, count]) => ({ word, count }))
      .sort((a, b) => b.count - a.count || byText(a.word, b.word))
      .slice(0, 8),
  };
}

export interface AuthorStyle {
  author: string;
  workTitle: string;
  language: string;
  note: string;
  sample: string;
  stats: StyleStats;
}

const STYLE_NOTES: Record<string, string> = {
  "Raja Ali Haji": "Gurindam dua larik: nasihat padat, rima akhir, kalimat perintah dan syarat.",
  "Hamzah Fansuri": "Syair empat larik berima sama; perumpamaan perahu dan laut untuk perjalanan jiwa.",
  "Abdullah bin Abdul Kadir Munsyi": "Prosa Melayu peralihan: kalimat panjang bertingkat, banyak kata penghubung maka dan adalah.",
  "Chairil Anwar": "Larik pendek menghentak, kata sehari-hari, tekad orang pertama yang meledak-ledak.",
  "Amir Hamzah": "Liris religius: citra cahaya dan sunyi, larik mengalir lembut.",
  "R.A. Kartini": "Surat pribadi yang berapi-api: seruan pendek diselingi argumen panjang.",
  "Jane Austen": "Ironi halus dalam kalimat seimbang; narasi dan dialog saling menyindir.",
  "Charles Dickens": "Kalimat panjang berlapis koma, pengulangan pola untuk efek dramatis.",
  "William Shakespeare": "Drama berirama: pertanyaan retoris, metafora perang dan alam.",
  "Kahlil Gibran": "Prosa puitis seperti khotbah: kalimat deklaratif pendek, citra alam.",
  "Rabindranath Tagore": "Doa liris: sapaan langsung kepada Tuhan, citra bejana dan cahaya.",
  "Jalaluddin Rumi": "Perumpamaan sufi dalam terjemahan bebas: seruling, luka, cahaya.",
};

export const AUTHOR_STYLES: AuthorStyle[] = KLASIK
  .filter((w) => STYLE_NOTES[w.author])
  .map((w) => {
    const sample = [w.excerpt, ...w.lines].join(" ");
    return {
      author: w.author,
      workTitle: w.title,
      language: w.language,
      note: STYLE_NOTES[w.author],
      sample,
      stats: analyzeStyle(sample),
    };
  });

export function filterAuthorStyles(
  query: string, sort: "az" | "kalimat" | "kata",
): AuthorStyle[] {
  const rows = AUTHOR_STYLES.filter((a) =>
    matches(query, `${a.author} ${a.workTitle} ${a.language} ${a.note}`));
  if (sort === "kalimat") {
    return rows.sort((a, b) => b.stats.avgSentenceWords - a.stats.avgSentenceWords);
  }
  if (sort === "kata") {
    return rows.sort((a, b) => b.stats.avgWordChars - a.stats.avgWordChars);
  }
  return rows.sort((a, b) => byText(a.author, b.author));
}

/* ============================================================
 * 7. Bank Kutipan Domain Publik
 * Kutipan asing = terjemahan bebas AKSPEN (ditandai), bukan
 * terjemahan resmi. Semua penulis wafat <= 1954 / anonim lama.
 * ============================================================ */

export interface KutipanEntry {
  text: string;
  author: string;
  deathYear: number | null;
  theme: string;
  source: string;
  /** true bila teks Indonesia adalah terjemahan bebas AKSPEN. */
  translated: boolean;
}

const Q = (
  text: string, author: string, deathYear: number | null,
  theme: string, source: string, translated = true,
): KutipanEntry => ({ text, author, deathYear, theme, source, translated });

export const KUTIPAN: KutipanEntry[] = [
  Q("Barang siapa mengenal yang empat, maka ia itulah orang yang ma'rifat.", "Raja Ali Haji", 1873, "Ilmu", "Gurindam Dua Belas", false),
  Q("Jika hendak mengenal orang berbangsa, lihat kepada budi dan bahasa.", "Raja Ali Haji", 1873, "Bahasa", "Gurindam Dua Belas", false),
  Q("Apabila banyak berkata-kata, di situlah jalan masuk dusta.", "Raja Ali Haji", 1873, "Bahasa", "Gurindam Dua Belas", false),
  Q("Aku mau hidup seribu tahun lagi.", "Chairil Anwar", 1949, "Hidup", "Aku", false),
  Q("Biar peluru menembus kulitku, aku tetap meradang menerjang.", "Chairil Anwar", 1949, "Keberanian", "Aku", false),
  Q("Habis gelap terbitlah terang.", "R.A. Kartini", 1904, "Harapan", "Surat-surat Kartini", false),
  Q("Bersakit-sakit dahulu, bersenang-senang kemudian.", "Anonim (pantun Melayu)", null, "Hidup", "Pantun Melayu klasik", false),
  Q("Hutang emas dapat dibayar, hutang budi dibawa mati.", "Anonim (pantun Melayu)", null, "Budi", "Pantun Melayu klasik", false),
  Q("Takkan Melayu hilang di bumi.", "Anonim (Hikayat Hang Tuah)", null, "Keberanian", "Hikayat Hang Tuah", false),
  Q("Luka adalah tempat cahaya masuk ke dalam dirimu.", "Jalaluddin Rumi", 1273, "Hidup", "Masnavi"),
  Q("Kemarin aku pandai, maka kuingin mengubah dunia. Hari ini aku bijak, maka kuubah diriku sendiri.", "Jalaluddin Rumi", 1273, "Ilmu", "Masnavi"),
  Q("Anak-anakmu bukanlah anak-anakmu. Mereka adalah putra-putri kerinduan Hidup akan dirinya sendiri.", "Kahlil Gibran", 1931, "Cinta", "The Prophet"),
  Q("Kerja adalah cinta yang tampak.", "Kahlil Gibran", 1931, "Kerja", "The Prophet"),
  Q("Engkau berbicara ketika engkau berhenti berdamai dengan pikiranmu.", "Kahlil Gibran", 1931, "Hidup", "The Prophet"),
  Q("Di mana pikiran tanpa takut dan kepala tegak terangkat, ke sanalah negeriku bangkit.", "Rabindranath Tagore", 1941, "Keberanian", "Gitanjali"),
  Q("Biarkan hidupku menari ringan di tepi waktu seperti embun di ujung daun.", "Rabindranath Tagore", 1941, "Waktu", "Gitanjali"),
  Q("Menjadi atau tidak menjadi, itulah pertanyaannya.", "William Shakespeare", 1616, "Hidup", "Hamlet"),
  Q("Di atas segalanya: jujurlah pada dirimu sendiri.", "William Shakespeare", 1616, "Budi", "Hamlet"),
  Q("Singkat adalah jiwa kecerdasan.", "William Shakespeare", 1616, "Menulis", "Hamlet"),
  Q("Sudah menjadi kebenaran yang diakui semua orang, bahwa lelaki lajang berpunya pasti membutuhkan istri.", "Jane Austen", 1817, "Cinta", "Pride and Prejudice"),
  Q("Tidak ada kesenangan yang menandingi membaca.", "Jane Austen", 1817, "Menulis", "Pride and Prejudice"),
  Q("Itu masa terbaik, itu masa terburuk, itu zaman kebijaksanaan, itu zaman kebodohan.", "Charles Dickens", 1870, "Waktu", "A Tale of Two Cities"),
  Q("Panggil saja aku Ishmael.", "Herman Melville", 1891, "Menulis", "Moby-Dick"),
  Q("Kita semua gila di sini. Aku gila. Engkau gila.", "Lewis Carroll", 1898, "Hidup", "Alice's Adventures in Wonderland"),
  Q("Engkau melihat, tetapi engkau tidak mengamati. Bedanya jelas.", "Arthur Conan Doyle", 1930, "Ilmu", "A Scandal in Bohemia"),
  Q("Maka kami terus mendayung, perahu melawan arus, terseret tanpa henti ke masa lalu.", "F. Scott Fitzgerald", 1940, "Waktu", "The Great Gatsby"),
  Q("Kebebasan, Sancho, adalah salah satu karunia paling berharga dari langit.", "Miguel de Cervantes", 1616, "Keberanian", "Don Quixote"),
  Q("Mencintai orang lain adalah melihat wajah Tuhan.", "Victor Hugo", 1885, "Cinta", "Les Misérables"),
  Q("Tidak ada yang lebih kuat daripada gagasan yang waktunya telah tiba.", "Victor Hugo", 1885, "Harapan", "Les Misérables"),
  Q("Mengambil langkah baru, mengucapkan kata baru, itulah yang paling ditakuti orang.", "Fyodor Dostoevsky", 1881, "Keberanian", "Crime and Punishment"),
  Q("Engkau punya kuasa atas pikiranmu, bukan atas peristiwa di luar.", "Marcus Aurelius", 180, "Hidup", "Meditations"),
  Q("Yang merintangi jalan menjadi jalan.", "Marcus Aurelius", 180, "Hidup", "Meditations"),
  Q("Kenali musuh dan kenali dirimu; dalam seratus pertempuran engkau tak akan terancam bahaya.", "Sun Tzu", null, "Ilmu", "The Art of War"),
  Q("Kemenangan tertinggi adalah menaklukkan musuh tanpa bertempur.", "Sun Tzu", null, "Keberanian", "The Art of War"),
  Q("Aku tahu bahwa aku tidak tahu apa-apa.", "Socrates (via Plato)", -399, "Ilmu", "Apology"),
  Q("Perjalanan seribu mil dimulai dengan satu langkah.", "Laozi", null, "Hidup", "Tao Te Ching"),
  Q("Ia yang tahu tidak berbicara. Ia yang berbicara tidak tahu.", "Laozi", null, "Bahasa", "Tao Te Ching"),
  Q("Bukan karena sulit maka kita tidak berani; karena kita tidak berani maka itu sulit.", "Seneca", 65, "Keberanian", "Surat-surat Moral"),
  Q("Kita menderita lebih sering dalam khayalan daripada dalam kenyataan.", "Seneca", 65, "Hidup", "Surat-surat Moral"),
  Q("Pemerintah dari rakyat, oleh rakyat, untuk rakyat, tidak akan lenyap dari bumi.", "Abraham Lincoln", 1865, "Keadilan", "Pidato Gettysburg"),
  Q("Dua hari terpenting dalam hidupmu: hari engkau dilahirkan dan hari engkau tahu untuk apa.", "Mark Twain (atribusi populer)", 1910, "Hidup", "Atribusi populer"),
  Q("Kita semua berada di selokan, tetapi sebagian dari kita menatap bintang.", "Oscar Wilde", 1900, "Harapan", "Lady Windermere's Fan"),
  Q("Sebagian besar orang adalah orang lain. Pikiran mereka adalah pendapat orang lain.", "Oscar Wilde", 1900, "Ilmu", "De Profundis"),
  Q("Sederhanakan, sederhanakan. Urusan kita biarlah dua atau tiga saja, bukan seratus atau seribu.", "Henry David Thoreau", 1862, "Hidup", "Walden"),
  Q("Pergilah dengan percaya diri ke arah impianmu. Jalani hidup yang telah kaubayangkan.", "Henry David Thoreau", 1862, "Harapan", "Walden"),
  Q("Untuk menjadi besar adalah untuk disalahpahami.", "Ralph Waldo Emerson", 1882, "Keberanian", "Self-Reliance"),
  Q("Percayalah pada dirimu sendiri: setiap hati bergetar menanggapi senar besi itu.", "Ralph Waldo Emerson", 1882, "Keberanian", "Self-Reliance"),
  Q("Aku luas, aku mengandung banyak hal.", "Walt Whitman", 1892, "Hidup", "Song of Myself"),
  Q("Harapan adalah makhluk berbulu yang bertengger di jiwa dan menyanyikan lagu tanpa kata.", "Emily Dickinson", 1886, "Harapan", "Puisi 254"),
  Q("Belajar tanpa berpikir adalah sia-sia. Berpikir tanpa belajar adalah berbahaya.", "Konfusius", -479, "Ilmu", "Analek"),
  Q("Di mana pun engkau pergi, pergilah dengan sepenuh hati.", "Konfusius (atribusi populer)", -479, "Kerja", "Atribusi populer"),
  Q("Angkat dirimu begitu tinggi hingga takdir sendiri bertanya: apa kehendakmu?", "Muhammad Iqbal", 1938, "Keberanian", "Bal-e-Jibril"),
  Q("Kolam tua, katak melompat masuk, bunyi air.", "Matsuo Basho", 1694, "Alam", "Haiku"),
  Q("Jangan lakukan apa pun yang tidak berguna.", "Miyamoto Musashi", 1645, "Kerja", "Buku Lima Cincin"),
  Q("Hidup itu sendiri adalah dongeng paling menakjubkan.", "Hans Christian Andersen", 1875, "Hidup", "Atribusi populer"),
  Q("Apa pun yang dapat kaulakukan atau kauimpikan, mulailah. Keberanian mengandung kejeniusan, kekuatan, dan keajaiban di dalamnya.", "Johann Wolfgang von Goethe (atribusi populer)", 1832, "Keberanian", "Atribusi populer"),
  Q("Semua keluarga bahagia mirip satu sama lain; setiap keluarga tidak bahagia, tidak bahagia dengan caranya sendiri.", "Leo Tolstoy", 1910, "Hidup", "Anna Karenina"),
];

export const KUTIPAN_THEMES = [...new Set(KUTIPAN.map((q) => q.theme))].sort(byText);
export const KUTIPAN_AUTHORS = [...new Set(KUTIPAN.map((q) => q.author))].sort(byText);

export function filterKutipan(
  query: string, theme: string, sort: "penulis" | "tema" | "az",
): KutipanEntry[] {
  const rows = KUTIPAN.filter((q) =>
    (!theme || q.theme === theme) &&
    matches(query, `${q.text} ${q.author} ${q.theme} ${q.source}`));
  if (sort === "tema") {
    return rows.sort((a, b) => byText(a.theme, b.theme) || byText(a.author, b.author));
  }
  if (sort === "az") return rows.sort((a, b) => byText(a.text, b.text));
  return rows.sort((a, b) => byText(a.author, b.author) || byText(a.text, b.text));
}

export function kutipanAttribution(q: KutipanEntry): string {
  const base = `${q.author}, ${q.source}. Domain publik.`;
  return q.translated ? `${base} Terjemahan bebas AKSPEN.` : base;
}
