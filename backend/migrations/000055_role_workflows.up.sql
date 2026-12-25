-- 000055_role_workflows — editor chapter handover, cover sketch stage,
-- voice counter-offers + revision counting, studio-deal messages and
-- deadline extensions (cover/audiobook parity with marketplace
-- contracts), and structured talent packages/availability.

-- Editor: per-chapter review handover. The editor submits a chapter
-- as reviewed (with an optional note); the writer accepts it or sends
-- it back for another pass with a reason. One row per contract+chapter;
-- resubmission after a revision request reopens the same row.
CREATE TABLE editor_chapter_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id UUID NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  chapter_number INT NOT NULL CHECK (chapter_number >= 1),
  status TEXT NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted', 'accepted', 'revision')),
  note TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 2000),
  revision_reason TEXT NOT NULL DEFAULT ''
    CHECK (char_length(revision_reason) <= 1000),
  revision_count INT NOT NULL DEFAULT 0 CHECK (revision_count >= 0),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (contract_id, chapter_number)
);
CREATE INDEX idx_editor_reviews_contract
  ON editor_chapter_reviews (contract_id, chapter_number);

-- Illustrator: sketch stage before the final cover. Approving the
-- sketch releases the first escrow tranche (30% of the held total);
-- the final acceptance releases the remainder. released_coins records
-- the gross tranche so the contract escrow counters stay auditable.
CREATE TABLE cover_sketch_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id UUID NOT NULL UNIQUE REFERENCES cover_contracts(id)
    ON DELETE CASCADE,
  cover_url TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted', 'approved', 'revision')),
  revision_reason TEXT NOT NULL DEFAULT ''
    CHECK (char_length(revision_reason) <= 1000),
  revision_count INT NOT NULL DEFAULT 0 CHECK (revision_count >= 0),
  released_coins BIGINT NOT NULL DEFAULT 0 CHECK (released_coins >= 0),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Voice over: applicants may counter the job terms (their own total
-- price for direct jobs, their own share for revenue-share jobs).
-- Accepting uses the proposed terms when present.
ALTER TABLE audiobook_applications
  ADD COLUMN proposed_price_coins INT
    CHECK (proposed_price_coins BETWEEN 1 AND 1000000),
  ADD COLUMN proposed_revenue_percent INT
    CHECK (proposed_revenue_percent BETWEEN 1 AND 80);
-- Revision requests per delivery, so revisions_included is enforced
-- instead of only displayed.
ALTER TABLE audiobook_deliveries
  ADD COLUMN revision_count INT NOT NULL DEFAULT 0
    CHECK (revision_count >= 0);

-- Cover/audiobook deal messages + deadline extensions, mirroring
-- contract_messages / contract_deadline_extensions for marketplace
-- contracts. ref_type matches studio_ratings.
CREATE TABLE studio_deal_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ref_type TEXT NOT NULL CHECK (ref_type IN ('cover_contract', 'audiobook_project')),
  ref_id UUID NOT NULL,
  sender_id UUID NOT NULL REFERENCES users(id),
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 5000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_studio_deal_messages_ref
  ON studio_deal_messages (ref_type, ref_id, created_at);

CREATE TABLE studio_deadline_extensions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ref_type TEXT NOT NULL CHECK (ref_type IN ('cover_contract', 'audiobook_project')),
  ref_id UUID NOT NULL,
  requested_by UUID NOT NULL REFERENCES users(id),
  days INT NOT NULL CHECK (days BETWEEN 1 AND 180),
  reason TEXT NOT NULL CHECK (char_length(reason) BETWEEN 3 AND 1000),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  decided_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ
);
CREATE INDEX idx_studio_extensions_ref
  ON studio_deadline_extensions (ref_type, ref_id, created_at DESC);
CREATE UNIQUE INDEX idx_studio_extensions_one_pending
  ON studio_deadline_extensions (ref_type, ref_id) WHERE status = 'pending';

-- Structured talent packages + availability on all three role
-- profiles. packages: [{name, description, price_coins, unit}] (max 5,
-- validated in handlers). available_from/weekly_hours make the
-- accepting_jobs flag schedulable instead of binary.
ALTER TABLE worker_profiles
  ADD COLUMN packages JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN available_from DATE,
  ADD COLUMN weekly_hours INT CHECK (weekly_hours BETWEEN 1 AND 168);
ALTER TABLE voice_profiles
  ADD COLUMN packages JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN available_from DATE,
  ADD COLUMN weekly_hours INT CHECK (weekly_hours BETWEEN 1 AND 168);
ALTER TABLE illustrator_profiles
  ADD COLUMN packages JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN available_from DATE,
  ADD COLUMN weekly_hours INT CHECK (weekly_hours BETWEEN 1 AND 168);
