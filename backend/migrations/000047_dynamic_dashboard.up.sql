-- 000047_dynamic_dashboard — Maulana 2026-12-15: everything dynamic
-- from the staff dashboard.
-- 1. Taxonomy: facets are rows (taxonomy_facets), tags gain
--    is_active; genre becomes the 'genre' facet seeded from the old
--    novels.genre CHECK list, which is dropped (validation moves to
--    the tags table, so admin-added genres work without DDL).
-- 2. Coin rates on platform_settings (check-in/reading/referral/
--    streak/unlock default/event cap) — read live per request.
-- 3. Integration config (SMTP + WhatsApp Business) on
--    platform_settings; secrets only as AES-256-GCM ciphertext +
--    last4, env always wins, applied per send (no restart).
-- 4. admin_permissions: granular per-admin grants. No rows = the
--    default employee permission set (backward compatible).
-- 5. payout_requests: withdrawal confirmation queue. Approval is a
--    staff decision record; the earned-coin payout engine (bucket
--    tracing + transfer) is NOT live yet, so approving moves no
--    coins and no money — the UI says so plainly.
-- 6. Soft delete for users/novels/chapters + moderation state for
--    audiobook/cover/listing/profile takedowns (content_moderation).

CREATE TABLE taxonomy_facets (
  slug TEXT PRIMARY KEY CHECK (slug ~ '^[a-z][a-z0-9_]{1,39}$'),
  label_id TEXT NOT NULL CHECK (char_length(label_id) BETWEEN 1 AND 80),
  label_en TEXT NOT NULL CHECK (char_length(label_en) BETWEEN 1 AND 80),
  sort_order INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  is_system BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO taxonomy_facets (slug, label_id, label_en, sort_order, is_system) VALUES
  ('genre', 'Genre', 'Genre', 0, true),
  ('mc_type', 'Tipe Tokoh Utama', 'Main Character Type', 10, true),
  ('trope', 'Trope', 'Trope', 20, true),
  ('theme', 'Tema', 'Theme', 30, true),
  ('setting', 'Latar', 'Setting', 40, true),
  ('mood', 'Suasana', 'Mood', 50, true),
  ('ending', 'Akhir Cerita', 'Ending', 60, true),
  ('pov', 'Sudut Pandang', 'Point of View', 70, true),
  ('mc_power', 'Kekuatan Tokoh', 'Character Power', 80, true),
  ('target_reader', 'Target Pembaca', 'Target Reader', 90, true),
  ('age_rating', 'Batasan Usia', 'Age Rating', 100, true),
  ('update_frequency', 'Frekuensi Pembaruan', 'Update Frequency', 110, true)
ON CONFLICT (slug) DO NOTHING;

-- Any facet value already in tags but not seeded above (defensive).
INSERT INTO taxonomy_facets (slug, label_id, label_en, sort_order)
SELECT DISTINCT facet, facet, facet, 500 FROM tags
ON CONFLICT (slug) DO NOTHING;

ALTER TABLE tags DROP CONSTRAINT IF EXISTS tags_facet_check;
ALTER TABLE tags
  ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD CONSTRAINT tags_facet_fk FOREIGN KEY (facet)
    REFERENCES taxonomy_facets(slug) ON UPDATE CASCADE;

-- Genre seed: the old canonical list (novels.genre CHECK + frontend
-- GENRES), bilingual labels matching the dictionaries.
INSERT INTO tags (slug, facet, label_id, label_en, sort_order) VALUES
  ('romance', 'genre', 'Romansa', 'Romance', 10),
  ('mystery', 'genre', 'Misteri', 'Mystery', 20),
  ('historical', 'genre', 'Fiksi Sejarah', 'Historical Fiction', 30),
  ('contemporary', 'genre', 'Kontemporer', 'Contemporary', 40),
  ('fantasy', 'genre', 'Fantasi', 'Fantasy', 50),
  ('science-fiction', 'genre', 'Fiksi Ilmiah', 'Science Fiction', 60),
  ('thriller', 'genre', 'Thriller', 'Thriller', 70),
  ('horror', 'genre', 'Horor', 'Horror', 80),
  ('comedy', 'genre', 'Komedi', 'Comedy', 90),
  ('drama', 'genre', 'Drama', 'Drama', 100)
ON CONFLICT (slug) DO NOTHING;

-- Drop the genre CHECK (name varies by how 000001 was applied).
DO $$
DECLARE c TEXT;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint
            WHERE conrelid = 'novels'::regclass AND contype = 'c'
              AND pg_get_constraintdef(oid) LIKE '%genre%'
  LOOP
    EXECUTE format('ALTER TABLE novels DROP CONSTRAINT %I', c);
  END LOOP;
END $$;
ALTER TABLE novels ADD CONSTRAINT novels_genre_format
  CHECK (genre ~ '^[a-z0-9]+(-[a-z0-9]+)*$');

-- Coin rates (defaults = the previous compile-time constants).
ALTER TABLE platform_settings
  ADD COLUMN checkin_reward_coins INT NOT NULL DEFAULT 10
    CHECK (checkin_reward_coins BETWEEN 0 AND 10000),
  ADD COLUMN reading_reward_coins INT NOT NULL DEFAULT 5
    CHECK (reading_reward_coins BETWEEN 0 AND 10000),
  ADD COLUMN reading_daily_cap_coins INT NOT NULL DEFAULT 50
    CHECK (reading_daily_cap_coins BETWEEN 0 AND 100000),
  ADD COLUMN referral_inviter_coins INT NOT NULL DEFAULT 30
    CHECK (referral_inviter_coins BETWEEN 0 AND 100000),
  ADD COLUMN referral_invitee_coins INT NOT NULL DEFAULT 20
    CHECK (referral_invitee_coins BETWEEN 0 AND 100000),
  ADD COLUMN streak_day7_bonus_coins INT NOT NULL DEFAULT 20
    CHECK (streak_day7_bonus_coins BETWEEN 0 AND 100000),
  ADD COLUMN streak_day30_bonus_coins INT NOT NULL DEFAULT 100
    CHECK (streak_day30_bonus_coins BETWEEN 0 AND 100000),
  ADD COLUMN unlock_default_cost_coins INT NOT NULL DEFAULT 10
    CHECK (unlock_default_cost_coins BETWEEN 1 AND 1000),
  ADD COLUMN event_reward_max_coins INT NOT NULL DEFAULT 1000
    CHECK (event_reward_max_coins BETWEEN 1 AND 100000),
  -- SMTP integration (secret encrypted, env wins).
  ADD COLUMN smtp_host TEXT NOT NULL DEFAULT '' CHECK (char_length(smtp_host) <= 255),
  ADD COLUMN smtp_port INT NOT NULL DEFAULT 587 CHECK (smtp_port BETWEEN 1 AND 65535),
  ADD COLUMN smtp_username TEXT NOT NULL DEFAULT '' CHECK (char_length(smtp_username) <= 255),
  ADD COLUMN smtp_from TEXT NOT NULL DEFAULT '' CHECK (char_length(smtp_from) <= 320),
  ADD COLUMN smtp_password_ciphertext TEXT NOT NULL DEFAULT ''
    CHECK (char_length(smtp_password_ciphertext) <= 4000),
  ADD COLUMN smtp_password_last4 TEXT NOT NULL DEFAULT ''
    CHECK (char_length(smtp_password_last4) <= 4),
  -- WhatsApp Business (Meta Cloud API) integration.
  ADD COLUMN whatsapp_phone_number_id TEXT NOT NULL DEFAULT ''
    CHECK (char_length(whatsapp_phone_number_id) <= 64),
  ADD COLUMN whatsapp_business_account_id TEXT NOT NULL DEFAULT ''
    CHECK (char_length(whatsapp_business_account_id) <= 64),
  ADD COLUMN whatsapp_access_token_ciphertext TEXT NOT NULL DEFAULT ''
    CHECK (char_length(whatsapp_access_token_ciphertext) <= 8000),
  ADD COLUMN whatsapp_access_token_last4 TEXT NOT NULL DEFAULT ''
    CHECK (char_length(whatsapp_access_token_last4) <= 4),
  ADD COLUMN whatsapp_verify_token_ciphertext TEXT NOT NULL DEFAULT ''
    CHECK (char_length(whatsapp_verify_token_ciphertext) <= 4000),
  ADD COLUMN whatsapp_verify_token_last4 TEXT NOT NULL DEFAULT ''
    CHECK (char_length(whatsapp_verify_token_last4) <= 4);

-- Granular per-admin permissions. Presence of any row switches the
-- admin from the default employee set to exactly the granted set.
CREATE TABLE admin_permissions (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  permission TEXT NOT NULL CHECK (permission ~ '^[a-z][a-z0-9_]{1,63}$'),
  granted_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, permission)
);

-- Withdrawal confirmation queue (see header: no money moves yet).
CREATE TABLE payout_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  coins BIGINT NOT NULL CHECK (coins > 0),
  amount_idr BIGINT CHECK (amount_idr IS NULL OR amount_idr >= 0),
  method TEXT NOT NULL DEFAULT '' CHECK (char_length(method) <= 60),
  destination TEXT NOT NULL DEFAULT '' CHECK (char_length(destination) <= 200),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'paid', 'cancelled')),
  note TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 1000),
  reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_payout_requests_status ON payout_requests (status, created_at DESC);
CREATE INDEX idx_payout_requests_user ON payout_requests (user_id, created_at DESC);

-- Soft delete + moderation state.
ALTER TABLE users ADD COLUMN deleted_at TIMESTAMPTZ;
ALTER TABLE novels ADD COLUMN deleted_at TIMESTAMPTZ;
ALTER TABLE chapters
  ADD COLUMN deleted_at TIMESTAMPTZ,
  ADD COLUMN moderation_hidden_at TIMESTAMPTZ,
  ADD COLUMN moderation_was_published BOOLEAN;

-- Generic takedown state for content without its own flag:
-- audiobook (audiobook_projects), cover (novels.cover_url snapshot),
-- listing (marketplace_jobs / cover_jobs / audiobook_jobs),
-- profile (worker_profiles / voice_profiles / illustrator_profiles).
CREATE TABLE content_moderation (
  content_type TEXT NOT NULL CHECK (content_type IN
    ('audiobook', 'cover', 'listing', 'profile')),
  content_id TEXT NOT NULL CHECK (char_length(content_id) BETWEEN 1 AND 200),
  status TEXT NOT NULL DEFAULT 'taken_down'
    CHECK (status IN ('taken_down', 'deleted')),
  reason TEXT NOT NULL DEFAULT '' CHECK (char_length(reason) <= 1000),
  snapshot JSONB NOT NULL DEFAULT '{}',
  actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (content_type, content_id)
);
