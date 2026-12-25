-- 000040_novel_takedown — staff takedown is sticky: authors cannot
-- simply flip is_public back on after a moderation takedown.
ALTER TABLE novels ADD COLUMN takedown_at TIMESTAMPTZ;
