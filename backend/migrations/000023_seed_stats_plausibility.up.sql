-- 000023_seed_stats_plausibility.up.sql — dev/seed novel stats that
-- read as fake (audit 2026-12-14: e.g. 1.8jt readers at rating 3.0).
-- seeddev generation now produces correlated reads/rating ranges;
-- this migration rescales rows ALREADY seeded so existing dev
-- databases look plausible without a reseed (a reseed still gives
-- the exact new dataset). Only dev-marked rows and the 7 seed
-- novels (author on the seed domain) are touched — real novels,
-- whose reads/likes are earned, are never rewritten.

-- Dev novels: monotonic reads rescale (<=60k unchanged, above that
-- compressed toward a ~420k ceiling, order preserved), rating floor
-- raised with audience size, base_likes re-derived from the rating
-- so like_rating (= likes/reads*5) agrees with rating_avg. Real
-- novel_likes rows from manual testing are subtracted from the
-- base so total likes stay under reads.
WITH rescaled AS (
  SELECT n.id,
         CASE WHEN n.reads_count <= 60000 THEN n.reads_count
              ELSE LEAST(420000,
                     60000 + ROUND((n.reads_count - 60000) * 0.18))::int
         END AS reads_new,
         (SELECT COUNT(*) FROM novel_likes nl WHERE nl.novel_id = n.id)
           AS real_likes
    FROM novels n
   WHERE n.is_dev_seed
), rated AS (
  SELECT id, reads_new, real_likes,
         ROUND((CASE
                  WHEN reads_new >= 100000 THEN 4.3 + (((hashtext(id::text) % 7) + 7) % 7) / 10.0
                  WHEN reads_new >= 10000  THEN 3.9 + (((hashtext(id::text) % 10) + 10) % 10) / 10.0
                  ELSE 3.4 + (((hashtext(id::text) % 16) + 16) % 16) / 10.0
                END)::numeric, 1) AS rating_new
    FROM rescaled
)
UPDATE novels n
   SET reads_count = r.reads_new,
       rating_avg  = r.rating_new,
       base_likes  = GREATEST(0, LEAST(
                       r.reads_new - r.real_likes,
                       ROUND(r.reads_new * LEAST(0.95, r.rating_new / 5.0))::int))
  FROM rated r
 WHERE n.id = r.id;

-- The 7 seed novels: reads (59k-142k) and rating_avg (4.7-4.9) were
-- already plausible, but 000013 backfilled base_likes from a slug
-- hash (55-95% of reads) unrelated to rating_avg, so the derived
-- like_rating contradicted it (142k readers "rated" ~3.0). Align
-- base_likes with rating_avg; same slug+seed-author scope as 000013.
UPDATE novels n
   SET base_likes = GREATEST(0, LEAST(
         n.reads_count - (SELECT COUNT(*) FROM novel_likes nl
                           WHERE nl.novel_id = n.id),
         ROUND(n.reads_count * LEAST(0.95, n.rating_avg / 5.0))::int))
  FROM users u
 WHERE u.id = n.author_id
   AND u.email::text LIKE '%@novelovia.dev'
   AND n.slug IN (
     'senja-di-pelabuhan-sunda', 'surat-untuk-nirmala', 'arsitek-hujan',
     'menara-kertas', 'gema-lembah-anai', 'peron-terakhir-pukul-enam',
     'tinta-di-tengah-malam');
