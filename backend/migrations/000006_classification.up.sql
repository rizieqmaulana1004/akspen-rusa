-- 000006_classification.up.sql — Novel classification system.
--
-- Primary categories stay columns on novels (genre, status, language,
-- country); everything else is a bilingual facet tag:
--   mc_type, trope, theme, setting, mood, ending, pov, mc_power,
--   target_reader, age_rating, update_frequency.
-- Tags are seeded with stable slugs + label_id/label_en so the filter UI
-- is fully bilingual without hardcoding labels in the frontend.
-- Idempotent: ON CONFLICT DO NOTHING everywhere; country backfill only
-- touches rows still at the default for the 7 seed novels.

ALTER TABLE novels
  ADD COLUMN IF NOT EXISTS country TEXT NOT NULL DEFAULT 'ID'
    CHECK (country ~ '^[A-Z]{2}$');
CREATE INDEX IF NOT EXISTS idx_novels_country_popular
  ON novels (country, reads_count DESC);
CREATE INDEX IF NOT EXISTS idx_novels_status_popular
  ON novels (status, reads_count DESC);

CREATE TABLE IF NOT EXISTS tags (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  facet TEXT NOT NULL CHECK (facet IN (
    'mc_type', 'trope', 'theme', 'setting', 'mood', 'ending', 'pov',
    'mc_power', 'target_reader', 'age_rating', 'update_frequency'
  )),
  label_id TEXT NOT NULL,
  label_en TEXT NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_tags_facet_order
  ON tags (facet, sort_order, slug);

CREATE TABLE IF NOT EXISTS novel_tags (
  novel_id UUID NOT NULL REFERENCES novels(id) ON DELETE CASCADE,
  tag_id UUID NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (novel_id, tag_id)
);
CREATE INDEX IF NOT EXISTS idx_novel_tags_tag ON novel_tags (tag_id, novel_id);

-- Starter taxonomy -----------------------------------------------------------
INSERT INTO tags (slug, facet, label_id, label_en, sort_order) VALUES
  -- MC type (tipe tokoh utama) — Novelovia differentiator
  ('quiet',          'mc_type', 'Pendiam',       'Quiet',          10),
  ('badass',         'mc_type', 'Sangar',        'Badass',         20),
  ('antisocial',     'mc_type', 'Antisosial',    'Antisocial',     30),
  ('perfectionist',  'mc_type', 'Perfeksionis',  'Perfectionist',  40),
  ('cold',           'mc_type', 'Dingin',        'Cold',           50),
  ('cheerful',       'mc_type', 'Ceria',         'Cheerful',       60),
  ('genius',         'mc_type', 'Jenius',        'Genius',         70),
  ('naive',          'mc_type', 'Polos',         'Naive',          80),
  ('warm',           'mc_type', 'Hangat',        'Warm',           90),
  ('mysterious',     'mc_type', 'Misterius',     'Mysterious',    100),
  ('stubborn',       'mc_type', 'Keras Kepala',  'Stubborn',      110),
  ('gentle',         'mc_type', 'Lembut',        'Gentle',        120),
  -- Trope
  ('revenge',            'trope', 'Balas Dendam',      'Revenge',            10),
  ('reincarnation',      'trope', 'Reinkarnasi',       'Reincarnation',      20),
  ('transmigration',     'trope', 'Transmigrasi',      'Transmigration',     30),
  ('contract-marriage',  'trope', 'Kawin Kontrak',     'Contract Marriage',  40),
  ('ceo',                'trope', 'CEO',               'CEO',                50),
  ('enemies-to-lovers',  'trope', 'Musuh Jadi Cinta',  'Enemies to Lovers',  60),
  ('slow-burn',          'trope', 'Cinta Perlahan',         'Slow Burn',          70),
  ('second-chance',      'trope', 'Kesempatan Kedua',  'Second Chance',      80),
  ('secret-identity',    'trope', 'Identitas Rahasia', 'Secret Identity',    90),
  ('childhood-friends',  'trope', 'Teman Masa Kecil',  'Childhood Friends', 100),
  ('amnesia',            'trope', 'Amnesia',           'Amnesia',           110),
  ('time-travel',        'trope', 'Perjalanan Waktu',  'Time Travel',       120),
  -- Theme
  ('family',         'theme', 'Keluarga',        'Family',         10),
  ('friendship',     'theme', 'Persahabatan',    'Friendship',     20),
  ('love',           'theme', 'Cinta',           'Love',           30),
  ('loss',           'theme', 'Kehilangan',      'Loss',           40),
  ('ambition',       'theme', 'Ambisi',          'Ambition',       50),
  ('redemption',     'theme', 'Penebusan',       'Redemption',     60),
  ('identity',       'theme', 'Jati Diri',       'Identity',       70),
  ('power',          'theme', 'Kekuasaan',       'Power',          80),
  ('justice',        'theme', 'Keadilan',        'Justice',        90),
  ('coming-of-age',  'theme', 'Pendewasaan',     'Coming of Age', 100),
  -- Setting
  ('kingdom',     'setting', 'Kerajaan',     'Kingdom',     10),
  ('school',      'setting', 'Sekolah',      'School',      20),
  ('office',      'setting', 'Kantor',       'Office',      30),
  ('modern-city', 'setting', 'Kota Modern',  'Modern City', 40),
  ('apocalypse',  'setting', 'Kiamat',   'Apocalypse',  50),
  ('isekai',      'setting', 'Isekai',       'Isekai',      60),
  ('village',     'setting', 'Desa',         'Village',     70),
  ('small-town',  'setting', 'Kota Kecil',   'Small Town',  80),
  ('port-city',   'setting', 'Kota Pelabuhan', 'Port City', 90),
  -- Mood
  ('dark',         'mood', 'Gelap',        'Dark',         10),
  ('fluffy',       'mood', 'Lembut Hangat',       'Fluffy',       20),
  ('angst',        'mood', 'Gelisah',        'Angst',        30),
  ('comedy',       'mood', 'Komedi',       'Comedy',       40),
  ('thrilling',    'mood', 'Menegangkan',  'Thrilling',    50),
  ('heartwarming', 'mood', 'Menyentuh',    'Heartwarming', 60),
  ('melancholic',  'mood', 'Melankolis',   'Melancholic',  70),
  ('cozy',         'mood', 'Nyaman',         'Cozy',         80),
  -- Ending
  ('happy-ending',      'ending', 'Akhir Bahagia',   'Happy Ending',      10),
  ('sad-ending',        'ending', 'Akhir Sedih',     'Sad Ending',        20),
  ('open-ending',       'ending', 'Akhir Terbuka',    'Open Ending',       30),
  ('bittersweet-ending','ending', 'Pahit Manis',    'Bittersweet Ending',40),
  -- POV
  ('first-person', 'pov', 'Sudut Pandang Orang Pertama', 'First Person', 10),
  ('third-person', 'pov', 'Sudut Pandang Orang Ketiga',  'Third Person', 20),
  ('female-lead',  'pov', 'Tokoh Utama Perempuan',       'Female Lead',  30),
  ('male-lead',    'pov', 'Tokoh Utama Laki-laki',       'Male Lead',    40),
  ('dual-pov',     'pov', 'Dua Sudut Pandang',           'Dual POV',     50),
  -- MC power
  ('overpowered',    'mc_power', 'Terlalu Kuat',        'Overpowered',    10),
  ('underdog-growth','mc_power', 'Underdog Bertumbuh', 'Underdog Growth',20),
  ('hidden-genius',  'mc_power', 'Jenius Tersembunyi', 'Hidden Genius',  30),
  ('ordinary',       'mc_power', 'Orang Biasa',        'Ordinary',       40),
  -- Target reader
  ('teen',  'target_reader', 'Remaja', 'Teen',  10),
  ('adult', 'target_reader', 'Dewasa', 'Adult', 20),
  -- Age rating
  ('age-13', 'age_rating', '13+', '13+', 10),
  ('age-16', 'age_rating', '16+', '16+', 20),
  ('age-18', 'age_rating', '18+', '18+', 30),
  -- Update frequency
  ('daily',     'update_frequency', 'Harian',       'Daily',     10),
  ('weekly',    'update_frequency', 'Mingguan',     'Weekly',    20),
  ('irregular', 'update_frequency', 'Tidak Tentu',  'Irregular', 30)
ON CONFLICT (slug) DO NOTHING;

-- Seed novels: country of origin = Indonesia.
UPDATE novels SET country = 'ID'
 WHERE slug IN (
   'senja-di-pelabuhan-sunda', 'surat-untuk-nirmala', 'arsitek-hujan',
   'menara-kertas', 'gema-lembah-anai', 'peron-terakhir-pukul-enam',
   'tinta-di-tengah-malam'
 );

-- Sensible classification for the 7 seed novels.
INSERT INTO novel_tags (novel_id, tag_id)
SELECT n.id, t.id
  FROM (VALUES
    ('senja-di-pelabuhan-sunda', 'quiet'),
    ('senja-di-pelabuhan-sunda', 'mysterious'),
    ('senja-di-pelabuhan-sunda', 'secret-identity'),
    ('senja-di-pelabuhan-sunda', 'family'),
    ('senja-di-pelabuhan-sunda', 'identity'),
    ('senja-di-pelabuhan-sunda', 'port-city'),
    ('senja-di-pelabuhan-sunda', 'melancholic'),
    ('senja-di-pelabuhan-sunda', 'heartwarming'),
    ('senja-di-pelabuhan-sunda', 'open-ending'),
    ('senja-di-pelabuhan-sunda', 'third-person'),
    ('senja-di-pelabuhan-sunda', 'female-lead'),
    ('senja-di-pelabuhan-sunda', 'ordinary'),
    ('senja-di-pelabuhan-sunda', 'adult'),
    ('senja-di-pelabuhan-sunda', 'age-13'),
    ('senja-di-pelabuhan-sunda', 'weekly'),

    ('surat-untuk-nirmala', 'gentle'),
    ('surat-untuk-nirmala', 'second-chance'),
    ('surat-untuk-nirmala', 'slow-burn'),
    ('surat-untuk-nirmala', 'love'),
    ('surat-untuk-nirmala', 'loss'),
    ('surat-untuk-nirmala', 'modern-city'),
    ('surat-untuk-nirmala', 'angst'),
    ('surat-untuk-nirmala', 'heartwarming'),
    ('surat-untuk-nirmala', 'happy-ending'),
    ('surat-untuk-nirmala', 'third-person'),
    ('surat-untuk-nirmala', 'female-lead'),
    ('surat-untuk-nirmala', 'ordinary'),
    ('surat-untuk-nirmala', 'adult'),
    ('surat-untuk-nirmala', 'age-13'),
    ('surat-untuk-nirmala', 'weekly'),

    ('arsitek-hujan', 'quiet'),
    ('arsitek-hujan', 'warm'),
    ('arsitek-hujan', 'slow-burn'),
    ('arsitek-hujan', 'identity'),
    ('arsitek-hujan', 'love'),
    ('arsitek-hujan', 'modern-city'),
    ('arsitek-hujan', 'cozy'),
    ('arsitek-hujan', 'heartwarming'),
    ('arsitek-hujan', 'open-ending'),
    ('arsitek-hujan', 'third-person'),
    ('arsitek-hujan', 'male-lead'),
    ('arsitek-hujan', 'ordinary'),
    ('arsitek-hujan', 'adult'),
    ('arsitek-hujan', 'age-13'),
    ('arsitek-hujan', 'weekly'),

    ('menara-kertas', 'perfectionist'),
    ('menara-kertas', 'genius'),
    ('menara-kertas', 'secret-identity'),
    ('menara-kertas', 'justice'),
    ('menara-kertas', 'power'),
    ('menara-kertas', 'modern-city'),
    ('menara-kertas', 'dark'),
    ('menara-kertas', 'thrilling'),
    ('menara-kertas', 'open-ending'),
    ('menara-kertas', 'third-person'),
    ('menara-kertas', 'male-lead'),
    ('menara-kertas', 'hidden-genius'),
    ('menara-kertas', 'adult'),
    ('menara-kertas', 'age-16'),
    ('menara-kertas', 'weekly'),

    ('gema-lembah-anai', 'warm'),
    ('gema-lembah-anai', 'second-chance'),
    ('gema-lembah-anai', 'family'),
    ('gema-lembah-anai', 'identity'),
    ('gema-lembah-anai', 'village'),
    ('gema-lembah-anai', 'heartwarming'),
    ('gema-lembah-anai', 'melancholic'),
    ('gema-lembah-anai', 'happy-ending'),
    ('gema-lembah-anai', 'third-person'),
    ('gema-lembah-anai', 'male-lead'),
    ('gema-lembah-anai', 'ordinary'),
    ('gema-lembah-anai', 'adult'),
    ('gema-lembah-anai', 'age-13'),
    ('gema-lembah-anai', 'irregular'),

    ('peron-terakhir-pukul-enam', 'cheerful'),
    ('peron-terakhir-pukul-enam', 'second-chance'),
    ('peron-terakhir-pukul-enam', 'childhood-friends'),
    ('peron-terakhir-pukul-enam', 'love'),
    ('peron-terakhir-pukul-enam', 'modern-city'),
    ('peron-terakhir-pukul-enam', 'fluffy'),
    ('peron-terakhir-pukul-enam', 'heartwarming'),
    ('peron-terakhir-pukul-enam', 'open-ending'),
    ('peron-terakhir-pukul-enam', 'third-person'),
    ('peron-terakhir-pukul-enam', 'male-lead'),
    ('peron-terakhir-pukul-enam', 'ordinary'),
    ('peron-terakhir-pukul-enam', 'teen'),
    ('peron-terakhir-pukul-enam', 'age-13'),
    ('peron-terakhir-pukul-enam', 'daily'),

    ('tinta-di-tengah-malam', 'naive'),
    ('tinta-di-tengah-malam', 'mysterious'),
    ('tinta-di-tengah-malam', 'secret-identity'),
    ('tinta-di-tengah-malam', 'power'),
    ('tinta-di-tengah-malam', 'identity'),
    ('tinta-di-tengah-malam', 'small-town'),
    ('tinta-di-tengah-malam', 'dark'),
    ('tinta-di-tengah-malam', 'thrilling'),
    ('tinta-di-tengah-malam', 'open-ending'),
    ('tinta-di-tengah-malam', 'third-person'),
    ('tinta-di-tengah-malam', 'male-lead'),
    ('tinta-di-tengah-malam', 'hidden-genius'),
    ('tinta-di-tengah-malam', 'teen'),
    ('tinta-di-tengah-malam', 'age-16'),
    ('tinta-di-tengah-malam', 'daily')
  ) AS v(novel_slug, tag_slug)
  JOIN novels n ON n.slug = v.novel_slug
  JOIN tags t ON t.slug = v.tag_slug
ON CONFLICT (novel_id, tag_id) DO NOTHING;
