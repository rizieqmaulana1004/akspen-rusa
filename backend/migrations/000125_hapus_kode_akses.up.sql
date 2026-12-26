-- AKSPEN RUSA 000125: Kode Akses registrasi dihapus total.
-- Registrasi email (dan jalur Google) terbuka tanpa kode
-- undangan; anti-spam tetap dari rate limit route registrasi.
-- Tabel kode + jejak pemakaiannya dibuang, dan baris izin
-- manage_access_codes dibersihkan bila tabel izinnya ada
-- (skema lama/parsial tanpa admin_permissions tidak gagal).
-- Deploy wajib bersama binary baru: binary lama masih mencari
-- tabel ini saat registrasi dan panel admin.
DROP TABLE IF EXISTS akspen_access_code_uses;
DROP TABLE IF EXISTS akspen_access_codes;

DO $$
BEGIN
  IF to_regclass('admin_permissions') IS NOT NULL THEN
    DELETE FROM admin_permissions
     WHERE permission = 'manage_access_codes';
  END IF;
END $$;
