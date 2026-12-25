-- 000051_user_profile_social (down)
DROP TABLE IF EXISTS user_follows;
ALTER TABLE users
  DROP COLUMN IF EXISTS social_links,
  DROP COLUMN IF EXISTS avatar_url,
  DROP COLUMN IF EXISTS bio,
  DROP COLUMN IF EXISTS pen_name,
  DROP COLUMN IF EXISTS username;
