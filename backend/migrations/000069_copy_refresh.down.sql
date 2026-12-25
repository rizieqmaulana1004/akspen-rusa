-- 000069 down: restore the previous seeded copy, only where the row
-- still carries the refreshed text (admin edits stay untouched).

UPDATE hero_slides SET
  kicker_id = 'Event', kicker_en = 'Event',
  title_id = 'Lomba Menulis Novelovia',
  title_en = 'The Novelovia Writing Contest',
  body_id = 'Tulis novel berserimu, menangkan koin dan kesempatan diterjemahkan untuk pembaca global. Bab pertama gratis untuk semua peserta.',
  body_en = 'Write your serial novel, win coins and a chance to be translated for global readers. The first chapter is free for every entrant.',
  cta_label_id = 'Ikut Sekarang', cta_label_en = 'Join Now'
WHERE title_id = 'Terbitkan Novel Berseri di Novelovia';

UPDATE hero_slides SET
  kicker_id = 'Marketplace',
  title_id = 'Novelmu, Mendunia',
  title_en = 'Take Your Novel Global',
  body_id = 'Cari penerjemah dan editor profesional langsung di Novelovia — bayar per 1.000 kata, bagi hasil, atau lelang. Semua diamankan escrow koin.',
  body_en = 'Hire professional translators and editors right inside Novelovia — pay per 1,000 words, share revenue, or run an auction. All secured by coin escrow.',
  cta_label_id = 'Buka Marketplace', cta_label_en = 'Open Marketplace'
WHERE title_id = 'Temukan Penerjemah dan Editor';

UPDATE taxonomy_facets SET label_id = 'Rating Usia'
 WHERE slug = 'age_rating' AND label_id = 'Batasan Usia';
UPDATE taxonomy_facets SET label_id = 'Frekuensi Update'
 WHERE slug = 'update_frequency' AND label_id = 'Frekuensi Pembaruan';
UPDATE taxonomy_facets SET label_en = 'MC Power'
 WHERE slug = 'mc_power' AND label_en = 'Character Power';
