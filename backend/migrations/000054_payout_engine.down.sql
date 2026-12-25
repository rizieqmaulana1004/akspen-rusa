-- 000054 down: drop the payout engine. Earned history is lost
-- (earned_amount columns), payout_hold/payout_return ledger rows
-- must be removed before the kind CHECK narrows — that rewrites
-- money history, so this down migration refuses while such rows
-- or live payout requests exist. Resolve/reject payouts first.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM coin_ledger
              WHERE kind IN ('payout_hold', 'payout_return')) THEN
    RAISE EXCEPTION '000054 down: payout ledger rows exist; refusing to rewrite money history';
  END IF;
END $$;

DROP TABLE IF EXISTS payout_destinations;

DO $$
BEGIN
  IF to_regclass('payout_requests') IS NOT NULL THEN
    DROP INDEX IF EXISTS idx_payout_requests_user_idem;
    DROP INDEX IF EXISTS idx_payout_requests_destination_hash;
    ALTER TABLE payout_requests
      DROP CONSTRAINT IF EXISTS payout_requests_amount_snapshot_check,
      DROP COLUMN IF EXISTS rate_idr_per_coin,
      DROP COLUMN IF EXISTS hold_days,
      DROP COLUMN IF EXISTS destination_account_name,
      DROP COLUMN IF EXISTS destination_ciphertext,
      DROP COLUMN IF EXISTS destination_hash,
      DROP COLUMN IF EXISTS destination_last4,
      DROP COLUMN IF EXISTS idempotency_key,
      DROP COLUMN IF EXISTS transfer_reference,
      DROP COLUMN IF EXISTS paid_by,
      DROP COLUMN IF EXISTS paid_at;
  END IF;
  IF to_regclass('platform_settings') IS NOT NULL THEN
    ALTER TABLE platform_settings
      DROP COLUMN IF EXISTS payout_enabled,
      DROP COLUMN IF EXISTS payout_rate_idr_per_coin,
      DROP COLUMN IF EXISTS payout_min_coins,
      DROP COLUMN IF EXISTS payout_hold_days;
  END IF;
END $$;

ALTER TABLE coin_ledger DROP CONSTRAINT IF EXISTS coin_ledger_kind_check;
ALTER TABLE coin_ledger ADD CONSTRAINT coin_ledger_kind_check CHECK (kind IN (
  'checkin', 'read_reward', 'purchase', 'unlock_spend', 'refund',
  'adjustment', 'penalty', 'escrow_hold', 'escrow_release',
  'escrow_refund', 'revenue_share', 'platform_fee', 'retainer',
  'dispute_hold', 'dispute_release',
  'event_reward', 'referral_reward', 'streak_bonus'
));

ALTER TABLE coin_ledger DROP CONSTRAINT IF EXISTS coin_ledger_bucket_split_check;
ALTER TABLE coin_ledger
  ADD CONSTRAINT coin_ledger_bucket_split_check CHECK (
    (paid_amount = 0 AND free_amount = 0)
    OR (paid_amount + free_amount = amount
        AND (paid_amount = 0 OR sign(paid_amount) = sign(amount))
        AND (free_amount = 0 OR sign(free_amount) = sign(amount))
        AND paid_balance_after >= 0
        AND free_balance_after >= 0)
  ) NOT VALID;

ALTER TABLE coin_balances
  DROP CONSTRAINT IF EXISTS coin_balances_earned_le_paid,
  DROP COLUMN IF EXISTS earned_balance;
ALTER TABLE coin_ledger
  DROP COLUMN IF EXISTS earned_amount,
  DROP COLUMN IF EXISTS earned_balance_after;
