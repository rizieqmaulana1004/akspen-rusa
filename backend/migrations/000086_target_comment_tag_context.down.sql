-- Undo 000086: target tag + konteks klik dibuang. Komentar tag
-- ikut terhapus karena target-nya tidak dikenal skema lama.
DELETE FROM novel_target_comments
 WHERE target IN ('tag', 'notes', 'character');
ALTER TABLE novel_target_comments
  DROP CONSTRAINT IF EXISTS novel_target_comments_context_check;
ALTER TABLE novel_target_comments
  DROP CONSTRAINT IF EXISTS novel_target_comments_target_tag_check;
ALTER TABLE novel_target_comments
  ADD CONSTRAINT novel_target_comments_target_check
  CHECK (target IN ('cover', 'synopsis', 'title',
                    'structure', 'outline', 'detail'));
ALTER TABLE novel_target_comments
  DROP COLUMN IF EXISTS context_label,
  DROP COLUMN IF EXISTS context_key;
