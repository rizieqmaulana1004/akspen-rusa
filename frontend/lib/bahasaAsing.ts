// Tools Bahasa Asing tahap 1 (Area C): data + logika murni
// lokal buat Fonetik IPA, Konjugasi, Tes Level CEFR, dan
// fallback koreksi kalimat. Penjelasan selalu Bahasa
// Indonesia. Dataset sengaja subset populer yang terkurasi
// tangan (bukan kamus raksasa): kata di luar dataset dijawab
// jujur "belum ada", audio tetap bisa didengar lewat
// teks IPA saja, audio ditunda.

/* ---------------- Fonetik IPA (Inggris) ---------------- */

export interface IpaEntry {
  word: string;
  /** Transkripsi IPA aksen Amerika umum, tanpa garis miring. */
  ipa: string;
  /** Arti singkat Bahasa Indonesia. */
  arti: string;
}

// [kata, IPA, arti] — kata populer + kata yang ejaannya
// sering menipu (busy, island, Wednesday, ...).
const IPA_ROWS: [string, string, string][] = [
  ["hello", "həˈloʊ", "halo"], ["hi", "haɪ", "hai"],
  ["please", "pliːz", "tolong/silakan"], ["thank", "θæŋk", "berterima kasih"],
  ["thanks", "θæŋks", "terima kasih"], ["yes", "jes", "ya"],
  ["morning", "ˈmɔːrnɪŋ", "pagi"], ["night", "naɪt", "malam"],
  ["today", "təˈdeɪ", "hari ini"], ["tomorrow", "təˈmɑːroʊ", "besok"],
  ["yesterday", "ˈjestərdeɪ", "kemarin"], ["welcome", "ˈwelkəm", "selamat datang"],
  ["the", "ðə", "kata sandang (yang itu)"], ["a", "ə", "sebuah/seorang"],
  ["and", "ənd", "dan"], ["to", "tuː", "ke/untuk"],
  ["of", "əv", "dari/milik"], ["in", "ɪn", "di dalam"],
  ["is", "ɪz", "adalah (tunggal)"], ["you", "juː", "kamu"],
  ["that", "ðæt", "itu/bahwa"], ["it", "ɪt", "itu (benda)"],
  ["he", "hiː", "dia (laki-laki)"], ["was", "wʌz", "adalah (lampau)"],
  ["for", "fɔːr", "untuk"], ["on", "ɑːn", "di atas/pada"],
  ["are", "ɑːr", "adalah (jamak)"], ["with", "wɪð", "dengan"],
  ["as", "æz", "sebagai"], ["i", "aɪ", "saya"],
  ["they", "ðeɪ", "mereka"], ["be", "biː", "menjadi/ada"],
  ["at", "æt", "di/pada"], ["one", "wʌn", "satu"],
  ["have", "hæv", "punya"], ["this", "ðɪs", "ini"],
  ["from", "frʌm", "dari"], ["or", "ɔːr", "atau"],
  ["had", "hæd", "punya (lampau)"], ["by", "baɪ", "oleh/dekat"],
  ["word", "wɜːrd", "kata"], ["but", "bʌt", "tetapi"],
  ["what", "wʌt", "apa"], ["some", "sʌm", "beberapa"],
  ["we", "wiː", "kami/kita"], ["can", "kæn", "bisa"],
  ["out", "aʊt", "keluar"], ["other", "ˈʌðər", "lain"],
  ["were", "wɜːr", "adalah (lampau, jamak)"], ["all", "ɔːl", "semua"],
  ["there", "ðer", "di sana"], ["when", "wen", "kapan/ketika"],
  ["up", "ʌp", "naik/atas"], ["use", "juːz", "memakai"],
  ["your", "jɔːr", "milikmu"], ["how", "haʊ", "bagaimana"],
  ["said", "sed", "berkata (lampau)"], ["each", "iːtʃ", "setiap"],
  ["she", "ʃiː", "dia (perempuan)"], ["which", "wɪtʃ", "yang mana"],
  ["their", "ðer", "milik mereka"], ["time", "taɪm", "waktu"],
  ["if", "ɪf", "jika"], ["will", "wɪl", "akan"],
  ["way", "weɪ", "cara/jalan"], ["about", "əˈbaʊt", "tentang"],
  ["many", "ˈmeni", "banyak"], ["then", "ðen", "lalu"],
  ["them", "ðem", "mereka (objek)"], ["write", "raɪt", "menulis"],
  ["would", "wʊd", "akan (seandainya)"], ["like", "laɪk", "suka/seperti"],
  ["so", "soʊ", "jadi/begitu"], ["these", "ðiːz", "ini (jamak)"],
  ["her", "hɜːr", "miliknya (perempuan)"], ["long", "lɔːŋ", "panjang"],
  ["make", "meɪk", "membuat"], ["thing", "θɪŋ", "benda/hal"],
  ["see", "siː", "melihat"], ["two", "tuː", "dua"],
  ["more", "mɔːr", "lebih"], ["day", "deɪ", "hari"],
  ["could", "kʊd", "bisa (lampau/sopan)"], ["go", "ɡoʊ", "pergi"],
  ["come", "kʌm", "datang"], ["did", "dɪd", "melakukan (lampau)"],
  ["number", "ˈnʌmbər", "nomor/angka"], ["sound", "saʊnd", "bunyi"],
  ["no", "noʊ", "tidak"], ["most", "moʊst", "paling"],
  ["people", "ˈpiːpəl", "orang-orang"], ["my", "maɪ", "milikku"],
  ["over", "ˈoʊvər", "di atas/lebih"], ["know", "noʊ", "tahu"],
  ["water", "ˈwɔːtər", "air"], ["than", "ðæn", "daripada"],
  ["call", "kɔːl", "memanggil"], ["first", "fɜːrst", "pertama"],
  ["who", "huː", "siapa"], ["may", "meɪ", "boleh/mungkin"],
  ["down", "daʊn", "turun/bawah"], ["side", "saɪd", "sisi"],
  ["been", "bɪn", "sudah pernah"], ["now", "naʊ", "sekarang"],
  ["find", "faɪnd", "menemukan"], ["any", "ˈeni", "apa pun"],
  ["new", "nuː", "baru"], ["work", "wɜːrk", "kerja"],
  ["part", "pɑːrt", "bagian"], ["take", "teɪk", "mengambil"],
  ["get", "ɡet", "mendapat"], ["place", "pleɪs", "tempat"],
  ["made", "meɪd", "membuat (lampau)"], ["live", "lɪv", "hidup/tinggal"],
  ["where", "wer", "di mana"], ["after", "ˈæftər", "sesudah"],
  ["back", "bæk", "belakang/kembali"], ["little", "ˈlɪtəl", "kecil/sedikit"],
  ["only", "ˈoʊnli", "hanya"], ["man", "mæn", "laki-laki"],
  ["year", "jɪr", "tahun"], ["came", "keɪm", "datang (lampau)"],
  ["show", "ʃoʊ", "menunjukkan"], ["every", "ˈevri", "setiap"],
  ["good", "ɡʊd", "baik"], ["me", "miː", "saya (objek)"],
  ["give", "ɡɪv", "memberi"], ["our", "aʊər", "milik kami"],
  ["under", "ˈʌndər", "di bawah"], ["name", "neɪm", "nama"],
  ["very", "ˈveri", "sangat"], ["through", "θruː", "melalui"],
  ["just", "dʒʌst", "baru saja/hanya"], ["form", "fɔːrm", "bentuk/formulir"],
  ["sentence", "ˈsentəns", "kalimat"], ["great", "ɡreɪt", "hebat/besar"],
  ["think", "θɪŋk", "berpikir"], ["say", "seɪ", "berkata"],
  ["help", "help", "membantu"], ["low", "loʊ", "rendah"],
  ["line", "laɪn", "garis/baris"], ["turn", "tɜːrn", "berbelok/giliran"],
  ["cause", "kɔːz", "sebab"], ["much", "mʌtʃ", "banyak (tak terhitung)"],
  ["mean", "miːn", "berarti"], ["before", "bɪˈfɔːr", "sebelum"],
  ["move", "muːv", "bergerak"], ["right", "raɪt", "benar/kanan"],
  ["boy", "bɔɪ", "anak laki-laki"], ["old", "oʊld", "tua/lama"],
  ["too", "tuː", "juga/terlalu"], ["same", "seɪm", "sama"],
  ["tell", "tel", "menceritakan"], ["does", "dʌz", "melakukan (dia)"],
  ["three", "θriː", "tiga"], ["want", "wɑːnt", "ingin"],
  ["air", "er", "udara"], ["well", "wel", "dengan baik"],
  ["also", "ˈɔːlsoʊ", "juga"], ["play", "pleɪ", "bermain"],
  ["small", "smɔːl", "kecil"], ["end", "end", "akhir"],
  ["put", "pʊt", "meletakkan"], ["home", "hoʊm", "rumah"],
  ["read", "riːd", "membaca"], ["hand", "hænd", "tangan"],
  ["large", "lɑːrdʒ", "besar"], ["spell", "spel", "mengeja"],
  ["add", "æd", "menambah"], ["even", "ˈiːvən", "bahkan"],
  ["land", "lænd", "tanah/darat"], ["here", "hɪr", "di sini"],
  ["must", "mʌst", "harus"], ["big", "bɪɡ", "besar"],
  ["high", "haɪ", "tinggi"], ["such", "sʌtʃ", "seperti itu"],
  ["follow", "ˈfɑːloʊ", "mengikuti"], ["why", "waɪ", "mengapa"],
  ["ask", "æsk", "bertanya"], ["men", "men", "para laki-laki"],
  ["change", "tʃeɪndʒ", "berubah"], ["went", "went", "pergi (lampau)"],
  ["light", "laɪt", "cahaya/ringan"], ["kind", "kaɪnd", "jenis/baik hati"],
  ["need", "niːd", "butuh"], ["house", "haʊs", "rumah"],
  ["picture", "ˈpɪktʃər", "gambar"], ["try", "traɪ", "mencoba"],
  ["again", "əˈɡen", "lagi"], ["animal", "ˈænɪməl", "hewan"],
  ["point", "pɔɪnt", "titik/poin"], ["mother", "ˈmʌðər", "ibu"],
  ["world", "wɜːrld", "dunia"], ["near", "nɪr", "dekat"],
  ["build", "bɪld", "membangun"], ["earth", "ɜːrθ", "bumi"],
  ["father", "ˈfɑːðər", "ayah"], ["book", "bʊk", "buku"],
  ["love", "lʌv", "cinta"], ["story", "ˈstɔːri", "cerita"],
  ["learn", "lɜːrn", "belajar"], ["school", "skuːl", "sekolah"],
  ["friend", "frend", "teman"], ["language", "ˈlæŋɡwɪdʒ", "bahasa"],
  ["beautiful", "ˈbjuːtɪfəl", "indah"], ["important", "ɪmˈpɔːrtənt", "penting"],
  ["because", "bɪˈkɔːz", "karena"], ["thought", "θɔːt", "pikiran/berpikir (lampau)"],
  ["enough", "ɪˈnʌf", "cukup"], ["although", "ɔːlˈðoʊ", "walaupun"],
  ["woman", "ˈwʊmən", "perempuan"], ["women", "ˈwɪmɪn", "para perempuan"],
  ["children", "ˈtʃɪldrən", "anak-anak"], ["busy", "ˈbɪzi", "sibuk"],
  ["business", "ˈbɪznəs", "bisnis"], ["heart", "hɑːrt", "hati/jantung"],
  ["island", "ˈaɪlənd", "pulau"], ["answer", "ˈænsər", "jawaban"],
  ["listen", "ˈlɪsən", "mendengarkan"], ["often", "ˈɔːfən", "sering"],
  ["comfortable", "ˈkʌmftərbəl", "nyaman"], ["vegetable", "ˈvedʒtəbəl", "sayuran"],
  ["wednesday", "ˈwenzdeɪ", "Rabu"], ["february", "ˈfebrueri", "Februari"],
  ["library", "ˈlaɪbreri", "perpustakaan"],
  ["pronunciation", "prəˌnʌnsiˈeɪʃən", "pengucapan"],
  ["schedule", "ˈskedʒuːl", "jadwal"], ["choir", "ˈkwaɪər", "paduan suara"],
  ["debt", "det", "utang"], ["receipt", "rɪˈsiːt", "kuitansi"],
  ["subtle", "ˈsʌtəl", "halus/samar"], ["muscle", "ˈmʌsəl", "otot"],
  ["science", "ˈsaɪəns", "ilmu pengetahuan"], ["stomach", "ˈstʌmək", "perut"],
  ["machine", "məˈʃiːn", "mesin"], ["sugar", "ˈʃʊɡər", "gula"],
  ["sure", "ʃʊr", "pasti/yakin"], ["ocean", "ˈoʊʃən", "samudra"],
  ["laugh", "læf", "tertawa"], ["cough", "kɔːf", "batuk"],
  ["rough", "rʌf", "kasar"], ["tough", "tʌf", "tangguh/berat"],
  ["climb", "klaɪm", "memanjat"], ["knife", "naɪf", "pisau"],
  ["wrong", "rɔːŋ", "salah"], ["hour", "aʊər", "jam (durasi)"],
  ["honest", "ˈɑːnɪst", "jujur"], ["chaos", "ˈkeɪɑːs", "kekacauan"],
  ["character", "ˈkærəktər", "tokoh/sifat"], ["technique", "tekˈniːk", "teknik"],
  ["unique", "juːˈniːk", "unik"], ["queue", "kjuː", "antrean"],
  ["aisle", "aɪl", "lorong"], ["colonel", "ˈkɜːrnəl", "kolonel"],
  ["genre", "ˈʒɑːnrə", "genre"], ["hierarchy", "ˈhaɪərɑːrki", "hierarki"],
  ["conscience", "ˈkɑːnʃəns", "hati nurani"],
  ["guarantee", "ˌɡærənˈtiː", "jaminan"],
  ["maintenance", "ˈmeɪntənəns", "pemeliharaan"],
  ["definitely", "ˈdefɪnətli", "pasti/tentu"],
  ["government", "ˈɡʌvərnmənt", "pemerintah"],
  ["environment", "ɪnˈvaɪrənmənt", "lingkungan"],
  ["development", "dɪˈveləpmənt", "perkembangan"],
  ["knowledge", "ˈnɑːlɪdʒ", "pengetahuan"],
  ["experience", "ɪkˈspɪriəns", "pengalaman"],
  ["available", "əˈveɪləbəl", "tersedia"],
  ["necessary", "ˈnesəseri", "perlu"],
  ["occasion", "əˈkeɪʒən", "kesempatan/acara"],
  ["recommend", "ˌrekəˈmend", "merekomendasikan"],
  ["rhythm", "ˈrɪðəm", "irama"], ["tongue", "tʌŋ", "lidah"],
  ["yacht", "jɑːt", "kapal pesiar"], ["bouquet", "buːˈkeɪ", "buket bunga"],
  ["debris", "dəˈbriː", "puing"], ["silhouette", "ˌsɪluˈet", "siluet"],
  ["pneumonia", "nuːˈmoʊniə", "radang paru-paru"],
  ["psychology", "saɪˈkɑːlədʒi", "psikologi"],
  ["mnemonic", "nɪˈmɑːnɪk", "jembatan keledai"],
  ["pseudonym", "ˈsuːdənɪm", "nama samaran"],
];

export const IPA_WORDS: IpaEntry[] = IPA_ROWS.map(([word, ipa, arti]) => ({
  word, ipa, arti,
}));

const IPA_MAP = new Map(IPA_WORDS.map((e) => [e.word, e]));

/** Normalisasi kata buat pencarian IPA: huruf kecil, buang
 *  tanda baca di tepi. Frasa multi-kata tidak didukung. */
export function normalizeIpaQuery(raw: string): string {
  return raw.trim().toLowerCase().replace(/^[^a-z']+|[^a-z']+$/g, "");
}

/** Cari IPA persis satu kata; null = belum ada di dataset
 *  lokal (UI wajib jujur, bukan mengarang transkripsi). */
export function lookupIpa(raw: string): IpaEntry | null {
  const q = normalizeIpaQuery(raw);
  if (!q || q.includes(" ")) return null;
  return IPA_MAP.get(q) ?? null;
}

/** Saring daftar kata IPA buat daftar jelajah. */
export function searchIpa(raw: string, limit = 60): IpaEntry[] {
  const q = normalizeIpaQuery(raw);
  const rows = q
    ? IPA_WORDS.filter((e) => e.word.includes(q) || e.arti.includes(q))
    : IPA_WORDS;
  return rows.slice(0, limit);
}

export interface IpaPhoneme {
  symbol: string;
  contoh: string;
  /** Cara membunyikan, Bahasa Indonesia. */
  cara: string;
}

export const IPA_PHONEMES: IpaPhoneme[] = [
  { symbol: "ə", contoh: "about, the", cara: "Schwa: bunyi e lemah tak bertekanan, seperti e pada 'enak' tapi lebih pendek dan santai. Bunyi paling sering di Inggris." },
  { symbol: "ɪ", contoh: "in, sit", cara: "i pendek dan kendur, di antara i dan e. Beda dengan iː panjang pada 'see'." },
  { symbol: "iː", contoh: "see, each", cara: "i panjang dan tegang, mulut tersenyum. Tanda ː artinya bunyinya dipanjangkan." },
  { symbol: "æ", contoh: "cat, hand", cara: "Di antara a dan e: buka mulut lebar seperti mau bilang a, tapi bunyikan e." },
  { symbol: "ʌ", contoh: "come, love", cara: "Seperti a pendek santai dari tenggorokan, mirip a pada 'enak' versi lebih dalam." },
  { symbol: "ɑː", contoh: "father, part", cara: "a panjang dari belakang mulut, seperti a pada 'pagi' dipanjangkan." },
  { symbol: "ɔː", contoh: "call, water", cara: "o panjang terbuka, bibir membulat tapi tidak rapat." },
  { symbol: "ʊ", contoh: "book, put", cara: "u pendek kendur, bibir rileks. Beda dengan uː panjang pada 'two'." },
  { symbol: "uː", contoh: "two, through", cara: "u panjang tegang, bibir membulat rapat." },
  { symbol: "ɜːr", contoh: "word, learn", cara: "Seperti e panjang campur r: lidah di tengah, bibir santai. Khas aksen Amerika." },
  { symbol: "θ", contoh: "think, three", cara: "Ujung lidah di antara gigi, tiup udara tanpa suara. Bukan t, bukan s." },
  { symbol: "ð", contoh: "the, mother", cara: "Sama seperti θ tapi pita suara bergetar. Bukan d, bukan z." },
  { symbol: "ʃ", contoh: "she, sugar", cara: "Seperti sy pada 'syarat', bibir sedikit maju." },
  { symbol: "ʒ", contoh: "genre, occasion", cara: "Pasangan bersuara dari ʃ, seperti j Prancis pada 'bonjour'." },
  { symbol: "tʃ", contoh: "change, picture", cara: "Seperti c pada 'cari', tapi lebih tebal dan berdesis." },
  { symbol: "dʒ", contoh: "just, language", cara: "Seperti j pada 'jalan', tapi lebih tebal." },
  { symbol: "ŋ", contoh: "long, think", cara: "Seperti ng pada 'senang', tanpa bunyi g sesudahnya." },
  { symbol: "aɪ", contoh: "time, write", cara: "Diftong ai: mulai dari a lalu meluncur ke i dalam satu suku kata." },
  { symbol: "aʊ", contoh: "how, house", cara: "Diftong au: mulai dari a lalu meluncur ke u." },
  { symbol: "ɔɪ", contoh: "boy, point", cara: "Diftong oi: mulai dari o terbuka lalu meluncur ke i." },
  { symbol: "ˈ", contoh: "ˈbeautiful", cara: "Tanda tekanan utama: suku kata sesudahnya diucapkan paling keras dan jelas." },
];

/* ---------------- Konjugasi ---------------- */

export interface KonjugasiForm {
  /** Label bentuk, Bahasa Indonesia (mis. "saya", "lampau"). */
  label: string;
  form: string;
}

export interface KonjugasiVerb {
  /** Bentuk dasar (infinitif / bentuk kamus). */
  dasar: string;
  arti: string;
  /** Kelompok pola, mis. "tidak beraturan", "-ar beraturan". */
  pola: string;
  forms: KonjugasiForm[];
  /** Penjelasan pola, Bahasa Indonesia. */
  catatan: string;
}

export interface KonjugasiLanguage {
  code: string;
  name: string;
  /** Pengantar sistem konjugasi bahasa ini, Bahasa Indonesia. */
  intro: string;
  verbs: KonjugasiVerb[];
}

function forms(pairs: [string, string][]): KonjugasiForm[] {
  return pairs.map(([label, form]) => ({ label, form }));
}

export const KONJUGASI: KonjugasiLanguage[] = [
  {
    code: "en", name: "Inggris",
    intro: "Inggris hampir tidak mengubah kata kerja menurut orangnya. Yang berubah cuma bentuk he/she/it (tambah -s) dan bentuk lampau. Tabel: sekarang (present), lampau (past), dan bentuk ketiga (past participle) buat kalimat sempurna/pasif.",
    verbs: [
      { dasar: "be", arti: "adalah/ada", pola: "tidak beraturan", catatan: "Satu-satunya kata kerja Inggris yang berubah di semua orang. Lampau: was (tunggal) dan were (jamak/you).", forms: forms([["I (saya)", "am"], ["you (kamu)", "are"], ["he/she/it (dia)", "is"], ["we (kami)", "are"], ["they (mereka)", "are"], ["lampau tunggal", "was"], ["lampau jamak", "were"], ["bentuk ketiga", "been"]]) },
      { dasar: "have", arti: "punya", pola: "tidak beraturan", catatan: "He/she/it memakai has, bukan haves. Lampau dan bentuk ketiga sama: had.", forms: forms([["I/you/we/they", "have"], ["he/she/it", "has"], ["lampau", "had"], ["bentuk ketiga", "had"]]) },
      { dasar: "go", arti: "pergi", pola: "tidak beraturan", catatan: "Lampau went sama sekali beda kata. Bentuk ketiga gone (sudah pergi) atau been (sudah pergi dan kembali).", forms: forms([["I/you/we/they", "go"], ["he/she/it", "goes"], ["lampau", "went"], ["bentuk ketiga", "gone"]]) },
      { dasar: "write", arti: "menulis", pola: "tidak beraturan", catatan: "Pola i berubah: write, wrote, written. Sama seperti drive, drove, driven.", forms: forms([["I/you/we/they", "write"], ["he/she/it", "writes"], ["lampau", "wrote"], ["bentuk ketiga", "written"]]) },
      { dasar: "speak", arti: "berbicara", pola: "tidak beraturan", catatan: "Pola ea menjadi o: speak, spoke, spoken. Sama seperti break dan steal.", forms: forms([["I/you/we/they", "speak"], ["he/she/it", "speaks"], ["lampau", "spoke"], ["bentuk ketiga", "spoken"]]) },
      { dasar: "work", arti: "bekerja", pola: "beraturan -ed", catatan: "Kata kerja beraturan: lampau dan bentuk ketiga cukup tambah -ed. He/she/it tambah -s.", forms: forms([["I/you/we/they", "work"], ["he/she/it", "works"], ["lampau", "worked"], ["bentuk ketiga", "worked"]]) },
      { dasar: "study", arti: "belajar", pola: "beraturan -ied", catatan: "Kata berakhir konsonan + y: y berubah jadi i sebelum -ed/-es (studied, studies).", forms: forms([["I/you/we/they", "study"], ["he/she/it", "studies"], ["lampau", "studied"], ["bentuk ketiga", "studied"]]) },
      { dasar: "do", arti: "melakukan", pola: "tidak beraturan", catatan: "Juga kata bantu pertanyaan/negatif: Do you know? He doesn't know.", forms: forms([["I/you/we/they", "do"], ["he/she/it", "does"], ["lampau", "did"], ["bentuk ketiga", "done"]]) },
    ],
  },
  {
    code: "es", name: "Spanyol",
    intro: "Spanyol mengubah akhir kata kerja menurut orangnya, jadi kata ganti orang sering boleh dibuang. Tabel bentuk sekarang (presente). Akhiran beraturan: -ar jadi -o/-as/-a/-amos/-áis/-an, -er jadi -o/-es/-e/-emos/-éis/-en, -ir jadi -o/-es/-e/-imos/-ís/-en.",
    verbs: [
      { dasar: "hablar", arti: "berbicara", pola: "-ar beraturan", catatan: "Contoh pola -ar paling umum. Buang -ar, tambah akhiran orangnya.", forms: forms([["yo (saya)", "hablo"], ["tú (kamu)", "hablas"], ["él/ella (dia)", "habla"], ["nosotros (kami)", "hablamos"], ["vosotros (kalian)", "habláis"], ["ellos (mereka)", "hablan"]]) },
      { dasar: "comer", arti: "makan", pola: "-er beraturan", catatan: "Pola -er: akhiran mirip -ar tapi vokal e di tengah.", forms: forms([["yo", "como"], ["tú", "comes"], ["él/ella", "come"], ["nosotros", "comemos"], ["vosotros", "coméis"], ["ellos", "comen"]]) },
      { dasar: "vivir", arti: "tinggal/hidup", pola: "-ir beraturan", catatan: "Pola -ir: beda dari -er hanya di nosotros/vosotros (vivimos, vivís).", forms: forms([["yo", "vivo"], ["tú", "vives"], ["él/ella", "vive"], ["nosotros", "vivimos"], ["vosotros", "vivís"], ["ellos", "viven"]]) },
      { dasar: "ser", arti: "adalah (sifat/identitas)", pola: "tidak beraturan", catatan: "Ser buat identitas, asal, dan sifat tetap: Soy de Indonesia. Beda dengan estar buat keadaan sementara.", forms: forms([["yo", "soy"], ["tú", "eres"], ["él/ella", "es"], ["nosotros", "somos"], ["vosotros", "sois"], ["ellos", "son"]]) },
      { dasar: "estar", arti: "berada/keadaan", pola: "tidak beraturan", catatan: "Estar buat lokasi dan perasaan/keadaan sesaat: Estoy cansado (saya lelah).", forms: forms([["yo", "estoy"], ["tú", "estás"], ["él/ella", "está"], ["nosotros", "estamos"], ["vosotros", "estáis"], ["ellos", "están"]]) },
      { dasar: "tener", arti: "punya", pola: "tidak beraturan (e→ie)", catatan: "Vokal e berubah jadi ie di bentuk bertekanan, kecuali nosotros/vosotros. Yo bentuknya tengo.", forms: forms([["yo", "tengo"], ["tú", "tienes"], ["él/ella", "tiene"], ["nosotros", "tenemos"], ["vosotros", "tenéis"], ["ellos", "tienen"]]) },
      { dasar: "ir", arti: "pergi", pola: "tidak beraturan", catatan: "Pendek dan tidak beraturan, tapi sangat sering dipakai. Ir a + infinitif = akan (voy a comer).", forms: forms([["yo", "voy"], ["tú", "vas"], ["él/ella", "va"], ["nosotros", "vamos"], ["vosotros", "vais"], ["ellos", "van"]]) },
    ],
  },
  {
    code: "fr", name: "Prancis",
    intro: "Prancis mengubah akhir kata kerja menurut orangnya, dan banyak akhiran bunyinya sama walau tulisannya beda. Tabel bentuk sekarang (présent). Pola -er beraturan: -e/-es/-e/-ons/-ez/-ent, tiga bentuk pertama bunyinya identik.",
    verbs: [
      { dasar: "parler", arti: "berbicara", pola: "-er beraturan", catatan: "Pola terbesar di Prancis. Je parle, tu parles, il parle bunyinya sama persis.", forms: forms([["je (saya)", "parle"], ["tu (kamu)", "parles"], ["il/elle (dia)", "parle"], ["nous (kami)", "parlons"], ["vous (Anda/kalian)", "parlez"], ["ils/elles (mereka)", "parlent"]]) },
      { dasar: "finir", arti: "menyelesaikan", pola: "-ir beraturan", catatan: "Pola -ir kelompok finir menambah -iss- di bentuk jamak: nous finissons.", forms: forms([["je", "finis"], ["tu", "finis"], ["il/elle", "finit"], ["nous", "finissons"], ["vous", "finissez"], ["ils/elles", "finissent"]]) },
      { dasar: "être", arti: "adalah/ada", pola: "tidak beraturan", catatan: "Kata kerja paling tidak beraturan dan paling sering dipakai. Hafalkan utuh.", forms: forms([["je", "suis"], ["tu", "es"], ["il/elle", "est"], ["nous", "sommes"], ["vous", "êtes"], ["ils/elles", "sont"]]) },
      { dasar: "avoir", arti: "punya", pola: "tidak beraturan", catatan: "Juga kata bantu lampau (passé composé): j'ai mangé = saya sudah makan. Umur juga pakai avoir: j'ai vingt ans.", forms: forms([["je", "ai"], ["tu", "as"], ["il/elle", "a"], ["nous", "avons"], ["vous", "avez"], ["ils/elles", "ont"]]) },
      { dasar: "aller", arti: "pergi", pola: "tidak beraturan", catatan: "Aller + infinitif = akan segera: je vais partir. Bentuknya campuran tiga akar kata.", forms: forms([["je", "vais"], ["tu", "vas"], ["il/elle", "va"], ["nous", "allons"], ["vous", "allez"], ["ils/elles", "vont"]]) },
      { dasar: "faire", arti: "membuat/melakukan", pola: "tidak beraturan", catatan: "Juga buat cuaca: il fait beau (cuacanya cerah). Vous faites bunyinya tidak mengikuti pola tulisan.", forms: forms([["je", "fais"], ["tu", "fais"], ["il/elle", "fait"], ["nous", "faisons"], ["vous", "faites"], ["ils/elles", "font"]]) },
    ],
  },
  {
    code: "de", name: "Jerman",
    intro: "Jerman mengubah akhir kata kerja menurut orangnya. Pola beraturan: buang -en dari infinitif, tambah -e/-st/-t/-en/-t/-en. Tabel bentuk sekarang (Präsens).",
    verbs: [
      { dasar: "machen", arti: "membuat/melakukan", pola: "beraturan", catatan: "Contoh pola beraturan murni: akar mach- plus akhiran orang.", forms: forms([["ich (saya)", "mache"], ["du (kamu)", "machst"], ["er/sie/es (dia)", "macht"], ["wir (kami)", "machen"], ["ihr (kalian)", "macht"], ["sie/Sie (mereka/Anda)", "machen"]]) },
      { dasar: "lernen", arti: "belajar", pola: "beraturan", catatan: "Sama persis polanya dengan machen: lern- plus akhiran.", forms: forms([["ich", "lerne"], ["du", "lernst"], ["er/sie/es", "lernt"], ["wir", "lernen"], ["ihr", "lernt"], ["sie/Sie", "lernen"]]) },
      { dasar: "sein", arti: "adalah/ada", pola: "tidak beraturan", catatan: "Paling tidak beraturan di Jerman, tapi wajib hafal: ich bin, du bist, er ist.", forms: forms([["ich", "bin"], ["du", "bist"], ["er/sie/es", "ist"], ["wir", "sind"], ["ihr", "seid"], ["sie/Sie", "sind"]]) },
      { dasar: "haben", arti: "punya", pola: "tidak beraturan ringan", catatan: "Huruf b hilang di du/er: du hast, er hat. Juga kata bantu lampau: ich habe gelernt.", forms: forms([["ich", "habe"], ["du", "hast"], ["er/sie/es", "hat"], ["wir", "haben"], ["ihr", "habt"], ["sie/Sie", "haben"]]) },
      { dasar: "gehen", arti: "pergi", pola: "beraturan (sekarang)", catatan: "Sekarangnya beraturan; lampaunya tidak: ging, ist gegangen.", forms: forms([["ich", "gehe"], ["du", "gehst"], ["er/sie/es", "geht"], ["wir", "gehen"], ["ihr", "geht"], ["sie/Sie", "gehen"]]) },
      { dasar: "sprechen", arti: "berbicara", pola: "vokal berubah e→i", catatan: "Vokal akar berubah hanya di du dan er/sie/es: du sprichst, er spricht.", forms: forms([["ich", "spreche"], ["du", "sprichst"], ["er/sie/es", "spricht"], ["wir", "sprechen"], ["ihr", "sprecht"], ["sie/Sie", "sprechen"]]) },
      { dasar: "können", arti: "bisa", pola: "kata kerja modal", catatan: "Modal: ich/er sama (kann) tanpa akhiran, dan kata kerja utama pergi ke akhir kalimat dalam bentuk infinitif.", forms: forms([["ich", "kann"], ["du", "kannst"], ["er/sie/es", "kann"], ["wir", "können"], ["ihr", "könnt"], ["sie/Sie", "können"]]) },
    ],
  },
  {
    code: "ja", name: "Jepang",
    intro: "Jepang tidak mengubah kata kerja menurut orangnya sama sekali; yang berubah adalah tingkat kesopanan dan waktu. Tabel: bentuk kamus (biasa), bentuk -masu (sopan), bentuk -te (menyambung/meminta), bentuk -nai (negatif biasa), dan bentuk -ta (lampau biasa).",
    verbs: [
      { dasar: "食べる (taberu)", arti: "makan", pola: "ichidan (kelompok 2)", catatan: "Ichidan: buang る lalu tambah akhiran. Paling gampang dan teratur.", forms: forms([["bentuk kamus", "食べる taberu"], ["sopan -masu", "食べます tabemasu"], ["sambung -te", "食べて tabete"], ["negatif -nai", "食べない tabenai"], ["lampau -ta", "食べた tabeta"]]) },
      { dasar: "見る (miru)", arti: "melihat", pola: "ichidan (kelompok 2)", catatan: "Walau berakhir -iru, miru termasuk ichidan: cukup buang る.", forms: forms([["bentuk kamus", "見る miru"], ["sopan -masu", "見ます mimasu"], ["sambung -te", "見て mite"], ["negatif -nai", "見ない minai"], ["lampau -ta", "見た mita"]]) },
      { dasar: "飲む (nomu)", arti: "minum", pola: "godan (kelompok 1)", catatan: "Godan berakhir -mu: bentuk -te/-ta jadi -nde/-nda (飲んで, 飲んだ).", forms: forms([["bentuk kamus", "飲む nomu"], ["sopan -masu", "飲みます nomimasu"], ["sambung -te", "飲んで nonde"], ["negatif -nai", "飲まない nomanai"], ["lampau -ta", "飲んだ nonda"]]) },
      { dasar: "書く (kaku)", arti: "menulis", pola: "godan (kelompok 1)", catatan: "Godan berakhir -ku: bentuk -te/-ta jadi -ite/-ita (書いて, 書いた).", forms: forms([["bentuk kamus", "書く kaku"], ["sopan -masu", "書きます kakimasu"], ["sambung -te", "書いて kaite"], ["negatif -nai", "書かない kakanai"], ["lampau -ta", "書いた kaita"]]) },
      { dasar: "行く (iku)", arti: "pergi", pola: "godan pengecualian", catatan: "Pengecualian terkenal: bentuk -te/-ta bukan iite/iita, melainkan itte/itta.", forms: forms([["bentuk kamus", "行く iku"], ["sopan -masu", "行きます ikimasu"], ["sambung -te", "行って itte"], ["negatif -nai", "行かない ikanai"], ["lampau -ta", "行った itta"]]) },
      { dasar: "する (suru)", arti: "melakukan", pola: "tidak beraturan", catatan: "Menempel ke kata benda jadi kata kerja: 勉強する (belajar), 仕事する (bekerja).", forms: forms([["bentuk kamus", "する suru"], ["sopan -masu", "します shimasu"], ["sambung -te", "して shite"], ["negatif -nai", "しない shinai"], ["lampau -ta", "した shita"]]) },
      { dasar: "来る (kuru)", arti: "datang", pola: "tidak beraturan", catatan: "Akarnya berubah total: ku-, ki-, ko- tergantung bentuknya.", forms: forms([["bentuk kamus", "来る kuru"], ["sopan -masu", "来ます kimasu"], ["sambung -te", "来て kite"], ["negatif -nai", "来ない konai"], ["lampau -ta", "来た kita"]]) },
    ],
  },
  {
    code: "ar", name: "Arab",
    intro: "Arab membangun kata dari akar tiga huruf: ك-ت-ب (k-t-b) berhubungan dengan menulis. Tabel bentuk sekarang (mudhari') kata kerja sehat (huruf akarnya normal), dengan transliterasi. Awalan menandai orangnya: a- saya, ta- kamu/dia perempuan, ya- dia laki-laki, na- kami.",
    verbs: [
      { dasar: "كتب (kataba)", arti: "menulis", pola: "akar k-t-b, sehat", catatan: "Contoh pola dasar: awalan orang + ktub. Akar yang sama melahirkan كتاب (kitab/buku) dan كاتب (penulis).", forms: forms([["أنا saya", "أكتب aktubu"], ["أنتَ kamu (lk)", "تكتب taktubu"], ["أنتِ kamu (pr)", "تكتبين taktubina"], ["هو dia (lk)", "يكتب yaktubu"], ["هي dia (pr)", "تكتب taktubu"], ["نحن kami", "نكتب naktubu"], ["هم mereka (lk)", "يكتبون yaktubuna"]]) },
      { dasar: "ذهب (dzahaba)", arti: "pergi", pola: "akar dz-h-b, sehat", catatan: "Pola sama dengan kataba, vokal tengahnya a: yadzhabu.", forms: forms([["أنا saya", "أذهب adzhabu"], ["أنتَ kamu (lk)", "تذهب tadzhabu"], ["أنتِ kamu (pr)", "تذهبين tadzhabina"], ["هو dia (lk)", "يذهب yadzhabu"], ["هي dia (pr)", "تذهب tadzhabu"], ["نحن kami", "نذهب nadzhabu"], ["هم mereka (lk)", "يذهبون yadzhabuna"]]) },
      { dasar: "قرأ (qara'a)", arti: "membaca", pola: "akar q-r-', sehat", catatan: "Hamzah di akhir akar tetap ditulis: yaqra'u. Akar ini juga melahirkan قرآن (bacaan).", forms: forms([["أنا saya", "أقرأ aqra'u"], ["أنتَ kamu (lk)", "تقرأ taqra'u"], ["أنتِ kamu (pr)", "تقرئين taqra'ina"], ["هو dia (lk)", "يقرأ yaqra'u"], ["هي dia (pr)", "تقرأ taqra'u"], ["نحن kami", "نقرأ naqra'u"], ["هم mereka (lk)", "يقرأون yaqra'una"]]) },
      { dasar: "درس (darasa)", arti: "belajar", pola: "akar d-r-s, sehat", catatan: "Akar d-r-s melahirkan مدرسة (madrasah/sekolah) dan درس (pelajaran).", forms: forms([["أنا saya", "أدرس adrusu"], ["أنتَ kamu (lk)", "تدرس tadrusu"], ["أنتِ kamu (pr)", "تدرسين tadrusina"], ["هو dia (lk)", "يدرس yadrusu"], ["هي dia (pr)", "تدرس tadrusu"], ["نحن kami", "ندرس nadrusu"], ["هم mereka (lk)", "يدرسون yadrusuna"]]) },
      { dasar: "عمل ('amila)", arti: "bekerja", pola: "akar '-m-l, sehat", catatan: "Vokal tengah i di bentuk lampau ('amila) menjadi a di bentuk sekarang (ya'malu).", forms: forms([["أنا saya", "أعمل a'malu"], ["أنتَ kamu (lk)", "تعمل ta'malu"], ["أنتِ kamu (pr)", "تعملين ta'malina"], ["هو dia (lk)", "يعمل ya'malu"], ["هي dia (pr)", "تعمل ta'malu"], ["نحن kami", "نعمل na'malu"], ["هم mereka (lk)", "يعملون ya'maluna"]]) },
    ],
  },
];

export function konjugasiLanguage(code: string): KonjugasiLanguage {
  return KONJUGASI.find((l) => l.code === code) ?? KONJUGASI[0];
}

/** Saring kata kerja satu bahasa dari kata kunci (dasar/arti). */
export function searchKonjugasi(
  lang: KonjugasiLanguage,
  raw: string,
): KonjugasiVerb[] {
  const q = raw.trim().toLowerCase();
  if (!q) return lang.verbs;
  return lang.verbs.filter(
    (v) =>
      v.dasar.toLowerCase().includes(q) ||
      v.arti.toLowerCase().includes(q) ||
      v.forms.some((f) => f.form.toLowerCase().includes(q)),
  );
}

/* ---------------- Tes Level CEFR (Inggris) ---------------- */

export type CefrLevel = "A1" | "A2" | "B1" | "B2" | "C1";

export interface CefrQuestion {
  level: CefrLevel;
  /** Kalimat soal Bahasa Inggris dengan ___ sebagai rumpang. */
  soal: string;
  pilihan: string[];
  /** Indeks jawaban benar di pilihan. */
  jawaban: number;
  /** Penjelasan Bahasa Indonesia. */
  penjelasan: string;
}

export const CEFR_LEVELS: CefrLevel[] = ["A1", "A2", "B1", "B2", "C1"];

export const CEFR_QUESTIONS: CefrQuestion[] = [
  // A1 — dasar
  { level: "A1", soal: "She ___ a teacher.", pilihan: ["are", "is", "am", "be"], jawaban: 1, penjelasan: "Subjek she (dia perempuan) memakai is. Are untuk you/we/they, am hanya untuk I." },
  { level: "A1", soal: "I have two ___.", pilihan: ["child", "childs", "children", "childes"], jawaban: 2, penjelasan: "Jamak child tidak beraturan: children, bukan childs." },
  { level: "A1", soal: "___ you like coffee?", pilihan: ["Do", "Does", "Is", "Are"], jawaban: 0, penjelasan: "Pertanyaan present simple dengan you memakai Do. Does hanya untuk he/she/it." },
  { level: "A1", soal: "The book is ___ the table.", pilihan: ["in", "at", "on", "to"], jawaban: 2, penjelasan: "Benda di permukaan meja memakai on. In untuk di dalam wadah/ruang." },
  { level: "A1", soal: "Yesterday we ___ to school.", pilihan: ["go", "goes", "gone", "went"], jawaban: 3, penjelasan: "Yesterday menandai lampau, dan lampau go adalah went." },
  // A2 — dasar lanjut
  { level: "A2", soal: "I have lived here ___ 2020.", pilihan: ["for", "since", "from", "at"], jawaban: 1, penjelasan: "Since diikuti titik waktu (2020), for diikuti durasi (for three years)." },
  { level: "A2", soal: "She is taller ___ her sister.", pilihan: ["then", "that", "than", "to"], jawaban: 2, penjelasan: "Perbandingan lebih memakai than. Then artinya lalu/kemudian." },
  { level: "A2", soal: "We ___ TV when he called.", pilihan: ["watch", "watched", "watches", "were watching"], jawaban: 3, penjelasan: "Kegiatan yang sedang berlangsung saat kejadian lain menyela memakai past continuous: were watching." },
  { level: "A2", soal: "You ___ smoke here. It is forbidden.", pilihan: ["mustn't", "don't have to", "needn't", "wouldn't"], jawaban: 0, penjelasan: "Mustn't = dilarang. Don't have to/needn't artinya tidak wajib, bukan larangan." },
  { level: "A2", soal: "How ___ money do you need?", pilihan: ["many", "few", "much", "little"], jawaban: 2, penjelasan: "Money tidak terhitung, jadi how much. Many untuk benda terhitung jamak." },
  // B1 — menengah
  { level: "B1", soal: "If it rains tomorrow, we ___ at home.", pilihan: ["stay", "would stay", "will stay", "stayed"], jawaban: 2, penjelasan: "Conditional tipe 1 (kemungkinan nyata): If + present simple, will + kata kerja dasar." },
  { level: "B1", soal: "The report ___ yesterday.", pilihan: ["wrote", "was written", "has write", "is writing"], jawaban: 1, penjelasan: "Laporan menerima tindakan (pasif lampau): was + bentuk ketiga written." },
  { level: "B1", soal: "He denied ___ the money.", pilihan: ["take", "to take", "taking", "taken"], jawaban: 2, penjelasan: "Sesudah deny memakai bentuk -ing: denied taking." },
  { level: "B1", soal: "I look forward ___ you soon.", pilihan: ["to see", "see", "to seeing", "seen"], jawaban: 2, penjelasan: "Look forward to: to di sini kata depan, jadi diikuti -ing (to seeing), bukan infinitif." },
  { level: "B1", soal: "She speaks English ___ than I do.", pilihan: ["more fluent", "fluentlier", "most fluent", "more fluently"], jawaban: 3, penjelasan: "Yang dibandingkan cara bicara (kata keterangan), jadi more fluently, bukan more fluent." },
  // B2 — menengah atas
  { level: "B2", soal: "Hardly ___ the door when the phone rang.", pilihan: ["I had closed", "had I closed", "I close", "closed I"], jawaban: 1, penjelasan: "Sesudah Hardly di awal kalimat urutan dibalik seperti pertanyaan: Hardly had I closed..." },
  { level: "B2", soal: "The project, ___ budget was cut, still continued.", pilihan: ["that", "which", "who", "whose"], jawaban: 3, penjelasan: "Whose menunjukkan kepemilikan: anggaran milik proyek itu." },
  { level: "B2", soal: "He suggested that she ___ earlier.", pilihan: ["leaves", "leave", "left", "leaving"], jawaban: 1, penjelasan: "Sesudah suggest that memakai subjunctive: kata kerja dasar leave untuk semua subjek." },
  { level: "B2", soal: "By next year, they ___ the bridge.", pilihan: ["will finish", "finish", "will have finished", "have finish"], jawaban: 2, penjelasan: "By + waktu masa depan menandai selesai sebelum titik itu: future perfect will have finished." },
  { level: "B2", soal: "I'd rather you ___ smoke in here.", pilihan: ["don't", "won't", "not", "didn't"], jawaban: 3, penjelasan: "I'd rather + subjek lain memakai bentuk lampau untuk keinginan sekarang: I'd rather you didn't." },
  // C1 — mahir
  { level: "C1", soal: "___ the bad weather, the event was a success.", pilihan: ["Although", "Despite", "Because", "Unless"], jawaban: 1, penjelasan: "Despite diikuti frasa benda (the bad weather). Although harus diikuti kalimat lengkap." },
  { level: "C1", soal: "The findings ___ further research.", pilihan: ["call off", "call up", "call for", "call in"], jawaban: 2, penjelasan: "Call for artinya menuntut/memerlukan. Call off membatalkan, call up menelepon." },
  { level: "C1", soal: "She has an ___ for detail.", pilihan: ["ear", "eye", "nose", "hand"], jawaban: 1, penjelasan: "Idiom an eye for detail: jeli terhadap detail." },
  { level: "C1", soal: "No sooner had he arrived ___ it started to rain.", pilihan: ["when", "then", "than", "that"], jawaban: 2, penjelasan: "Pasangan tetap No sooner ... than. Bandingkan Hardly ... when." },
  { level: "C1", soal: "The proposal was met with ___ opposition.", pilihan: ["fiercely", "fierceness", "fierceful", "fierce"], jawaban: 3, penjelasan: "Sebelum kata benda opposition dibutuhkan kata sifat: fierce opposition (penentangan keras)." },
];

export interface CefrResult {
  totalBenar: number;
  totalSoal: number;
  perLevel: { level: CefrLevel; benar: number; soal: number }[];
  /** Level hasil, atau "Pra-A1" bila A1 pun belum tuntas. */
  level: CefrLevel | "Pra-A1";
  label: string;
  rekomendasi: string;
}

const CEFR_LABEL: Record<CefrResult["level"], string> = {
  "Pra-A1": "Pra-A1 · Pemula awal",
  A1: "A1 · Pemula",
  A2: "A2 · Dasar",
  B1: "B1 · Menengah",
  B2: "B2 · Menengah atas",
  C1: "C1 · Mahir",
};

const CEFR_REKOMENDASI: Record<CefrResult["level"], string> = {
  "Pra-A1": "Mulai dari fondasi: kata ganti, be (am/is/are), present simple, dan 300 kata paling sering. Pakai Fonetik IPA + Flashcard SRS tiap hari 10 menit.",
  A1: "Kuasai past simple, can/must, dan kata depan tempat/waktu. Target berikutnya A2: perbandingan, since/for, dan past continuous.",
  A2: "Naik ke B1: conditional tipe 1, kalimat pasif, dan pola kata kerja + -ing/to. Perbanyak membaca teks pendek dan simpan kata baru ke flashcard.",
  B1: "Naik ke B2: conditional tipe 2-3, reported speech, dan phrasal verb umum. Mulai menulis paragraf pendapat dan koreksi lewat Koreksi Kalimat.",
  B2: "Naik ke C1: inversi (Hardly/No sooner), subjunctive, kolokasi dan idiom. Baca artikel asli dan catat frasa utuh, bukan kata lepas.",
  C1: "Pertahankan dengan bacaan dan tulisan tingkat lanjut. Fokus ke nuansa: register formal-informal, kolokasi langka, dan gaya menulis.",
};

/** Nilai jawaban tes CEFR. Naik level selama benar >= 3 dari 5
 *  di level itu; berhenti di level pertama yang belum tuntas.
 *  answers[i] = indeks pilihan, -1/kosong = tidak dijawab. */
export function scoreCefr(answers: (number | null | undefined)[]): CefrResult {
  const perLevel = CEFR_LEVELS.map((level) => {
    const soalLevel = CEFR_QUESTIONS.filter((q) => q.level === level);
    const benar = soalLevel.filter((q) => {
      const idx = CEFR_QUESTIONS.indexOf(q);
      return answers[idx] === q.jawaban;
    }).length;
    return { level, benar, soal: soalLevel.length };
  });
  let level: CefrResult["level"] = "Pra-A1";
  for (const row of perLevel) {
    if (row.benar >= 3) level = row.level;
    else break;
  }
  const totalBenar = perLevel.reduce((n, r) => n + r.benar, 0);
  return {
    totalBenar,
    totalSoal: CEFR_QUESTIONS.length,
    perLevel,
    level,
    label: CEFR_LABEL[level],
    rekomendasi: CEFR_REKOMENDASI[level],
  };
}

/* ---------------- Koreksi kalimat: fallback lokal ---------------- */

export interface KoreksiLokal {
  hasil: string;
  /** Poin penjelasan Bahasa Indonesia. */
  poin: string[];
  berubah: boolean;
}

const EN_THIRD_PERSON: Record<string, string> = {
  go: "goes", do: "does", have: "has", say: "says", make: "makes",
  take: "takes", come: "comes", see: "sees", know: "knows",
  get: "gets", give: "gives", think: "thinks", want: "wants",
  need: "needs", like: "likes", work: "works", play: "plays",
  read: "reads", write: "writes", speak: "speaks", learn: "learns",
  study: "studies", watch: "watches", teach: "teaches",
};

const EN_DID_BASE: Record<string, string> = {
  went: "go", did: "do", had: "have", said: "say", made: "make",
  took: "take", came: "come", saw: "see", knew: "know",
  got: "get", gave: "give", thought: "think", wrote: "write",
  spoke: "speak", read: "read", bought: "buy", brought: "bring",
};

function preserveCase(original: string, replacement: string): string {
  return original[0] === original[0]?.toUpperCase()
    ? replacement[0].toUpperCase() + replacement.slice(1)
    : replacement;
}

/** Pemeriksaan lokal sederhana (tanpa AI): pola kesalahan
 *  Inggris yang paling umum + kerapian dasar semua bahasa.
 *  Bukan pengganti AI; poinnya jujur menyebut batasnya. */
export function koreksiLokal(text: string, language: string): KoreksiLokal {
  const poin: string[] = [];
  let hasil = text.trim().replace(/\s+/g, " ");
  if (hasil !== text.trim()) {
    poin.push("Spasi ganda dirapikan jadi satu spasi.");
  }

  if (language === "en") {
    // don't/doesn't harus cocok subjeknya.
    hasil = hasil.replace(/\b(he|she|it)\s+don't\b/gi, (m, subj) => {
      poin.push(`Subjek ${subj.toLowerCase()} memakai doesn't, bukan don't.`);
      return `${subj} doesn't`;
    });
    hasil = hasil.replace(/\b(I|you|we|they)\s+doesn't\b/gi, (m, subj) => {
      poin.push(`Subjek ${subj.toLowerCase()} memakai don't, bukan doesn't.`);
      return `${subj} don't`;
    });
    // Penanda lampau (yesterday, last night, ... ago): kata
    // kerja present diubah ke bentuk lampau, don't/doesn't
    // jadi didn't. Tanpa ini "I goes ... yesterday and he
    // don't know" cuma separuh terkoreksi.
    if (/\b(yesterday|last\s+(night|week|month|year)|\d+\s+(days?|weeks?|months?|years?)\s+ago)\b/i.test(hasil)) {
      const PAST: Record<string, string> = {
        go: "went", goes: "went", do: "did", does: "did",
        have: "had", has: "had", is: "was", are: "were",
        "don't": "didn't", "doesn't": "didn't",
        eat: "ate", eats: "ate", see: "saw", sees: "saw",
        come: "came", comes: "came", take: "took", takes: "took",
        make: "made", makes: "made", say: "said", says: "said",
        know: "knew", knows: "knew", get: "got", gets: "got",
        give: "gave", gives: "gave", think: "thought", thinks: "thought",
        write: "wrote", writes: "wrote", speak: "spoke", speaks: "spoke",
        buy: "bought", buys: "bought", bring: "brought", brings: "brought",
        study: "studied", studies: "studied", watch: "watched", watches: "watched",
        work: "worked", works: "worked", play: "played", plays: "played",
        learn: "learned", learns: "learned", want: "wanted", wants: "wanted",
        need: "needed", needs: "needed", like: "liked", likes: "liked",
        teach: "taught", teaches: "taught", read: "read", reads: "read",
      };
      hasil = hasil.replace(/\b([a-z]+(?:'[a-z]+)?)\b/gi, (m) => {
        const fixed = PAST[m.toLowerCase()];
        if (!fixed || fixed === m.toLowerCase()) return m;
        poin.push(`Ada penanda waktu lampau, jadi "${m}" menjadi "${fixed}".`);
        return preserveCase(m, fixed);
      });
    }
    // I goes/has/does -> I go/have/do
    hasil = hasil.replace(/\b(I)\s+(goes|does|has)\b/gi, (m, subj, verb) => {
      const base = verb.toLowerCase() === "goes" ? "go"
        : verb.toLowerCase() === "does" ? "do" : "have";
      poin.push(`Subjek I memakai kata kerja dasar: "${m}" menjadi "I ${base}".`);
      return `${subj} ${base}`;
    });
    // he/she/it + kata kerja dasar -> bentuk -s
    hasil = hasil.replace(
      /\b(he|she|it)\s+([a-z]+)\b/gi,
      (m, subj: string, verb: string) => {
        const fixed = EN_THIRD_PERSON[verb.toLowerCase()];
        if (!fixed) return m;
        poin.push(`Subjek ${subj.toLowerCase()} (orang ketiga tunggal) kata kerjanya tambah -s/-es: "${verb}" menjadi "${fixed}".`);
        return `${subj} ${preserveCase(verb, fixed)}`;
      },
    );
    // did went / did you went -> did (you) go
    hasil = hasil.replace(
      /\bdid(n't|\s+not)?\s+(you\s+|he\s+|she\s+|it\s+|we\s+|they\s+|i\s+)?([a-z]+)\b/gi,
      (m, not, subj, verb) => {
        const base = EN_DID_BASE[verb.toLowerCase()];
        if (!base || base === verb.toLowerCase()) return m;
        const fixed = `did${not === "n't" ? "n't" : not ? " not" : ""} ${subj ?? ""}${base}`;
        poin.push(`Sesudah did kata kerja kembali ke bentuk dasar: "${m.trim()}" menjadi "${fixed}".`);
        return preserveCase(m, fixed);
      },
    );
    // more better / more easier
    hasil = hasil.replace(/\bmore\s+(better|easier|faster|bigger|smaller|happier)\b/gi, (m, comp) => {
      poin.push(`Perbandingan ganda tidak dipakai: "${m}" cukup "${comp}".`);
      return comp;
    });
    // a + bunyi vokal -> an (kasar: huruf vokal awal)
    hasil = hasil.replace(/\ba\s+([aeiou][a-z]*)\b/gi, (m, word) => {
      if (/^(uni|use|user|euro|one|once)/i.test(word)) return m;
      poin.push(`Sebelum bunyi vokal memakai an: "${m}" menjadi "an ${word}".`);
      return `an ${word}`;
    });
    // Jamak tidak beraturan yang sering salah
    const irregular: Record<string, string> = {
      childs: "children", peoples: "people", informations: "information",
      advices: "advice", furnitures: "furniture", sheeps: "sheep",
      mans: "men", womans: "women", tooths: "teeth", foots: "feet",
    };
    hasil = hasil.replace(/\b([a-z]+)\b/gi, (m) => {
      const fixed = irregular[m.toLowerCase()];
      if (!fixed) return m;
      poin.push(`Bentuk jamak "${m}" tidak ada; yang benar "${fixed}".`);
      return preserveCase(m, fixed);
    });
    // I am go -> I go / I am going (pilih going, beri tahu)
    hasil = hasil.replace(/\b(am|is|are)\s+(go|come|read|write|study|work|play)\b/gi, (m, be, verb) => {
      const ing = verb.toLowerCase() === "come" ? "coming"
        : verb.toLowerCase() === "write" ? "writing"
        : verb.toLowerCase() + "ing";
      poin.push(`Sesudah ${be.toLowerCase()} kata kerja memakai -ing untuk kegiatan berlangsung: "${m}" menjadi "${be} ${ing}". Bila maksudnya kebiasaan, pakai tanpa ${be.toLowerCase()}.`);
      return `${be} ${ing}`;
    });
  }

  // Kerapian dasar semua bahasa Latin.
  if (/^[a-zà-ÿ]/.test(hasil)) {
    hasil = hasil[0].toUpperCase() + hasil.slice(1);
    poin.push("Awal kalimat memakai huruf kapital.");
  }
  hasil = hasil.replace(/\s+([,.!?;:])/g, "$1");
  if (hasil && !/[.!?…]["'”’)]?$/.test(hasil)) {
    hasil += ".";
    poin.push("Akhir kalimat diberi tanda titik.");
  }

  const berubah = hasil !== text.trim();
  if (!berubah) {
    poin.push(
      language === "en"
        ? "Pemeriksaan lokal tidak menemukan kesalahan pola umum. Ini bukan jaminan kalimatnya sempurna; AI bisa memeriksa lebih dalam."
        : "Pemeriksaan lokal untuk bahasa ini hanya mengecek kerapian dasar (kapital, spasi, tanda akhir). Tata bahasanya belum diperiksa; pakai AI untuk koreksi penuh.",
    );
  } else if (language !== "en") {
    poin.push("Catatan: pemeriksaan lokal bahasa ini hanya kerapian dasar; tata bahasa belum diperiksa.");
  }
  return { hasil, poin, berubah };
}

/** Parse balasan AI koreksi format Hasil:/Penjelasan: dari
 *  backend. Gagal parse -> seluruh teks jadi penjelasan. */
export function parseKoreksiAi(reply: string): { hasil: string; poin: string[] } {
  const clean = reply.replace(/\*\*/g, "").trim();
  const hasilMatch = clean.match(/Hasil:\s*([\s\S]*?)(?:\nPenjelasan:|$)/i);
  const poinMatch = clean.match(/Penjelasan:\s*([\s\S]*)$/i);
  const hasil = (hasilMatch?.[1] ?? "").trim();
  const poin = (poinMatch?.[1] ?? "")
    .split("\n")
    .map((line) => line.replace(/^[-•]\s*/, "").trim())
    .filter(Boolean);
  if (!hasil && poin.length === 0) {
    return { hasil: "", poin: clean ? [clean] : [] };
  }
  return { hasil, poin };
}
