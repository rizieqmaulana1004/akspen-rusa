-- 000053_abuse_detectors — richer anti-abuse detectors (bot /
-- scraper / coin farming / like & rating manipulation / account
-- clusters). Flags stay review-only: nothing here bans anyone.
--
-- 1. Specific flag reasons so the review queue and the stats
--    endpoint can tell a like-burst from a coin-farming chain
--    without parsing evidence JSON.
ALTER TABLE coin_abuse_flags DROP CONSTRAINT IF EXISTS coin_abuse_flags_reason_check;
ALTER TABLE coin_abuse_flags
  ADD CONSTRAINT coin_abuse_flags_reason_check CHECK (reason IN (
    'multi_account', 'velocity', 'impossible_reading', 'replay',
    'manual', 'device_sharing', 'identity_match', 'behavior',
    'network', 'referral_farming', 'scraper_bot', 'plagiarism',
    'like_manipulation', 'rating_manipulation', 'bot_activity',
    'coin_farming', 'account_cluster'
  ));

-- 2. Two more hashed signal types:
--    ip_ua       — same IP *and* exact user-agent (stronger than
--                  IP alone, which campus/carrier NAT shares).
--    email_alias — normalised mailbox (dots/+tags folded), so
--                  a.b+x@gmail.com and ab@gmail.com cluster.
--    Hashes only, like every other signal.
ALTER TABLE user_signals DROP CONSTRAINT IF EXISTS user_signals_signal_type_check;
ALTER TABLE user_signals
  ADD CONSTRAINT user_signals_signal_type_check CHECK (signal_type IN (
    'ip', 'user_agent', 'device', 'payout_destination',
    'payment_account', 'pen_name', 'ip_ua', 'email_alias'
  ));

-- 3. Detector indexes: burst windows scan recent rows by time.
CREATE INDEX IF NOT EXISTS idx_novel_likes_created
  ON novel_likes (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_novel_likes_novel_created
  ON novel_likes (novel_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_novel_reads_created
  ON novel_reads (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_chapter_unlocks_created
  ON chapter_unlocks (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_referrals_created
  ON referrals (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reading_sessions_rewarded
  ON reading_sessions (user_id, rewarded_at DESC)
  WHERE rewarded_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_users_created
  ON users (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_coin_abuse_flags_reason_created
  ON coin_abuse_flags (reason, created_at DESC);

-- 4. Temporary suspension: suspended_until NULL = indefinite
--    (permanent ban / classic suspend); a future timestamp is a
--    timed suspension that lapses on its own (lazy-cleared on
--    next authenticated request / login). Staff set it from the
--    abuse queue; detectors never do.
ALTER TABLE users ADD COLUMN suspended_until TIMESTAMPTZ;
