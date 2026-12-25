-- 000039_moderation_admin — user reports, comment hiding, user
-- suspension, and the staff moderation queue behind them.
--
-- NOTE: admin_audit_log already exists (000021, columns actor_id /
-- action / target_type / target_id / details JSONB). It is NOT
-- recreated here; moderation actions write to that same table in the
-- same transaction as the mutation (auditAdminTx in admin.go).

-- 1. Reports: one open report per reporter+target (partial unique
-- index below) so a single account cannot flood the queue with
-- duplicates of the same complaint; after resolution the same user
-- may report the same target again (new evidence, repeat offence).
-- target_id is a plain UUID (comment / novel / chapter ids are all
-- UUIDs) with no FK: the target row may be deleted before staff
-- review, and the report must survive as the moderation record.
CREATE TABLE reports (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_type       TEXT NOT NULL
    CHECK (target_type IN ('comment', 'novel', 'chapter')),
  target_id         UUID NOT NULL,
  reason            TEXT NOT NULL
    CHECK (char_length(reason) BETWEEN 3 AND 1000),
  status            TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'actioned', 'dismissed')),
  resolution_action TEXT
    CHECK (resolution_action IS NULL OR resolution_action IN
      ('dismiss', 'hide_comment', 'takedown_novel')),
  resolved_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at       TIMESTAMPTZ,
  CHECK ((status = 'open') = (resolved_at IS NULL))
);
CREATE UNIQUE INDEX idx_reports_one_open_per_reporter_target
  ON reports (reporter_id, target_type, target_id)
  WHERE status = 'open';
CREATE INDEX idx_reports_status_created
  ON reports (status, created_at ASC);
CREATE INDEX idx_reports_target
  ON reports (target_type, target_id, status);

-- 2. Suspension: suspended_at marks the account; suspend_reason is
-- the staff-facing justification (never shown to other users).
-- Enforcement (login + write actions) lives in the app layer
-- (moderation.go requireNotSuspended); this column is the record.
ALTER TABLE users
  ADD COLUMN suspended_at   TIMESTAMPTZ,
  ADD COLUMN suspend_reason TEXT NOT NULL DEFAULT ''
    CHECK (char_length(suspend_reason) <= 1000);
CREATE INDEX idx_users_suspended
  ON users (suspended_at) WHERE suspended_at IS NOT NULL;

-- 3. Comment hiding: soft-hide instead of delete so staff can still
-- see what was reported (admin report queue) and the row survives
-- for audit. Reader/author comment queries filter hidden_at IS NULL.
ALTER TABLE comments
  ADD COLUMN hidden_at TIMESTAMPTZ;
CREATE INDEX idx_comments_hidden
  ON comments (hidden_at) WHERE hidden_at IS NOT NULL;
