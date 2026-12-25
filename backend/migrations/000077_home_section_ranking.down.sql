ALTER TABLE home_sections
  DROP COLUMN IF EXISTS show_rank_badge,
  DROP COLUMN IF EXISTS rank_metric,
  DROP COLUMN IF EXISTS display_style;
