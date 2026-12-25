ALTER TABLE hero_slides DROP CONSTRAINT IF EXISTS hero_slides_banner_image_check;
ALTER TABLE hero_slides DROP COLUMN IF EXISTS image_url;
DELETE FROM hero_slides WHERE kind = 'banner';
ALTER TABLE hero_slides DROP CONSTRAINT IF EXISTS hero_slides_kind_check;
ALTER TABLE hero_slides ADD CONSTRAINT hero_slides_kind_check
  CHECK (kind IN ('novel', 'event', 'marketplace', 'custom'));
