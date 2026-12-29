// frontend/lib/googleAuth.ts — Masuk/Daftar dengan Google
// (OAuth authorization-code lewat backend, 2026-12-29).
//
// Kontrak backend:
// - GET  /api/v1/auth/google/config   -> {enabled}
// - GET  /api/v1/auth/google/start?next=<path internal>
//        302 ke Google; callback backend mengembalikan browser
//        ke /auth/google?code=<kode sekali pakai>&next=...
//        (backend auto-create akun + username unik untuk
//        identitas Google baru), atau /login?google_error=
//        <kode> (gagal). Tidak ada jalur pending/complete.
// - POST /api/v1/auth/google/exchange {code} -> sesi (pola
//        login biasa: cookie httpOnly + profil tersimpan).
// - GET/PUT /api/v1/admin/akspen-google-config (Super User
//        saja, pola akspen-r2-config): Client ID tampil, Secret
//        write-only (kosong = pertahankan yang lama), plus
//        redirect_uri + authorized_origin yang harus disalin
//        persis ke Google Cloud Console.
//
// Modul ini murni (tanpa React/fetch) supaya kontraknya teruji
// node --test (lib/googleAuth.test.ts).

import { safeNextPath } from "./registerFlow.ts";

/** Endpoint konfigurasi Google OAuth panel admin (Super User). */
export const GOOGLE_ADMIN_CONFIG_PATH =
  "/api/v1/admin/akspen-google-config";

/** Path callback backend yang didaftarkan di Google Cloud. */
export const GOOGLE_CALLBACK_PATH = "/api/v1/auth/google/callback";

/** Respons GET /auth/google/config: tombol hanya tampil bila
 *  backend menyatakan enabled=true persis. Bentuk lain (endpoint
 *  lama 404, respons asing) = tombol sembunyi, bukan error. */
export function googleAuthEnabled(raw: unknown): boolean {
  if (!raw || typeof raw !== "object") return false;
  return (raw as Record<string, unknown>).enabled === true;
}

/** Tujuan klik tombol Google: start di backend dengan next
 *  internal yang sudah disaring (anti open-redirect). */
export function googleStartPath(next: string): string {
  return `/api/v1/auth/google/start?next=${encodeURIComponent(safeNextPath(next))}`;
}

/**
 * Pesan Indonesian untuk ?google_error= di halaman login.
 * Kode dari backend (google_auth.go): access_denied,
 * invalid_state, exchange_failed, email_exists,
 * account_suspended; kode exchange ikut dipetakan
 * supaya halaman /auth/google bisa meneruskannya ke login.
 * Kode asing/tidak dikenal = pesan generik, kode mentah tidak
 * pernah ditampilkan ke member.
 */
export function googleErrorMessage(code: string | null | undefined): string {
  switch ((code ?? "").trim()) {
    case "access_denied":
      return "Masuk dengan Google dibatalkan. Kamu bisa coba lagi, atau masuk dengan email dan kata sandi.";
    case "email_exists":
      return "Email Google itu sudah terdaftar di AKSPEN RUSA dengan kata sandi. Masuk memakai email dan kata sandi, ya.";
    case "account_suspended":
      return "Akun ini sedang ditangguhkan. Hubungi admin AKSPEN RUSA untuk bantuan.";
    case "google_not_configured":
      return "Masuk dengan Google belum aktif. Masuk dengan email dan kata sandi dulu, ya.";
    case "invalid_google_token":
    case "google_token_expired":
      return "Sesi masuk Google sudah kedaluwarsa. Tekan tombol Google sekali lagi untuk mengulang.";
    case "invalid_state":
    case "invalid_google_code":
    case "exchange_failed":
    default:
      return "Masuk dengan Google gagal. Coba lagi sebentar, atau masuk dengan email dan kata sandi.";
  }
}

// ---------------------------------------------------------------------------
// Konfigurasi panel admin (Super User)
// ---------------------------------------------------------------------------

export interface AkspenGoogleConfig {
  /** Tombol Google tampil untuk member (Client ID + Secret lengkap). */
  enabled: boolean;
  clientId: string;
  /** Secret sudah tersimpan di server; nilainya tidak pernah tampil. */
  secretConfigured: boolean;
  /** Redirect URI persis untuk Google Cloud; kosong = hitung lokal. */
  redirectUri: string;
  /** Authorized JavaScript origin; kosong = origin halaman ini. */
  authorizedOrigin: string;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function firstString(
  data: Record<string, unknown>,
  keys: string[],
): string {
  for (const key of keys) {
    const value = asString(data[key]);
    if (value) return value;
  }
  return "";
}

function firstBoolean(
  data: Record<string, unknown>,
  keys: string[],
): boolean | null {
  for (const key of keys) {
    if (typeof data[key] === "boolean") return data[key] as boolean;
  }
  return null;
}

/**
 * Respons GET/PUT config admin -> bentuk panel. Null bila
 * respons tidak membawa field config sama sekali (form tidak
 * boleh dibuka menimpa konfigurasi asli dengan kosong, pola
 * Konfigurasi AI/R2). Nama field alternatif diterima supaya
 * panel tetap jalan bila backend memilih nama lain yang wajar.
 */
export function normalizeAkspenGoogleConfig(
  raw: unknown,
): AkspenGoogleConfig | null {
  const root = asRecord(raw);
  const data =
    root.config && typeof root.config === "object"
      ? asRecord(root.config)
      : root;
  const known = [
    "enabled",
    "configured",
    "active",
    "client_id",
    "client_secret_configured",
    "secret_configured",
    "has_client_secret",
    "redirect_uri",
    "redirect_url",
    "authorized_origin",
    "authorized_javascript_origin",
    "javascript_origin",
    "origin",
  ];
  if (!known.some((key) => key in data)) return null;
  const clientId = asString(data.client_id);
  const secretConfigured =
    firstBoolean(data, [
      "client_secret_configured",
      "secret_configured",
      "has_client_secret",
      "client_secret_set",
    ]) ?? false;
  const enabled =
    firstBoolean(data, ["enabled", "configured", "active"]) ??
    Boolean(clientId && secretConfigured);
  return {
    enabled,
    clientId,
    secretConfigured,
    redirectUri: firstString(data, ["redirect_uri", "redirect_url"]),
    authorizedOrigin: firstString(data, [
      "authorized_origin",
      "authorized_javascript_origin",
      "javascript_origin",
      "origin",
    ]),
  };
}

export interface AkspenGoogleConfigInput {
  clientId: string;
  /** Write-only: kosong = pertahankan Secret lama. */
  clientSecret: string;
}

/** Body PUT persis kontrak backend. Secret kosong dikirim
 *  kosong (bukan dihilangkan) supaya maksud "pertahankan"
 *  eksplisit, sama seperti key R2. */
export function buildAkspenGoogleConfigPayload(
  input: AkspenGoogleConfigInput,
): Record<string, unknown> {
  return {
    client_id: input.clientId.trim(),
    client_secret: input.clientSecret.trim(),
  };
}

/** Validasi form sebelum PUT. Pesan Indonesian, null = boleh
 *  simpan. Secret baru boleh kosong (pertahankan lama); tapi
 *  konfigurasi pertama tanpa Secret tidak akan pernah aktif,
 *  jadi ditolak di sini dengan penjelasan, bukan diam-diam
 *  tersimpan setengah. */
export function validateAkspenGoogleConfigInput(
  input: AkspenGoogleConfigInput,
  secretConfigured: boolean,
): string | null {
  const clientId = input.clientId.trim();
  if (!clientId) {
    return "Client ID wajib diisi. Salin dari Google Cloud Console > Credentials.";
  }
  if (/\s/.test(clientId)) {
    return "Client ID tidak boleh mengandung spasi. Periksa lagi salinannya.";
  }
  if (/\s/.test(input.clientSecret.trim())) {
    return "Client Secret tidak boleh mengandung spasi. Periksa lagi salinannya.";
  }
  if (!secretConfigured && !input.clientSecret.trim()) {
    return "Client Secret wajib diisi untuk mengaktifkan Masuk dengan Google.";
  }
  return null;
}

/**
 * Redirect URI + origin yang ditampilkan panel untuk disalin
 * ke Google Cloud. Nilai dari backend menang; bila backend
 * tidak mengirimnya, dihitung dari alamat yang sedang dibuka:
 * redirect menempel ke origin API (same-origin di produksi,
 * localhost:8080 saat dev), origin JavaScript adalah origin
 * frontend itu sendiri.
 */
export function googleConsoleValues(input: {
  config: Pick<AkspenGoogleConfig, "redirectUri" | "authorizedOrigin"> | null;
  apiBaseUrl: string;
  pageOrigin: string;
}): { redirectUri: string; authorizedOrigin: string } {
  const apiBase = (input.apiBaseUrl || input.pageOrigin).replace(/\/+$/, "");
  return {
    redirectUri:
      input.config?.redirectUri || `${apiBase}${GOOGLE_CALLBACK_PATH}`,
    authorizedOrigin: input.config?.authorizedOrigin || input.pageOrigin,
  };
}
