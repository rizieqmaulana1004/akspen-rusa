// Sitemap Google AKSPEN RUSA: semua halaman publik (Beranda,
// Materi + detail materi terbit, Tools + semua tool, Panduan,
// Legal, Kredit dan Lisensi) di host apex kanonis SITE_URL.
// Detail materi diambil dari API publik dengan limit eksplisit
// 5000 (bawaan API 200 akan memotong sitemap diam-diam);
// materi terjadwal belum due tidak dikembalikan API, jadi
// tidak bocor. Fetch dibatasi waktu dan kegagalan apa pun
// turun ke entri statis — API mati tidak boleh membuat
// sitemap 500. /materi/[slug]/baca sengaja tidak masuk:
// canonical-nya detail, isi sama jangan indeks ganda.
// /legal/[doc] juga tidak: redirect ke /syarat-ketentuan,
// /privasi, atau /legal#doc.

import type { MetadataRoute } from "next";
import { API_URL } from "@/lib/api";
import { SITE_URL } from "@/lib/site";
import { TOOL_OPTIONS } from "@/lib/toolsList";

export const revalidate = 3600;
// Jangan prerender saat build: backend belum tentu hidup di
// mesin build, sitemap terbit tanpa materi (terbukti live).
export const dynamic = "force-dynamic";

const STATIC_PATHS: { path: string; priority: number }[] = [
  { path: "/", priority: 1 },
  { path: "/materi", priority: 0.9 },
  { path: "/tools", priority: 0.8 },
  { path: "/unduh", priority: 0.7 },
  ...TOOL_OPTIONS.map((t) => ({ path: `/tools/${t.slug}`, priority: 0.6 })),
  { path: "/tentang/home", priority: 0.6 },
  { path: "/tentang/visi-misi", priority: 0.6 },
  { path: "/tentang/admin", priority: 0.5 },
  { path: "/tentang/explore", priority: 0.5 },
  { path: "/panduan", priority: 0.5 },
  { path: "/panduan/studio", priority: 0.5 },
  { path: "/privasi", priority: 0.4 },
  { path: "/syarat-ketentuan", priority: 0.4 },
  { path: "/legal", priority: 0.4 },
  { path: "/kredit-lisensi", priority: 0.4 },
];

interface ApiMaterialRow {
  slug?: string;
  updated_at?: string;
  published_at?: string;
}

async function fetchMaterials(): Promise<ApiMaterialRow[]> {
  try {
    const res = await fetch(
      `${API_URL}/api/v1/akspen-materials?limit=5000`,
      {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(5000),
        next: { revalidate },
      },
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { materials?: ApiMaterialRow[] };
    const seen = new Set<string>();
    return (data.materials ?? []).filter((m) => {
      if (typeof m.slug !== "string" || m.slug.length === 0) return false;
      if (seen.has(m.slug)) return false;
      seen.add(m.slug);
      return true;
    });
  } catch {
    return [];
  }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const entries: MetadataRoute.Sitemap = STATIC_PATHS.map((entry) => ({
    url: `${SITE_URL}${entry.path === "/" ? "" : entry.path}`,
    changeFrequency: entry.path === "/" ? "daily" : "monthly",
    priority: entry.priority,
  }));

  for (const materi of await fetchMaterials()) {
    entries.push({
      url: `${SITE_URL}/materi/${encodeURIComponent(materi.slug as string)}`,
      lastModified: materi.updated_at ?? materi.published_at,
      changeFrequency: "monthly",
      priority: 0.8,
    });
  }

  return entries;
}
