-- 000007_studio.down.sql — Rollback Creator Studio (voice profiles +
-- audiobook jobs/applications/projects). Deletes all studio audiobook
-- data; no coin ledger rows reference these tables in this slice, so
-- balances stay auditable.
DROP TABLE IF EXISTS audiobook_projects;
DROP TABLE IF EXISTS audiobook_applications;
DROP TABLE IF EXISTS audiobook_jobs;
DROP TABLE IF EXISTS voice_profiles;
