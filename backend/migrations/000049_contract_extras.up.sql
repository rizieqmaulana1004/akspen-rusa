-- 000049_contract_extras — deadline extension requests + contract reports.
CREATE TABLE contract_deadline_extensions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id UUID NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  requested_by UUID NOT NULL REFERENCES users(id),
  days INT NOT NULL CHECK (days BETWEEN 1 AND 180),
  reason TEXT NOT NULL CHECK (char_length(reason) BETWEEN 3 AND 1000),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  decided_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ
);
CREATE INDEX idx_contract_extensions_contract
  ON contract_deadline_extensions (contract_id, created_at DESC);
CREATE UNIQUE INDEX idx_contract_extensions_one_pending
  ON contract_deadline_extensions (contract_id) WHERE status = 'pending';

ALTER TABLE reports DROP CONSTRAINT IF EXISTS reports_target_type_check;
ALTER TABLE reports ADD CONSTRAINT reports_target_type_check
  CHECK (target_type IN ('comment', 'novel', 'chapter', 'contract'));
