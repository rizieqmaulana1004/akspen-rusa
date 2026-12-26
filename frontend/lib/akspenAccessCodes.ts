// Kode akses pendaftaran AKSPEN RUSA: calon member hanya bisa
// membuat akun dengan kode dari admin grup WhatsApp. Admin
// membuat/menonaktifkan/menghapus kode di Panel Admin (/admin,
// section Kode Akses); kode dikirim sebagai access_code ke
// POST /api/v1/auth/register (lib/api.ts).
//
// Kontrak backend (000118): plaintext kode hanya tampil SEKALI
// di respons POST create; daftar/PATCH mengirim code termasker
// ("••••" + code_hint) karena server hanya menyimpan hash.
// Normalisasi di sini memisahkan keduanya secara eksplisit
// (plaintextCode vs maskedCode/codeHint) supaya UI tidak pernah
// menyalin/menampilkan masker seolah kode asli. Bentuk respons
// tetap dibaca fleksibel ({items}/{codes}/{data}/array polos,
// {item}/{code:{...}}/objek polos). File ini murni (tanpa fetch)
// supaya normalisasinya bisa diuji node --test; panggilan API-nya
// di lib/akspenAccessCodesApi.ts.

export interface AkspenAccessCodeUse {
  /** ID user bila server mengirimnya; "" bila tidak. */
  userId: string;
  /** Nama tampil pemakai; fallback username/email/"Member". */
  name: string;
  username: string;
  email: string;
  /** ISO waktu kode dipakai; "" bila server tidak mengirim. */
  usedAt: string;
}

export interface AkspenAccessCode {
  id: string;
  /** Plaintext HANYA dari respons POST create; "" untuk
   *  daftar/PATCH (server tidak bisa menampilkannya lagi).
   *  UI menyimpan plaintext sesi ini terpisah per id. */
  plaintextCode: string;
  /** Bentuk termasker untuk identifikasi, mis. "••••WXYZ".
   *  Bukan kode asli: jangan disalin/dibagikan. */
  maskedCode: string;
  /** Ekor kode dari server (code_hint) untuk identifikasi. */
  codeHint: string;
  label: string;
  /** Batas total pemakaian; null = tanpa batas. 1 = sekali pakai. */
  maxUses: number | null;
  usedCount: number;
  isActive: boolean;
  /** ISO kedaluwarsa; null = tidak kedaluwarsa. */
  expiresAt: string | null;
  createdAt: string;
  createdByName: string;
  /** Siapa saja yang sudah memakai kode ini (bila server kirim). */
  uses: AkspenAccessCodeUse[];
}

export interface AkspenAccessCodeInput {
  /** Kode khusus pilihan admin; kosong/absen = dibuatkan acak.
   *  Kode baru wajib 8-64 karakter (server menolak di bawah 8). */
  code?: string;
  label: string;
  /** 1 = sekali pakai, null = tanpa batas. */
  maxUses: number | null;
  /** ISO kedaluwarsa, null = tidak kedaluwarsa. */
  expiresAt: string | null;
}

type Raw = Record<string, unknown>;

function isRecord(value: unknown): value is Raw {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pick(raw: Raw, ...keys: string[]): unknown {
  for (const key of keys) {
    if (raw[key] !== undefined && raw[key] !== null) return raw[key];
  }
  return undefined;
}

function str(raw: Raw, ...keys: string[]): string {
  const value = pick(raw, ...keys);
  return typeof value === "string" ? value : "";
}

function numOrNull(raw: Raw, ...keys: string[]): number | null {
  const value = pick(raw, ...keys);
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function boolOr(raw: Raw, fallback: boolean, ...keys: string[]): boolean {
  const value = pick(raw, ...keys);
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const lowered = value.toLowerCase();
    if (["active", "aktif", "enabled", "true", "1"].includes(lowered)) {
      return true;
    }
    if (
      ["inactive", "nonaktif", "disabled", "false", "0", "revoked"].includes(
        lowered,
      )
    ) {
      return false;
    }
  }
  return fallback;
}

function normalizeUse(raw: unknown): AkspenAccessCodeUse | null {
  if (!isRecord(raw)) return null;
  // Pemakai boleh bersarang di {user:{...}} atau datar.
  const user = isRecord(raw.user) ? raw.user : raw;
  const username = str(user, "username");
  const email = str(user, "email");
  const name =
    str(user, "display_name", "full_name", "name") ||
    (username ? `@${username}` : "") ||
    email ||
    "Member";
  return {
    userId: str(user, "id", "user_id") || str(raw, "user_id"),
    name,
    username,
    email,
    usedAt: str(raw, "used_at", "redeemed_at", "created_at"),
  };
}

/** Satu kode dari bentuk mentah apa pun; null bila tidak terbaca. */
export function normalizeAkspenAccessCode(
  raw: unknown,
): AkspenAccessCode | null {
  if (!isRecord(raw)) return null;
  const rawCode = str(raw, "code", "access_code", "token");
  const id = str(raw, "id", "access_code_id") || rawCode;
  if (!id && !rawCode) return null;
  // Masker server selalu diawali bullet; plaintext kode hanya
  // [A-Z0-9_-] jadi tidak pernah tertukar.
  const termasker = rawCode.startsWith("\u2022");
  const plaintextCode = termasker ? "" : rawCode;
  const hintDariServer = str(raw, "code_hint", "codeHint", "hint");
  const codeHint =
    hintDariServer ||
    (termasker
      ? rawCode.replace(/^\u2022+/, "")
      : plaintextCode
        ? plaintextCode.slice(plaintextCode.length < 12 ? -2 : -4)
        : "");
  const maskedCode = termasker
    ? rawCode
    : codeHint
      ? `\u2022\u2022\u2022\u2022${codeHint}`
      : "\u2022\u2022\u2022\u2022";
  // max_uses 0/null/absen = tanpa batas (konvensi umum API ini).
  const maxUsesRaw = numOrNull(
    raw,
    "max_uses",
    "maxUses",
    "use_limit",
    "usage_limit",
    "quota",
    "limit",
  );
  const usesRaw = pick(raw, "uses", "used_by", "users", "redemptions", "usages");
  const uses = Array.isArray(usesRaw)
    ? usesRaw
        .map(normalizeUse)
        .filter((use): use is AkspenAccessCodeUse => use !== null)
    : [];
  const usedCount =
    numOrNull(
      raw,
      "used_count",
      "usedCount",
      "uses_count",
      "usage_count",
      "redemption_count",
      "times_used",
    ) ?? uses.length;
  const expiresAt = str(raw, "expires_at", "expiresAt", "expiry_at", "valid_until");
  const createdBy = isRecord(raw.created_by) ? raw.created_by : null;
  return {
    id,
    plaintextCode,
    maskedCode,
    codeHint,
    label: str(raw, "label", "name", "note", "description"),
    maxUses: maxUsesRaw !== null && maxUsesRaw > 0 ? maxUsesRaw : null,
    usedCount,
    isActive: boolOr(raw, true, "is_active", "active", "enabled", "status"),
    expiresAt: expiresAt || null,
    createdAt: str(raw, "created_at", "createdAt"),
    createdByName: createdBy
      ? str(createdBy, "display_name", "full_name", "name", "username")
      : str(raw, "created_by_name"),
    uses,
  };
}

/** Daftar kode dari {items}/{codes}/{data}/array polos. */
export function normalizeAkspenAccessCodes(
  data: unknown,
): AkspenAccessCode[] {
  const list = Array.isArray(data)
    ? data
    : isRecord(data)
      ? pick(data, "items", "codes", "data", "access_codes")
      : undefined;
  if (!Array.isArray(list)) return [];
  return list
    .map(normalizeAkspenAccessCode)
    .filter((item): item is AkspenAccessCode => item !== null);
}

/**
 * Satu kode dari respons buat/ubah: {item}/{code:{...}}/
 * {access_code:{...}}/objek polos/{code:"..."} string saja.
 */
export function normalizeAkspenAccessCodeResponse(
  data: unknown,
): AkspenAccessCode | null {
  if (!isRecord(data)) return null;
  for (const key of ["item", "access_code", "data"]) {
    const nested = normalizeAkspenAccessCode(data[key]);
    if (nested) return nested;
  }
  if (isRecord(data.code)) {
    const nested = normalizeAkspenAccessCode(data.code);
    if (nested) return nested;
  }
  return normalizeAkspenAccessCode(data);
}

/** Judul tampil satu kode: label + plaintext sesi ini bila ada,
 *  selain itu label + hint termasker. Masker tidak pernah tampil
 *  sendirian seolah kode asli bila label tersedia. */
export function akspenAccessCodeTitle(
  item: AkspenAccessCode,
  plaintextSesi = "",
): string {
  const kode = plaintextSesi || item.plaintextCode || item.maskedCode;
  return item.label ? `${item.label} \u00b7 ${kode}` : kode;
}

/** Gabung respons PATCH ke baris yang sudah tampil: field server
 *  menang, tapi plaintext create sesi ini tidak tertimpa masker
 *  PATCH, dan daftar pemakai lama dipertahankan bila PATCH
 *  tidak mengirimnya. */
export function mergeAkspenAccessCodePatch(
  current: AkspenAccessCode,
  updated: AkspenAccessCode | null,
  isActive: boolean,
): AkspenAccessCode {
  if (!updated || updated.id !== current.id) {
    return { ...current, isActive };
  }
  return {
    ...current,
    ...updated,
    plaintextCode: updated.plaintextCode || current.plaintextCode,
    uses: updated.uses.length ? updated.uses : current.uses,
  };
}

/** Kode khusus baru valid? Sama dengan aturan server untuk kode
 *  baru: 8-64 karakter, diawali huruf/angka, lalu huruf, angka,
 *  strip, atau garis bawah. */
export function isValidNewAkspenAccessCode(code: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$/.test(code.trim());
}

export type AkspenAccessCodeStatus =
  | "aktif"
  | "nonaktif"
  | "kedaluwarsa"
  | "habis";

/** Status tampil: nonaktif menang, lalu kedaluwarsa, lalu habis. */
export function akspenAccessCodeStatus(
  item: AkspenAccessCode,
  now: Date = new Date(),
): AkspenAccessCodeStatus {
  if (!item.isActive) return "nonaktif";
  if (item.expiresAt && new Date(item.expiresAt).getTime() <= now.getTime()) {
    return "kedaluwarsa";
  }
  if (item.maxUses !== null && item.usedCount >= item.maxUses) return "habis";
  return "aktif";
}
