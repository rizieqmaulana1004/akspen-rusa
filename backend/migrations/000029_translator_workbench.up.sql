-- 000029_translator_workbench — structured milestone rejection and
-- server-side translation drafts (autosave) for the workbench.
ALTER TABLE contract_milestones
  ADD COLUMN reject_reason TEXT NOT NULL DEFAULT '',
  ADD COLUMN reject_category TEXT NOT NULL DEFAULT '',
  ADD COLUMN rejected_at TIMESTAMPTZ;

-- One working draft per contract chapter, owned by the worker.
-- Drafts are NOT chapters: nothing here is publishable until the
-- normal deliver -> accept flow runs, so quarantine/escrow rules
-- are untouched.
CREATE TABLE translation_drafts (
  contract_id UUID NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  chapter_number INT NOT NULL CHECK (chapter_number >= 1),
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (contract_id, chapter_number)
);
