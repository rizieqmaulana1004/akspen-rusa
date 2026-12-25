-- 000064: admin-customisable homepage sections (Maulana, 2026-12-16).
-- Admin adds/reorders/hides sections, renames titles, and picks the
-- novel source (popular/rating/updated/completed/editor/genre/tag/
-- status/manual picks). Seeded with the current homepage layout.
CREATE TABLE home_sections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind TEXT NOT NULL CHECK (kind IN ('ranking', 'grid', 'editor', 'genre', 'cta')),
  title_id TEXT NOT NULL DEFAULT '' CHECK (char_length(title_id) <= 120),
  title_en TEXT NOT NULL DEFAULT '' CHECK (char_length(title_en) <= 120),
  source_type TEXT NOT NULL DEFAULT 'popular'
    CHECK (source_type IN ('popular', 'rating', 'updated', 'completed',
                           'editor', 'genre', 'tag', 'status', 'manual', 'none')),
  source_value TEXT NOT NULL DEFAULT '' CHECK (char_length(source_value) <= 100),
  novel_slugs TEXT[] NOT NULL DEFAULT '{}',
  item_limit INT NOT NULL DEFAULT 10 CHECK (item_limit BETWEEN 1 AND 30),
  sort_order INT NOT NULL DEFAULT 0,
  is_visible BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_home_sections_order ON home_sections (sort_order, created_at);

INSERT INTO home_sections (kind, title_id, title_en, source_type, item_limit, sort_order) VALUES
  ('ranking', 'Peringkat 10 Teratas', 'Top 10 Ranking', 'popular', 10, 10),
  ('grid', 'Populer', 'Popular', 'popular', 10, 20),
  ('editor', 'Pilihan Editor', 'Editor''s Picks', 'editor', 6, 30),
  ('grid', 'Novel Tamat Pilihan', 'Completed Picks', 'completed', 10, 40),
  ('grid', 'Rating Tertinggi', 'Top Rated', 'rating', 10, 50),
  ('grid', 'Baru Diperbarui', 'Recently Updated', 'updated', 10, 60),
  ('genre', 'Jelajahi Genre', 'Explore Genres', 'none', 10, 70),
  ('cta', '', '', 'none', 10, 80);
