-- 000050_adult_content — "Tampilkan cerita dewasa" opt-in
-- (Maulana, 2026-12-15). Novels tagged age_rating/age-18 are hidden
-- from catalogue/home/search/recommendations and their detail/reader
-- is closed unless the signed-in user turns this on. Default OFF;
-- guests never see 18+. The author always sees their own work.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS show_adult_content BOOLEAN NOT NULL DEFAULT false;
