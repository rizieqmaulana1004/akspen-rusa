DROP INDEX IF EXISTS idx_comments_parent;
ALTER TABLE comments DROP COLUMN IF EXISTS parent_id;
-- gift kinds stay in the CHECK (ledger rows may reference them).
