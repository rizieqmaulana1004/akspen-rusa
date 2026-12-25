-- 000092_adaptation_audio.up.sql — Jalur 2: paket hemat audiobook +
-- langganan VO (di atas fondasi adaptasi jalur 1, 000091:
-- adaptations / adaptation_chapters / adaptation_unlocks).
--
-- Paket hemat: satu baris per adaptasi audiobook. Potongan persen
-- masing-masing pihak atas harga babnya sendiri — author_discount
-- memotong harga bab novel sumber (bagian penulis), creator_discount
-- memotong harga bab audio (bagian VO). Contoh: novel 1000 potong
-- 10% = 900, audio 2000 potong 50% = 1000, paket dibayar 1900.
-- Default 0/0 + enabled=false: tidak ada yang kehilangan pendapatan
-- sebelum kedua pihak mengatur potongannya sendiri.
--
-- Langganan VO ala Spotify: VO menentukan harga + durasi rencananya
-- (satu rencana aktif per akun VO), pembaca berlangganan ke AKUN VO
-- (bukan per buku), bagi hasil platform 30%, penulis asli sesuai
-- persen lisensi adaptasi audiobook di katalog VO (proporsional
-- bab terbit), VO sisanya (lihat adaptations_audio.go).
-- vo_subscriptions adalah riwayat pembelian: beli lagi saat masih
-- aktif = periode baru ditumpuk setelah expires_at berjalan.
-- idempotency_key menyimpan kunci pembelian dari client (nullable:
-- pembelian tanpa kunci tetap tercatat) supaya replay request yang
-- sama tidak menagih dua kali.

CREATE TABLE IF NOT EXISTS adaptation_bundles (
  adaptation_id UUID PRIMARY KEY
    REFERENCES adaptations(id) ON DELETE CASCADE,
  author_discount_percent INT NOT NULL DEFAULT 0
    CHECK (author_discount_percent BETWEEN 0 AND 100),
  creator_discount_percent INT NOT NULL DEFAULT 0
    CHECK (creator_discount_percent BETWEEN 0 AND 100),
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS vo_subscription_plans (
  vo_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  price_coins INT NOT NULL CHECK (price_coins >= 1),
  duration_days INT NOT NULL CHECK (duration_days BETWEEN 1 AND 3650),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS vo_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vo_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  price_coins INT NOT NULL CHECK (price_coins >= 1),
  starts_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL CHECK (expires_at > starts_at),
  idempotency_key TEXT CHECK (
    idempotency_key IS NULL
    OR char_length(idempotency_key) BETWEEN 1 AND 128),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (user_id <> vo_id)
);
-- Entitlement lookup (hasVOSubscription): aktif = starts_at <= now()
-- < expires_at untuk pasangan pembaca+VO ini.
CREATE INDEX IF NOT EXISTS idx_vo_subscriptions_user_vo
  ON vo_subscriptions (user_id, vo_id, expires_at DESC);
CREATE INDEX IF NOT EXISTS idx_vo_subscriptions_vo
  ON vo_subscriptions (vo_id, expires_at DESC);
-- Replay pembelian yang sama (kunci client) tidak boleh jadi baris
-- kedua; pembelian perpanjangan memakai kunci baru / tanpa kunci.
CREATE UNIQUE INDEX IF NOT EXISTS idx_vo_subscriptions_idempotency
  ON vo_subscriptions (user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
