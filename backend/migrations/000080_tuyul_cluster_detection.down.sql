ALTER TABLE coin_event_claims
  DROP COLUMN IF EXISTS reviewed_at,
  DROP COLUMN IF EXISTS reviewed_by,
  DROP COLUMN IF EXISTS hold_evidence,
  DROP COLUMN IF EXISTS status;
DROP INDEX IF EXISTS idx_coin_event_claims_pending;
DROP TABLE IF EXISTS abuse_cluster_reviews;
DROP TABLE IF EXISTS auth_device_events;
DELETE FROM user_signals WHERE signal_type = 'device_id';
ALTER TABLE user_signals DROP CONSTRAINT IF EXISTS user_signals_signal_type_check;
ALTER TABLE user_signals
  ADD CONSTRAINT user_signals_signal_type_check CHECK (signal_type IN (
    'ip', 'user_agent', 'device', 'payout_destination',
    'payment_account', 'pen_name', 'ip_ua', 'email_alias',
    'devtools', 'copy_attempt', 'context_menu'
  ));
DROP TABLE IF EXISTS suspension_appeals;
ALTER TABLE users
  DROP COLUMN IF EXISTS auto_suspended_at,
  DROP COLUMN IF EXISTS earned_frozen_at;
