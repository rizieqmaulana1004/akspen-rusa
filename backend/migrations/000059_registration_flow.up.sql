-- 000059_registration_flow — new registration contract + Google OAuth.
--
-- users.full_name is the legal name captured at registration; payout
-- destination account names are locked to it (only staff can change
-- it, via PATCH /admin/users/{id}/full-name). Existing accounts are
-- backfilled from display_name (the only name we had); staff can
-- correct it afterwards. Empty '' means "not captured yet" (seed /
-- legacy rows created after this migration) and disables the payout
-- name lock until staff fills it in.
--
-- users.account_type is the reader/creator choice made at
-- registration. It drives classification; role stays the stored
-- permission-ish field (creator -> author). Staff rows keep NULL:
-- console-only accounts are neither reader nor creator.
--
-- users.google_sub links a Google identity (the stable `sub` claim).
-- It is only ever set at Google registration completion — an
-- existing email account is never auto-linked.
ALTER TABLE users
  ADD COLUMN full_name TEXT NOT NULL DEFAULT ''
    CHECK (char_length(full_name) <= 80),
  ADD COLUMN account_type TEXT
    CHECK (account_type IS NULL OR account_type IN ('reader', 'creator')),
  ADD COLUMN google_sub TEXT,
  ADD CONSTRAINT users_google_sub_key UNIQUE (google_sub);

UPDATE users SET full_name = display_name WHERE full_name = '';

UPDATE users SET account_type = CASE
  WHEN role = 'author' THEN 'creator'
  WHEN role = 'reader' THEN 'reader'
  ELSE NULL
END;

-- A Google sign-in for an unknown identity parks here (hashed token,
-- 15 minutes) while the person picks username / account details on
-- the register page. One pending row per Google identity: a fresh
-- attempt replaces the previous token.
CREATE TABLE google_pending_registrations (
  token_hash TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL UNIQUE,
  email CITEXT NOT NULL,
  full_name TEXT NOT NULL DEFAULT '',
  account_type TEXT NOT NULL DEFAULT 'reader'
    CHECK (account_type IN ('reader', 'creator')),
  referral_code TEXT NOT NULL DEFAULT '',
  next_path TEXT NOT NULL DEFAULT '/',
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_google_pending_expires
  ON google_pending_registrations (expires_at);

-- One-time login codes for existing Google-linked accounts: the
-- OAuth callback cannot hand tokens to the browser in a redirect
-- URL, so it redirects with a short-lived single-use code (hashed
-- at rest, 2 minutes) that the frontend exchanges for a session.
CREATE TABLE google_login_codes (
  code_hash TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  next_path TEXT NOT NULL DEFAULT '/',
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_google_login_codes_expires
  ON google_login_codes (expires_at);

-- Anti-tuba (reciprocal reading between creators) gets its own
-- review-queue reason; detection only flags with ratio evidence,
-- staff decide any punishment (never auto-ban/throttle).
ALTER TABLE coin_abuse_flags
  DROP CONSTRAINT IF EXISTS coin_abuse_flags_reason_check;
ALTER TABLE coin_abuse_flags
  ADD CONSTRAINT coin_abuse_flags_reason_check CHECK (reason IN (
    'multi_account', 'velocity', 'impossible_reading', 'replay',
    'manual', 'device_sharing', 'identity_match', 'behavior',
    'network', 'referral_farming', 'scraper_bot', 'plagiarism',
    'like_manipulation', 'rating_manipulation', 'bot_activity',
    'coin_farming', 'account_cluster', 'reciprocal_reading'
  ));
