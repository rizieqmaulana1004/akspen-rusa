-- 000054_payout_engine — creator payout (earned bucket + withdrawal).
--
-- Earned is a SUBSET of the paid bucket (000044): every ledger row
-- gains earned_amount (|earned| <= |paid|, same sign) and
-- coin_balances caches earned_balance <= paid_balance. Only income
-- traced to a reader/employer's PAID coins lands in earned
-- (unlock revenue share incl. translator/editor/voice/fanfic,
-- escrow release, retainer, plagiarism redirect of earned coins).
-- Free coins (check-in/read/event/referral/streak/admin adjust)
-- and purchased coins are never earned, so they can never be
-- cashed out — buying coins and withdrawing them is impossible,
-- and free coins cannot be laundered into money.
--
-- Historical rows backfill earned = 0: their source was never
-- traced, so they stay spendable on-platform but are honestly
-- NOT cashable. Spend order becomes free -> purchased -> earned
-- (earned last, so income is not spent by accident); refunds claw
-- purchased first, then earned.
--
-- Withdrawal: requesting debits earned coins as kind payout_hold
-- (a real reservation — the balance drops, double-spend is
-- impossible); rejection returns them as payout_return; marking
-- paid records the manual transfer proof on the request. Rate /
-- minimum / hold-days live on platform_settings (super_admin
-- console, dynamic) and are snapshotted onto each request.
-- Defaults are ASSUMPTIONS awaiting Maulana: Rp200/earned coin,
-- minimum 500 coins, 14-day hold (brief 2026-12-15).
--
-- Destination account numbers are stored AES-256-GCM-encrypted
-- (ciphertext) + HMAC hash (anti-abuse matching) + last4 (masked
-- display). The legacy plaintext `destination` column now only
-- ever receives the masked form for new requests.
--
-- Guarded with to_regclass checks so the minimal coins-package
-- test schema (no platform_settings / payout_requests) can apply
-- the ledger part too.

ALTER TABLE coin_ledger
  ADD COLUMN earned_amount BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN earned_balance_after BIGINT NOT NULL DEFAULT 0;

ALTER TABLE coin_balances
  ADD COLUMN earned_balance BIGINT NOT NULL DEFAULT 0
    CHECK (earned_balance >= 0);

-- Earned can never exceed paid in the cache.
ALTER TABLE coin_balances
  ADD CONSTRAINT coin_balances_earned_le_paid
  CHECK (earned_balance <= paid_balance);

-- Replace the 000044 split check with the earned-aware invariant.
-- NOT VALID + the 0/0 allowance keep direct-SQL seed rows working
-- (they classify by kind at read time, earned = 0).
ALTER TABLE coin_ledger DROP CONSTRAINT IF EXISTS coin_ledger_bucket_split_check;
ALTER TABLE coin_ledger
  ADD CONSTRAINT coin_ledger_bucket_split_check CHECK (
    (paid_amount = 0 AND free_amount = 0 AND earned_amount = 0)
    OR (paid_amount + free_amount = amount
        AND (paid_amount = 0 OR sign(paid_amount) = sign(amount))
        AND (free_amount = 0 OR sign(free_amount) = sign(amount))
        AND (earned_amount = 0 OR sign(earned_amount) = sign(amount))
        AND abs(earned_amount) <= abs(paid_amount)
        AND paid_balance_after >= 0
        AND free_balance_after >= 0
        AND earned_balance_after >= 0
        AND earned_balance_after <= paid_balance_after)
  ) NOT VALID;

-- Payout ledger kinds.
DO $$
DECLARE kinds TEXT;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO kinds
    FROM pg_constraint
   WHERE conrelid = 'coin_ledger'::regclass
     AND conname = 'coin_ledger_kind_check';
  IF kinds IS NOT NULL AND kinds NOT LIKE '%payout_hold%' THEN
    ALTER TABLE coin_ledger DROP CONSTRAINT coin_ledger_kind_check;
    -- Rebuild from the current list + payout kinds. The list is
    -- the union of 000042's kinds; keep in sync with
    -- coins.validKinds and payments.coinLedgerKinds.
    ALTER TABLE coin_ledger ADD CONSTRAINT coin_ledger_kind_check CHECK (kind IN (
      'checkin', 'read_reward', 'purchase', 'unlock_spend', 'refund',
      'adjustment', 'penalty', 'escrow_hold', 'escrow_release',
      'escrow_refund', 'revenue_share', 'platform_fee', 'retainer',
      'dispute_hold', 'dispute_release',
      'event_reward', 'referral_reward', 'streak_bonus',
      'payout_hold', 'payout_return'
    ));
  END IF;
END $$;

-- Dynamic payout settings (super_admin console).
DO $$
BEGIN
  IF to_regclass('platform_settings') IS NOT NULL THEN
    ALTER TABLE platform_settings
      ADD COLUMN IF NOT EXISTS payout_enabled BOOLEAN NOT NULL DEFAULT true,
      ADD COLUMN IF NOT EXISTS payout_rate_idr_per_coin BIGINT NOT NULL DEFAULT 200
        CHECK (payout_rate_idr_per_coin BETWEEN 1 AND 100000),
      ADD COLUMN IF NOT EXISTS payout_min_coins BIGINT NOT NULL DEFAULT 500
        CHECK (payout_min_coins BETWEEN 1 AND 1000000),
      ADD COLUMN IF NOT EXISTS payout_hold_days INT NOT NULL DEFAULT 14
        CHECK (payout_hold_days BETWEEN 0 AND 365);
  END IF;
END $$;

-- Payout request engine columns + saved destination.
DO $$
BEGIN
  IF to_regclass('payout_requests') IS NOT NULL THEN
    ALTER TABLE payout_requests
      ADD COLUMN IF NOT EXISTS rate_idr_per_coin BIGINT
        CHECK (rate_idr_per_coin IS NULL OR rate_idr_per_coin > 0),
      ADD COLUMN IF NOT EXISTS hold_days INT
        CHECK (hold_days IS NULL OR hold_days BETWEEN 0 AND 365),
      ADD COLUMN IF NOT EXISTS destination_account_name TEXT NOT NULL DEFAULT ''
        CHECK (char_length(destination_account_name) <= 120),
      ADD COLUMN IF NOT EXISTS destination_ciphertext TEXT NOT NULL DEFAULT ''
        CHECK (char_length(destination_ciphertext) <= 2000),
      ADD COLUMN IF NOT EXISTS destination_hash TEXT NOT NULL DEFAULT ''
        CHECK (char_length(destination_hash) <= 128),
      ADD COLUMN IF NOT EXISTS destination_last4 TEXT NOT NULL DEFAULT ''
        CHECK (char_length(destination_last4) <= 8),
      ADD COLUMN IF NOT EXISTS idempotency_key TEXT
        CHECK (idempotency_key IS NULL
               OR char_length(idempotency_key) BETWEEN 8 AND 128),
      ADD COLUMN IF NOT EXISTS transfer_reference TEXT NOT NULL DEFAULT ''
        CHECK (char_length(transfer_reference) <= 200),
      ADD COLUMN IF NOT EXISTS paid_by UUID REFERENCES users(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ;
    -- Snapshot integrity: amount is always coins x snapshotted rate.
    ALTER TABLE payout_requests
      ADD CONSTRAINT payout_requests_amount_snapshot_check CHECK (
        rate_idr_per_coin IS NULL
        OR amount_idr = coins * rate_idr_per_coin) NOT VALID;
    -- Legacy pre-engine requests stored the destination in
    -- plaintext; mask it now (they must be rejected and
    -- re-requested under the engine anyway, which re-collects the
    -- destination encrypted).
    UPDATE payout_requests
       SET destination_last4 = right(
             regexp_replace(destination, '[\s-]', '', 'g'), 4),
           destination = method || ' ••••' || right(
             regexp_replace(destination, '[\s-]', '', 'g'), 4)
     WHERE rate_idr_per_coin IS NULL AND destination <> ''
       AND destination NOT LIKE '%••••%';
    CREATE UNIQUE INDEX IF NOT EXISTS idx_payout_requests_user_idem
      ON payout_requests (user_id, idempotency_key)
      WHERE idempotency_key IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_payout_requests_destination_hash
      ON payout_requests (destination_hash)
      WHERE destination_hash <> '';
  END IF;
END $$;

-- One saved payout destination per creator (encrypted + hash +
-- masked last4; plaintext never stored).
CREATE TABLE IF NOT EXISTS payout_destinations (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  method TEXT NOT NULL CHECK (char_length(method) BETWEEN 1 AND 60),
  account_name TEXT NOT NULL DEFAULT ''
    CHECK (char_length(account_name) <= 120),
  destination_ciphertext TEXT NOT NULL
    CHECK (char_length(destination_ciphertext) BETWEEN 1 AND 2000),
  destination_hash TEXT NOT NULL CHECK (char_length(destination_hash) <= 128),
  destination_last4 TEXT NOT NULL DEFAULT ''
    CHECK (char_length(destination_last4) <= 8),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_payout_destinations_hash
  ON payout_destinations (destination_hash);
