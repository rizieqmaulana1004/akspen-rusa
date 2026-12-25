-- Lepas tipe materi dinamis 000099. Kolom theme lama tidak
-- pernah diubah migrasi ini, jadi materi kembali persis seperti
-- sebelum ada tipe (penugasan tipe ikut terbuang).
ALTER TABLE akspen_materials DROP COLUMN IF EXISTS type_id;
DROP TABLE IF EXISTS akspen_material_types;
