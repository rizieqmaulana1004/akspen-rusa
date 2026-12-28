// Klien API Tentang Kami (000132): baca publik + edit admin.
// Tipe, isi bawaan poster, dan normalisasi ada di
// akspenAboutCore.ts (murni, bisa diuji node --test).

import { API_URL, authFetch } from "./api";
import {
  normalizeAkspenAbout,
  type AkspenAboutConfig,
} from "./akspenAboutCore";

export * from "./akspenAboutCore";

export async function fetchAkspenAbout(): Promise<AkspenAboutConfig> {
  const res = await fetch(`${API_URL}/api/v1/akspen-about`, {
    credentials: "include",
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`akspen-about ${res.status}`);
  const data = (await res.json()) as { config?: Partial<AkspenAboutConfig> };
  return normalizeAkspenAbout(data.config);
}

export async function adminGetAkspenAbout(): Promise<AkspenAboutConfig> {
  const data = await authFetch<{ config: Partial<AkspenAboutConfig> }>(
    "/api/v1/admin/akspen-about",
  );
  return normalizeAkspenAbout(data.config);
}

export async function adminPutAkspenAbout(
  config: AkspenAboutConfig,
): Promise<AkspenAboutConfig> {
  const { updated_at: _ignored, ...body } = normalizeAkspenAbout(config);
  const data = await authFetch<{ config: Partial<AkspenAboutConfig> }>(
    "/api/v1/admin/akspen-about",
    { method: "PUT", body: JSON.stringify(body) },
  );
  return normalizeAkspenAbout(data.config);
}

export async function adminUploadAkspenAboutImage(
  file: File,
): Promise<string> {
  const form = new FormData();
  form.append("image", file);
  const data = await authFetch<{ image_url: string }>(
    "/api/v1/admin/akspen-about/image",
    { method: "POST", body: form },
  );
  return data.image_url;
}
