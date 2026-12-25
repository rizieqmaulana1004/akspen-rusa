import type { Metadata } from "next";
import { MateriDetailClient } from "@/components/MateriDetailClient";

// Detail materi model detail novel. Isi dinamis dari API
// /api/v1/akspen-materials/{slug} dimuat klien (pola halaman
// Materi existing), judul tab diperbarui klien setelah materi
// termuat.
export const metadata: Metadata = {
  title: "Materi · AKSPEN RUSA",
  description:
    "Detail materi kepenulisan AKSPEN RUSA: ringkasan dan klasifikasi, baca satu artikel utuh.",
};

interface MateriDetailPageProps {
  params: Promise<{ slug: string }>;
}

export default async function MateriDetailPage({
  params,
}: MateriDetailPageProps) {
  const { slug } = await params;
  return <MateriDetailClient slug={slug} />;
}
