-- 000083: komentar editor per target novel (Rizieq 2026-12-21).
-- Editor kontrak aktif bisa mengomentari cover, sinopsis, judul,
-- struktur konflik, outline, dan detail novel — bukan cuma bab —
-- tanpa bisa mengedit langsung. Penulis (dan editor) membalas di
-- utas yang sama; balasan adalah baris dengan parent_id terisi,
-- target/novel diwarisi dari komentar induk (divalidasi server).
CREATE TABLE IF NOT EXISTS novel_target_comments (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seq        BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
  novel_id   UUID NOT NULL REFERENCES novels(id) ON DELETE CASCADE,
  target     TEXT NOT NULL
             CHECK (target IN ('cover', 'synopsis', 'title',
                               'structure', 'outline', 'detail')),
  author_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  parent_id  UUID REFERENCES novel_target_comments(id) ON DELETE CASCADE,
  body       TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_target_comments_novel_target
  ON novel_target_comments (novel_id, target, seq);
CREATE INDEX IF NOT EXISTS idx_target_comments_parent
  ON novel_target_comments (parent_id, seq);
