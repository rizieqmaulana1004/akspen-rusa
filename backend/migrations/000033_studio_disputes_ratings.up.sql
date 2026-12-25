-- 000033_studio_disputes_ratings — deadline/revision terms, dispute
-- state, and two-way ratings for cover + audiobook work.
ALTER TABLE cover_jobs
  ADD COLUMN deadline_days INT CHECK (deadline_days BETWEEN 1 AND 365),
  ADD COLUMN revisions_included INT NOT NULL DEFAULT 2
    CHECK (revisions_included BETWEEN 0 AND 20);
ALTER TABLE audiobook_jobs
  ADD COLUMN deadline_days INT CHECK (deadline_days BETWEEN 1 AND 365),
  ADD COLUMN revisions_included INT NOT NULL DEFAULT 2
    CHECK (revisions_included BETWEEN 0 AND 20);

ALTER TABLE cover_contracts
  DROP CONSTRAINT cover_contracts_status_check,
  ADD CONSTRAINT cover_contracts_status_check
    CHECK (status IN ('active', 'delivered', 'completed', 'cancelled', 'disputed')),
  ADD COLUMN deadline_at TIMESTAMPTZ,
  ADD COLUMN revisions_included INT NOT NULL DEFAULT 2,
  ADD COLUMN revision_count INT NOT NULL DEFAULT 0,
  ADD COLUMN reject_reason TEXT NOT NULL DEFAULT '',
  ADD COLUMN dispute_reason TEXT NOT NULL DEFAULT '';

ALTER TABLE audiobook_projects
  DROP CONSTRAINT audiobook_projects_status_check,
  ADD CONSTRAINT audiobook_projects_status_check
    CHECK (status IN ('active', 'completed', 'cancelled', 'disputed')),
  ADD COLUMN deadline_at TIMESTAMPTZ,
  ADD COLUMN revisions_included INT NOT NULL DEFAULT 2,
  ADD COLUMN dispute_reason TEXT NOT NULL DEFAULT '';

CREATE TABLE studio_ratings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ref_type TEXT NOT NULL CHECK (ref_type IN ('cover_contract', 'audiobook_project')),
  ref_id UUID NOT NULL,
  rater_id UUID NOT NULL REFERENCES users(id),
  ratee_id UUID NOT NULL REFERENCES users(id),
  stars INT NOT NULL CHECK (stars BETWEEN 1 AND 5),
  comment TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (ref_type, ref_id, rater_id)
);
CREATE INDEX idx_studio_ratings_ratee ON studio_ratings (ratee_id);
