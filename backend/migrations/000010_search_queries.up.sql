-- 000010_search_queries.up.sql — popular-search aggregation for the
-- search card (Maulana, 2026-12-13): the magnifier icon opens a search
-- panel with history (localStorage, client-side), most-searched terms
-- (this table), and recommendations.
--
-- Privacy: only the normalized query text, an optional user id (NULL
-- for anonymous searches), and a timestamp are stored. No IP address,
-- no user agent, no result clicks. Rows older than the 30-day
-- aggregation window simply stop counting toward "popular".

CREATE TABLE search_queries (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- Normalized form: trimmed, lowercased, internal whitespace collapsed.
  -- This is both the aggregation key and the display text.
  query       TEXT NOT NULL CHECK (char_length(query) BETWEEN 1 AND 80),
  user_id     UUID REFERENCES users(id) ON DELETE SET NULL,
  -- Seed rows (below) keep the "most searched" section non-empty on a
  -- fresh database; they age out of the 30-day window on their own.
  is_seed     BOOLEAN NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX search_queries_created_idx ON search_queries (created_at DESC);
CREATE INDEX search_queries_query_created_idx
  ON search_queries (query, created_at DESC);

-- Seed popular terms, only when the table is empty (fresh database or
-- first run after this migration). Counts are modest and staggered so
-- the ranking looks natural; is_seed marks them clearly.
INSERT INTO search_queries (query, is_seed)
SELECT term, TRUE
FROM (VALUES
  ('senja', 24),
  ('romansa', 21),
  ('balas dendam', 18),
  ('ceo', 16),
  ('reinkarnasi', 14),
  ('misteri', 12),
  ('tokoh utama sangar', 10),
  ('akhir bahagia', 8)
) AS seed(term, n)
CROSS JOIN generate_series(1, seed.n)
WHERE NOT EXISTS (SELECT 1 FROM search_queries);
