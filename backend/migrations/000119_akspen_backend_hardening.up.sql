-- AKSPEN RUSA backend hardening (Area A):
-- 1. Ganti email tidak langsung berlaku: alamat baru disimpan di
--    pending_email dan hanya menjadi email utama setelah token
--    verifikasi yang dikirim ke alamat baru itu dipakai. Token
--    verifikasi membawa target_email supaya token lama (untuk
--    email utama) tidak bisa mengesahkan pending_email, dan
--    sebaliknya.
-- 2. Akun buatan admin wajib ganti password saat login pertama
--    (must_change_password): password awal diketahui admin yang
--    membuatkan, jadi tidak boleh jadi password permanen.
-- 3. Registry unggahan gambar (akspen_uploads): pemilik + ukuran
--    tiap file hasil saveImageUpload, untuk kuota total per user
--    / global dan cleanup file yatim yang tidak dirujuk lagi.
--    File lama sebelum migrasi ini tidak terdaftar; kuota hanya
--    menghitung yang terdaftar, cleanup hanya menyentuh yang
--    terdaftar (tidak pernah menebak kepemilikan file lama).
-- 4. Indeks created_at sesi quiz untuk cleanup sesi kedaluwarsa.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS pending_email CITEXT,
  ADD COLUMN IF NOT EXISTS pending_email_requested_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT false;

-- Satu alamat pending hanya boleh diminta satu akun pada satu
-- waktu (citext: tidak peka huruf besar/kecil, sama seperti email).
CREATE UNIQUE INDEX IF NOT EXISTS users_pending_email_key
  ON users (pending_email)
  WHERE pending_email IS NOT NULL;

ALTER TABLE email_verification_tokens
  ADD COLUMN IF NOT EXISTS target_email CITEXT;

CREATE TABLE IF NOT EXISTS akspen_uploads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  subdir TEXT NOT NULL CHECK (subdir ~ '^[a-z][a-z0-9_-]*$'),
  name TEXT NOT NULL CHECK (name ~ '^[a-f0-9]{32}\.(jpg|png|webp)$'),
  path TEXT NOT NULL UNIQUE,
  bytes BIGINT NOT NULL CHECK (bytes >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS akspen_uploads_user_idx
  ON akspen_uploads (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS akspen_uploads_created_idx
  ON akspen_uploads (created_at);

CREATE INDEX IF NOT EXISTS akspen_quiz_sessions_created_idx
  ON akspen_quiz_sessions (created_at);
