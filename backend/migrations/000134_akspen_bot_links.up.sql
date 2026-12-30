-- 000134: tautan akun member ke nomor WhatsApp untuk bot WA
-- (Rinara-MD). Satu nomor hanya menaut ke satu akun (PK phone,
-- format digit internasional hasil normalisasi server, mis.
-- 62812...); satu akun boleh menaut lebih dari satu nomor.
-- Member terhapus ikut menghapus tautannya; tidak ada data lain
-- yang menempel di tabel ini.
CREATE TABLE akspen_bot_links (
  phone     TEXT PRIMARY KEY CHECK (phone ~ '^[0-9]{9,15}$'),
  user_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  linked_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- FK cascade + cari tautan per member tanpa seq scan.
CREATE INDEX akspen_bot_links_user_idx
  ON akspen_bot_links (user_id);
