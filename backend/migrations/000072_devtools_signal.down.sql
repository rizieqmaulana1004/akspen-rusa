DROP TABLE IF EXISTS chapter_watermarks;
DELETE FROM user_signals
 WHERE signal_type IN ('devtools', 'copy_attempt', 'context_menu');
ALTER TABLE user_signals DROP CONSTRAINT IF EXISTS user_signals_signal_type_check;
ALTER TABLE user_signals
  ADD CONSTRAINT user_signals_signal_type_check CHECK (signal_type IN (
    'ip', 'user_agent', 'device', 'payout_destination',
    'payment_account', 'pen_name', 'ip_ua', 'email_alias'
  ));
