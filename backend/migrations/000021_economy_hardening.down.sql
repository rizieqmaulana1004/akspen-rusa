-- 000021_economy_hardening.down.sql — reverse of the up migration.
-- Notes: restoring the globally-unique idempotency key fails if the
-- same key was legitimately used by two users while 000021 was live,
-- and restoring the old kind CHECK fails if dispute_hold /
-- dispute_release ledger rows exist. Resolve those rows manually
-- before downgrading; the ledger is append-only by design.
ALTER TABLE contracts DROP COLUMN IF EXISTS platform_fee_percent;

DROP INDEX IF EXISTS idx_novels_is_dev_seed;
DROP INDEX IF EXISTS idx_users_is_dev_seed;
ALTER TABLE novels DROP COLUMN IF EXISTS is_dev_seed;
ALTER TABLE users  DROP COLUMN IF EXISTS is_dev_seed;

ALTER TABLE chapter_unlocks DROP COLUMN IF EXISTS price_paid_coins;

ALTER TABLE coin_ledger DROP CONSTRAINT IF EXISTS coin_ledger_kind_check;
ALTER TABLE coin_ledger ADD CONSTRAINT coin_ledger_kind_check CHECK (kind IN (
  'checkin', 'read_reward', 'purchase', 'unlock_spend',
  'refund', 'adjustment', 'penalty',
  'escrow_hold', 'escrow_release', 'escrow_refund',
  'revenue_share', 'platform_fee', 'retainer'
));

DROP INDEX IF EXISTS coin_ledger_user_idempotency_key;
ALTER TABLE coin_ledger
  ADD CONSTRAINT coin_ledger_idempotency_key_key UNIQUE (idempotency_key);

DROP TABLE IF EXISTS email_verification_tokens;
ALTER TABLE users DROP COLUMN IF EXISTS email_verified_at;

DROP TABLE IF EXISTS admin_audit_log;
