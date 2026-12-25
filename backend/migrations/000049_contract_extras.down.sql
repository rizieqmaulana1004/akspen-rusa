DELETE FROM reports WHERE target_type = 'contract';
ALTER TABLE reports DROP CONSTRAINT IF EXISTS reports_target_type_check;
ALTER TABLE reports ADD CONSTRAINT reports_target_type_check
  CHECK (target_type IN ('comment', 'novel', 'chapter'));
DROP TABLE IF EXISTS contract_deadline_extensions;
