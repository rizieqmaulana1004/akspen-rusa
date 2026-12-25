import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { AdultContentGate } from "@/components/AdultContentGate";
import { NovelDetailClient } from "@/components/NovelDetailClient";
import { fetchNovelDetail } from "@/lib/api";
import { localeAlternates, withLocale } from "@/lib/locale";
import { serverLanguage } from "@/lib/pageTitle";

export const dynamic = "force-dynamic";

interface NovelPageProps {
  params: Promise<{ slug: string }>;
}

// Deduped per request so generateMetadata + page share one API round-trip.
const getDetail = cache(async (slug: string) => {
  try {
    return await fetchNovelDetail(slug);
  } catch {
    // Unexpected API error (non-404 4xx): show the graceful not-found state
    // rather than crashing the page.
    return null;
  }
});

export async function generateMetadata({
  params,
}: NovelPageProps): Promise<Metadata> {
  const { slug } = await params;
  const detail = await getDetail(slug);
  // Real 404 before the shell streams (see chapter page): an
  // unknown slug must not be a soft-404 200.
  if (!detail) notFound();
  if ("adultHidden" in detail) {
    // 18+ story hidden from anonymous SSR: no title/cover/synopsis
    // in metadata either — the client gate retries with auth.
    return { title: "Novelovia", robots: { index: false } };
  }
  const { novel } = detail;
  const description = novel.synopsis.trim().slice(0, 200) || undefined;
  // Kartu Bagikan dinamis (tema/layout custom penulis), bukan
  // cover mentah: WhatsApp/X/Facebook menampilkan kartu 1200×630
  // yang sama dengan preview dialog Bagikan.
  const shareImage = {
    url: `/novel/${novel.id}/opengraph-image`,
    width: 1200,
    height: 630,
    alt: novel.title,
  };
  const lang = await serverLanguage();
  const canonical = withLocale(`/novel/${novel.id}`, lang);
  return {
    title: `${novel.title} — Novelovia`,
    description,
    alternates: {
      canonical,
      languages: localeAlternates(`/novel/${novel.id}`),
    },
    openGraph: {
      title: `${novel.title} — Novelovia`,
      description,
      type: "book",
      url: canonical,
      images: [shareImage],
    },
    twitter: {
      card: "summary_large_image",
      title: `${novel.title} — Novelovia`,
      description,
      images: [shareImage],
    },
  };
}

export default async function NovelPage({ params }: NovelPageProps) {
  const { slug } = await params;
  const detail = await getDetail(slug);
  // Real 404 status (not-found.tsx renders the branded UI),
  // not a soft-404 200.
  if (!detail) notFound();
  if ("adultHidden" in detail) return <AdultContentGate slug={slug} />;
  return <NovelDetailClient detail={detail} />;
}
