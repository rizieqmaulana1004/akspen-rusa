ALTER TABLE comments DROP COLUMN IF EXISTS hidden_at;
DROP INDEX IF EXISTS idx_users_suspended;
ALTER TABLE users
  DROP COLUMN IF EXISTS suspend_reason,
  DROP COLUMN IF EXISTS suspended_at;
DROP TABLE IF EXISTS reports;
-- admin_audit_log predates this migration (000021) and stays.
