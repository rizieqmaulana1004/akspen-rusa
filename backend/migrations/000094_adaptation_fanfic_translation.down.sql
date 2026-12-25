-- Undo 000094: kembalikan CHECK lisensi fanfic ke 0..80 (000014).
-- Nilai lisensi yang sudah di-cap ke 20 TIDAK dikembalikan (nilai
-- aslinya tidak disimpan; penulis bisa menaikkan lagi manual bila
-- konsep lama dipulihkan). Baris adaptation_licenses kind 'fanfic'
-- dibiarkan: tabel fondasi itu milik 000091.
ALTER TABLE fanfic_licenses
  DROP CONSTRAINT IF EXISTS fanfic_licenses_author_share_percent_check;
ALTER TABLE fanfic_licenses
  ADD CONSTRAINT fanfic_licenses_author_share_percent_check
  CHECK (author_share_percent BETWEEN 0 AND 80);
