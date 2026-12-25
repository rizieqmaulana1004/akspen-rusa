DELETE FROM akspen_glossary_terms WHERE kind = 'sastra';
ALTER TABLE akspen_glossary_terms DROP COLUMN IF EXISTS kind;
