-- Cabut izin Studio Materi dari semua Admin biasa dan buang
-- indeks per-izin 000096. Super User/Admin Utama tidak
-- terpengaruh (aksesnya dari role/default set di backend).
DELETE FROM admin_permissions WHERE permission = 'can_write_materials';
DROP INDEX IF EXISTS admin_permissions_permission_idx;
COMMENT ON TABLE admin_permissions IS NULL;
