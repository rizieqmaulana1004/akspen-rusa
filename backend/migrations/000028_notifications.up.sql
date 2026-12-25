-- 000028_notifications — in-app notification center + preferences.
-- One row per recipient per event. Payload carries only display
-- context (actor name, novel title, chapter number, href); locked
-- chapter body text is never copied into a notification.
CREATE TABLE notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
  kind TEXT NOT NULL,
  category TEXT NOT NULL,
  href TEXT NOT NULL DEFAULT '',
  payload JSONB NOT NULL DEFAULT '{}',
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_notifications_user_created
  ON notifications (user_id, created_at DESC);
CREATE INDEX idx_notifications_user_unread
  ON notifications (user_id) WHERE read_at IS NULL;

-- Per-category in-app preference. Absence of a row = enabled, so
-- existing users need no backfill.
CREATE TABLE notification_preferences (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, category)
);
