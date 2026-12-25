-- Rollback: restore the non-empty title requirement. Untitled
-- drafts get a placeholder first so the constraint can apply.

UPDATE chapters SET title = 'Tanpa Judul' WHERE title = '';
ALTER TABLE chapters DROP CONSTRAINT IF EXISTS chapters_title_check;
ALTER TABLE chapters
  ADD CONSTRAINT chapters_title_check
  CHECK (char_length(title) BETWEEN 1 AND 200);
