// Sitemap AKSPEN RUSA pivot belajar (2026-12-25): halaman
// publik belajar (Beranda/Materi/Tools Belajar/panduan/
// legal) + detail materi terbit dari API publik. Novel sudah
// dihapus dari UI publik, jadi tidak ada lagi entri novel/bab.
// Fetch dibatasi waktu dan kegagalan apa pun turun ke entri
// statis — API mati tidak boleh membuat sitemap 500.
//
// Satu bahasa saja (2026-12-25): every entry is the bare
// Indonesian URL, no language prefix, no hreflang alternates.

import type { MetadataRoute } from "next";
import { API_URL } from "@/lib/api";
import { LEGAL_DOCS } from "@/lib/legalContent";
import { SITE_URL } from "@/lib/site";
import { TOOL_OPTIONS } from "@/lib/toolsList";

export const revalidate = 3600;

const STATIC_PATHS: { path: string; priority: number }[] = [
  { path: "/", priority: 1 },
  { path: "/materi", priority: 0.9 },
  { path: "/tools", priority: 0.8 },
  ...TOOL_OPTIONS.map((t) => ({ path: `/tools/${t.slug}`, priority: 0.6 })),
  { path: "/panduan", priority: 0.5 },
  { path: "/panduan/studio", priority: 0.5 },
  { path: "/legal", priority: 0.4 },
  { path: "/kredit-lisensi", priority: 0.4 },
  ...LEGAL_DOCS.map((doc) => ({ path: `/legal/${doc}`, priority: 0.3 })),
];

interface ApiMaterialRow {
  slug?: string;
  updated_at?: string;
  published_at?: string;
}

async function fetchMaterials(): Promise<ApiMaterialRow[]> {
  try {
    const res = await fetch(`${API_URL}/api/v1/akspen-materials`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(5000),
      next: { revalidate },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { materials?: ApiMaterialRow[] };
    return (data.materials ?? []).filter(
      (m) => typeof m.slug === "string" && m.slug.length > 0,
    );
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
      url: `${SITE_URL}/materi/${materi.slug}`,
      lastModified: materi.published_at ?? materi.updated_at,
      changeFrequency: "monthly",
      priority: 0.8,
    });
  }

  return entries;
}
