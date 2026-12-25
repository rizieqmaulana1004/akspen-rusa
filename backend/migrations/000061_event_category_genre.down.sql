-- 000061_event_category_genre down. Category/genre are catalogue
-- metadata only (no ledger rows reference them), so dropping them
-- loses grouping, never money history.
DROP INDEX IF EXISTS idx_coin_events_active_genre;
DROP INDEX IF EXISTS idx_coin_events_active_category;
ALTER TABLE coin_events
  DROP COLUMN IF EXISTS genre,
  DROP COLUMN IF EXISTS category;
