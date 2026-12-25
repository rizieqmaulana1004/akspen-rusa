-- 000085 — achievement titles/badges/profile frames (Rizieq, 2026-12-21).
-- Thresholds/rewards are admin-dynamic JSON on platform_settings;
-- unlocked rows are server-computed from real activity only.
ALTER TABLE platform_settings
  ADD COLUMN IF NOT EXISTS achievement_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS ad_unlock_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS ad_unlock_quota_percent INT NOT NULL DEFAULT 20
    CHECK (ad_unlock_quota_percent BETWEEN 0 AND 100),
  ADD COLUMN IF NOT EXISTS ad_unlock_provider TEXT NOT NULL DEFAULT ''
    CHECK (char_length(ad_unlock_provider) <= 80);

CREATE TABLE IF NOT EXISTS user_achievements (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code TEXT NOT NULL CHECK (code ~ '^[a-z][a-z0-9_]{1,63}$'),
  tier INT NOT NULL CHECK (tier BETWEEN 1 AND 20),
  metric_value BIGINT NOT NULL DEFAULT 0 CHECK (metric_value >= 0),
  reward_coins INT NOT NULL DEFAULT 0 CHECK (reward_coins BETWEEN 0 AND 1000),
  unlocked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, code, tier)
);
CREATE INDEX IF NOT EXISTS idx_user_achievements_user
  ON user_achievements (user_id, unlocked_at DESC);

-- Prepared only: a row may exist solely after a real ad provider
-- verifies a rewarded view server-side. No provider is wired yet,
-- so the API stays fail-closed and never fabricates an unlock.
CREATE TABLE IF NOT EXISTS ad_chapter_unlocks (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chapter_id UUID NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (char_length(provider) BETWEEN 1 AND 80),
  provider_ref TEXT NOT NULL CHECK (char_length(provider_ref) BETWEEN 1 AND 200),
  author_paid_coins INT NOT NULL DEFAULT 0 CHECK (author_paid_coins >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, chapter_id),
  UNIQUE (provider, provider_ref)
);
