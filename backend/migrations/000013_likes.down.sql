-- 000013_likes.down.sql — drop novel likes + base_likes.
DROP TABLE IF EXISTS novel_likes;
ALTER TABLE novels DROP COLUMN IF EXISTS base_likes;
