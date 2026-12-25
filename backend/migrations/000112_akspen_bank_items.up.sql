CREATE TABLE IF NOT EXISTS akspen_bank_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind TEXT NOT NULL CHECK (kind IN ('event','pengajuan','pengumuman','arsip')),
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Draf',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_akspen_bank_kind ON akspen_bank_items(kind, created_at DESC);
