// Kode akses pendaftaran AKSPEN RUSA: calon member hanya bisa
// membuat akun dengan kode dari admin grup WhatsApp. Admin
// membuat/menonaktifkan/menghapus kode di Panel Admin (/admin,
// section Kode Akses); kode dikirim sebagai access_code ke
// POST /api/v1/auth/register (lib/api.ts).
//
// Backend endpoint admin ini dibuat paralel dengan frontend-nya,
// jadi bentuk respons dibaca fleksibel di sini: daftar boleh
// {items:[...]}, {codes:[...]}, {data:[...]}, atau array polos;
// satu kode boleh {item:{...}}, {code:{...}}, {access_code:{...}},
// objek polos, atau {code:"AKSPEN-..."} string saja. Nama field
// per kode juga diterima beberapa varian (snake_case utama sesuai
// konvensi API proyek ini). UI hanya melihat tipe ternormalisasi
// di bawah, jadi kontrak final backend cukup disesuaikan di file
// ini saja bila ternyata berbeda. File ini murni (tanpa fetch)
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
  code: string;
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
  const code = str(raw, "code", "access_code", "token");
  const id = str(raw, "id", "access_code_id") || code;
  if (!id && !code) return null;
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
    code,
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
