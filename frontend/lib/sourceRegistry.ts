// Registry sumber data terbuka AKSPEN RUSA (Area E, 2026-12-27).
//
// Satu sumber kebenaran lisensi/atribusi buat dataset bahasa
// dan kepenulisan/sastra saja. Dokumen manusia: docs/sumber-data-terbuka.md.
// Panel dataset (akspen-api-panel) menyalin ringkasannya ke
// endpoint /v1/sources; jaga keduanya sinkron saat menambah.
//
// ATURAN UI MEMBER (Rizieq): tidak ada link/embed ke sumber asli
// di UI member. Data yang lisensinya mengizinkan diunduh lalu
// disajikan native dari API panel AKSPEN / subset lokal. Atribusi
// di UI member cukup TEKS nama sumber. Field `url` di sini hanya
// untuk audit internal admin (SourceRegistryAdmin), jangan pernah
// dirender ke member.
//
// Status:
// - subset-aktif: sebagian data sudah disajikan native sekarang.
// - cache-panel: boleh diunduh berkala, disimpan panel, disajikan
//   native dengan atribusi teks.
// - siap-ingest: lisensi jelas, belum diunduh; tahap berikutnya.
// - referensi-admin: hanya rujukan fakta/link internal admin;
//   teks/gambar aslinya tidak disalin ke member.
// - izin-perlu: jangan perluas pemakaian sebelum izin tertulis.
// - jangan-pakai: dilarang untuk pola pakai yang dicatat di risk.

export type SourceCategory =
  | "Kamus & Leksikon"
  | "Korpus & Contoh Kalimat"
  | "Audio & Pengucapan"
  | "Konjugasi & Morfologi"
  | "Sastra Domain Publik"
  | "Bahasa Daerah & Aksara";

export type SourceStatus =
  | "subset-aktif"
  | "cache-panel"
  | "siap-ingest"
  | "referensi-admin"
  | "izin-perlu"
  | "jangan-pakai";

export type SourceAccess = "api" | "dataset" | "api+dataset" | "manual";

export interface OpenSource {
  id: string;
  name: string;
  category: SourceCategory;
  /** URL audit internal admin saja. DILARANG tampil di UI member. */
  url: string;
  license: string;
  /** Teks atribusi yang boleh tampil ke member (tanpa link). */
  attribution: string;
  access: SourceAccess;
  accessNote: string;
  status: SourceStatus;
  coverage: string;
  risk: string;
  verifiedAt: string;
}

const V = "2026-12-27";

export const SOURCE_REGISTRY: OpenSource[] = [
  {
    id: "wiktionary-kaikki",
    name: "Wiktionary via Kaikki/Wiktextract",
    category: "Kamus & Leksikon",
    url: "https://kaikki.org/dictionary/",
    license: "CC BY-SA 4.0 (teks Wiktionary, dual GFDL)",
    attribution: "Data: Wiktionary contributors via Kaikki/Wiktextract, CC BY-SA 4.0.",
    access: "dataset",
    accessNote: "Unduh JSONL per bahasa dari kaikki.org; subset yang diizinkan hanya Indonesia (id) + Inggris (en) disimpan panel/VPS; jangan scrape halaman.",
    status: "subset-aktif",
    coverage: "Subset id/en: kamus, IPA, bentuk kata, etimologi. Bahasa lain di luar subset tidak di-ingest batch ini.",
    risk: "ShareAlike: dataset turunan yang disebar wajib CC BY-SA 4.0; audio per berkas cek lisensinya sendiri.",
    verifiedAt: V,
  },
  {
    id: "kbbi-lokal",
    name: "KBBI dataset lokal (Badan Bahasa)",
    category: "Kamus & Leksikon",
    url: "https://kbbi.kemdikbud.go.id/",
    license: "Tidak ada lisensi terbuka terverifikasi; data © Badan Pengembangan dan Pembinaan Bahasa",
    attribution: "Data kamus © Badan Pengembangan dan Pembinaan Bahasa.",
    access: "dataset",
    accessNote: "Keputusan Rizieq: KBBI tetap dipakai. Dataset lokal existing dipertahankan, atribusi Badan Bahasa di halaman Kredit dan Lisensi, JANGAN scrape/tambah isi KBBI baru. Kill switch kbbi-lokal siap bila pemilik minta copot.",
    status: "izin-perlu",
    coverage: "54 ribu entri KBBI + sinonim/antonim/baku yang sudah jalan.",
    risk: "RISIKO TERTINGGI di registry: repo perantara tanpa lisensi jelas. Keputusan Rizieq: tetap dipakai, jangan dihapus sepihak, jangan diperluas/scrape baru. Prosedur takedown + kill switch di Kredit dan Lisensi; izin tertulis Badan Bahasa tetap jalur aman.",
    verifiedAt: V,
  },
  {
    id: "open-english-wordnet",
    name: "Open English WordNet",
    category: "Kamus & Leksikon",
    url: "https://github.com/globalwordnet/english-wordnet",
    license: "CC BY 4.0 (+ lisensi Princeton WordNet untuk data dasar)",
    attribution: "Data: Open English WordNet team & Princeton WordNet, CC BY 4.0.",
    access: "api+dataset",
    accessNote: "Rilis tahunan JSON/LMF/RDF + JSON API en-word.net; unduh rilis, subset panel.",
    status: "siap-ingest",
    coverage: "Sinset Inggris: definisi, relasi hipernim/antonim, contoh, pelafalan sebagian.",
    risk: "Atribusi wajib ke dua pihak; jangan hapus notice Princeton.",
    verifiedAt: V,
  },
  {
    id: "freedict",
    name: "FreeDict",
    category: "Kamus & Leksikon",
    url: "https://freedict.org/documentation/",
    license: "Per kamus: mayoritas GPL, sebagian CC BY-SA / lisensi sumber asal (cek header TEI)",
    attribution: "Data: FreeDict contributors, lisensi sesuai kamus yang dipakai.",
    access: "api+dataset",
    accessNote: "API metadata JSON/XML untuk daftar unduhan; isi kamus TEI XML per pasangan bahasa.",
    status: "siap-ingest",
    coverage: "Kamus dwibahasa banyak pasangan bahasa.",
    risk: "GPL pada data: bundel wajib sertakan lisensi + sediakan sumber; pilih kamus CC BY-SA bila ingin hindari GPL.",
    verifiedAt: V,
  },
  {
    id: "concepticon",
    name: "Concepticon (CLLD)",
    category: "Bahasa Daerah & Aksara",
    url: "https://concepticon.clld.org/",
    license: "CC BY 4.0",
    attribution: "Data: Concepticon, Max Planck Institute for Evolutionary Anthropology, CC BY 4.0.",
    access: "dataset",
    accessNote: "Unduh CLDF/Zenodo (conceptset.json), subset konsep dasar panel.",
    status: "siap-ingest",
    coverage: "Katalog konsep baku untuk membandingkan kosakata antar bahasa.",
    risk: "Publikasi sumber yang tertaut tetap hak masing-masing; yang CC BY hanya data kurasi Concepticon.",
    verifiedAt: V,
  },
  {
    id: "ids",
    name: "Intercontinental Dictionary Series (IDS)",
    category: "Bahasa Daerah & Aksara",
    url: "https://ids.clld.org/",
    license: "CC BY 4.0",
    attribution: "Data: Key & Comrie (eds.), Intercontinental Dictionary Series, CC BY 4.0.",
    access: "dataset",
    accessNote: "CLDF dari GitHub/Zenodo; ambil daftar kata bahasa Indonesia & daerah yang tersedia.",
    status: "siap-ingest",
    coverage: "Daftar kata sebanding s.d. 1.310 konsep per bahasa, ratusan bahasa dunia.",
    risk: "Cakupan bahasa daerah Indonesia terbatas; jangan klaim lengkap.",
    verifiedAt: V,
  },
  {
    id: "lexibank-abvd",
    name: "Lexibank / ABVD (Austronesian Basic Vocabulary)",
    category: "Bahasa Daerah & Aksara",
    url: "https://github.com/lexibank/abvd",
    license: "CC BY 4.0 (semua dataset Lexibank)",
    attribution: "Data: Greenhill, Blust & Gray, ABVD via Lexibank, CC BY 4.0.",
    access: "dataset",
    accessNote: "CLDF per dataset dari GitHub/Zenodo; subset bahasa Austronesia/Nusantara ke panel.",
    status: "siap-ingest",
    coverage: "Kosakata dasar + penilaian kognat ~1.900 bahasa Austronesia; Lexibank total 100+ dataset.",
    risk: "Sitir dataset + versi DOI yang dipakai; bentuk kata ortografi sumber beragam.",
    verifiedAt: V,
  },
  {
    id: "tatoeba",
    name: "Tatoeba",
    category: "Korpus & Contoh Kalimat",
    url: "https://tatoeba.org/en/downloads",
    license: "Teks CC BY 2.0 FR (sebagian CC0 1.0); audio per kontributor",
    attribution: "Contoh kalimat: Tatoeba contributors, CC BY 2.0 FR.",
    access: "dataset",
    accessNote: "Unduhan mingguan CSV/TSV; filter bahasa Indonesia/daerah/asing, simpan subset + id kalimat + nama penulis per kalimat untuk atribusi teks native (tanpa link/embed ke member).",
    status: "siap-ingest",
    coverage: "Jutaan kalimat contoh + terjemahan antar bahasa, sebagian ber-audio.",
    risk: "Teks CC BY: wajib atribusi Tatoeba + penulis kalimat + lisensi per record. Audio di luar fokus batch ini; lisensi per berkas, kosong = tidak boleh dipakai.",
    verifiedAt: V,
  },
  {
    id: "universal-dependencies",
    name: "Universal Dependencies (UD)",
    category: "Korpus & Contoh Kalimat",
    url: "https://universaldependencies.org/",
    license: "Per treebank: Indonesian-GSD & English-EWT CC BY-SA 4.0; English-GUM mengandung NC, DILARANG ingest",
    attribution: "Data: Universal Dependencies contributors, CC BY-SA 4.0.",
    access: "dataset",
    accessNote: "Hanya Indonesian-GSD + English-EWT (CC BY-SA 4.0). Hindari English-GUM (NC) dan treebank NC lain. Contoh kalimat beranotasi SPOK + konkordansi KWIC hanya dari korpus berlisensi ini/Tatoeba.",
    status: "siap-ingest",
    coverage: "Korpus beranotasi sintaksis: Indonesia, Jawa, Gorontalo, ratusan bahasa lain.",
    risk: "Lisensi beda per treebank; NC = jangan ingest. Cek lisensi treebank persis sebelum ingest, catat provenance per record.",
    verifiedAt: V,
  },
  {
    id: "unimorph",
    name: "UniMorph",
    category: "Konjugasi & Morfologi",
    url: "https://unimorph.github.io/",
    license: "Umumnya CC BY-SA 3.0, TETAPI lisensi per bahasa (ind/eng wajib dicek satu-satu sebelum ingest)",
    attribution: "Data: UniMorph contributors, CC BY-SA 3.0.",
    access: "dataset",
    accessNote: "TSV per bahasa dari GitHub unimorph/<kode>; cek file lisensi repo ind dan eng terpisah, catat versi+lisensi persisnya; bahasa berlisensi NC/ND jangan ingest.",
    status: "siap-ingest",
    coverage: "Tabel infleksi/konjugasi ratusan bahasa dengan skema fitur seragam.",
    risk: "Sebagian turunan Wiktionary; ShareAlike, pisahkan dataset turunan SA dari data non-SA. Lisensi ind/eng belum terverifikasi per repo = belum boleh ingest.",
    verifiedAt: V,
  },
  {
    id: "common-voice",
    name: "Mozilla Common Voice",
    category: "Audio & Pengucapan",
    url: "https://commonvoice.mozilla.org/",
    license: "CC0 1.0, TETAPI syarat akses melarang re-host/mirror dataset",
    attribution: "Audio: Mozilla Common Voice contributors, CC0 1.0.",
    access: "dataset",
    accessNote: "Sejak 2025-10-31 hanya via Mozilla Data Collective (akun + setuju syarat).",
    status: "referensi-admin",
    coverage: "Rekaman baca kalimat ratusan bahasa incl. Indonesia.",
    risk: "JANGAN mirror/re-host ke panel: syarat Mozilla melarangnya walau CC0. Dilarang identifikasi penutur & kloning suara. Pakai hanya bila pola akses resmi disetujui Rizieq.",
    verifiedAt: V,
  },
  {
    id: "librivox",
    name: "LibriVox",
    category: "Audio & Pengucapan",
    url: "https://librivox.org/",
    license: "Domain publik (rekaman + teks dasar PD di AS)",
    attribution: "Audio: LibriVox volunteers, domain publik.",
    access: "api",
    accessNote: "API katalog (maks 500 record/request, pakai offset); unduh berkas terpilih, sajikan native.",
    status: "siap-ingest",
    coverage: "Audiobook karya domain publik banyak bahasa.",
    risk: "Status PD berbasis hukum AS; terjemahan modern bisa masih berhak cipta di Indonesia, cek per judul.",
    verifiedAt: V,
  },
  {
    id: "project-gutenberg",
    name: "Project Gutenberg",
    category: "Sastra Domain Publik",
    url: "https://www.gutenberg.org/policy/permission.html",
    license: "Teks domain publik di AS; nama/header Gutenberg bukan PD",
    attribution: "Teks: Project Gutenberg, domain publik.",
    access: "dataset",
    accessNote: "Ambil dari mirror/katalog, bukan scrape situs utama; BUANG header/footer Gutenberg, kurasi manual per judul, cek pengarang wafat >70 tahun (hidup+70 Indonesia) sebelum publish.",
    status: "siap-ingest",
    coverage: "Puluhan ribu ebook sastra klasik domain publik incl. sebagian Melayu/Indonesia lama.",
    risk: "PD AS belum tentu PD Indonesia (life+70); cek tahun wafat pengarang per judul sebelum publish.",
    verifiedAt: V,
  },
  {
    id: "wikisource",
    name: "Wikisumber Indonesia (Wikisource)",
    category: "Sastra Domain Publik",
    url: "https://wikisource.org/wiki/Help:Copyright",
    license: "Karya PD atau CC BY-SA 4.0 per halaman; kontribusi editor CC BY-SA 4.0 + GFDL",
    attribution: "Teks: Wikisource contributors, lisensi sesuai halaman karya.",
    access: "api+dataset",
    accessNote: "Fokus Wikisumber Indonesia: saring hanya sastra domain publik (pengarang hidup+70), simpan tag lisensi per karya; teks CC BY-SA dipisah sebagai dataset ShareAlike.",
    status: "siap-ingest",
    coverage: "Teks sumber & sastra klasik banyak bahasa, incl. edisi Indonesia/Melayu.",
    risk: "Fair use dilarang di Wikisource tapi tag bisa salah; verifikasi PD di Indonesia per karya.",
    verifiedAt: V,
  },
  {
    id: "standard-ebooks",
    name: "Standard Ebooks",
    category: "Sastra Domain Publik",
    url: "https://standardebooks.org/",
    license: "Kontribusi editor CC0 1.0; teks dasar PD AS",
    attribution: "Edisi: Standard Ebooks contributors, CC0 1.0.",
    access: "dataset",
    accessNote: "Unduh ebook per judul; metadata & markup CC0.",
    status: "siap-ingest",
    coverage: "Edisi rapi sastra klasik, terutama Inggris (sumber CC0 utama untuk teks Inggris).",
    risk: "CC0 tidak mengubah status teks dasar di luar AS; cek per judul.",
    verifiedAt: V,
  },
  {
    id: "internet-archive",
    name: "Internet Archive",
    category: "Sastra Domain Publik",
    url: "https://archive.org/developers/",
    license: "Per item: PD/CC/lending; baca licenseurl & rights di metadata",
    attribution: "Sumber: Internet Archive, lisensi sesuai item.",
    access: "api",
    accessNote: "AdvancedSearch + metadata API tanpa kunci; hanya item licenseurl PD/CC terbuka.",
    status: "referensi-admin",
    coverage: "Buku dan audio sastra domain publik dari unggahan publik & koleksi mitra.",
    risk: "Item lending/restricted DILARANG disalin; metadata unggahan bisa salah klaim lisensi, verifikasi manual.",
    verifiedAt: V,
  },
  {
    id: "wikiquote",
    name: "Wikiquote",
    category: "Sastra Domain Publik",
    url: "https://en.wikiquote.org/wiki/Wikiquote:Copyrights",
    license: "CC BY-SA 4.0 + GFDL (teks kontributor); kutipan pendek karya PD bebas, karya berhak cipta hanya kutipan pendek wajar",
    attribution: "Kutipan: Wikiquote contributors, CC BY-SA 4.0.",
    access: "api+dataset",
    accessNote: "Bank kutipan hanya penulis domain publik terverifikasi (hidup+70) dengan sumber primer terverifikasi per kutipan; kutipan populer tanpa sumber dibuang.",
    status: "siap-ingest",
    coverage: "Kutipan bertema dan per penulis dalam banyak bahasa, incl. sastra klasik.",
    risk: "Atribusi populer sering salah sumber; kutipan tanpa sumber primer wajib ditandai atribusi populer atau dibuang.",
    verifiedAt: V,
  },
  {
    id: "leipzig-corpora",
    name: "Leipzig Corpora Collection",
    category: "Korpus & Contoh Kalimat",
    url: "https://wortschatz.uni-leipzig.de/en/download",
    license: "AMBIGU: halaman unduhan menyebut CC BY, tetapi kalimat asal web/berita haknya tidak jelas",
    attribution: "Data korpus: Leipzig Corpora Collection, CC BY 4.0.",
    access: "dataset",
    accessNote: "JANGAN INGEST (audit Mel1): lisensi ambigu. Jangan unduh/simpan korpus, kalimat, frekuensi, maupun kolokasi Leipzig sampai ada kejelasan lisensi tertulis.",
    status: "jangan-pakai",
    coverage: "Korpus kalimat berita/web/wiki ratusan bahasa (tidak dipakai).",
    risk: "JANGAN INGEST: lisensi ambigu + kalimat asal web/berita berhak cipta pihak ketiga. Pengganti frekuensi: wordfreq; kolokasi: Google Books Ngram/Tatoeba/UD.",
    verifiedAt: V,
  },
  {
    id: "wikidata",
    name: "Wikidata",
    category: "Kamus & Leksikon",
    url: "https://www.wikidata.org/wiki/Wikidata:Data_access",
    license: "CC0 1.0 (seluruh data)",
    attribution: "Data: Wikidata contributors, CC0 1.0.",
    access: "api+dataset",
    accessNote: "SPARQL/REST/dump; query subset bahasa, aksara, dan leksem Indonesia/daerah, cache hasil ke panel.",
    status: "cache-panel",
    coverage: "Fakta terstruktur bahasa: bahasa, aksara, leksem, dan penulis karya domain publik.",
    risk: "Data bisa vandal/salah; User-Agent jelas + jangan hajar endpoint, cache agresif.",
    verifiedAt: V,
  },
  {
    id: "wikimedia-commons",
    name: "Wikimedia Commons",
    category: "Audio & Pengucapan",
    url: "https://commons.wikimedia.org/wiki/Licensing",
    license: "Per berkas: PD/CC0/CC BY/CC BY-SA (NC/ND tidak diterima Commons)",
    attribution: "Media: Wikimedia Commons, lisensi & pembuat sesuai berkas.",
    access: "api",
    accessNote: "API imageinfo extmetadata untuk lisensi/pembuat; unduh berkas terpilih, sajikan native + atribusi teks.",
    status: "siap-ingest",
    coverage: "Audio pengucapan (Lingua Libre), contoh aksara, dan ilustrasi karya sastra domain publik.",
    risk: "Wajib simpan lisensi+pembuat per berkas; Commons tidak menjamin kebenaran tag.",
    verifiedAt: V,
  },
  {
    id: "glottolog",
    name: "Glottolog",
    category: "Bahasa Daerah & Aksara",
    url: "https://glottolog.org/",
    license: "CC BY 4.0",
    attribution: "Data: Hammarström, Forkel, Haspelmath & Bank, Glottolog, CC BY 4.0.",
    access: "dataset",
    accessNote: "Unduh CLDF/CSV/Zenodo; subset bahasa Indonesia + rumpun + status keterancaman.",
    status: "siap-ingest",
    coverage: "Katalog bahasa dunia: klasifikasi, kode ISO/Glottocode, bibliografi.",
    risk: "Sitir versi Glottolog yang dipakai; koordinat titik bukan wilayah tutur persis.",
    verifiedAt: V,
  },
  {
    id: "grambank",
    name: "Grambank",
    category: "Bahasa Daerah & Aksara",
    url: "https://grambank.clld.org/",
    license: "CC BY 4.0",
    attribution: "Data: Skirgård dkk., Grambank, CC BY 4.0.",
    access: "dataset",
    accessNote: "CLDF dari GitHub/Zenodo; fitur gramatikal bahasa daerah untuk perbandingan.",
    status: "siap-ingest",
    coverage: "195 fitur gramatikal ~2.400 bahasa.",
    risk: "Sitir versi + paper; nilai fitur hasil koding sumber sekunder.",
    verifiedAt: V,
  },
  {
    id: "wals",
    name: "WALS (World Atlas of Language Structures)",
    category: "Bahasa Daerah & Aksara",
    url: "https://wals.info/",
    license: "CC BY 4.0 (rilis CLDF)",
    attribution: "Data: Dryer & Haspelmath (eds.), WALS, CC BY 4.0.",
    access: "dataset",
    accessNote: "CLDF dari GitHub/Zenodo; subset fitur tipologi bahasa Nusantara.",
    status: "siap-ingest",
    coverage: "Fitur struktur bahasa ~2.600 bahasa: urutan kata, morfologi, fonologi.",
    risk: "Data lama sebagian; sandingkan dengan Grambank/Glottolog.",
    verifiedAt: V,
  },
  {
    id: "phoible",
    name: "PHOIBLE",
    category: "Audio & Pengucapan",
    url: "https://phoible.org/",
    license: "Data CC BY-SA 3.0 (situs 2.0); repo CLDF menyebut CC BY 4.0, pakai yang lebih ketat",
    attribution: "Data: Moran & McCloy (eds.), PHOIBLE, CC BY-SA 3.0.",
    access: "dataset",
    accessNote: "CSV/CLDF unduhan; inventaris fonem bahasa daerah untuk tools IPA.",
    status: "siap-ingest",
    coverage: "Inventaris fonem 2.000+ bahasa dari deskripsi terbit.",
    risk: "Dua pernyataan lisensi berbeda; perlakukan ShareAlike + kredit sumber inventaris asli.",
    verifiedAt: V,
  },
  {
    id: "unicode-cldr",
    name: "Unicode CLDR + UCD",
    category: "Bahasa Daerah & Aksara",
    url: "https://cldr.unicode.org/",
    license: "Unicode License v3 (permisif, sertakan notice)",
    attribution: "Data: Unicode, Inc., Unicode License v3.",
    access: "dataset",
    accessNote: "Unduh CLDR JSON/XML + UCD; nama bahasa/aksara, aturan jamak, transliterasi.",
    status: "siap-ingest",
    coverage: "Nama lokal bahasa/aksara/wilayah, format tanggal/angka, data karakter aksara Nusantara di Unicode.",
    risk: "Sertakan copyright+permission notice Unicode di dokumentasi dataset.",
    verifiedAt: V,
  },
  {
    id: "etymdb",
    name: "EtymDB 2.0",
    category: "Kamus & Leksikon",
    url: "https://github.com/clefourrier/EtymDB",
    license: "CC BY-SA (versi 2.0; versi lain bisa NC, wajib pin versi)",
    attribution: "Data: EtymDB 2.0 (Fourrier & Sagot) dari Wiktionary, CC BY-SA.",
    access: "dataset",
    accessNote: "Pin versi 2.0 persis; filter relasi hanya id/en/Melayu/Sanskerta/Arab/Belanda/Portugis/Latin/Yunani. Versi berlisensi NC (mis. 2.1) jangan ingest.",
    status: "siap-ingest",
    coverage: "Relasi etimologi antar leksem hasil ekstraksi Wiktionary.",
    risk: "ShareAlike: pisahkan dataset turunan. Cek lisensi file rilis yang diunduh, jangan asal ambil versi terbaru.",
    verifiedAt: V,
  },
  {
    id: "wordfreq",
    name: "wordfreq",
    category: "Korpus & Contoh Kalimat",
    url: "https://github.com/rspeer/wordfreq",
    license: "CC BY-SA 4.0 (data frekuensi)",
    attribution: "Data frekuensi: wordfreq (Robyn Speer), CC BY-SA 4.0.",
    access: "dataset",
    accessNote: "Ambil daftar frekuensi top 30-60 ribu kata per bahasa yang relevan (id/en dulu), simpan subset panel.",
    status: "siap-ingest",
    coverage: "Frekuensi kata banyak bahasa dari gabungan korpus terbuka.",
    risk: "ShareAlike untuk dataset turunan; frekuensi adalah estimasi gabungan, labeli sebagai relatif.",
    verifiedAt: V,
  },
  {
    id: "google-books-ngram",
    name: "Google Books Ngram",
    category: "Korpus & Contoh Kalimat",
    url: "https://books.google.com/ngrams",
    license: "CC BY 3.0 (dataset Ngram)",
    attribution: "Data: Google Books Ngram, CC BY 3.0.",
    access: "dataset",
    accessNote: "Hanya 2-gram Inggris, disaring ke kosakata yang dikenal (kamus/CEFR) untuk kolokasi; jangan simpan dataset mentah penuh di VPS kecil.",
    status: "siap-ingest",
    coverage: "Frekuensi n-gram dari korpus buku Google.",
    risk: "2-gram mentah banyak sampah OCR/nama; wajib saring kosakata + ambang frekuensi. Atribusi CC BY wajib.",
    verifiedAt: V,
  },
  {
    id: "sastrawi",
    name: "Sastrawi (stemmer Indonesia)",
    category: "Konjugasi & Morfologi",
    url: "https://github.com/sastrawi/sastrawi",
    license: "Algoritma/kode MIT; kamus kata dasar bawaan dari Kateglo berlisensi NC",
    attribution: "Stemming: algoritma Sastrawi (MIT).",
    access: "dataset",
    accessNote: "Pakai ALGORITMA MIT saja dengan kamus kata dasar sendiri/berlisensi terbuka. Kamus Kateglo (NC) JANGAN di-ingest/disalin.",
    status: "siap-ingest",
    coverage: "Stemming bahasa Indonesia (imbuhan -> kata dasar).",
    risk: "NC pada kamus Kateglo: bundel bawaan Sastrawi tidak boleh ikut terdistribusi. Pisahkan kode MIT dari data NC.",
    verifiedAt: V,
  },
  {
    id: "cefr-j",
    name: "CEFR-J Wordlist",
    category: "Kamus & Leksikon",
    url: "https://www.cefr-j.org/",
    license: "Bebas dipakai termasuk komersial dengan sitasi (Tono Laboratory, TUFS); bukan lisensi CC",
    attribution: "Level kata A1-B2: CEFR-J Wordlist (Tono Laboratory, TUFS).",
    access: "dataset",
    accessNote: "Daftar kata Inggris level A1-B2; simpan subset + sitasi versi yang dipakai.",
    status: "siap-ingest",
    coverage: "Kosakata Inggris terlevel CEFR A1 sampai B2.",
    risk: "Syaratnya sitasi, bukan CC: jangan labeli CC. Level adalah penilaian daftar, bukan sertifikasi resmi.",
    verifiedAt: V,
  },
  {
    id: "octanove",
    name: "Octanove Vocabulary Profile",
    category: "Kamus & Leksikon",
    url: "https://github.com/openlanguageprofiles/olp-en-cefrj",
    license: "CC BY-SA 4.0",
    attribution: "Level kata C1-C2: Octanove Vocabulary Profile (Octanove Labs), CC BY-SA 4.0.",
    access: "dataset",
    accessNote: "Daftar kata Inggris level C1-C2 pelengkap CEFR-J; simpan subset panel.",
    status: "siap-ingest",
    coverage: "Kosakata Inggris terlevel CEFR C1 dan C2.",
    risk: "ShareAlike: dataset turunan level C1-C2 wajib CC BY-SA, pisahkan dari data non-SA.",
    verifiedAt: V,
  },
  {
    id: "kaikki-sastra",
    name: "Kaikki/Wiktextract ungkapan, kosakata sastra & istilah (id/ms)",
    category: "Kamus & Leksikon",
    url: "https://kaikki.org/dictionary/",
    license: "CC BY-SA 4.0 (teks Wiktionary, dual GFDL)",
    attribution: "Data ungkapan/kosakata/istilah: Wiktionary via Kaikki/Wiktextract, CC BY-SA 4.0.",
    access: "dataset",
    accessNote: "Ter-ingest panel v2.1.0: Kaikki id/ms (en.wiktionary) + raw extract id/ms.wiktionary; frasa/peribahasa/idiomatik/kiasan, register sastra/puitis/arkais/klasik, topik linguistik/penerbitan/sastra. Disajikan native via /api/v1/tools/entries (type idiom/kosakata/istilah).",
    status: "cache-panel",
    coverage: "Dataset panel type idiom, kosakata, istilah (bersama wikipedia-id-ungkapan & wikisumber-kosakata-klasik).",
    risk: "ShareAlike: dataset turunan yang disebar wajib CC BY-SA 4.0; atribusi teks per entri di popup detail.",
    verifiedAt: V,
  },
  {
    id: "wikipedia-id-ungkapan",
    name: "Wikipedia bahasa Indonesia: frasa Latin, peribahasa Belanda, majas & kategori ungkapan",
    category: "Kamus & Leksikon",
    url: "https://id.wikipedia.org/",
    license: "CC BY-SA 4.0 (teks Wikipedia bahasa Indonesia)",
    attribution: "Data ungkapan/istilah: Wikipedia bahasa Indonesia, CC BY-SA 4.0.",
    access: "api+dataset",
    accessNote: "Ter-ingest panel v2.1.0: Daftar frasa Latin (gloss Indonesia), Peribahasa Belanda, daftar Majas, halaman kategori Peribahasa/Idiom/Kiasan/Majas/Istilah linguistik/Naratologi. Disajikan native via /api/v1/tools/entries (type idiom/istilah).",
    status: "cache-panel",
    coverage: "Dataset panel type idiom & istilah (bersama kaikki-sastra).",
    risk: "ShareAlike CC BY-SA 4.0; isi halaman daftar/kategori bisa berubah, ingest ulang berkala + atribusi teks per entri.",
    verifiedAt: V,
  },
  {
    id: "kaikki-bahasa-daerah",
    name: "Kaikki/Wiktextract bahasa daerah Nusantara (Jawa, Sunda, Bali, Aceh, Betawi, Iban, Minangkabau, Banjar, Bugis, Batak, Kadazandusun, dll.)",
    category: "Bahasa Daerah & Aksara",
    url: "https://kaikki.org/dictionary/",
    license: "CC BY-SA 4.0 (teks Wiktionary, dual GFDL)",
    attribution: "Data bahasa daerah/aksara: Wiktionary via Kaikki/Wiktextract, CC BY-SA 4.0.",
    access: "dataset",
    accessNote: "Ter-ingest panel v2.1.0: Kaikki Jawa/Sunda/Bali/Aceh/Betawi/Iban + raw extract bahasa daerah Nusantara (cap 2.500/bahasa raw). Disajikan native via /api/v1/tools/entries (type bahasa-daerah/aksara).",
    status: "cache-panel",
    coverage: "Dataset panel type bahasa-daerah (33.528 entri ingest lokal v2.1.0) + sebagian aksara.",
    risk: "ShareAlike CC BY-SA 4.0; cakupan per bahasa tidak merata, jangan klaim kamus lengkap per bahasa.",
    verifiedAt: V,
  },
  {
    id: "unicode-aksara",
    name: "Unicode Character Database: aksara Nusantara (Jawa, Sunda, Bali, Bugis/Lontara, Batak, Rejang, Kawi, Makassar, dll.)",
    category: "Bahasa Daerah & Aksara",
    url: "https://www.unicode.org/Public/UCD/latest/ucd/UnicodeData.txt",
    license: "Unicode License v3 (permisif, sertakan notice)",
    attribution: "Data aksara: Unicode Character Database, Unicode License v3.",
    access: "dataset",
    accessNote: "Ter-ingest panel v2.1.0 dari UnicodeData.txt: karakter aksara Jawa, Sunda, Bali, Bugis/Lontara, Batak, Rejang, Kawi, Makassar, Tagalog, Hanunoo, Buhid, Tagbanwa, Cham. Disajikan native via /api/v1/tools/entries (type aksara).",
    status: "cache-panel",
    coverage: "Dataset panel type aksara (782 entri ingest lokal v2.1.0, bersama kaikki-bahasa-daerah).",
    risk: "Sertakan copyright+permission notice Unicode di dokumentasi dataset.",
    verifiedAt: V,
  },
  {
    id: "korpus-kolokasi",
    name: "Kolokasi bigram+PMI dari Tatoeba Indonesia & UD Indonesian GSD",
    category: "Korpus & Contoh Kalimat",
    url: "https://tatoeba.org/en/downloads",
    license: "Tatoeba CC BY 2.0 FR; UD Indonesian GSD CC BY-SA 4.0 (lisensi per record mengikuti korpus contoh)",
    attribution: "Kolokasi dihitung dari korpus Tatoeba (CC BY 2.0 FR) dan Universal Dependencies Indonesian GSD (CC BY-SA 4.0).",
    access: "dataset",
    accessNote: "Ter-ingest panel v2.1.0: bigram + PMI (frekuensi >= 2, PMI >= 3, saring stopword + kosakata Indonesia) dari Tatoeba Indonesia dan UD Indonesian GSD, contoh kalimat asli korpus. Disajikan native via /api/v1/tools/entries (type kolokasi).",
    status: "cache-panel",
    coverage: "Dataset panel type kolokasi (5.244 entri ingest lokal v2.1.0).",
    risk: "Lisensi per record mengikuti korpus contohnya (CC BY 2.0 FR vs CC BY-SA 4.0); jangan campur label lisensi antar record.",
    verifiedAt: V,
  },
  {
    id: "wikisumber-kosakata-klasik",
    name: "Kosakata sastra klasik: frekuensi karya domain publik Wikisumber + gloss Wiktionary",
    category: "Sastra Domain Publik",
    url: "https://id.wikisource.org/",
    license: "Karya domain publik (penulis wafat <=1955); gloss/suntingan CC BY-SA 4.0",
    attribution: "Kosakata dari karya domain publik via Wikisumber; gloss Wiktionary via Kaikki/Wiktextract, CC BY-SA 4.0.",
    access: "dataset",
    accessNote: "Ter-ingest panel v2.1.0: frekuensi kata karya domain publik Wikisumber (penulis wafat <=1955) + gloss Wiktionary Indonesia/Inggris. Disajikan native via /api/v1/tools/entries (type kosakata).",
    status: "cache-panel",
    coverage: "Dataset panel type kosakata (bersama kaikki-sastra; total kosakata 3.964 entri ingest lokal v2.1.0).",
    risk: "Hanya karya penulis wafat <=1955 (domain publik Indonesia hidup+70); gloss/suntingan tetap CC BY-SA 4.0, pisahkan labelnya dari teks PD.",
    verifiedAt: V,
  },
];

export const SOURCE_CATEGORIES: SourceCategory[] = [
  "Kamus & Leksikon",
  "Korpus & Contoh Kalimat",
  "Audio & Pengucapan",
  "Konjugasi & Morfologi",
  "Sastra Domain Publik",
  "Bahasa Daerah & Aksara",
];

export function sourceById(id: string): OpenSource | undefined {
  return SOURCE_REGISTRY.find((s) => s.id === id);
}

export function filterSources(
  query: string,
  category: string,
  status: string,
): OpenSource[] {
  const q = query.trim().toLowerCase();
  return SOURCE_REGISTRY.filter((s) => {
    if (category && s.category !== category) return false;
    if (status && s.status !== status) return false;
    if (!q) return true;
    return [s.name, s.category, s.license, s.coverage, s.status]
      .join(" ")
      .toLowerCase()
      .includes(q);
  });
}

/** Atribusi teks aman member: tidak pernah mengandung URL. */
export function memberAttribution(id: string): string {
  const s = sourceById(id);
  if (!s) return "";
  return s.attribution.replace(/https?:\/\/\S+/g, "").trim();
}
