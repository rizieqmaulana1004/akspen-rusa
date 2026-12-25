-- 000025_novel_visibility.up.sql — novel draft/private (audit 2026-12-14).
-- A newly created novel used to be public immediately (catalogue,
-- search, detail) even with zero published chapters. Novels now start
-- private (is_public=false), become public automatically when the
-- first chapter is published/scheduled, or via explicit author toggle
-- (PATCH /author/novels/{slug} {"is_public": true}).
-- Backfill: any novel that already has a published chapter was
-- already public in practice and stays public. Seed novels have
-- published chapters, so they are covered by the same backfill.

ALTER TABLE novels
  ADD COLUMN is_public boolean NOT NULL DEFAULT false;

UPDATE novels n SET is_public = true
 WHERE EXISTS (SELECT 1 FROM chapters c
                WHERE c.novel_id = n.id AND c.is_published);

CREATE INDEX novels_public_idx ON novels (is_public) WHERE is_public;
