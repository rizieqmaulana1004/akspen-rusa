-- 000012_story_bible.up.sql — story bible + chapter editor fields.
-- bible_entries: the author's private worldbuilding notebook per novel
-- (characters, settings, lore, items, factions). Chapters gain an
-- author note, a word-count target for the writing editor, and an
-- optional scheduled publish time (recorded only; no scheduler yet —
-- publishing still flips is_published explicitly).

CREATE TABLE bible_entries (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  novel_id   UUID NOT NULL REFERENCES novels(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN
               ('character', 'setting', 'lore', 'item', 'faction')),
  name       TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  summary    TEXT NOT NULL DEFAULT '' CHECK (char_length(summary) <= 500),
  details    TEXT NOT NULL DEFAULT '' CHECK (char_length(details) <= 10000),
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_bible_entries_novel_kind_name
  ON bible_entries (novel_id, kind, name);

ALTER TABLE chapters
  ADD COLUMN author_note  TEXT NOT NULL DEFAULT ''
    CHECK (char_length(author_note) <= 2000),
  ADD COLUMN word_target  INT NOT NULL DEFAULT 0
    CHECK (word_target BETWEEN 0 AND 100000),
  ADD COLUMN scheduled_at TIMESTAMPTZ,
  -- Free-choice chapter label (Bab/Ch/Chapter/Episode/Part/Prolog/
  -- Epilog/...): the UI renders "{label} {number} - {title}", the
  -- title column stores only the title part. Existing rows backfill
  -- to 'Bab' via the default.
  ADD COLUMN chapter_label TEXT NOT NULL DEFAULT 'Bab'
    CHECK (char_length(chapter_label) BETWEEN 1 AND 30);
