-- 000080: deteksi akun tuyul/multi-akun satu perangkat dengan
-- pembeda wifi bersama (Rizieq 2026-12-20).
--
-- device_id = ID acak persisten per browser (localStorage),
-- dikirim sebagai header dan disimpan HANYA sebagai hash sinyal
-- (seperti fingerprint kasar 'device', tapi unik per browser —
-- fingerprint kasar bisa tabrakan antar HP sejenis). IP sama
-- saja BUKAN bukti nuyul: kos/kantor/keluarga berbagi IP.
-- Skor naik hanya bila perangkat sama + perilaku terkoordinasi.
-- Hasil deteksi = flag antrean anti-abuse; admin memutuskan,
-- tidak ada auto-ban.

ALTER TABLE user_signals DROP CONSTRAINT IF EXISTS user_signals_signal_type_check;
ALTER TABLE user_signals
  ADD CONSTRAINT user_signals_signal_type_check CHECK (signal_type IN (
    'ip', 'user_agent', 'device', 'device_id', 'payout_destination',
    'payment_account', 'pen_name', 'ip_ua', 'email_alias',
    'devtools', 'copy_attempt', 'context_menu'
  ));

-- Jejak login/register per perangkat (hash saja, tanpa nilai
-- mentah): pola pergantian akun di perangkat yang sama dan
-- kecepatan pergantiannya adalah sinyal tuyul terkuat.
-- Retensi dibersihkan pemindaian anti-abuse (90 hari).
CREATE TABLE IF NOT EXISTS auth_device_events (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('login', 'register', 'google')),
  device_id_hash TEXT NOT NULL DEFAULT '',
  fingerprint_hash TEXT NOT NULL DEFAULT '',
  ip_hash TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_auth_device_events_device
  ON auth_device_events (device_id_hash, created_at DESC)
  WHERE device_id_hash <> '';
CREATE INDEX IF NOT EXISTS idx_auth_device_events_ip
  ON auth_device_events (ip_hash, created_at DESC)
  WHERE ip_hash <> '';
CREATE INDEX IF NOT EXISTS idx_auth_device_events_user
  ON auth_device_events (user_id, created_at DESC);

-- Keputusan admin atas klaster: wifi bersama/aman yang sudah
-- ditandai tidak ditandai ulang selama anggota klasternya sama
-- (akun baru yang bergabung membuka lagi penilaian).
CREATE TABLE IF NOT EXISTS abuse_cluster_reviews (
  cluster_key TEXT PRIMARY KEY,
  verdict TEXT NOT NULL CHECK (verdict IN ('shared_wifi', 'safe')),
  account_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  note TEXT NOT NULL DEFAULT '',
  reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Klaim campaign dari klaster berisiko tinggi ditahan
-- pending_review (koin belum cair, tidak hangus) sampai admin
-- melepas/menolak dari dashboard. Baris lama = paid.
ALTER TABLE coin_event_claims
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'paid'
    CHECK (status IN ('paid', 'pending_review', 'rejected')),
  ADD COLUMN IF NOT EXISTS hold_evidence JSONB,
  ADD COLUMN IF NOT EXISTS reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_coin_event_claims_pending
  ON coin_event_claims (claimed_at DESC)
  WHERE status = 'pending_review';

-- Bertingkat (keputusan Rizieq 2026-12-20, khusus nuyul):
-- risiko sedang = klaim ditahan review; risiko sangat tinggi +
-- perangkat sama + perilaku terkoordinasi = suspend otomatis
-- akun tuyul (akun tertua dikecualikan), sesi dicabut, saldo
-- earned dibekukan. Wifi bersama beda perangkat tidak pernah
-- kena auto-suspend. Pengguna bisa banding; admin bisa
-- membatalkan + menandai wifi bersama.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS earned_frozen_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS auto_suspended_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS suspension_appeals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message TEXT NOT NULL CHECK (char_length(message) BETWEEN 10 AND 2000),
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'accepted', 'rejected')),
  conversation_id UUID REFERENCES chat_conversations(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_suspension_appeals_open
  ON suspension_appeals (created_at DESC) WHERE status = 'open';
