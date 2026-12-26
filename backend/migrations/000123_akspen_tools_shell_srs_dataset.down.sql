DROP INDEX IF EXISTS akspen_glossary_source_idx;
DROP TABLE IF EXISTS akspen_studio_trash;
DROP TABLE IF EXISTS akspen_feature_flags;
DROP TABLE IF EXISTS akspen_dataset_snapshots;
ALTER TABLE akspen_glossary_terms
  DROP CONSTRAINT IF EXISTS akspen_glossary_terms_provenance_len,
  DROP COLUMN IF EXISTS source_id,
  DROP COLUMN IF EXISTS source,
  DROP COLUMN IF EXISTS license;
DROP TABLE IF EXISTS akspen_tool_saves;
DROP TABLE IF EXISTS akspen_tool_favorites;
DROP TABLE IF EXISTS akspen_flashcard_reviews;
DROP TABLE IF EXISTS akspen_srs_settings;
DROP INDEX IF EXISTS akspen_flashcards_user_deck_idx;
ALTER TABLE akspen_flashcards
  DROP COLUMN IF EXISTS deck,
  DROP COLUMN IF EXISTS card_type;
