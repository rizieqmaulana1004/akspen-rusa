-- 000044 down: drop the paid/free bucket columns. Totals in
-- coin_ledger.amount / coin_balances.balance are untouched.
ALTER TABLE coin_ledger DROP CONSTRAINT IF EXISTS coin_ledger_bucket_split_check;
ALTER TABLE coin_ledger
  DROP COLUMN IF EXISTS paid_amount,
  DROP COLUMN IF EXISTS free_amount,
  DROP COLUMN IF EXISTS paid_balance_after,
  DROP COLUMN IF EXISTS free_balance_after;
ALTER TABLE coin_balances
  DROP COLUMN IF EXISTS paid_balance,
  DROP COLUMN IF EXISTS free_balance;
