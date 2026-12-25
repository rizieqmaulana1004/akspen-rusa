-- 000068 down — remove coin-credit sources.
--
-- Fails (rolling back) if ad_reward ledger rows or google_play /
-- non-IDR orders already exist: money history is never deleted or
-- rewritten to make a downgrade pass. Resolve those rows manually
-- first if a downgrade is ever truly needed.

DROP INDEX IF EXISTS idx_coin_orders_payment_method_created;
DROP INDEX IF EXISTS idx_coin_ledger_source_created;

ALTER TABLE coin_orders
  DROP CONSTRAINT IF EXISTS coin_orders_payment_method_provider_check,
  DROP CONSTRAINT IF EXISTS coin_orders_payment_method_detail_check,
  DROP CONSTRAINT IF EXISTS coin_orders_payment_method_format_check,
  DROP CONSTRAINT coin_orders_provider_check,
  DROP CONSTRAINT coin_orders_currency_check,
  ADD CONSTRAINT coin_orders_provider_check CHECK (provider IN
    ('sandbox', 'midtrans', 'xendit')),
  ADD CONSTRAINT coin_orders_currency_check CHECK (currency = 'IDR'),
  DROP COLUMN payment_method,
  DROP COLUMN payment_method_detail;

ALTER TABLE coin_ledger
  DROP CONSTRAINT IF EXISTS coin_ledger_paid_source_check,
  DROP CONSTRAINT IF EXISTS coin_ledger_admob_reward_check,
  DROP CONSTRAINT IF EXISTS coin_ledger_source_format_check,
  DROP COLUMN source;

ALTER TABLE coin_ledger DROP CONSTRAINT coin_ledger_kind_check;
ALTER TABLE coin_ledger ADD CONSTRAINT coin_ledger_kind_check CHECK (kind IN (
  'checkin', 'read_reward', 'purchase', 'unlock_spend',
  'refund', 'adjustment', 'penalty', 'escrow_hold',
  'escrow_release', 'escrow_refund', 'revenue_share',
  'platform_fee', 'retainer', 'dispute_hold', 'dispute_release',
  'event_reward', 'referral_reward', 'streak_bonus',
  'payout_hold', 'payout_return', 'gift_send', 'gift_receive'
));
