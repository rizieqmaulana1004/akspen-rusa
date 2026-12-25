-- 000048_anti_abuse — fraud/abuse detection signals + risk queue.
--
-- Honest web limits: IMEI is NOT available to websites/browsers, so
-- device identity is a client-computed fingerprint HASH. Raw IPs,
-- user-agents, payout destinations, and fingerprints are never
-- stored — only SHA-256 hashes (signal_hash) plus minimal derived
-- meta (country code from CDN header when present, adblock/VPN
-- suspicion booleans). Flags are review signals, never auto-bans:
-- staff confirm (reward hold) or ban from the queue.

CREATE TABLE user_signals (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  signal_type TEXT NOT NULL CHECK (signal_type IN (
    'ip', 'user_agent', 'device', 'payout_destination',
    'payment_account', 'pen_name'
  )),
  signal_hash TEXT NOT NULL CHECK (char_length(signal_hash) = 64),
  country TEXT NOT NULL DEFAULT '' CHECK (char_length(country) <= 2),
  vpn_suspected BOOLEAN NOT NULL DEFAULT false,
  adblock_suspected BOOLEAN NOT NULL DEFAULT false,
  seen_count BIGINT NOT NULL DEFAULT 1,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, signal_type, signal_hash)
);
CREATE INDEX idx_user_signals_shared
  ON user_signals (signal_type, signal_hash, last_seen_at DESC);

-- Widen flag reasons + risk score for the review queue.
ALTER TABLE coin_abuse_flags DROP CONSTRAINT IF EXISTS coin_abuse_flags_reason_check;
ALTER TABLE coin_abuse_flags
  ADD CONSTRAINT coin_abuse_flags_reason_check CHECK (reason IN (
    'multi_account', 'velocity', 'impossible_reading', 'replay',
    'manual', 'device_sharing', 'identity_match', 'behavior',
    'network', 'referral_farming'
  )),
  ADD COLUMN risk_score INT NOT NULL DEFAULT 0
    CHECK (risk_score BETWEEN 0 AND 100),
  ADD COLUMN reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX idx_coin_abuse_flags_queue
  ON coin_abuse_flags (status, risk_score DESC, created_at DESC);

-- Scraper/bot + plagiarism detection (same review queue).
ALTER TABLE coin_abuse_flags DROP CONSTRAINT coin_abuse_flags_reason_check;
ALTER TABLE coin_abuse_flags
  ADD CONSTRAINT coin_abuse_flags_reason_check CHECK (reason IN (
    'multi_account', 'velocity', 'impossible_reading', 'replay',
    'manual', 'device_sharing', 'identity_match', 'behavior',
    'network', 'referral_farming', 'scraper_bot', 'plagiarism'
  ));

-- Chapter access events for scraper pattern detection. Hashes only;
-- rows older than 7 days are purged by the abuse scan.
CREATE TABLE chapter_access_events (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  ip_hash TEXT NOT NULL CHECK (char_length(ip_hash) = 64),
  ua_bot BOOLEAN NOT NULL DEFAULT false,
  novel_slug TEXT NOT NULL DEFAULT '',
  chapter_number INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_chapter_access_ip_time
  ON chapter_access_events (ip_hash, created_at DESC);
CREATE INDEX idx_chapter_access_user_time
  ON chapter_access_events (user_id, created_at DESC);

-- Temporary throttle list (staff action from the review queue):
-- matching ip/device hashes get 429 on chapter content until expiry.
CREATE TABLE abuse_throttles (
  signal_type TEXT NOT NULL CHECK (signal_type IN ('ip', 'device')),
  signal_hash TEXT NOT NULL CHECK (char_length(signal_hash) = 64),
  reason TEXT NOT NULL DEFAULT '',
  expires_at TIMESTAMPTZ NOT NULL,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (signal_type, signal_hash)
);

-- Plagiarism fingerprints: sampled 8-word shingle hashes per
-- chapter (hash only, no text stored here).
CREATE TABLE chapter_fingerprints (
  chapter_id UUID NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  shingle_hash TEXT NOT NULL CHECK (char_length(shingle_hash) = 32),
  PRIMARY KEY (chapter_id, shingle_hash)
);
CREATE INDEX idx_chapter_fingerprints_shingle
  ON chapter_fingerprints (shingle_hash, chapter_id);
