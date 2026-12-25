-- 000002_seed.up.sql — Novelovia seed data (7 authors / 7 novels / 21 chapters),
-- adapted from workspace/aksara-seed. Idempotent: safe to re-run
-- (ON CONFLICT DO NOTHING; the trailing UPDATEs set the same values).
-- Language 'id' for all seed rows; genres mapped to international
-- canonical slugs (sejarah->historical, romansa->romance, misteri->mystery,
-- kontemporer->contemporary). Covers are local art served by the frontend
-- from /covers/<slug>.jpg (text-free; title/author are overlay type). updated_at is explicit per novel (= latest chapter
-- published_at), not now(), so "recently updated" ordering matches the mock.
-- Seed authors have password_hash NULL: they cannot log in.
-- Chapter 3 of every seed novel is LOCKED (10 coins) so the unlock flow is
-- testable end to end; chapters 1-2 are free.

-- 1. Penulis dummy (role author)
INSERT INTO users (display_name, email, role, preferred_language) VALUES
  ('Ratna Kumala', 'ratna.kumala@novelovia.dev', 'author', 'id'),
  ('Sekar Larasati', 'sekar.larasati@novelovia.dev', 'author', 'id'),
  ('Bagus Pratomo', 'bagus.pratomo@novelovia.dev', 'author', 'id'),
  ('Hendra Wijaya', 'hendra.wijaya@novelovia.dev', 'author', 'id'),
  ('Tariq Alamsyah', 'tariq.alamsyah@novelovia.dev', 'author', 'id'),
  ('Nadia Kartika', 'nadia.kartika@novelovia.dev', 'author', 'id'),
  ('Dimas Baskoro', 'dimas.baskoro@novelovia.dev', 'author', 'id')
ON CONFLICT (email) DO NOTHING;

-- 2. Novel (7 judul dari mockup Beranda Novelovia)
INSERT INTO novels (slug, title, author_id, genre, language, synopsis, cover_url, status, reads_count, rating_avg, updated_at) VALUES
  ('senja-di-pelabuhan-sunda', 'Senja di Pelabuhan Sunda',
   (SELECT id FROM users WHERE email = 'ratna.kumala@novelovia.dev'),
   'historical', 'id', 'Peti surat kuningan dari kapal dagang yang hilang tahun 1954 membuka rahasia keluarga juru arsip pelabuhan.',
   '/covers/senja-di-pelabuhan-sunda.jpg', 'ongoing', 142000, 4.9, now() - interval '22 days'),
  ('surat-untuk-nirmala', 'Surat untuk Nirmala',
   (SELECT id FROM users WHERE email = 'sekar.larasati@novelovia.dev'),
   'romance', 'id', 'Sepucuk surat yang tak pernah terkirim membuat Nirmala menelusuri kembali janji yang ia buat sepuluh tahun lalu.',
   '/covers/surat-untuk-nirmala.jpg', 'completed', 98000, 4.9, now() - interval '28 days'),
  ('arsitek-hujan', 'Arsitek Hujan',
   (SELECT id FROM users WHERE email = 'bagus.pratomo@novelovia.dev'),
   'contemporary', 'id', 'Seorang arsitek muda merancang rumah untuk orang yang tak pernah ia temui, di kota yang selalu basah setiap sore.',
   '/covers/arsitek-hujan.jpg', 'ongoing', 76000, 4.8, now() - interval '16 days'),
  ('menara-kertas', 'Menara Kertas',
   (SELECT id FROM users WHERE email = 'hendra.wijaya@novelovia.dev'),
   'mystery', 'id', 'Setiap lantai menara itu menyimpan satu kebohongan, dan penjaga arsipnya baru saja menghilang tanpa jejak.',
   '/covers/menara-kertas.jpg', 'ongoing', 64000, 4.7, now() - interval '13 days'),
  ('gema-lembah-anai', 'Gema Lembah Anai',
   (SELECT id FROM users WHERE email = 'tariq.alamsyah@novelovia.dev'),
   'historical', 'id', 'Gema dari lembah itu memanggil pulang seorang perantau, bersama dendang lama yang tak pernah selesai dinyanyikan.',
   '/covers/gema-lembah-anai.jpg', 'completed', 59000, 4.9, now() - interval '38 days'),
  ('peron-terakhir-pukul-enam', 'Peron Terakhir Pukul Enam',
   (SELECT id FROM users WHERE email = 'nadia.kartika@novelovia.dev'),
   'romance', 'id', 'Pertemuan tak terduga di stasiun tua Bandung memaksa Raka memilih antara masa lalu atau tiket keberangkatan.',
   '/covers/peron-terakhir-pukul-enam.jpg', 'ongoing', 34000, 4.8, now() - interval '12 minutes'),
  ('tinta-di-tengah-malam', 'Tinta di Tengah Malam',
   (SELECT id FROM users WHERE email = 'dimas.baskoro@novelovia.dev'),
   'mystery', 'id', 'Setiap kalimat yang ditulis di jurnal kulit tua itu menjadi kenyataan keesokan paginya di kota kecil.',
   '/covers/tinta-di-tengah-malam.jpg', 'ongoing', 51000, 4.8, now() - interval '40 minutes')
ON CONFLICT (slug) DO NOTHING;

-- 3. Bab contoh: 3 bab pertama tiap novel (isi singkat, contoh saja).
-- Bab 14 Senja ("Kabut di Dermaga"), Bab 19 Peron, dan Bab 27 Tinta yang ada
-- di mockup belum di-seed di sini — itu bab lanjutan, tambahkan saat bab
-- aslinya ditulis; yang penting alur baca 3 bab pertama bisa dites sekarang.
INSERT INTO chapters (novel_id, number, title, body, is_published, published_at) VALUES
  ((SELECT id FROM novels WHERE slug = 'senja-di-pelabuhan-sunda'), 1, 'Peti Kuningan',
   'Sore itu Laras menemukan peti kuningan di gudang arsip pelabuhan. Di dalamnya ada setumpuk surat yang tak pernah sampai, dan satu nama yang ia kenal baik: ayahnya sendiri.',
   TRUE, now() - interval '24 days'),
  ((SELECT id FROM novels WHERE slug = 'senja-di-pelabuhan-sunda'), 2, 'Kapal yang Hilang',
   'Catatan pelabuhan tahun 1954 menyebut kapal dagang itu berangkat, tapi tak pernah tercatat tiba. Laras mulai mencocokkan tanggal surat dengan daftar muatan yang hilang.',
   TRUE, now() - interval '23 days'),
  ((SELECT id FROM novels WHERE slug = 'senja-di-pelabuhan-sunda'), 3, 'Juru Arsip',
   'Kakeknya dulu juru arsip di pelabuhan yang sama. "Ada surat yang memang sengaja tidak dikirim," katanya pelan, "karena isinya bisa mengubah nasib satu keluarga."',
   TRUE, now() - interval '22 days'),

  ((SELECT id FROM novels WHERE slug = 'surat-untuk-nirmala'), 1, 'Amplop Tanpa Perangko',
   'Nirmala menemukan amplop tanpa perangko di laci meja ibunya. Tulisan tangannya sendiri, sepuluh tahun lalu, ditujukan pada seseorang yang namanya sudah ia lupakan.',
   TRUE, now() - interval '30 days'),
  ((SELECT id FROM novels WHERE slug = 'surat-untuk-nirmala'), 2, 'Janji di Stasiun',
   'Dulu mereka berjanji bertemu di stasiun yang sama setiap tahun. Tahun ini Nirmala datang sendiri, membawa surat itu, dan keberanian yang baru ia temukan.',
   TRUE, now() - interval '29 days'),
  ((SELECT id FROM novels WHERE slug = 'surat-untuk-nirmala'), 3, 'Yang Tak Pernah Terkirim',
   'Isi surat itu akhirnya ia baca sampai habis. Ternyata yang ia takutkan selama ini bukanlah jawaban, melainkan kenyataan bahwa jawabannya sudah berubah.',
   TRUE, now() - interval '28 days'),

  ((SELECT id FROM novels WHERE slug = 'arsitek-hujan'), 1, 'Rumah Tanpa Penghuni',
   'Bimo menerima pesanan aneh: merancang rumah untuk klien yang tak pernah mau ditemui. Denahnya datang lewat surat, lengkap dengan catatan: "Jendelanya harus menghadap hujan."',
   TRUE, now() - interval '18 days'),
  ((SELECT id FROM novels WHERE slug = 'arsitek-hujan'), 2, 'Kota yang Selalu Basah',
   'Setiap sore kota itu diguyur hujan, dan setiap hujan membawa satu detail baru tentang siapa kliennya. Bimo mulai menggambar bukan dari denah, tapi dari tebakan.',
   TRUE, now() - interval '17 days'),
  ((SELECT id FROM novels WHERE slug = 'arsitek-hujan'), 3, 'Fondasi',
   '"Rumah yang baik," tulis klien itu, "bukan yang menahan hujan, tapi yang tahu kapan harus membiarkannya masuk." Bimo menatap gambarnya sendiri dan tersenyum.',
   TRUE, now() - interval '16 days'),

  ((SELECT id FROM novels WHERE slug = 'menara-kertas'), 1, 'Penjaga yang Hilang',
   'Menara kertas itu punya dua puluh satu lantai, dan setiap lantainya menyimpan satu kebohongan. Pagi ini penjaga arsipnya menghilang, meninggalkan kunci di atas meja.',
   TRUE, now() - interval '15 days'),
  ((SELECT id FROM novels WHERE slug = 'menara-kertas'), 2, 'Lantai Pertama',
   'Di lantai pertama, Hendra menemukan arsip yang tanggalnya diubah dengan tinta berbeda. Seseorang sudah lebih dulu membaca berkas ini — dan berusaha menutup jejaknya.',
   TRUE, now() - interval '14 days'),
  ((SELECT id FROM novels WHERE slug = 'menara-kertas'), 3, 'Tangga yang Berputar',
   'Tangga menara itu berputar ke arah yang salah, kata peta lama. Hendra menaikinya pelan-pelan, menghitung lantai, dan sadar jumlahnya tidak pernah sama dua kali.',
   TRUE, now() - interval '13 days'),

  ((SELECT id FROM novels WHERE slug = 'gema-lembah-anai'), 1, 'Dendang yang Terputus',
   'Tariq pulang ke lembah setelah dua belas tahun merantau. Dendang yang dulu dinyanyikan ibunya di beranda masih terdengar — padahal rumah itu sudah kosong sejak lama.',
   TRUE, now() - interval '40 days'),
  ((SELECT id FROM novels WHERE slug = 'gema-lembah-anai'), 2, 'Jalan Pulang',
   'Jalan setapak ke lembah berubah, tapi baunya sama: tanah basah dan asap kayu. Di tikungan ketiga, seseorang memanggil namanya dengan suara yang ia kenal.',
   TRUE, now() - interval '39 days'),
  ((SELECT id FROM novels WHERE slug = 'gema-lembah-anai'), 3, 'Gema',
   '"Lembah ini tidak pernah lupa," kata tetua itu. "Ia hanya menunggu orang yang mau mendengarkan sampai selesai." Tariq duduk, dan untuk pertama kalinya, ia mendengarkan.',
   TRUE, now() - interval '38 days'),

  ((SELECT id FROM novels WHERE slug = 'peron-terakhir-pukul-enam'), 1, 'Stasiun Tua',
   'Raka tiba di stasiun tua Bandung satu jam lebih awal. Di peron yang sama, sepuluh tahun lalu, ia pernah mengucapkan selamat tinggal yang tak pernah ia maksud.',
   TRUE, now() - interval '12 minutes'),
  ((SELECT id FROM novels WHERE slug = 'peron-terakhir-pukul-enam'), 2, 'Tiket Keberangkatan',
   'Di tangannya ada dua tiket: satu untuk pergi, satu untuk tinggal. Kereta terakhir berangkat pukul enam, dan jam di dinding stasiun baru saja menunjukkan pukul lima lewat lima puluh.',
   TRUE, now() - interval '12 minutes'),
  ((SELECT id FROM novels WHERE slug = 'peron-terakhir-pukul-enam'), 3, 'Pertemuan Tak Terduga',
   'Lalu ia melihatnya — orang yang sama dari sepuluh tahun lalu, berdiri di ujung peron dengan koper yang sama. "Kamu masih di sini?" tanya Raka. "Aku menunggu," jawabnya.',
   TRUE, now() - interval '12 minutes'),

  ((SELECT id FROM novels WHERE slug = 'tinta-di-tengah-malam'), 1, 'Jurnal Kulit Tua',
   'Dimas menemukan jurnal kulit tua di loteng rumah kakeknya. Halaman pertamanya tertulis: "Jangan menulis setelah tengah malam." Ia menulis juga — dan menyesal keesokan paginya.',
   TRUE, now() - interval '40 minutes'),
  ((SELECT id FROM novels WHERE slug = 'tinta-di-tengah-malam'), 2, 'Kalimat Pertama',
   'Kalimat yang ia tulis semalam — tentang kucing tetangga yang hilang — menjadi kenyataan pagi ini. Dimas menatap jurnal itu lama, lalu menulis kalimat kedua dengan tangan gemetar.',
   TRUE, now() - interval '40 minutes'),
  ((SELECT id FROM novels WHERE slug = 'tinta-di-tengah-malam'), 3, 'Kota Kecil',
   'Di kota kecil itu, kabar menyebar cepat. Seseorang mulai bertanya siapa yang menulis jurnal itu, dan Dimas sadar: setiap kalimat punya harga, dan harganya naik setiap malam.',
   TRUE, now() - interval '40 minutes')
ON CONFLICT (novel_id, number) DO NOTHING;

-- Lock chapter 3 of each seed novel (chapters 1-2 stay free) and fill
-- word_count. Scoped to the 7 seed slugs only; idempotent.
UPDATE chapters c
   SET is_locked = (c.number = 3),
       unlock_cost_coins = 10,
       word_count = CASE WHEN btrim(c.body) = '' THEN 0
                    ELSE cardinality(regexp_split_to_array(btrim(c.body), '\s+')) END
  FROM novels n
 WHERE c.novel_id = n.id AND c.number <= 3
   AND n.slug IN (
     'senja-di-pelabuhan-sunda', 'surat-untuk-nirmala', 'arsitek-hujan',
     'menara-kertas', 'gema-lembah-anai', 'peron-terakhir-pukul-enam',
     'tinta-di-tengah-malam'
   );

-- Backfill covers for DBs seeded before cover art existed (idempotent;
-- only fills NULLs, never overwrites a cover set later).
UPDATE novels SET cover_url = '/covers/' || slug || '.jpg'
 WHERE cover_url IS NULL
   AND slug IN (
     'senja-di-pelabuhan-sunda', 'surat-untuk-nirmala', 'arsitek-hujan',
     'menara-kertas', 'gema-lembah-anai', 'peron-terakhir-pukul-enam',
     'tinta-di-tengah-malam'
   );
