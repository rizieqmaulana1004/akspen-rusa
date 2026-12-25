-- 000091_adaptations.up.sql — fondasi lisensi adaptasi (Rizieq
-- 2026-12-24, Jalur 1).
--
-- Konsep: penulis membuka izin adaptasi PER BUKU per kind
-- (audiobook/comic/fanfic/translation). Selama izin menyala siapa
-- pun (selain penulis bukunya sendiri) langsung boleh membuat
-- adaptasi; mematikan izin tidak menghentikan adaptasi lama.
-- Bagi hasil tiap penjualan bab adaptasi: penulis asli maks 20%
-- (translation maks 50%), platform 30%, pembuat adaptasi sisanya.
-- Pembuat boleh menawar persen penulis yang lebih kecil (termasuk
-- 0 = lisensi publik); penawaran harus disetujui (adaptation_offers)
-- sebelum adaptasi bisa terbit. Persen yang disepakati di-snapshot
-- ke adaptations.author_share_percent, jadi edit lisensi sesudahnya
-- tidak menulis ulang deal lama. Penulis asli boleh merekomendasikan
-- maks 1 adaptasi per kind per buku (partial unique index; fanfic
-- tidak ikut rekomendasi — ditegakkan API).
--
-- Editor TIDAK berubah: tetap kontrak kerja marketplace.
--
-- Backfill: adaptation_licenses kind='fanfic' dari fanfic_licenses
-- lama, share di-cap ke 20 (aturan baru). Adaptasi fanfic lama
-- (novels.fanfic_of_novel_id) TIDAK di-backfill ke adaptations:
-- novel fanfic itu sudah jadi representasi kanonisnya (katalog
-- menggabungkan keduanya), menggandakannya ke adaptations akan
-- menampilkan karya yang sama dua kali dan memecah entitlement
-- unlock. Deal fanfic lama tetap jalan lewat jalur fanfic existing.

CREATE TABLE adaptation_licenses (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  novel_id             UUID NOT NULL REFERENCES novels(id) ON DELETE CASCADE,
  kind                 TEXT NOT NULL
    CHECK (kind IN ('audiobook', 'comic', 'fanfic', 'translation')),
  enabled              BOOLEAN NOT NULL DEFAULT FALSE,
  author_share_percent INT NOT NULL DEFAULT 20
    CHECK (author_share_percent BETWEEN 0 AND 50),
  terms                TEXT NOT NULL DEFAULT ''
    CHECK (char_length(terms) <= 2000),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (novel_id, kind)
);

CREATE TABLE adaptations (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_novel_id      UUID NOT NULL REFERENCES novels(id) ON DELETE CASCADE,
  creator_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind                 TEXT NOT NULL
    CHECK (kind IN ('audiobook', 'comic', 'fanfic', 'translation')),
  title                TEXT NOT NULL
    CHECK (char_length(title) BETWEEN 1 AND 200),
  synopsis             TEXT NOT NULL DEFAULT ''
    CHECK (char_length(synopsis) <= 5000),
  cover_url            TEXT,
  language             TEXT NOT NULL DEFAULT 'id'
    CHECK (language ~ '^[a-z]{2,3}(-[a-z]{2})?$'),
  status               TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'published')),
  -- Snapshot persen penulis asli yang disepakati (cap per kind
  -- ditegakkan API: 20, translation 50; CHECK longgar 0..50 di sini
  -- supaya satu constraint menampung semua kind).
  author_share_percent INT NOT NULL DEFAULT 20
    CHECK (author_share_percent BETWEEN 0 AND 50),
  platform_percent     INT NOT NULL DEFAULT 30
    CHECK (platform_percent BETWEEN 0 AND 100),
  price_per_chapter    INT NOT NULL DEFAULT 0
    CHECK (price_per_chapter >= 0),
  is_recommended       BOOLEAN NOT NULL DEFAULT FALSE,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Rekomendasi penulis: maks 1 per (buku sumber, kind).
CREATE UNIQUE INDEX idx_adaptations_one_recommended
  ON adaptations (source_novel_id, kind)
  WHERE is_recommended;
CREATE INDEX idx_adaptations_source_kind
  ON adaptations (source_novel_id, kind, status, is_recommended DESC, created_at DESC);
CREATE INDEX idx_adaptations_creator
  ON adaptations (creator_id, created_at DESC);
CREATE INDEX idx_adaptations_catalog
  ON adaptations (kind, status, is_recommended DESC, created_at DESC);

CREATE TABLE adaptation_chapters (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  adaptation_id         UUID NOT NULL REFERENCES adaptations(id) ON DELETE CASCADE,
  number                INT NOT NULL CHECK (number >= 1),
  source_chapter_number INT
    CHECK (source_chapter_number IS NULL OR source_chapter_number >= 1),
  title                 TEXT NOT NULL DEFAULT ''
    CHECK (char_length(title) <= 200),
  body                  TEXT NOT NULL DEFAULT '',
  pages                 JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(pages) = 'array'),
  audio_url             TEXT,
  price_coins           INT NOT NULL DEFAULT 0
    CHECK (price_coins >= 0),
  is_published          BOOLEAN NOT NULL DEFAULT FALSE,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (adaptation_id, number)
);

CREATE TABLE adaptation_offers (
  id                             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_novel_id                UUID NOT NULL REFERENCES novels(id) ON DELETE CASCADE,
  adaptation_id                  UUID REFERENCES adaptations(id) ON DELETE CASCADE,
  creator_id                     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind                           TEXT NOT NULL
    CHECK (kind IN ('audiobook', 'comic', 'fanfic', 'translation')),
  proposed_author_share_percent  INT NOT NULL
    CHECK (proposed_author_share_percent BETWEEN 0 AND 50),
  counter_author_share_percent   INT
    CHECK (counter_author_share_percent IS NULL
           OR counter_author_share_percent BETWEEN 0 AND 50),
  agreed_author_share_percent    INT
    CHECK (agreed_author_share_percent IS NULL
           OR agreed_author_share_percent BETWEEN 0 AND 50),
  status                         TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'countered', 'accepted', 'rejected')),
  message                        TEXT NOT NULL DEFAULT ''
    CHECK (char_length(message) <= 2000),
  created_at                     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Satu negosiasi hidup per adaptasi (offer accept-mode pun tercatat
-- sebagai accepted, sama seperti fanfic_offers).
CREATE UNIQUE INDEX idx_adaptation_offers_one_per_adaptation
  ON adaptation_offers (adaptation_id)
  WHERE adaptation_id IS NOT NULL;
CREATE INDEX idx_adaptation_offers_source
  ON adaptation_offers (source_novel_id, status, created_at DESC);
CREATE INDEX idx_adaptation_offers_creator
  ON adaptation_offers (creator_id, status, created_at DESC);

CREATE TABLE adaptation_unlocks (
  user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  adaptation_chapter_id UUID NOT NULL
    REFERENCES adaptation_chapters(id) ON DELETE CASCADE,
  coins_paid          INT NOT NULL DEFAULT 0 CHECK (coins_paid >= 0),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, adaptation_chapter_id)
);

-- Backfill lisensi fanfic lama (share lama bisa sampai 80 di skema
-- 000014; aturan baru maks 20 untuk penawaran/list baru — deal
-- fanfic yang sudah accepted tidak berubah, snapshot-nya ada di
-- novels.fanfic_author_share_percent).
INSERT INTO adaptation_licenses
  (novel_id, kind, enabled, author_share_percent, terms, created_at, updated_at)
SELECT novel_id, 'fanfic', enabled,
       LEAST(author_share_percent, 20), terms, created_at, updated_at
  FROM fanfic_licenses
ON CONFLICT (novel_id, kind) DO NOTHING;
