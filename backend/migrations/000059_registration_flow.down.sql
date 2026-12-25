DELETE FROM coin_abuse_flags WHERE reason = 'reciprocal_reading';
ALTER TABLE coin_abuse_flags
  DROP CONSTRAINT IF EXISTS coin_abuse_flags_reason_check;
ALTER TABLE coin_abuse_flags
  ADD CONSTRAINT coin_abuse_flags_reason_check CHECK (reason IN (
    'multi_account', 'velocity', 'impossible_reading', 'replay',
    'manual', 'device_sharing', 'identity_match', 'behavior',
    'network', 'referral_farming', 'scraper_bot', 'plagiarism',
    'like_manipulation', 'rating_manipulation', 'bot_activity',
    'coin_farming', 'account_cluster'
  ));
DROP TABLE IF EXISTS google_login_codes;
DROP TABLE IF EXISTS google_pending_registrations;
ALTER TABLE users
  DROP CONSTRAINT IF EXISTS users_google_sub_key,
  DROP COLUMN IF EXISTS google_sub,
  DROP COLUMN IF EXISTS account_type,
  DROP COLUMN IF EXISTS full_name;
