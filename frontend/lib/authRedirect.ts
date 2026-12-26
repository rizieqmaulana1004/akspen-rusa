/* Where a fresh login/registration lands: Beranda ("/") for
   everyone — staff included (AKSPEN RUSA, Rizieq 2026-12-25:
   admin/super_admin are members like everyone else; /admin is a
   menu entry, not a forced landing). The ?next= return path is
   ignored, even when login started from a chapter gate.
   Pengecualian: akun buatan admin (must_change_password) wajib
   ganti kata sandi awal dulu, jadi mendarat di form kata sandi
   Pengaturan; gerbang frontend menahan permukaan lain. */
export function postLoginDestination(
  _role: string | undefined | null,
  _next: string,
  mustChangePassword?: boolean,
): string {
  return mustChangePassword ? "/pengaturan#kata-sandi" : "/";
}
