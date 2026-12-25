-- AKSPEN RUSA ujian materi + jalur badge (000101).
--
-- Tiga lapis:
--   1. Quiz per materi (akspen_material_quizzes +
--      akspen_quiz_questions): member menjawab, skor persen dan
--      lulus/tidak dicatat per percobaan
--      (akspen_quiz_attempts). Kunci jawaban (correct_index)
--      tidak pernah keluar lewat API member.
--   2. Praktik akhir per materi (akspen_material_practice):
--      member mengirim tulisan (akspen_practice_submissions),
--      admin menilai per aspek rubrik. Satu pengiriman pending
--      per member per materi ditegakkan indeks unik parsial.
--   3. Jalur badge (akspen_badge_paths +
--      akspen_badge_path_materials): syaratnya quiz semua
--      materi jalur lulus (materi tanpa soal dianggap selesai)
--      plus praktik akhir lulus bila materi final punya praktik
--      aktif. Badge yang diraih tersimpan di
--      akspen_user_badges dan tidak dicabut bila syarat berubah.
--
-- Seed di bawah idempotent dan tidak menimpa edit admin:
-- ON CONFLICT DO NOTHING di semua baris seed, dan soal contoh
-- hanya dibuat untuk quiz yang baru dibuat migrasi ini (quiz
-- yang sudah ada — termasuk yang soalnya sengaja dikosongkan
-- admin — tidak disentuh saat migrasi diulang).

CREATE TABLE IF NOT EXISTS akspen_material_quizzes (
  material_id uuid PRIMARY KEY
    REFERENCES akspen_materials(id) ON DELETE CASCADE,
  pass_score int NOT NULL DEFAULT 70
    CHECK (pass_score >= 1 AND pass_score <= 100),
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS akspen_quiz_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  material_id uuid NOT NULL
    REFERENCES akspen_materials(id) ON DELETE CASCADE,
  question text NOT NULL
    CHECK (btrim(question) <> '' AND char_length(question) <= 1000),
  options jsonb NOT NULL
    CHECK (jsonb_typeof(options) = 'array'
           AND jsonb_array_length(options) BETWEEN 2 AND 6),
  correct_index int NOT NULL
    CHECK (correct_index >= 0
           AND correct_index < jsonb_array_length(options)),
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS akspen_quiz_questions_material_idx
  ON akspen_quiz_questions (material_id, sort_order, created_at, id);

CREATE TABLE IF NOT EXISTS akspen_quiz_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  material_id uuid NOT NULL
    REFERENCES akspen_materials(id) ON DELETE CASCADE,
  score_percent int NOT NULL
    CHECK (score_percent >= 0 AND score_percent <= 100),
  correct_count int NOT NULL CHECK (correct_count >= 0),
  total int NOT NULL CHECK (total > 0),
  passed boolean NOT NULL DEFAULT false,
  answers jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(answers) = 'array'),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (correct_count <= total)
);
CREATE INDEX IF NOT EXISTS akspen_quiz_attempts_user_material_idx
  ON akspen_quiz_attempts (user_id, material_id, created_at DESC);
CREATE INDEX IF NOT EXISTS akspen_quiz_attempts_material_idx
  ON akspen_quiz_attempts (material_id, created_at DESC);

CREATE TABLE IF NOT EXISTS akspen_material_practice (
  material_id uuid PRIMARY KEY
    REFERENCES akspen_materials(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  prompt text NOT NULL DEFAULT ''
    CHECK (char_length(prompt) <= 2000),
  rubric jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(rubric) = 'array'
           AND jsonb_array_length(rubric) <= 10),
  min_words int NOT NULL DEFAULT 0
    CHECK (min_words >= 0 AND min_words <= 10000),
  max_words int NOT NULL DEFAULT 0
    CHECK (max_words >= 0 AND max_words <= 20000),
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (max_words = 0 OR max_words >= min_words)
);

CREATE TABLE IF NOT EXISTS akspen_practice_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  material_id uuid NOT NULL
    REFERENCES akspen_materials(id) ON DELETE CASCADE,
  body text NOT NULL
    CHECK (btrim(body) <> '' AND char_length(body) <= 60000),
  word_count int NOT NULL CHECK (word_count >= 0),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','passed','failed')),
  scores jsonb
    CHECK (scores IS NULL OR jsonb_typeof(scores) = 'array'),
  total_score int CHECK (total_score IS NULL OR total_score >= 0),
  max_score int CHECK (max_score IS NULL OR max_score >= 0),
  note text NOT NULL DEFAULT ''
    CHECK (char_length(note) <= 1000),
  reviewer_id uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS akspen_practice_submissions_queue_idx
  ON akspen_practice_submissions (status, created_at);
CREATE INDEX IF NOT EXISTS akspen_practice_submissions_user_material_idx
  ON akspen_practice_submissions (user_id, material_id, created_at DESC);
-- Satu antrean penilaian per member per materi: kiriman kedua
-- harus menunggu hasil yang pertama (handler menolak lebih dulu
-- dengan 409 practice_pending_exists; indeks ini pagar atomiknya).
CREATE UNIQUE INDEX IF NOT EXISTS akspen_practice_submissions_one_pending
  ON akspen_practice_submissions (user_id, material_id)
  WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS akspen_badge_paths (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL
    CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
           AND char_length(slug) <= 80),
  name text NOT NULL
    CHECK (btrim(name) <> '' AND char_length(name) <= 120),
  description text NOT NULL DEFAULT ''
    CHECK (char_length(description) <= 1000),
  type_id uuid REFERENCES akspen_material_types(id)
    ON DELETE SET NULL,
  classification text NOT NULL
    CHECK (classification ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
           AND char_length(classification) <= 60),
  tier int NOT NULL DEFAULT 1 CHECK (tier >= 1 AND tier <= 99),
  is_active boolean NOT NULL DEFAULT true,
  sort_order int NOT NULL DEFAULT 0,
  final_material_id uuid REFERENCES akspen_materials(id)
    ON DELETE SET NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS akspen_badge_paths_slug_key
  ON akspen_badge_paths (slug);
CREATE INDEX IF NOT EXISTS akspen_badge_paths_sort_idx
  ON akspen_badge_paths (is_active, sort_order, tier, lower(name));

CREATE TABLE IF NOT EXISTS akspen_badge_path_materials (
  path_id uuid NOT NULL
    REFERENCES akspen_badge_paths(id) ON DELETE CASCADE,
  material_id uuid NOT NULL
    REFERENCES akspen_materials(id) ON DELETE CASCADE,
  sort_order int NOT NULL DEFAULT 0,
  PRIMARY KEY (path_id, material_id)
);
CREATE INDEX IF NOT EXISTS akspen_badge_path_materials_material_idx
  ON akspen_badge_path_materials (material_id);

CREATE TABLE IF NOT EXISTS akspen_user_badges (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  path_id uuid NOT NULL
    REFERENCES akspen_badge_paths(id) ON DELETE CASCADE,
  earned_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, path_id)
);
CREATE INDEX IF NOT EXISTS akspen_user_badges_path_idx
  ON akspen_user_badges (path_id, earned_at DESC);

-- ---- Seed: jalur Kepenulisan Dasar + quiz contoh + praktik ----
-- Materi syarat = materi published bertipe kepenulisan yang ada
-- saat migrasi berjalan, urut sort_order (lalu created_at, id
-- supaya deterministik). Materi final = yang terakhir urutan
-- itu. Bila belum ada materi published kepenulisan, jalur tetap
-- dibuat tanpa materi/final; admin mengisinya dari konsol.
WITH kepenulisan AS (
  SELECT m.id, m.title, m.sort_order, m.created_at,
         row_number() OVER (
           ORDER BY m.sort_order, m.created_at, m.id) AS rn,
         count(*) OVER () AS total
    FROM akspen_materials m
    JOIN akspen_material_types t ON t.id = m.type_id
   WHERE t.slug = 'kepenulisan' AND m.status = 'published'
),
new_quizzes AS (
  INSERT INTO akspen_material_quizzes (material_id, pass_score)
  SELECT id, 70 FROM kepenulisan
  ON CONFLICT (material_id) DO NOTHING
  RETURNING material_id
),
seed_questions AS (
  -- Soal contoh generik pemahaman materi, 3 per materi, posisi
  -- jawaban benar divariasikan (0, 1, 2). Hanya untuk quiz yang
  -- baru dibuat di atas: quiz lama tidak ditimpa/ditambah.
  INSERT INTO akspen_quiz_questions
    (material_id, question, options, correct_index, sort_order)
  SELECT k.id,
         'Apa langkah pertama yang paling tepat setelah membaca materi "'
           || k.title || '"?',
         ('["Menerapkan gagasan utamanya dalam latihan menulis sendiri",'
           || '"Menghafal seluruh isi materi kata demi kata",'
           || '"Melewati latihan dan langsung menilai tulisan orang lain"]')::jsonb,
         0, 10
    FROM kepenulisan k
    JOIN new_quizzes nq ON nq.material_id = k.id
  UNION ALL
  SELECT k.id,
         'Manakah sikap yang sesuai dengan materi "' || k.title
           || '" saat berlatih?',
         ('["Menulis sekali lalu menganggapnya selesai",'
           || '"Mencoba, membaca ulang, lalu memperbaiki bagian yang lemah",'
           || '"Menghindari revisi agar tulisan terasa spontan"]')::jsonb,
         1, 20
    FROM kepenulisan k
    JOIN new_quizzes nq ON nq.material_id = k.id
  UNION ALL
  SELECT k.id,
         'Bagaimana cara menilai apakah pemahamanmu atas materi "'
           || k.title || '" sudah cukup?',
         ('["Dari banyaknya halaman yang dibaca",'
           || '"Dari kecepatan menyelesaikan materi",'
           || '"Dari kemampuan menjelaskan dan menerapkannya dalam tulisan sendiri"]')::jsonb,
         2, 30
    FROM kepenulisan k
    JOIN new_quizzes nq ON nq.material_id = k.id
  RETURNING material_id
),
new_path AS (
  INSERT INTO akspen_badge_paths
    (slug, name, description, type_id, classification, tier,
     is_active, sort_order, final_material_id)
  SELECT 'kepenulisan-dasar', 'Kepenulisan Dasar',
         'Selesaikan quiz semua materi kepenulisan dasar dan '
           || 'lulus praktik akhir untuk meraih badge ini.',
         (SELECT id FROM akspen_material_types
           WHERE slug = 'kepenulisan'),
         'kepenulisan', 1, true, 10,
         (SELECT id FROM kepenulisan WHERE rn = total)
  ON CONFLICT (slug) DO NOTHING
  RETURNING id
),
seed_path_materials AS (
  -- Hanya saat jalurnya baru dibuat: jalur yang sudah diedit
  -- admin tidak diisi ulang saat migrasi diulang.
  INSERT INTO akspen_badge_path_materials
    (path_id, material_id, sort_order)
  SELECT p.id, k.id, (k.rn * 10)::int
    FROM new_path p CROSS JOIN kepenulisan k
  ON CONFLICT (path_id, material_id) DO NOTHING
  RETURNING path_id
)
INSERT INTO akspen_material_practice
  (material_id, enabled, prompt, rubric, min_words, max_words)
SELECT id, true,
       'Praktik akhir Kepenulisan Dasar: tulis satu adegan '
         || 'pendek yang menerapkan gagasan utama materi ini. '
         || 'Tunjukkan pemahamanmu lewat tulisan, bukan ringkasan '
         || 'materi.',
       ('[{"label":"Kesesuaian materi","max":40},'
         || '{"label":"Kejelasan","max":30},'
         || '{"label":"Bahasa","max":30}]')::jsonb,
       100, 400
  FROM kepenulisan
 WHERE rn = total
ON CONFLICT (material_id) DO NOTHING;
