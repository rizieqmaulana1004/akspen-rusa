-- 000005_hero_slides.down.sql — Rollback dynamic hero slides.
-- WARNING: deletes every admin-managed hero slide, including the seeds.
DROP TABLE IF EXISTS hero_slides;
