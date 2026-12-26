-- Balikkan 000124: hapus izin bidang baru hasil backfill.
-- (Izin yang diberikan manual sesudah migrasi ikut terhapus;
-- down hanya untuk rollback segera.)
DELETE FROM admin_permissions
WHERE permission IN (
  'editor_cover_manage',
  'kamus_manage',
  'tools_manage',
  'dataset_manage',
  'announcements_manage'
);
