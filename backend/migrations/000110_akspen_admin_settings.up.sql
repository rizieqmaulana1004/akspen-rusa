-- Panel admin rombak: pengaturan tools + AI dinamis, dan entri
-- kamus kustom admin (overlay di atas dataset KBBI lokal).
CREATE TABLE IF NOT EXISTS akspen_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS akspen_kamus_custom (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  word text NOT NULL,
  word_class text NOT NULL DEFAULT '',
  meaning text NOT NULL DEFAULT '',
  standard_form text NOT NULL DEFAULT '',
  synonyms jsonb NOT NULL DEFAULT '[]'::jsonb,
  antonyms jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (word)
);
