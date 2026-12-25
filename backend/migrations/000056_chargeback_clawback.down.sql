-- 000056 down: drop chargeback allocation/debt tracking. Refuses
-- while debt is outstanding — dropping it would silently forgive
-- chargeback debt and unblock payouts that should stay blocked.
DO $$
BEGIN
  IF to_regclass('payment_clawback_allocations') IS NOT NULL
     AND EXISTS (SELECT 1 FROM payment_clawback_allocations
                  WHERE debt_coins > 0) THEN
    RAISE EXCEPTION '000056 down: outstanding chargeback debt exists; refusing to drop it';
  END IF;
END $$;

DROP TABLE IF EXISTS payment_clawback_allocations;
DROP INDEX IF EXISTS idx_coin_ledger_ref;
DROP INDEX IF EXISTS idx_coin_ledger_idempotency_prefix;
ALTER TABLE chapter_access_events DROP COLUMN IF EXISTS prefetch;
