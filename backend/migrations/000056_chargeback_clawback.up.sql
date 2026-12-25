-- 000056_chargeback_clawback — refund/chargeback recovery from the
-- people the bought coins actually paid.
--
-- Before this, a refund only clawed the BUYER's paid bucket. If the
-- buyer had already spent the coins (stolen card -> unlock an alt's
-- chapters -> chargeback), the claw failed, pending_clawback was
-- flagged, and the creator's earned coins stayed payoutable: the
-- platform ate the chargeback. Now every refund records one
-- allocation row per place the order's coins ended up (buyer's
-- unspent purchased balance, each revenue/escrow/retainer/platform
-- recipient, an undrawn escrow pool, destroyed/unattributed
-- remainder), attributed FIFO from the buyer's purchase lots and
-- proportionally for partial refunds. collected_coins is what has
-- actually been clawed back (ledger kind 'refund'); the rest is
-- debt_coins, which blocks/reduces the debtor's payout until swept.
-- Re-running a refund only ever collects target - collected, so
-- webhook replays and admin retries are idempotent.

CREATE TABLE IF NOT EXISTS payment_clawback_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES coin_orders(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- buyer_unspent | ledger:<coin_ledger.id> |
  -- escrow_pool:<ref_type>:<ref_id> | destroyed | unattributed
  source_key TEXT NOT NULL CHECK (char_length(source_key) BETWEEN 1 AND 300),
  source_ledger_id UUID REFERENCES coin_ledger(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN (
    'buyer_balance', 'revenue', 'escrow_release', 'platform_fee',
    'dispute_hold', 'retainer', 'escrow_pool', 'destroyed',
    'unattributed')),
  -- Coins of this order attributed to this destination, and how
  -- much of that attribution was earned-bucket income for the
  -- recipient (claw composition preference).
  attributed_coins BIGINT NOT NULL CHECK (attributed_coins >= 0),
  attributed_earned_coins BIGINT NOT NULL DEFAULT 0
    CHECK (attributed_earned_coins >= 0),
  -- Escrow pools only: gross pool coins (free+purchased+earned)
  -- that the attributed purchased coins funded, so a pool claw can
  -- return the gross slice to the employer and claw the purchased
  -- part, shrinking the releasable escrow.
  gross_coins BIGINT NOT NULL DEFAULT 0 CHECK (gross_coins >= 0),
  -- Cumulative claw target at the order's current refunded share,
  -- what has been collected, and the outstanding debt.
  target_coins BIGINT NOT NULL DEFAULT 0 CHECK (target_coins >= 0),
  collected_coins BIGINT NOT NULL DEFAULT 0 CHECK (collected_coins >= 0),
  debt_coins BIGINT NOT NULL DEFAULT 0 CHECK (debt_coins >= 0),
  metadata JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (order_id, source_key),
  CHECK (attributed_earned_coins <= attributed_coins),
  CHECK (collected_coins <= target_coins),
  CHECK (debt_coins = target_coins - collected_coins)
);
CREATE INDEX IF NOT EXISTS idx_clawback_allocations_user_debt
  ON payment_clawback_allocations (user_id)
  WHERE debt_coins > 0;
CREATE INDEX IF NOT EXISTS idx_clawback_allocations_order
  ON payment_clawback_allocations (order_id);
CREATE INDEX IF NOT EXISTS idx_clawback_allocations_source_ledger
  ON payment_clawback_allocations (source_ledger_id)
  WHERE source_ledger_id IS NOT NULL;

-- Attribution lookups: recipient credits by contract/chapter ref and
-- by idempotency-key prefix (unlock-split:<reader>:<chapter>:<role>).
CREATE INDEX IF NOT EXISTS idx_coin_ledger_ref
  ON coin_ledger (ref_type, ref_id)
  WHERE ref_type IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_coin_ledger_idempotency_prefix
  ON coin_ledger (idempotency_key text_pattern_ops);

-- Reader throttle fairness: prefetch hits (infinite scroll fetching
-- the next chapter before it is read) are recorded separately so
-- scraper detectors never count them as reading velocity.
ALTER TABLE chapter_access_events
  ADD COLUMN IF NOT EXISTS prefetch BOOLEAN NOT NULL DEFAULT false;
