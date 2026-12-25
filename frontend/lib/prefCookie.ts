// Manual UI preferences (theme, language) shared across the root
// domain and studio.<domain> (Rizieq, 2026-12-20: home terang /
// studio gelap, home ID / studio EN). localStorage is per-origin,
// so the manual choice also lives in a domain-wide cookie on the
// parent domain — readable by the frontend (not httpOnly), read
// pre-paint by the init script in app/layout.tsx so crossing
// domains never flashes the wrong theme/language. Detection
// defaults are never written here; only an explicit manual pick.

/**
 * Cookie Domain attribute value for a hostname, or null for
 * host-only (IP literals, single-label hosts other than
 * localhost). studio.x / www.x share with x via ".x".
 */
export function prefCookieDomain(hostname: string): string | null {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (!host) return null;
  if (host === "localhost" || host.endsWith(".localhost")) {
    // Browsers reject Domain=.localhost but accept Domain=localhost,
    // which studio.localhost then shares with localhost.
    return "localhost";
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(":")) return null;
  const parent = host.replace(/^(studio|www)\./, "");
  if (!parent.includes(".")) return null;
  return `.${parent}`;
}

export function readPrefCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  for (const part of document.cookie.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

export function writePrefCookie(name: string, value: string): void {
  if (typeof document === "undefined") return;
  const domain = prefCookieDomain(window.location.hostname);
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie =
    `${name}=${encodeURIComponent(value)}; path=/; max-age=${60 * 60 * 24 * 365}` +
    `; SameSite=Lax${secure}${domain ? `; domain=${domain}` : ""}`;
}
