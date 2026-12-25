-- 000013_likes.up.sql — novel likes + percentage rating (Maulana,
-- 2026-12-13): readers like a novel; the displayed rating is
-- likes_count / reads_count * 100 (capped at 100, null when reads = 0).
-- The legacy novels.rating_avg column is untouched.
--
-- likes_count = novels.base_likes + count(novel_likes).
-- base_likes holds legacy/imported likes that have no user row behind
-- them (seed/dev catalogues, future imports from another platform), so
-- seeded novels show a plausible like count without fabricating users.
-- Real likes always go through novel_likes (one row per user+novel,
-- PK-enforced, so liking is naturally idempotent).

CREATE TABLE novel_likes (
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  novel_id   UUID NOT NULL REFERENCES novels(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, novel_id)
);
-- PK covers lookups by user; counting a novel's likes needs novel first.
CREATE INDEX idx_novel_likes_novel ON novel_likes (novel_id);

ALTER TABLE novels
  ADD COLUMN base_likes INT NOT NULL DEFAULT 0 CHECK (base_likes >= 0);

-- Backfill seed + dev novels: base_likes = round(reads * f) with f in
-- 0.55..0.95, varying deterministically by slug hash (stable across
-- re-runs/environments), capped at reads so the percentage never
-- exceeds 100 from the seed alone. Real user novels (reads still 0 or
-- earned organically) are not touched.
UPDATE novels
   SET base_likes = LEAST(reads_count,
         ROUND(reads_count * (0.55 + (((hashtext(slug) % 41) + 41) % 41) / 100.0)))::int
 WHERE reads_count > 0
   AND (slug LIKE 'dev-%' OR slug IN (
     'senja-di-pelabuhan-sunda', 'surat-untuk-nirmala', 'arsitek-hujan',
     'menara-kertas', 'gema-lembah-anai', 'peron-terakhir-pukul-enam',
     'tinta-di-tengah-malam'));
