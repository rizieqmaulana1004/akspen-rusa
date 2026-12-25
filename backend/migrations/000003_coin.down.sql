-- 000003_coin.down.sql — Rollback coin system.
-- WARNING: deletes the entire coin ledger history and unlock entitlements.
-- Never run against a database holding real balances.
DROP TABLE IF EXISTS chapter_unlocks;
DROP TABLE IF EXISTS coin_abuse_flags;
DROP TABLE IF EXISTS reading_sessions;
DROP TABLE IF EXISTS coin_ledger;
DROP TABLE IF EXISTS coin_balances;
