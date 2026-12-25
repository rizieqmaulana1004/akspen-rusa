-- 000053 down: restore the 000048 constraints and drop detector
-- indexes. Flags/signals written with the new values are removed
-- first so the narrower CHECKs can apply (they are review
-- signals, not money history).
DELETE FROM coin_abuse_flags WHERE reason IN (
  'like_manipulation', 'rating_manipulation', 'bot_activity',
  'coin_farming', 'account_cluster');
DELETE FROM user_signals WHERE signal_type IN ('ip_ua', 'email_alias');

ALTER TABLE coin_abuse_flags DROP CONSTRAINT IF EXISTS coin_abuse_flags_reason_check;
ALTER TABLE coin_abuse_flags
  ADD CONSTRAINT coin_abuse_flags_reason_check CHECK (reason IN (
    'multi_account', 'velocity', 'impossible_reading', 'replay',
    'manual', 'device_sharing', 'identity_match', 'behavior',
    'network', 'referral_farming', 'scraper_bot', 'plagiarism'
  ));

ALTER TABLE user_signals DROP CONSTRAINT IF EXISTS user_signals_signal_type_check;
ALTER TABLE user_signals
  ADD CONSTRAINT user_signals_signal_type_check CHECK (signal_type IN (
    'ip', 'user_agent', 'device', 'payout_destination',
    'payment_account', 'pen_name'
  ));

DROP INDEX IF EXISTS idx_novel_likes_created;
DROP INDEX IF EXISTS idx_novel_likes_novel_created;
DROP INDEX IF EXISTS idx_novel_reads_created;
DROP INDEX IF EXISTS idx_chapter_unlocks_created;
DROP INDEX IF EXISTS idx_referrals_created;
DROP INDEX IF EXISTS idx_reading_sessions_rewarded;
DROP INDEX IF EXISTS idx_users_created;
DROP INDEX IF EXISTS idx_coin_abuse_flags_reason_created;
ALTER TABLE users DROP COLUMN IF EXISTS suspended_until;
