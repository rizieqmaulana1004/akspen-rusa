-- AKSPEN RUSA: kode akses tersimpan sebagai hash, bukan plaintext.
-- Kode existing di-hash di tempat (SHA-256 domain-separated yang
-- sama dengan hashAccessCode di akspen_access_codes.go:
-- sha256('akspen-access-code:v1:' || KODE_TERNORMALISASI)) lalu
-- plaintext-nya di-NULL-kan, jadi kode yang sudah dibagikan ke
-- grup tetap bisa dipakai registrasi. code_hint = ekor kode
-- (4 karakter, 2 untuk kode pendek) untuk identifikasi admin;
-- daftar admin tidak bisa lagi menampilkan plaintext.
-- Deploy wajib bersama binary baru: binary lama mencari kolom
-- code yang sesudah migrasi ini NULL.
ALTER TABLE akspen_access_codes
  ADD COLUMN IF NOT EXISTS code_hash text,
  ADD COLUMN IF NOT EXISTS code_hint text NOT NULL DEFAULT '';

ALTER TABLE akspen_access_codes
  ALTER COLUMN code DROP NOT NULL;

UPDATE akspen_access_codes
   SET code_hash = COALESCE(code_hash,
         encode(sha256(convert_to(
           'akspen-access-code:v1:' || upper(btrim(code)), 'UTF8')),
           'hex')),
       code_hint = CASE
         WHEN code_hint <> '' THEN code_hint
         WHEN length(upper(btrim(code))) >= 12
           THEN right(upper(btrim(code)), 4)
         ELSE right(upper(btrim(code)), 2)
       END,
       code = NULL
 WHERE code IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS akspen_access_codes_code_hash_key
  ON akspen_access_codes (code_hash)
  WHERE code_hash IS NOT NULL;

ALTER TABLE akspen_access_codes
  ADD CONSTRAINT akspen_access_codes_hash_format
    CHECK (code_hash IS NULL OR code_hash ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT akspen_access_codes_code_or_hash
    CHECK (code IS NOT NULL OR code_hash IS NOT NULL);

-- Audit log lama menulis plaintext kode di details; scrub jadi
-- hint saja supaya plaintext tidak tertinggal at-rest.
UPDATE admin_audit_log
   SET details = (details - 'code') || jsonb_build_object(
         'code_hint',
         CASE WHEN length(details ->> 'code') >= 12
              THEN right(details ->> 'code', 4)
              ELSE right(details ->> 'code', 2) END)
 WHERE action LIKE 'access_code.%'
   AND details ? 'code';
