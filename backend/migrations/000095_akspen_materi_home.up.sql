-- AKSPEN RUSA: materi dinamis + konfigurasi Beranda (Rizieq
-- 2026-12-25: "bener bener dinamis, materi bisa ditambahin admin
-- layaknya bikin artikel" + "konfigurasi beranda nya juga").
CREATE TABLE IF NOT EXISTS akspen_materials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  title text NOT NULL,
  theme text NOT NULL DEFAULT 'Fondasi',
  summary text NOT NULL DEFAULT '',
  body text NOT NULL DEFAULT '',
  image_url text NOT NULL DEFAULT '',
  level text NOT NULL DEFAULT 'Dasar',
  duration text NOT NULL DEFAULT '',
  keywords text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','published','hold')),
  sort_order int NOT NULL DEFAULT 0,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz
);
CREATE INDEX IF NOT EXISTS akspen_materials_status_idx
  ON akspen_materials (status, sort_order, created_at);

CREATE TABLE IF NOT EXISTS akspen_home_config (
  id int PRIMARY KEY CHECK (id = 1),
  hero_title text NOT NULL DEFAULT 'Selamat datang di AKSPEN RUSA',
  hero_text text NOT NULL DEFAULT 'Rumah komunitas kepenulisan dan bahasa. Belajar materi, menulis novel, dan ikut event bersama member lain.',
  hero_novel_slug text NOT NULL DEFAULT '',
  hero_material_slug text NOT NULL DEFAULT 'pov-ruangan',
  announcement text NOT NULL DEFAULT '',
  announcement_visible boolean NOT NULL DEFAULT false,
  event_title text NOT NULL DEFAULT '',
  event_text text NOT NULL DEFAULT '',
  event_visible boolean NOT NULL DEFAULT false,
  featured_material_slugs text[] NOT NULL DEFAULT '{}',
  featured_novel_slugs text[] NOT NULL DEFAULT '{}',
  sections jsonb NOT NULL DEFAULT '[
    {"id":"pengumuman","title":"Pengumuman","visible":true,"sort":10},
    {"id":"materi","title":"Materi Terbaru","visible":true,"sort":20},
    {"id":"event","title":"Event Berjalan","visible":true,"sort":30},
    {"id":"novel","title":"Novel Pilihan Member","visible":true,"sort":40}
  ]'::jsonb,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO akspen_home_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

INSERT INTO akspen_materials (slug,title,theme,summary,body,level,duration,keywords,status,sort_order,published_at) VALUES
('pov-ruangan','POV Ruangan','Sudut Pandang','Membangun ruangan dari posisi dan batas pengetahuan tokoh, bukan dari denah yang dilihat pembaca dari atas.',
'Mulai dari tubuh tokoh. Ruangan pertama kali dikenal lewat posisi tokoh: ia berdiri di pintu, duduk membelakangi jendela, atau baru bangun dengan kepala pening. Apa yang dekat terasa besar, yang jauh atau terhalang cukup disinggung seperlunya.

Batas pengetahuan itu bumbu. Tokoh tidak tahu isi laci yang terkunci atau siapa yang berdiri di balik tirai. Ketidaktahuan itu sumber tegang; jangan bocorkan hal yang belum bisa diketahui tokoh hanya karena penulis tahu.

Pakai indera selain mata. Bau minyak tanah, lantai yang dingin, dan dengung kipas memberi rasa ruangan lebih cepat daripada daftar perabot.

Gerakan mengubah ruangan. Saat tokoh berjalan, ruangan ikut berubah. Tulis perubahan itu seiring langkahnya supaya pembaca merasa ikut berpindah.

Latihan: tulis satu ruangan yang kamu kenal dalam 150 kata, hanya dari posisi dudukmu, lalu beri satu detail bau atau suara.',
'Dasar','±8 menit',ARRAY['pov','ruangan','latar','sudut pandang'],'published',10,now()),
('dialog-natural','Dialog Natural','Dialog','Percakapan yang terdengar seperti diucapkan manusia sungguhan: ada maksud tersembunyi, ritme, dan suara yang berbeda tiap tokoh.',
'Setiap tokoh mau sesuatu. Orang bicara karena menginginkan sesuatu: izin, maaf, pengakuan, atau sekadar menghindar. Kalau kedua tokoh hanya saling memberi tahu hal yang sudah mereka ketahui, dialog terasa seperti pengumuman.

Jawaban tidak selalu lurus. Orang mengelak, menjawab separuh, atau membalas dengan pertanyaan. Kelokan kecil itu membuat dialog hidup.

Suara tokoh harus beda. Uji sederhana: tutup nama pembicara, lalu tebak siapa yang bicara. Kalau tidak bisa dibedakan, suaranya belum terbentuk.

Potong yang bisa dipotong. Masuklah ke percakapan di titik yang sudah menarik, dan keluar sebelum tenaganya habis.

Latihan: tulis dialog 10 baris antara dua tokoh yang berebut satu hal tanpa menyebut hal itu secara langsung.',
'Dasar','±8 menit',ARRAY['dialog','percakapan','subteks','suara tokoh'],'published',20,now()),
('dialog-aksi-dan-dialog-tag','Dialog Aksi dan Dialog Tag','Dialog','Kapan memakai kata ujar seperti “katanya”, kapan menggantinya dengan aksi tokoh, dan bagaimana tanda bacanya.',
'Tag itu penanda, bukan hiasan. Dialog tag adalah kata ujar seperti kata, tanya, jawab, bisik. Tugasnya memberi tahu siapa yang bicara.

Aksi bisa menggantikan tag. Kalimat aksi sebelum atau sesudah dialog ikut menandai pembicara, sekaligus menunjukkan sikap tokoh.

Jangan semua baris diberi tag. Kalau hanya dua tokoh bergantian bicara dan urutannya jelas, tag boleh jarang muncul.

Tanda baca mengikuti tag. Bila dialog diikuti tag, akhiri dengan koma di dalam tanda petik. Bila diikuti aksi terpisah, akhiri dengan titik.

Latihan: ambil dialog yang pernah kamu tulis, lalu ganti separuh kata ujurnya dengan aksi tokoh.',
'Dasar','±7 menit',ARRAY['dialog tag','dialog aksi','kata ujar','tanda baca'],'published',30,now()),
('deskripsi','Deskripsi','Deskripsi','Memilih detail yang bekerja untuk cerita: membangun suasana, menunjukkan tokoh, dan menggerakkan adegan.',
'Detail harus bekerja. Setiap detail sebaiknya membangun suasana, memberi petunjuk, atau menunjukkan sifat tokoh.

Satu detail kuat mengalahkan lima yang biasa. Pilih detail paling khas, lalu percaya pada pembaca untuk membayangkan sisanya.

Deskripsikan sambil bergerak. Biarkan tokoh menawar, menghindar, dan mencium bau sambil berjalan; deskripsi yang menempel pada aksi tidak terasa seperti jeda.

Yang diperhatikan tokoh adalah cermin dirinya. Tokoh yang lapar memperhatikan warung, tokoh yang cemas memperhatikan pintu keluar.

Latihan: deskripsikan kamarmu dalam lima kalimat, hanya benda yang menunjukkan kebiasaanmu.',
'Dasar','±8 menit',ARRAY['deskripsi','detail','suasana','indera'],'published',40,now()),
('paragraf-dan-narasi','Paragraf dan Narasi','Fondasi','Menyusun paragraf yang mengalir dan narasi yang tidak bertele-tele. Materi ini masih disiapkan dan belum terbit.','','Dasar','Segera',ARRAY['paragraf','narasi'],'hold',50,NULL),
('plot','Plot','Fondasi','Membangun rangkaian peristiwa sebab-akibat dari pembuka sampai penutup. Materi ini masih disiapkan dan belum terbit.','','Menengah','Segera',ARRAY['plot','alur','konflik'],'hold',60,NULL),
('kbbi','KBBI','Fondasi','Memakai KBBI untuk memilih kata baku dan menghindari salah kaprah yang sering muncul. Materi ini masih disiapkan dan belum terbit.','','Dasar','Segera',ARRAY['kbbi','kata baku','ejaan'],'hold',70,NULL)
ON CONFLICT (slug) DO NOTHING;
