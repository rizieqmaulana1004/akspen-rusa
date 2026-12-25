-- 000041_contract_deadline_revisions — editor/translator queue terms.
-- Marketplace jobs may carry a deadline (days from contract start) and
-- an included-revision count; accepting a bid snapshots both onto the
-- contract (deadline_at = start + deadline_days). NULL deadline means
-- the job set none — the studio queue then falls back to the worker's
-- per-chapter deadlines and says so. No money/escrow columns change.
ALTER TABLE marketplace_jobs
  ADD COLUMN deadline_days INT CHECK (deadline_days BETWEEN 1 AND 365),
  ADD COLUMN revisions_included INT NOT NULL DEFAULT 2
    CHECK (revisions_included BETWEEN 0 AND 20);
ALTER TABLE contracts
  ADD COLUMN deadline_at TIMESTAMPTZ,
  ADD COLUMN revisions_included INT NOT NULL DEFAULT 2
    CHECK (revisions_included BETWEEN 0 AND 20);

-- Translator draft version history: autosave snapshots (throttled in
-- the handler) so the target editor has writer-grade version history
-- without the draft ever becoming a publishable chapter.
CREATE TABLE translation_draft_versions (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seq            BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
  contract_id    UUID NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  chapter_number INT NOT NULL CHECK (chapter_number >= 1),
  title          TEXT NOT NULL DEFAULT '',
  body           TEXT NOT NULL DEFAULT '',
  word_count     INT NOT NULL DEFAULT 0,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_translation_draft_versions
  ON translation_draft_versions (contract_id, chapter_number, seq DESC);
