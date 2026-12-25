-- 000045_platform_console_config (down): drop the console settings
-- singleton. The platform fee falls back to the compiled-in 30%
-- default and payment config to environment variables only.
ALTER TABLE coin_packages DROP COLUMN IF EXISTS bonus_coins;
DROP TABLE IF EXISTS platform_settings;
