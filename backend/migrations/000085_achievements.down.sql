DROP TABLE IF EXISTS ad_chapter_unlocks;
DROP TABLE IF EXISTS user_achievements;
ALTER TABLE platform_settings
  DROP COLUMN IF EXISTS ad_unlock_provider,
  DROP COLUMN IF EXISTS ad_unlock_quota_percent,
  DROP COLUMN IF EXISTS ad_unlock_enabled,
  DROP COLUMN IF EXISTS achievement_config;
