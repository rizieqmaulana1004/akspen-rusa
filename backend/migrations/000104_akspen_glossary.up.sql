-- AKSPEN RUSA: Kamus Istilah Kepenulisan di Tools Belajar.
-- Dinamis dari server: admin berizin can_write_materials bisa
-- tambah/edit/hapus istilah dari panel admin; seed awal istilah
-- dasar kepenulisan di bawah (penjelasan + contoh singkat).
CREATE TABLE IF NOT EXISTS akspen_glossary_terms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  term text NOT NULL CHECK (btrim(term) <> '' AND char_length(term) <= 80),
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) <= 80),
  category text NOT NULL DEFAULT 'Umum' CHECK (char_length(category) <= 60),
  definition text NOT NULL CHECK (btrim(definition) <> '' AND char_length(definition) <= 1000),
  example text NOT NULL DEFAULT '' CHECK (char_length(example) <= 1000),
  sort_order int NOT NULL DEFAULT 0,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS akspen_glossary_term_key
  ON akspen_glossary_terms (lower(term));
CREATE UNIQUE INDEX IF NOT EXISTS akspen_glossary_slug_key
  ON akspen_glossary_terms (slug);
CREATE INDEX IF NOT EXISTS akspen_glossary_sort_idx
  ON akspen_glossary_terms (sort_order, lower(term));

INSERT INTO akspen_glossary_terms (term, slug, category, definition, example, sort_order) VALUES
('POV', 'pov', 'Sudut Pandang', 'Point of view: sudut pandang penceritaan, yaitu dari mata siapa cerita dilihat dan diceritakan. POV menentukan informasi apa yang boleh diketahui pembaca.', 'POV orang pertama: "Aku menatap pintu itu." POV orang ketiga terbatas hanya mengikuti pikiran satu tokoh.', 10),
('POV Ruangan', 'pov-ruangan', 'Sudut Pandang', 'Cara menggambarkan ruangan/tempat lewat mata tokoh yang sedang berada di dalamnya, bukan daftar benda netral. Yang dipilih tokoh untuk diperhatikan menunjukkan keadaan batinnya.', 'Tokoh yang cemas memperhatikan jam dinding yang berdetak dan pintu yang belum terkunci, bukan warna karpet.', 20),
('Deskripsi', 'deskripsi', 'Teknik', 'Penggambaran orang, tempat, benda, atau suasana dengan detail indra (lihat, dengar, cium, rasa, sentuh) supaya pembaca bisa membayangkannya.', '"Hujan memukul seng; bau tanah basah masuk lewat celah jendela."', 30),
('Dialog', 'dialog', 'Dialog', 'Percakapan antar tokoh yang ditulis langsung dengan tanda petik. Dialog yang baik menggerakkan cerita dan menunjukkan karakter, bukan sekadar basa-basi.', '"Kau yakin?" tanya Sari. "Belum. Tapi kita tidak punya pilihan."', 40),
('Dialog Tag', 'dialog-tag', 'Dialog', 'Penanda siapa yang berbicara, biasanya kata kerja bicara setelah/sebelum ucapan: kata, tanya, jawab, seru, bisik.', '"Jangan pergi," kata Bima. Kata "kata Bima" adalah dialog tag.', 50),
('Dialog Aksi', 'dialog-aksi', 'Dialog', 'Gerakan atau tindakan tokoh yang menyertai ucapan, menggantikan atau melengkapi dialog tag supaya adegan terasa hidup.', '"Jangan pergi." Bima menahan lengan Sari. Kalimat kedua adalah dialog aksi.', 60),
('Narasi', 'narasi', 'Teknik', 'Bagian cerita yang diceritakan narator di luar dialog: kejadian, waktu, tempat, dan isi pikiran tokoh.', '"Malam itu, untuk pertama kalinya, Laras pulang sebelum azan magrib."', 70),
('Plot', 'plot', 'Struktur', 'Rangkaian peristiwa yang saling sebab-akibat dalam cerita. Plot menjawab: apa yang terjadi, dan kenapa itu penting.', 'Tokoh berbohong (sebab) -> kebohongannya terbongkar di depan keluarga (akibat) -> ia harus memilih mengaku atau pergi.', 80),
('Alur', 'alur', 'Struktur', 'Urutan penyajian peristiwa ke pembaca: maju (kronologis), mundur (flashback), atau campuran. Alur bisa berbeda dari urutan kejadian sebenarnya.', 'Cerita dibuka di pemakaman, lalu mundur ke pertemuan pertama kedua tokoh: alur mundur.', 90),
('Tokoh', 'tokoh', 'Tokoh', 'Pelaku dalam cerita. Tokoh utama/protagonis menggerakkan cerita, antagonis menghalanginya, tokoh pendukung melengkapi dunia cerita.', 'Sari ingin membuka toko buku (tujuan), ayahnya ingin ia jadi pegawai (halangan).', 100),
('Karakterisasi', 'karakterisasi', 'Tokoh', 'Cara penulis menunjukkan sifat tokoh: lewat tindakan, dialog, pikiran, penampilan, dan reaksi tokoh lain. Lebih kuat ditunjukkan daripada disebutkan.', 'Daripada "ia pelit", tulis ia menghitung ulang kembalian tiga kali di depan kasir.', 110),
('Latar', 'latar', 'Struktur', 'Tempat, waktu, dan suasana terjadinya peristiwa. Latar yang kuat ikut memengaruhi pilihan dan mood tokoh.', 'Pasar ikan pukul empat pagi: bau amis, lampu petromaks, teriakan pedagang.', 120),
('Konflik', 'konflik', 'Struktur', 'Pertentangan yang menggerakkan cerita: tokoh melawan tokoh, masyarakat, alam, atau dirinya sendiri. Tanpa konflik, cerita datar.', 'Ia ingin jujur, tapi kejujuran itu bisa menghancurkan keluarganya: konflik batin.', 130),
('Klimaks', 'klimaks', 'Struktur', 'Puncak ketegangan cerita, titik ketika konflik mencapai momen paling menentukan dan tokoh harus bertindak.', 'Di depan semua orang, Sari akhirnya membuka amplop hasil tes itu.', 140),
('Resolusi', 'resolusi', 'Struktur', 'Penyelesaian konflik setelah klimaks: bagaimana masalah berakhir dan apa yang berubah pada tokoh.', 'Ia mengaku, diterima kembali, tapi kepercayaan keluarganya harus dibangun ulang.', 150),
('Prolog', 'prolog', 'Struktur', 'Bagian pembuka sebelum bab pertama, biasanya memberi latar, janji nada, atau peristiwa masa lalu yang penting. Bukan tempat menumpuk info.', 'Prolog: sepuluh tahun lalu, seorang anak menemukan surat di loteng. Bab 1: anak itu dewasa dan suratnya hilang.', 160),
('Epilog', 'epilog', 'Struktur', 'Bagian penutup setelah cerita utama selesai: nasib tokoh sesudahnya atau gema terakhir tema cerita.', 'Epilog: lima tahun kemudian, toko buku itu akhirnya dibuka dengan nama ibunya.', 170),
('Sinopsis', 'sinopsis', 'Penerbitan', 'Ringkasan utuh cerita dari awal sampai akhir, termasuk ending. Dipakai untuk keperluan editorial/penerbit, bukan untuk pembaca.', 'Sinopsis satu halaman memuat tokoh utama, konflik, klimaks, dan bagaimana cerita berakhir.', 180),
('Blurb', 'blurb', 'Penerbitan', 'Teks promosi singkat di sampul belakang/deskripsi toko: mengait pembaca dengan konflik dan pertanyaan, tanpa membocorkan akhir.', '"Surat itu seharusnya tidak pernah dibuka. Sekarang, semua orang memburunya."', 190),
('Genre', 'genre', 'Penerbitan', 'Kategori cerita berdasarkan isi dan konvensinya: romansa, misteri, fantasi, horor, slice of life, dan sebagainya. Genre memberi janji pengalaman ke pembaca.', 'Misteri menjanjikan teka-teki dan jawaban; romansa menjanjikan hubungan yang berkembang.', 200),
('Premis', 'premis', 'Struktur', 'Gagasan inti cerita dalam satu-dua kalimat: siapa tokohnya, apa yang ia inginkan, apa halangannya.', '"Seorang penjaga mercusuar menemukan kapal yang hilang 50 tahun lalu kembali berlayar."', 210),
('Tema', 'tema', 'Struktur', 'Gagasan besar yang dieksplorasi cerita, misalnya kehilangan, keberanian, atau keluarga. Tema terasa dari pilihan tokoh, bukan ceramah.', 'Cerita tentang anak yang merawat ayahnya bertema bakti dan memaafkan.', 220),
('Adegan', 'adegan', 'Teknik', 'Satuan kejadian dalam satu tempat dan waktu yang berkesinambungan, biasanya dengan tujuan dan perubahan di akhir adegan.', 'Adegan sarapan yang berakhir dengan pertengkaran: keadaan berubah dari tenang jadi retak.', 230),
('Bab', 'bab', 'Struktur', 'Pembagian besar naskah. Akhir bab yang baik memberi alasan untuk lanjut membaca bab berikutnya.', 'Bab ditutup tepat saat pintu diketuk orang yang seharusnya sudah meninggal.', 240),
('Cliffhanger', 'cliffhanger', 'Teknik', 'Akhir bab/adegan yang menggantung di momen genting supaya pembaca penasaran dan lanjut membaca.', '"Maaf, hasil tesnya..." Dokter itu berhenti. Teleponnya berdering.', 250),
('Show, Don''t Tell', 'show-dont-tell', 'Teknik', 'Tunjukkan lewat tindakan dan detail, jangan hanya beritahu sifat/perasaan tokoh secara langsung.', 'Bukan "ia gugup", tapi "ia meremas ujung bajunya sampai kusut".', 260),
('Info Dump', 'info-dump', 'Teknik', 'Menumpahkan banyak informasi/latar sekaligus dalam satu bagian sampai cerita berhenti. Sebaiknya informasi disebar lewat adegan.', 'Tiga halaman sejarah kerajaan sebelum tokoh utama muncul: info dump.', 270),
('Foreshadowing', 'foreshadowing', 'Teknik', 'Petunjuk halus di awal tentang kejadian penting nanti, supaya kejutan terasa adil dan masuk akal saat tiba.', 'Di bab 2 tokoh selalu mengunci laci; di bab 20 isi laci itu jadi kunci misteri.', 280),
('Flashback', 'flashback', 'Struktur', 'Adegan kilas balik ke masa lalu untuk memberi konteks emosi atau informasi yang dibutuhkan saat ini.', 'Bau hujan membawanya kembali ke sore terakhir bersama kakaknya.', 290),
('Monolog Batin', 'monolog-batin', 'Teknik', 'Isi pikiran tokoh yang ditulis langsung, menunjukkan pertimbangan dan perasaannya tanpa diucapkan.', 'Kalau aku bicara sekarang, semuanya selesai. Tapi kalau diam, aku yang selesai.', 300),
('Subteks', 'subteks', 'Dialog', 'Makna tersembunyi di balik ucapan: yang dimaksud tokoh berbeda dari yang ia katakan.', '"Terserah kamu saja." Artinya: aku kecewa dan ingin kamu peka.', 310),
('Worldbuilding', 'worldbuilding', 'Struktur', 'Membangun dunia cerita: aturan, sejarah, budaya, geografi, dan sistem kekuatan bila ada. Detail dunia harus melayani cerita.', 'Di kota itu, nama orang bisa dicuri; karena itu semua orang memakai nama samaran.', 320),
('Outline', 'outline', 'Proses', 'Kerangka rencana cerita per bab/adegan sebelum atau selama menulis, supaya arah cerita jelas dan tidak buntu di tengah.', 'Bab 1: tokoh menemukan surat. Bab 2: ia mencari penulisnya. Bab 3: penulisnya ternyata...', 330),
('Draf', 'draf', 'Proses', 'Versi awal naskah yang belum final. Draf pertama tugasnya selesai dulu; rapi belakangan saat revisi.', 'Draf pertama ditulis tanpa berhenti mengedit tiap kalimat.', 340),
('Revisi', 'revisi', 'Proses', 'Menulis ulang dan memperbaiki naskah: struktur, adegan, dialog, sampai pilihan kata. Berbeda dari sekadar membetulkan typo (penyuntingan akhir).', 'Revisi besar: memindahkan klimaks lebih awal karena tengah cerita terasa lambat.', 350),
('Hook', 'hook', 'Teknik', 'Kait pembuka: kalimat/adegan pertama yang membuat pembaca ingin lanjut. Bisa berupa pertanyaan, keanehan, atau konflik langsung.', '"Pada hari ia seharusnya menikah, Nadia justru menerima undangan pemakamannya sendiri."', 360),
('Sudut Pandang Orang Ketiga Terbatas', 'pov-orang-ketiga-terbatas', 'Sudut Pandang', 'Narator di luar tokoh (dia/ia), tapi hanya tahu pikiran dan perasaan satu tokoh dalam satu adegan.', '"Bima menatap pintu itu. Di baliknya, entah apa yang menunggu." Pembaca hanya tahu yang Bima tahu.', 370),
('Antagonis', 'antagonis', 'Tokoh', 'Tokoh/kekuatan yang menghalangi tujuan protagonis. Antagonis yang baik punya alasan yang bisa dipahami, bukan jahat tanpa sebab.', 'Ayah yang melarang anaknya merantau karena dulu ia kehilangan anak pertamanya di perantauan.', 380),
('Protagonis', 'protagonis', 'Tokoh', 'Tokoh utama yang tujuan dan perubahannya diikuti pembaca sepanjang cerita.', 'Sari, yang ingin membuka toko buku meski seluruh keluarga menentang.', 390),
('Arc Tokoh', 'arc-tokoh', 'Tokoh', 'Perjalanan perubahan batin tokoh dari awal sampai akhir cerita: dari takut jadi berani, dari egois jadi peduli.', 'Awal: ia selalu lari dari masalah. Akhir: ia yang pertama maju mengaku.', 400)
ON CONFLICT DO NOTHING;
