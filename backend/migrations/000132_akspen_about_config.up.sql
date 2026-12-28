-- 000132: Halaman Tentang dinamis (2026-12-29), empat halaman
-- terpisah /tentang/home, /tentang/visi-misi, /tentang/admin,
-- /tentang/explore (bukan landing satu halaman; /tentang dan
-- /tentang-kami redirect ke /tentang/home di frontend). Satu
-- baris config singleton (pola akspen_home_config 000095), isi
-- lengkap sebagai JSONB supaya admin bisa mengubah teks/gambar/
-- section/daftar admin/tautan explore dari panel yang sama
-- tanpa coding. Isi awal persis poster AKSPEN RUSA (Visi/Misi/
-- slogan) + makna logo 7 poin + fakta dasar komunitas; daftar
-- admin awal KOSONG (nama admin tidak dikarang, diisi panel),
-- explore awal hanya Instagram @akspen.rusa. Validasi bentuk +
-- batas panjang di backend (akspen_about.go), bukan di CHECK,
-- supaya section/admin/tautan bebas ditambah admin.
CREATE TABLE IF NOT EXISTS akspen_about_config (
  id int PRIMARY KEY CHECK (id = 1),
  content jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO akspen_about_config (id, content) VALUES (1, $json$
{
  "hero_kicker": "Tentang Kami",
  "hero_title": "AKSPEN RUSA",
  "hero_subtitle": "Komunitas Aksara Pena Seluruh Indonesia",
  "hero_image_url": "",
  "hero_image_alt": "",
  "slogan_visible": true,
  "slogan_line1": "Tidak Ada Tanduknya Tapi Ada Ilmunya",
  "slogan_line2": "Kami Ada Sebagai Pendengar Juga Tempat Melahirkan Karya",
  "intro_title": "Belajar dan Berkarya",
  "intro_body": "AKSPEN RUSA adalah Komunitas Aksara Pena Seluruh Indonesia. Di sini member belajar bahasa dan kepenulisan/sastra, serta menerbitkan dan membaca novel member secara gratis.",
  "visi_visible": true,
  "visi_title": "Visi",
  "visi_body": "Menciptakan penulis karya yang memiliki pengetahuan mengenai kaidah bahasa dalam dunia kepenulisan, mampu mengembangkan kualitas pesan dan kesan pada setiap karya tulis, serta menjunjung tinggi nilai moral seorang penulis berdasarkan aturan dasar kepenulisan, hukum yang berlaku, dan norma masyarakat yang senantiasa dijaga oleh para pendiri komunitas.",
  "misi_visible": true,
  "misi_title": "Misi",
  "misi_items": [
    {"label": "A", "text": "Berperan aktif dalam menyebarluaskan informasi dan pengetahuan mengenai dunia kepenulisan melalui berbagai media dan akses informasi yang tersedia."},
    {"label": "B", "text": "Memastikan setiap penulis memperoleh pengetahuan, wawasan, serta seluruh sarana penunjang yang dibutuhkan dalam proses penyusunan karya tulis, baik yang dibuat melalui aplikasi digital maupun secara tulisan tangan."},
    {"label": "C", "text": "Membantu setiap penulis menemukan solusi atas berbagai kendala yang dihadapi selama proses penulisan karya tulis, baik berbasis aplikasi maupun tulisan tangan, sehingga setiap karya dapat berkembang secara maksimal."}
  ],
  "logo_visible": true,
  "logo_title": "Makna Logo",
  "logo_image_url": "",
  "logo_image_alt": "",
  "logo_items": [
    {"title": "Perisai", "text": "Bentuk dasar logo adalah perisai.", "visible": true},
    {"title": "Peta Indonesia", "text": "Di dalam logo terdapat peta Indonesia.", "visible": true},
    {"title": "Biru dan Putih", "text": "Warna logo adalah biru dan putih.", "visible": true},
    {"title": "Pena dan Kertas", "text": "Logo memuat pena dan kertas.", "visible": true},
    {"title": "Tujuh Sayap", "text": "Tujuh sayap melambangkan bulan Juli.", "visible": true},
    {"title": "Dua Tanduk", "text": "Dua tanduk melambangkan dua Owner.", "visible": true},
    {"title": "Putih", "text": "Warna putih melambangkan awal yang bersih, kertas kosong, dan niat yang tulus.", "visible": true}
  ],
  "sections": [],
  "visi_misi_title": "Visi & Misi",
  "visi_misi_intro": "",
  "admin_title": "Para Admin",
  "admin_intro": "Kenalan dengan para admin yang mengelola AKSPEN RUSA.",
  "admin_empty_title": "Para admin belum ditampilkan",
  "admin_empty_text": "Perkenalan para admin AKSPEN RUSA akan tampil di sini.",
  "admins": [],
  "explore_title": "Explore",
  "explore_intro": "Temukan AKSPEN RUSA di media sosial dan web lainnya.",
  "explore_links": [
    {"label": "Instagram", "handle": "@akspen.rusa", "url": "https://www.instagram.com/akspen.rusa/", "icon": "instagram", "visible": true, "sort_order": 10}
  ],
  "cta_visible": true,
  "cta_title": "Ikuti AKSPEN RUSA",
  "cta_text": "Temukan kami di Instagram @akspen.rusa.",
  "cta_button_label": "Instagram @akspen.rusa",
  "cta_button_link": "https://www.instagram.com/akspen.rusa/"
}
$json$::jsonb)
ON CONFLICT (id) DO NOTHING;
