DROP TABLE IF EXISTS studio_ratings;
ALTER TABLE audiobook_projects
  DROP COLUMN IF EXISTS dispute_reason,
  DROP COLUMN IF EXISTS revisions_included,
  DROP COLUMN IF EXISTS deadline_at,
  DROP CONSTRAINT audiobook_projects_status_check,
  ADD CONSTRAINT audiobook_projects_status_check
    CHECK (status IN ('active', 'completed', 'cancelled'));
ALTER TABLE cover_contracts
  DROP COLUMN IF EXISTS dispute_reason,
  DROP COLUMN IF EXISTS reject_reason,
  DROP COLUMN IF EXISTS revision_count,
  DROP COLUMN IF EXISTS revisions_included,
  DROP COLUMN IF EXISTS deadline_at,
  DROP CONSTRAINT cover_contracts_status_check,
  ADD CONSTRAINT cover_contracts_status_check
    CHECK (status IN ('active', 'delivered', 'completed', 'cancelled'));
ALTER TABLE audiobook_jobs
  DROP COLUMN IF EXISTS revisions_included,
  DROP COLUMN IF EXISTS deadline_days;
ALTER TABLE cover_jobs
  DROP COLUMN IF EXISTS revisions_included,
  DROP COLUMN IF EXISTS deadline_days;
