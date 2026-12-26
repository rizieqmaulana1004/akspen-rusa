# Sumber Data Terbuka — Bahasa & Kepenulisan/Sastra

Registry lisensi/atribusi dataset AKSPEN RUSA. Scope-nya hanya
**bahasa + kepenulisan/sastra**: kamus/leksikon, korpus & contoh
kalimat, audio pengucapan, konjugasi/morfologi, sastra domain
publik, dan bahasa daerah & aksara sebagai dataset bahasa.
Data terstruktur: `frontend/lib/sourceRegistry.ts` (admin:
komponen `SourceRegistryAdmin`), ringkasan panel:
`GET /v1/sources` + `GET /v1/sources/{id}` di akspen-api-panel.
Lisensi diverifikasi dari sumber resmi pada 2026-12-27; cek
ulang sebelum ingest besar karena syarat bisa berubah.

## Aturan wajib

1. **UI member tanpa link/embed sumber asli** (Rizieq). Data yang
   lisensinya mengizinkan diunduh, disimpan subset/cache di panel
   dataset atau VPS utama, lalu disajikan native dari API AKSPEN.
   Atribusi di member cukup **teks nama sumber + lisensi**.
   URL sumber hanya di registry admin untuk audit internal.
2. **Jangan scrape/publish ulang karya copyrighted utuh.**
   Cerita rakyat hanya masuk sebagai sastra domain publik yang
   terverifikasi atau ringkasan kata sendiri; karya domain
   publik dicek statusnya menurut hukum Indonesia (umumnya
   hidup pengarang + 70 tahun), bukan hanya PD Amerika Serikat.
3. **Arsitektur**: panel hanya dataset non-sensitif bahasa/sastra
   (kamus, bahasa daerah, aksara, registry, cache publik). AI,
   auth, data member, dan kunci API pihak ketiga tetap di VPS
   utama. Backend menyaring field `url` sebelum data apa pun
   diteruskan ke member.
4. **Per item/per berkas**: Wikimedia Commons, Internet Archive,
   dan audio Tatoeba wajib simpan lisensi + atribusi tiap item.
   Tanpa lisensi jelas = jangan pakai.
5. **ShareAlike**: turunan Wiktionary/Kaikki, UD, UniMorph,
   PHOIBLE, EtymDB 2.0, wordfreq, Octanove yang disebar wajib
   lisensi sama + atribusi, dan dataset turunan SA dipisah dari
   data non-SA (provenance per record: source + license).
6. **Hindari NC**: Leipzig (lisensi ambigu), kamus Kateglo di
   Sastrawi, UD English-GUM, dan versi EtymDB berlisensi NC
   jangan di-ingest. Sastrawi hanya algoritma MIT-nya.
7. **Konkordansi KWIC** hanya dari korpus berlisensi (Tatoeba,
   UD Indonesian-GSD/English-EWT, teks domain publik), bukan
   korpus web/berita tanpa lisensi.

## Status

- `subset-aktif`: sebagian sudah disajikan native sekarang.
- `cache-panel`: boleh unduh berkala, cache panel, sajikan native.
- `siap-ingest`: lisensi jelas, menunggu unduhan tahap berikut.
- `referensi-admin`: rujukan fakta internal; teks/gambar asli
  tidak disalin ke member (tulis ulang fakta saja).
- `izin-perlu`: jangan perluas sebelum izin tertulis.
- `jangan-pakai`: dilarang untuk pola yang dicatat di risiko.

## Tabel registry (37 sumber)

| Sumber | Kategori | Lisensi | Status | Atribusi teks |
| --- | --- | --- | --- | --- |
| Wiktionary via Kaikki/Wiktextract | Kamus & Leksikon | CC BY-SA 4.0 (teks Wiktionary, dual GFDL) | subset-aktif | Data: Wiktionary contributors via Kaikki/Wiktextract, CC BY-SA 4.0. |
| KBBI dataset lokal (Badan Bahasa) | Kamus & Leksikon | Tidak ada lisensi terbuka terverifikasi; data © Badan Pengembangan dan Pembinaan Bahasa | izin-perlu | Data kamus © Badan Pengembangan dan Pembinaan Bahasa. |
| Open English WordNet | Kamus & Leksikon | CC BY 4.0 (+ lisensi Princeton WordNet untuk data dasar) | siap-ingest | Data: Open English WordNet team & Princeton WordNet, CC BY 4.0. |
| FreeDict | Kamus & Leksikon | Per kamus: mayoritas GPL, sebagian CC BY-SA / lisensi sumber asal (cek header TEI) | siap-ingest | Data: FreeDict contributors, lisensi sesuai kamus yang dipakai. |
| Concepticon (CLLD) | Bahasa Daerah & Aksara | CC BY 4.0 | siap-ingest | Data: Concepticon, Max Planck Institute for Evolutionary Anthropology, CC BY 4.0. |
| Intercontinental Dictionary Series (IDS) | Bahasa Daerah & Aksara | CC BY 4.0 | siap-ingest | Data: Key & Comrie (eds.), Intercontinental Dictionary Series, CC BY 4.0. |
| Lexibank / ABVD (Austronesian Basic Vocabulary) | Bahasa Daerah & Aksara | CC BY 4.0 (semua dataset Lexibank) | siap-ingest | Data: Greenhill, Blust & Gray, ABVD via Lexibank, CC BY 4.0. |
| Tatoeba | Korpus & Contoh Kalimat | Teks CC BY 2.0 FR (sebagian CC0 1.0); audio per kontributor | siap-ingest | Contoh kalimat: Tatoeba contributors, CC BY 2.0 FR. |
| Universal Dependencies (UD) | Korpus & Contoh Kalimat | Per treebank: Indonesian-GSD & English-EWT CC BY-SA 4.0; English-GUM mengandung NC, DILARANG ingest | siap-ingest | Data: Universal Dependencies contributors, CC BY-SA 4.0. |
| UniMorph | Konjugasi & Morfologi | Umumnya CC BY-SA 3.0, TETAPI lisensi per bahasa (ind/eng wajib dicek satu-satu sebelum ingest) | siap-ingest | Data: UniMorph contributors, CC BY-SA 3.0. |
| Mozilla Common Voice | Audio & Pengucapan | CC0 1.0, TETAPI syarat akses melarang re-host/mirror dataset | referensi-admin | Audio: Mozilla Common Voice contributors, CC0 1.0. |
| LibriVox | Audio & Pengucapan | Domain publik (rekaman + teks dasar PD di AS) | siap-ingest | Audio: LibriVox volunteers, domain publik. |
| Project Gutenberg | Sastra Domain Publik | Teks domain publik di AS; nama/header Gutenberg bukan PD | siap-ingest | Teks: Project Gutenberg, domain publik. |
| Wikisumber Indonesia (Wikisource) | Sastra Domain Publik | Karya PD atau CC BY-SA 4.0 per halaman; kontribusi editor CC BY-SA 4.0 + GFDL | siap-ingest | Teks: Wikisource contributors, lisensi sesuai halaman karya. |
| Standard Ebooks | Sastra Domain Publik | Kontribusi editor CC0 1.0; teks dasar PD AS | siap-ingest | Edisi: Standard Ebooks contributors, CC0 1.0. |
| Internet Archive | Sastra Domain Publik | Per item: PD/CC/lending; baca licenseurl & rights di metadata | referensi-admin | Sumber: Internet Archive, lisensi sesuai item. |
| Wikiquote | Sastra Domain Publik | CC BY-SA 4.0 + GFDL (teks kontributor); kutipan pendek karya PD bebas, karya berhak cipta hanya kutipan pendek wajar | siap-ingest | Kutipan: Wikiquote contributors, CC BY-SA 4.0. |
| Leipzig Corpora Collection | Korpus & Contoh Kalimat | AMBIGU: halaman unduhan menyebut CC BY, tetapi kalimat asal web/berita haknya tidak jelas | jangan-pakai | Data korpus: Leipzig Corpora Collection, CC BY 4.0. |
| Wikidata | Kamus & Leksikon | CC0 1.0 (seluruh data) | cache-panel | Data: Wikidata contributors, CC0 1.0. |
| Wikimedia Commons | Audio & Pengucapan | Per berkas: PD/CC0/CC BY/CC BY-SA (NC/ND tidak diterima Commons) | siap-ingest | Media: Wikimedia Commons, lisensi & pembuat sesuai berkas. |
| Glottolog | Bahasa Daerah & Aksara | CC BY 4.0 | siap-ingest | Data: Hammarström, Forkel, Haspelmath & Bank, Glottolog, CC BY 4.0. |
| Grambank | Bahasa Daerah & Aksara | CC BY 4.0 | siap-ingest | Data: Skirgård dkk., Grambank, CC BY 4.0. |
| WALS (World Atlas of Language Structures) | Bahasa Daerah & Aksara | CC BY 4.0 (rilis CLDF) | siap-ingest | Data: Dryer & Haspelmath (eds.), WALS, CC BY 4.0. |
| PHOIBLE | Audio & Pengucapan | Data CC BY-SA 3.0 (situs 2.0); repo CLDF menyebut CC BY 4.0, pakai yang lebih ketat | siap-ingest | Data: Moran & McCloy (eds.), PHOIBLE, CC BY-SA 3.0. |
| Unicode CLDR + UCD | Bahasa Daerah & Aksara | Unicode License v3 (permisif, sertakan notice) | siap-ingest | Data: Unicode, Inc., Unicode License v3. |
| EtymDB 2.0 | Kamus & Leksikon | CC BY-SA (versi 2.0; versi lain bisa NC, wajib pin versi) | siap-ingest | Data: EtymDB 2.0 (Fourrier & Sagot) dari Wiktionary, CC BY-SA. |
| wordfreq | Korpus & Contoh Kalimat | CC BY-SA 4.0 (data frekuensi) | siap-ingest | Data frekuensi: wordfreq (Robyn Speer), CC BY-SA 4.0. |
| Google Books Ngram | Korpus & Contoh Kalimat | CC BY 3.0 (dataset Ngram) | siap-ingest | Data: Google Books Ngram, CC BY 3.0. |
| Sastrawi (stemmer Indonesia) | Konjugasi & Morfologi | Algoritma/kode MIT; kamus kata dasar bawaan dari Kateglo berlisensi NC | siap-ingest | Stemming: algoritma Sastrawi (MIT). |
| CEFR-J Wordlist | Kamus & Leksikon | Bebas dipakai termasuk komersial dengan sitasi (Tono Laboratory, TUFS); bukan lisensi CC | siap-ingest | Level kata A1-B2: CEFR-J Wordlist (Tono Laboratory, TUFS). |
| Octanove Vocabulary Profile | Kamus & Leksikon | CC BY-SA 4.0 | siap-ingest | Level kata C1-C2: Octanove Vocabulary Profile (Octanove Labs), CC BY-SA 4.0. |
| Kaikki/Wiktextract ungkapan, kosakata sastra & istilah (id/ms) (`kaikki-sastra`) | Kamus & Leksikon | CC BY-SA 4.0 (teks Wiktionary, dual GFDL) | cache-panel | Data ungkapan/kosakata/istilah: Wiktionary via Kaikki/Wiktextract, CC BY-SA 4.0. |
| Wikipedia bahasa Indonesia: frasa Latin, peribahasa Belanda, majas & kategori ungkapan (`wikipedia-id-ungkapan`) | Kamus & Leksikon | CC BY-SA 4.0 (teks Wikipedia bahasa Indonesia) | cache-panel | Data ungkapan/istilah: Wikipedia bahasa Indonesia, CC BY-SA 4.0. |
| Kaikki/Wiktextract bahasa daerah Nusantara (`kaikki-bahasa-daerah`) | Bahasa Daerah & Aksara | CC BY-SA 4.0 (teks Wiktionary, dual GFDL) | cache-panel | Data bahasa daerah/aksara: Wiktionary via Kaikki/Wiktextract, CC BY-SA 4.0. |
| Unicode Character Database: aksara Nusantara (`unicode-aksara`) | Bahasa Daerah & Aksara | Unicode License v3 (permisif, sertakan notice) | cache-panel | Data aksara: Unicode Character Database, Unicode License v3. |
| Kolokasi bigram+PMI dari Tatoeba Indonesia & UD Indonesian GSD (`korpus-kolokasi`) | Korpus & Contoh Kalimat | Tatoeba CC BY 2.0 FR; UD Indonesian GSD CC BY-SA 4.0 (per record) | cache-panel | Kolokasi dihitung dari korpus Tatoeba (CC BY 2.0 FR) dan Universal Dependencies Indonesian GSD (CC BY-SA 4.0). |
| Kosakata sastra klasik Wikisumber + gloss Wiktionary (`wikisumber-kosakata-klasik`) | Sastra Domain Publik | Karya domain publik (penulis wafat <=1955); gloss/suntingan CC BY-SA 4.0 | cache-panel | Kosakata dari karya domain publik via Wikisumber; gloss Wiktionary via Kaikki/Wiktextract, CC BY-SA 4.0. |

Detail per sumber (URL audit, cara akses, cakupan, risiko) ada di
`frontend/lib/sourceRegistry.ts` dan tampil di admin lewat
`SourceRegistryAdmin`. Panel menyalin id/nama/kategori/lisensi/
status/atribusi/URL ke `/v1/sources` untuk backend; jaga sinkron
manual saat menambah sumber (test panel + test frontend menjaga
jumlah dan keunikan id di sisi masing-masing).

Catatan refokus: Wikidata dipertahankan hanya untuk data bahasa
(bahasa, aksara, leksem) dan Wikimedia Commons hanya untuk audio
pengucapan, contoh aksara, dan ilustrasi karya sastra domain
publik. Sumber di luar bahasa/sastra tidak masuk registry.

## Peringatan terbesar: KBBI

Dataset KBBI lokal yang sudah jalan berasal dari repo GitHub
pihak ketiga tanpa lisensi terbuka terverifikasi, sementara data
kamus adalah © Badan Pengembangan dan Pembinaan Bahasa.
Statusnya `izin-perlu`: jangan tambah/perluas dari sumber itu.
Keputusan Rizieq: KBBI tetap dipakai. Dataset lokal existing
dipertahankan, atribusi Badan Bahasa tampil di halaman
Kredit dan Lisensi (/kredit-lisensi), dan tidak ada scrape/
penambahan isi KBBI baru. Risiko ini dicatat apa adanya.
Jalur aman: (1) minta izin tertulis Badan Bahasa untuk pemakaian
komunitas belajar dengan atribusi, atau (2) ganti bertahap ke
Wiktionary Indonesia via Kaikki (CC BY-SA 4.0). Keputusan di
Rizieq; registry ini hanya menandai risikonya.

Juga jangan mirror Mozilla Common Voice ke panel: lisensinya CC0
tetapi syarat aksesnya melarang re-host/mirror dan identifikasi
penutur. Audio pengucapan tahap berikut lebih aman dari
Wiktionary/Commons (per berkas) dan LibriVox (domain publik).

## Dataset panel bahasa daerah & aksara

Panel dataset membawa subset bahasa sebagai type `bahasa-daerah`
(5 entri) dan `aksara` (9 entri bahasa + aksaranya) di
`/v1/entries`, di samping `idiom`, `kosakata`, `ipa`, dan
`konjugasi`. Semua entri ringkasan sendiri dengan atribusi teks
per entri, tanpa link keluar, tanpa klaim lengkap. Backend bisa
menyajikan native dari panel dengan fallback lokal.

## Tahap 2 (belum dikerjakan, urutan saran)

1. Ingest subset Kaikki id/en, Tatoeba teks (atribusi penulis
   per kalimat), EtymDB 2.0 terfilter, wordfreq top 30-60 ribu,
   Google Books Ngram 2-gram Inggris tersaring kosakata,
   CEFR-J A1-B2 + Octanove C1-C2 ke panel. UniMorph ind/eng
   sesudah lisensi per repo terverifikasi; UD hanya
   Indonesian-GSD + English-EWT.
2. Glottolog + Lexibank/ABVD + IDS + Concepticon untuk peta
   bahasa daerah dan kosakata dasar sebanding; Grambank/WALS/
   PHOIBLE untuk fitur gramatikal/fonem; Wikidata (leksem/
   bahasa/aksara) di-cache panel berkala.
3. Sastra PD terkurasi per judul (cek life+70 Indonesia):
   Gutenberg/Wikisource/Standard Ebooks + audio LibriVox.
   Cerita rakyat hanya bila teksnya domain publik terverifikasi.
4. Audio pengucapan per berkas dari Wiktionary/Commons
   (Lingua Libre) dengan lisensi + pembuat tersimpan per berkas.
5. Izin tertulis Badan Bahasa (KBBI) sebelum dataset kamus
   lokal diperluas.

## Kill switch + takedown

Keputusan Rizieq untuk lisensi ambigu: dipakai dulu, kalau
pemilik minta copot tinggal copot. Admin menyalakan kill
switch per sumber di panel admin (Registry Sumber) atau
`PUT /api/v1/admin/akspen-source-kill-switch/{source_id}`.
Backend berhenti menyajikan dataset sumber itu seketika:
KBBI (`/kbbi*` 503, entri custom admin tetap jalan),
english-dict, baris glossary ber-`source_id` itu, dan entri
tools panel/lokal ber-`source_id` itu. Panel dataset punya
kill switch sendiri (`PUT /v1/killed-sources/{id}`, scope
cache:write; `KILLED_SOURCES` env buat keadaan awal).
Provenance per record (`source_id` + `source` + `license`)
yang membuat pencabutan per sumber bisa presisi. Batas
jujur: salinan terunduh/cache browser member tidak bisa
ditarik; yang berhenti adalah penyajian dari server.
Prosedur takedown untuk publik ada di /kredit-lisensi.
