-- backend/migrations/000002_seed.down.sql — Rollback data dummy Novelovia.
-- Hanya menghapus 7 novel dummy, 3 bab contoh per novel, dan 7 akun penulis
-- dummy di atas. Tidak menyentuh data lain.
DELETE FROM chapters WHERE novel_id IN (
  SELECT id FROM novels WHERE slug IN (
    'senja-di-pelabuhan-sunda', 'surat-untuk-nirmala', 'arsitek-hujan',
    'menara-kertas', 'gema-lembah-anai', 'peron-terakhir-pukul-enam',
    'tinta-di-tengah-malam'
  )
);
DELETE FROM novels WHERE slug IN (
  'senja-di-pelabuhan-sunda', 'surat-untuk-nirmala', 'arsitek-hujan',
  'menara-kertas', 'gema-lembah-anai', 'peron-terakhir-pukul-enam',
  'tinta-di-tengah-malam'
);
DELETE FROM users WHERE email IN (
  'ratna.kumala@novelovia.dev', 'sekar.larasati@novelovia.dev',
  'bagus.pratomo@novelovia.dev', 'hendra.wijaya@novelovia.dev',
  'tariq.alamsyah@novelovia.dev', 'nadia.kartika@novelovia.dev',
  'dimas.baskoro@novelovia.dev'
);
