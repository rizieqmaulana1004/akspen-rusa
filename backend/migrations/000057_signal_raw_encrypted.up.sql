-- Staff-only raw signal detail (IP / user-agent / device
-- fingerprint), AES-256-GCM encrypted at rest. Hash columns stay
-- the matching key; raw values exist only so staff can see which
-- IP/device a flag came from. Rows recorded before this migration
-- have NULL here (hash only) and the UI says so honestly.
ALTER TABLE user_signals
  ADD COLUMN IF NOT EXISTS raw_value_encrypted TEXT;
