-- 000069: refresh seeded display copy (hero banner + taxonomy labels)
-- to the current terminology. Guarded by the exact old seed text, so
-- rows an admin already edited in the console are never overwritten.
-- Fresh installs seed the new text directly (000005/000047), making
-- these updates no-ops there.

UPDATE hero_slides SET
  kicker_id = 'Penulis', kicker_en = 'Writers',
  title_id = 'Terbitkan Novel Berseri di Novelovia',
  title_en = 'Publish Your Serial Novel on Novelovia',
  body_id = 'Tulis dan terbitkan Bab secara berkala, atur Bab gratis dan berbayar, lalu pantau Pembaca serta Penghasilan dari Studio.',
  body_en = 'Write and publish chapters on your schedule, set free and paid chapters, and track readers and earnings from Studio.',
  cta_label_id = 'Mulai Menulis', cta_label_en = 'Start Writing'
WHERE title_id = 'Lomba Menulis Novelovia';

UPDATE hero_slides SET
  kicker_id = 'Pasar Kerja',
  title_id = 'Temukan Penerjemah dan Editor',
  title_en = 'Find Translators and Editors',
  body_id = 'Pasang lowongan untuk penerjemah, editor, ilustrator, dan pengisi suara. Pembayaran ditahan Novelovia hingga pekerjaan diterima.',
  body_en = 'Post a job for translators, editors, illustrators, and voice actors. Novelovia holds payment until the work is accepted.',
  cta_label_id = 'Buka Pasar Kerja', cta_label_en = 'Open the Marketplace'
WHERE title_id = 'Novelmu, Mendunia';

UPDATE taxonomy_facets SET label_id = 'Batasan Usia'
 WHERE slug = 'age_rating' AND label_id = 'Rating Usia';
UPDATE taxonomy_facets SET label_id = 'Frekuensi Pembaruan'
 WHERE slug = 'update_frequency' AND label_id = 'Frekuensi Update';
UPDATE taxonomy_facets SET label_en = 'Character Power'
 WHERE slug = 'mc_power' AND label_en = 'MC Power';
