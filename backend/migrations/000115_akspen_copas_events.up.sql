-- 000115_akspen_copas_events — log percobaan copas AKSPEN RUSA
-- (Rizieq, 2026-12-26: deteksi copas hanya yang 3 kali coba ke
-- atas, tampilkan email, tempat copas + apa yang dicopas, nama
-- lengkap). Sinyal lama user_signals cuma hitungan ter-hash tanpa
-- lokasi/teks, jadi percobaan baru dicatat sebagai event.
CREATE TABLE IF NOT EXISTS akspen_copas_events (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'copy_attempt'
    CHECK (kind IN ('copy_attempt', 'context_menu', 'devtools')),
  path TEXT NOT NULL DEFAULT '' CHECK (char_length(path) <= 300),
  page_title TEXT NOT NULL DEFAULT '' CHECK (char_length(page_title) <= 200),
  snippet TEXT NOT NULL DEFAULT '' CHECK (char_length(snippet) <= 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_akspen_copas_user_time
  ON akspen_copas_events (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_akspen_copas_time
  ON akspen_copas_events (created_at DESC);
