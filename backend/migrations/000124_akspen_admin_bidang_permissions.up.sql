-- AKSPEN RUSA 000124: izin admin per bidang (2026-12-27).
-- can_write_materials dulu membuka materi + kamus + tools +
-- dataset/kill switch sekaligus; bank_manage membuka pengajuan
-- + pengumuman + arsip. Sekarang bidangnya terpisah:
--   editor_cover_manage, kamus_manage, tools_manage,
--   dataset_manage, announcements_manage.
-- Admin biasa yang sudah punya izin lama di-backfill izin
-- bidang barunya supaya aksesnya tidak putus mendadak; Super
-- User tinggal mencabut per bidang dari panel Member.
-- Admin Utama (tanpa baris admin_permissions) tidak disentuh:
-- set default di kode sudah mencakup bidang baru.

INSERT INTO admin_permissions (user_id, permission, granted_by)
SELECT ap.user_id, baru.permission, ap.granted_by
FROM admin_permissions ap
CROSS JOIN (VALUES
  ('editor_cover_manage'),
  ('kamus_manage'),
  ('tools_manage'),
  ('dataset_manage')
) AS baru(permission)
WHERE ap.permission = 'can_write_materials'
ON CONFLICT (user_id, permission) DO NOTHING;

INSERT INTO admin_permissions (user_id, permission, granted_by)
SELECT user_id, 'announcements_manage', granted_by
FROM admin_permissions
WHERE permission = 'bank_manage'
ON CONFLICT (user_id, permission) DO NOTHING;
