DROP INDEX IF EXISTS novels_public_idx;
ALTER TABLE novels DROP COLUMN IF EXISTS is_public;
