import type { Metadata } from "next";
import { cache } from "react";
import { AkspenNovelDetailClient } from "@/components/AkspenNovel";

export const dynamic = "force-dynamic";

interface NovelPageProps {
  params: Promise<{ slug: string }>;
}

const API_URL = (
  process.env.API_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  "http://localhost:8080"
).replace(/\/$/, "");

// Metadata saja dari server (judul/sinopsis buat bagikan);
// isi halaman dimuat klien supaya state penonton (suka,
// bookmark, rating) ikut sesi login. Gagal/401 di sini BUKAN
// 404: novel member bisa saja hanya terbaca setelah masuk,
// klien yang menampilkan ajakan masuknya.
const getMeta = cache(
  async (
    slug: string,
  ): Promise<{ title: string; synopsis: string } | null> => {
    try {
      const res = await fetch(
        `${API_URL}/api/v1/akspen-novels/${encodeURIComponent(slug)}`,
        { headers: { Accept: "application/json" }, cache: "no-store" },
      );
      if (!res.ok) return null;
      const data = (await res.json()) as {
        novel?: { title?: string; synopsis?: string };
        title?: string;
        synopsis?: string;
      };
      const novel = data.novel ?? data;
      if (!novel.title) return null;
      return { title: novel.title, synopsis: novel.synopsis ?? "" };
    } catch {
      return null;
    }
  },
);

export async function generateMetadata({
  params,
}: NovelPageProps): Promise<Metadata> {
  const { slug } = await params;
  const meta = await getMeta(slug);
  const canonical = `/novel/${encodeURIComponent(slug)}`;
  if (!meta) {
    return {
      title: "Novel Member — AKSPEN RUSA",
      alternates: { canonical },
    };
  }
  const description = meta.synopsis.trim().slice(0, 200) || undefined;
  return {
    title: `${meta.title} — AKSPEN RUSA`,
    description,
    alternates: { canonical },
    openGraph: {
      title: `${meta.title} — AKSPEN RUSA`,
      description,
      type: "book",
      url: canonical,
    },
    twitter: {
      card: "summary",
      title: `${meta.title} — AKSPEN RUSA`,
      description,
    },
  };
}

export default async function NovelPage({ params }: NovelPageProps) {
  const { slug } = await params;
  return <AkspenNovelDetailClient slug={slug} />;
}
