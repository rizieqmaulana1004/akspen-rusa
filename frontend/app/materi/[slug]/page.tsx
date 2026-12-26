import type { Metadata } from "next";
import { MateriDetailClient } from "@/components/MateriDetailClient";
import { fetchMateriMeta, materiMetadata } from "@/lib/materiMeta";
import { SITE_URL } from "@/lib/site";

// Detail materi: isi dimuat klien, tapi judul/deskripsi/
// canonical/OG/JSON-LD Article dirender server dari API publik
// (lib/materiMeta) supaya Google dan share benar sejak HTML
// pertama, bukan judul generik.
interface MateriDetailPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({
  params,
}: MateriDetailPageProps): Promise<Metadata> {
  const { slug } = await params;
  return materiMetadata(slug, "detail");
}

export default async function MateriDetailPage({
  params,
}: MateriDetailPageProps) {
  const { slug } = await params;
  const materi = await fetchMateriMeta(slug);
  const jsonLd = materi
    ? {
        "@context": "https://schema.org",
        "@type": "Article",
        headline: materi.title,
        description: materi.summary || undefined,
        inLanguage: "id-ID",
        mainEntityOfPage: `${SITE_URL}/materi/${encodeURIComponent(slug)}`,
        ...(materi.imageUrl ? { image: [materi.imageUrl] } : {}),
        ...(materi.publishedAt
          ? { datePublished: materi.publishedAt }
          : {}),
        ...(materi.updatedAt ? { dateModified: materi.updatedAt } : {}),
        publisher: { "@id": `${SITE_URL}/#organization` },
      }
    : null;
  return (
    <>
      {jsonLd ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
          }}
        />
      ) : null}
      <MateriDetailClient slug={slug} />
    </>
  );
}
