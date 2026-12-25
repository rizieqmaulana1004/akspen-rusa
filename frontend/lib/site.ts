// Canonical site origin for SEO (sitemap, robots, canonical URLs,
// JSON-LD). Set NEXT_PUBLIC_SITE_URL in production (e.g.
// https://novelovia.example); the localhost fallback keeps local dev
// honest instead of emitting canonicals for a domain we do not own.

export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"
).replace(/\/$/, "");

export function siteUrl(path: string): string {
  // In the browser the current origin wins: share/JSON-LD links
  // must stay on the host the user is on, never the localhost
  // fallback when NEXT_PUBLIC_SITE_URL is unset on the tunnel.
  const base =
    typeof window !== "undefined" ? window.location.origin : SITE_URL;
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}
