-- 000061_event_category_genre — dynamic event catalogue for the
-- Acara page: many events at once, grouped by an admin-chosen
-- category slug (e.g. 'koin', 'lomba') and an optional genre slug
-- (e.g. 'fantasi', 'romansa') so writing contests per genre can
-- coexist with plain coin quests. Slugs are normalised + validated
-- in the admin handler (lowercase [a-z0-9-], 1-60 chars; genre may
-- be empty = not genre-bound). Existing events become 'koin' with
-- no genre, which is exactly what they were.
ALTER TABLE coin_events
  ADD COLUMN category TEXT NOT NULL DEFAULT 'koin',
  ADD COLUMN genre TEXT NOT NULL DEFAULT '';

CREATE INDEX idx_coin_events_active_category
  ON coin_events (is_active, category);
CREATE INDEX idx_coin_events_active_genre
  ON coin_events (is_active, genre);
