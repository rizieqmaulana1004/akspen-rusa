-- 000045_platform_console_config — staff-console platform settings.
--
-- One singleton row (id = 1) holds the settings the staff console
-- manages:
--   * platform_fee_percent: the CURRENT fee for NEW agreements
--     (new marketplace/cover/audiobook contract snapshots and
--     contract-less chapter-unlock splits). Running contracts keep
--     the snapshot they were agreed under — changing this never
--     rewrites a live deal. Default 30 (Maulana, 2026-12-14).
--   * payment gateway config staged from the console. The secret
--     is stored ONLY as AES-256-GCM ciphertext (key from the
--     PLATFORM_CONFIG_ENCRYPTION_KEY environment variable, never in
--     the DB) plus its last 4 characters for masked display.
--     Environment variables (MIDTRANS_SERVER_KEY etc.) always win
--     over this row; the stored values only fill fields the
--     environment left unset, and only take effect at process
--     start (app.New), so a console edit can never silently swap
--     the live gateway mid-flight.

CREATE TABLE platform_settings (
  id                      INT PRIMARY KEY CHECK (id = 1),
  platform_fee_percent    INT NOT NULL DEFAULT 30
    CHECK (platform_fee_percent BETWEEN 0 AND 90),
  payment_provider        TEXT
    CHECK (payment_provider IS NULL
           OR payment_provider IN ('sandbox', 'midtrans', 'xendit')),
  payment_is_production   BOOLEAN,
  payment_client_key      TEXT NOT NULL DEFAULT ''
    CHECK (char_length(payment_client_key) <= 200),
  payment_secret_provider TEXT
    CHECK (payment_secret_provider IS NULL
           OR payment_secret_provider IN ('midtrans', 'xendit')),
  payment_secret_ciphertext TEXT NOT NULL DEFAULT ''
    CHECK (char_length(payment_secret_ciphertext) <= 4000),
  payment_secret_last4    TEXT NOT NULL DEFAULT ''
    CHECK (char_length(payment_secret_last4) <= 4),
  updated_by              UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Ciphertext, its provider, and the masked hint are one unit:
  -- either all present or all absent.
  CHECK ((payment_secret_ciphertext = '')
         = (payment_secret_provider IS NULL)),
  CHECK ((payment_secret_ciphertext = '')
         = (payment_secret_last4 = ''))
);

INSERT INTO platform_settings (id) VALUES (1)
ON CONFLICT (id) DO NOTHING;

-- Coin-package bonus display split (console pricing): coin_packages
-- .coins stays the TOTAL granted on purchase (order snapshot), and
-- bonus_coins records how much of that total is the bonus part, so
-- the console can show "50 + 10 bonus" without changing what a
-- buyer receives.
ALTER TABLE coin_packages
  ADD COLUMN bonus_coins INT NOT NULL DEFAULT 0
    CHECK (bonus_coins >= 0 AND bonus_coins < coins);
