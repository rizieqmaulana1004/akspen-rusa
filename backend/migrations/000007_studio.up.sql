-- 000007_studio.up.sql — Novelovia Creator Studio: voice-over profiles and
-- audiobook jobs/applications/projects.
--
-- Design notes:
--   * voice_over is one of the 8 canonical roles (additive capability in
--     user_capabilities, migration 000004). voice_profiles is the public
--     profile behind that capability; PUT /me/voice-profile upserts the
--     profile AND ensures the capability row exists.
--   * Audiobook hiring mirrors the marketplace job pattern (writer posts
--     a job for their own novel, voice actors apply, writer accepts one
--     application, a project row snapshots the agreed terms) but with
--     two schemes only: direct (fixed price_coins for the whole job) or
--     revenue_share (percent of the novel's audiobook income).
--   * HONEST SCOPE: this slice moves NO coins. There is no escrow hold
--     on job creation, no release on delivery, and no revenue-share
--     split for audiobook income yet — price/percent are recorded terms
--     only. Payment wiring is a later slice (see README "Creator
--     Studio"); until then a project is a work agreement + progress
--     tracker, not a payment guarantee.

-- 1. Voice-over profile (one per user).
CREATE TABLE voice_profiles (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  languages TEXT[] NOT NULL DEFAULT '{}'
    CHECK (cardinality(languages) <= 10),
  sample_note TEXT NOT NULL DEFAULT '' CHECK (char_length(sample_note) <= 1000),
  bio TEXT NOT NULL DEFAULT '' CHECK (char_length(bio) <= 1000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Audiobook jobs posted by writers for their own novels.
CREATE TABLE audiobook_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  writer_id UUID NOT NULL REFERENCES users(id),
  novel_id UUID NOT NULL REFERENCES novels(id),
  scheme TEXT NOT NULL CHECK (scheme IN ('direct', 'revenue_share')),
  price_coins INT CHECK (price_coins BETWEEN 1 AND 1000000),
  revenue_share_percent INT CHECK (revenue_share_percent BETWEEN 1 AND 80),
  chapters_count INT NOT NULL DEFAULT 1 CHECK (chapters_count BETWEEN 1 AND 10000),
  language TEXT NOT NULL CHECK (language ~ '^[a-z]{2,3}(-[a-z]{2})?$'),
  description TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 5000),
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'filled', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Terms consistency: exactly the field matching the scheme is set.
  CHECK (scheme <> 'direct'
         OR (price_coins IS NOT NULL AND revenue_share_percent IS NULL)),
  CHECK (scheme <> 'revenue_share'
         OR (revenue_share_percent IS NOT NULL AND price_coins IS NULL))
);
CREATE INDEX idx_audiobook_jobs_open
  ON audiobook_jobs (status, created_at DESC);
CREATE INDEX idx_audiobook_jobs_writer
  ON audiobook_jobs (writer_id, created_at DESC);

-- 3. Voice-actor applications to audiobook jobs.
CREATE TABLE audiobook_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID NOT NULL REFERENCES audiobook_jobs(id) ON DELETE CASCADE,
  applicant_id UUID NOT NULL REFERENCES users(id),
  message TEXT NOT NULL DEFAULT '' CHECK (char_length(message) <= 2000),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'rejected', 'withdrawn')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX idx_audiobook_applications_one_pending
  ON audiobook_applications (job_id, applicant_id) WHERE status = 'pending';
CREATE INDEX idx_audiobook_applications_job
  ON audiobook_applications (job_id, created_at);
CREATE INDEX idx_audiobook_applications_applicant
  ON audiobook_applications (applicant_id, created_at DESC);

-- 4. Audiobook projects: created when a writer accepts an application.
--    Terms are a snapshot of the job at acceptance time.
CREATE TABLE audiobook_projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID NOT NULL UNIQUE REFERENCES audiobook_jobs(id),
  writer_id UUID NOT NULL REFERENCES users(id),
  voice_actor_id UUID NOT NULL REFERENCES users(id),
  novel_id UUID NOT NULL REFERENCES novels(id),
  scheme TEXT NOT NULL CHECK (scheme IN ('direct', 'revenue_share')),
  price_coins INT CHECK (price_coins BETWEEN 1 AND 1000000),
  revenue_share_percent INT CHECK (revenue_share_percent BETWEEN 1 AND 80),
  chapters_count INT NOT NULL DEFAULT 1 CHECK (chapters_count BETWEEN 1 AND 10000),
  delivered_chapters INT NOT NULL DEFAULT 0
    CHECK (delivered_chapters BETWEEN 0 AND chapters_count),
  language TEXT NOT NULL CHECK (language ~ '^[a-z]{2,3}(-[a-z]{2})?$'),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'completed', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (writer_id <> voice_actor_id),
  CHECK (scheme <> 'direct'
         OR (price_coins IS NOT NULL AND revenue_share_percent IS NULL)),
  CHECK (scheme <> 'revenue_share'
         OR (revenue_share_percent IS NOT NULL AND price_coins IS NULL))
);
CREATE INDEX idx_audiobook_projects_writer
  ON audiobook_projects (writer_id, created_at DESC);
CREATE INDEX idx_audiobook_projects_voice_actor
  ON audiobook_projects (voice_actor_id, created_at DESC);
