-- 000100_akspen_rebrand.down.sql — kembalikan branding tampil
-- AKSPEN RUSA -> Novelovia (kebalikan up; teks hero yang admin
-- edit sendiri sesudah up ikut terbalik bila mengandung
-- "AKSPEN RUSA", sama seperti pola 000009).

UPDATE hero_slides SET
  kicker_id = replace(kicker_id, 'AKSPEN RUSA', 'Novelovia'),
  kicker_en = replace(kicker_en, 'AKSPEN RUSA', 'Novelovia'),
  title_id = replace(title_id, 'AKSPEN RUSA', 'Novelovia'),
  title_en = replace(title_en, 'AKSPEN RUSA', 'Novelovia'),
  body_id = replace(body_id, 'AKSPEN RUSA', 'Novelovia'),
  body_en = replace(body_en, 'AKSPEN RUSA', 'Novelovia'),
  cta_label_id = replace(cta_label_id, 'AKSPEN RUSA', 'Novelovia'),
  cta_label_en = replace(cta_label_en, 'AKSPEN RUSA', 'Novelovia'),
  secondary_label_id = replace(secondary_label_id, 'AKSPEN RUSA', 'Novelovia'),
  secondary_label_en = replace(secondary_label_en, 'AKSPEN RUSA', 'Novelovia')
WHERE kicker_id LIKE '%AKSPEN RUSA%' OR kicker_en LIKE '%AKSPEN RUSA%'
   OR title_id LIKE '%AKSPEN RUSA%' OR title_en LIKE '%AKSPEN RUSA%'
   OR body_id LIKE '%AKSPEN RUSA%' OR body_en LIKE '%AKSPEN RUSA%'
   OR cta_label_id LIKE '%AKSPEN RUSA%'
   OR cta_label_en LIKE '%AKSPEN RUSA%'
   OR secondary_label_id LIKE '%AKSPEN RUSA%'
   OR secondary_label_en LIKE '%AKSPEN RUSA%';

UPDATE users SET
  display_name = 'Novelovia Platform',
  email = 'platform@novelovia.system'
WHERE id = '00000000-0000-4000-8000-000000000001'
  AND (display_name = 'AKSPEN RUSA'
       OR email = 'platform@akspen-rusa.system');

UPDATE platform_settings SET
  smtp_from = replace(smtp_from, 'AKSPEN RUSA', 'Novelovia')
WHERE smtp_from LIKE '%AKSPEN RUSA%';
