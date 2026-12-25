-- Down: restore the pre-000015 kind set. Terms fold back to 'lore'
-- (their original legacy kind is not recoverable).
ALTER TABLE bible_entries DROP CONSTRAINT bible_entries_kind_check;
ALTER TABLE bible_entries ADD CONSTRAINT bible_entries_kind_check
  CHECK (kind IN ('character', 'setting', 'lore', 'item', 'faction', 'term'));
UPDATE bible_entries SET kind = 'lore' WHERE kind = 'term';
ALTER TABLE bible_entries DROP CONSTRAINT bible_entries_kind_check;
ALTER TABLE bible_entries ADD CONSTRAINT bible_entries_kind_check
  CHECK (kind IN ('character', 'setting', 'lore', 'item', 'faction'));
