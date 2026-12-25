-- AKSPEN RUSA Tanya AI (000102).
--
-- Riwayat chat member dengan Tanya AI (proxy Gemini, lihat
-- internal/app/akspen_ai.go): satu baris per pesan, role
-- 'user' (pertanyaan member) atau 'assistant' (jawaban AI).
-- Batas harian dihitung dari baris role='user' pada hari yang
-- sama (Asia/Jakarta); pesan user yang gagal dijawab upstream
-- dihapus handler supaya kuota member tidak hangus.
-- related_materials hanya terisi pada baris assistant: daftar
-- materi AKSPEN terkait yang dirujuk jawaban itu
-- ([{"title": "...", "slug": "..."}]).

CREATE TABLE IF NOT EXISTS akspen_ai_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user', 'assistant')),
  content text NOT NULL
    CHECK (btrim(content) <> '' AND char_length(content) <= 20000),
  related_materials jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(related_materials) = 'array'),
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Riwayat per member (terbaru dulu) + hitung kuota harian.
CREATE INDEX IF NOT EXISTS akspen_ai_messages_user_idx
  ON akspen_ai_messages (user_id, created_at DESC, id DESC);
