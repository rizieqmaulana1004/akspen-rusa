// Bikin akun langsung oleh Super User (Panel Admin, section
// Member/Kode Akses): POST /api/v1/admin/users, backend
// dibuat paralel. Role memakai nama AKSPEN RUSA
// (member/admin/admin_utama/super_user); pemetaan ke role
// internal (reader/admin/super_admin) urusan server. Bentuk
// respons dibaca fleksibel: {user:{...}}, {item:{...}}, atau
// objek polos.

import { authFetch } from "./api";

export type AkspenAccountRole =
  | "member"
  | "admin"
  | "admin_utama"
  | "super_admin";

export const AKSPEN_ACCOUNT_ROLES: {
  id: AkspenAccountRole;
  label: string;
  keterangan: string;
}[] = [
  {
    id: "member",
    label: "Member",
    keterangan: "Anggota komunitas: belajar materi, menulis, ikut event.",
  },
  {
    id: "admin",
    label: "Admin",
    keterangan: "Admin biasa: akses panel sesuai izin yang diberikan Super User.",
  },
  {
    id: "admin_utama",
    label: "Admin Utama",
    keterangan: "Akses admin penuh, termasuk Email, Bank Data, Ringkasan, Studio Materi, ujian, dan badge.",
  },
  {
    id: "super_admin",
    label: "Super User",
    keterangan: "Akses penuh, termasuk membuat akun dan kode akses.",
  },
];

export interface AkspenCreatedAccount {
  id: string;
  username: string;
  email: string;
  role: string;
}

export async function adminCreateAkspenAccount(input: {
  fullName: string;
  username: string;
  email: string;
  password: string;
  role: AkspenAccountRole;
}): Promise<AkspenCreatedAccount | null> {
  const data = await authFetch<unknown>("/api/v1/admin/users", {
    method: "POST",
    body: JSON.stringify({
      full_name: input.fullName.trim(),
      display_name: input.fullName.trim(),
      username: input.username.trim().toLowerCase().replace(/^@/, ""),
      email: input.email.trim(),
      password: input.password,
      role: input.role,
    }),
  });
  if (!data || typeof data !== "object") return null;
  const raw = data as Record<string, unknown>;
  const nested =
    raw.user && typeof raw.user === "object"
      ? (raw.user as Record<string, unknown>)
      : raw.item && typeof raw.item === "object"
        ? (raw.item as Record<string, unknown>)
        : raw;
  const str = (key: string) =>
    typeof nested[key] === "string" ? (nested[key] as string) : "";
  const account = {
    id: str("id"),
    username: str("username"),
    email: str("email"),
    role: str("role"),
  };
  return account.id || account.username || account.email ? account : null;
}
