-- 000051_user_profile_social — complete public identity profile:
-- avatar, pen name, unique username, bio, curated social links,
-- and real follower/following relationships. Existing accounts keep
-- username NULL until they choose one; statistics derive from rows.
ALTER TABLE users
  ADD COLUMN username CITEXT UNIQUE
    CHECK (username IS NULL OR username::text ~ '^[a-z][a-z0-9_]{2,29}$'),
  ADD COLUMN pen_name TEXT NOT NULL DEFAULT ''
    CHECK (char_length(pen_name) <= 80),
  ADD COLUMN bio TEXT NOT NULL DEFAULT ''
    CHECK (char_length(bio) <= 500),
  ADD COLUMN avatar_url TEXT
    CHECK (avatar_url IS NULL OR char_length(avatar_url) <= 2048),
  ADD COLUMN social_links JSONB NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(social_links) = 'object');

CREATE TABLE user_follows (
  follower_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  followed_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (follower_id, followed_id),
  CHECK (follower_id <> followed_id)
);
CREATE INDEX idx_user_follows_followed ON user_follows (followed_id, created_at DESC);
CREATE INDEX idx_user_follows_follower ON user_follows (follower_id, created_at DESC);
