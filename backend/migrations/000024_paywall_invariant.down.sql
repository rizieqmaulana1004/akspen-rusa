-- 000024_paywall_invariant.down.sql
-- Drops the paywall invariant constraint and restores the old price
-- default. The data normalization (free => price 0, locked price
-- clamped into 1..1000) is intentionally not reversed: the old
-- retained prices on free chapters were the ambiguity that caused
-- the bypass, and re-inventing them would re-open it.

ALTER TABLE chapters
  DROP CONSTRAINT IF EXISTS chapters_paywall_invariant;

ALTER TABLE chapters
  ALTER COLUMN unlock_cost_coins SET DEFAULT 10;
