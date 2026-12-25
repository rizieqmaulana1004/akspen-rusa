DROP TABLE IF EXISTS translation_drafts;
ALTER TABLE contract_milestones
  DROP COLUMN IF EXISTS rejected_at,
  DROP COLUMN IF EXISTS reject_category,
  DROP COLUMN IF EXISTS reject_reason;
