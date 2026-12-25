-- 000074_user_banner — profile banner (Rizieq, 2026-12-20):
-- user-uploaded landscape banner on the public profile header and
-- the profile dropdown card. Stored like avatar_url: random-named
-- file under uploads/banners, path only in DB.
ALTER TABLE users ADD COLUMN IF NOT EXISTS banner_url text;
