-- 000038_password_resets — forgot/reset password tokens, mirroring
-- email_verification_tokens (000021): only the SHA-256 hash of the
-- raw token is stored, tokens are single-use (used_at) and expire
-- 1 hour after issue (enforced in the handler). Issuing a new
-- token invalidates earlier unused ones for the same user.
CREATE TABLE password_reset_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_password_reset_tokens_user
  ON password_reset_tokens (user_id, created_at DESC);
