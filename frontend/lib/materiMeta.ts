// Metadata server-side detail/baca materi: judul tab, deskripsi,
// canonical, dan OG dari materi aslinya (bukan judul generik
// "Materi"), supaya Google/share menampilkan materi yang benar.
// Fetch gagal/API mati = metadata generik, halaman tetap jalan
// (isi dimuat klien seperti sebelumnya). Materi terjadwal belum
// due tidak dikembalikan API publik, jadi tidak bocor ke meta.

import type { Metadata } from "next";
import { cache } from "react";
import { API_URL } from "./apiUrl";
import { SITE_URL } from "./site";

export interface MateriMeta {
  slug: string;
  title: string;
  summary: string;
  imageUrl: string;
  updatedAt?: string;
  publishedAt?: string;
}

export const fetchMateriMeta = cache(
  async (slug: string): Promise<MateriMeta | null> => {
    try {
      const res = await fetch(
        `${API_URL}/api/v1/akspen-materials/${encodeURIComponent(slug)}`,
        {
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(5000),
          next: { revalidate: 300 },
        },
      );
      if (!res.ok) return null;
      const data = (await res.json()) as {
        material?: {
          slug?: string;
          title?: string;
          summary?: string;
          image_url?: string;
          updated_at?: string;
          published_at?: string;
        };
      };
      const m = data.material;
      if (!m?.title) return null;
      return {
        slug: m.slug || slug,
        title: m.title,
        summary: (m.summary ?? "").trim(),
        imageUrl: (m.image_url ?? "").trim(),
        updatedAt: m.updated_at,
        publishedAt: m.published_at,
      };
    } catch {
      return null;
    }
  },
);

export async function materiMetadata(
  slug: string,
  mode: "detail" | "baca",
): Promise<Metadata> {
  const materi = await fetchMateriMeta(slug);
  // Canonical selalu detail: /baca adalah isi yang sama, jangan
  // jadi URL terindeks ganda di Google.
  const canonical = `/materi/${encodeURIComponent(slug)}`;
  if (!materi) {
    return {
      title:
        mode === "baca"
          ? "Baca Materi — AKSPEN RUSA"
          : "Materi · AKSPEN RUSA",
      alternates: { canonical },
    };
  }
  const description =
    materi.summary ||
    `Materi kepenulisan dan bahasa AKSPEN RUSA: ${materi.title}.`;
  return {
    title: `${materi.title} · AKSPEN RUSA`,
    description,
    alternates: { canonical },
    openGraph: {
      title: `${materi.title} · AKSPEN RUSA`,
      description,
      type: "article",
      locale: "id_ID",
      url: `${SITE_URL}${canonical}`,
      ...(materi.imageUrl ? { images: [{ url: materi.imageUrl }] } : {}),
      ...(materi.publishedAt
        ? { publishedTime: materi.publishedAt }
        : {}),
      ...(materi.updatedAt ? { modifiedTime: materi.updatedAt } : {}),
    },
  };
}
