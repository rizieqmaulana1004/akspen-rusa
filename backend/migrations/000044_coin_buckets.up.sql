-- 000044_coin_buckets — paid vs free coins (Batch A).
--
-- Every ledger row now records how much of its amount was paid
-- coins (bought, or earned as revenue) vs free coins (check-in,
-- read/event/referral/streak rewards, admin adjustments):
-- paid_amount + free_amount = amount, same sign. coin_balances
-- caches the split (paid_balance + free_balance = balance) next to
-- the total; the ledger stays the source of truth and both grant
-- cores (internal/coins, app grantCoinsTx) derive buckets from it.
--
-- Spend order: free first, then paid — purchased coins survive
-- longest because a refund/chargeback claws back PAID coins only.
-- Historical rows are backfilled by replaying each user's ledger
-- in order under exactly those rules (a historical refund that the
-- paid bucket cannot cover spills into free so no bucket goes
-- negative; new refunds fail instead and are flagged for staff).

ALTER TABLE coin_ledger
  ADD COLUMN paid_amount BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN free_amount BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN paid_balance_after BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN free_balance_after BIGINT NOT NULL DEFAULT 0;

ALTER TABLE coin_balances
  ADD COLUMN paid_balance BIGINT NOT NULL DEFAULT 0 CHECK (paid_balance >= 0),
  ADD COLUMN free_balance BIGINT NOT NULL DEFAULT 0 CHECK (free_balance >= 0);

DO $$
DECLARE
  r RECORD;
  cur_user UUID := NULL;
  paid_bal BIGINT := 0;
  free_bal BIGINT := 0;
  paid_delta BIGINT;
  free_delta BIGINT;
  need BIGINT;
  free_use BIGINT;
BEGIN
  FOR r IN
    SELECT id, user_id, amount, kind
      FROM coin_ledger
     ORDER BY user_id, created_at, id
  LOOP
    IF cur_user IS DISTINCT FROM r.user_id THEN
      cur_user := r.user_id;
      paid_bal := 0;
      free_bal := 0;
    END IF;
    IF r.amount > 0 THEN
      IF r.kind IN ('purchase','revenue_share','escrow_release',
                    'escrow_refund','retainer','platform_fee',
                    'dispute_hold','dispute_release','escrow_hold') THEN
        paid_delta := r.amount; free_delta := 0;
      ELSE
        paid_delta := 0; free_delta := r.amount;
      END IF;
    ELSE
      need := -r.amount;
      IF r.kind = 'refund' THEN
        -- Paid first; spill to free only for historical rows so
        -- the backfilled buckets never go negative.
        paid_delta := -LEAST(need, GREATEST(paid_bal, 0));
        free_delta := r.amount - paid_delta;
      ELSE
        free_use := LEAST(need, GREATEST(free_bal, 0));
        free_delta := -free_use;
        paid_delta := -(need - free_use);
      END IF;
    END IF;
    paid_bal := paid_bal + paid_delta;
    free_bal := free_bal + free_delta;
    UPDATE coin_ledger
       SET paid_amount = paid_delta,
           free_amount = free_delta,
           paid_balance_after = paid_bal,
           free_balance_after = free_bal
     WHERE id = r.id;
  END LOOP;
END $$;

-- Refresh the cache from the backfilled ledger (and create rows for
-- users who have ledger history but no cache row).
INSERT INTO coin_balances (user_id, balance, paid_balance, free_balance)
SELECT user_id, GREATEST(SUM(amount), 0), GREATEST(SUM(paid_amount), 0),
       GREATEST(SUM(free_amount), 0)
  FROM coin_ledger
 GROUP BY user_id
ON CONFLICT (user_id) DO UPDATE
  SET balance = EXCLUDED.balance,
      paid_balance = EXCLUDED.paid_balance,
      free_balance = EXCLUDED.free_balance,
      updated_at = now();

-- Bucket invariants for rows the grant cores write. The equality
-- check is NOT VALID on purpose: direct-SQL seed rows may still
-- insert unbucketed (0/0) and are classified by kind at read time
-- (coins.LedgerBucketSumsSQL); NOT VALID still enforces the check
-- on every new insert/update, so a 0/0 row must carry amount 0 —
-- which the amount <> 0 check already forbids... except seeds.
-- To keep those seeds working the check therefore allows 0/0.
ALTER TABLE coin_ledger
  ADD CONSTRAINT coin_ledger_bucket_split_check CHECK (
    (paid_amount = 0 AND free_amount = 0)
    OR (paid_amount + free_amount = amount
        AND (paid_amount = 0 OR sign(paid_amount) = sign(amount))
        AND (free_amount = 0 OR sign(free_amount) = sign(amount))
        AND paid_balance_after >= 0
        AND free_balance_after >= 0)
  ) NOT VALID;
