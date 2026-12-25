-- 000001_init.up.sql — Novelovia Fase 1 core schema (international platform).
-- users.password_hash is NULLABLE: seed authors have no login password.
-- Refresh tokens are stored only as SHA-256 hashes, grouped by family so
-- reuse of a rotated token can revoke the whole family.
-- Race-safe extension creation (concurrent first-boot / parallel tests):
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS citext WITH SCHEMA public;
EXCEPTION WHEN duplicate_object OR unique_violation THEN
  NULL;
END
$$;

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name TEXT NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 80),
  email CITEXT UNIQUE NOT NULL,
  password_hash TEXT,
  role TEXT NOT NULL DEFAULT 'reader' CHECK (role IN ('reader', 'author', 'admin')),
  preferred_language TEXT NOT NULL DEFAULT 'id' CHECK (preferred_language IN ('id', 'en')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE refresh_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  family_id UUID NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_refresh_tokens_family ON refresh_tokens (family_id);
CREATE INDEX idx_refresh_tokens_user ON refresh_tokens (user_id);

CREATE TABLE novels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  author_id UUID NOT NULL REFERENCES users(id),
  genre TEXT NOT NULL CHECK (genre IN (
    'romance', 'mystery', 'historical', 'contemporary', 'fantasy',
    'science-fiction', 'thriller', 'horror', 'comedy', 'drama'
  )),
  language TEXT NOT NULL DEFAULT 'id'
    CHECK (language ~ '^[a-z]{2,3}(-[a-z]{2})?$'),
  synopsis TEXT NOT NULL DEFAULT '' CHECK (char_length(synopsis) <= 5000),
  cover_url TEXT,
  status TEXT NOT NULL DEFAULT 'ongoing'
    CHECK (status IN ('ongoing', 'completed', 'hiatus')),
  reads_count BIGINT NOT NULL DEFAULT 0 CHECK (reads_count >= 0),
  rating_avg NUMERIC(3,2) NOT NULL DEFAULT 0 CHECK (rating_avg BETWEEN 0 AND 5),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_novels_genre_popular ON novels (genre, reads_count DESC);
CREATE INDEX idx_novels_language_popular ON novels (language, reads_count DESC);
CREATE INDEX idx_novels_updated ON novels (updated_at DESC);
CREATE INDEX idx_novels_author ON novels (author_id);

CREATE TABLE chapters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  novel_id UUID NOT NULL REFERENCES novels(id) ON DELETE CASCADE,
  number INT NOT NULL CHECK (number >= 1),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  body TEXT NOT NULL DEFAULT '',
  is_locked BOOLEAN NOT NULL DEFAULT FALSE,
  unlock_cost_coins INT NOT NULL DEFAULT 10 CHECK (unlock_cost_coins >= 0),
  is_published BOOLEAN NOT NULL DEFAULT FALSE,
  published_at TIMESTAMPTZ,
  word_count INT NOT NULL DEFAULT 0 CHECK (word_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (novel_id, number)
);
CREATE INDEX idx_chapters_novel_number ON chapters (novel_id, number);

CREATE TABLE library_entries (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  novel_id UUID NOT NULL REFERENCES novels(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, novel_id)
);

CREATE TABLE reading_progress (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chapter_id UUID NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  percent INT NOT NULL CHECK (percent BETWEEN 0 AND 100),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, chapter_id)
);
