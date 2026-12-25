-- Admin ranking controls (2026-12-20): display style (rows A /
-- podium B / grid badge), rank metric, badge toggle per section.
ALTER TABLE home_sections
  ADD COLUMN IF NOT EXISTS display_style text NOT NULL DEFAULT 'auto',
  ADD COLUMN IF NOT EXISTS rank_metric text NOT NULL DEFAULT 'readers',
  ADD COLUMN IF NOT EXISTS show_rank_badge boolean NOT NULL DEFAULT true;
