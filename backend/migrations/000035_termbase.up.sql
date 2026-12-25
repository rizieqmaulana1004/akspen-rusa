-- 000035_termbase — source->target glossary per novel for
-- translators/editors (names, places, invented terms stay consistent).
CREATE TABLE termbase_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  novel_id UUID NOT NULL REFERENCES novels(id) ON DELETE CASCADE,
  source_term TEXT NOT NULL,
  target_term TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX idx_termbase_novel_source
  ON termbase_entries (novel_id, lower(source_term));
CREATE INDEX idx_termbase_novel ON termbase_entries (novel_id);
