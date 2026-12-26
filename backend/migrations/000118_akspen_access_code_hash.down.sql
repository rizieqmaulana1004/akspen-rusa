-- Down 000118: plaintext kode TIDAK bisa dipulihkan dari hash.
-- Kolom hash/hint dilepas dan kolom code tetap nullable; baris
-- yang sudah ter-hash kehilangan kodenya (admin harus membuat
-- kode baru). Audit log yang sudah di-scrub juga tidak kembali.
ALTER TABLE akspen_access_codes
  DROP CONSTRAINT IF EXISTS akspen_access_codes_hash_format,
  DROP CONSTRAINT IF EXISTS akspen_access_codes_code_or_hash;
DROP INDEX IF EXISTS akspen_access_codes_code_hash_key;
ALTER TABLE akspen_access_codes
  DROP COLUMN IF EXISTS code_hash,
  DROP COLUMN IF EXISTS code_hint;
