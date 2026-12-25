-- Reader -> author coin gifts + threaded comment replies.
DO $$
DECLARE kinds TEXT;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO kinds
    FROM pg_constraint
   WHERE conrelid = 'coin_ledger'::regclass
     AND conname = 'coin_ledger_kind_check';
  IF kinds IS NOT NULL AND kinds NOT LIKE '%gift_send%' THEN
    ALTER TABLE coin_ledger DROP CONSTRAINT coin_ledger_kind_check;
    ALTER TABLE coin_ledger ADD CONSTRAINT coin_ledger_kind_check CHECK (kind IN (
      'checkin', 'read_reward', 'purchase', 'unlock_spend', 'refund',
      'adjustment', 'penalty', 'escrow_hold', 'escrow_release',
      'escrow_refund', 'revenue_share', 'platform_fee', 'retainer',
      'dispute_hold', 'dispute_release',
      'event_reward', 'referral_reward', 'streak_bonus',
      'payout_hold', 'payout_return', 'gift_send', 'gift_receive'
    ));
  END IF;
END $$;

ALTER TABLE comments
  ADD COLUMN IF NOT EXISTS parent_id UUID REFERENCES comments(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_comments_parent ON comments (parent_id, created_at);
