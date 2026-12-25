-- 000082: draf perubahan bab terbit (Rizieq 2026-12-20).
-- Edit judul/isi/catatan penulis pada bab LIVE tidak lagi langsung
-- mengubah versi yang dibaca pembaca: perubahan tersimpan di sini
-- sebagai draf perubahan, dan baru mengganti versi live saat penulis
-- menekan Terbitkan Perubahan. Satu draf perubahan per bab.
CREATE TABLE IF NOT EXISTS chapter_pending_edits (
  chapter_id  UUID PRIMARY KEY REFERENCES chapters(id) ON DELETE CASCADE,
  title       TEXT NOT NULL DEFAULT '' CHECK (char_length(title) <= 200),
  body        TEXT NOT NULL DEFAULT '',
  author_note TEXT NOT NULL DEFAULT '' CHECK (char_length(author_note) <= 2000),
  updated_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Snapshot versi saat Terbitkan Perubahan memakai source baru ini
-- (versi live lama + versi baru sama-sama tersimpan di riwayat).
ALTER TABLE chapter_versions DROP CONSTRAINT IF EXISTS chapter_versions_source_check;
ALTER TABLE chapter_versions ADD CONSTRAINT chapter_versions_source_check
  CHECK (source IN ('publish', 'autosave', 'restore', 'suggestion', 'pending_publish'));
