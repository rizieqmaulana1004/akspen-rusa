// Canonical site origin for SEO (sitemap, robots, canonical URLs,
// JSON-LD). NEXT_PUBLIC_SITE_URL menang bila diisi; produksi
// tanpa env jatuh ke domain resmi AKSPEN RUSA, BUKAN localhost
// (sitemap/canonical localhost merusak SEO). Dev tetap localhost.

function resolveSiteUrl(): string {
  const fromEnv = (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim().replace(/\/+$/, "");
  if (fromEnv) {
    try {
      const url = new URL(fromEnv);
      if (url.protocol === "http:" || url.protocol === "https:") return fromEnv;
    } catch {
      // Env rusak: jatuh ke bawaan di bawah, jangan emit URL cacat.
    }
  }
  return process.env.NODE_ENV === "production"
    ? "https://akspenrusa.my.id"
    : "http://localhost:3000";
}

export const SITE_URL = resolveSiteUrl();

export function siteUrl(path: string): string {
  // In the browser the current origin wins: share/JSON-LD links
  // must stay on the host the user is on.
  const base =
    typeof window !== "undefined" ? window.location.origin : SITE_URL;
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}
