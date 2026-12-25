-- AKSPEN RUSA: izin can_write_materials (Studio Materi).
--
-- Izinnya disimpan sebagai baris admin_permissions
-- 'can_write_materials' (sistem izin per-admin 000047), bukan
-- kolom baru di users supaya tidak ada dua sumber kebenaran:
--   Super User (super_admin)                    -> selalu boleh
--   Admin Utama (admin tanpa custom grant set)  -> selalu boleh
--     (can_write_materials masuk default employee set di backend)
--   Admin biasa (admin dengan custom grant set) -> hanya bila
--     diberi baris izin ini oleh Super User/Admin Utama
-- Admin biasa yang sudah ada TIDAK otomatis diberi izin di sini:
-- akses materi diberikan eksplisit lewat toggle di /admin.
--
-- Indeks per-izin mendukung daftar akses Studio Materi
-- (GET /admin/akspen-materials/access) tanpa scan penuh.
CREATE INDEX IF NOT EXISTS admin_permissions_permission_idx
  ON admin_permissions (permission);

COMMENT ON TABLE admin_permissions IS
  'Granular per-admin grants. No rows = default employee set (Admin Utama). can_write_materials gates Studio Materi (AKSPEN RUSA): Admin biasa needs this row, Super User/Admin Utama always pass.';
