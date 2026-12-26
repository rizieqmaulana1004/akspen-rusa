DELETE FROM akspen_glossary_terms WHERE kind = 'ungkapan';
ALTER TABLE akspen_glossary_terms
  DROP CONSTRAINT IF EXISTS akspen_glossary_terms_kind_check;
ALTER TABLE akspen_glossary_terms
  ADD CONSTRAINT akspen_glossary_terms_kind_check
  CHECK (kind IN ('istilah', 'sastra'));
