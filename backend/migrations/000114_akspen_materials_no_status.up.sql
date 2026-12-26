-- Materi tanpa status (Rizieq, 2026-12-26): yang dibuat/diubah
-- admin langsung terbit. Kolom status dipertahankan internal
-- (query ujian/badge lama memfilter 'published'), tapi semua
-- baris dinormalisasi ke published dan default-nya published.
UPDATE akspen_materials
   SET status = 'published',
       published_at = COALESCE(published_at, now())
 WHERE status <> 'published';
ALTER TABLE akspen_materials
  ALTER COLUMN status SET DEFAULT 'published';
