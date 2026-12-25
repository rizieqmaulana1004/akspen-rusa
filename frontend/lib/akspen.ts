// AKSPEN RUSA dynamic content client: materials (articles managed
// by admins) and homepage configuration, both server-side.
import { API_URL, authFetch } from "./api";

export type AkspenMaterialStatus = "draft" | "published" | "hold";

export interface AkspenMaterial {
  id: string;
  slug: string;
  title: string;
  theme: string;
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
  hero_title: string;
  hero_text: string;
  hero_novel_slug: string;
  hero_material_slug: string;
  announcement: string;
  announcement_visible: boolean;
  event_title: string;
  event_text: string;
  event_visible: boolean;
  featured_material_slugs: string[];
  featured_novel_slugs: string[];
  sections: AkspenHomeSection[];
  updated_at?: string;
}

export const DEFAULT_AKSPEN_HOME: AkspenHomeConfig = {
  hero_title: "Selamat datang di AKSPEN RUSA",
  hero_text:
    "Rumah komunitas kepenulisan dan bahasa. Belajar materi, menulis novel, dan ikut event bersama member lain.",
  hero_novel_slug: "",
  hero_material_slug: "pov-ruangan",
  announcement: "",
  announcement_visible: false,
  event_title: "",
  event_text: "",
  event_visible: false,
  featured_material_slugs: [],
  featured_novel_slugs: [],
  sections: [
    { id: "pengumuman", title: "Pengumuman", visible: true, sort: 10 },
    { id: "materi", title: "Materi Terbaru", visible: true, sort: 20 },
    { id: "event", title: "Event Berjalan", visible: true, sort: 30 },
    { id: "novel", title: "Novel Pilihan Member", visible: true, sort: 40 },
  ],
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
): Promise<{ materials: AkspenMaterial[]; themes: string[] }> {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (tema) params.set("tema", tema);
  const qs = params.toString();
  return publicGet(`/api/v1/akspen-materials${qs ? `?${qs}` : ""}`);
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
  return { ...DEFAULT_AKSPEN_HOME, ...data.config };
}

export async function adminListAkspenMaterials(): Promise<AkspenMaterial[]> {
  const data = await authFetch<{ materials: AkspenMaterial[] }>(
    "/api/v1/admin/akspen-materials",
  );
  return data.materials ?? [];
}

export type AkspenMaterialInput = Partial<
  Omit<AkspenMaterial, "id" | "created_at" | "updated_at" | "published_at">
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

export async function adminGetAkspenHome(): Promise<AkspenHomeConfig> {
  const data = await authFetch<{ config: AkspenHomeConfig }>(
    "/api/v1/admin/akspen-home",
  );
  return { ...DEFAULT_AKSPEN_HOME, ...data.config };
}

export async function adminPutAkspenHome(
  config: AkspenHomeConfig,
): Promise<AkspenHomeConfig> {
  const { updated_at: _ignored, ...body } = config;
  const data = await authFetch<{ config: AkspenHomeConfig }>(
    "/api/v1/admin/akspen-home",
    { method: "PUT", body: JSON.stringify(body) },
  );
  return { ...DEFAULT_AKSPEN_HOME, ...data.config };
}

export function akspenImageUrl(url: string): string {
  return url.startsWith("/uploads/") ? `${API_URL}${url}` : url;
}
