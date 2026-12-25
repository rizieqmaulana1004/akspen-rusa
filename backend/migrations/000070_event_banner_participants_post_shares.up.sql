-- 000070: halaman Event ala kartu + hitungan bagikan Komunitas
-- (Maulana, 2026-12-17).
--
-- Event admin sekarang punya banner (upload admin, pola yang sama
-- dengan banner hero: hanya path upload sendiri /uploads/banners/
-- yang diterima, ditegakkan handler + CHECK ini) dan peserta:
-- user menekan "Bergabung", satu baris per (event, user) sehingga
-- join berulang idempoten. Klaim hadiah tetap jalur lama
-- (coin_event_claims), peserta murni keikutsertaan.
--
-- Postingan Komunitas dapat share_count: berapa kali tombol
-- bagikan ditekan (POST /posts/{id}/share). Angka nyata dari
-- server, bukan hitungan klien.
ALTER TABLE coin_events
  ADD COLUMN banner_url TEXT NOT NULL DEFAULT ''
    CHECK (banner_url = ''
           OR banner_url ~ '^/uploads/banners/[a-f0-9]{32}\.(jpg|png|webp)$');

CREATE TABLE coin_event_participants (
  event_id  UUID NOT NULL REFERENCES coin_events(id) ON DELETE CASCADE,
  user_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (event_id, user_id)
);
CREATE INDEX idx_coin_event_participants_user
  ON coin_event_participants (user_id, joined_at DESC);

ALTER TABLE posts
  ADD COLUMN share_count BIGINT NOT NULL DEFAULT 0
    CHECK (share_count >= 0);
