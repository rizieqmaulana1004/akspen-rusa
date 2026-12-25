-- 000072_devtools_signal — scraper deterrent signals + watermark.
--
-- 'devtools' / 'copy_attempt' / 'context_menu' record deterrent
-- behavior on public reading surfaces (Studio/admin exempt).
-- Evidence for the anti-abuse review queue alongside other
-- signals; none of them bans or blocks anyone by itself.
ALTER TABLE user_signals DROP CONSTRAINT IF EXISTS user_signals_signal_type_check;
ALTER TABLE user_signals
  ADD CONSTRAINT user_signals_signal_type_check CHECK (signal_type IN (
    'ip', 'user_agent', 'device', 'payout_destination',
    'payment_account', 'pen_name', 'ip_ua', 'email_alias',
    'devtools', 'copy_attempt', 'context_menu'
  ));

-- Per-reader chapter watermark tokens: the token embedded
-- invisibly in a served chapter maps back to exactly one
-- account + chapter, so leaked/copied text can be traced.
-- Staff-only lookup; tokens are HMACs, never raw user ids.
CREATE TABLE IF NOT EXISTS chapter_watermarks (
  token TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chapter_id UUID NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  seen_count INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_chapter_watermarks_user
  ON chapter_watermarks (user_id, last_seen_at DESC);
