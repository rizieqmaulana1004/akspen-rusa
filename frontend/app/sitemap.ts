// Dynamic sitemap: static public pages + legal docs + public novels
// + their FREE chapters only. Locked chapters are never listed with
// content URLs beyond the novel page itself (metadata/synopsis is
// the indexable surface; see novelovia_seo_discovery skill).
//
// Data comes from the public catalogue API (GET /novels is already
// filtered to public novels server-side; GET /novels/{slug}/chapters
// carries is_locked flags). Every fetch is time-boxed and any
// failure degrades to the static entries — a dead API must never
// 500 the sitemap. No mock fallback: seed novels must not be
// submitted to search engines as if they were production content.
//
// Locale routing landed 2026-12-24: every entry is emitted per
// locale (/{locale}/...) with hreflang alternates pointing at
// each other; the sitemap file itself stays unprefixed.

import type { MetadataRoute } from "next";
import { API_URL } from "@/lib/api";
import { LEGAL_DOCS } from "@/lib/legalContent";
import { LOCALES, withLocale } from "@/lib/locale";
import { SITE_URL } from "@/lib/site";

export const revalidate = 3600;

const STATIC_PATHS: { path: string; priority: number }[] = [
  { path: "/", priority: 1 },
  { path: "/jelajahi", priority: 0.9 },
  { path: "/panduan", priority: 0.5 },
  { path: "/panduan/studio", priority: 0.5 },
  { path: "/legal", priority: 0.4 },
  ...LEGAL_DOCS.map((doc) => ({ path: `/legal/${doc}`, priority: 0.3 })),
];

/** One sitemap entry per locale, hreflang alternates attached. */
function localizedEntries(
  path: string,
  rest: Omit<MetadataRoute.Sitemap[number], "url" | "alternates">,
): MetadataRoute.Sitemap {
  const languages: Record<string, string> = {};
  for (const locale of LOCALES) {
    languages[locale] = `${SITE_URL}${withLocale(path, locale)}`;
  }
  languages["x-default"] = languages[LOCALES[0]];
  return LOCALES.map((locale) => ({
    url: languages[locale],
    alternates: { languages },
    ...rest,
  }));
}

interface ApiNovelRow {
  id?: string;
  slug?: string;
  updated_at?: string;
}

interface ApiChapterRow {
  number?: number;
  is_locked?: boolean;
  is_published?: boolean;
  published_at?: string | null;
}

async function fetchJson<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`${API_URL}${path}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(5000),
      next: { revalidate },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function fetchPublicNovels(): Promise<ApiNovelRow[]> {
  const novels: ApiNovelRow[] = [];
  // Page through the catalogue (API limit is 100/page). Cap at
  // 10 pages / 1000 novels: beyond that, split into a sitemap
  // index instead of letting one file grow unbounded.
  for (let page = 0; page < 10; page++) {
    const data = await fetchJson<{ novels?: ApiNovelRow[] }>(
      `/api/v1/novels?limit=100&offset=${page * 100}&sort=updated`,
    );
    const rows = data?.novels ?? [];
    novels.push(
      ...rows.filter(
        (n) => typeof n.id === "string" && n.id && typeof n.slug === "string" && n.slug,
      ),
    );
    if (rows.length < 100) break;
  }
  return novels;
}

async function freeChapterEntries(
  novel: ApiNovelRow,
): Promise<MetadataRoute.Sitemap> {
  const data = await fetchJson<{ chapters?: ApiChapterRow[] }>(
    `/api/v1/novels/${encodeURIComponent(novel.slug ?? "")}/chapters`,
  );
  return (data?.chapters ?? [])
    .filter(
      (c) =>
        typeof c.number === "number" &&
        c.is_locked === false &&
        c.is_published !== false,
    )
    .flatMap((c) =>
      localizedEntries(`/novel/${novel.id}/chapter/${c.number}`, {
        lastModified: c.published_at ?? novel.updated_at,
        changeFrequency: "monthly" as const,
        priority: 0.7,
      }),
    );
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const entries: MetadataRoute.Sitemap = STATIC_PATHS.flatMap((entry) =>
    localizedEntries(entry.path, {
      changeFrequency: entry.path === "/" ? "daily" : "monthly",
      priority: entry.priority,
    }),
  );

  const novels = await fetchPublicNovels();
  for (const novel of novels) {
    entries.push(
      ...localizedEntries(`/novel/${novel.id}`, {
        lastModified: novel.updated_at,
        changeFrequency: "weekly",
        priority: 0.9,
      }),
    );
  }

  // Free chapters in small parallel batches so a large catalogue
  // does not stampede the API from one sitemap regeneration.
  const BATCH = 10;
  for (let i = 0; i < novels.length; i += BATCH) {
    const batch = await Promise.all(
      novels.slice(i, i + BATCH).map(freeChapterEntries),
    );
    for (const rows of batch) entries.push(...rows);
  }

  return entries;
}
