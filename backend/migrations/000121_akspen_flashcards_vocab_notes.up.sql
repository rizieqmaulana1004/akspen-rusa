-- AKSPEN RUSA Tools Bahasa Asing tahap 1 (000121): flashcard
-- SRS pribadi member (jadwal ulasan SM-2 sederhana dihitung
-- server) + catatan kosakata pribadi. Semua baris milik satu
-- user, tidak pernah tampil ke member lain; hapus akun ikut
-- menghapus kartunya (ON DELETE CASCADE).

CREATE TABLE IF NOT EXISTS akspen_flashcards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- Kode bahasa kata (en, es, ja, zh-CN, ...), penjelasan/arti
  -- tetap Bahasa Indonesia dari sisi member.
  language text NOT NULL
    CHECK (language ~ '^[a-z]{2,3}(-[A-Za-z]{2,4})?$'),
  word text NOT NULL
    CHECK (btrim(word) <> '' AND char_length(word) <= 120),
  meaning text NOT NULL
    CHECK (btrim(meaning) <> '' AND char_length(meaning) <= 500),
  example text NOT NULL DEFAULT ''
    CHECK (char_length(example) <= 500),
  note text NOT NULL DEFAULT ''
    CHECK (char_length(note) <= 1000),
  source text NOT NULL DEFAULT 'manual'
    CHECK (source IN ('manual','kamus','fonetik','konjugasi')),
  -- Keadaan SM-2: repetitions = ulasan benar beruntun,
  -- ease_factor >= 1.3, interval_days jeda terakhir.
  repetitions integer NOT NULL DEFAULT 0 CHECK (repetitions >= 0),
  ease_factor double precision NOT NULL DEFAULT 2.5
    CHECK (ease_factor >= 1.3 AND ease_factor <= 2.8),
  interval_days integer NOT NULL DEFAULT 0
    CHECK (interval_days >= 0),
  lapses integer NOT NULL DEFAULT 0 CHECK (lapses >= 0),
  due_at timestamptz NOT NULL DEFAULT now(),
  last_reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Satu kata per bahasa per member: simpan dari kamus dua kali
-- tidak menggandakan kartu (handler menjawab 409).
CREATE UNIQUE INDEX IF NOT EXISTS akspen_flashcards_user_word_idx
  ON akspen_flashcards (user_id, language, lower(btrim(word)));
-- Antrean jatuh tempo (due queue) per member.
CREATE INDEX IF NOT EXISTS akspen_flashcards_due_idx
  ON akspen_flashcards (user_id, due_at, id);
CREATE INDEX IF NOT EXISTS akspen_flashcards_user_created_idx
  ON akspen_flashcards (user_id, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS akspen_vocab_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  language text NOT NULL DEFAULT 'en'
    CHECK (language ~ '^[a-z]{2,3}(-[A-Za-z]{2,4})?$'),
  title text NOT NULL
    CHECK (btrim(title) <> '' AND char_length(title) <= 160),
  body text NOT NULL DEFAULT ''
    CHECK (char_length(body) <= 5000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS akspen_vocab_notes_user_idx
  ON akspen_vocab_notes (user_id, created_at DESC, id DESC);
