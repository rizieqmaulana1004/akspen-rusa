DELETE FROM coin_abuse_flags WHERE reason IN
  ('community_spam_signal', 'fansart_gift_related_accounts');
ALTER TABLE coin_abuse_flags DROP CONSTRAINT IF EXISTS coin_abuse_flags_reason_check;
ALTER TABLE coin_abuse_flags
  ADD CONSTRAINT coin_abuse_flags_reason_check CHECK (reason IN (
    'multi_account', 'velocity', 'impossible_reading', 'replay',
    'manual', 'device_sharing', 'identity_match', 'behavior',
    'network', 'referral_farming', 'scraper_bot', 'plagiarism',
    'like_manipulation', 'rating_manipulation', 'bot_activity',
    'coin_farming', 'account_cluster', 'reciprocal_reading'
  ));
ALTER TABLE platform_settings
  DROP COLUMN IF EXISTS fansart_author_share_percent;
DROP INDEX IF EXISTS idx_posts_image_url;
DROP INDEX IF EXISTS idx_posts_novel_fanwork;
ALTER TABLE posts
  DROP CONSTRAINT IF EXISTS posts_fanwork_needs_image_novel,
  DROP COLUMN IF EXISTS is_adult,
  DROP COLUMN IF EXISTS kind;
