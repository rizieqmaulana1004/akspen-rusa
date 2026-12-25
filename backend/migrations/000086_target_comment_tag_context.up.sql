-- 000086: komentar Editor per target jadi modal klik-target
-- (Rizieq 2026-12-21). Detail Novel ruang tamu bersih seperti
-- detail pembaca: klik judul/cover/sinopsis/tag/detail membuka
-- modal komentar, sama seperti klik node Outline/Struktur
-- Konflik, Catatan, dan Tokoh & Kata. Tag/Catatan/Tokoh jadi
-- target sendiri, dan konteks klik (node
-- struktur/outline, tag tertentu) disimpan server-side supaya
-- penulis tahu komentar itu soal node/tag yang mana.
ALTER TABLE novel_target_comments
  ADD COLUMN IF NOT EXISTS context_key TEXT,
  ADD COLUMN IF NOT EXISTS context_label TEXT;

ALTER TABLE novel_target_comments
  DROP CONSTRAINT IF EXISTS novel_target_comments_target_check;
ALTER TABLE novel_target_comments
  DROP CONSTRAINT IF EXISTS novel_target_comments_target_tag_check;
ALTER TABLE novel_target_comments
  ADD CONSTRAINT novel_target_comments_target_tag_check
  CHECK (target IN ('cover', 'synopsis', 'title', 'tag',
                    'structure', 'outline', 'detail',
                    'notes', 'character'));

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'novel_target_comments_context_check'
  ) THEN
    ALTER TABLE novel_target_comments
      ADD CONSTRAINT novel_target_comments_context_check
      CHECK ((context_key IS NULL OR char_length(context_key) BETWEEN 1 AND 120)
         AND (context_label IS NULL OR char_length(context_label) BETWEEN 1 AND 200));
  END IF;
END $$;
