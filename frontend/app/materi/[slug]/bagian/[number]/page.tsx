import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MateriReaderClient } from "@/components/MateriReaderClient";

// Reader materi model reader novel: /materi/[slug]/bagian/[number].
// Nomor bagian ketat seperti nomor bab novel: "abc", "0", "-1",
// "1.5" adalah 404, bukan diam-diam dialihkan ke bagian 1.
// Validasi di generateMetadata supaya statusnya 404 sungguhan
// sebelum shell ter-stream.
interface MateriBagianPageProps {
  params: Promise<{ slug: string; number: string }>;
}

export async function generateMetadata({
  params,
}: MateriBagianPageProps): Promise<Metadata> {
  const { number } = await params;
  if (!/^[1-9]\d*$/.test(number)) notFound();
  return { title: `Bagian ${number} — Materi AKSPEN RUSA` };
}

export default async function MateriBagianPage({
  params,
}: MateriBagianPageProps) {
  const { slug, number } = await params;
  if (!/^[1-9]\d*$/.test(number)) notFound();
  return (
    <MateriReaderClient
      slug={slug}
      number={Number.parseInt(number, 10)}
    />
  );
}
