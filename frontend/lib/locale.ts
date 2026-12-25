// Satu bahasa saja: Indonesia (Rizieq, 2026-12-25 "gausah
// pake bahasa, cuma bahasa indo aja"). URL tidak lagi memakai
// prefix bahasa: /jelajahi, /novel/<uuid>, studio.domain.com/writer.
// URL lama /id/... dan /en/... di-redirect middleware ke path
// yang sama tanpa prefix (query utuh).
//
// File ini sekarang shim kompatibilitas: banyak pemakai lama
// (termasuk jalur creator/studioHost yang tidak disentuh batch
// ini) masih memanggil withLocale/localizeHref/stripLocalePrefix
// dengan argumen bahasa. Semua fungsi itu sekarang mengembalikan
// path TANPA prefix (prefix lama /id /en dibuang), dan locale
// selalu "id", jadi tidak ada link internal yang bisa
// menghasilkan /id atau /en lagi.

/** Bahasa UI yang didukung: Indonesia saja. */
export const LOCALES = ["id"] as const;

/**
 * Tipe dipertahankan "id" | "en" demi kompatibilitas pemakai
 * lama (creatorHref di jalur creator menerima argumen bahasa);
 * nilai runtime-nya selalu "id" dan LOCALES hanya ["id"].
 */
export type Locale = "id" | "en";

export const DEFAULT_LOCALE: Locale = "id";

/**
 * Cookie bahasa lama. Tidak ditulis lagi; konstanta dipertahankan
 * agar pemakai lama tetap compile. Pilihan bahasa tersimpan
 * pengguna lama diabaikan: UI selalu Indonesia.
 */
export const LANG_COOKIE = "novelovia_ui_language";

/**
 * Penanda internal middleware: rewrite target sudah ter-resolve,
 * jangan proses ulang (mencegah loop redirect studio host).
 * Nilainya selalu "id".
 */
export const LOCALE_HEADER = "x-novelovia-locale";

export function isLocale(value: string | null | undefined): value is Locale {
  return value === "id";
}

/** Bahasa pilihan selalu Indonesia, apa pun cookie/header lama. */
export function preferredLocale(
  _cookieValue?: string | null | undefined,
  _acceptLanguage?: string | null | undefined,
): Locale {
  return "id";
}

export interface LocalePrefix {
  locale: Locale;
  /** Path setelah prefix lama, selalu diawali "/". */
  rest: string;
}

// Prefix lama yang masih dikenali hanya untuk dibuang/di-redirect:
// /id/... dan /en/... persis seperti URL yang pernah terbit.
const LEGACY_PREFIX_RE = /^\/(?:id|en)(\/.*)?$/;

/** "/en/novel/<id>" -> { locale: "id", rest: "/novel/<id>" }. */
export function parseLocalePrefix(pathname: string): LocalePrefix | null {
  const match = pathname.match(LEGACY_PREFIX_RE);
  if (!match) return null;
  return { locale: "id", rest: match[1] || "/" };
}

/** Path tanpa prefix lama ("/en" -> "/", tanpa prefix apa adanya). */
export function stripLocalePrefix(pathname: string): string {
  return parseLocalePrefix(pathname)?.rest ?? pathname;
}

/** "id" bila path membawa prefix lama, null bila tidak. */
export function localeOfPath(pathname: string): Locale | null {
  return parseLocalePrefix(pathname)?.locale ?? null;
}

/**
 * Ejaan prefix lama yang tidak kanonis (/ID/..., /en-US/...,
 * /id-ID/...) dikenali agar middleware me-redirect-nya ke path
 * tanpa prefix, sama seperti /id/... dan /en/.... Segment dua
 * huruf lain bukan lagi slot bahasa: itu path biasa (404 normal
 * bila tidak ada route-nya), jadi verdict-nya null.
 */
export function localeSegmentVerdict(
  pathname: string,
): { kind: "canonicalize"; locale: Locale; rest: string } | null {
  const match = pathname.match(/^\/([A-Za-z]{2})(?:-([A-Za-z]{2}))?(\/.*)?$/);
  if (!match) return null;
  const primary = match[1].toLowerCase();
  if (primary !== "id" && primary !== "en") return null;
  // Ejaan persis /id/... atau /en/... adalah urusan
  // parseLocalePrefix, bukan canonicalize.
  if (pathname === `/${primary}` || pathname.startsWith(`/${primary}/`)) {
    return null;
  }
  return { kind: "canonicalize", locale: "id", rest: match[3] || "/" };
}

/** Path yang tidak pernah membawa prefix (API, aset, ikon, dll). */
export function isLocaleExemptPath(pathname: string): boolean {
  if (
    pathname === "/api" ||
    pathname.startsWith("/api/") ||
    pathname.startsWith("/_next/") ||
    pathname === "/uploads" ||
    pathname.startsWith("/uploads/") ||
    pathname.startsWith("/seed-covers/") ||
    pathname.startsWith("/pwa-icon/") ||
    pathname === "/404" ||
    // Service-worker offline shell: cached under this exact URL,
    // a redirect here would break cache.addAll.
    pathname === "/offline" ||
    pathname === "/favicon.ico" ||
    pathname === "/manifest.webmanifest" ||
    pathname === "/sitemap.xml" ||
    pathname === "/robots.txt" ||
    pathname === "/opengraph-image" ||
    pathname === "/apple-icon" ||
    pathname.endsWith("/opengraph-image")
  ) {
    return true;
  }
  // Any file-like last segment (icon.svg, cover.png, ...).
  const last = pathname.split("/").filter(Boolean).pop() ?? "";
  return last.includes(".");
}

/**
 * Dulu menambah prefix bahasa; sekarang mengembalikan path tanpa
 * prefix (prefix lama dibuang). Argumen bahasa diabaikan.
 * "/novel/<id>" -> "/novel/<id>", "/en/novel/<id>" -> "/novel/<id>",
 * "/" -> "/".
 */
export function withLocale(pathname: string, _locale?: Locale | string): string {
  return stripLocalePrefix(pathname);
}

/** Sama seperti withLocale: tidak ada bahasa lain untuk ditukar. */
export function swapLocale(pathname: string, _locale?: Locale | string): string {
  return stripLocalePrefix(pathname);
}

/**
 * Bersihkan href internal dari prefix lama. URL eksternal,
 * protocol-relative, mailto:/tel:, dan "#hash" / "?query" polos
 * lewat apa adanya. Query dan hash dipertahankan. Ini pembungkus
 * href dari backend (notifikasi, referral) yang mungkin masih
 * membawa /id atau /en.
 */
export function localizeHref(href: string, _locale?: Locale | string): string {
  if (!href.startsWith("/") || href.startsWith("//")) return href;
  const match = href.match(/^([^?#]*)(.*)$/);
  if (!match) return href;
  return `${stripLocalePrefix(match[1])}${match[2]}`;
}

/**
 * hreflang alternates: tidak ada lagi (satu bahasa). Dikembalikan
 * kosong agar pemakai lama tidak menghasilkan alternate bahasa.
 */
export function localeAlternates(_pathname: string): Record<string, string> {
  return {};
}
