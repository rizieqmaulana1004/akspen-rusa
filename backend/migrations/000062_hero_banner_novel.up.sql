-- 000062: hero slides gain an uploaded banner image and a first-class
-- 'banner' kind. Novel slides already reference novel_slug; the API now
-- joins the novel (cover/title/author/synopsis) so an admin-pinned
-- recommendation renders on the homepage carousel.
ALTER TABLE hero_slides DROP CONSTRAINT IF EXISTS hero_slides_kind_check;
ALTER TABLE hero_slides ADD CONSTRAINT hero_slides_kind_check
  CHECK (kind IN ('novel', 'event', 'marketplace', 'custom', 'banner'));
ALTER TABLE hero_slides ADD COLUMN image_url TEXT
  CHECK (image_url IS NULL OR char_length(image_url) <= 500);
ALTER TABLE hero_slides ADD CONSTRAINT hero_slides_banner_image_check
  CHECK (kind <> 'banner' OR image_url IS NOT NULL);
