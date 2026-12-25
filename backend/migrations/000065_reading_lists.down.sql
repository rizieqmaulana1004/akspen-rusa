DROP INDEX IF EXISTS idx_chapters_release_due;
ALTER TABLE chapters DROP COLUMN IF EXISTS release_notified_at;
DROP TABLE IF EXISTS reading_list_items;
DROP TABLE IF EXISTS reading_lists;
