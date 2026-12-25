-- 000081: Syarat & Ketentuan per event (Rizieq 2026-12-20).
-- Admin menulis S&K ID/EN per campaign dari dashboard; kosong =
-- detail event menampilkan S&K umum platform di frontend.
ALTER TABLE coin_events
  ADD COLUMN IF NOT EXISTS terms_id TEXT NOT NULL DEFAULT ''
    CHECK (char_length(terms_id) <= 10000),
  ADD COLUMN IF NOT EXISTS terms_en TEXT NOT NULL DEFAULT ''
    CHECK (char_length(terms_en) <= 10000);
