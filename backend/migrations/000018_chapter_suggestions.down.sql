-- Undo 000018: suggestion snapshots become plain autosaves so the
-- narrower source check can be restored without losing history.
UPDATE chapter_versions SET source = 'autosave' WHERE source = 'suggestion';
ALTER TABLE chapter_versions DROP CONSTRAINT chapter_versions_source_check;
ALTER TABLE chapter_versions ADD CONSTRAINT chapter_versions_source_check
  CHECK (source IN ('publish', 'autosave', 'restore'));

DROP TABLE IF EXISTS suggestion_replies;
DROP TABLE IF EXISTS chapter_suggestions;
