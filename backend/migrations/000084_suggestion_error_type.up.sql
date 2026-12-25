-- 000084: tipe kesalahan saran Editor (Rizieq 2026-12-21).
-- Selesai memblok teks, Editor memilih dulu Typo / Kurang Tepat /
-- Hapus, baru mengisi pengganti/komentar. Tipe disimpan server-side
-- supaya penulis melihat label + warna penanda yang sama saat
-- accept/reject: typo kuning, inaccurate biru, delete merah.
-- Hapus adalah usulan menghapus span itu (replacement kosong).
-- Baris lama tanpa tipe tetap NULL, kecuali usulan hapus lama yang
-- memang sudah pasti dari pengganti kosongnya.
ALTER TABLE chapter_suggestions
  ADD COLUMN IF NOT EXISTS error_type TEXT;

UPDATE chapter_suggestions
   SET error_type = 'delete'
 WHERE error_type IS NULL
   AND kind = 'suggestion'
   AND replacement_text = '';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'chapter_suggestions_error_type_check'
  ) THEN
    ALTER TABLE chapter_suggestions
      ADD CONSTRAINT chapter_suggestions_error_type_check
      CHECK (error_type IS NULL
             OR error_type IN ('typo', 'inaccurate', 'delete'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'chapter_suggestions_delete_error_type_check'
  ) THEN
    ALTER TABLE chapter_suggestions
      ADD CONSTRAINT chapter_suggestions_delete_error_type_check
      CHECK (error_type IS DISTINCT FROM 'delete'
             OR (kind = 'suggestion' AND replacement_text = ''));
  END IF;
END $$;
