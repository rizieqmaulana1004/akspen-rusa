-- 000042_economy_admin down. Restoring the pre-000042 kind CHECK
-- fails if event_reward/referral_reward/streak_bonus rows exist —
-- that is deliberate: rolling back must not silently orphan ledger
-- history. Delete/convert those rows manually first if ever needed.
ALTER TABLE coin_ledger DROP CONSTRAINT coin_ledger_kind_check;
ALTER TABLE coin_ledger ADD CONSTRAINT coin_ledger_kind_check CHECK (kind IN (
  'checkin', 'read_reward', 'purchase', 'unlock_spend',
  'refund', 'adjustment', 'penalty',
  'escrow_hold', 'escrow_release', 'escrow_refund',
  'revenue_share', 'platform_fee', 'retainer',
  'dispute_hold', 'dispute_release'
));

DROP TABLE IF EXISTS user_streaks;
DROP TABLE IF EXISTS referrals;
ALTER TABLE users
  DROP COLUMN IF EXISTS referral_code,
  DROP COLUMN IF EXISTS timezone;
DROP TABLE IF EXISTS coin_event_claims;
DROP TABLE IF EXISTS coin_events;
DROP TABLE IF EXISTS coin_orders;
DROP TABLE IF EXISTS coin_packages;
