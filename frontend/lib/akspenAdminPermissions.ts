// Peran + izin Panel Admin AKSPEN RUSA (murni, teruji node --test).
//
// Backend: Super User (super_admin) semua boleh; Admin Utama
// (admin tanpa baris admin_permissions) set izin default penuh;
// Admin biasa (admin dengan set kustom, mungkin kosong) hanya
// izin eksplisitnya. GET /me mengirim user.permissions hanya
// bila set kustom tidak kosong (omitempty): Admin Utama dan
// Admin biasa berizin kosong sama-sama tanpa field itu.
// Pembeda keduanya GET /admin/akspen-materials/access
// (can_write_materials): Admin Utama true, Admin biasa kosong
// false. resolveAdminPermissions menggabungkan keduanya;
// backend tetap penjaga asli (403), ini hanya menyembunyikan
// section yang memang akan ditolak.

export type AkspenRole = "member" | "admin" | "admin_utama" | "super_admin";

/** Peran yang boleh dipilih di edit akun (Super User tidak
 *  pernah lahir dari PATCH peran). */
export type AkspenEditableRole = Exclude<AkspenRole, "super_admin">;

export const AKSPEN_ROLE_LABEL: Record<AkspenRole, string> = {
  member: "Member",
  admin: "Admin",
  admin_utama: "Admin Utama",
  super_admin: "Super User",
};

export const AKSPEN_EDITABLE_ROLES: {
  id: AkspenEditableRole;
  label: string;
}[] = [
  { id: "member", label: "Member" },
  { id: "admin", label: "Admin" },
  { id: "admin_utama", label: "Admin Utama" },
];

/** Peran AKSPEN dari baris user admin: akspen_role server menang;
 *  fallback role tersimpan + permissions_custom untuk respons
 *  lama. Role aktivitas (creator/editor/...) bukan peran akun. */
export function normalizeAkspenRole(row: {
  akspen_role?: string | null;
  stored_role?: string | null;
  role?: string | null;
  permissions_custom?: boolean | null;
}): AkspenRole {
  const dariServer = row.akspen_role;
  if (
    dariServer === "member" ||
    dariServer === "admin" ||
    dariServer === "admin_utama" ||
    dariServer === "super_admin"
  ) {
    return dariServer;
  }
  const tersimpan = row.stored_role || row.role;
  if (tersimpan === "super_admin") return "super_admin";
  if (tersimpan === "admin") {
    return row.permissions_custom ? "admin" : "admin_utama";
  }
  return "member";
}

/** Izin efektif user panel:
 *  - null = semua section boleh (Super User / Admin Utama),
 *  - string[] = set kustom Admin biasa (mungkin kosong),
 *  - undefined = data belum/tidak tersedia (tampilkan semua,
 *    backend menjawab 403 rapi bila memang ditolak). */
export type AdminPermissions = string[] | null | undefined;

export function resolveAdminPermissions(input: {
  role?: string | null;
  /** user.permissions dari /me; absen = default ATAU kosong. */
  permissions?: string[] | null;
  /** can_write_materials; undefined = belum/tidak terbaca. */
  canWriteMaterials?: boolean;
}): AdminPermissions {
  if (input.role === "super_admin") return null;
  if (input.role !== "admin") return [];
  if (input.permissions && input.permissions.length > 0) {
    return [...input.permissions];
  }
  // permissions absen/kosong: Admin Utama (default penuh) atau
  // Admin biasa berizin kosong. can_write_materials membedakan.
  if (input.canWriteMaterials === true) return null;
  if (input.canWriteMaterials === false) return [];
  return undefined;
}

/** Izin yang dibutuhkan tiap section panel (id PanelId di
 *  AdminBankData). Section tanpa entri tidak digerbangi di sini
 *  (member/beranda/ai diatur terpisah di bawah/komponennya). */
export const AKSPEN_PANEL_PERMISSIONS: Record<string, string> = {
  ringkasan: "dashboard_read",
  materi: "can_write_materials",
  kamus: "can_write_materials",
  tools: "can_write_materials",
  "antrean-praktik": "exams_manage",
  "antrean-analisis": "analysis_manage",
  "jalur-badge": "badges_manage",
  email: "email_manage",
  "kode-akses": "manage_access_codes",
  member: "users_list",
  pengajuan: "bank_manage",
  pengumuman: "bank_manage",
  arsip: "bank_manage",
};

/** Section ini boleh tampil untuk user panel? Konfigurasi AI
 *  hanya Super User (backend menolak admin lain). */
export function canAccessAdminPanel(
  permissions: AdminPermissions,
  role: string | null | undefined,
  panelId: string,
): boolean {
  if (role === "super_admin") return true;
  if (panelId === "ai") return false;
  const dibutuhkan = AKSPEN_PANEL_PERMISSIONS[panelId];
  if (!dibutuhkan) return true;
  if (permissions === null || permissions === undefined) return true;
  return permissions.includes(dibutuhkan);
}
