-- 000046 down: partially_refunded orders collapse back to paid
-- (their refunded_* tracking is dropped with the columns).
UPDATE coin_orders SET status = 'paid' WHERE status = 'partially_refunded';

ALTER TABLE coin_events
  DROP CONSTRAINT IF EXISTS coin_events_reward_cap_check;
ALTER TABLE novels DROP COLUMN IF EXISTS takedown_was_public;

ALTER TABLE coin_orders
  DROP CONSTRAINT IF EXISTS coin_orders_status_check,
  DROP CONSTRAINT IF EXISTS coin_orders_paid_at_check,
  DROP CONSTRAINT IF EXISTS coin_orders_refunded_at_check,
  DROP CONSTRAINT IF EXISTS coin_orders_refund_amounts_check;
ALTER TABLE coin_orders
  ADD CONSTRAINT coin_orders_status_check CHECK (status IN
    ('pending', 'paid', 'failed', 'expired', 'refunded')),
  ADD CONSTRAINT coin_orders_check CHECK (
    (status IN ('paid', 'refunded')) = (paid_at IS NOT NULL)),
  ADD CONSTRAINT coin_orders_check1 CHECK (
    (status = 'refunded') = (refunded_at IS NOT NULL));
ALTER TABLE coin_orders
  DROP COLUMN IF EXISTS refunded_idr,
  DROP COLUMN IF EXISTS refunded_coins;
