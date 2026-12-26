import type { Metadata } from "next";
import { MateriReaderClient } from "@/components/MateriReaderClient";
import { materiMetadata } from "@/lib/materiMeta";

// Baca materi satu artikel utuh: /materi/[slug]/baca.
// Canonical menunjuk detail (isi sama, jangan indeks ganda).
interface MateriBacaPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({
  params,
}: MateriBacaPageProps): Promise<Metadata> {
  const { slug } = await params;
  return materiMetadata(slug, "baca");
}

export default async function MateriBacaPage({ params }: MateriBacaPageProps) {
  const { slug } = await params;
  return <MateriReaderClient slug={slug} />;
}
