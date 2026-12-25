-- 000020_audit_fixes.down.sql
ALTER TABLE coin_ledger
  DROP CONSTRAINT IF EXISTS coin_ledger_balance_after_nonneg;
DROP TABLE IF EXISTS novel_reads;
