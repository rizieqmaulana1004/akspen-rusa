-- 000003_coin.up.sql — Novelovia coin system (ledger + reading proof + abuse
-- flags + chapter unlock entitlements), adapted from workspace/aksara-coin.
-- Balance ONLY ever changes through coin_ledger in the same transaction as
-- the coin_balances update. No endpoint accepts an amount from the client.
-- chapter_unlocks is the entitlement record: it is inserted in the SAME
-- transaction as the unlock_spend ledger row (see internal/coins).

-- 1. Saldo cache per user (sumber kebenaran tetap coin_ledger).
CREATE TABLE IF NOT EXISTS coin_balances (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  balance BIGINT NOT NULL DEFAULT 0 CHECK (balance >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Ledger: tiap perubahan saldo adalah satu baris, tidak pernah dihapus/diubah.
CREATE TABLE IF NOT EXISTS coin_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount BIGINT NOT NULL CHECK (amount <> 0),
  kind TEXT NOT NULL CHECK (kind IN (
    'checkin', 'read_reward', 'purchase', 'unlock_spend',
    'refund', 'adjustment', 'penalty'
  )),
  ref_type TEXT, -- mis. 'chapter', 'payment', 'admin_note'
  ref_id TEXT,   -- id bab / id payment provider / catatan admin
  idempotency_key TEXT NOT NULL UNIQUE,
  balance_after BIGINT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_coin_ledger_user_created
  ON coin_ledger (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_coin_ledger_kind_created
  ON coin_ledger (kind, created_at DESC);

-- 3. Sesi baca: bukti heartbeat untuk reward baca (COIN_SPEC.md §3).
CREATE TABLE IF NOT EXISTS reading_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chapter_id UUID NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_heartbeat_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  heartbeat_count INT NOT NULL DEFAULT 0 CHECK (heartbeat_count >= 0),
  max_scroll_percent INT NOT NULL DEFAULT 0
    CHECK (max_scroll_percent BETWEEN 0 AND 100),
  rewarded_at TIMESTAMPTZ,
  reward_idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_reading_sessions_user_chapter
  ON reading_sessions (user_id, chapter_id, started_at DESC);

-- 4. Antrean review abuse: server menandai, admin yang memutuskan.
-- Akun yang di-flag: reward ditahan, tetap bisa baca dan spend.
CREATE TABLE IF NOT EXISTS coin_abuse_flags (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (reason IN (
    'multi_account', 'velocity', 'impossible_reading', 'replay', 'manual'
  )),
  evidence JSONB NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN (
    'open', 'reviewed', 'dismissed', 'confirmed'
  )),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_coin_abuse_flags_status_created
  ON coin_abuse_flags (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_coin_abuse_flags_user
  ON coin_abuse_flags (user_id, created_at DESC);

-- 5. Chapter unlock entitlements: who may read which locked chapter.
-- Inserted atomically with the unlock_spend ledger row; the PK makes a
-- double unlock a no-op instead of a second charge.
CREATE TABLE IF NOT EXISTS chapter_unlocks (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chapter_id UUID NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, chapter_id)
);
CREATE INDEX IF NOT EXISTS idx_chapter_unlocks_chapter
  ON chapter_unlocks (chapter_id);
