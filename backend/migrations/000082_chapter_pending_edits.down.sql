DROP TABLE IF EXISTS chapter_pending_edits;
ALTER TABLE chapter_versions DROP CONSTRAINT IF EXISTS chapter_versions_source_check;
ALTER TABLE chapter_versions ADD CONSTRAINT chapter_versions_source_check
  CHECK (source IN ('publish', 'autosave', 'restore', 'suggestion'));
