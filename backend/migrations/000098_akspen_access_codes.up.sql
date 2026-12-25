-- AKSPEN RUSA: registrasi wajib kode akses (undangan grup).
-- Admin membuat kode di /admin; satu kode bisa sekali pakai
-- (max_uses = 1), dibatasi jumlah pakai, tanpa batas
-- (max_uses NULL), kedaluwarsa, atau dinonaktifkan.
-- used_count hanya naik di dalam transaksi registrasi yang sama
-- dengan pembuatan akun + baris akspen_access_code_uses, jadi
-- kode tidak pernah terkonsumsi untuk akun yang gagal dibuat
-- dan batas pakai tidak bisa dilewati registrasi bersamaan
-- (baris kode dikunci FOR UPDATE saat konsumsi).
CREATE TABLE IF NOT EXISTS akspen_access_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  label text NOT NULL DEFAULT '',
  max_uses integer CHECK (max_uses IS NULL OR max_uses > 0),
  used_count integer NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  expires_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (max_uses IS NULL OR used_count <= max_uses)
);
CREATE INDEX IF NOT EXISTS akspen_access_codes_created_idx
  ON akspen_access_codes (created_at DESC);

-- Jejak siapa memakai kode apa (ditampilkan di daftar admin).
-- Menghapus kode menghapus jejaknya (CASCADE); menonaktifkan
-- kode adalah cara menutup kode tanpa menghilangkan riwayat.
CREATE TABLE IF NOT EXISTS akspen_access_code_uses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code_id uuid NOT NULL REFERENCES akspen_access_codes(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  used_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (code_id, user_id)
);
CREATE INDEX IF NOT EXISTS akspen_access_code_uses_code_idx
  ON akspen_access_code_uses (code_id, used_at DESC);
CREATE INDEX IF NOT EXISTS akspen_access_code_uses_user_idx
  ON akspen_access_code_uses (user_id);
