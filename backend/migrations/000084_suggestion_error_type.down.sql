-- Undo 000084: tipe kesalahan saran Editor dibuang; saran lama
-- kembali tanpa label tipe (pengganti kosong tetap berarti hapus).
ALTER TABLE chapter_suggestions
  DROP CONSTRAINT IF EXISTS chapter_suggestions_delete_error_type_check;
ALTER TABLE chapter_suggestions
  DROP CONSTRAINT IF EXISTS chapter_suggestions_error_type_check;
ALTER TABLE chapter_suggestions
  DROP COLUMN IF EXISTS error_type;
