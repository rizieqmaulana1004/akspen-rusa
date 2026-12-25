-- 000012_story_bible.down.sql — drop story bible + chapter editor fields.
DROP TABLE IF EXISTS bible_entries;
ALTER TABLE chapters
  DROP COLUMN IF EXISTS author_note,
  DROP COLUMN IF EXISTS word_target,
  DROP COLUMN IF EXISTS scheduled_at,
  DROP COLUMN IF EXISTS chapter_label;
