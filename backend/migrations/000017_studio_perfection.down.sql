DROP TABLE IF EXISTS author_comment_reads;
DROP TABLE IF EXISTS writing_days;
DROP TABLE IF EXISTS chapter_versions;
DROP INDEX IF EXISTS idx_chapters_novel_sort;
ALTER TABLE chapters DROP COLUMN IF EXISTS sort_order;
