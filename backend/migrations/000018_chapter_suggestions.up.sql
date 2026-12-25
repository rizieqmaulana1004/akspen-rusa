-- 000018_chapter_suggestions.up.sql — editor per-sentence suggestions
-- (Maulana, 2026-12-13).
--
-- A contracted editor (or translator, on the translated novel) proposes
-- a replacement for one anchored span of a chapter instead of editing
-- the text directly; the novel author accepts/rejects each proposal.
-- kind='comment' is an anchored remark with no replacement.
--
-- Anchor: paragraph_index counts the chapter body's non-empty lines
-- (0-based); start_offset/end_offset are RUNE offsets [start, end)
-- inside that paragraph. quoted_text is the anchored context the
-- proposer saw, original_text the exact span an accept replaces
-- (usually identical to quoted_text), replacement_text what replaces
-- it ('' = deletion). The API validates the anchor against the live
-- body on create (exact anchor, else search) and re-locates on accept;
-- a span that no longer exists marks the suggestion 'orphaned'.
--
-- author_id is the PROPOSER (editor/translator/novel author), not
-- necessarily the novel's author. decided_by/decided_at record the
-- novel author's accept/reject (and the orphan marking on a failed
-- accept). seq is a monotonic identity so accept-all order and reply
-- order never depend on timestamp ties.
--
-- chapter_versions gains source='suggestion': accepting snapshots the
-- PRE-image of the chapter (like 'restore'), so an accepted batch is
-- undoable from version history.

CREATE TABLE chapter_suggestions (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seq              BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
  chapter_id       UUID NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  novel_id         UUID NOT NULL REFERENCES novels(id) ON DELETE CASCADE,
  author_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind             TEXT NOT NULL DEFAULT 'suggestion'
                     CHECK (kind IN ('suggestion', 'comment')),
  paragraph_index  INT NOT NULL CHECK (paragraph_index >= 0),
  start_offset     INT NOT NULL CHECK (start_offset >= 0),
  end_offset       INT NOT NULL CHECK (end_offset >= start_offset),
  quoted_text      TEXT NOT NULL
                     CHECK (char_length(quoted_text) BETWEEN 1 AND 10000),
  original_text    TEXT NOT NULL DEFAULT ''
                     CHECK (char_length(original_text) <= 10000),
  replacement_text TEXT NOT NULL DEFAULT ''
                     CHECK (char_length(replacement_text) <= 10000),
  comment          TEXT NOT NULL DEFAULT ''
                     CHECK (char_length(comment) <= 2000),
  status           TEXT NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending', 'accepted', 'rejected', 'orphaned')),
  decided_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  decided_at       TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- A comment-kind row never carries a replacement.
  CHECK (kind <> 'comment' OR replacement_text = '')
);
CREATE INDEX idx_suggestions_chapter_status
  ON chapter_suggestions (chapter_id, status, seq);
CREATE INDEX idx_suggestions_novel_status
  ON chapter_suggestions (novel_id, status, seq);
CREATE INDEX idx_suggestions_author_status
  ON chapter_suggestions (author_id, status);

CREATE TABLE suggestion_replies (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seq           BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
  suggestion_id UUID NOT NULL
                  REFERENCES chapter_suggestions(id) ON DELETE CASCADE,
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body          TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_suggestion_replies_suggestion
  ON suggestion_replies (suggestion_id, seq);

ALTER TABLE chapter_versions DROP CONSTRAINT chapter_versions_source_check;
ALTER TABLE chapter_versions ADD CONSTRAINT chapter_versions_source_check
  CHECK (source IN ('publish', 'autosave', 'restore', 'suggestion'));
