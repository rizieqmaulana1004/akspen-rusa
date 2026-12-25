-- 000052 down: drop plagiarism cases + scan-run log. Ledger
-- correction rows written by a confirmed redirect (penalty clawback
-- / revenue_share credit with plagiarism metadata) are money
-- history and stay.
DROP TABLE IF EXISTS plagiarism_scan_runs;
DROP TABLE IF EXISTS plagiarism_cases;
