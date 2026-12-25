-- AKSPEN RUSA panel admin Email: inbox webhook + riwayat kirim.
CREATE TABLE IF NOT EXISTS akspen_emails (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  direction text NOT NULL CHECK (direction IN ('in','out')),
  from_address text NOT NULL DEFAULT '',
  to_address text NOT NULL DEFAULT '',
  subject text NOT NULL DEFAULT '',
  body text NOT NULL DEFAULT '',
  is_read boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'received',
  error text NOT NULL DEFAULT '',
  message_id text NOT NULL DEFAULT '',
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS akspen_emails_dir_idx
  ON akspen_emails (direction, created_at DESC);
