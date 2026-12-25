-- 000068_coin_credit_sources — explicit, extensible coin-credit
-- origin (payment_method/source) for coin additions.
--
-- Before this migration a purchase only recorded its provider
-- (midtrans/sandbox/xendit); the actual method the buyer paid with
-- (QRIS, virtual account, ...) arrived in the Midtrans notification
-- as payment_type and was thrown away. Now:
--
--   coin_orders.payment_method        normalized method code
--                                     (QRIS, VA, EWALLET, CARD,
--                                     CONVENIENCE_STORE, PAYLATER,
--                                     OTHER, SANDBOX, GOOGLE_PLAY),
--                                     NULL until the method is known
--                                     (Snap buyers choose inside the
--                                     hosted checkout) or for legacy
--                                     rows whose method was never
--                                     recorded — never guessed.
--   coin_orders.payment_method_detail bank / acquirer / store /
--                                     raw payment_type, lowercase.
--   coin_ledger.source                same code on the credit row
--                                     itself, so balance history is
--                                     attributable without a join.
--
-- Reserved for the future Android app, with bucket semantics fixed
-- NOW so enabling them later needs no schema teardown:
--   GOOGLE_PLAY   kind=purchase, PAID bucket (earned-eligible when
--                 spent, exactly like a Midtrans purchase).
--   ADMOB_REWARD  kind=ad_reward (new), FREE bucket, earned = 0
--                 (spendable, never cashable — anti-laundering).
-- No endpoint credits either source yet; both require real
-- verification first (Play Developer API / AdMob SSV). The app-side
-- registry that pins source -> kind + bucket is
-- internal/coins/source.go; the CHECKs below repeat the key
-- invariants for direct-SQL writers. Codes are plain TEXT with a
-- format check (not an enum) so a new method is a registry entry,
-- not a migration.

ALTER TABLE coin_ledger
  ADD COLUMN source TEXT;
ALTER TABLE coin_orders
  ADD COLUMN payment_method TEXT,
  ADD COLUMN payment_method_detail TEXT;

-- New ledger kind for rewarded ads (free bucket by the existing
-- kind rules; the source CHECK below pins it further).
DO $$
DECLARE kinds TEXT;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO kinds
    FROM pg_constraint
   WHERE conrelid = 'coin_ledger'::regclass
     AND conname = 'coin_ledger_kind_check';
  IF kinds IS NOT NULL AND kinds NOT LIKE '%''ad_reward''%' THEN
    ALTER TABLE coin_ledger DROP CONSTRAINT coin_ledger_kind_check;
    ALTER TABLE coin_ledger ADD CONSTRAINT coin_ledger_kind_check CHECK (kind IN (
      'checkin', 'read_reward', 'purchase', 'unlock_spend',
      'refund', 'adjustment', 'penalty', 'escrow_hold',
      'escrow_release', 'escrow_refund', 'revenue_share',
      'platform_fee', 'retainer', 'dispute_hold', 'dispute_release',
      'event_reward', 'referral_reward', 'streak_bonus',
      'payout_hold', 'payout_return', 'gift_send', 'gift_receive',
      'ad_reward'
    ));
  END IF;
END $$;

-- coin_orders.provider gains 'google_play' (reserved: orders will
-- be created only by the verified Play crediting path, so refund /
-- chargeback clawback machinery keeps working unchanged), and the
-- currency check widens from IDR-only to any ISO-4217 code (Play
-- prices are regional; price_idr stays the IDR package snapshot).
DO $$
DECLARE c RECORD;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
     WHERE conrelid = 'coin_orders'::regclass
       AND contype = 'c'
       AND (pg_get_constraintdef(oid) LIKE '%provider%sandbox%'
            OR pg_get_constraintdef(oid) LIKE '%currency%IDR%')
  LOOP
    EXECUTE format('ALTER TABLE coin_orders DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
ALTER TABLE coin_orders
  ADD CONSTRAINT coin_orders_provider_check CHECK (provider IN
    ('sandbox', 'midtrans', 'xendit', 'google_play')),
  ADD CONSTRAINT coin_orders_currency_check
    CHECK (currency ~ '^[A-Z]{3}$');

-- Backfill what is actually known, nothing more: sandbox orders
-- were simulated (SANDBOX); Midtrans/Xendit methods were never
-- recorded, so they stay NULL instead of inventing a method.
UPDATE coin_orders
   SET payment_method = 'SANDBOX'
 WHERE provider = 'sandbox' AND payment_method IS NULL;
UPDATE coin_ledger l
   SET source = o.payment_method
  FROM coin_orders o
 WHERE l.kind = 'purchase'
   AND l.ref_type = 'coin_order'
   AND l.ref_id = o.id::text
   AND l.source IS NULL
   AND o.payment_method IS NOT NULL;
-- Purchase rows whose order link is missing but whose metadata
-- still names the sandbox provider.
UPDATE coin_ledger
   SET source = 'SANDBOX'
 WHERE kind = 'purchase' AND source IS NULL
   AND metadata->>'provider' = 'sandbox';

-- Invariants. Format first (extensible codes), then the reserved
-- sources' bucket semantics, then order/provider pairing.
ALTER TABLE coin_ledger
  ADD CONSTRAINT coin_ledger_source_format_check CHECK (
    source IS NULL OR source ~ '^[A-Z][A-Z0-9_]{1,31}$'),
  -- AdMob reward coins are free and never earned, full stop.
  ADD CONSTRAINT coin_ledger_admob_reward_check CHECK (
    source IS DISTINCT FROM 'ADMOB_REWARD'
    OR (kind = 'ad_reward' AND amount > 0
        AND paid_amount = 0 AND free_amount = amount
        AND earned_amount = 0)),
  -- Paid sources credit the paid bucket with earned = 0 (buying
  -- coins never makes them withdrawable; earned appears only when
  -- paid coins are spent and traced to a receiver). The 0/0 arm
  -- keeps legacy unbucketed seed rows valid, mirroring
  -- coin_ledger_bucket_split_check (000044). Refund rows may carry
  -- the original source in future without another migration.
  ADD CONSTRAINT coin_ledger_paid_source_check CHECK (
    source IS NULL
    OR source NOT IN ('QRIS', 'VA', 'EWALLET', 'CARD',
                      'CONVENIENCE_STORE', 'PAYLATER', 'OTHER',
                      'GOOGLE_PLAY', 'SANDBOX')
    OR (kind IN ('purchase', 'refund') AND earned_amount = 0
        AND ((paid_amount = 0 AND free_amount = 0)
             OR (paid_amount = amount AND free_amount = 0))));

ALTER TABLE coin_orders
  ADD CONSTRAINT coin_orders_payment_method_format_check CHECK (
    payment_method IS NULL
    OR payment_method ~ '^[A-Z][A-Z0-9_]{1,31}$'),
  ADD CONSTRAINT coin_orders_payment_method_detail_check CHECK (
    payment_method_detail IS NULL
    OR char_length(payment_method_detail) BETWEEN 1 AND 64),
  -- AdMob rewards are not orders (no package, no price); Google
  -- Play orders are always GOOGLE_PLAY and vice versa.
  ADD CONSTRAINT coin_orders_payment_method_provider_check CHECK (
    payment_method IS DISTINCT FROM 'ADMOB_REWARD'
    AND (provider = 'google_play') = (payment_method = 'GOOGLE_PLAY'));

-- Revenue/attribution reporting by method, newest first.
CREATE INDEX idx_coin_ledger_source_created
  ON coin_ledger (source, created_at DESC) WHERE source IS NOT NULL;
CREATE INDEX idx_coin_orders_payment_method_created
  ON coin_orders (payment_method, created_at DESC)
  WHERE payment_method IS NOT NULL;
