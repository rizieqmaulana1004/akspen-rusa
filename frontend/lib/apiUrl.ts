// Basis URL API AKSPEN: same-origin /api di host publik,
// localhost:8080 saat dev lokal. Dipisah dari lib/api.ts supaya
// modul ringan (KBBI lokal) bisa diimpor tanpa menarik seluruh
// klien API.
export function resolveApiUrl(): string {
  const env = (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/$/, "");
  if (typeof window !== "undefined") {
    const host = window.location.hostname.toLowerCase();
    const local = host === "localhost" || host.endsWith(".localhost");
    if (!local) {
      if (!env || /\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(env)) {
        return "";
      }
      return env;
    }
  }
  return env || "http://localhost:8080";
}

export const API_URL = resolveApiUrl();
