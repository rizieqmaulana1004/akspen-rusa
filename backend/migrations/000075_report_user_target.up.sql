-- 000075_report_user_target — profile reports (Rizieq, 2026-12-20):
-- the ⋯ menu on another user's profile files a report against the
-- user themself, into the same staff moderation queue as content
-- reports. Dismiss is the only resolve action; punishment stays a
-- staff decision (suspend flow), never automatic.
ALTER TABLE reports DROP CONSTRAINT IF EXISTS reports_target_type_check;
ALTER TABLE reports ADD CONSTRAINT reports_target_type_check
  CHECK (target_type IN ('comment', 'novel', 'chapter', 'contract', 'user'));
