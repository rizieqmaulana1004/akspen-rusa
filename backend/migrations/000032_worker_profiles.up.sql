-- 000032_worker_profiles — public editor/translator profiles
-- (voice/illustrator already have theirs). Samples are short
-- before/after excerpts the worker chooses to publish.
CREATE TABLE worker_profiles (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  capability TEXT NOT NULL CHECK (capability IN ('editor', 'translator')),
  headline TEXT NOT NULL DEFAULT '',
  specialties TEXT NOT NULL DEFAULT '',
  languages TEXT NOT NULL DEFAULT '',
  rate_note TEXT NOT NULL DEFAULT '',
  accepting_jobs BOOLEAN NOT NULL DEFAULT true,
  turnaround_days INT CHECK (turnaround_days BETWEEN 1 AND 365),
  samples JSONB NOT NULL DEFAULT '[]',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, capability)
);
