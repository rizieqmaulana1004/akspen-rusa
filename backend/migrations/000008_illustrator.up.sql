-- 000008_illustrator.up.sql — Illustrator role (the 9th role) + cover
-- commissions.
--
-- Design notes:
--   * Roles are now 9: reader, author, editor, translator, voice_over,
--     illustrator, partner, admin, super_admin. illustrator is an
--     additive capability like translator/editor/voice_over.
--   * Cover commissions use their OWN tables (cover_jobs / cover_bids /
--     cover_contracts) instead of bending marketplace_jobs/contracts:
--     marketplace escrow math is price-per-1,000-words x chapters with
--     per-chapter milestones and translated-novel semantics, while a
--     cover is one flat total price for one delivered image. Forcing
--     covers through price_per_1000_words would corrupt that column's
--     meaning. The MONEY machinery is fully reused, though: escrow
--     hold/release/refund and the platform fee are coin_ledger rows
--     (kinds escrow_hold / escrow_release / escrow_refund /
--     platform_fee, ref_type='cover_contract') written in the same
--     transaction as the contract state change, exactly like
--     translator contracts.
--   * Direct + escrow only: no revenue-share scheme for covers (a
--     cover does not earn per-unlock income to split). Recorded as an
--     honest scope limit in the README.

-- 1. Illustrator joins the additive capabilities.
ALTER TABLE user_capabilities DROP CONSTRAINT user_capabilities_capability_check;
ALTER TABLE user_capabilities ADD CONSTRAINT user_capabilities_capability_check
  CHECK (capability IN ('translator', 'editor', 'voice_over', 'illustrator', 'partner'));

-- 2. Illustrator profile (one per user): portfolio + style tags.
CREATE TABLE illustrator_profiles (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  portfolio_urls TEXT[] NOT NULL DEFAULT '{}'
    CHECK (cardinality(portfolio_urls) <= 12),
  styles TEXT[] NOT NULL DEFAULT '{}'
    CHECK (cardinality(styles) <= 12),
  bio TEXT NOT NULL DEFAULT '' CHECK (char_length(bio) <= 1000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Cover commission jobs posted by writers for their own novels.
--    budget_coins is the writer's stated total budget; illustrators
--    bid their own total price (may differ from the budget).
CREATE TABLE cover_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  writer_id UUID NOT NULL REFERENCES users(id),
  novel_id UUID NOT NULL REFERENCES novels(id),
  brief TEXT NOT NULL DEFAULT '' CHECK (char_length(brief) <= 5000),
  style_notes TEXT NOT NULL DEFAULT '' CHECK (char_length(style_notes) <= 2000),
  budget_coins INT NOT NULL CHECK (budget_coins BETWEEN 1 AND 1000000),
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'filled', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_cover_jobs_open ON cover_jobs (status, created_at DESC);
CREATE INDEX idx_cover_jobs_writer ON cover_jobs (writer_id, created_at DESC);

-- 4. Illustrator bids: price_coins is the TOTAL price for the cover.
CREATE TABLE cover_bids (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID NOT NULL REFERENCES cover_jobs(id) ON DELETE CASCADE,
  bidder_id UUID NOT NULL REFERENCES users(id),
  price_coins INT NOT NULL CHECK (price_coins BETWEEN 1 AND 1000000),
  message TEXT NOT NULL DEFAULT '' CHECK (char_length(message) <= 2000),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'rejected', 'withdrawn')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX idx_cover_bids_one_pending
  ON cover_bids (job_id, bidder_id) WHERE status = 'pending';
CREATE INDEX idx_cover_bids_job ON cover_bids (job_id, created_at);
CREATE INDEX idx_cover_bids_bidder ON cover_bids (bidder_id, created_at DESC);

-- 5. Cover contracts: created when a writer accepts a bid; the full
--    price is held in escrow from the writer at that moment.
--    delivered_cover_url holds the illustrator's latest delivery
--    awaiting writer review (status 'delivered'); rejecting clears it
--    and returns the contract to 'active' for redelivery.
CREATE TABLE cover_contracts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID NOT NULL UNIQUE REFERENCES cover_jobs(id),
  writer_id UUID NOT NULL REFERENCES users(id),
  illustrator_id UUID NOT NULL REFERENCES users(id),
  novel_id UUID NOT NULL REFERENCES novels(id),
  price_coins INT NOT NULL CHECK (price_coins BETWEEN 1 AND 1000000),
  escrow_total BIGINT NOT NULL DEFAULT 0 CHECK (escrow_total >= 0),
  escrow_released BIGINT NOT NULL DEFAULT 0 CHECK (escrow_released >= 0),
  escrow_refunded BIGINT NOT NULL DEFAULT 0 CHECK (escrow_refunded >= 0),
  delivered_cover_url TEXT,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'delivered', 'completed', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (writer_id <> illustrator_id),
  CHECK (escrow_released + escrow_refunded <= escrow_total)
);
CREATE INDEX idx_cover_contracts_writer
  ON cover_contracts (writer_id, created_at DESC);
CREATE INDEX idx_cover_contracts_illustrator
  ON cover_contracts (illustrator_id, created_at DESC);
