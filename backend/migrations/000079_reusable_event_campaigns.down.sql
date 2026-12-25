-- Down 000079: campaign jenis baru + pemenang kontes dihapus
-- (ledger event_reward yang sudah dibayar tetap utuh), lalu
-- skema kembali ke event sekali klaim.
DROP TABLE IF EXISTS coin_event_winners;
DELETE FROM coin_events WHERE event_type IN (
  'streak_days', 'give_likes', 'write_comments',
  'post_fanwork', 'fansart_contest');
DELETE FROM coin_event_claims WHERE claim_period <> '';
DROP INDEX IF EXISTS uq_coin_event_claims_period;
ALTER TABLE coin_event_claims
  DROP COLUMN IF EXISTS claim_period,
  ADD CONSTRAINT coin_event_claims_event_id_user_id_key
    UNIQUE (event_id, user_id);
ALTER TABLE coin_events
  DROP CONSTRAINT IF EXISTS coin_events_contest_metric_check,
  DROP CONSTRAINT IF EXISTS coin_events_event_type_check,
  ADD CONSTRAINT coin_events_event_type_check CHECK (event_type IN (
    'read_chapters', 'checkin_days', 'invite_friends'));
DROP INDEX IF EXISTS idx_coin_events_audience_active;
ALTER TABLE coin_events
  DROP COLUMN IF EXISTS winner_count,
  DROP COLUMN IF EXISTS contest_novel_id,
  DROP COLUMN IF EXISTS contest_metric,
  DROP COLUMN IF EXISTS max_participants,
  DROP COLUMN IF EXISTS recurrence,
  DROP COLUMN IF EXISTS template,
  DROP COLUMN IF EXISTS audience;
DROP TABLE IF EXISTS user_checkins;
ALTER TABLE platform_settings
  DROP COLUMN IF EXISTS streak_enabled,
  DROP COLUMN IF EXISTS referral_enabled,
  DROP COLUMN IF EXISTS checkin_enabled;
