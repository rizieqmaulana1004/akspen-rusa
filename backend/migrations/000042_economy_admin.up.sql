-- 000042_economy_admin — coin purchase packages/orders, coin events,
-- referrals, daily streaks, per-user timezone, and the new ledger
-- kinds those features grant through. Balance still ONLY ever changes
-- through coin_ledger + coin_balances in one transaction (000003);
-- every grant below carries a deterministic idempotency key.
-- Platform fee stays 30% (000021) — untouched here.

-- 1. Purchasable coin packages (IDR). Prices/coins are server-side
--    data: the client only ever sends a package_id, never an amount.
CREATE TABLE coin_packages (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code        TEXT NOT NULL UNIQUE
    CHECK (code ~ '^[a-z0-9][a-z0-9_-]{1,63}$'),
  name_id     TEXT NOT NULL CHECK (char_length(name_id) BETWEEN 1 AND 120),
  name_en     TEXT NOT NULL CHECK (char_length(name_en) BETWEEN 1 AND 120),
  coins       INT NOT NULL CHECK (coins > 0),
  price_idr   BIGINT NOT NULL CHECK (price_idr > 0),
  currency    TEXT NOT NULL DEFAULT 'IDR' CHECK (currency = 'IDR'),
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order  INT NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_coin_packages_active_sort
  ON coin_packages (sort_order, price_idr) WHERE is_active;

-- Seed catalogue (Maulana can reprice by UPDATE; orders snapshot the
-- coins/price they were created under, so repricing never rewrites
-- history). ~Rp280-300/coin, bulk packs slightly cheaper per coin.
INSERT INTO coin_packages (code, name_id, name_en, coins, price_idr, sort_order)
VALUES
  ('coins-50',  '50 Koin',  '50 Coins',  50,  15000,  1),
  ('coins-120', '120 Koin', '120 Coins', 120, 35000,  2),
  ('coins-300', '300 Koin', '300 Coins', 300, 79000,  3),
  ('coins-700', '700 Koin', '700 Coins', 700, 169000, 4)
ON CONFLICT (code) DO NOTHING;

-- 2. Coin orders. coins/price are SNAPSHOTS from the package at order
--    time. provider_ref is the provider-side reference (unique per
--    provider) webhooks settle against; the purchase ledger grant is
--    idempotent on the order id, so a replayed webhook / double
--    sandbox-pay can never grant twice. idempotency_key lets a
--    retried create-order return the same order instead of a second.
CREATE TABLE coin_orders (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  package_id        UUID REFERENCES coin_packages(id) ON DELETE SET NULL,
  coins             INT NOT NULL CHECK (coins > 0),
  price_idr         BIGINT NOT NULL CHECK (price_idr > 0),
  currency          TEXT NOT NULL DEFAULT 'IDR' CHECK (currency = 'IDR'),
  provider          TEXT NOT NULL
    CHECK (provider IN ('sandbox', 'midtrans', 'xendit')),
  provider_ref      TEXT NOT NULL CHECK (char_length(provider_ref) BETWEEN 1 AND 200),
  status            TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'paid', 'failed', 'expired', 'refunded')),
  idempotency_key   TEXT NOT NULL CHECK (char_length(idempotency_key) BETWEEN 1 AND 200),
  paid_at           TIMESTAMPTZ,
  refunded_at       TIMESTAMPTZ,
  metadata          JSONB NOT NULL DEFAULT '{}',
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_ref),
  UNIQUE (user_id, idempotency_key),
  CHECK ((status IN ('paid', 'refunded')) = (paid_at IS NOT NULL)),
  CHECK ((status = 'refunded') = (refunded_at IS NOT NULL))
);
CREATE INDEX idx_coin_orders_user_created
  ON coin_orders (user_id, created_at DESC);
CREATE INDEX idx_coin_orders_status_created
  ON coin_orders (status, created_at DESC);

-- 3. Coin events (admin-run quests). Progress is always recomputed
--    from real activity inside [starts_at, ends_at]; the claim row +
--    ledger grant commit together, once per user.
CREATE TABLE coin_events (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title_id       TEXT NOT NULL CHECK (char_length(title_id) BETWEEN 1 AND 200),
  title_en       TEXT NOT NULL CHECK (char_length(title_en) BETWEEN 1 AND 200),
  description_id TEXT NOT NULL DEFAULT '' CHECK (char_length(description_id) <= 2000),
  description_en TEXT NOT NULL DEFAULT '' CHECK (char_length(description_en) <= 2000),
  event_type     TEXT NOT NULL
    CHECK (event_type IN ('read_chapters', 'checkin_days', 'invite_friends')),
  target         INT NOT NULL CHECK (target > 0),
  reward_coins   INT NOT NULL CHECK (reward_coins > 0),
  starts_at      TIMESTAMPTZ NOT NULL,
  ends_at        TIMESTAMPTZ NOT NULL,
  is_active      BOOLEAN NOT NULL DEFAULT TRUE,
  max_claims     INT CHECK (max_claims IS NULL OR max_claims > 0),
  created_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);
CREATE INDEX idx_coin_events_active_window
  ON coin_events (starts_at, ends_at) WHERE is_active;

CREATE TABLE coin_event_claims (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id     UUID NOT NULL REFERENCES coin_events(id) ON DELETE CASCADE,
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reward_coins INT NOT NULL CHECK (reward_coins > 0),
  claimed_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (event_id, user_id)
);
CREATE INDEX idx_coin_event_claims_user
  ON coin_event_claims (user_id, claimed_at DESC);

-- 4. Referrals. users.referral_code is generated lazily on first
--    GET /me/referral (unique, retry on collision) so this migration
--    cannot fail backfilling codes for existing accounts.
--    users.timezone drives the daily check-in/streak calendar day.
ALTER TABLE users
  ADD COLUMN referral_code TEXT UNIQUE
    CHECK (referral_code IS NULL
           OR referral_code ~ '^[A-Z0-9][A-Z0-9-]{3,31}$'),
  ADD COLUMN timezone TEXT NOT NULL DEFAULT 'Asia/Jakarta'
    CHECK (char_length(timezone) BETWEEN 1 AND 64);

-- One referral row per referee, ever (referee_id UNIQUE): an account
-- can only ever have been invited once. 'capped' = qualified but the
-- referrer had already hit the daily/total reward cap, so neither
-- side was paid (anti-sybil: the referee side must not become the
-- farming payout when the referrer side is capped).
CREATE TABLE referrals (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  referrer_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  referee_id   UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  code         TEXT NOT NULL CHECK (char_length(code) BETWEEN 1 AND 32),
  status       TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'qualified', 'rewarded', 'rejected', 'capped')),
  qualified_at TIMESTAMPTZ,
  rewarded_at  TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (referrer_id <> referee_id),
  CHECK ((status IN ('qualified', 'rewarded', 'capped')) = (qualified_at IS NOT NULL)),
  CHECK ((status = 'rewarded') = (rewarded_at IS NOT NULL))
);
CREATE INDEX idx_referrals_referrer_status
  ON referrals (referrer_id, status, created_at DESC);

-- 5. Daily streak state. last_checkin_date is the calendar date (in
--    the user's timezone at check-in time) of the latest check-in;
--    it is also the anti-timezone-hopping guard: a date that is not
--    strictly after it never grants again. No backfill: streaks
--    start counting from the first check-in after this migration.
CREATE TABLE user_streaks (
  user_id           UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  current_streak    INT NOT NULL DEFAULT 0 CHECK (current_streak >= 0),
  longest_streak    INT NOT NULL DEFAULT 0 CHECK (longest_streak >= 0),
  last_checkin_date DATE,
  timezone          TEXT NOT NULL DEFAULT 'Asia/Jakarta'
    CHECK (char_length(timezone) BETWEEN 1 AND 64),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (longest_streak >= current_streak)
);

-- 6. New ledger kinds for the grants above ('purchase' and 'refund'
--    already exist since 000003).
ALTER TABLE coin_ledger DROP CONSTRAINT coin_ledger_kind_check;
ALTER TABLE coin_ledger ADD CONSTRAINT coin_ledger_kind_check CHECK (kind IN (
  'checkin', 'read_reward', 'purchase', 'unlock_spend',
  'refund', 'adjustment', 'penalty',
  'escrow_hold', 'escrow_release', 'escrow_refund',
  'revenue_share', 'platform_fee', 'retainer',
  'dispute_hold', 'dispute_release',
  'event_reward', 'referral_reward', 'streak_bonus'
));
