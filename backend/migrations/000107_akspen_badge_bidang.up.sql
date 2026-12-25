-- AKSPEN RUSA: badge sesuai bidang belajar (novel, cerpen,
-- puisi, bahasa, sastra, kepenulisan). Badge lama warisan
-- Novelovia (Selebritas/Penggiat Novel/Marathon/Penulis/dll)
-- dihapus dari data pencapaian member.
DELETE FROM user_achievements
 WHERE code NOT IN ('novel','cerpen','puisi','bahasa','sastra','kepenulisan');

INSERT INTO akspen_material_types (name, slug, sort_order) VALUES
  ('Novel', 'novel', 30),
  ('Cerpen', 'cerpen', 40),
  ('Puisi', 'puisi', 50),
  ('Sastra', 'sastra', 60)
ON CONFLICT DO NOTHING;

-- Jalur badge dinamis per bidang; admin mengisi materi syarat
-- dan praktik akhirnya dari panel admin Jalur Badge.
INSERT INTO akspen_badge_paths
  (slug, name, description, type_id, classification, tier, is_active, sort_order)
SELECT v.slug, v.name, v.description,
       (SELECT id FROM akspen_material_types WHERE slug = v.type_slug),
       v.classification, 1, true, v.sort_order
  FROM (VALUES
    ('novel-dasar', 'Novel Dasar', 'Jalur belajar menulis novel: materi, tes, dan praktik akhir.', 'novel', 'novel', 20),
    ('cerpen-dasar', 'Cerpen Dasar', 'Jalur belajar menulis cerpen: materi, tes, dan praktik akhir.', 'cerpen', 'cerpen', 30),
    ('puisi-dasar', 'Puisi Dasar', 'Jalur belajar menulis puisi: materi, tes, dan praktik akhir.', 'puisi', 'puisi', 40),
    ('bahasa-dasar', 'Bahasa Dasar', 'Jalur belajar bahasa: materi, tes, dan praktik akhir.', 'bahasa', 'bahasa', 50),
    ('sastra-dasar', 'Sastra Dasar', 'Jalur belajar sastra: materi, tes, dan praktik akhir.', 'sastra', 'sastra', 60)
  ) AS v(slug, name, description, type_slug, classification, sort_order)
ON CONFLICT (slug) DO NOTHING;
