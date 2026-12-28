-- 000131_akspen_follow_worldbuilding — ikuti penulis + notifikasi
-- bab baru + halaman Worldbuilding privat (Rizieq, 2026-12-29:
-- "1 ikuti penulis + notifikasi bab baru, 2 Worldbuilding Studio").
--
-- follows: satu baris per pengikut+penulis. Self-follow dicegah
-- CHECK (handler juga menolak 400 cannot_follow_self). User
-- terhapus ikut menghapus barisnya dua arah.
CREATE TABLE follows (
  follower_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  author_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (follower_id, author_id),
  CHECK (follower_id <> author_id)
);
-- Jumlah pengikut + fan-out notifikasi per penulis.
CREATE INDEX idx_follows_author ON follows (author_id, created_at DESC);
-- Ikuti warisan Novelovia (user_follows 000051, rutenya 410 di
-- AKSPEN) dipindah ke sini supaya satu sumber kebenaran: hitungan
-- pengikut profil/achievement/ekspor membaca follows mulai
-- sekarang. Tabel lama dibiarkan (tidak dihapus) untuk rollback.
INSERT INTO follows (follower_id, author_id, created_at)
SELECT follower_id, followed_id, created_at FROM user_follows
 WHERE follower_id <> followed_id
ON CONFLICT (follower_id, author_id) DO NOTHING;

-- Penanda notifikasi bab baru sudah diklaim/dikirim ke pengikut.
-- NULL = belum dinotifikasi (bab terjadwal masa depan, atau bab
-- yang jatuh tempo saat novelnya belum published). Bab yang sudah
-- terbaca sebelum fitur ini ada di-backfill notified_at =
-- published_at supaya pengikut baru tidak dibanjiri notifikasi bab
-- lama; bab terjadwal masa depan tetap NULL dan sweeper
-- menotifikasinya saat jatuh tempo. Dedupe per penerima juga
-- dijaga handler (satu akspen_chapter_new per pengikut per bab),
-- jadi unpublish+publish ulang tidak spam.
ALTER TABLE akspen_chapter_publications
  ADD COLUMN notified_at TIMESTAMPTZ;
UPDATE akspen_chapter_publications
   SET notified_at = published_at
 WHERE published_at <= now();
CREATE INDEX idx_akspen_chapter_publications_unnotified
  ON akspen_chapter_publications (published_at)
  WHERE notified_at IS NULL;

-- Worldbuilding: jenis halaman privat baru di novel_documents
-- (sekeluarga outline/structure/notes, authz Tokoh & Kata yang
-- sama, tidak pernah dibaca rute publik mana pun). Isi body JSON
-- terstruktur bebas format worldbuilding-v1 (characters/places/
-- timeline/glossary/maps), dinormalkan di documents.go.
ALTER TABLE novel_documents DROP CONSTRAINT IF EXISTS novel_documents_kind_check;
ALTER TABLE novel_documents ADD CONSTRAINT novel_documents_kind_check
  CHECK (kind IN ('outline', 'structure', 'notes', 'worldbuilding'));
