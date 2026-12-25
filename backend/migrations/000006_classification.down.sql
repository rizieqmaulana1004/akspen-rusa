-- 000006_classification.down.sql — drop classification (tags + country).
DROP TABLE IF EXISTS novel_tags;
DROP TABLE IF EXISTS tags;
DROP INDEX IF EXISTS idx_novels_status_popular;
DROP INDEX IF EXISTS idx_novels_country_popular;
ALTER TABLE novels DROP COLUMN IF EXISTS country;
