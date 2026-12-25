-- 000055_role_workflows down.
ALTER TABLE illustrator_profiles
  DROP COLUMN IF EXISTS weekly_hours,
  DROP COLUMN IF EXISTS available_from,
  DROP COLUMN IF EXISTS packages;
ALTER TABLE voice_profiles
  DROP COLUMN IF EXISTS weekly_hours,
  DROP COLUMN IF EXISTS available_from,
  DROP COLUMN IF EXISTS packages;
ALTER TABLE worker_profiles
  DROP COLUMN IF EXISTS weekly_hours,
  DROP COLUMN IF EXISTS available_from,
  DROP COLUMN IF EXISTS packages;
DROP TABLE IF EXISTS studio_deadline_extensions;
DROP TABLE IF EXISTS studio_deal_messages;
ALTER TABLE audiobook_deliveries DROP COLUMN IF EXISTS revision_count;
ALTER TABLE audiobook_applications
  DROP COLUMN IF EXISTS proposed_revenue_percent,
  DROP COLUMN IF EXISTS proposed_price_coins;
DROP TABLE IF EXISTS cover_sketch_deliveries;
DROP TABLE IF EXISTS editor_chapter_reviews;
