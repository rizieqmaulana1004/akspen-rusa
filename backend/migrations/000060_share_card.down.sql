ALTER TABLE novels
  DROP COLUMN IF EXISTS share_layout,
  DROP COLUMN IF EXISTS share_theme,
  DROP COLUMN IF EXISTS share_quote,
  DROP COLUMN IF EXISTS share_headline;
