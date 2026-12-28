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
  /** user.permissions_custom dari /me (backend baru): true =
   *  Admin biasa set kustom, false = Admin Utama default. */
  permissionsCustom?: boolean;
  /** can_write_materials; undefined = belum/tidak terbaca. */
  canWriteMaterials?: boolean;
}): AdminPermissions {
  if (input.role === "super_admin") return null;
  if (input.role !== "admin") return [];
  if (input.permissionsCustom === false) return null;
  if (input.permissionsCustom === true) {
    return [...(input.permissions ?? [])];
  }
  if (input.permissions && input.permissions.length > 0) {
    return [...input.permissions];
  }
  // Backend lama: permissions absen/kosong ambigu antara Admin
  // Utama dan Admin biasa kosong; can_write_materials membedakan.
  if (input.canWriteMaterials === true) return null;
  if (input.canWriteMaterials === false) return [];
  return undefined;
}

/** Punya salah satu izin ini? null = Admin Utama/Super (semua),
 *  undefined = belum terbaca (tampilkan, backend penjaga asli). */
export function hasAnyAdminPermission(
  permissions: AdminPermissions,
  keys: string[],
): boolean {
  if (permissions === null || permissions === undefined) return true;
  return keys.some((k) => permissions.includes(k));
}

/** Izin yang dibutuhkan tiap section panel (id PanelId di
 *  AdminBankData): satu saja cukup, cocok guard backend.
 *  Section tanpa entri hanya AI (Super User, di bawah). */
export const AKSPEN_PANEL_PERMISSIONS: Record<string, string[]> = {
  ringkasan: ["dashboard_read"],
  materi: ["can_write_materials", "editor_cover_manage"],
  kamus: ["kamus_manage", "dataset_manage"],
  tools: ["tools_manage", "dataset_manage"],
  "antrean-praktik": ["exams_manage"],
  "antrean-analisis": ["analysis_manage"],
  // Moderasi Novel Member: izin content_moderation persis
  // kontrak backend (takedown/restore + hapus komentar).
  novel: ["content_moderation"],
  "jalur-badge": ["badges_manage"],
  beranda: ["hero_manage"],
  // Tentang Kami dinamis (000132): izin bidang Beranda yang sama.
  "tentang-kami": ["hero_manage"],
  email: ["email_manage"],
  member: ["users_list"],
  pengajuan: ["bank_manage"],
  pengumuman: ["announcements_manage"],
  arsip: ["bank_manage"],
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
  return hasAnyAdminPermission(permissions, dibutuhkan);
}

/** Bidang izin admin (2026-12-27): preset + centang per bidang
 *  di popup Member. Satu bidang bisa berisi beberapa kunci
 *  backend lama (keamanan, manajemen member). AI tidak ada
 *  kuncinya: Super User saja, tidak bisa diberikan. */
export type AdminBidang = {
  id: string;
  label: string;
  keterangan: string;
  keys: string[];
};

export const AKSPEN_ADMIN_BIDANG: AdminBidang[] = [
  { id: "materi", label: "Materi", keterangan: "Studio Materi: tulis, edit, hapus materi dan tipe.", keys: ["can_write_materials"] },
  { id: "editor-cover", label: "Editor Cover", keterangan: "Unggah dan ganti cover materi saja.", keys: ["editor_cover_manage"] },
  { id: "moderasi-novel", label: "Moderasi Novel", keterangan: "Turunkan/pulihkan Novel Member dan hapus komentar bab.", keys: ["content_moderation"] },
  { id: "keamanan", label: "Keamanan", keterangan: "Banned member, laporan, dan log audit.", keys: ["suspend_user", "reports_read", "reports_resolve", "audit_log_read", "flags_resolve"] },
  { id: "manajemen-member", label: "Manajemen Member", keterangan: "Lihat daftar, edit nama, dan hapus akun member.", keys: ["users_list", "users_manage"] },
  { id: "kamus", label: "Kamus", keterangan: "Istilah, kosakata, ungkapan, entri KBBI kustom.", keys: ["kamus_manage"] },
  { id: "tools", label: "Tools", keterangan: "Tampil/urutan Tools Belajar dan sakelar fitur tools.", keys: ["tools_manage"] },
  { id: "dataset", label: "Dataset & Kill Switch", keterangan: "Impor dataset, pulihkan snapshot, matikan sumber, config API panel.", keys: ["dataset_manage"] },
  { id: "analisis", label: "Analisis", keterangan: "Antrean penilaian Analisis Bab/Dialog/Narasi.", keys: ["analysis_manage"] },
  { id: "pengumuman", label: "Pengumuman", keterangan: "Popup pengumuman Beranda.", keys: ["announcements_manage"] },
  { id: "pengajuan-arsip", label: "Pengajuan & Arsip", keterangan: "Pengajuan member dan arsip admin.", keys: ["bank_manage"] },
  { id: "email", label: "Email", keterangan: "Kirim email dan baca inbox panel.", keys: ["email_manage"] },
  { id: "ujian", label: "Ujian & Praktik", keterangan: "Soal tes, praktik, dan antrean penilaian praktik.", keys: ["exams_manage"] },
  { id: "badge", label: "Badge", keterangan: "Jalur badge belajar.", keys: ["badges_manage"] },
  { id: "dashboard", label: "Dashboard", keterangan: "Ringkasan pantau member, copas, dan bot.", keys: ["dashboard_read"] },
  { id: "beranda", label: "Beranda", keterangan: "Hero dan section halaman Beranda, serta isi halaman Tentang Kami.", keys: ["hero_manage"] },
  { id: "ai", label: "Konfigurasi AI", keterangan: "Hanya Super User, tidak bisa diberikan ke Admin.", keys: [] },
];

export const AKSPEN_BIDANG_KEYS: string[] = [
  ...new Set(AKSPEN_ADMIN_BIDANG.flatMap((b) => b.keys)),
];

export type AdminPreset = { id: string; label: string; bidang: string[] };

export const AKSPEN_ADMIN_PRESETS: AdminPreset[] = [
  { id: "tanpa-izin", label: "Tanpa izin", bidang: [] },
  { id: "penulis-materi", label: "Penulis Materi", bidang: ["materi", "editor-cover"] },
  { id: "kamus-tools", label: "Kamus & Tools", bidang: ["kamus", "tools", "dataset"] },
  { id: "penilai", label: "Penilai", bidang: ["ujian", "badge", "analisis"] },
  { id: "moderator", label: "Moderator Member", bidang: ["manajemen-member", "keamanan", "moderasi-novel", "dashboard"] },
  { id: "pengumuman-beranda", label: "Pengumuman & Beranda", bidang: ["pengumuman", "beranda"] },
  { id: "semua-bidang", label: "Semua bidang", bidang: AKSPEN_ADMIN_BIDANG.filter((b) => b.keys.length > 0).map((b) => b.id) },
];

/** Kunci izin dari daftar id bidang. */
export function permissionsForBidang(bidangIds: string[]): string[] {
  const wanted = new Set(bidangIds);
  return AKSPEN_ADMIN_BIDANG.filter((b) => wanted.has(b.id)).flatMap(
    (b) => b.keys,
  );
}

/** Bidang tercentang penuh di set izin ini? */
export function bidangChecked(permissions: string[], bidang: AdminBidang): boolean {
  return bidang.keys.length > 0 && bidang.keys.every((k) => permissions.includes(k));
}

/** Centang/lepas satu bidang; kunci di luar bidang (izin lama
 *  lain) dipertahankan apa adanya. */
export function toggleBidang(
  permissions: string[],
  bidang: AdminBidang,
  on: boolean,
): string[] {
  const rest = permissions.filter((k) => !bidang.keys.includes(k));
  return on ? [...rest, ...bidang.keys] : rest;
}

/** Preset yang persis cocok dengan set izin bidang ini, atau
 *  null = kustom. Kunci non-bidang diabaikan. */
export function matchAdminPreset(permissions: string[]): string | null {
  const bidangSet = new Set(
    permissions.filter((k) => AKSPEN_BIDANG_KEYS.includes(k)),
  );
  for (const preset of AKSPEN_ADMIN_PRESETS) {
    const keys = permissionsForBidang(preset.bidang);
    if (keys.length === bidangSet.size && keys.every((k) => bidangSet.has(k))) {
      return preset.id;
    }
  }
  return null;
}
