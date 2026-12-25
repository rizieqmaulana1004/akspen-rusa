-- 000037_chapter_views — honest view/paywall-hit recording from
-- zero (no backfill from seed counters). Deduped per reader per
-- chapter per day; author/staff excluded at write time.
CREATE TABLE chapter_view_dedup (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chapter_id UUID NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  day DATE NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('served', 'paywall_hit')),
  PRIMARY KEY (user_id, chapter_id, day, kind)
);
CREATE TABLE chapter_view_daily (
  novel_id UUID NOT NULL REFERENCES novels(id) ON DELETE CASCADE,
  chapter_id UUID NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  day DATE NOT NULL,
  served BIGINT NOT NULL DEFAULT 0,
  paywall_hits BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (chapter_id, day)
);
CREATE INDEX idx_chapter_view_daily_novel_day
  ON chapter_view_daily (novel_id, day);
