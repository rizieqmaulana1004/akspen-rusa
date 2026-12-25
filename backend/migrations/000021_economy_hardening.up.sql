-- 000021_economy_hardening.up.sql — coins/economy/admin/auth-abuse hardening.
--
-- 1. admin_audit_log: every staff mutation in internal/app/admin.go
--    (hero slides, role changes, abuse-flag resolution, coin adjust,
--    dispute-hold release) writes one row in the SAME transaction as
--    the mutation, so an unaudited admin action cannot commit.
--    actor_id is SET NULL on user deletion so the trail survives.
CREATE TABLE admin_audit_log (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id    UUID REFERENCES users(id) ON DELETE SET NULL,
  action      TEXT NOT NULL CHECK (char_length(action) BETWEEN 1 AND 100),
  target_type TEXT NOT NULL CHECK (char_length(target_type) BETWEEN 1 AND 100),
  target_id   TEXT NOT NULL DEFAULT '',
  details     JSONB NOT NULL DEFAULT '{}',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_admin_audit_log_created
  ON admin_audit_log (created_at DESC);
CREATE INDEX idx_admin_audit_log_actor_created
  ON admin_audit_log (actor_id, created_at DESC);
CREATE INDEX idx_admin_audit_log_target
  ON admin_audit_log (target_type, target_id, created_at DESC);

-- 2. Email verification (sybil mitigation): a fresh, unverified account
--    (< 24h) may earn check-in/read rewards but cannot unlock paid
--    chapters until the email is verified or the account is 24h old.
--    Existing accounts are grandfathered as verified (backfill below)
--    so nobody already using the platform is suddenly locked out.
--    Only the SHA-256 hash of a verification token is stored.
ALTER TABLE users ADD COLUMN email_verified_at TIMESTAMPTZ;
UPDATE users SET email_verified_at = created_at
 WHERE email_verified_at IS NULL;

CREATE TABLE email_verification_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_email_verification_tokens_user
  ON email_verification_tokens (user_id, created_at DESC);

-- 3. Idempotency keys are bound to the user: the same key used by two
--    different users is two distinct grants, and a replay can only
--    ever return the caller's own balance_after. Previously the key
--    was globally UNIQUE, so one user's key could replay (and leak
--    the balance_after of) another user's grant.
ALTER TABLE coin_ledger
  DROP CONSTRAINT IF EXISTS coin_ledger_idempotency_key_key;
CREATE UNIQUE INDEX coin_ledger_user_idempotency_key
  ON coin_ledger (user_id, idempotency_key);

-- 4. Disputed-contract revenue shares are held by the platform
--    (dispute_hold credit to the platform user) instead of falling
--    through to the writer as remainder; dispute_release is the
--    matching debit when an admin releases the hold after resolution.
ALTER TABLE coin_ledger DROP CONSTRAINT coin_ledger_kind_check;
ALTER TABLE coin_ledger ADD CONSTRAINT coin_ledger_kind_check CHECK (kind IN (
  'checkin', 'read_reward', 'purchase', 'unlock_spend',
  'refund', 'adjustment', 'penalty',
  'escrow_hold', 'escrow_release', 'escrow_refund',
  'revenue_share', 'platform_fee', 'retainer',
  'dispute_hold', 'dispute_release'
));

-- 5. Record what each unlock actually cost, so a future refund path
--    (and purchase-protection checks) does not have to guess the
--    price at purchase time from the chapter's current price.
--    NULL for unlocks recorded before this migration.
ALTER TABLE chapter_unlocks ADD COLUMN price_paid_coins INT
  CHECK (price_paid_coins IS NULL OR price_paid_coins >= 0);

-- 6. Dev-seed marker: seeddev -clean / prune may only delete rows the
--    seed itself created, identified by this flag — never by a slug
--    or email pattern that a real row could also match. Backfill is
--    deliberately conjunctive (dev slug AND dev author domain for
--    novels; dev author pattern AND no password for users) so rows
--    from earlier seeddev runs are adopted without claiming real rows.
ALTER TABLE users  ADD COLUMN is_dev_seed BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE novels ADD COLUMN is_dev_seed BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE users SET is_dev_seed = TRUE
 WHERE email LIKE 'dev.author%@dev.novelovia.local'
   AND password_hash IS NULL;
UPDATE novels n SET is_dev_seed = TRUE
  FROM users u
 WHERE u.id = n.author_id
   AND n.slug LIKE 'dev-%'
   AND u.email LIKE '%@dev.novelovia.local';
CREATE INDEX idx_users_is_dev_seed  ON users  (id) WHERE is_dev_seed;
CREATE INDEX idx_novels_is_dev_seed ON novels (id) WHERE is_dev_seed;

-- 7. Platform fee 30% (Maulana, 2026-12-14; was a 10% assumption),
--    snapshotted per contract: existing contracts were agreed under
--    10% and keep it (worker share and writer remainder unchanged);
--    the column DEFAULT makes every newly inserted contract snapshot
--    30% at creation without the insert naming the column. Unlock
--    splits read the snapshot (internal/coins/split.go); marketplace
--    escrow/retainer/cover releases should do the same instead of
--    reading the current constant at payout time.
ALTER TABLE contracts
  ADD COLUMN platform_fee_percent INT NOT NULL DEFAULT 10
  CHECK (platform_fee_percent BETWEEN 0 AND 90);
ALTER TABLE contracts ALTER COLUMN platform_fee_percent SET DEFAULT 30;
-- cover_contracts gets the same snapshot column in 000022 (area B).
