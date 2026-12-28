-- Rollback 000131: halaman worldbuilding dihapus dulu supaya
-- CHECK kind lama bisa dipasang lagi (data worldbuilding hilang
-- saat rollback — itu konsekuensi turun versi, bukan jalur normal).
DELETE FROM novel_documents WHERE kind = 'worldbuilding';
ALTER TABLE novel_documents DROP CONSTRAINT IF EXISTS novel_documents_kind_check;
ALTER TABLE novel_documents ADD CONSTRAINT novel_documents_kind_check
  CHECK (kind IN ('outline', 'structure', 'notes'));
DROP INDEX IF EXISTS idx_akspen_chapter_publications_unnotified;
ALTER TABLE akspen_chapter_publications DROP COLUMN IF EXISTS notified_at;
-- Kembalikan follow ke tabel warisan sebelum dibuang.
INSERT INTO user_follows (follower_id, followed_id, created_at)
SELECT follower_id, author_id, created_at FROM follows
ON CONFLICT (follower_id, followed_id) DO NOTHING;
DROP TABLE IF EXISTS follows;
