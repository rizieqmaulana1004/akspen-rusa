-- 000079: campaign/event reusable admin (Rizieq 2026-12-20).
-- Event bukan lagi sekali pakai: admin memilih audiens
-- (pembaca/kreator), template tampilan (card/banner/row),
-- pengulangan klaim (none/daily/weekly/monthly), batas peserta,
-- dan jenis syarat baru (like, komentar, posting fansart/cosplay,
-- absen beruntun, kontes fansart bermetrik). Undang teman,
-- check-in harian, dan streak existing tetap jalur ledger lama
-- (saldo tidak disentuh) tetapi kini punya toggle admin di
-- platform_settings di samping hadiah dynamic yang sudah ada.
ALTER TABLE coin_events
  ADD COLUMN IF NOT EXISTS audience TEXT NOT NULL DEFAULT 'reader'
    CHECK (audience IN ('reader', 'creator')),
  ADD COLUMN IF NOT EXISTS template TEXT NOT NULL DEFAULT 'card'
    CHECK (template IN ('card', 'banner', 'row')),
  ADD COLUMN IF NOT EXISTS recurrence TEXT NOT NULL DEFAULT 'none'
    CHECK (recurrence IN ('none', 'daily', 'weekly', 'monthly')),
  ADD COLUMN IF NOT EXISTS max_participants INT
    CHECK (max_participants IS NULL OR max_participants > 0),
  ADD COLUMN IF NOT EXISTS contest_metric TEXT NOT NULL DEFAULT ''
    CHECK (contest_metric IN ('', 'likes', 'comments', 'shares', 'gifts')),
  ADD COLUMN IF NOT EXISTS contest_novel_id UUID
    REFERENCES novels(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS winner_count INT NOT NULL DEFAULT 1
    CHECK (winner_count BETWEEN 1 AND 100);
-- Lomba lama adalah event kreator; sisanya event pembaca.
UPDATE coin_events SET audience = 'creator' WHERE category = 'lomba';
CREATE INDEX IF NOT EXISTS idx_coin_events_audience_active
  ON coin_events (audience, is_active, starts_at, ends_at);

-- Jenis syarat campaign diperluas. Constraint lama dibuat inline
-- di 000042 (nama default coin_events_event_type_check).
ALTER TABLE coin_events DROP CONSTRAINT IF EXISTS coin_events_event_type_check;
ALTER TABLE coin_events
  ADD CONSTRAINT coin_events_event_type_check CHECK (event_type IN (
    'read_chapters', 'checkin_days', 'invite_friends',
    'streak_days', 'give_likes', 'write_comments',
    'post_fanwork', 'fansart_contest'));
-- Kontes wajib bermetrik; jenis lain tidak membawa metrik kontes.
ALTER TABLE coin_events
  DROP CONSTRAINT IF EXISTS coin_events_contest_metric_check,
  ADD CONSTRAINT coin_events_contest_metric_check CHECK (
    (event_type = 'fansart_contest' AND contest_metric <> '')
    OR (event_type <> 'fansart_contest' AND contest_metric = ''));

-- Klaim berulang: satu klaim per user per periode campaign.
-- Baris lama claim_period='' (campaign sekali klaim).
ALTER TABLE coin_event_claims
  ADD COLUMN IF NOT EXISTS claim_period TEXT NOT NULL DEFAULT ''
    CHECK (char_length(claim_period) <= 16);
ALTER TABLE coin_event_claims
  DROP CONSTRAINT IF EXISTS coin_event_claims_event_id_user_id_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_coin_event_claims_period
  ON coin_event_claims (event_id, user_id, claim_period);

-- Pemenang kontes: dibayar admin sekali klik, baris ini +
-- ledger event_reward commit bersama; UNIQUE membuat klik
-- ulang tidak pernah membayar dobel.
CREATE TABLE IF NOT EXISTS coin_event_winners (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id     UUID NOT NULL REFERENCES coin_events(id) ON DELETE CASCADE,
  post_id      UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rank         INT NOT NULL CHECK (rank > 0),
  metric_value BIGINT NOT NULL DEFAULT 0 CHECK (metric_value >= 0),
  reward_coins INT NOT NULL CHECK (reward_coins > 0),
  paid_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (event_id, post_id),
  UNIQUE (event_id, user_id),
  UNIQUE (event_id, rank)
);
CREATE INDEX IF NOT EXISTS idx_coin_event_winners_event
  ON coin_event_winners (event_id, rank);

-- Riwayat check-in per tanggal lokal: bukti progres campaign
-- absen/streak walau hadiah check-in dimatikan (ledger hanya
-- ada bila koin benar-benar diberikan).
CREATE TABLE IF NOT EXISTS user_checkins (
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  checkin_date DATE NOT NULL,
  timezone   TEXT NOT NULL DEFAULT 'Asia/Jakarta',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, checkin_date)
);
INSERT INTO user_checkins (user_id, checkin_date)
SELECT user_id, (created_at AT TIME ZONE 'Asia/Jakarta')::date
  FROM coin_ledger WHERE kind = 'checkin'
ON CONFLICT DO NOTHING;
INSERT INTO user_checkins (user_id, checkin_date, timezone)
SELECT user_id, last_checkin_date, timezone FROM user_streaks
 WHERE last_checkin_date IS NOT NULL
ON CONFLICT DO NOTHING;

-- Toggle campaign bawaan: admin bisa menghentikan/mengadakan
-- lagi check-in, referral, bonus streak tanpa ngoding.
-- Hadiahnya sudah dynamic sejak 000047.
ALTER TABLE platform_settings
  ADD COLUMN IF NOT EXISTS checkin_enabled BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS referral_enabled BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS streak_enabled BOOLEAN NOT NULL DEFAULT true;
