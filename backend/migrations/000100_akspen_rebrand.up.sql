-- 000100_akspen_rebrand.up.sql — branding tampil user: Novelovia ->
-- AKSPEN RUSA (2026-12-25). Baris yang sudah ada di DB (seed hero
-- slide 000005/000069, akun platform 000004, smtp_from tersimpan
-- konsol 000047) ikut dibersihkan supaya tidak ada "Novelovia"
-- yang tampil di UI/email. Nama internal (module Go, cookie,
-- storage key) sengaja tidak disentuh.

UPDATE hero_slides SET
  kicker_id = replace(kicker_id, 'Novelovia', 'AKSPEN RUSA'),
  kicker_en = replace(kicker_en, 'Novelovia', 'AKSPEN RUSA'),
  title_id = replace(title_id, 'Novelovia', 'AKSPEN RUSA'),
  title_en = replace(title_en, 'Novelovia', 'AKSPEN RUSA'),
  body_id = replace(body_id, 'Novelovia', 'AKSPEN RUSA'),
  body_en = replace(body_en, 'Novelovia', 'AKSPEN RUSA'),
  cta_label_id = replace(cta_label_id, 'Novelovia', 'AKSPEN RUSA'),
  cta_label_en = replace(cta_label_en, 'Novelovia', 'AKSPEN RUSA'),
  secondary_label_id = replace(secondary_label_id, 'Novelovia', 'AKSPEN RUSA'),
  secondary_label_en = replace(secondary_label_en, 'Novelovia', 'AKSPEN RUSA')
WHERE kicker_id LIKE '%Novelovia%' OR kicker_en LIKE '%Novelovia%'
   OR title_id LIKE '%Novelovia%' OR title_en LIKE '%Novelovia%'
   OR body_id LIKE '%Novelovia%' OR body_en LIKE '%Novelovia%'
   OR cta_label_id LIKE '%Novelovia%' OR cta_label_en LIKE '%Novelovia%'
   OR secondary_label_id LIKE '%Novelovia%'
   OR secondary_label_en LIKE '%Novelovia%';

UPDATE users SET
  display_name = 'AKSPEN RUSA',
  email = 'platform@akspen-rusa.system'
WHERE id = '00000000-0000-4000-8000-000000000001'
  AND (display_name = 'Novelovia Platform'
       OR email = 'platform@novelovia.system');

-- Nama pengirim email yang tersimpan dari konsol admin: subjek/isi
-- email sudah AKSPEN RUSA di kode, display name From jangan
-- tertinggal nama lama.
UPDATE platform_settings SET
  smtp_from = replace(smtp_from, 'Novelovia', 'AKSPEN RUSA')
WHERE smtp_from LIKE '%Novelovia%';
