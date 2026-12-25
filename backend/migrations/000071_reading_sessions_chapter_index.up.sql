-- 000071: indeks seri pembaca per karya (Studio Penulis,
-- Maulana 2026-12-17). Grafik Statistik Pembaca mengelompokkan
-- reading_sessions per bab novel + hari; indeks lama
-- (user_id, chapter_id, started_at) tidak membantu query per bab.
CREATE INDEX IF NOT EXISTS idx_reading_sessions_chapter_started
  ON reading_sessions (chapter_id, started_at);
