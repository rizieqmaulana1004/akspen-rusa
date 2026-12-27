import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AkspenNovelReaderClient } from "@/components/AkspenNovel";

interface ChapterPageProps {
  params: Promise<{ slug: string; number: string }>;
}

// Judul tab diganti klien begitu bab termuat (judul novel +
// bab asli); metadata server cukup nomor babnya, tanpa fetch
// API di depan shell reader (pola reader lama).
export async function generateMetadata({
  params,
}: ChapterPageProps): Promise<Metadata> {
  const { number } = await params;
  if (!/^[1-9]\d*$/.test(number)) notFound();
  return { title: `Bab ${number} — AKSPEN RUSA` };
}

export default async function ChapterPage({ params }: ChapterPageProps) {
  const { slug, number } = await params;
  // Nomor bab ketat: "abc", "0", "1.5" = 404, bukan diam-diam
  // dialihkan ke bab 1.
  if (!/^[1-9]\d*$/.test(number)) notFound();
  return (
    <AkspenNovelReaderClient
      slug={slug}
      number={Number.parseInt(number, 10)}
    />
  );
}
