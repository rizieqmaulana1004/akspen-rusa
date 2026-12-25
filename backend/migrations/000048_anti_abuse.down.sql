DROP INDEX IF EXISTS idx_coin_abuse_flags_queue;
ALTER TABLE coin_abuse_flags
  DROP COLUMN IF EXISTS reviewed_by,
  DROP COLUMN IF EXISTS risk_score;
DELETE FROM coin_abuse_flags WHERE reason IN
  ('device_sharing', 'identity_match', 'behavior', 'network', 'referral_farming');
ALTER TABLE coin_abuse_flags DROP CONSTRAINT IF EXISTS coin_abuse_flags_reason_check;
ALTER TABLE coin_abuse_flags
  ADD CONSTRAINT coin_abuse_flags_reason_check CHECK (reason IN (
    'multi_account', 'velocity', 'impossible_reading', 'replay', 'manual'
  ));
DROP TABLE IF EXISTS user_signals;
DROP TABLE IF EXISTS chapter_fingerprints;
DROP TABLE IF EXISTS abuse_throttles;
DROP TABLE IF EXISTS chapter_access_events;
