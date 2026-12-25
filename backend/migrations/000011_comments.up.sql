-- 000011_comments.up.sql — chapter + paragraph comments in the reader
-- (Maulana, 2026-12-13): readers comment on a whole chapter
-- (paragraph_index NULL) or on one paragraph (paragraph_index = the
-- 0-based index of the rendered paragraph chunk, matching chunkBody's
-- split of the chapter body). Locked chapters: the API only serves
-- comments to users who may read the chapter, so comments never leak
-- locked content.

CREATE TABLE comments (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  chapter_id      UUID NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- NULL = chapter-level comment; otherwise 0-based paragraph index.
  paragraph_index INT CHECK (paragraph_index IS NULL OR paragraph_index >= 0),
  body            TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_comments_chapter_paragraph
  ON comments (chapter_id, paragraph_index, created_at);
CREATE INDEX idx_comments_user ON comments (user_id);
