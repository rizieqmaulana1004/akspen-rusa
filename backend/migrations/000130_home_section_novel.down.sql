DELETE FROM home_sections WHERE kind = 'novel';
ALTER TABLE home_sections DROP CONSTRAINT IF EXISTS home_sections_kind_check;
ALTER TABLE home_sections ADD CONSTRAINT home_sections_kind_check
  CHECK (kind IN ('ranking','grid','editor','genre','cta','materi','badge','tanya_ai','praktik','tools','pengumuman'));
