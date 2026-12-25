-- 000017_studio_perfection.up.sql — Studio perfection APIs
-- (Maulana, 2026-12-13): chapter version history, manuscript export,
-- find & replace, chapter reorder/bulk actions, writing stats, and
-- the author comments inbox.
--
-- chapters.sort_order: explicit display order for chapter lists
-- (studio + public + export). Backfilled from number so existing
-- books keep their current order; new chapters append at the end
-- (the API sets sort_order = max+1 on insert). number stays the
-- canonical identity readers unlock/comment on — reordering never
-- renumbers.
--
-- chapter_versions: point-in-time snapshots of (title, body).
-- source = 'publish' (chapter went live), 'autosave' (periodic
-- snapshot on save when the last version is >10 minutes old, plus
-- the pre-image of a find & replace), 'restore' (the pre-restore
-- state, so a restore is itself undoable). The API caps history at
-- 50 versions per chapter, pruning the oldest. seq is a monotonic
-- identity so ordering/pruning never depends on timestamp ties
-- (several snapshots can share one transaction's now()).
--
-- writing_days: per-user per-day net words added on chapter save
-- (delta clamped at >= 0 by the API; deleting words never makes a
-- day negative). Day boundaries are UTC dates, computed by the API.
-- Drives words_today + streak; manuscript totals come from
-- chapters.word_count.
--
-- author_comment_reads: which comments the novel's author has seen
-- in the comments inbox (unread = no row for (author, comment)).

ALTER TABLE chapters
  ADD COLUMN sort_order INT NOT NULL DEFAULT 0;
UPDATE chapters SET sort_order = number;
CREATE INDEX idx_chapters_novel_sort
  ON chapters (novel_id, sort_order, number);

CREATE TABLE chapter_versions (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seq        BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
  chapter_id UUID NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL,
  word_count INT NOT NULL DEFAULT 0 CHECK (word_count >= 0),
  source     TEXT NOT NULL CHECK (source IN ('publish', 'autosave', 'restore')),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_chapter_versions_chapter_seq
  ON chapter_versions (chapter_id, seq DESC);

CREATE TABLE writing_days (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day     DATE NOT NULL,
  words   INT NOT NULL DEFAULT 0 CHECK (words >= 0),
  PRIMARY KEY (user_id, day)
);

CREATE TABLE author_comment_reads (
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  comment_id UUID NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  read_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, comment_id)
);
