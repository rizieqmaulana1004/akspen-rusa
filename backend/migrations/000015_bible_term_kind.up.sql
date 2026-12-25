-- 000015_bible_term_kind.up.sql — @ mentions narrowed to characters +
-- frequent words/terms (Maulana, 2026-12-13). Legacy setting/lore/
-- item/faction entries become terms; name/summary/details untouched.
UPDATE bible_entries SET kind = 'term'
 WHERE kind IN ('setting', 'lore', 'item', 'faction');
ALTER TABLE bible_entries DROP CONSTRAINT bible_entries_kind_check;
ALTER TABLE bible_entries ADD CONSTRAINT bible_entries_kind_check
  CHECK (kind IN ('character', 'term'));
