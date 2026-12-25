// Public profile URL: domain.com/@username (Rizieq 2026-12-20).
// Falls back to the legacy /users/<id> route (which redirects to
// /@username) only when the payload carries no username.
export function profileHref(username: string | null | undefined, id?: string | null): string {
  const clean = (username ?? "").trim().replace(/^@+/, "");
  if (clean) return `/@${encodeURIComponent(clean)}`;
  return id ? `/users/${encodeURIComponent(id)}` : "#";
}
