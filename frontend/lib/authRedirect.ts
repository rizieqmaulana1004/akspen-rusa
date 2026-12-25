/* Where a fresh login/registration lands (Rizieq, 2026-12-18):
   ordinary accounts always go to Beranda ("/") — the ?next=
   return path is ignored, even when login started from a chapter
   gate. Staff accounts (admin/super_admin) are console-only and
   always go to /admin. */
export function postLoginDestination(
  role: string | undefined | null,
  _next: string,
): string {
  if (role === "admin" || role === "super_admin") return "/admin";
  return "/";
}
