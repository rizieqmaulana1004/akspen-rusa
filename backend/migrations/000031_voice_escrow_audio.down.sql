DROP TABLE IF EXISTS audiobook_deliveries;
ALTER TABLE audiobook_projects
  DROP COLUMN IF EXISTS platform_fee_percent,
  DROP COLUMN IF EXISTS escrow_refunded,
  DROP COLUMN IF EXISTS escrow_released,
  DROP COLUMN IF EXISTS escrow_total;
