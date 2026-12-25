-- 000026_dev_synopsis_cleanup.up.sql — broken/duplicated dev-seed
-- synopses (re-audit 2026-12-14).
--
-- The old seeddev generator had exactly 3 synopsis templates per
-- language, so a seeded catalogue repeated the same three blurbs
-- with names swapped (near-duplicates across the grid), and an
-- earlier fmt verb/arg mismatch leaked "%!(EXTRA string=...)" tails
-- into stored rows (000020 stripped those tails globally; rows
-- seeded since can still carry the old-template blurbs, exact
-- duplicates, or self-duplicated text). The generator now composes
-- varied blurbs and never repeats one verbatim; this migration
-- cleans rows ALREADY seeded so existing dev databases look right
-- without a reseed (reseeding also overwrites synopses in place).
--
-- Scope is is_dev_seed ONLY — the authoritative marker (000021
-- backfilled it conjunctively from dev slug + dev author domain).
-- A real novel is never touched, even one whose slug starts with
-- "dev-" or whose synopsis happens to contain a fingerprint phrase.
-- Idempotent: cleaned rows carry no artifact/fingerprint and are
-- unique, so re-running changes nothing; a fresh seed's synopses
-- deliberately avoid the old signature phrases and are left alone.

-- 1. Strip Go fmt artifacts ("%!(EXTRA ...)" tail, "%!s(MISSING)"
--    style tokens anywhere), collapse whitespace runs, and collapse
--    an exactly self-duplicated synopsis ("X X" / "XX" -> "X").
WITH cleaned AS (
  SELECT id,
         trim(regexp_replace(
           regexp_replace(
             regexp_replace(synopsis, '\s*%!\(EXTRA[\s\S]*$', ''),
             '%![a-zA-Z]\([^)]*\)', '', 'g'),
           '\s+', ' ', 'g')) AS synopsis_new
    FROM novels
   WHERE is_dev_seed
)
UPDATE novels n
   SET synopsis = c.synopsis_new
  FROM cleaned c
 WHERE n.id = c.id
   AND n.synopsis <> c.synopsis_new;

UPDATE novels
   SET synopsis = left(synopsis, (length(synopsis) - 1) / 2)
 WHERE is_dev_seed
   AND length(synopsis) > 41
   AND length(synopsis) % 2 = 1
   AND substr(synopsis, (length(synopsis) + 1) / 2, 1) = ' '
   AND left(synopsis, (length(synopsis) - 1) / 2)
       = right(synopsis, (length(synopsis) - 1) / 2);

UPDATE novels
   SET synopsis = left(synopsis, length(synopsis) / 2)
 WHERE is_dev_seed
   AND length(synopsis) > 40
   AND length(synopsis) % 2 = 0
   AND left(synopsis, length(synopsis) / 2)
       = right(synopsis, length(synopsis) / 2);

-- 2. Rewrite dev rows that are still broken: an old-template blurb
--    (signature phrases of the 3 pre-fix templates), empty/too-short
--    after cleaning, a leftover artifact, or an exact duplicate of
--    another dev novel's synopsis (the first by slug keeps its text
--    unless it is itself an old-template blurb). The replacement is
--    composed from hash-picked opening/middle/closing fragments
--    around the novel's own title, so every rewritten row reads
--    differently; language follows the novel's language.
WITH dup AS (
  SELECT synopsis
    FROM novels
   WHERE is_dev_seed
   GROUP BY synopsis
  HAVING COUNT(*) > 1
), ranked AS (
  SELECT n.id,
         ROW_NUMBER() OVER (PARTITION BY n.synopsis ORDER BY n.slug) AS rn
    FROM novels n
    JOIN dup d ON d.synopsis = n.synopsis
   WHERE n.is_dev_seed
), broken AS (
  SELECT n.id, n.title, n.language
    FROM novels n
    LEFT JOIN ranked r ON r.id = n.id
   WHERE n.is_dev_seed
     AND (length(trim(n.synopsis)) < 20
          OR n.synopsis LIKE '%!%'
          OR COALESCE(r.rn, 1) > 1
          OR n.synopsis LIKE '%menyeret janji lama ke permukaan%'
          OR n.synopsis LIKE '%tidak pernah berencana tinggal lama%'
          OR n.synopsis LIKE '%potongan yang selama ini dikira hilang%'
          OR n.synopsis LIKE '%drags an old promise back into the light%'
          OR n.synopsis LIKE '%never planned to stay%'
          OR n.synopsis LIKE '%the one piece everyone thought was lost%')
), composed AS (
  SELECT b.id,
         CASE WHEN b.language = 'en' THEN
           replace((ARRAY[
             '{title} follows someone who returns to the place they swore to avoid, carrying a secret that can no longer stay buried.',
             '{title} begins with a meeting that was never supposed to happen, and grows into a matter involving far too many people.',
             'In {title}, a keepsake from the past resurfaces and forces everyone to reopen a story buried years ago.',
             '{title} traces a homecoming with one promise still unpaid.',
             'When old news starts circulating again, the lead of {title} must choose between leaving for good and facing it all.',
             '{title} opens with an unplanned return and a question nobody dares to ask.'
           ])[((hashtext(b.id::text || ':open') % 6) + 6) % 6 + 1],
           '{title}', b.title)
           || ' ' ||
           (ARRAY[
             'Between an unfinished relationship, a family with competing versions of the truth, and answers that arrive piece by piece, nothing stays simple.',
             'Each chapter peels back another layer: a cracked friendship, a postponed love, and choices with no safe answer.',
             'The further they go, the clearer it becomes that even the closest people are hiding something.',
             'Between ambition, guilt and a second chance, there is no clean way home.',
             'The town has a long memory, and not everyone wants that memory opened again.',
             'What is at stake is not only the future, but the good name of the people they love.'
           ])[((hashtext(b.id::text || ':mid') % 6) + 6) % 6 + 1]
           || ' ' ||
           (ARRAY[
             'A story about coming home, making peace, and daring to begin again.',
             'About the price of the truth, and who has to pay it.',
             'Because some promises can only be kept the painful way.',
             'In the end, one choice remains: hold on, or let go.',
             'Warm and tense in equal measure, about people learning to be honest with themselves.',
             'One last decision will settle everything.'
           ])[((hashtext(b.id::text || ':close') % 6) + 6) % 6 + 1]
         ELSE
           replace((ARRAY[
             '{title} mengisahkan seseorang yang pulang ke tempat yang selama ini dihindarinya, membawa rahasia yang tidak bisa lagi disimpan sendiri.',
             '{title} bermula dari pertemuan yang seharusnya tidak terjadi, lalu tumbuh menjadi urusan yang melibatkan terlalu banyak orang.',
             'Di {title}, satu benda peninggalan masa lalu muncul lagi dan memaksa semua orang membuka cerita yang sudah dikubur bertahun-tahun.',
             '{title} mengikuti langkah seorang perantau yang kembali dengan satu janji belum tertunaikan.',
             'Ketika kabar lama beredar lagi, tokoh utama {title} harus memilih antara pergi selamanya atau menghadapi semuanya.',
             '{title} dibuka dengan kepulangan yang tidak direncanakan dan pertanyaan yang tidak berani diajukan siapa pun.'
           ])[((hashtext(b.id::text || ':open') % 6) + 6) % 6 + 1],
           '{title}', b.title)
           || ' ' ||
           (ARRAY[
             'Di tengahnya ada hubungan lama yang belum selesai, keluarga yang menyimpan versi cerita masing-masing, dan kebenaran yang datang sedikit demi sedikit.',
             'Setiap bab membuka lapisan baru: persahabatan yang retak, cinta yang tertunda, dan pilihan yang tidak punya jawaban aman.',
             'Semakin jauh ia melangkah, semakin jelas bahwa orang terdekatnya pun menyembunyikan sesuatu.',
             'Antara ambisi, rasa bersalah, dan kesempatan kedua, tidak ada jalan pulang yang benar-benar bersih.',
             'Kota kecil itu menyimpan ingatan panjang, dan tidak semua orang ingin ingatan itu dibuka lagi.',
             'Yang dipertaruhkan bukan hanya masa depan, melainkan juga nama baik orang-orang yang ia sayangi.'
           ])[((hashtext(b.id::text || ':mid') % 6) + 6) % 6 + 1]
           || ' ' ||
           (ARRAY[
             'Sebuah kisah tentang pulang, berdamai, dan berani memulai lagi.',
             'Tentang harga sebuah kebenaran, dan siapa yang harus membayarnya.',
             'Karena sebagian janji memang hanya bisa ditepati dengan cara yang menyakitkan.',
             'Dan pada akhirnya, yang tersisa adalah pilihan: bertahan atau melepaskan.',
             'Kisah yang hangat sekaligus menegangkan, tentang orang-orang yang belajar jujur pada dirinya sendiri.',
             'Satu keputusan terakhir akan menentukan segalanya.'
           ])[((hashtext(b.id::text || ':close') % 6) + 6) % 6 + 1]
         END AS synopsis_new
    FROM broken b
)
UPDATE novels n
   SET synopsis = c.synopsis_new
  FROM composed c
 WHERE n.id = c.id;
