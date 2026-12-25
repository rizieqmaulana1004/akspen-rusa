-- 000004_marketplace.down.sql — Rollback Fase 2 marketplace.
-- WARNING: deletes all jobs, bids, contracts, milestones, retainer
-- charges and ratings. Ledger rows of marketplace kinds are NOT deleted
-- (balances must stay auditable); only the kind CHECK is restored, which
-- fails if such rows exist — deliberate, so a rollback cannot silently
-- orphan marketplace money history.
DROP TABLE IF EXISTS contract_ratings;
DROP TABLE IF EXISTS retainer_charges;
DROP TABLE IF EXISTS contract_milestones;
DROP TABLE IF EXISTS contracts;
DROP TABLE IF EXISTS job_bids;
DROP TABLE IF EXISTS marketplace_jobs;
DROP TABLE IF EXISTS user_capabilities;
ALTER TABLE users DROP CONSTRAINT users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('reader', 'author', 'admin'));
ALTER TABLE coin_ledger DROP CONSTRAINT coin_ledger_kind_check;
ALTER TABLE coin_ledger ADD CONSTRAINT coin_ledger_kind_check CHECK (kind IN (
  'checkin', 'read_reward', 'purchase', 'unlock_spend',
  'refund', 'adjustment', 'penalty'
));
DELETE FROM users WHERE id = '00000000-0000-4000-8000-000000000001';
DROP INDEX IF EXISTS idx_novels_one_translation_per_language;
DROP INDEX IF EXISTS idx_novels_original;
ALTER TABLE novels DROP COLUMN IF EXISTS original_novel_id;
