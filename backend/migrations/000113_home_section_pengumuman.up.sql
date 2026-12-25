-- 000113: pengumuman jadi section Beranda beneran (Rizieq,
-- 2026-12-26: Konfigurasi Beranda + Section Beranda digabung
-- satu, jangan dobel). Isi teks pengumuman tetap di konfigurasi
-- Beranda; section ini mengatur judul, posisi, tampil/sembunyi.
ALTER TABLE home_sections DROP CONSTRAINT IF EXISTS home_sections_kind_check;
ALTER TABLE home_sections ADD CONSTRAINT home_sections_kind_check
  CHECK (kind IN ('ranking','grid','editor','genre','cta','materi','badge','tanya_ai','praktik','tools','pengumuman'));
INSERT INTO home_sections (kind, title_id, title_en, source_type, item_limit, sort_order, is_visible)
SELECT 'pengumuman', 'Pengumuman', 'Announcement', 'none', 1, 5, TRUE
WHERE NOT EXISTS (SELECT 1 FROM home_sections WHERE kind = 'pengumuman');
