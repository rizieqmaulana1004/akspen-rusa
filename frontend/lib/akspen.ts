// AKSPEN RUSA dynamic content client: materials (articles managed
// by admins) and homepage configuration, both server-side.
import { API_URL, authFetch } from "./api";
import {
  AKSPEN_HOME_DEFAULT_SECTIONS,
  normalizeAkspenHomeConfig,
} from "./akspenHome";

// Materi tanpa status (2026-12-26): admin simpan = langsung
// terbit, kecuali admin menjadwalkan publish (scheduled_at):
// sebelum jadwalnya materi belum tampil publik.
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
  /** Jumlah kata isi bila backend mengirimnya di daftar;
   *  durasi kartu dihitung dari angka ini. */
  word_count?: number | null;
  image_url: string;
  level: string;
  duration: string;
  keywords: string[];
  sort_order: number;
  created_at: string;
  updated_at: string;
  published_at?: string;
  /** Jadwal publish ISO; null/absen = langsung terbit. */
  scheduled_at?: string | null;
  /** State penonton login (000129); tamu/absen = belum disimpan. */
  bookmarked_by_me?: boolean;
  /** Selesai dipelajari penonton login: diturunkan backend
   *  dari Tes Pemahaman yang lulus (otomatis, tanpa tandai
   *  manual); tamu/absen = belum. */
  completed_by_me?: boolean;
}

/** Label jadwal publish bila masih di masa depan, else null. */
export function materiScheduledLabel(
  m: Pick<AkspenMaterial, "scheduled_at">,
): string | null {
  if (!m.scheduled_at) return null;
  const at = new Date(m.scheduled_at);
  if (Number.isNaN(at.getTime()) || at.getTime() <= Date.now()) return null;
  const label = at.toLocaleString("id-ID", {
    day: "numeric", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
  return `Terjadwal ${label}`;
}

/** ISO server -> nilai input datetime-local (zona perangkat). */
export function scheduledToLocalInput(iso?: string | null): string {
  if (!iso) return "";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

/** Nilai datetime-local -> ISO server; kosong = null (langsung). */
export function scheduledFromLocalInput(value: string): string | null {
  if (!value) return null;
  const at = new Date(value);
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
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
  /** Background hero upload admin; kosong = bawaan. */
  hero_image_url: string;
  hero_animation: string;
  hero_button1_label: string; hero_button1_link: string; hero_button1_visible: boolean;
  hero_button2_label: string; hero_button2_link: string; hero_button2_visible: boolean;
  hero_button3_label: string; hero_button3_link: string; hero_button3_visible: boolean;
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
  hero_image_url: "",
  hero_animation: "sakura",
  hero_button1_label: "", hero_button1_link: "", hero_button1_visible: true,
  hero_button2_label: "", hero_button2_link: "", hero_button2_visible: true,
  hero_button3_label: "", hero_button3_link: "", hero_button3_visible: true,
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
  /** Jumlah materi bertipe ini. */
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

/* ---------- bookmark materi (000129) ---------- */

/** Baris ringkas materi tersimpan buat card profil. */
export interface AkspenMaterialBookmark {
  id: string;
  slug: string;
  title: string;
  theme: string;
  type_name: string | null;
  type_slug: string | null;
  image_url: string;
  level: string;
  bookmarked_at: string;
}

export interface AkspenMaterialBookmarkPage {
  materials: AkspenMaterialBookmark[];
  total: number;
  limit: number;
  offset: number;
}

function toMaterialBookmark(raw: unknown): AkspenMaterialBookmark | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const slug = typeof r.slug === "string" ? r.slug : "";
  const title = typeof r.title === "string" ? r.title : "";
  if (!slug || !title) return null;
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const strOrNull = (v: unknown) =>
    typeof v === "string" && v ? v : null;
  return {
    id: str(r.id) || slug,
    slug,
    title,
    theme: str(r.theme),
    type_name: strOrNull(r.type_name),
    type_slug: strOrNull(r.type_slug),
    image_url: str(r.image_url),
    level: str(r.level),
    bookmarked_at: str(r.bookmarked_at),
  };
}

/** Materi tersimpan saya, terbaru disimpan dulu (login member). */
export async function fetchAkspenMaterialBookmarksPage(
  params: { limit?: number; offset?: number } = {},
): Promise<AkspenMaterialBookmarkPage> {
  const offset = params.offset ?? 0;
  const query = new URLSearchParams({
    limit: String(Math.min(params.limit ?? 60, 60)),
    offset: String(offset),
  });
  const data = await authFetch<Record<string, unknown>>(
    `/api/v1/akspen-materials/bookmarks?${query.toString()}`,
  );
  const materials = (Array.isArray(data?.materials) ? data.materials : [])
    .map(toMaterialBookmark)
    .filter((m): m is AkspenMaterialBookmark => m !== null);
  const num = (v: unknown, fallback: number) =>
    typeof v === "number" && Number.isFinite(v) ? v : fallback;
  return {
    materials,
    total: num(data?.total, materials.length),
    limit: num(data?.limit, 60),
    offset: num(data?.offset, offset),
  };
}

/** Simpan/lepas materi: POST menambah, DELETE melepas (idempoten). */
export async function setAkspenMaterialBookmark(
  slug: string,
  nextActive: boolean,
): Promise<boolean> {
  const data = await authFetch<Record<string, unknown>>(
    `/api/v1/akspen-materials/${encodeURIComponent(slug)}/bookmark`,
    { method: nextActive ? "POST" : "DELETE" },
  );
  return typeof data?.bookmarked === "boolean"
    ? data.bookmarked
    : nextActive;
}

/* ---------- selesai dipelajari materi (otomatis) ---------- */

/** Progres belajar saya: materi selesai dari total materi terbit. */
export interface AkspenMaterialProgress {
  completed: number;
  total: number;
}

/**
 * Jumlah materi selesai saya + total materi (login member).
 * Selesai = Tes Pemahaman lulus, dihitung backend; tidak ada
 * tandai manual dari frontend.
 */
export async function fetchAkspenMaterialProgress(): Promise<AkspenMaterialProgress> {
  const data = await authFetch<Record<string, unknown>>(
    "/api/v1/akspen-materials/completions",
  );
  const num = (v: unknown) =>
    typeof v === "number" && Number.isFinite(v)
      ? Math.max(0, Math.floor(v))
      : 0;
  const total = num(data?.total);
  return {
    // Selesai tidak pernah melebihi total yang dilaporkan server.
    completed: total > 0 ? Math.min(num(data?.completed), total) : num(data?.completed),
    total,
  };
}

export async function fetchAkspenHome(): Promise<AkspenHomeConfig> {
  const data = await publicGet<{ config: AkspenHomeConfig }>(
    "/api/v1/akspen-home",
  );
  return normalizeAkspenHomeConfig({ ...DEFAULT_AKSPEN_HOME, ...data.config });
}

export async function adminListAkspenMaterials(): Promise<AkspenMaterial[]> {
  return (await adminListAkspenMaterialsPage()).materials;
}

/** Daftar materi admin + total server: backend membatasi 500,
 *  panel harus bisa bilang jujur bila masih ada sisanya. */
export async function adminListAkspenMaterialsPage(): Promise<{
  materials: AkspenMaterial[];
  total: number | null;
  hasMore: boolean;
}> {
  const data = await authFetch<{
    materials: AkspenMaterial[];
    total?: number;
    has_more?: boolean;
  }>("/api/v1/admin/akspen-materials");
  const materials = data.materials ?? [];
  return {
    materials,
    total: typeof data.total === "number" ? data.total : null,
    hasMore:
      typeof data.has_more === "boolean"
        ? data.has_more
        : materials.length >= 500,
  };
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
    | "bookmarked_by_me"
    | "completed_by_me"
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
 * Admin ke atas langsung boleh, sama seperti CRUD materi.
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

export interface MateriAccess {
  /** Izin bidang Materi (tulis/edit penuh). */
  can_write_materials: boolean;
  /** Izin bidang Editor Cover (ganti cover saja). */
  can_edit_cover?: boolean;
  permissions_custom?: boolean;
  role?: string;
}

export async function fetchMateriAccess(): Promise<MateriAccess> {
  return authFetch<MateriAccess>("/api/v1/admin/akspen-materials/access");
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

export async function adminUploadAkspenHeroImage(file: File): Promise<string> {
  const form = new FormData();
  form.append("image", file);
  const data = await authFetch<{ image_url: string }>(
    "/api/v1/admin/akspen-home/hero-image",
    { method: "POST", body: form },
  );
  return data.image_url;
}

export function akspenImageUrl(url: string): string {
  return url.startsWith("/uploads/") ? `${API_URL}${url}` : url;
}
