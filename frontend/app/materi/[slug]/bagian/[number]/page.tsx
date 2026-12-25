import { redirect } from "next/navigation";

// Route lama per bagian: materi sekarang satu artikel utuh,
// link lama mendarat ke halaman baca artikelnya.
interface MateriBagianPageProps {
  params: Promise<{ slug: string; number: string }>;
}

export default async function MateriBagianPage({ params }: MateriBagianPageProps) {
  const { slug } = await params;
  redirect(`/materi/${slug}/baca`);
}
