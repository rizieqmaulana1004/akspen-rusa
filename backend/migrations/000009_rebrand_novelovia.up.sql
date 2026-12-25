-- 000009_rebrand_novelovia.up.sql — platform rebrand Aksara -> Novelovia
-- (Maulana, 2026-12-13). Fresh databases already seed Novelovia copy
-- (000002/000004/000005 updated); this migration rewrites rows that were
-- seeded under the old name in existing databases (e.g. production
-- Supabase). Idempotent: every statement only matches old-brand values,
-- so re-running is a no-op. Novel titles/authors are untouched.

-- Seeded hero promo copy.
UPDATE hero_slides SET
  title_id = replace(title_id, 'Aksara', 'Novelovia'),
  title_en = replace(title_en, 'Aksara', 'Novelovia'),
  body_id  = replace(body_id, 'Aksara', 'Novelovia'),
  body_en  = replace(body_en, 'Aksara', 'Novelovia'),
  kicker_id = replace(kicker_id, 'Aksara', 'Novelovia'),
  kicker_en = replace(kicker_en, 'Aksara', 'Novelovia')
WHERE title_id LIKE '%Aksara%' OR title_en LIKE '%Aksara%'
   OR body_id LIKE '%Aksara%' OR body_en LIKE '%Aksara%'
   OR kicker_id LIKE '%Aksara%' OR kicker_en LIKE '%Aksara%';

-- Platform system user (seeded in 000004).
UPDATE users SET
  display_name = 'Novelovia Platform',
  email = 'platform@novelovia.system'
WHERE id = '00000000-0000-4000-8000-000000000001'
  AND (display_name = 'Aksara Platform' OR email = 'platform@aksara.system');

-- Seeded dummy authors (000002): move their placeholder emails to the
-- new domain. Only the exact seed addresses are touched.
UPDATE users SET email = replace(email, '@aksara.dev', '@novelovia.dev')
WHERE email IN (
  'ratna.kumala@aksara.dev', 'sekar.larasati@aksara.dev',
  'bagus.pratomo@aksara.dev', 'hendra.wijaya@aksara.dev',
  'tariq.alamsyah@aksara.dev', 'nadia.kartika@aksara.dev',
  'dimas.baskoro@aksara.dev'
);
