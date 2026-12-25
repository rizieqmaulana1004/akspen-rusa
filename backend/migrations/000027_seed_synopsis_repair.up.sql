-- 000027_seed_synopsis_repair.up.sql — remaining broken seed synopses
-- (re-audit round 3, 2026-12-14).
--
-- 000026 cleaned dev-seed rows matching the OLD generator's template
-- fingerprints, exact duplicates and whole-text self-duplication.
-- Rows still broken in Maulana's database after that:
--   * "Harapan dan Luka" opened "Di Rani tidak pernah…" (a person
--     where the place belongs — swapped template arguments) with a
--     duplicated sentence inside the synopsis. Neither shape matched
--     a 000026 fingerprint, and 000026 only collapsed a synopsis
--     duplicated WHOLE, not one repeated sentence.
--   * Rows seeded by the then-current generator could start a
--     sentence lowercase ("...selesai. tiket kereta ternyata
--     berpendapat lain.") because the object bank is lowercase and
--     one opening template put it sentence-initially.
-- The generator now capitalizes that object, redraws any synopsis
-- in a broken shape (cmd/seeddev synopsisBroken), and never repeats
-- a title noun or uses a descriptive place phrase in a title. This
-- migration repairs rows ALREADY stored, so no reseed is needed.
--
-- Scope is seed rows only, identified conjunctively so a real novel
-- is never rewritten:
--   * is_dev_seed (the authoritative marker), or
--   * dev-* slug owned by a dev-seed author account
--     (dev.author%@dev.novelovia.local — rows seeded before the
--     marker existed that 000021's backfill somehow missed), or
--   * one of the 7 original seed slugs owned by its original seed
--     author (@novelovia.dev accounts from 000002). The original
--     seed synopses are clean in 000002; if a stored copy is broken
--     it is restored to the canonical 000002 text below.
-- A real novel — even with a dev-* slug or a fingerprint phrase in
-- its synopsis — is untouched.
--
-- Idempotent: repaired rows match no broken pattern, carry no
-- duplicated sentence and are unique, so re-running changes nothing.
-- Fresh generator output also matches nothing here.

-- 1. Strip Go fmt artifacts, collapse whitespace (scoped; 000026 did
--    this for is_dev_seed only, original-seed rows included now).
WITH scoped AS (
  SELECT n.id,
         trim(regexp_replace(
           regexp_replace(
             regexp_replace(n.synopsis, '\s*%!\(EXTRA[\s\S]*$', ''),
             '%![a-zA-Z]\([^)]*\)', '', 'g'),
           '\s+', ' ', 'g')) AS synopsis_new
    FROM novels n
    JOIN users u ON u.id = n.author_id
   WHERE n.is_dev_seed
      OR (n.slug LIKE 'dev-%' AND u.email LIKE 'dev.author%@dev.novelovia.local')
      OR (n.slug IN ('senja-di-pelabuhan-sunda', 'surat-untuk-nirmala',
                     'arsitek-hujan', 'menara-kertas', 'gema-lembah-anai',
                     'peron-terakhir-pukul-enam', 'tinta-di-tengah-malam')
          AND u.email LIKE '%@novelovia.dev'))
UPDATE novels n
   SET synopsis = s.synopsis_new
  FROM scoped s
 WHERE n.id = s.id
   AND n.synopsis <> s.synopsis_new;

-- 2. Collapse an exactly self-duplicated synopsis ("X X" / "XX").
UPDATE novels n
   SET synopsis = left(n.synopsis, (length(n.synopsis) - 1) / 2)
  FROM users u
 WHERE u.id = n.author_id
   AND (n.is_dev_seed
        OR (n.slug LIKE 'dev-%' AND u.email LIKE 'dev.author%@dev.novelovia.local')
        OR (n.slug IN ('senja-di-pelabuhan-sunda', 'surat-untuk-nirmala',
                       'arsitek-hujan', 'menara-kertas', 'gema-lembah-anai',
                       'peron-terakhir-pukul-enam', 'tinta-di-tengah-malam')
            AND u.email LIKE '%@novelovia.dev'))
   AND length(n.synopsis) > 41
   AND length(n.synopsis) % 2 = 1
   AND substr(n.synopsis, (length(n.synopsis) + 1) / 2, 1) = ' '
   AND left(n.synopsis, (length(n.synopsis) - 1) / 2)
       = right(n.synopsis, (length(n.synopsis) - 1) / 2);

UPDATE novels n
   SET synopsis = left(n.synopsis, length(n.synopsis) / 2)
  FROM users u
 WHERE u.id = n.author_id
   AND (n.is_dev_seed
        OR (n.slug LIKE 'dev-%' AND u.email LIKE 'dev.author%@dev.novelovia.local')
        OR (n.slug IN ('senja-di-pelabuhan-sunda', 'surat-untuk-nirmala',
                       'arsitek-hujan', 'menara-kertas', 'gema-lembah-anai',
                       'peron-terakhir-pukul-enam', 'tinta-di-tengah-malam')
            AND u.email LIKE '%@novelovia.dev'))
   AND length(n.synopsis) > 40
   AND length(n.synopsis) % 2 = 0
   AND left(n.synopsis, length(n.synopsis) / 2)
       = right(n.synopsis, length(n.synopsis) / 2);

-- 3. Remove a duplicated SENTENCE inside a synopsis, keeping the
--    first occurrence and the rest of the prose as written.
WITH scoped AS (
  SELECT n.id, n.synopsis
    FROM novels n
    JOIN users u ON u.id = n.author_id
   WHERE n.is_dev_seed
      OR (n.slug LIKE 'dev-%' AND u.email LIKE 'dev.author%@dev.novelovia.local')
      OR (n.slug IN ('senja-di-pelabuhan-sunda', 'surat-untuk-nirmala',
                     'arsitek-hujan', 'menara-kertas', 'gema-lembah-anai',
                     'peron-terakhir-pukul-enam', 'tinta-di-tengah-malam')
          AND u.email LIKE '%@novelovia.dev')
), sentences AS (
  SELECT s.id,
         regexp_replace(trim(t.sent), '\.+$', '') AS sent,
         t.ord
    FROM scoped s,
         regexp_split_to_table(s.synopsis, '\.\s+')
           WITH ORDINALITY AS t(sent, ord)
   WHERE trim(t.sent) <> ''
), dup_ids AS (
  SELECT id
    FROM sentences
   GROUP BY id
  HAVING COUNT(*) > COUNT(DISTINCT sent)
), dedup AS (
  SELECT d.id,
         string_agg(d.sent, '. ' ORDER BY d.ord) AS synopsis_new
    FROM (SELECT DISTINCT ON (id, sent) id, sent, ord
            FROM sentences
           WHERE id IN (SELECT id FROM dup_ids)
           ORDER BY id, sent, ord) d
   GROUP BY d.id
)
UPDATE novels n
   SET synopsis = CASE WHEN right(d.synopsis_new, 1) IN ('.', '!', '?')
                       THEN d.synopsis_new
                       ELSE d.synopsis_new || '.' END
  FROM dedup d
 WHERE n.id = d.id;

-- 4. Capitalize lowercase sentence starts ("...selesai. tiket
--    kereta ternyata…" -> "...selesai. Tiket kereta ternyata…"),
--    including a lowercase opening word.
WITH scoped AS (
  SELECT n.id, n.synopsis
    FROM novels n
    JOIN users u ON u.id = n.author_id
   WHERE (n.is_dev_seed
      OR (n.slug LIKE 'dev-%' AND u.email LIKE 'dev.author%@dev.novelovia.local')
      OR (n.slug IN ('senja-di-pelabuhan-sunda', 'surat-untuk-nirmala',
                     'arsitek-hujan', 'menara-kertas', 'gema-lembah-anai',
                     'peron-terakhir-pukul-enam', 'tinta-di-tengah-malam')
          AND u.email LIKE '%@novelovia.dev'))
     AND n.synopsis ~ '(^|\. )[a-z]'
), sentences AS (
  SELECT s.id,
         regexp_replace(trim(t.sent), '\.+$', '') AS sent,
         t.ord
    FROM scoped s,
         regexp_split_to_table(s.synopsis, '\.\s+')
           WITH ORDINALITY AS t(sent, ord)
   WHERE trim(t.sent) <> ''
), fixed AS (
  SELECT id,
         string_agg(upper(left(sent, 1)) || substr(sent, 2),
                    '. ' ORDER BY ord) AS synopsis_new
    FROM sentences
   GROUP BY id
)
UPDATE novels n
   SET synopsis = CASE WHEN right(f.synopsis_new, 1) IN ('.', '!', '?')
                       THEN f.synopsis_new
                       ELSE f.synopsis_new || '.' END
  FROM fixed f
 WHERE n.id = f.id;

-- 5. Original seed novels still broken after the surgical steps:
--    restore the canonical 000002 synopsis for that slug.
UPDATE novels n
   SET synopsis = CASE n.slug
     WHEN 'senja-di-pelabuhan-sunda' THEN
       'Peti surat kuningan dari kapal dagang yang hilang tahun 1954 membuka rahasia keluarga juru arsip pelabuhan.'
     WHEN 'surat-untuk-nirmala' THEN
       'Sepucuk surat yang tak pernah terkirim membuat Nirmala menelusuri kembali janji yang ia buat sepuluh tahun lalu.'
     WHEN 'arsitek-hujan' THEN
       'Seorang arsitek muda merancang rumah untuk orang yang tak pernah ia temui, di kota yang selalu basah setiap sore.'
     WHEN 'menara-kertas' THEN
       'Setiap lantai menara itu menyimpan satu kebohongan, dan penjaga arsipnya baru saja menghilang tanpa jejak.'
     WHEN 'gema-lembah-anai' THEN
       'Gema dari lembah itu memanggil pulang seorang perantau, bersama dendang lama yang tak pernah selesai dinyanyikan.'
     WHEN 'peron-terakhir-pukul-enam' THEN
       'Pertemuan tak terduga di stasiun tua Bandung memaksa Raka memilih antara masa lalu atau tiket keberangkatan.'
     WHEN 'tinta-di-tengah-malam' THEN
       'Setiap kalimat yang ditulis di jurnal kulit tua itu menjadi kenyataan keesokan paginya di kota kecil.'
   END
  FROM users u
 WHERE u.id = n.author_id
   AND n.slug IN ('senja-di-pelabuhan-sunda', 'surat-untuk-nirmala',
                  'arsitek-hujan', 'menara-kertas', 'gema-lembah-anai',
                  'peron-terakhir-pukul-enam', 'tinta-di-tengah-malam')
   AND u.email LIKE '%@novelovia.dev'
   AND (length(trim(n.synopsis)) < 20
        OR n.synopsis LIKE '%!%'
        OR n.synopsis ~ '^(Di|In) [A-Z][a-z]+ (tidak pernah|tak pernah|never)\M'
        OR n.synopsis LIKE '%menyeret janji lama ke permukaan%'
        OR n.synopsis LIKE '%tidak pernah berencana tinggal lama%'
        OR n.synopsis LIKE '%potongan yang selama ini dikira hilang%');

-- 6. Dev-seed rows still broken (broken opening, old-template
--    fingerprint, empty/too short, leftover artifact) or exact
--    duplicates of another seed synopsis: rewrite composed from
--    hash-picked fragments around the novel's own title, in the
--    novel's language (same fragment banks as 000026, which avoid
--    every fingerprint above).
WITH scoped AS (
  SELECT n.id, n.slug, n.title, n.language, n.synopsis
    FROM novels n
    JOIN users u ON u.id = n.author_id
   WHERE n.is_dev_seed
      OR (n.slug LIKE 'dev-%' AND u.email LIKE 'dev.author%@dev.novelovia.local')
), dup AS (
  SELECT synopsis
    FROM scoped
   GROUP BY synopsis
  HAVING COUNT(*) > 1
), ranked AS (
  SELECT s.id,
         ROW_NUMBER() OVER (PARTITION BY s.synopsis ORDER BY s.slug) AS rn
    FROM scoped s
    JOIN dup d ON d.synopsis = s.synopsis
), broken AS (
  SELECT s.id, s.title, s.language
    FROM scoped s
    LEFT JOIN ranked r ON r.id = s.id
   WHERE length(trim(s.synopsis)) < 20
      OR s.synopsis LIKE '%!%'
      OR COALESCE(r.rn, 1) > 1
      OR s.synopsis ~ '^(Di|In) [A-Z][a-z]+ (tidak pernah|tak pernah|never)\M'
      OR s.synopsis LIKE '%menyeret janji lama ke permukaan%'
      OR s.synopsis LIKE '%tidak pernah berencana tinggal lama%'
      OR s.synopsis LIKE '%potongan yang selama ini dikira hilang%'
      OR s.synopsis LIKE '%drags an old promise back into the light%'
      OR s.synopsis LIKE '%never planned to stay%'
      OR s.synopsis LIKE '%the one piece everyone thought was lost%'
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
           ])[((hashtext(b.id::text || ':open27') % 6) + 6) % 6 + 1],
           '{title}', b.title)
           || ' ' ||
           (ARRAY[
             'Between an unfinished relationship, a family with competing versions of the truth, and answers that arrive piece by piece, nothing stays simple.',
             'Each chapter peels back another layer: a cracked friendship, a postponed love, and choices with no safe answer.',
             'The further they go, the clearer it becomes that even the closest people are hiding something.',
             'Between ambition, guilt and a second chance, there is no clean way home.',
             'The town has a long memory, and not everyone wants that memory opened again.',
             'What is at stake is not only the future, but the good name of the people they love.'
           ])[((hashtext(b.id::text || ':mid27') % 6) + 6) % 6 + 1]
           || ' ' ||
           (ARRAY[
             'A story about coming home, making peace, and daring to begin again.',
             'About the price of the truth, and who has to pay it.',
             'Because some promises can only be kept the painful way.',
             'In the end, one choice remains: hold on, or let go.',
             'Warm and tense in equal measure, about people learning to be honest with themselves.',
             'One last decision will settle everything.'
           ])[((hashtext(b.id::text || ':close27') % 6) + 6) % 6 + 1]
         ELSE
           replace((ARRAY[
             '{title} mengisahkan seseorang yang pulang ke tempat yang selama ini dihindarinya, membawa rahasia yang tidak bisa lagi disimpan sendiri.',
             '{title} bermula dari pertemuan yang seharusnya tidak terjadi, lalu tumbuh menjadi urusan yang melibatkan terlalu banyak orang.',
             'Di {title}, satu benda peninggalan masa lalu muncul lagi dan memaksa semua orang membuka cerita yang sudah dikubur bertahun-tahun.',
             '{title} mengikuti langkah seorang perantau yang kembali dengan satu janji belum tertunaikan.',
             'Ketika kabar lama beredar lagi, tokoh utama {title} harus memilih antara pergi selamanya atau menghadapi semuanya.',
             '{title} dibuka dengan kepulangan yang tidak direncanakan dan pertanyaan yang tidak berani diajukan siapa pun.'
           ])[((hashtext(b.id::text || ':open27') % 6) + 6) % 6 + 1],
           '{title}', b.title)
           || ' ' ||
           (ARRAY[
             'Di tengahnya ada hubungan lama yang belum selesai, keluarga yang menyimpan versi cerita masing-masing, dan kebenaran yang datang sedikit demi sedikit.',
             'Setiap bab membuka lapisan baru: persahabatan yang retak, cinta yang tertunda, dan pilihan yang tidak punya jawaban aman.',
             'Semakin jauh ia melangkah, semakin jelas bahwa orang terdekatnya pun menyembunyikan sesuatu.',
             'Antara ambisi, rasa bersalah, dan kesempatan kedua, tidak ada jalan pulang yang benar-benar bersih.',
             'Kota kecil itu menyimpan ingatan panjang, dan tidak semua orang ingin ingatan itu dibuka lagi.',
             'Yang dipertaruhkan bukan hanya masa depan, melainkan juga nama baik orang-orang yang ia sayangi.'
           ])[((hashtext(b.id::text || ':mid27') % 6) + 6) % 6 + 1]
           || ' ' ||
           (ARRAY[
             'Sebuah kisah tentang pulang, berdamai, dan berani memulai lagi.',
             'Tentang harga sebuah kebenaran, dan siapa yang harus membayarnya.',
             'Karena sebagian janji memang hanya bisa ditepati dengan cara yang menyakitkan.',
             'Dan pada akhirnya, yang tersisa adalah pilihan: bertahan atau melepaskan.',
             'Kisah yang hangat sekaligus menegangkan, tentang orang-orang yang belajar jujur pada dirinya sendiri.',
             'Satu keputusan terakhir akan menentukan segalanya.'
           ])[((hashtext(b.id::text || ':close27') % 6) + 6) % 6 + 1]
         END AS synopsis_new
    FROM broken b
)
UPDATE novels n
   SET synopsis = c.synopsis_new
  FROM composed c
 WHERE n.id = c.id;
