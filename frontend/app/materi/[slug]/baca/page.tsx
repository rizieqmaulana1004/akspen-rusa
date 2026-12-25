import type { Metadata } from "next";
import { MateriReaderClient } from "@/components/MateriReaderClient";

// Baca materi satu artikel utuh: /materi/[slug]/baca.
export const metadata: Metadata = {
  title: "Baca Materi — AKSPEN RUSA",
};

interface MateriBacaPageProps {
  params: Promise<{ slug: string }>;
}

export default async function MateriBacaPage({ params }: MateriBacaPageProps) {
  const { slug } = await params;
  return <MateriReaderClient slug={slug} />;
}
