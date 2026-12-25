-- AKSPEN RUSA: tipe materi dinamis (Kepenulisan, Bahasa, dst).
--
-- Sebelumnya materi hanya punya `theme` teks bebas (Sudut
-- Pandang, Dialog, Fondasi, ...). Kolom itu TIDAK diubah/dihapus
-- supaya data lama utuh: tipe adalah pengelompokan besar di
-- atasnya, disimpan sebagai FK nullable akspen_materials.type_id.
-- Materi boleh tanpa tipe (type_id NULL).
--
-- ON DELETE RESTRICT: tipe yang masih dipakai materi tidak bisa
-- dihapus dari jalur mana pun (handler admin menolak lebih dulu
-- dengan 409 material_type_in_use; FK ini pagar terakhirnya).
-- Pindahkan dulu materinya ke tipe lain, baru tipenya dihapus.
CREATE TABLE IF NOT EXISTS akspen_material_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL
    CHECK (btrim(name) <> '' AND char_length(name) <= 60),
  slug text NOT NULL
    CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) <= 60),
  sort_order int NOT NULL DEFAULT 0,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- Nama unik tanpa peduli huruf besar/kecil ("Bahasa" vs "bahasa"
-- adalah tipe yang sama), slug unik untuk filter ?type=<slug>.
CREATE UNIQUE INDEX IF NOT EXISTS akspen_material_types_name_key
  ON akspen_material_types (lower(name));
CREATE UNIQUE INDEX IF NOT EXISTS akspen_material_types_slug_key
  ON akspen_material_types (slug);
CREATE INDEX IF NOT EXISTS akspen_material_types_sort_idx
  ON akspen_material_types (sort_order, lower(name));

INSERT INTO akspen_material_types (name, slug, sort_order) VALUES
  ('Kepenulisan', 'kepenulisan', 10),
  ('Bahasa', 'bahasa', 20)
ON CONFLICT DO NOTHING;

ALTER TABLE akspen_materials
  ADD COLUMN IF NOT EXISTS type_id uuid
    REFERENCES akspen_material_types(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS akspen_materials_type_idx
  ON akspen_materials (type_id);

-- Backfill materi yang sudah ada: semuanya materi kepenulisan,
-- kecuali yang jelas bahasa (KBBI / tema "Bahasa"). Hanya baris
-- yang belum bertipe yang disentuh; admin bisa memindahkannya
-- kapan pun dari Studio Materi.
UPDATE akspen_materials m
   SET type_id = t.id
  FROM akspen_material_types t
 WHERE m.type_id IS NULL
   AND t.slug = CASE
         WHEN m.slug = 'kbbi' OR lower(btrim(m.theme)) = 'bahasa'
           THEN 'bahasa'
         ELSE 'kepenulisan'
       END;
