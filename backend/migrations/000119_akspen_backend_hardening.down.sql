-- Down 000119: lepas kolom/tabel hardening. Pending email yang
-- belum terverifikasi hilang (email utama tidak berubah, jadi
-- tidak ada akun yang kehilangan alamatnya); flag wajib-ganti-
-- password hilang; registry unggahan hilang (file di disk tetap).
DROP INDEX IF EXISTS akspen_quiz_sessions_created_idx;
DROP TABLE IF EXISTS akspen_uploads;
ALTER TABLE email_verification_tokens
  DROP COLUMN IF EXISTS target_email;
DROP INDEX IF EXISTS users_pending_email_key;
ALTER TABLE users
  DROP COLUMN IF EXISTS pending_email,
  DROP COLUMN IF EXISTS pending_email_requested_at,
  DROP COLUMN IF EXISTS must_change_password;
