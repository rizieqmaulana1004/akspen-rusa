-- 000133: Perbaiki copy deskripsi AKSPEN di /tentang/home.
-- Hanya mengganti bila intro_body masih persis default lama
-- (belum pernah diedit admin); editan admin tidak ditimpa.
UPDATE akspen_about_config
SET content = jsonb_set(
      content,
      '{intro_body}',
      to_jsonb('AKSPEN RUSA adalah komunitas kepenulisan dan bahasa. Di sini, member belajar lewat materi dan tools yang tersedia, lalu menerbitkan serta membaca novel sesama member secara gratis.'::text)
    ),
    updated_at = now()
WHERE id = 1
  AND content->>'intro_body' = 'AKSPEN RUSA adalah Komunitas Aksara Pena Seluruh Indonesia. Di sini member belajar bahasa dan kepenulisan/sastra, serta menerbitkan dan membaca novel member secara gratis.';
