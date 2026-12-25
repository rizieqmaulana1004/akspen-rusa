-- 000009_rebrand_novelovia.down.sql — revert the Novelovia rebrand data
-- rewrite back to Aksara. Only rows carrying the new-brand seed values
-- are touched, mirroring the up migration.
UPDATE hero_slides SET
  title_id = replace(title_id, 'Novelovia', 'Aksara'),
  title_en = replace(title_en, 'Novelovia', 'Aksara'),
  body_id  = replace(body_id, 'Novelovia', 'Aksara'),
  body_en  = replace(body_en, 'Novelovia', 'Aksara'),
  kicker_id = replace(kicker_id, 'Novelovia', 'Aksara'),
  kicker_en = replace(kicker_en, 'Novelovia', 'Aksara')
WHERE title_id LIKE '%Novelovia%' OR title_en LIKE '%Novelovia%'
   OR body_id LIKE '%Novelovia%' OR body_en LIKE '%Novelovia%'
   OR kicker_id LIKE '%Novelovia%' OR kicker_en LIKE '%Novelovia%';

UPDATE users SET
  display_name = 'Aksara Platform',
  email = 'platform@aksara.system'
WHERE id = '00000000-0000-4000-8000-000000000001'
  AND (display_name = 'Novelovia Platform' OR email = 'platform@novelovia.system');

UPDATE users SET email = replace(email, '@novelovia.dev', '@aksara.dev')
WHERE email IN (
  'ratna.kumala@novelovia.dev', 'sekar.larasati@novelovia.dev',
  'bagus.pratomo@novelovia.dev', 'hendra.wijaya@novelovia.dev',
  'tariq.alamsyah@novelovia.dev', 'nadia.kartika@novelovia.dev',
  'dimas.baskoro@novelovia.dev'
);
