-- 000130: Novel Member jadi section Beranda (Rizieq, 2026-12-28:
-- "ini belum ada novel ya?" di Tambah Section Beranda). Isi sama
-- pola Materi: sumber terbaru / pilihan sendiri (novel_slugs).
ALTER TABLE home_sections DROP CONSTRAINT IF EXISTS home_sections_kind_check;
ALTER TABLE home_sections ADD CONSTRAINT home_sections_kind_check
  CHECK (kind IN ('ranking','grid','editor','genre','cta','materi','novel','badge','tanya_ai','praktik','tools','pengumuman'));
INSERT INTO home_sections (kind, title_id, title_en, source_type, item_limit, sort_order, is_visible)
SELECT 'novel', 'Novel Member', 'Member Novels', 'updated', 8, 15, TRUE
WHERE NOT EXISTS (SELECT 1 FROM home_sections WHERE kind = 'novel');
