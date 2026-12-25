-- 000078: fansart/cosplay termonetisasi gift + blur 18+ (Rizieq
-- 2026-12-20). Post Komunitas bisa ditandai fansart/cosplay:
-- wajib gambar + lampiran novel asal (CHECK di bawah, bukan cuma
-- handler). is_adult = pembuat menandai konten dewasa: gambar
-- diblur di UI dan URL gambar tidak diekspos/dilayani ke viewer
-- tanpa gate dewasa menyala (author + staff dikecualikan).
-- fansart_author_share_percent: bagian penulis novel asal dari
-- gift fansart/cosplay, dynamic dari dashboard (default 20;
-- platform memakai platform_fee_percent, pembuat sisanya).
ALTER TABLE posts
  ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'post'
    CHECK (kind IN ('post', 'fansart', 'cosplay')),
  ADD COLUMN IF NOT EXISTS is_adult BOOLEAN NOT NULL DEFAULT false,
  DROP CONSTRAINT IF EXISTS posts_fanwork_needs_image_novel,
  ADD CONSTRAINT posts_fanwork_needs_image_novel CHECK (
    kind = 'post' OR (image_url IS NOT NULL AND novel_id IS NOT NULL));
CREATE INDEX IF NOT EXISTS idx_posts_novel_fanwork
  ON posts (novel_id, created_at DESC, id DESC)
  WHERE status = 'open' AND kind IN ('fansart', 'cosplay');
CREATE INDEX IF NOT EXISTS idx_posts_image_url
  ON posts (image_url) WHERE image_url IS NOT NULL;
ALTER TABLE platform_settings
  ADD COLUMN IF NOT EXISTS fansart_author_share_percent INT NOT NULL DEFAULT 20
    CHECK (fansart_author_share_percent BETWEEN 0 AND 70);
-- Gift fansart tercatat di ledger ref_type='post' (index ref
-- coin_ledger sudah ada sejak 000056).
-- Sinyal keamanan Komunitas/fansart masuk antrean anti-abuse
-- yang sama (bukti untuk admin, tidak auto-ban).
ALTER TABLE coin_abuse_flags DROP CONSTRAINT IF EXISTS coin_abuse_flags_reason_check;
ALTER TABLE coin_abuse_flags
  ADD CONSTRAINT coin_abuse_flags_reason_check CHECK (reason IN (
    'multi_account', 'velocity', 'impossible_reading', 'replay',
    'manual', 'device_sharing', 'identity_match', 'behavior',
    'network', 'referral_farming', 'scraper_bot', 'plagiarism',
    'like_manipulation', 'rating_manipulation', 'bot_activity',
    'coin_farming', 'account_cluster', 'reciprocal_reading',
    'community_spam_signal', 'fansart_gift_related_accounts'
  ));
