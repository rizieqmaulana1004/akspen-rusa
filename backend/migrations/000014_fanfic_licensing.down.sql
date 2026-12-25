-- 000014_fanfic_licensing.down.sql — remove fanfic licensing (Fase 3).
-- Ledger rows already paid out under fanfic splits stay (they are
-- history); only the licensing structures go.

ALTER TABLE novels DROP CONSTRAINT IF EXISTS novels_fanfic_offer_fk;
DROP TABLE IF EXISTS fanfic_offers;
DROP INDEX IF EXISTS idx_novels_fanfic_of;
ALTER TABLE novels
  DROP COLUMN IF EXISTS fanfic_author_share_percent,
  DROP COLUMN IF EXISTS fanfic_status,
  DROP COLUMN IF EXISTS fanfic_license_offer_id,
  DROP COLUMN IF EXISTS fanfic_of_novel_id;
DROP TABLE IF EXISTS fanfic_licenses;
