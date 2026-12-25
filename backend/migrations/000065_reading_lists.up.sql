-- 000065: reading lists (koleksi baca) + scheduled-release notify claim.
--
-- Reading lists are reader-curated shelves on top of the flat library:
-- private by default, optionally public (shareable, shown on the
-- owner's profile). Items reference novels only; visibility of each
-- novel is re-checked at read time in the handler (a novel that goes
-- private / takedown / 18+ disappears from other people's view of the
-- list), so no denormalised novel data lives here.
CREATE TABLE reading_lists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
  description TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 300),
  is_public BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_reading_lists_owner ON reading_lists (owner_id, updated_at DESC);
CREATE INDEX idx_reading_lists_public ON reading_lists (owner_id) WHERE is_public;

CREATE TABLE reading_list_items (
  list_id UUID NOT NULL REFERENCES reading_lists(id) ON DELETE CASCADE,
  novel_id UUID NOT NULL REFERENCES novels(id) ON DELETE CASCADE,
  note TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 200),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (list_id, novel_id)
);
CREATE INDEX idx_reading_list_items_novel ON reading_list_items (novel_id);

-- Scheduled chapters used to go live silently: notifyChapterPublished
-- only ran on a manual publish transition, so a chapter whose
-- scheduled_at merely passed notified nobody. The release sweeper
-- (reader_features.go) claims due chapters through this column —
-- claim-first, so two API instances can never double-notify.
-- Backfill: everything already live counts as notified; only future
-- schedules stay NULL and will notify when their time comes.
ALTER TABLE chapters ADD COLUMN release_notified_at TIMESTAMPTZ;
UPDATE chapters
   SET release_notified_at = now()
 WHERE scheduled_at IS NULL OR scheduled_at <= now();
CREATE INDEX idx_chapters_release_due
  ON chapters (scheduled_at)
  WHERE release_notified_at IS NULL AND scheduled_at IS NOT NULL;
