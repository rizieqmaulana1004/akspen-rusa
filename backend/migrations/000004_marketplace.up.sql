-- 000004_marketplace.up.sql — Novelovia Fase 2: translator + editor marketplace.
--
-- Design notes:
--   * All marketplace money is coins on the existing ledger. Escrow is NOT
--     a separate balance table: the writer's hold, milestone releases and
--     cancellation refunds are ledger rows (kinds escrow_hold /
--     escrow_release / escrow_refund), and the contract row tracks the
--     totals so held = total - released - refunded is always auditable.
--   * A translated novel is a normal novels row linked to its original via
--     original_novel_id, owned by the writer, in the target language.
--     One translated row per (original, language).
--   * The platform fee (default 10%, a code constant) is credited to a
--     system user so every split party has a real, auditable balance.
--     That user has no password and can never log in.
--   * Contracts snapshot their terms at acceptance time; later job edits
--     (there are none) could never rewrite a live deal.

-- 1. Translated novels link back to the original.
ALTER TABLE novels
  ADD COLUMN original_novel_id UUID REFERENCES novels(id) ON DELETE SET NULL;
CREATE INDEX idx_novels_original ON novels (original_novel_id);
CREATE UNIQUE INDEX idx_novels_one_translation_per_language
  ON novels (original_novel_id, language)
  WHERE original_novel_id IS NOT NULL;

-- 2. Platform system user: receives platform-fee ledger credits.
--    Fixed UUID so code can reference it without a lookup. Seed counts in
--    Fase 1 docs (7 users) refer to seed authors; this row makes 8 total.
INSERT INTO users (id, display_name, email, password_hash, role, preferred_language)
VALUES ('00000000-0000-4000-8000-000000000001', 'Novelovia Platform',
        'platform@novelovia.system', NULL, 'admin', 'en')
ON CONFLICT (id) DO NOTHING;

-- 3. New ledger kinds for marketplace money movement.
ALTER TABLE coin_ledger DROP CONSTRAINT coin_ledger_kind_check;
ALTER TABLE coin_ledger ADD CONSTRAINT coin_ledger_kind_check CHECK (kind IN (
  'checkin', 'read_reward', 'purchase', 'unlock_spend',
  'refund', 'adjustment', 'penalty',
  'escrow_hold', 'escrow_release', 'escrow_refund',
  'revenue_share', 'platform_fee', 'retainer'
));

-- 4. Canonical 8-role model (Maulana, 2026-12-13): reader (Pembaca),
--    author (Penulis), editor, translator, voice_over, partner
--    (publisher/animator/short-drama), admin, super_admin. One user may
--    hold several roles at once: users.role is the primary/staff role
--    (reader/author/admin/super_admin), and user_capabilities carries
--    the additive marketplace roles. voice_over and partner are defined
--    now but inactive until Fase 4 (no permissions attached yet).
--    Admin/super_admin are staff roles, never self-assignable.
ALTER TABLE users DROP CONSTRAINT users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('reader', 'author', 'admin', 'super_admin'));

CREATE TABLE user_capabilities (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  capability TEXT NOT NULL CHECK (capability IN (
    'translator', 'editor', 'voice_over', 'partner')),
  bio TEXT NOT NULL DEFAULT '' CHECK (char_length(bio) <= 1000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, capability)
);

-- 5. Marketplace jobs posted by writers.
CREATE TABLE marketplace_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  writer_id UUID NOT NULL REFERENCES users(id),
  novel_id UUID NOT NULL REFERENCES novels(id),
  type TEXT NOT NULL CHECK (type IN ('translation', 'editor')),
  scheme TEXT NOT NULL CHECK (scheme IN ('direct', 'revenue_share', 'bidding')),
  source_language TEXT NOT NULL CHECK (source_language ~ '^[a-z]{2,3}(-[a-z]{2})?$'),
  target_language TEXT CHECK (target_language ~ '^[a-z]{2,3}(-[a-z]{2})?$'),
  price_per_1000_words INT CHECK (price_per_1000_words BETWEEN 1 AND 100000),
  revenue_share_percent INT CHECK (revenue_share_percent BETWEEN 1 AND 80),
  retainer_coins_per_month INT NOT NULL DEFAULT 0
    CHECK (retainer_coins_per_month BETWEEN 0 AND 100000),
  chapters_count INT NOT NULL DEFAULT 1 CHECK (chapters_count BETWEEN 1 AND 10000),
  description TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 5000),
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'filled', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Editors are always revenue-share (optionally + retainer): the editor
  -- stays responsible for the book while it is ongoing.
  CHECK (type <> 'editor' OR scheme = 'revenue_share'),
  CHECK (type <> 'editor' OR target_language IS NULL),
  CHECK (type <> 'translation' OR target_language IS NOT NULL),
  CHECK (scheme <> 'direct' OR price_per_1000_words IS NOT NULL),
  CHECK (scheme <> 'revenue_share' OR revenue_share_percent IS NOT NULL)
);
CREATE INDEX idx_jobs_open ON marketplace_jobs (status, type, created_at DESC);
CREATE INDEX idx_jobs_writer ON marketplace_jobs (writer_id, created_at DESC);
CREATE INDEX idx_jobs_languages
  ON marketplace_jobs (source_language, target_language);

-- 6. Bids / applications. Bidding jobs: price per 1,000 words.
--    Revenue-share and editor jobs: proposed percent (+ retainer).
--    Direct jobs: application message only (price already fixed).
CREATE TABLE job_bids (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID NOT NULL REFERENCES marketplace_jobs(id) ON DELETE CASCADE,
  bidder_id UUID NOT NULL REFERENCES users(id),
  price_per_1000_words INT CHECK (price_per_1000_words BETWEEN 1 AND 100000),
  revenue_share_percent INT CHECK (revenue_share_percent BETWEEN 1 AND 80),
  retainer_coins_per_month INT CHECK (retainer_coins_per_month BETWEEN 0 AND 100000),
  message TEXT NOT NULL DEFAULT '' CHECK (char_length(message) <= 2000),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'rejected', 'withdrawn')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX idx_bids_one_pending_per_bidder
  ON job_bids (job_id, bidder_id) WHERE status = 'pending';
CREATE INDEX idx_bids_job ON job_bids (job_id, created_at);

-- 7. Contracts: the digital agreement. Terms are a snapshot.
CREATE TABLE contracts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID REFERENCES marketplace_jobs(id),
  type TEXT NOT NULL CHECK (type IN ('translation', 'editor')),
  scheme TEXT NOT NULL CHECK (scheme IN ('direct', 'revenue_share', 'bidding')),
  writer_id UUID NOT NULL REFERENCES users(id),
  worker_id UUID NOT NULL REFERENCES users(id),
  novel_id UUID NOT NULL REFERENCES novels(id),
  translated_novel_id UUID REFERENCES novels(id),
  source_language TEXT NOT NULL,
  target_language TEXT,
  price_per_1000_words INT CHECK (price_per_1000_words BETWEEN 1 AND 100000),
  revenue_share_percent INT CHECK (revenue_share_percent BETWEEN 1 AND 80),
  retainer_coins_per_month INT NOT NULL DEFAULT 0
    CHECK (retainer_coins_per_month BETWEEN 0 AND 100000),
  chapters_count INT NOT NULL DEFAULT 1 CHECK (chapters_count BETWEEN 1 AND 10000),
  escrow_total BIGINT NOT NULL DEFAULT 0 CHECK (escrow_total >= 0),
  escrow_released BIGINT NOT NULL DEFAULT 0 CHECK (escrow_released >= 0),
  escrow_refunded BIGINT NOT NULL DEFAULT 0 CHECK (escrow_refunded >= 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN (
    'active', 'completed', 'cancelled', 'disputed', 'payment_failed')),
  terms JSONB NOT NULL DEFAULT '{}',
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (writer_id <> worker_id),
  CHECK (escrow_released + escrow_refunded <= escrow_total)
);
CREATE INDEX idx_contracts_writer ON contracts (writer_id, created_at DESC);
CREATE INDEX idx_contracts_worker ON contracts (worker_id, created_at DESC);
-- Split lookups on chapter unlock: active revenue-share contracts.
CREATE INDEX idx_contracts_translated_novel
  ON contracts (translated_novel_id) WHERE translated_novel_id IS NOT NULL;
CREATE INDEX idx_contracts_novel_type_status
  ON contracts (novel_id, type, status);

-- 8. Delivered translation chapters awaiting writer acceptance.
CREATE TABLE contract_milestones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id UUID NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  chapter_number INT NOT NULL CHECK (chapter_number >= 1),
  translated_chapter_id UUID REFERENCES chapters(id) ON DELETE SET NULL,
  word_count INT NOT NULL DEFAULT 0 CHECK (word_count >= 0),
  amount_coins BIGINT NOT NULL DEFAULT 0 CHECK (amount_coins >= 0),
  status TEXT NOT NULL DEFAULT 'delivered'
    CHECK (status IN ('delivered', 'accepted', 'rejected')),
  delivered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  accepted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (contract_id, chapter_number)
);

-- 9. Monthly editor retainer charges. A paid row is unique per period
--    (idempotent charging); failed attempts are recorded and retryable.
CREATE TABLE retainer_charges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id UUID NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  period_start DATE NOT NULL,
  amount_coins BIGINT NOT NULL CHECK (amount_coins > 0),
  status TEXT NOT NULL CHECK (status IN ('paid', 'failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX idx_retainer_one_paid_per_period
  ON retainer_charges (contract_id, period_start) WHERE status = 'paid';
CREATE INDEX idx_retainer_contract ON retainer_charges (contract_id, period_start);

-- 10. Ratings: one per party per contract, enforced by the unique key.
CREATE TABLE contract_ratings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id UUID NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  rater_id UUID NOT NULL REFERENCES users(id),
  ratee_id UUID NOT NULL REFERENCES users(id),
  stars INT NOT NULL CHECK (stars BETWEEN 1 AND 5),
  comment TEXT NOT NULL DEFAULT '' CHECK (char_length(comment) <= 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (contract_id, rater_id),
  CHECK (rater_id <> ratee_id)
);
CREATE INDEX idx_ratings_ratee ON contract_ratings (ratee_id);
