-- Sesi tes: urutan pilihan diacak server per sesi, jawaban
-- dinilai dari pemetaan sesi (pola kunci seed 0,1,2 tidak bisa
-- ditebak dari posisi).
CREATE TABLE IF NOT EXISTS akspen_quiz_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  material_id uuid NOT NULL REFERENCES akspen_materials(id) ON DELETE CASCADE,
  option_order jsonb NOT NULL CHECK (jsonb_typeof(option_order) = 'array'),
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS akspen_quiz_sessions_user_idx
  ON akspen_quiz_sessions (user_id, material_id, created_at DESC);
