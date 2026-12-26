-- Down 000125: buat ulang tabel kode akses KOSONG dalam bentuk
-- terakhirnya (000098 + hash/hint 000118) supaya rollback ke
-- binary lama tidak pecah skema. Data kode lama dan baris izin
-- manage_access_codes TIDAK kembali: admin harus membuat kode
-- baru dan memberi ulang izinnya bila memang rollback penuh.
CREATE TABLE IF NOT EXISTS akspen_access_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE,
  code_hash text,
  code_hint text NOT NULL DEFAULT '',
  label text NOT NULL DEFAULT '',
  max_uses integer CHECK (max_uses IS NULL OR max_uses > 0),
  used_count integer NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  expires_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (max_uses IS NULL OR used_count <= max_uses),
  CONSTRAINT akspen_access_codes_hash_format
    CHECK (code_hash IS NULL OR code_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT akspen_access_codes_code_or_hash
    CHECK (code IS NOT NULL OR code_hash IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS akspen_access_codes_created_idx
  ON akspen_access_codes (created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS akspen_access_codes_code_hash_key
  ON akspen_access_codes (code_hash)
  WHERE code_hash IS NOT NULL;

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
