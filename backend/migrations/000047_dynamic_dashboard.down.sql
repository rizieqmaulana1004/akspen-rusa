-- Down: drop the dynamic-dashboard additions. Genre CHECK is not
-- restored (admin-added genres would violate it); taxonomy rows for
-- the seeded facets/tags are removed only where unused.
DROP TABLE IF EXISTS content_moderation;
ALTER TABLE chapters
  DROP COLUMN IF EXISTS moderation_was_published,
  DROP COLUMN IF EXISTS moderation_hidden_at,
  DROP COLUMN IF EXISTS deleted_at;
ALTER TABLE novels DROP COLUMN IF EXISTS deleted_at;
ALTER TABLE users DROP COLUMN IF EXISTS deleted_at;
DROP TABLE IF EXISTS payout_requests;
DROP TABLE IF EXISTS admin_permissions;
ALTER TABLE platform_settings
  DROP COLUMN IF EXISTS whatsapp_verify_token_last4,
  DROP COLUMN IF EXISTS whatsapp_verify_token_ciphertext,
  DROP COLUMN IF EXISTS whatsapp_access_token_last4,
  DROP COLUMN IF EXISTS whatsapp_access_token_ciphertext,
  DROP COLUMN IF EXISTS whatsapp_business_account_id,
  DROP COLUMN IF EXISTS whatsapp_phone_number_id,
  DROP COLUMN IF EXISTS smtp_password_last4,
  DROP COLUMN IF EXISTS smtp_password_ciphertext,
  DROP COLUMN IF EXISTS smtp_from,
  DROP COLUMN IF EXISTS smtp_username,
  DROP COLUMN IF EXISTS smtp_port,
  DROP COLUMN IF EXISTS smtp_host,
  DROP COLUMN IF EXISTS event_reward_max_coins,
  DROP COLUMN IF EXISTS unlock_default_cost_coins,
  DROP COLUMN IF EXISTS streak_day30_bonus_coins,
  DROP COLUMN IF EXISTS streak_day7_bonus_coins,
  DROP COLUMN IF EXISTS referral_invitee_coins,
  DROP COLUMN IF EXISTS referral_inviter_coins,
  DROP COLUMN IF EXISTS reading_daily_cap_coins,
  DROP COLUMN IF EXISTS reading_reward_coins,
  DROP COLUMN IF EXISTS checkin_reward_coins;
ALTER TABLE novels DROP CONSTRAINT IF EXISTS novels_genre_format;
DELETE FROM tags WHERE facet = 'genre';
ALTER TABLE tags
  DROP CONSTRAINT IF EXISTS tags_facet_fk,
  DROP COLUMN IF EXISTS updated_at,
  DROP COLUMN IF EXISTS is_active;
DROP TABLE IF EXISTS taxonomy_facets;
