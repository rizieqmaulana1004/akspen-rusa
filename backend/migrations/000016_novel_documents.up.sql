-- 000016_novel_documents.up.sql — private author document pages
-- (Maulana, 2026-12-13): "+ Tambah" opens a blank page and asks what
-- it becomes. Chapters stay the only publishable units; outline /
-- structure / notes are private documents edited on the same surface,
-- listed in the studio sidebar, and never shown to readers.

CREATE TABLE novel_documents (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  novel_id   UUID NOT NULL REFERENCES novels(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('outline', 'structure', 'notes')),
  title      TEXT NOT NULL DEFAULT '' CHECK (char_length(title) <= 200),
  body       TEXT NOT NULL DEFAULT '' CHECK (char_length(body) <= 200000),
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_novel_documents_novel_kind_updated
  ON novel_documents (novel_id, kind, updated_at DESC);
