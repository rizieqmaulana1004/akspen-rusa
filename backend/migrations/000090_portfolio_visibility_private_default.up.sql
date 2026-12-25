-- 000090: default galeri Ilustrator = Pribadi (audit Area C
-- 2026-12-24). 000087 memberi DEFAULT 'public' untuk baris lama
-- yang memang sudah tampil publik, tapi default itu ikut berlaku
-- untuk gambar baru yang visibilitasnya tidak disebut: gambar
-- baru bisa bocor ke profil publik tanpa pilihan pemilik.
-- Baris lama TIDAK diubah (yang publik tetap publik, yang
-- dipindah 000088 tetap pribadi); hanya default insert baru.
ALTER TABLE illustrator_portfolio
  ALTER COLUMN visibility SET DEFAULT 'private';
