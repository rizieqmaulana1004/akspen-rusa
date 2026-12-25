-- 000046_money_rules — Batch A+C backend money/rules fixes.
--
-- 1. Partial refunds / chargebacks: an order can be partially
--    refunded (proportional coin clawback) before it is fully
--    refunded. refunded_idr / refunded_coins track the cumulative
--    provider-refunded rupiah and the coins actually clawed back;
--    any shortfall (paid bucket could not cover the clawback) is
--    flagged in metadata for staff instead of erroring webhooks.
-- 2. Novel takedown remembers the pre-takedown visibility so a
--    restore returns the novel to exactly that state — restoring
--    a novel that was private before takedown must not publish it.
-- 3. Coin-event reward cap at the DB level (the app also enforces
--    it; NOT VALID so pre-existing over-cap events keep working
--    until edited, while new/updated rows are capped).

ALTER TABLE coin_orders
  ADD COLUMN refunded_idr BIGINT NOT NULL DEFAULT 0
    CHECK (refunded_idr >= 0),
  ADD COLUMN refunded_coins INT NOT NULL DEFAULT 0
    CHECK (refunded_coins >= 0);

-- Replace the status + paid_at/refunded_at consistency checks to
-- admit 'partially_refunded' (paid_at set, refunded_at still NULL;
-- refunded_at is set only when the refund completes).
DO $$
DECLARE
  c RECORD;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
     WHERE conrelid = 'coin_orders'::regclass
       AND contype = 'c'
       AND (pg_get_constraintdef(oid) LIKE '%paid_at%'
            OR pg_get_constraintdef(oid) LIKE '%refunded_at%'
            OR pg_get_constraintdef(oid) LIKE '%status%pending%')
  LOOP
    EXECUTE format('ALTER TABLE coin_orders DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE coin_orders
  ADD CONSTRAINT coin_orders_status_check CHECK (status IN
    ('pending', 'paid', 'failed', 'expired', 'refunded',
     'partially_refunded')),
  ADD CONSTRAINT coin_orders_paid_at_check CHECK (
    (status IN ('paid', 'refunded', 'partially_refunded'))
    = (paid_at IS NOT NULL)),
  ADD CONSTRAINT coin_orders_refunded_at_check CHECK (
    (status = 'refunded') = (refunded_at IS NOT NULL)),
  ADD CONSTRAINT coin_orders_refund_amounts_check CHECK (
    refunded_idr <= price_idr AND refunded_coins <= coins);

ALTER TABLE novels
  ADD COLUMN takedown_was_public BOOLEAN;

ALTER TABLE coin_events
  ADD CONSTRAINT coin_events_reward_cap_check
  CHECK (reward_coins <= 1000) NOT VALID;
