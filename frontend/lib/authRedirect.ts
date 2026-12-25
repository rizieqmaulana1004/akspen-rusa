/* Where a fresh login/registration lands: Beranda ("/") for
   everyone — staff included (AKSPEN RUSA, Rizieq 2026-12-25:
   admin/super_admin are members like everyone else; /admin is a
   menu entry, not a forced landing). The ?next= return path is
   ignored, even when login started from a chapter gate. */
export function postLoginDestination(
  _role: string | undefined | null,
  _next: string,
): string {
  return "/";
}
