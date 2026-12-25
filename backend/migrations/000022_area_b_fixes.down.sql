-- 000022_area_b_fixes.down.sql
DROP INDEX IF EXISTS idx_comments_chapter_cursor;
ALTER TABLE cover_contracts DROP COLUMN IF EXISTS platform_fee_percent;
ALTER TABLE refresh_tokens
  DROP COLUMN IF EXISTS grace_redeemed_at,
  DROP COLUMN IF EXISTS revoked_reason;
ALTER TABLE chapters
  DROP COLUMN IF EXISTS is_quarantined;
ALTER TABLE fanfic_offers
  DROP COLUMN IF EXISTS agreed_terms;
-- Data normalizations (schedule state, fanfic linkage backfill) are
-- intentionally not reversed: they only repair rows into the
-- canonical state the API now maintains.
