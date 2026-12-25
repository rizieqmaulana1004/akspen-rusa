-- 000008_illustrator.down.sql — Rollback illustrator role + cover
-- commissions. Deletes all cover jobs/bids/contracts and illustrator
-- profiles. Ledger rows of escrow kinds are NOT deleted (balances must
-- stay auditable). Restoring the capability CHECK fails if any user
-- still holds the illustrator capability — deliberate, like the
-- 000004 rollback, so a rollback cannot silently orphan role data.
DROP TABLE IF EXISTS cover_contracts;
DROP TABLE IF EXISTS cover_bids;
DROP TABLE IF EXISTS cover_jobs;
DROP TABLE IF EXISTS illustrator_profiles;
ALTER TABLE user_capabilities DROP CONSTRAINT user_capabilities_capability_check;
ALTER TABLE user_capabilities ADD CONSTRAINT user_capabilities_capability_check
  CHECK (capability IN ('translator', 'editor', 'voice_over', 'partner'));
