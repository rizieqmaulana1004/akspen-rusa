-- 000031_voice_escrow_audio — voice-over escrow + audio deliverables.
-- Direct-scheme projects hold the full price in escrow at accept and
-- release per accepted chapter (fee snapshot, same pattern as cover
-- contracts). Existing projects keep escrow_total = 0 (no retroactive
-- hold on deals already running).
ALTER TABLE audiobook_projects
  ADD COLUMN escrow_total BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN escrow_released BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN escrow_refunded BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN platform_fee_percent INT NOT NULL DEFAULT 30;

CREATE TABLE audiobook_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES audiobook_projects(id) ON DELETE CASCADE,
  chapter_number INT NOT NULL CHECK (chapter_number >= 1),
  audio_name TEXT NOT NULL,
  duration_seconds INT NOT NULL DEFAULT 0 CHECK (duration_seconds >= 0),
  status TEXT NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted', 'accepted', 'revision')),
  revision_reason TEXT NOT NULL DEFAULT '',
  released_coins BIGINT NOT NULL DEFAULT 0,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ,
  UNIQUE (project_id, chapter_number)
);
CREATE INDEX idx_audiobook_deliveries_project
  ON audiobook_deliveries (project_id, chapter_number);
