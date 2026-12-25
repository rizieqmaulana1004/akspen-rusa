// AKSPEN RUSA dynamic content client: materials (articles managed
// by admins) and homepage configuration, both server-side.
import { API_URL, authFetch } from "./api";
import {
  AKSPEN_HOME_DEFAULT_SECTIONS,
  normalizeAkspenHomeConfig,
} from "./akspenHome";

export type AkspenMaterialStatus = "draft" | "published" | "hold";

export interface AkspenMaterial {
  id: string;
  slug: string;
  title: string;
  theme: string;
  /**
   * Tipe materi dinamis (Kepenulisan, Bahasa, …) yang dikelola
   * admin lewat /admin/akspen-material-types. Kontrak yang
   * dipakai frontend: respons materi membawa `type_id` +
   * `type_name`, simpan materi mengirim `type_id` ("" = tanpa
   * tipe). Field alias di bawah dibaca defensif saja supaya
   * bentuk respons lain tetap tampil, tidak pernah dikirim.
   */
  type_id?: string | null;
  type_name?: string | null;
  type_slug?: string | null;
  type?: string;
  material_type?: string;
  material_type_id?: string;
  summary: string;
  body?: string;
  image_url: string;
  level: string;
  duration: string;
  keywords: string[];
  status: AkspenMaterialStatus;
  sort_order: number;
  created_at: string;
  updated_at: string;
  published_at?: string;
}

export interface AkspenHomeSection {
  id: string;
  title: string;
  visible: boolean;
  sort: number;
}

export interface AkspenHomeConfig {
  // Field mati peninggalan kartu sambutan + materi di Beranda
  // (dihapus 2026-12-25; materi hanya di halaman Materi).
  // Tetap ada di tipe karena kolom backend-nya masih ada, tapi
  // selalu dikosongkan normalizeAkspenHomeConfig (lib/akspenHome)
  // dan tidak pernah dirender/ditawarkan di UI.
  hero_title: string;
  hero_text: string;
  hero_novel_slug: string;
  hero_material_slug: string;
  announcement: string;
  announcement_visible: boolean;
  event_title: string;
  event_text: string;
  event_visible: boolean;
  /** Mati, lihat catatan hero_* di atas. */
  featured_material_slugs: string[];
  featured_novel_slugs: string[];
  sections: AkspenHomeSection[];
  updated_at?: string;
}

export const DEFAULT_AKSPEN_HOME: AkspenHomeConfig = {
  hero_title: "",
  hero_text: "",
  hero_novel_slug: "",
  hero_material_slug: "",
  announcement: "",
  announcement_visible: false,
  event_title: "",
  event_text: "",
  event_visible: false,
  featured_material_slugs: [],
  featured_novel_slugs: [],
  sections: AKSPEN_HOME_DEFAULT_SECTIONS,
};

async function publicGet<T>(path: string): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    cache: "no-store",
    credentials: "include",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

export async function fetchAkspenMaterials(
  q = "",
  tema = "",
): Promise<{
  materials: AkspenMaterial[];
  themes: string[];
  types: AkspenMaterialType[];
}> {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (tema) params.set("tema", tema);
  const qs = params.toString();
  const data = await publicGet<{
    materials: AkspenMaterial[];
    themes: string[];
    types?: unknown;
  }>(`/api/v1/akspen-materials${qs ? `?${qs}` : ""}`);
  return {
    materials: data.materials ?? [],
    themes: data.themes ?? [],
    // Daftar tipe lengkap ikut di respons daftar materi supaya
    // filter tidak menyusut saat sedang memfilter.
    types: normalizeMaterialTypes({ types: data.types }),
  };
}

/** Tipe materi dinamis: admin tambah/kurangi dari Studio Materi. */
export interface AkspenMaterialType {
  id: string;
  name: string;
  slug?: string;
  sort_order?: number;
  /** Jumlah materi bertipe ini (admin: semua status). */
  material_count?: number;
}

/** Nama tipe materi untuk kartu/filter; "" bila belum bertipe. */
export function materiTypeLabel(m: AkspenMaterial): string {
  return (m.type_name || m.material_type || m.type || "").trim();
}

/** Id tipe materi; "" bila belum bertipe. */
export function materiTypeId(m: AkspenMaterial): string {
  return (m.type_id || m.material_type_id || "").trim();
}

/**
 * Normalisasi daftar tipe dari API. Bentuk utama
 * `{ types: [{ id, name, sort_order }] }`; alias
 * material_types/items dan entri string polos ikut diterima
 * supaya frontend tidak kosong hanya karena beda nama field.
 */
function normalizeMaterialTypes(data: unknown): AkspenMaterialType[] {
  const raw =
    data && typeof data === "object"
      ? ((data as Record<string, unknown>).types ??
        (data as Record<string, unknown>).material_types ??
        (data as Record<string, unknown>).items ??
        data)
      : data;
  if (!Array.isArray(raw)) return [];
  const out: AkspenMaterialType[] = [];
  for (const entry of raw) {
    if (typeof entry === "string") {
      if (entry.trim()) out.push({ id: entry.trim(), name: entry.trim() });
      continue;
    }
    if (!entry || typeof entry !== "object") continue;
    const e = entry as Record<string, unknown>;
    const name = String(e.name ?? e.label ?? e.title ?? "").trim();
    if (!name) continue;
    out.push({
      id: String(e.id ?? e.slug ?? name),
      name,
      slug: typeof e.slug === "string" ? e.slug : undefined,
      sort_order: typeof e.sort_order === "number" ? e.sort_order : undefined,
      material_count:
        typeof e.material_count === "number" ? e.material_count : undefined,
    });
  }
  return out.sort(
    (a, b) =>
      (a.sort_order ?? 0) - (b.sort_order ?? 0) ||
      a.name.localeCompare(b.name, "id"),
  );
}

/** GET publik: tipe untuk filter halaman Materi. */
export async function fetchAkspenMaterialTypes(): Promise<AkspenMaterialType[]> {
  return normalizeMaterialTypes(
    await publicGet<unknown>("/api/v1/akspen-material-types"),
  );
}

/** GET admin: tipe untuk kelola di Studio Materi. */
export async function adminListAkspenMaterialTypes(): Promise<AkspenMaterialType[]> {
  return normalizeMaterialTypes(
    await authFetch<unknown>("/api/v1/admin/akspen-material-types"),
  );
}

export async function adminCreateAkspenMaterialType(
  name: string,
): Promise<AkspenMaterialType | null> {
  const data = await authFetch<unknown>("/api/v1/admin/akspen-material-types", {
    method: "POST",
    body: JSON.stringify({ name: name.trim() }),
  });
  const list = normalizeMaterialTypes(data);
  if (list.length > 0) return list[0];
  const single =
    data && typeof data === "object"
      ? ((data as Record<string, unknown>).type ??
        (data as Record<string, unknown>).material_type)
      : null;
  return normalizeMaterialTypes([single])[0] ?? null;
}

export async function adminDeleteAkspenMaterialType(id: string): Promise<void> {
  await authFetch(
    `/api/v1/admin/akspen-material-types/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
}

export async function fetchAkspenMaterial(
  slug: string,
): Promise<AkspenMaterial> {
  const data = await publicGet<{ material: AkspenMaterial }>(
    `/api/v1/akspen-materials/${encodeURIComponent(slug)}`,
  );
  return data.material;
}

export async function fetchAkspenHome(): Promise<AkspenHomeConfig> {
  const data = await publicGet<{ config: AkspenHomeConfig }>(
    "/api/v1/akspen-home",
  );
  return normalizeAkspenHomeConfig({ ...DEFAULT_AKSPEN_HOME, ...data.config });
}

export async function adminListAkspenMaterials(): Promise<AkspenMaterial[]> {
  const data = await authFetch<{ materials: AkspenMaterial[] }>(
    "/api/v1/admin/akspen-materials",
  );
  return data.materials ?? [];
}

export type AkspenMaterialInput = Partial<
  Omit<
    AkspenMaterial,
    // Alias baca-saja tidak pernah dikirim: decoder backend
    // strict (DisallowUnknownFields), field asing = 400.
    | "id"
    | "created_at"
    | "updated_at"
    | "published_at"
    | "type_name"
    | "type_slug"
    | "type"
    | "material_type"
    | "material_type_id"
  >
>;

export async function adminCreateAkspenMaterial(
  input: AkspenMaterialInput,
): Promise<AkspenMaterial> {
  const data = await authFetch<{ material: AkspenMaterial }>(
    "/api/v1/admin/akspen-materials",
    { method: "POST", body: JSON.stringify(input) },
  );
  return data.material;
}

export async function adminPatchAkspenMaterial(
  id: string,
  input: AkspenMaterialInput,
): Promise<AkspenMaterial> {
  const data = await authFetch<{ material: AkspenMaterial }>(
    `/api/v1/admin/akspen-materials/${encodeURIComponent(id)}`,
    { method: "PATCH", body: JSON.stringify(input) },
  );
  return data.material;
}

export async function adminDeleteAkspenMaterial(id: string): Promise<void> {
  await authFetch(`/api/v1/admin/akspen-materials/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

/**
 * Unggah gambar materi (infografis/cover atau sisipan isi).
 * Dijaga izin can_write_materials di server, sama seperti CRUD
 * materi — bukan izin banner hero.
 */
export async function adminUploadAkspenMaterialImage(
  file: File,
): Promise<string> {
  const form = new FormData();
  form.append("image", file);
  const data = await authFetch<{ image_url: string }>(
    "/api/v1/admin/akspen-materials/image-upload",
    { method: "POST", body: form },
  );
  return data.image_url;
}

export type MateriAdminKind = "super_user" | "admin_utama" | "admin";

export interface MateriAccessAdmin {
  id: string;
  display_name: string;
  email: string;
  kind: MateriAdminKind;
  can_write_materials: boolean;
  /** Toggle hanya Admin biasa; Super User/Admin Utama selalu boleh. */
  manageable: boolean;
}

export interface MateriAccess {
  /** Aktor boleh membuka Studio Materi. */
  can_write_materials: boolean;
  /** Aktor Super User/Admin Utama: boleh mengelola izin Admin biasa. */
  can_manage: boolean;
  /** Daftar admin untuk toggle; kosong bila tidak can_manage. */
  admins: MateriAccessAdmin[];
}

export async function fetchMateriAccess(): Promise<MateriAccess> {
  const data = await authFetch<MateriAccess>(
    "/api/v1/admin/akspen-materials/access",
  );
  return { ...data, admins: data.admins ?? [] };
}

export async function patchAdminMaterialsPermission(
  id: string,
  canWriteMaterials: boolean,
): Promise<void> {
  await authFetch(
    `/api/v1/admin/admins/${encodeURIComponent(id)}/materials-permission`,
    {
      method: "PATCH",
      body: JSON.stringify({ can_write_materials: canWriteMaterials }),
    },
  );
}

export async function adminGetAkspenHome(): Promise<AkspenHomeConfig> {
  const data = await authFetch<{ config: AkspenHomeConfig }>(
    "/api/v1/admin/akspen-home",
  );
  return normalizeAkspenHomeConfig({ ...DEFAULT_AKSPEN_HOME, ...data.config });
}

export async function adminPutAkspenHome(
  config: AkspenHomeConfig,
): Promise<AkspenHomeConfig> {
  const { updated_at: _ignored, ...body } = normalizeAkspenHomeConfig(config);
  const data = await authFetch<{ config: AkspenHomeConfig }>(
    "/api/v1/admin/akspen-home",
    { method: "PUT", body: JSON.stringify(body) },
  );
  return normalizeAkspenHomeConfig({ ...DEFAULT_AKSPEN_HOME, ...data.config });
}

export function akspenImageUrl(url: string): string {
  return url.startsWith("/uploads/") ? `${API_URL}${url}` : url;
}
