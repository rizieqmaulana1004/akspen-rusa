ALTER TABLE contracts
  DROP COLUMN IF EXISTS deadline_at,
  DROP COLUMN IF EXISTS revisions_included;
ALTER TABLE marketplace_jobs
  DROP COLUMN IF EXISTS deadline_days,
  DROP COLUMN IF EXISTS revisions_included;
DROP TABLE IF EXISTS translation_draft_versions;
