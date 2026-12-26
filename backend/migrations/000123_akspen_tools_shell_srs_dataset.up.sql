-- AKSPEN RUSA batch audit Nabila/Mel (000123):
-- 1. Flashcard SRS: deck + tipe kartu (basic/cloze), batas
--    harian per member, log ulasan buat hitung batas harian.
-- 2. Kerangka tools bersama: favorit tools + simpan hasil
--    tools per member (hasil tamu di localStorage diklaim
--    ke tabel ini sesudah login).
-- 3. Provenance dataset glossary: source + license per record
--    (atribusi teks native, tanpa URL ke member).
-- 4. Admin dataset: snapshot impor buat rollback + feature
--    flag dinamis. Log aksi tetap admin_audit_log existing.

ALTER TABLE akspen_flashcards
  ADD COLUMN IF NOT EXISTS deck text NOT NULL DEFAULT 'Umum'
    CHECK (btrim(deck) <> '' AND char_length(deck) <= 80),
  ADD COLUMN IF NOT EXISTS card_type text NOT NULL DEFAULT 'basic'
    CHECK (card_type IN ('basic', 'cloze'));

CREATE INDEX IF NOT EXISTS akspen_flashcards_user_deck_idx
  ON akspen_flashcards (user_id, deck, due_at);

CREATE TABLE IF NOT EXISTS akspen_srs_settings (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  daily_new_limit integer NOT NULL DEFAULT 20
    CHECK (daily_new_limit >= 0 AND daily_new_limit <= 500),
  daily_review_limit integer NOT NULL DEFAULT 200
    CHECK (daily_review_limit >= 0 AND daily_review_limit <= 2000),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS akspen_flashcard_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  card_id uuid NOT NULL REFERENCES akspen_flashcards(id)
    ON DELETE CASCADE,
  grade integer NOT NULL CHECK (grade >= 0 AND grade <= 5),
  was_new boolean NOT NULL DEFAULT false,
  reviewed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS akspen_flashcard_reviews_user_day_idx
  ON akspen_flashcard_reviews (user_id, reviewed_at DESC);

CREATE TABLE IF NOT EXISTS akspen_tool_favorites (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tool_slug text NOT NULL
    CHECK (tool_slug ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, tool_slug)
);

CREATE TABLE IF NOT EXISTS akspen_tool_saves (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tool_slug text NOT NULL
    CHECK (tool_slug ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  title text NOT NULL DEFAULT ''
    CHECK (char_length(title) <= 200),
  input_text text NOT NULL DEFAULT ''
    CHECK (char_length(input_text) <= 20000),
  result_text text NOT NULL
    CHECK (btrim(result_text) <> ''
           AND char_length(result_text) <= 20000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS akspen_tool_saves_user_idx
  ON akspen_tool_saves (user_id, created_at DESC, id DESC);

ALTER TABLE akspen_glossary_terms
  ADD COLUMN IF NOT EXISTS source_id text NOT NULL DEFAULT ''
    CHECK (source_id = '' OR source_id ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS license text NOT NULL
    DEFAULT 'Ringkasan sendiri AKSPEN RUSA';
ALTER TABLE akspen_glossary_terms
  ADD CONSTRAINT akspen_glossary_terms_provenance_len
  CHECK (char_length(source) <= 300
         AND char_length(license) <= 300);

CREATE TABLE IF NOT EXISTS akspen_dataset_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('istilah', 'sastra', 'ungkapan')),
  label text NOT NULL DEFAULT ''
    CHECK (char_length(label) <= 200),
  payload jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(payload) = 'array'),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS akspen_dataset_snapshots_kind_idx
  ON akspen_dataset_snapshots (kind, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS akspen_feature_flags (
  key text PRIMARY KEY
    CHECK (key ~ '^[a-z][a-z0-9_]{0,79}$'),
  enabled boolean NOT NULL DEFAULT false,
  description text NOT NULL DEFAULT ''
    CHECK (char_length(description) <= 300),
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO akspen_feature_flags (key, enabled, description) VALUES
  ('tools_fuzzy_search', true,
   'Pencarian fuzzy tools/kamus (typo 1-2 huruf tetap ketemu)'),
  ('srs_cloze', true, 'Kartu cloze (isian rumpang) di Flashcard SRS'),
  ('dataset_import', true,
   'Impor dataset glossary admin dengan validasi + rollback'),
  ('tool_saves', true, 'Simpan hasil tools + favorit tools member')
ON CONFLICT (key) DO NOTHING;

-- Sampah Studio Sastra: snapshot bab yang dihapus penulis
-- (hapus bab existing tetap hard-delete sesudah snapshot),
-- bisa dipulihkan sebagai draf pribadi atau dihapus permanen.
CREATE TABLE IF NOT EXISTS akspen_studio_trash (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  novel_slug text NOT NULL DEFAULT ''
    CHECK (char_length(novel_slug) <= 200),
  novel_title text NOT NULL DEFAULT ''
    CHECK (char_length(novel_title) <= 300),
  chapter_number integer NOT NULL DEFAULT 0,
  title text NOT NULL DEFAULT ''
    CHECK (char_length(title) <= 200),
  body text NOT NULL DEFAULT ''
    CHECK (char_length(body) <= 500000),
  deleted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS akspen_studio_trash_user_idx
  ON akspen_studio_trash (user_id, deleted_at DESC, id DESC);

-- Kill switch per sumber (keputusan Rizieq: lisensi ambigu
-- dipakai dulu, pemilik minta copot tinggal copot): flag
-- kill_<source_id> di akspen_feature_flags; enabled=true
-- berarti dataset sumber itu berhenti disajikan backend.
CREATE INDEX IF NOT EXISTS akspen_glossary_source_idx
  ON akspen_glossary_terms (source_id) WHERE source_id <> '';
